/**
 * What happens next, at the end of the manuscript: a name for the next scene,
 * the writer's own or one the Brainstorm model offers, becomes that scene and
 * its text in one press.
 *
 * What the story has left hanging goes to the model as material for ideas. It
 * is never shown as something to fix, and some of the ideas are asked to
 * ignore it, so the story isn't only ever tidied.
 */
import { sceneOfDocument } from "~/story/scenes";
import type { Story } from "~/story/story";
import { looseThreads } from "~/story/threads";
import { activeStory } from "~/story/trash";
import { readIdeas } from "~/trees/request";
import { createStore, type Store } from "~/workspace/store";
import type { Workspace } from "~/workspace/workspace";
import type { Bible } from "./bible";
import { describeCommandError } from "./environment";
import type { Generation } from "./generation";
import type { Manuscript } from "./manuscript";
import type { Objects } from "./objects";
import type { NamedScene } from "./scene-creation";

export interface NextScene {
  /** What is typed in the field. */
  readonly typed: string;
  readonly ideas: readonly string[];
  /** Whether the Brainstorm model was asked since the page was opened. */
  readonly state: "idle" | "asking" | "ready";
  readonly problem: string | null;
}

const NOTHING: NextScene = {
  typed: "",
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
  /** Adds the scene after this document's, opens it and writes it. */
  write(documentId: string, idea: string, opener?: HTMLElement): Promise<void>;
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
}): WhatNext {
  const { workspace, bible, manuscript, generation, objects } = options;
  const state = createStore<ReadonlyMap<string, NextScene>>(new Map());
  const asked = new Map<
    string,
    { readonly abort: AbortController; readonly passed: readonly string[] }
  >();
  const of = (id: string) => state.get().get(id) ?? NOTHING;
  const change = (id: string, next: Partial<NextScene>) =>
    state.set(new Map(state.get()).set(id, { ...of(id), ...next }));

  return {
    state,
    of,
    type: (id, typed) => change(id, { typed }),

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

    async write(id, idea, opener) {
      const session = workspace.session(id);
      const reading = bible.state.get();
      if (!session || session.readOnly || !idea.trim()) return;
      if (reading.kind !== "ready" || manuscript.creation.get().pending) return;
      const scene = sceneOfDocument(reading.story, id);
      if (!scene) return;
      if (!generation.profile.get())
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
      const named = sceneNamed(idea);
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
      const written = generation.generateNext(documentId);
      objects.sceneAdded(documentId, named.title, id, async () => {
        const arriving = generation.active(documentId).get() !== null;
        await generation.stop(documentId);
        // Stopped while its request was being saved, it is busy until then.
        await written;
        // It would say that the text so far is kept.
        if (arriving) generation.dismissNotice();
      });
      await written;
    },
  };
}
