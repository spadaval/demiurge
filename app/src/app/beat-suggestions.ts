/**
 * Beats for text that was written without any. The model reads the scene's
 * paragraphs and says what happens in each run of them; nothing is saved
 * until the writer keeps the result.
 */
import { joinUndoSteps } from "~/editor/passage-plugin";
import type { DocumentSession } from "~/workspace/document-session";
import type { DocumentWork } from "./document-work";
import type { Generation } from "./generation";
import { getPassagesController } from "./passages-controller";
import { describePassageError, topBlockText } from "./passages-model";

export interface SuggestedBeat {
  readonly name: string;
  /** The paragraphs it is about. */
  readonly blocks: readonly string[];
}

export interface BeatSuggestions {
  readonly stop: (() => void) | null;
  readonly beats: readonly SuggestedBeat[];
  readonly problem: string;
}

const NONE: BeatSuggestions = { stop: null, beats: [], problem: "" };

export const suggestionsSlot = (work: DocumentWork, documentId: string) =>
  work.slot<BeatSuggestions>(documentId, "beat-suggestions", {
    title: "Suggested beats",
    panel: "beats",
    initial: () => NONE,
    pending: ({ stop, beats, problem }) =>
      stop !== null || beats.length > 0 || problem !== "",
    busy: ({ stop }) => stop !== null,
  });
type Slot = ReturnType<typeof suggestionsSlot>;

/** The scene's paragraphs with words in them, numbered from 1 for the model. */
const paragraphsOf = (session: DocumentSession) =>
  getPassagesController(session)
    .state.get()
    .liveBlocks.map((block) => ({
      id: block.id,
      text: topBlockText(block).trim(),
    }))
    .filter(({ text }) => text !== "");

const brief = (paragraphs: readonly { readonly text: string }[]) =>
  [
    "Say what happens in this scene as a short list of beats. A beat is one thing that happens or changes, told in one plain sentence in the present tense. Most beats cover several paragraphs.",
    "Answer with the beats alone, one on each line, as the number of the paragraph it starts at, a colon, and the sentence. The first starts at 1. Don’t add anything that isn’t in the text.",
    paragraphs.map(({ text }, i) => `[${i + 1}] ${text}`).join("\n\n"),
  ].join("\n\n");

/** Reads `3: She lies about it.` lines into beats over the paragraphs. */
export function readBeats(
  text: string,
  ids: readonly string[],
): SuggestedBeat[] {
  const starts = new Map<number, string>();
  for (const line of text.split("\n")) {
    // The list may come numbered in other ways, or set in bold.
    const found = /^\W*(\d+)\W*[:.)\]][\s*]*(.+?)[\s*]*$/.exec(line);
    const at = Number(found?.[1]) - 1;
    if (found?.[2] && at >= 0 && at < ids.length && !starts.has(at))
      starts.set(at, found[2]);
  }
  const ordered = [...starts].sort(([a], [b]) => a - b);
  return ordered.map(([at, name], i) => ({
    name,
    // Whatever comes before the first is part of it.
    blocks: ids.slice(i === 0 ? 0 : at, ordered[i + 1]?.[0]),
  }));
}

export async function suggestBeats(
  slot: Slot,
  generation: Generation,
): Promise<void> {
  if (slot.busy()) return;
  const control = new AbortController();
  slot.state.set({ ...NONE, stop: () => control.abort() });
  let next: BeatSuggestions = NONE;
  await slot.operate(async (session) => {
    await getPassagesController(session).ready();
    const paragraphs = paragraphsOf(session);
    if (paragraphs.length === 0) return;
    const result = await generation.tryText(
      session,
      brief(paragraphs),
      false,
      control.signal,
      () => {},
    );
    if (control.signal.aborted) return;
    if (!result.ok) {
      next = { ...NONE, problem: result.problem };
      return;
    }
    const beats = readBeats(
      result.text,
      paragraphs.map(({ id }) => id),
    );
    next =
      beats.length > 0
        ? { ...NONE, beats }
        : { ...NONE, problem: "The model’s answer had no beats in it." };
  });
  slot.state.set(next);
}

/** Saves the suggested beats, over what is left of their paragraphs. */
export async function keepSuggestions(
  slot: Slot,
  session: DocumentSession,
): Promise<void> {
  const controller = getPassagesController(session);
  const { beats } = slot.state.get();
  const { editor } = session;
  const from = editor.history.undos.length;
  for (const [i, beat] of beats.entries()) {
    const { anchors, liveBlocks } = controller.state.get();
    const free = beat.blocks.filter(
      (id) =>
        liveBlocks.some((block) => block.id === id) &&
        (anchors[id] ?? null) === null,
    );
    // Its text went while the writer was deciding: it would be unwritten.
    if (free.length === 0) continue;
    const made = await controller.createBeat({ name: beat.name }, free);
    if (made.isErr()) {
      joinUndoSteps(editor, from);
      slot.state.set({
        ...NONE,
        beats: beats.slice(i),
        problem: describePassageError(made.error),
      });
      return;
    }
  }
  joinUndoSteps(editor, from);
  slot.state.set(NONE);
}

export const dropSuggestions = (slot: Slot) => slot.state.set(NONE);
