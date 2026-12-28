/**
 * Simulate, from a scene's page (docs/rebuild/simulation.md). A run plays the
 * chosen characters and asks the Director, with the calls of
 * `agent/simulate.ts`. The Director's beats go into the scene when it ends, as
 * one recorded change with an Undo, and nobody is asked first.
 *
 * What a run found is kept until the page is loaded again. What it wrote is in
 * the story, and what was sent is in the stored requests.
 */
import { err, ok, type Result, type ResultAsync } from "neverthrow";
import { nanoid } from "platejs";
import { SUPPOSE } from "~/agent/edit-args";
import type { Complete } from "~/agent/runner";
import {
  type DirectorResult,
  directAgain,
  MOST_ACTORS,
  type PlayerResult,
  type SimulationError,
  type SimulationOptions,
  type SimulationRun,
  simulate,
} from "~/agent/simulate";
import type { ProfileStore } from "~/generate/profile";
import { send } from "~/llm/client";
import type { Fetch } from "~/llm/types";
import { recordedAs } from "~/storage/origin";
import type { StoredDocument } from "~/storage/types";
import { loadBeats } from "~/story/beats-migration";
import type { StoryCommand } from "~/story/commands";
import { supposedEdit } from "~/story/counterfactual";
import type { RuleSandbox } from "~/story/rules";
import { sceneOfDocument } from "~/story/scenes";
import type { RetconSuggestion, SimulationProposal } from "~/story/simulation";
import {
  executeStoryPlan,
  loadStory,
  type StoryExecuted,
  type StoryStoreError,
} from "~/story/store";
import { beatsOfScene, type Scene, type Story } from "~/story/story";
import { activeStory } from "~/story/trash";
import { createStore, type Store } from "~/workspace/store";
import type { KeyValueStore } from "~/workspace/tabs";
import type { Workspace } from "~/workspace/workspace";
import { draftingSlot } from "./beat-drafting";
import { beatSlot } from "./beat-work";
import type { Bible } from "./bible";
import type { DocumentWork } from "./document-work";
import { describeRefusal } from "./environment";
import type { Generation } from "./generation";
import type { Objects } from "./objects";
import { getPassagesController } from "./passages-controller";
import {
  after,
  isChosen,
  type Landed,
  landedIn,
  type NextPlan,
  type NotPlanned,
  nextCommands,
  sinceLanded,
  whenCommands,
  withBeats,
} from "./simulation-plan";
import {
  createSimulationSetups,
  type SimulationMode,
  type SimulationSetup,
} from "./simulation-setup";
import type { AppUndo } from "./undo";
import { linksOf, readPlan, sceneNamed, type WhatNext } from "./what-next";
import { writingSlot } from "./writing-work";

/** An edit upstream that was pressed: the change it made, or why it didn't. */
export interface Upstream {
  readonly change: string | null;
  readonly problem: string | null;
  readonly saving: boolean;
}

export interface Simulation {
  readonly id: string;
  /** Where it was asked for. */
  readonly mode: SimulationMode;
  readonly documentId: string;
  readonly sceneId: string;
  /** Null once it is over. `saving` can't be stopped. */
  readonly running: "players" | "director" | "saving" | null;
  readonly stopped: boolean;
  readonly actorIds: readonly string[];
  readonly situation: string;
  /** How many of the characters' calls have ended. */
  readonly answered: number;
  readonly players: readonly PlayerResult[];
  readonly director: DirectorResult | null;
  /** The last the Director gave. */
  readonly proposal: SimulationProposal | null;
  /** Why it couldn't start, or couldn't be saved. */
  readonly problem: string | null;
  /** The scene the beats went into, which `next` adds. */
  readonly landed: { readonly id: string; readonly documentId: string } | null;
  /** The changes it made to the scene, the latest last. */
  readonly changes: readonly string[];
  /** What each left in the scene. */
  readonly takes: readonly Landed[];
  /** Beats of an earlier take that stayed, by name. */
  readonly kept: readonly string[];
  readonly upstream: ReadonlyMap<RetconSuggestion, Upstream>;
}

export interface SimulationsInput {
  readonly keyValue: KeyValueStore;
  readonly workspace: Workspace;
  readonly bible: Bible;
  readonly undo: AppUndo;
  readonly objects: Pick<Objects, "changed" | "notice">;
  readonly documentWork: DocumentWork;
  readonly generation: Generation;
  readonly whatNext: WhatNext;
  readonly profile: ProfileStore;
  readonly sandbox: RuleSandbox;
  readonly fetch?: Fetch;
}

