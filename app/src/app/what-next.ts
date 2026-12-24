/**
 * What happens next, at the end of the manuscript: a name for the next scene,
 * the writer's own or one the Brainstorm model offers, becomes that scene and
 * its text in one press.
 *
 * What the story has left hanging goes to the model as material for ideas. It
 * is never shown as something to fix, and some of the ideas are asked to
 * ignore it, so the story isn't only ever tidied.
 */

import { formatRef, parseRef } from "~/story/refs";
import { sceneOfDocument } from "~/story/scenes";
import { type Ref, refExists, type Story } from "~/story/story";
import { looseThreads } from "~/story/threads";
import { activeStory } from "~/story/trash";
import { readIdeas } from "~/trees/request";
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
  /** Refs the writer added to what the text names, and those they took off. */
  readonly added: readonly string[];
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
  link(documentId: string, ref: Ref, on: boolean): void;
  /** Adds the scene an idea names after this document's, and writes it. */
  write(documentId: string, idea: string, opener?: HTMLElement): Promise<void>;
  /** The same for what is typed, or only adds it, to go on planning. */
  add(
    documentId: string,
    how: "write" | "plan",
    opener?: HTMLElement,
  ): Promise<void>;
}

interface Plan {
  readonly idea: string;
  readonly beats: readonly string[];
  readonly links: readonly Ref[];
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
export function linksOf(story: Story, next: NextScene): Ref[] {
  const refs = [
    ...peopleNamed(story, next.typed).map((id) => `actor:${id}`),
    ...next.added,
  ];
  return [...new Set(refs)]
    .filter((ref) => !next.removed.includes(ref))
    .flatMap((ref) => parseRef(ref).unwrapOr(null) ?? [])
    .filter((ref) => refExists(activeStory(story), ref));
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

  const make = async (
    id: string,
    { idea, beats, links }: Plan,
    write: boolean,
    opener?: HTMLElement,
  ) => {
    const session = workspace.session(id);
    const reading = bible.state.get();
    if (!session || session.readOnly || !idea.trim()) return;
    if (reading.kind !== "ready" || manuscript.creation.get().pending) return;
    const scene = sceneOfDocument(reading.story, id);
    if (!scene) return;
    if (write && !generation.profile.get())
      return change(id, {
        problem: "Choose a Writing model in Settings first.",
      });
    change(id, { problem: null });
    // The new scene is written from this one as it is saved.
    const saved = await session.flush();
    if (saved.kind !== "saved")
      return change(id, {
        problem: "This scene hasn’t saved yet, so the next one wasn’t added.",
      });
    const named = {
      ...sceneNamed(idea),
      actors: links.flatMap((r) => (r.kind === "actor" ? [r.id] : [])),
      paysOff: links.filter((r) => r.kind !== "actor"),
    };
    const made = await manuscript.createScene(
      { kind: "after", id: scene.id },
      opener,
      named,
    );
    // Why not is said where every new scene says it.
    if (made.isErr()) return;
    const { documentId } = made.value;
    // What was typed and offered stays, for Undo to come back to.
    asked.get(id)?.abort.abort();
    // Adding it leaves the page alone when the writer has gone elsewhere
    // meanwhile. They still asked for it, so it is written out of sight.
    const opened = await workspace.commands.openDocument(documentId, {
      background: true,
    });
    if (opened.isErr())
      return change(id, {
        problem: `The scene was added but not written. ${describeCommandError(opened.error)}`,
      });
    const added = workspace.session(documentId);
    if (!added) return;
    const controller = getPassagesController(added);
    await controller.ready();
    for (const name of beats) {
      const beat = await controller.createBeat({ name });
      if (beat.isErr())
        return change(id, {
          problem: `The scene was added without all of its beats. ${describePassageError(beat.error)}`,
        });
    }
    const slot = draftingSlot(documentWork, documentId);
    const written = !write
      ? Promise.resolve()
      : beats.length > 0
        ? draftUnwritten(slot, generation, added)
        : generation.generateNext(documentId);
    objects.sceneAdded(documentId, named.title, id, async () => {
      const arriving = generation.active(documentId).get() !== null;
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
    type: (id, typed) => change(id, { typed }),
    link(id, ref, on) {
      const { added, removed } = of(id);
      const key = formatRef(ref);
      const rest = (refs: readonly string[]) => refs.filter((r) => r !== key);
      change(id, {
        added: on ? [...rest(added), key] : rest(added),
        removed: on ? rest(removed) : [...rest(removed), key],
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
      const links = peopleNamed(reading.story, idea).map(
        (actor): Ref => ({ kind: "actor", id: actor }),
      );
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
