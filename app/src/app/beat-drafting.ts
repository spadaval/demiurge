/**
 * Drafting a beat: the model writes its text, which goes straight into the
 * page. A beat with text keeps it as an earlier draft. The request, the
 * checks that the page hasn't changed meanwhile, saving and retrying are
 * those of Write & revise (`writing-work.ts`), in a slot of their own.
 */
import {
  parseGeneratedText,
  writeGeneratedText,
} from "~/content/generated-text";
import type { LlmRequest } from "~/llm/types";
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
  beatAsked,
  beatBrief,
  changedPassage,
  hasText,
  retarget,
  runWriting,
  sameBeat,
  updateWriting,
  type WritingDraft,
  type WritingSlot,
  type WritingState,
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

/** What a request puts before the beat it is about, to draft it or match it. */
const DRAFT_OF = "The beat:\n";
const MATCH_TO = "What it says now:\n";

/** Whether a request is about a beat that says something else by now. */
function asksForAnother(request: LlmRequest, beat: Beat): boolean {
  const said = JSON.stringify(request);
  const has = (text: string, end = "") =>
    said.includes(JSON.stringify(text).slice(1, -1) + end);
  return [DRAFT_OF, MATCH_TO].some((lead) => {
    const now = lead + beatBrief(beat);
    // Another part follows after a blank line, or nothing does.
    return has(lead) && !has(`${now}\n\n`) && !has(now, '"');
  });
}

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
    DRAFT_OF + beatBrief(beat),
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

/** What the version of a beat's text on the page goes by in `plans`. */
export const versionOf = (state: PassagesState, beatId: string) =>
  draftsOf(state, beatId)?.activeVersionId ?? beatId;

/** What the beat said when its text was written, null if the text is known not
 * to fit, or undefined if nothing is known of this version. */
export function planOf(
  { plans, opened }: WritingState,
  state: PassagesState,
  beat: Beat,
): string | null | undefined {
  const version = versionOf(state, beat.id);
  const known = plans[version];
  if (known !== undefined) return known;
  // The beat's own mark is about the version that was open first.
  if (opened[beat.id] !== undefined && opened[beat.id] !== version)
    return undefined;
  return beat.outdated ? null : beatBrief(beat);
}

/** Records what the beat's text on the page was written for. */
export const setPlan = (
  slot: WritingSlot,
  state: PassagesState,
  beatId: string,
  plan: string | null,
) =>
  updateWriting(slot, {
    plans: {
      ...slot.state.get().plans,
      [versionOf(state, beatId)]: plan,
    },
  });

/**
 * The beats whose mark is wrong for the version of their text on the page,
 * which Undo and the drafts' arrows change without a word to the beat.
 */
export const wronglyMarked = (work: WritingState, state: PassagesState) =>
  state.beats.filter((beat) => {
    if (!hasText(beatAnchoredBlocks(state, beat.id))) return false;
    const plan = planOf(work, state, beat);
    return (
      plan !== undefined &&
      (plan !== beatBrief(beat)) !== (beat.outdated === true)
    );
  });

export const textOfBeat = (state: PassagesState, beatId: string) =>
  beatAnchoredBlocks(state, beatId).map(topBlockText).join("\n\n");

/** Takes these beats to tell their text as it is now. */
export const seeText = (
  slot: WritingSlot,
  state: PassagesState,
  beatIds: readonly string[],
) =>
  updateWriting(slot, {
    seen: {
      ...slot.state.get().seen,
      ...Object.fromEntries(
        beatIds.map((id) => [
          id,
          { text: textOfBeat(state, id), version: versionOf(state, id) },
        ]),
      ),
    },
  });

/** Notes which version of each beat's text is open, once. */
export function noteOpened(slot: WritingSlot, state: PassagesState) {
  const { opened } = slot.state.get();
  const fresh = state.beats.filter(({ id }) => opened[id] === undefined);
  if (fresh.length > 0)
    updateWriting(slot, {
      opened: {
        ...opened,
        ...Object.fromEntries(
          fresh.map(({ id }) => [id, versionOf(state, id)]),
        ),
      },
    });
}

/** The beat's text as a model can give it back, or null if it would lose
 * something the text has, as a heading. */
