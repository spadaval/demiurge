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
  setPlan,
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
import { type Beat, topBlockText } from "./passages-model";
import { beatBrief } from "./writing-work";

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
    "Otherwise answer with the plan alone, each line with its label as it is here. Change only what is no longer true, in as few words as you can, and add nothing that isn’t in the passage. What happens is one plain sentence in the present tense.",
    `The plan:\n${linesOf(beat)}`,
    before.trim() && `The passage before:\n${before}`,
    `The passage now:\n${now}`,
  ]
    .filter(Boolean)
    .join("\n\n");

/** Reads the model's answer: a changed beat, or null for one that stands. */
export function readTold(text: string, beat: BeatDraft): BeatDraft | null {
  const told = { ...beat };
  for (const line of text.split("\n"))
    for (const [field, label] of FIELDS) {
      const found = new RegExp(
        `^\\W*${label}\\W*:[\\s*]*(.+?)[\\s*]*$`,
        "i",
      ).exec(line);
      // A line the plan didn't have is not the model's to add.
      if (found?.[1] && beat[field] !== "") told[field] = found[1];
    }
  return linesOf(told) === linesOf(beat) ? null : told;
}

const textOf = (state: PassagesState, beatId: string) =>
  beatAnchoredBlocks(state, beatId).map(topBlockText).join("\n\n");

/** The words alone: new commas and capitals are no news to a beat. */
const wordsOf = (text: string) =>
  (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");

/** A beat's text as it was when the beat was last known to tell it. */
interface Seen {
  readonly text: string;
  readonly version: string;
}

/** Whether a draft took the text's place since, which has a plan of its own.
 * Splitting a draft's paragraphs only takes it out of the drafts. */
const swapped = (state: PassagesState, beatId: string, seen: Seen) => {
  const version = versionOf(state, beatId);
  return version !== beatId && version !== seen.version;
};

/** Changes the beat if its text, changed since `seen`, no longer fits it.
 * False when that isn't known, so that it is asked again. */
async function tellBeat(
  work: DocumentWork,
  generation: Generation,
  documentId: string,
  beatId: string,
  seen: Seen,
  signal: AbortSignal,
): Promise<boolean> {
  const slot = tellingSlot(work, documentId);
  const drafting = draftingSlot(work, documentId);
  const done = await slot.operate(async (session) => {
    await writingEnds(drafting, generation, documentId);
    const controller = getPassagesController(session);
    const state = controller.state.get();
    const beat = state.beats.find((b) => b.id === beatId);
    const text = textOf(state, beatId);
    // Another version came in meanwhile, which has a plan of its own.
    if (!beat || !text.trim() || swapped(state, beatId, seen)) return true;
    if (signal.aborted) return false;
    const result = await generation.tryText(
      session,
      tellBrief(beat, seen.text, text),
      false,
      signal,
      () => {},
      beatAnchoredBlocks(state, beatId).at(-1)?.id,
    );
    if (!result.ok) return false;
    const then = controller.state.get();
    // What the writer touched since is newer than the answer.
    if (
      textOf(then, beatId) !== text ||
      then.beats.find((b) => b.id === beatId) !== beat ||
      signal.aborted ||
      drafting.busy() ||
      beatSlot(work, documentId).state.get().editing?.id === beatId
    )
      return false;
    const from = beatDraft(beat);
    const told = readTold(result.text, from);
    if (!told && !/\bsame\b/i.test(result.text)) return false;
    const to = beatBrief({ ...beat, ...told });
    setPlan(drafting, then, beatId, to);
    const { id: _, ...patch } = told ?? from;
    const saved = await controller.updateBeat(beatId, {
      ...patch,
      outdated: false,
    });
    if (told && saved.isOk())
      slot.state.set({
        told: { ...slot.state.get().told, [beatId]: { from, to } },
      });
    return true;
  });
  return done ?? false;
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
  useEffect(() => {
    if (status === "ready")
      noteOpened(draftingSlot(documentWork, documentId), passages);
  }, [status, passages, documentWork, documentId]);
  /** Focus is elsewhere in this window; the caret keeps its place. */
  const [away, setAway] = useState(false);
  const beatId = away || !caretBlock ? null : (anchors[caretBlock] ?? null);

  const seen = useRef(new Map<string, Seen>());
  const asking = useRef(new Map<string, AbortController>());
  const at = useRef<string | null>(null);

  const look = (id: string): Seen => {
    const state = controller.state.get();
    return { text: textOf(state, id), version: versionOf(state, id) };
  };
  const leave = useRef(() => {});
  leave.current = () => {
    const id = at.current;
    const before = id === null ? undefined : seen.current.get(id);
    at.current = null;
    if (id === null || !before) return;
    const now = look(id);
    if (
      wordsOf(now.text) === wordsOf(before.text) ||
      swapped(controller.state.get(), id, before)
    ) {
      seen.current.delete(id);
      return;
    }
    if (!generation.profile.get()) return;
    asking.current.get(id)?.abort();
    const control = new AbortController();
    asking.current.set(id, control);
    void tellBeat(
      documentWork,
      generation,
      documentId,
      id,
      before,
      control.signal,
    ).then((known) => {
      if (asking.current.get(id) !== control) return;
      asking.current.delete(id);
      if (!known) return;
      if (at.current === id) seen.current.set(id, now);
      else seen.current.delete(id);
    });
  };

  const enter = useRef((_id: string | null) => {});
  enter.current = (id) => {
    if (id === at.current) return;
    leave.current();
    at.current = id;
    if (id !== null && !seen.current.has(id)) seen.current.set(id, look(id));
  };
  useEffect(() => enter.current(beatId), [beatId]);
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
      leave.current();
    };
  }, [editor]);
  return null;
}
