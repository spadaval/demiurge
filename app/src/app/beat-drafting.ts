/**
 * Drafting a beat: the model writes its text, which goes straight into the
 * page. A beat with text keeps it as an earlier draft. The request, the
 * checks that the page hasn't changed meanwhile, saving and retrying are
 * those of Write & revise (`writing-work.ts`), in a slot of their own.
 */
import type { DocumentSession } from "~/workspace/document-session";
import type { DocumentWork } from "./document-work";
import type { Generation } from "./generation";
import {
  beatAnchoredBlocks,
  getPassagesController,
  type PassagesState,
} from "./passages-controller";
import {
  type Beat,
  branchOfBlocks,
  type PassageBranch,
  topBlockText,
} from "./passages-model";
import {
  applyWriting,
  beatBrief,
  changedPassage,
  hasText,
  retarget,
  runWriting,
  sameBeat,
  updateWriting,
  type WritingDraft,
  type WritingSlot,
  writingSlot,
} from "./writing-work";

export const draftingSlot = (work: DocumentWork, documentId: string) =>
  writingSlot(work, documentId, "drafting");

/** The beats with nothing written for them, in order. */
export const unwrittenBeats = (state: PassagesState): readonly Beat[] =>
  state.beats.filter((beat) => !hasText(beatAnchoredBlocks(state, beat.id)));

/**
 * The top-level block a beat's text goes after: its own last one, or the one
 * before the next beat that has a place. Null puts it first in the document.
 */
export function placeOfBeat(
  state: PassagesState,
  beatId: string,
): string | null {
  const own = beatAnchoredBlocks(state, beatId).at(-1);
  if (own) return own.id;
  const later = new Set(
    state.beats
      .slice(state.beats.findIndex((b) => b.id === beatId) + 1)
      .map((b) => b.id),
  );
  const next = state.liveBlocks.findIndex((block) =>
    later.has(state.anchors[block.id] ?? ""),
  );
  return next === -1
    ? (state.liveBlocks.at(-1)?.id ?? null)
    : (state.liveBlocks[next - 1]?.id ?? null);
}

/** The drafts of a beat: the versions of exactly the text it has. */
export const draftsOf = (
  state: PassagesState,
  beatId: string,
): Extract<PassageBranch, { kind: "blocks" }> | undefined =>
  branchOfBlocks(
    state.branches,
    beatAnchoredBlocks(state, beatId).map((b) => b.id),
  );