function textToMatch(state: PassagesState, beatId: string): string | null {
  return writeGeneratedText(
    beatAnchoredBlocks(state, beatId)
      .flatMap((block) =>
        block.type === "ai_segment" ? block.children : [block],
      )
      .filter((block) => topBlockText(block).trim() !== ""),
  );
}

/** What the model is asked when the beat changed and its text is to match. */
export function matchBrief(state: PassagesState, beat: Beat, was: string) {
  return [
    "The plan for this passage of the scene changed after it was written. Change the passage to match the plan, and change as little as you can: every sentence that still fits stays word for word, with its *marks* and [links](as-they-are). If it all still fits, give it back unchanged. Return the passage alone.",
    was && `What the plan said:\n${was}`,
    MATCH_TO + beatBrief(beat),
    `The passage:\n${
      textToMatch(state, beat.id) ??
      beatAnchoredBlocks(state, beat.id).map(topBlockText).join("\n\n")
    }`,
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
  /** Only change its text to match: what the beat said before, if known. */
  was: string | null = null,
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
    was,
  });
  await runWriting(slot, generation, {
    brief:
      was === null
        ? draftBrief(state, beat, note)
        : matchBrief(state, beat, was),
    after: placeOfBeat(state, beatId),
  });
  const draft = slot.state.get().drafts.find((d) => !kept.includes(d));
  if (!draft) return false;
  if (was !== null && sameBeat(session, draft)) {
    const state = controller.state.get();
    const now = textToMatch(state, beatId);
    if (
      now !== null &&
      now === writeGeneratedText(parseGeneratedText(draft.text))
    ) {
      forgetDraft(slot, draft);
      forgetDraft(slot);
      setPlan(slot, state, beatId, beatBrief(beat));
      seeText(slot, state, [beatId]);
      await controller.updateBeat(beatId, { outdated: false }, { by: "app" });
      return true;
    }
  }
  return placeDraft(slot, session, draft);
}

/** Beats whose text is still to be changed to match, and whether the writer
 * pressed for it, and is told why if it fails. */
const toMatch = new WeakMap<WritingSlot, Map<string, boolean>>();

/**
 * Changes a beat's text to match it, after any others being written. Asked
 * again for a beat while its text is being changed, it starts that over. Stops
 * at the first that fails; those left go on saying that they may not match.
 */
export async function matchText(
  slot: WritingSlot,
  generation: Generation,
  session: DocumentSession,
  beatId: string,
  asked: boolean,
): Promise<void> {
  const waiting = toMatch.get(slot);
  if (waiting) {
    waiting.set(beatId, asked);
    const { beatId: running, was, stop } = slot.state.get();
    if (running === beatId && was !== null) stop?.();
    return;
  }
  const queue = new Map([[beatId, asked]]);
  toMatch.set(slot, queue);
  const controller = getPassagesController(session);
  try {
    while (queue.size > 0) {
      await writingEnds(slot, generation, session.documentId);
      const [next] = queue;
      if (!next) return;
      const [id, pressed] = next;
      queue.delete(id);
      const state = controller.state.get();
      // Settled, removed or emptied since.
      const beat = state.beats.find((b) => b.id === id && b.outdated);
      if (!beat || !hasText(beatAnchoredBlocks(state, id))) continue;
      const was = planOf(slot.state.get(), state, beat) ?? "";
      // It says again what its text was written for.
      if (!pressed && was === beatBrief(beat)) continue;
      if (await draftBeat(slot, generation, session, id, "", false, was))
        continue;
      const again = queue.has(id);
      // One the writer has moved on from, or never asked for, leaves nothing
      // to dismiss: the beat still says that its text may not match.
      if (again || !pressed) {
        for (const draft of slot.state.get().drafts)
          if (draft.beatId === id && !(draft.inserted || draft.replaced))
            forgetDraft(slot, draft);
        forgetDraft(slot);
      }
      if (!again) return;
    }
  } finally {
    toMatch.delete(slot);
  }
}

/** Whether a change to the beat may go on to its text unasked. */
export const canMatch = (state: PassagesState, beatId: string) =>
  hasText(beatAnchoredBlocks(state, beatId)) &&
  textToMatch(state, beatId) !== null;

