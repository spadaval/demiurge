/**
 * What happens next, at the end of the manuscript: a name for the next scene,
 * the writer's own or one the Brainstorm model offers, becomes that scene and
 * its text in one press.
 *
 * What the story has left hanging goes to the model as material for ideas. It
 * is never shown as something to fix, and some of the ideas are asked to
 * ignore it, so the story isn't only ever tidied.
 */

import { formatRef } from "~/story/refs";
import { sceneOfDocument } from "~/story/scenes";
import { type Ref, refExists, type Story } from "~/story/story";
import { looseThreads } from "~/story/threads";
import { activeStory } from "~/story/trash";
import { readIdeas } from "~/trees/request";
import type { DocumentSession } from "~/workspace/document-session";
import { createStore, type Store } from "~/workspace/store";
import type { Workspace } from "~/workspace/workspace";
import { draftingSlot, draftUnwritten } from "./beat-drafting";
import type { Bible } from "./bible";
import type { DocumentWork } from "./document-work";
import { describeCommandError } from "./environment";
import type { Generation } from "./generation";
import type { Manuscript } from "./manuscript";
import type { Objects } from "./objects";
import { getPassagesController } from "./passages-controller";
import { describePassageError } from "./passages-model";
import type { NamedScene } from "./scene-creation";

export interface NextScene {
  /** What is typed in the field: what happens, then a beat on each line. */
  readonly typed: string;
  /** What the writer added to the people the text names (`linkKey`). */
  readonly added: readonly NextLink[];
  /** People the text names who are not in the scene, until it is another. */
  readonly removed: readonly string[];
  readonly ideas: readonly string[];
  /** Whether the Brainstorm model was asked since the page was opened. */
  readonly state: "idle" | "asking" | "ready";
  readonly problem: string | null;
}

const NOTHING: NextScene = {
  typed: "",
  added: [],
  removed: [],
  ideas: [],
  state: "idle",
  problem: null,
};

export interface WhatNext {
  readonly state: Store<ReadonlyMap<string, NextScene>>;
  of(documentId: string): NextScene;
  type(documentId: string, text: string): void;
  suggest(documentId: string): Promise<void>;
  stop(documentId: string): void;
  /** Puts someone or something in the next scene, or takes it out. */
  link(documentId: string, link: NextLink, on: boolean): void;
  /** Adds the scene an idea names after this document's, and writes it. */
  write(documentId: string, idea: string, opener?: HTMLElement): Promise<void>;
  /** The same for what is typed, or only adds it, to go on planning. */
  add(
    documentId: string,
    how: "write" | "plan",
    opener?: HTMLElement,
  ): Promise<void>;
}

/** Someone in the next scene, or something set up earlier that it uses. */
export interface NextLink {
  readonly how: "in" | "paysOff";
  readonly ref: Ref;
}

export const linkKey = ({ how, ref }: NextLink) => `${how} ${formatRef(ref)}`;

interface Plan {
  readonly idea: string;
  readonly beats: readonly string[];
  readonly links: readonly NextLink[];
}

/** Longer than this, an idea is the scene's synopsis and its start the title. */
const TITLE_LENGTH = 80;
const EARLIER_SCENES = 30;
const PASSED = 20;

/** The scene an idea names. */
export function sceneNamed(idea: string): NamedScene {
  const text = idea.trim().replace(/\s+/g, " ");
  if (text.length <= TITLE_LENGTH)
    return { title: text.replace(/(?<!\.)\.$/, ""), summary: "" };
  const cut = text.slice(0, TITLE_LENGTH);
  return {
    title: `${cut.replace(/[\s,;:]+\S*$/, "") || cut}…`,
    summary: text,
  };
}

/** What is typed, taken apart: the first line, and a beat for each other. */
export function readPlan(typed: string): { idea: string; beats: string[] } {
  const [idea = "", ...beats] = typed
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim())
    .filter(Boolean);
  return { idea, beats };
}

/**
 * The people a text names, in the order the story has them: by name, alias,
 * or the first word of a name that nobody shares.
 */
export function peopleNamed(story: Story, text: string): string[] {
  const { actors } = activeStory(story);
  const first = (name: string) => name.trim().split(/\s+/)[0] ?? "";
  const says = (name: string) =>
    name.trim() !== "" &&
    new RegExp(
      `(?<![\\p{L}\\p{N}])${name.trim().replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")}(?![\\p{L}\\p{N}])`,
      "u",
    ).test(text);
  return actors
    .filter(({ id, name, aliases }) => {
      const short = first(name);
      const own =
        short.length > 2 &&
        !/^(the|a|an)$/i.test(short) &&
        !actors.some((a) => a.id !== id && first(a.name) === short);
      return [name, ...(aliases ?? []), ...(own ? [short] : [])].some(says);
    })
    .map((a) => a.id);
}