const ERRORS: Readonly<Record<SimulationError["kind"], string>> = {
  unplaced: "Nothing was sent, because nothing says when this scene opens.",
  unknown_event: "Nothing was sent. The event it opens at is gone.",
  unknown_scene: "Nothing was sent. The scene is gone.",
  no_actor: "Nothing was sent. One of the characters is gone.",
  actor_count: "Nothing was sent. Choose a character to play first.",
};

const describePlan = (error: NotPlanned | StoryStoreError) =>
  error.kind === "not_planned" ? error.message : describeRefusal(error);

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** A title from what the Director says happens, when the writer named none. */
function nameOf(idea: string, summary: string) {
  if (idea) return sceneNamed(idea);
  const [first = summary] = summary.trim().split(/(?<=[.!?])\s/);
  const { title } = sceneNamed(first || "Untitled scene");
  return { title, summary: summary.trim() === title ? "" : summary.trim() };
}

/**
 * One Run, or one asking of the Director again. Whatever of it settles after
 * it is over, as a stopped call does, finds that it can change nothing.
 */
interface Work {
  readonly signal: AbortSignal;
  readonly stop: () => void;
  readonly update: (part: Partial<Simulation>) => void;
}

export function createSimulations(input: SimulationsInput) {
  const { workspace, bible, undo, objects, documentWork, generation } = input;
  const setups = createSimulationSetups(input.keyValue, workspace.worldId);
  const all = createStore<readonly Simulation[]>([]);
  /**
   * The one piece of work each run is in, which alone says how far it is and
   * what came of it. A change upstream keeps its own state in `upstream`.
   */
  const working = new Map<string, Work>();
  /** The page whose strip takes the focus, and whether it comes into sight. */
  const arriving = createStore<{
    readonly documentId: string;
    readonly scroll: boolean;
  } | null>(null);

  const story = (): Story | null => {
    const state = bible.state.get();
    return state.kind === "ready" ? activeStory(state.story) : null;
  };
  const update = (id: string, part: Partial<Simulation>) =>
    all.set(all.get().map((s) => (s.id === id ? { ...s, ...part } : s)));
  const found = (id: string) => all.get().find((s) => s.id === id);

  /** The scene its beats are in, while the story has it. */
  const sceneIn = (now: Story | null, { landed }: Simulation) =>
    now?.scenes.find((scene) => scene.id === landed?.id);
  /** The page it shows on: the scene it added, and the one before if undone. */
  const homeOf = (now: Story | null, run: Simulation) => {
    const added = run.mode === "next" ? sceneIn(now, run) : undefined;
    return added && run.landed
      ? { documentId: run.landed.documentId, mode: "scene" as const }
      : { documentId: run.documentId, mode: run.mode };
  };
  const at = (documentId: string, mode: SimulationMode, now = story()) =>
    [...all.get()].reverse().find((run) => {
      const home = homeOf(now, run);
      return home.documentId === documentId && home.mode === mode;
    });

  /** Who is played until the writer says otherwise. */
  const suggested = (
    now: Story,
    documentId: string,
    mode: SimulationMode,
  ): readonly string[] => {
    const scenes = activeStory(now).scenes;
    const index = scenes.findIndex((s) => s.documentId === documentId);
    const present = (scene: Scene | undefined) => [
      ...new Set([
        ...(scene?.viewpoint ? [scene.viewpoint] : []),
        ...(scene?.actors ?? []),
      ]),
    ];
    const planned = linksOf(now, input.whatNext.of(documentId)).flatMap(
      ({ how, ref }) => (how === "in" ? [ref.id] : []),
    );
    const own =
      mode === "scene"
        ? present(scenes[index])
        : planned.length > 0
          ? planned
          : present(
              scenes
                .slice(0, index + 1)
                .reverse()
                .find((s) => present(s).length > 0),
            );
    return own.slice(0, MOST_ACTORS);
  };
  const actorsOf = (
    now: Story,
    documentId: string,
    mode: SimulationMode,
  ): readonly string[] => {
    const { actors } = setups.of(documentId, mode);
    const known = new Set(activeStory(now).actors.map(({ id }) => id));
    return (actors ?? suggested(now, documentId, mode)).filter((id) =>
      known.has(id),
    );
  };

  /** Saves what is typed, and reads the story with every beat in it. */
  const read = async (): Promise<Result<Story, string>> => {
    await workspace.flushAll();
    for (const id of workspace.loaded.get()) {
      const status = workspace.session(id)?.status.get().kind;
      if (status === "failed" || status === "invalid")
        return err("Nothing was sent, because the page couldn’t be saved.");
    }
    return loadBeats(bible.storage, loadStory).mapErr(
      (error) => `Nothing was sent. ${describeRefusal(error)}`,
    );
  };

  /** What the calls are made with; `ended` hears of each that is over. */
  const calling = (
    signal: AbortSignal,
    ended: () => void,
  ): SimulationOptions | null => {
    const profile = input.profile.get();
    if (!profile) return null;
    const complete: Complete = (...args) => {
      const reply = send(...args);
      void reply.then(ended);
      return reply;
    };
    return {
      model: {
        profile,
        complete,
        ...(input.fetch ? { fetch: input.fetch } : {}),
      },
      storage: bible.storage,
      sandbox: input.sandbox,
      signal,
    };
  };

  /** Beats with text or unsaved work under them, which only the page knows. */
  const inUse = async (documentId: string) => {
    const held = workspace.hold(documentId);
    const session = await held.session;
    if (session.isErr()) return { read: null, release: held.release };
    const controller = getPassagesController(session.value);
    await controller.ready();
    await session.value.flush();
    return {
      release: held.release,
      read: (now: Story, sceneId: string): ReadonlySet<string> => {
        // Text on its way in will belong to one of them, and until it is there
        // the page may not know all of them.
        if (
          generation.active(documentId).get() !== null ||
          draftingSlot(documentWork, documentId).busy() ||
          writingSlot(documentWork, documentId).busy()
        )
          return new Set(beatsOfScene(now, sceneId).map(({ id }) => id));
        const { anchors, branches } = controller.state.get();
        const { editing, note } = beatSlot(
          documentWork,
          documentId,
        ).state.get();
        return new Set(
          [
            ...Object.values(anchors),
            ...branches.flatMap((branch) =>
              branch.kind === "blocks"
                ? [
                    branch.scope.beatId,
                    ...branch.versions.flatMap((v) => v.assignments ?? []),
                  ]
                : [],
            ),
            editing?.id,
            note?.beatId,
          ].filter((id) => typeof id === "string"),
        );
      },
    };
  };

  /** Undoes one of these changes from wherever it is offered. */
  const takeBack = async (change: string): Promise<string | null> => {
    if (undo.runs.get().get(change)?.undone) return null;
    if (undo.working.get() !== null) return "Something else is being undone.";
    if (!undo.runs.get().get(change)) await undo.load(change);
    await undo.toggle(change);
    return undo.runs.get().get(change)?.undone
      ? null
      : (undo.notes.get().get(change)?.text ?? "It couldn’t be undone.");
  };
  const offerUndo = async (change: string, sceneId: string, text: string) => {
    await undo.load(change);
    objects.changed({
      id: change,
      target: { kind: "scene", id: sceneId },
      text,
      still: () => undo.runs.get().get(change)?.undone !== true,
      undo: () => takeBack(change),
    });
  };

  const write = (
    label: string,
    change: string,
    plan: Omit<Parameters<typeof executeStoryPlan<NotPlanned>>[1], "now">,
  ): ResultAsync<StoryExecuted, NotPlanned | StoryStoreError> =>
    bible.edits.track(
      executeStoryPlan<NotPlanned>(
        recordedAs(bible.storage, { who: "writer", label, change }),
        { ...plan, now: Date.now() },
      ),
    );

  /** The pages a change moves the writer between, as it is undone and redone. */
  const pages = new Map<string, { from: string; to: string }>();
  let moving: { change: string; active: string | null } | null = null;
  undo.working.subscribe(() => {
    const change = undo.working.get();
    if (change !== null) {
      moving = { change, active: workspace.tabs.get().active };
      return;
    }
    const was = moving;
    moving = null;
    const way = was && pages.get(was.change);
    const view = was && undo.runs.get().get(was.change);
    if (!way || !view) return;
    if (view.undone && was.active === way.to)
      workspace.commands.showTab(way.from);
    if (!view.undone && was.active === way.from)
      workspace.commands.showTab(way.to);
  });

  /** What its answers left, without those that were undone since. */
  const standing = ({ takes }: Simulation) =>
    takes.filter(({ change }) => !undo.runs.get().get(change)?.undone);

  /** Puts the Director's beats in the scene: the one place that writes them. */
  const land = async (
    run: Simulation,
    work: Work,
    proposal: SimulationProposal,
    next: NextPlan | null,
  ): Promise<string | null> => {
    const { beats } = proposal;
    const change = nanoid();
    const scene = sceneIn(story(), run) ?? null;
    const sceneId = next?.id ?? scene?.id ?? run.sceneId;
    const documentId =
      next?.id ??
      (scene ? (run.landed?.documentId ?? run.documentId) : run.documentId);
    const page = next ? null : await inUse(documentId);
    if (page && !page.read) {
      await page.release();
      return "The scene couldn’t be opened, so its beats were not added.";
    }
    let kept: readonly string[] = [];
    let added: ReadonlySet<string> = new Set();
    const plan = (now: Story, first: readonly StoryCommand[]) =>
      withBeats(now, first, beats, sceneId).map((commands) => {
        added = new Set(
          commands
            .slice(first.length)
            .flatMap((each) => (each.type === "addBeat" ? [each.id] : [])),
        );
        return commands;
      });
    const named = next && {
      ...next,
      named: { ...next.named, ...nameOf(next.named.title, proposal.summary) },
    };
    const document: StoredDocument | null = named && {
      id: named.id,
      title: named.named.title,
      content: [{ type: "p", id: nanoid(), children: [{ text: "" }] }],
      updatedAt: Date.now(),
    };
    const saved = await write(
      next ? "simulateNext" : run.takes.length > 0 ? "redirect" : "simulate",
      change,
      {
        removals: [],
        beatsOf: next ? [] : [sceneId],
        plan: (now) => {
          if (named)
            return nextCommands(now, named).andThen((first) =>
              plan(now, first),
            );
          const since = sinceLanded(
            now,
            sceneId,
            standing(run),
            page?.read?.(now, sceneId) ?? new Set(),
          );
          kept = since.kept.map(({ name }) => name);
          return plan(
            now,
            since.untouched.map(
              ({ id }): StoryCommand => ({ type: "removeBeat", sceneId, id }),
            ),
          );
        },
        alongside: () =>
          document ? [{ kind: "saveDocument", record: document }] : [],
      },
    );
    await page?.release();
    if (saved.isErr()) return describePlan(saved.error);
    const take = landedIn(saved.value.story, sceneId, added, change);
    const landed = { id: sceneId, documentId };
    if (next) {
      pages.set(change, { from: run.documentId, to: documentId });
      setups.set(documentId, "scene", {
        ...setups.of(run.documentId, "next"),
        actors: run.actorIds,
        when: null,
      });
      setups.open(documentId, "scene");
    }
    const { active } = workspace.tabs.get();
    await bible.refresh();
    await workspace.refreshDocuments();
    work.update({
      landed,
      changes: [...run.changes, change],
      takes: next ? [take] : [...run.takes, take],
      kept,
    });
    // The writer who has gone elsewhere meanwhile stays there.
    if (next && active === run.documentId) {
      arriving.set({ documentId, scroll: false });
      workspace.commands.showTab(documentId);
      workspace.commands.keepTab(documentId);
      documentWork.open(documentId, "beats");
    }
    const title =
      saved.value.story.scenes.find(({ id }) => id === sceneId)?.title ?? "";
    await offerUndo(
      change,
      sceneId,
      next
        ? `Added “${title}” with ${count(beats.length, "beat")}.`
        : `Added ${count(beats.length, "beat")} to “${title || "Untitled scene"}”.`,
    );
    return null;
  };

  /** The scene that comes next, as the writer has set it up. */
  const planNext = (
    now: Story,
    documentId: string,
    sceneId: string,
    actors: readonly string[],
    { when }: SimulationSetup,
  ): NextPlan | null => {
    if (!isChosen(now, when)) return null;
    const next = input.whatNext.of(documentId);
    const { idea, beats } = readPlan(next.typed);
    return {
      id: nanoid(),
      eventId: nanoid(10),
      after: sceneId,
      beats,
      when,
      named: {
        // Blank until the Director has said what happens.
        title: idea,
        actors,
        paysOff: linksOf(now, next).flatMap(({ how, ref }) =>
          how === "paysOff" ? [ref] : [],
        ),
      },
    };
  };
  /** The story with that scene in it, which only the calls are made on. */
  const withNext = (now: Story, plan: NextPlan) =>
    nextCommands(now, {
      ...plan,
      named: {
        ...plan.named,
        ...sceneNamed(plan.named.title || "The next scene"),
      },
    }).andThen((commands) => after(now, commands));

  /** Runs `job` as this simulation, which Stop and the guards know of. */
  const during = async (
    id: string,
    running: "players" | "director",
    job: (work: Work) => Promise<string | null>,
  ) => {
    if (working.has(id)) return;
    const abort = new AbortController();
    const work: Work = {
      signal: abort.signal,
      stop: () => abort.abort(),
      update: (part) => {
        if (working.get(id) === work) update(id, part);
      },
    };
    working.set(id, work);
    work.update({ running, stopped: false, problem: null, kept: [] });
    let problem: string | null = null;
    try {
      problem = await job(work);
    } finally {
      work.update({ running: null, problem });
      working.delete(id);
      const run = found(id);
      const home = run && homeOf(story(), run);
      if (problem && home?.documentId !== workspace.tabs.get().active)
        objects.notice.set({ text: `Simulate: ${problem}`, error: true });
    }
  };

  /** Shows what came of the calls, and saves the beats if there are any. */
  const settle = async (
    id: string,
    work: Work,
    result: SimulationRun,
    next: NextPlan | null,
  ): Promise<string | null> => {
    const run = found(id);
    if (!run) return null;
    const { players, director, proposal } = result;
    const shown = {
      players,
      director: director ?? run.director,
      stopped: result.status === "cancelled",
      // What an earlier answer gave stays until there is another.
      ...(proposal === null ? {} : { proposal }),
    };
    if (!proposal || proposal.beats.length === 0) {
      work.update(shown);
      return run.takes.length > 0 && result.status !== "cancelled"
        ? "The Director gave no beats this time, so the ones before stay."
        : null;
    }
    work.update({ ...shown, running: "saving" });
    return land(found(id) ?? run, work, proposal, next);
  };

  const run = async (documentId: string, mode: SimulationMode) => {
    const now = story();
    const scene = now && sceneOfDocument(now, documentId);
    if (!now || !scene || workspace.readOnly) return;
    if (at(documentId, mode)?.running || !input.profile.get()) return;
    const setup = setups.of(documentId, mode);
    const actorIds = actorsOf(now, documentId, mode);
    if (actorIds.length === 0) return;
    const id = nanoid();
    const old = at(documentId, mode);
    all.set([
      ...all.get().filter((each) => each !== old),
      {
        id,
        mode,
        documentId,
        sceneId: scene.id,
        running: "players",
        stopped: false,
        actorIds,
        situation: setup.situation,
        answered: 0,
        players: [],
        director: null,
        proposal: null,
        problem: null,
        landed: mode === "scene" ? { id: scene.id, documentId } : null,
        changes: [],
        takes: [],
        kept: [],
        upstream: new Map(),
      },
    ]);
    await during(id, "players", async (work) => {
      const read_ = await read();
      if (read_.isErr()) return read_.error;
      let on = read_.value;
      const next =
        mode === "next"
          ? planNext(on, documentId, scene.id, actorIds, setup)
          : null;
      if (mode === "next") {
        if (!next) return ERRORS.unplaced;
        const made = withNext(on, next);
        if (made.isErr()) return `Nothing was sent. ${made.error.message}`;
        on = made.value;
      }
      const options = calling(work.signal, () => {
        if (work.signal.aborted) return;
        const answered = (found(id)?.answered ?? 0) + 1;
        work.update({
          answered,
          running: answered < actorIds.length ? "players" : "director",
        });
      });
      if (!options) return "Set up a model first.";
      const result = await simulate(
        on,
        {
          sceneId: next?.id ?? scene.id,
          actorIds,
          situation: setup.situation,
          directorNotes: setup.directorNotes,
        },
        options,
      );
      return result.isErr()
        ? ERRORS[result.error.kind]
        : settle(id, work, result.value, next);
    });
  };

  const regenerate = async (id: string) => {
    const before = found(id);
    if (!before || before.running || workspace.readOnly) return;
    const home = homeOf(story(), before);
    const { directorNotes, when } = setups.of(home.documentId, home.mode);
    await during(id, "director", async (work) => {
      const read_ = await read();
      if (read_.isErr()) return read_.error;
      let on = read_.value;
      let next: NextPlan | null = null;
      if (home.mode === "next") {
        const setup = { ...setups.of(home.documentId, "next"), when };
        next = planNext(
          on,
          home.documentId,
          before.sceneId,
          before.actorIds,
          setup,
        );
        if (!next) return ERRORS.unplaced;
        const made = withNext(on, next);
        if (made.isErr()) return `Nothing was sent. ${made.error.message}`;
        on = made.value;
      } else if (before.landed) {
        // The Director isn't shown the beats that are to be replaced.
        const sceneId = before.landed.id;
        const page = await inUse(before.landed.documentId);
        const { untouched } = sinceLanded(
          on,
          sceneId,
          standing(before),
          page.read?.(on, sceneId) ?? new Set(),
        );
        await page.release();
        const without = after(
          on,
          untouched.map(
            ({ id }): StoryCommand => ({ type: "removeBeat", sceneId, id }),
          ),
        );
        if (without.isErr())
          return `Nothing was sent. ${without.error.message}`;
        on = without.value;
      }
      const options = calling(work.signal, () => {});
      if (!options) return "Set up a model first.";
      const result = await directAgain(
        on,
        {
          sceneId: next?.id ?? before.landed?.id ?? before.sceneId,
          situation: before.situation,
          directorNotes,
        },
        before.players,
        options,
      );
      return result.isErr()
        ? ERRORS[result.error.kind]
        : settle(id, work, result.value, next);
    });
  };

  /** Makes an edit the Director suggested, planned on the story as it is. */
  const change = async (id: string, suggestion: RetconSuggestion) => {
    const { check, edit } = suggestion;
    const at = found(id)?.upstream.get(suggestion);
    if (check.kind !== "checked" || edit === null || workspace.readOnly) return;
    if (at?.saving || at?.change) return;
    const show = (part: Partial<Upstream>) => {
      const upstream = new Map(found(id)?.upstream);
      upstream.set(suggestion, {
        change: null,
        problem: null,
        saving: false,
        ...part,
      });
      update(id, { upstream });
    };
    show({ saving: true });
    const change = nanoid();
    await workspace.flushAll();
    const saved = await write("changeUpstream", change, {
      removals: check.diff.commands,
      plan: (now) =>
        SUPPOSE.parse(edit, "")
          .andThen((asked) => supposedEdit(now, asked.write, asked.remove))
          .mapErr(
            (issues): NotPlanned => ({
              kind: "not_planned",
              message: issues.map(({ message }) => message).join(" "),
            }),
          )
          .andThen((commands) =>
            commands.length > 0
              ? okOf(commands)
              : err<never, NotPlanned>({
                  kind: "not_planned",
                  message: "The story already says this.",
                }),
          ),
    });
    if (saved.isErr())
      return show({
        problem: `Nothing was changed. ${describePlan(saved.error)}`,
      });
    await bible.refresh();
    const run = found(id);
    show({ change });
    await offerUndo(
      change,
      run?.landed?.id ?? run?.sceneId ?? "",
      "Changed the story upstream.",
    );
  };

  /** Gives a scene that has no place in story time the event it opens at. */
  const place = async (documentId: string): Promise<string | null> => {
    const now = story();
    const scene = now && sceneOfDocument(now, documentId);
    const { when } = setups.of(documentId, "scene");
    if (!scene || !when) return "Choose an event first.";
    const change = nanoid();
    const saved = await write("setSceneEvents", change, {
      removals: [],
      plan: (current) => whenCommands(current, scene, when),
    });
    if (saved.isErr()) return `Not saved. ${describePlan(saved.error)}`;
    setups.set(documentId, "scene", { when: null });
    await bible.refresh();
    await offerUndo(
      change,
      scene.id,
      `Placed “${scene.title.trim() || "Untitled scene"}” in story time.`,
    );
    return null;
  };

  return {
    all: all as Store<readonly Simulation[]>,
    setups,
    arriving,
    at,
    actorsOf,
    run,
    regenerate,
    change,
    place,
    /** Shows the strip on a page and puts the focus on it. */
    open(documentId: string, mode: SimulationMode) {
      setups.open(documentId, mode);
      arriving.set({ documentId, scroll: true });
    },
    stop: (id: string) => working.get(id)?.stop(),
    isBusy: () =>
      all.get().some(({ running }) => running !== null) ||
      all
        .get()
        .some(({ upstream }) =>
          [...upstream.values()].some(({ saving }) => saving),
        ),
  };
}

const okOf = (
  commands: readonly StoryCommand[],
): Result<readonly StoryCommand[], NotPlanned> => ok(commands);

export type Simulations = ReturnType<typeof createSimulations>;