/** Resolves once nothing is being written in the scene. */
export function writingEnds(
  slot: WritingSlot,
  generation: Generation,
  documentId: string,
): Promise<void> {
  const active = generation.active(documentId);
  return new Promise((resolve) => {
    const check = () => {
      if (slot.busy() || active.get() !== null) return;
      for (const stop of stops) stop();
      resolve();
    };
    const stops = [slot.state.subscribe(check), active.subscribe(check)];
    check();
  });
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
  const controller = getPassagesController(session);
  const before = controller.state.get();
  const wasIn = draft.inserted || draft.replaced;
  await applyWriting(slot, draft, draft.target ? "replace" : "insert");
  const { problem, drafts } = slot.state.get();
  const placed = draft.inserted || draft.replaced;
  if (placed && !wasIn) notePlaced(slot, before, controller.state.get(), draft);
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
  const state = controller.state.get();
  const beat = state.beats.find((b) => b.id === beatId);
  if (beat && wronglyMarked(slot.state.get(), state).includes(beat))
    await controller.updateBeat(
      beatId,
      { outdated: !beat.outdated },
      { by: "app" },
    );
  return true;
}

/** Records what a draft just put in the page was written for, and what the
 * text it took the place of was. */
function notePlaced(
  slot: WritingSlot,
  before: PassagesState,
  state: PassagesState,
  { beatId, replaced, fingerprint }: WritingDraft,
) {
  if (beatId === null) return;
  const asked = beatAsked(fingerprint);
  noteText(slot, before, state, beatId, {
    replaced,
    asked: asked && beatBrief(asked),
    matched: slot.state.get().was !== null,
  });
}

/** Records that a beat's text on the page is new, and written for `asked`. */
function noteText(
  slot: WritingSlot,
  before: PassagesState,
  state: PassagesState,
  beatId: string,
  {
    replaced,
    asked,
    matched,
  }: {
    readonly replaced: boolean;
    readonly asked: string | null;
    /** The text was only changed to match its beat. */
    readonly matched: boolean;
  },
) {
  const work = slot.state.get();
  const branch = draftsOf(state, beatId);
  const active = draftsOf(before, beatId)?.activeVersionId;
  const old =
    replaced && branch
      ? (branch.versions.find((v) => v.id === active)?.id ??
        branch.originalVersionId)
      : undefined;
  const now = versionOf(state, beatId);
  const beat = before.beats.find((b) => b.id === beatId);
  const plan = beat && planOf(work, before, beat);
  const { [beatId]: _, ...plans } = work.plans;
  updateWriting(slot, {
    plans: {
      ...plans,
      ...(old && plan !== undefined ? { [old]: plan } : {}),
      [now]: asked,
    },
    matched: matched && old ? { ...work.matched, [now]: old } : work.matched,
  });
  seeText(slot, state, [beatId]);
}

/**
 * Writes AI text again, in its place, with the request that made it. When it
 * is all the text a beat has, and the beat changed since, it is drafted anew
 * for the beat as it is now.
 */
export async function regenerateText(
  slot: WritingSlot,
  generation: Generation,
  session: DocumentSession,
  segmentId: string,
): Promise<void> {
  const { documentId } = session;
  const controller = getPassagesController(session);
  await controller.ready();
  const before = controller.state.get();
  const beat = before.beats.find((b) => {
    const own = beatAnchoredBlocks(before, b.id).filter((block) =>
      hasText([block]),
    );
    return own.length === 1 && own[0]?.id === segmentId;
  });
  if (!beat) return generation.regenerate(documentId, segmentId);
  const plan = planOf(slot.state.get(), before, beat);
  const misfit = plan !== undefined && plan !== beatBrief(beat);
  await generation.regenerate(documentId, segmentId, (made) =>
    misfit || asksForAnother(made, beat) ? draftBrief(before, beat, "") : null,
  );
  const state = controller.state.get();
  // Nothing new came of it, so the text and its version are as they were.
  if (versionOf(state, beat.id) === versionOf(before, beat.id)) return;
  noteText(slot, before, state, beat.id, {
    replaced: true,
    asked: beatBrief(beat),
    matched: false,
  });
  const now = state.beats.find((b) => b.id === beat.id);
  if (now && wronglyMarked(slot.state.get(), state).includes(now))
    await controller.updateBeat(
      beat.id,
      { outdated: !now.outdated },
      { by: "app" },
    );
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