/** Who and what the next scene has: named in the text, or put there. */
export function linksOf(story: Story, next: NextScene): NextLink[] {
  const links = [...peopleIn(story, next.typed), ...next.added].filter(
    (link) =>
      !next.removed.includes(linkKey(link)) &&
      refExists(activeStory(story), link.ref),
  );
  return [...new Map(links.map((link) => [linkKey(link), link])).values()];
}

const peopleIn = (story: Story, text: string): NextLink[] =>
  peopleNamed(story, text).map((id) => ({
    how: "in",
    ref: { kind: "actor", id },
  }));

/** Whether `next` is `text` after an edit that kept its first line, or at
 * least half of it. */
function goesOn(text: string, next: string): boolean {
  if (readPlan(text).idea === readPlan(next).idea) return true;
  const length = Math.min(text.length, next.length);
  let start = 0;
  while (start < length && text[start] === next[start]) start++;
  let end = 0;
  while (end < length - start && text.at(-1 - end) === next.at(-1 - end)) end++;
  return start + end >= text.length / 2;
}

/** What the Brainstorm model is asked, beside the text and the bible. */
export function ideasTask(
  story: Story,
  documentId: string,
  passed: readonly string[],
): string {
  const { scenes } = activeStory(story);
  const at = scenes.findIndex((s) => s.documentId === documentId);
  const list = (head: string, lines: readonly string[]) =>
    lines.length > 0 && `${head}\n${lines.map((l) => `- ${l}`).join("\n")}`;
  const outline = scenes
    .slice(Math.max(0, at + 1 - EARLIER_SCENES), at + 1)
    .map(({ title, summary }) =>
      [title.trim() || "Untitled", summary.trim()].filter(Boolean).join(": "),
    );
  return [
    "Suggest 5 different scenes that could come next. Don’t write any of them.",
    [
      "- Each is one line of at most 12 words that could be the scene’s title and says what happens: who does what.",
      "- Make them differ in kind: a different person acts, a different thing goes wrong, a different truth comes out.",
      "- Prefer what would be fun to read over what is sensible.",
      "- At least two must come out of nowhere and touch nothing listed below.",
      "- Reply with the 5 lines alone. No numbers, no headings, nothing before or after them.",
    ].join("\n"),
    list("The scenes so far, in order:", outline),
    list(
      "Left hanging. An idea may make something happen with one of these. Never remind the author of them:",
      looseThreads(story, at),
    ),
    list(
      "The author passed over these. Suggest something of another kind:",
      passed,
    ),
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function createWhatNext(options: {
  readonly workspace: Workspace;
  readonly bible: Bible;
  readonly manuscript: Manuscript;
  readonly generation: Generation;
  readonly objects: Pick<Objects, "sceneAdded">;
  readonly documentWork: DocumentWork;
}): WhatNext {
  const { workspace, bible, manuscript, generation, objects, documentWork } =
    options;
  const state = createStore<ReadonlyMap<string, NextScene>>(new Map());
  const asked = new Map<
    string,
    { readonly abort: AbortController; readonly passed: readonly string[] }
  >();
  const of = (id: string) => state.get().get(id) ?? NOTHING;
  const change = (id: string, next: Partial<NextScene>) =>
    state.set(new Map(state.get()).set(id, { ...of(id), ...next }));

  /** Saves this scene, and adds and opens the next with its plan. */
  const prepare = async (
    id: string,
    session: DocumentSession,
    sceneId: string,
    { idea, beats, links }: Plan,
    opener?: HTMLElement,
  ) => {
    const refuse = (problem: string) => {
      change(id, { problem });
      return null;
    };
    // The new scene is written from this one as it is saved.
    const saved = await session.flush();
    if (saved.kind !== "saved")
      return refuse(
        "This scene hasn’t saved yet, so the next one wasn’t added.",
      );
    const named = {
      ...sceneNamed(idea),
      actors: links.flatMap(({ how, ref }) => (how === "in" ? [ref.id] : [])),
      paysOff: links.flatMap(({ how, ref }) =>
        how === "paysOff" ? [ref] : [],
      ),
    };
    const made = await manuscript.createScene(
      { kind: "after", id: sceneId },
      opener,
      named,
    );
    // Why not is said where every new scene says it.
    if (made.isErr()) return null;
    const { documentId } = made.value;
    // What was typed and offered stays, for Undo to come back to.
    asked.get(id)?.abort.abort();
    // Adding it leaves the page alone when the writer has gone elsewhere
    // meanwhile. They still asked for it, so it is written out of sight.
    const opened = await workspace.commands.openDocument(documentId, {
      background: true,
    });
    if (opened.isErr())
      return refuse(
        `The scene was added but not written. ${describeCommandError(opened.error)}`,
      );
    const added = workspace.session(documentId);
    if (!added) return null;
    const controller = getPassagesController(added);
    await controller.ready();
    for (const name of beats) {
      // They come with the scene, and Ctrl+Z in it is for what follows.
      const beat = await controller.createBeat({ name }, undefined, undefined, {
        by: "app",
      });
      if (beat.isErr())
        return refuse(
          `The scene was added without all of its beats. ${describePassageError(beat.error)}`,
        );
    }
    return { documentId, title: named.title, added };
  };

  /** The documents whose next scene is being added. */
  const making = new Set<string>();
  const make = async (
    id: string,
    plan: Plan,
    write: boolean,
    opener?: HTMLElement,
  ) => {
    const session = workspace.session(id);
    const reading = bible.state.get();
    if (!session || session.readOnly || !plan.idea.trim()) return;
    if (reading.kind !== "ready" || manuscript.creation.get().pending) return;
    const scene = sceneOfDocument(reading.story, id);
    if (!scene || making.has(id)) return;
    if (write && !generation.profile.get())
      return change(id, {
        problem: "Choose a Writing model in Settings first.",
      });
    change(id, { problem: null });
    making.add(id);
    const ready = await prepare(id, session, scene.id, plan, opener).finally(
      () => making.delete(id),
    );
    if (!ready) return;
    const { documentId, title, added } = ready;
    const slot = draftingSlot(documentWork, documentId);
    const run = new AbortController();
    const written = !write
      ? Promise.resolve()
      : plan.beats.length > 0
        ? draftUnwritten(slot, generation, added, run.signal)
        : generation.generateNext(documentId);
    objects.sceneAdded(documentId, title, id, async () => {
      const arriving = generation.active(documentId).get() !== null;
      run.abort();
      slot.state.get().stop?.();
      await generation.stop(documentId);
      // Stopped while its request was being saved, it is busy until then.
      await written;
      // It would say that the text so far is kept.
      if (arriving) generation.dismissNotice();
    });
    await written;
  };

  return {
    state,
    of,
    type(id, typed) {
      const { typed: before, added, removed } = of(id);
      const reading = bible.state.get();
      const story = reading.kind === "ready" ? reading.story : null;
      const named = story ? peopleIn(story, typed).map(linkKey) : [];
      // What was chosen for one plan is not for the next.
      const same = typed.trim() !== "" && goesOn(before, typed);
      change(id, {
        typed,
        added: same || before.trim() === "" ? added : [],
        removed: same ? removed.filter((key) => named.includes(key)) : [],
      });
    },
    link(id, link, on) {
      const { added, removed } = of(id);
      const key = linkKey(link);
      const others = added.filter((l) => linkKey(l) !== key);
      const kept = removed.filter((k) => k !== key);
      change(id, {
        added: on ? [...others, link] : others,
        removed: on ? kept : [...kept, key],
      });
    },

    async suggest(id) {
      const session = workspace.session(id);
      const reading = bible.state.get();
      const before = of(id);
      if (!session || session.readOnly || before.state === "asking") return;
      if (reading.kind !== "ready") return;
      const abort = new AbortController();
      const passed = [...(asked.get(id)?.passed ?? []), ...before.ideas].slice(
        -PASSED,
      );
      asked.set(id, { abort, passed });
      const show = (next: Partial<NextScene>) => {
        if (asked.get(id)?.abort === abort) change(id, next);
      };
      show({ state: "asking", ideas: [], problem: null });
      let text = "";
      const offer = (whole: boolean) => {
        const ideas = readIdeas(text, whole).filter((i) => !passed.includes(i));
        show({ ideas });
        return ideas.length;
      };
      const last = session.editor.children.at(-1)?.id;
      const reply = await generation.tryText(
        session,
        ideasTask(reading.story, id, passed),
        true,
        abort.signal,
        (delta) => {
          text += delta;
          if (delta.includes("\n")) offer(false);
        },
        typeof last === "string" ? last : undefined,
      );
      // A last line cut short by Stop is no idea.
      const count = offer(reply.ok);
      show({
        state: "ready",
        problem: abort.signal.aborted
          ? null
          : !reply.ok
            ? reply.problem
            : count === 0
              ? "The model returned no ideas."
              : null,
      });
    },

    stop: (id) => asked.get(id)?.abort.abort(),

    write(id, idea, opener) {
      const reading = bible.state.get();
      if (reading.kind !== "ready") return Promise.resolve();
      const links = peopleIn(reading.story, idea);
      return make(id, { idea, beats: [], links }, true, opener);
    },

    add(id, how, opener) {
      const reading = bible.state.get();
      if (reading.kind !== "ready") return Promise.resolve();
      const next = of(id);
      const plan = {
        ...readPlan(next.typed),
        links: linksOf(reading.story, next),
      };
      return make(id, plan, how === "write", opener);
    },
  };
}