/** What the model is asked: the beat in the scene's plan, and any note. */
export function draftBrief(state: PassagesState, beat: Beat, note: string) {
  const at = state.beats.findIndex((b) => b.id === beat.id);
  const plan = (beats: readonly Beat[]) =>
    beats.map((b) => `- ${b.name}`).join("\n");
  const before = state.beats.slice(0, at);
  const after = state.beats.slice(at + 1);
  const now = beatAnchoredBlocks(state, beat.id);
  const written = hasText(now);
  return [
    written
      ? "Write a new draft of this beat of the scene. Yours replaces the current draft below. Return the passage alone."
      : "Write this beat of the scene, and end where it ends. Return the passage alone.",
    `The beat:\n${beatBrief(beat)}`,
    before.length > 0 && `What happens before it:\n${plan(before)}`,
    after.length > 0 &&
      `What happens later. Don’t write any of it or give it away:\n${plan(after)}`,
    !written &&
      placeOfBeat(state, beat.id) === null &&
      "It opens the scene, ahead of the text you have.",
    // The paragraphs of AI text are one block, a line each.
    written &&
      `The current draft:\n${now
        .map((block) =>
          block.type === "ai_segment"
            ? topBlockText(block).replaceAll("\n", "\n\n")
            : topBlockText(block),
        )
        .join("\n\n")}`,
    note.trim() && `What the new draft must do differently:\n${note.trim()}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Drafts one beat into the page. False when nothing new went in. */
export async function draftBeat(
  slot: WritingSlot,
  generation: Generation,
  session: DocumentSession,
  beatId: string,
  note = "",
  /** Leave the beat alone if it has text by now. */
  onlyUnwritten = false,
): Promise<boolean> {
  if (slot.busy() || session.readOnly) return false;
  const controller = getPassagesController(session);
  await controller.ready();
  const state = controller.state.get();
  const beat = state.beats.find((b) => b.id === beatId);
  if (!beat) return false;
  if (onlyUnwritten && hasText(beatAnchoredBlocks(state, beatId))) return true;
  if (generation.active(session.documentId).get() !== null) {
    updateWriting(slot, {
      beatId,
      problem: "Other text is being written in this scene. Wait or stop it.",
    });
    return false;
  }
  // One already in the page needs no more than saving. One kept out of it is
  // the only copy, and stays on its beat until it is used or dismissed.
  const kept = slot.state
    .get()
    .drafts.filter((d) => d.beatId !== beatId || !(d.inserted || d.replaced));
  updateWriting(slot, {
    job: "Draft beat",
    beatId,
    direction: note,
    excerpt: "",
    selection: null,
    selectionStamp: null,
    drafts: kept,
    attempts: [],
  });
  await runWriting(slot, generation, {
    brief: draftBrief(state, beat, note),
    after: placeOfBeat(state, beatId),
  });
  const draft = slot.state.get().drafts.find((d) => !kept.includes(d));
  return draft !== undefined && placeDraft(slot, session, draft);
}

/**
 * Puts a beat's finished draft in the page, or saves the one that is in. If
 * the beat was changed or written meanwhile the draft is kept out, unless the
 * writer asks for it `anyway`: text it replaces becomes an earlier draft.
 */
export async function placeDraft(
  slot: WritingSlot,
  session: DocumentSession,
  draft: WritingDraft,
  anyway = false,
): Promise<boolean> {
  const { beatId } = draft;
  if (beatId === null) return false;
  if (!(draft.inserted || draft.replaced)) {
    await getPassagesController(session).ready();
    const state = getPassagesController(session).state.get();
    const own = beatAnchoredBlocks(state, beatId);
    const written = hasText(own);
    // The text around an unwritten beat is the writer's to go on with.
    if (anyway || (!written && !draft.target && sameBeat(session, draft))) {
      const place = placeOfBeat(state, beatId);
      retarget(session, draft, {
        target: written ? { kind: "beat", beatId } : null,
        after: place ?? state.liveBlocks.at(-1)?.id ?? null,
        first: place === null,
      });
    }
  }
  await applyWriting(slot, draft, draft.target ? "replace" : "insert");
  const { problem, drafts } = slot.state.get();
  const placed = draft.inserted || draft.replaced;
  if (!placed || problem) {
    draft.problem =
      problem === changedPassage
        ? "The beat or its text changed while this was being written, so it is not in the page."
        : problem || "It could not be put in the page.";
    updateWriting(slot, { problem: "", beatId: "", direction: "" });
    return false;
  }
  updateWriting(slot, {
    drafts: drafts.filter((d) => d !== draft),
    attempts: [],
    beatId: "",
    direction: "",
    note: "",
  });
  const controller = getPassagesController(session);
  if (controller.state.get().beats.some((b) => b.id === beatId && b.outdated))
    await controller.updateBeat(beatId, { outdated: false });
  return true;
}

/** Drafts every beat without text in turn, until one fails or is stopped. */
export async function draftUnwritten(
  slot: WritingSlot,
  generation: Generation,
  session: DocumentSession,
  /** Ends the run, also between two beats, when there is no request to stop. */
  signal?: AbortSignal,
): Promise<void> {
  const controller = getPassagesController(session);
  await controller.ready();
  for (const { id } of unwrittenBeats(controller.state.get()))
    if (
      signal?.aborted ||
      !(await draftBeat(slot, generation, session, id, "", true))
    )
      return;
}

/** Lets go of a draft kept out of the page, or of why there is none. */
export const forgetDraft = (slot: WritingSlot, draft?: WritingDraft) => {
  const { drafts } = slot.state.get();
  updateWriting(slot, {
    drafts: drafts.filter((d) => d !== draft),
  });
  if (draft || slot.busy()) return;
  updateWriting(slot, {
    attempts: [],
    beatId: "",
    direction: "",
    problem: "",
    note: "",
  });
};
