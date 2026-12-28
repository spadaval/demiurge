/**
 * The text of a beat changed by hand, and the beat to match. When the caret
 * leaves text the writer has changed, the model says whether the beat still
 * tells what happens in it, and changes the beat if it doesn't. The text is
 * what the writer just touched, so it is never changed here.
 */
import { useEditorSelector } from "platejs/react";
import { useEffect, useRef, useState } from "react";
import type { DocumentSession } from "~/workspace/document-session";
import {
  draftingSlot,
  noteOpened,
  seeText,
  setPlan,
  textOfBeat,
  versionOf,
  writingEnds,
} from "./beat-drafting";
import { type BeatDraft, beatDraft, beatSlot } from "./beat-work";
import type { DocumentWork } from "./document-work";
import type { Generation } from "./generation";
import { useServices, useStore } from "./hooks";
import {
  beatAnchoredBlocks,
  getPassagesController,
  type PassagesState,
} from "./passages-controller";
import type { Beat } from "./passages-model";
import { beatBrief, type SeenText, updateWriting } from "./writing-work";

export interface BeatTelling {
  /** What each beat said before it was changed to match its text, and what it
   * says since, until the writer has seen it. */
  readonly told: Readonly<
    Record<string, { readonly from: BeatDraft; readonly to: string }>
  >;
}

export const tellingSlot = (work: DocumentWork, documentId: string) =>
  work.slot<BeatTelling>(documentId, "beat-telling", {
    title: "Beat",
    panel: "beats",
    initial: () => ({ told: {} }),
    pending: () => false,
  });

/** The writer has seen a beat's change, or taken it back. */
export function settleTold(work: DocumentWork, documentId: string, id: string) {
  const { state } = tellingSlot(work, documentId);
  const { [id]: _, ...told } = state.get().told;
  state.set({ told });
}

const FIELDS = [
  ["name", "What happens"],
  ["summary", "Detail"],
  ["purpose", "Purpose"],
  ["learns", "The reader learns"],
  ["holdsBack", "Keep hidden"],
] as const;

const linesOf = (beat: BeatDraft | Beat) =>
  FIELDS.filter(([field]) => beat[field] !== "")
    .map(([field, label]) => `${label}: ${beat[field].replace(/\s+/g, " ")}`)
    .join("\n");

const tellBrief = (beat: Beat, before: string, now: string) =>
  [
    "The writer has changed a passage of this scene by hand, and its plan is to say what happens in it now. If every line of the plan is still true of the passage, answer with the one word SAME. It is still true when only the wording changed, or something the plan doesn’t mention.",
    "Otherwise answer with the plan alone, each line with its label as it is here. Change only what is no longer true, in as few words as you can, and add nothing that isn’t in the passage. What happens is one plain sentence in the present tense. If another line no longer holds at all, as when the passage now gives away what was to be kept hidden, write its label and NONE.",
    `The plan:\n${linesOf(beat)}`,
    before.trim() && `The passage before:\n${before}`,
    `The passage now:\n${now}`,
  ]
    .filter(Boolean)
    .join("\n\n");

/**
 * Reads the model's answer: a changed beat, null for one that stands, or
 * undefined if it can't be read. A line left out stands.
 */
export function readTold(
  text: string,
  beat: BeatDraft,
): BeatDraft | null | undefined {
  const told = { ...beat };
  let read = /^\W*same\W*$/i.test(text);
  for (const line of text.split("\n"))
    for (const [field, label] of FIELDS) {
      const found = new RegExp(
        `^\\W*${label}\\W*:[\\s*]*(.*?)[\\s*]*$`,
        "i",
      ).exec(line);
      // A line the plan didn't have is not the model's to add.
      if (!found || beat[field] === "") continue;
      const gone = /^(none|nothing)?\W*$/i.test(found[1] ?? "");
      // Every beat says what happens.
      if (gone && field === "name") continue;
      told[field] = gone ? "" : (found[1] ?? "");
      read = true;
    }
  if (!read) return undefined;
  return linesOf(told) === linesOf(beat) ? null : told;
}

/** The words alone: new commas and capitals are no news to a beat. */
const wordsOf = (text: string) =>
  (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");

/** Whether a draft took the text's place since, which has a plan of its own.
 * Splitting a draft's paragraphs only takes it out of the drafts. */
const swapped = (state: PassagesState, beatId: string, seen: SeenText) => {
  const version = versionOf(state, beatId);
  return version !== beatId && version !== seen.version;
};

/** Changes the beat if its text, changed since it was seen, no longer fits it.
 * Until that is known the text is owed, and is asked about again. */
async function tellBeat(
  work: DocumentWork,
  generation: Generation,
  documentId: string,
  beatId: string,
  signal: AbortSignal,
): Promise<void> {
  const slot = tellingSlot(work, documentId);
  const drafting = draftingSlot(work, documentId);
  await slot.operate(async (session) => {
    await writingEnds(drafting, generation, documentId);
    const controller = getPassagesController(session);
    const state = controller.state.get();
    const beat = state.beats.find((b) => b.id === beatId);
    const text = textOfBeat(state, beatId);
    const seen = drafting.state.get().seen[beatId];
    // Settled, or taken away, while this waited.
    if (signal.aborted || !beat || !seen?.owed) return;
    if (!text.trim() || swapped(state, beatId, seen)) {
      seeText(drafting, state, [beatId]);
      return;
    }
    const result = await generation.tryText(
      session,
      tellBrief(beat, seen.text, text),
      false,
      signal,
      () => {},
      beatAnchoredBlocks(state, beatId).at(-1)?.id,
      undefined,
      beatId,
    );
    if (!result.ok) return;
    const then = controller.state.get();
    // What the writer touched since is newer than the answer.
    if (
      textOfBeat(then, beatId) !== text ||
      then.beats.find((b) => b.id === beatId) !== beat ||
      signal.aborted ||
      drafting.busy() ||
      beatSlot(work, documentId).state.get().editing?.id === beatId
    )
      return;
    const from = beatDraft(beat);
    const told = readTold(result.text, from);
    if (told === undefined) return;
    const to = beatBrief({ ...beat, ...told });
    setPlan(drafting, then, beatId, to);
    seeText(drafting, then, [beatId]);
    if (told)
      slot.state.set({
        told: { ...slot.state.get().told, [beatId]: { from, to } },
      });
    const { id: _, ...patch } = told ?? from;
    await controller.updateBeat(
      beatId,
      { ...patch, outdated: false },
      { by: "app" },
    );
  });
}

/** Keeps a scene's beats telling its text, whether they are shown or not. */
export function BeatTelling({ session }: { session: DocumentSession }) {
  const { documentWork, generation } = useServices();
  const { documentId, editor } = session;
  const controller = getPassagesController(session);
  const passages = useStore(controller.state);
  const { anchors, status } = passages;
  const caretBlock = useEditorSelector((current) => {
    const top = current.children[current.selection?.focus.path[0] ?? -1];
    return typeof top?.id === "string" ? top.id : null;
  }, []);
  const drafting = draftingSlot(documentWork, documentId);
  /** The beats seen since this page was opened. */
  const known = useRef(new Set<string>());
  useEffect(() => {
    if (status !== "ready") return;
    noteOpened(drafting, passages);
    const fresh = passages.beats
      .map(({ id }) => id)
      .filter((id) => !known.current.has(id));
    if (fresh.length === 0) return;
    for (const id of fresh) known.current.add(id);
    // What changed while the page was closed is not the writer's, unless it
    // was asked about and never answered.
    const { seen } = drafting.state.get();
    seeText(
      drafting,
      passages,
      fresh.filter((id) => !seen[id]?.owed),
    );
  }, [status, passages, drafting]);
  /** Focus is elsewhere in this window; the caret keeps its place. */
  const [away, setAway] = useState(false);
  const beatId = away || !caretBlock ? null : (anchors[caretBlock] ?? null);

  /** The question open for each beat, and the text it is about. */
  const asking = useRef(new Map<string, AbortController>());
  const asked = useRef(new Map<string, string>());
  /**
   * Asks about every beat whose text has changed but the one being written.
   * An edit can reach beats the caret was never in: Undo does, and so does
   * deleting from one beat into the next.
   */
  const settle = useRef((_writing: string | null) => {});
  settle.current = (writing) => {
    const state = controller.state.get();
    const { seen } = drafting.state.get();
    for (const { id } of state.beats) {
      const before = seen[id];
      if (id === writing) continue;
      if (!before) {
        seeText(drafting, state, [id]);
        continue;
      }
      const text = textOfBeat(state, id);
      if (text === before.text && !before.owed) continue;
      if (
        wordsOf(text) === wordsOf(before.text) ||
        swapped(state, id, before)
      ) {
        asking.current.get(id)?.abort();
        seeText(drafting, state, [id]);
        continue;
      }
      // The same question is on its way.
      const running = asking.current.get(id);
      if (
        !generation.profile.get() ||
        (running && asked.current.get(id) === text)
      )
        continue;
      running?.abort();
      const control = new AbortController();
      asking.current.set(id, control);
      asked.current.set(id, text);
      updateWriting(drafting, {
        seen: {
          ...drafting.state.get().seen,
          [id]: { ...before, owed: true },
        },
      });
      void tellBeat(
        documentWork,
        generation,
        documentId,
        id,
        control.signal,
      ).then(() => {
        if (asking.current.get(id) === control) asking.current.delete(id);
      });
    }
  };
  useEffect(() => settle.current(beatId), [beatId]);
  useEffect(() => {
    const inProse = (event: FocusEvent) =>
      event.target instanceof Element &&
      event.target.closest("[data-slate-editor]") ===
        editor.api.toDOMNode(editor);
    const out = (event: FocusEvent) => {
      // Another window, not another place on the page.
      if (inProse(event) && document.hasFocus()) setAway(true);
    };
    const back = (event: FocusEvent) => {
      if (inProse(event)) setAway(false);
    };
    document.addEventListener("focusout", out);
    document.addEventListener("focusin", back);
    return () => {
      document.removeEventListener("focusout", out);
      document.removeEventListener("focusin", back);
      // The page is left, with the caret still in the text.
      settle.current(null);
    };
  }, [editor]);
  return null;
}
