import { NodeApi, nanoid, type TElement } from "platejs";
import { canonicalize } from "~/content/canonicalize";
import { parseGeneratedText } from "~/content/generated-text";
import { type TopBlock, validateDocument } from "~/content/schema";
import type { AssembledRecord } from "~/context/requests";
import {
  PROVENANCE_VERSION,
  provenanceRecord,
  samplerOf,
} from "~/generate/provenance";
import type { ChangeOrigin } from "~/storage/change-log";
import {
  loadStory,
  loadStoryIdentities,
  storyRecordId,
  validateModelRequest,
} from "~/story/store";
import type { DocumentSession } from "~/workspace/document-session";
import type { DocumentWork } from "./document-work";
import type { Generation, RequestDelivery, WritingResult } from "./generation";
import {
  beatAnchoredBlocks,
  getPassagesController,
  offerRewriteAlternative,
  type PassagesState,
  type RewriteTarget,
} from "./passages-controller";
import {
  type Beat,
  describePassageError,
  topBlockText,
} from "./passages-model";

export const assignments = {
  "Draft beat":
    "Draft this beat in scene, ending where the beat ends. Return the passage alone.",
  Rewrite:
    "Rewrite the excerpt in its own voice. Preserve the events and viewpoint. Return just the replacement.",
  Describe:
    "Bring the subject to life with a few concrete sensory details available to the viewpoint character.",
  Expand:
    "Dramatize the excerpt as a fuller passage. Preserve its outcome and leave subtext implicit.",
  Condense:
    "Cut repetitions and unnecessary explanation. Return only the shorter passage.",
  "Related words":
    "Offer eight precise alternatives for the selected expression in its context, one per line.",
  Brainstorm:
    "Offer five distinctly different possibilities, including one surprising but plausible one. One per line.",
  "Develop lore":
    "Develop the concept into a concise world article, emphasizing consequences and concrete particulars.",
  "Suggest names":
    "Suggest eight names grounded in this world's language and history. One per line.",
  Summarize:
    "Write a brief summary of the supplied passage with the important events and changes in knowledge.",
};
export type Job = keyof typeof assignments;
export const idea = (job: Job) =>
  job === "Brainstorm" ||
  job === "Suggest names" ||
  job === "Develop lore" ||
  job === "Related words";
export const briefOf = (job: Job, quote: string, direction: string) =>
  [
    assignments[job],
    quote && `Excerpt:\n${quote}`,
    direction.trim() && `Direction:\n${direction.trim()}`,
  ]
    .filter(Boolean)
    .join("\n\n");

export function beatBrief(beat: Omit<Beat, "createdAt" | "updatedAt">) {
  return [
    beat.name,
    beat.summary,
    beat.purpose && `Purpose: ${beat.purpose}`,
    beat.learns && `The reader learns: ${beat.learns}`,
    beat.holdsBack && `Do not reveal: ${beat.holdsBack}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export interface WritingDraft extends Extract<WritingResult, { ok: true }> {
  job: Job;
  sourceRevision: number;
  quote: string;
  target: RewriteTarget | null;
  /** Exact canonical source, including anchored beats with no excerpt. */
  tree: TopBlock[];
  fingerprint: string;
  owner: string;
  beatId: string | null;
  after: string | null;
  started: number;
  finished: number;
  insertionId: string;
  inserted: boolean;
  /** It took the passage's place, whose earlier text is kept. */
  replaced: boolean;
  /** Goes in as the document's first block, not after `after`. */
  first: boolean;
  applying: boolean;
  /** Why a beat's draft isn't in the page, or isn't saved there. */
  problem?: string;
}
export interface WritingAttempt {
  job: Job;
  record: AssembledRecord;
  delivery: RequestDelivery;
  problem: string;
}
export interface SeenText {
  readonly text: string;
  readonly version: string;
  /** The writer changed it, and whether the beat still tells it has been
   * asked and not answered. */
  readonly owed?: true;
}
export interface WritingState {
  job: Job;
  direction: string;
  beatId: string;
  cleared: string;
  drafts: WritingDraft[];
  attempts: WritingAttempt[];
  pending: string | null;
  problem: string;
  note: string;
  selectionStamp:
    | { fingerprint: string; revision: number }
    | { fingerprint: null; revision: number; source: string | null }
    | null;
  selection: RewriteTarget | null;
  excerpt: string;
  stop: (() => void) | null;
  /**
   * What the beat said when its text was written, while the text is changed
   * to match it: empty if that isn't known. Null while a draft is written.
   */
  was: string | null;
  /**
   * What the beat said when its text was written, or null if the text is
   * known not to fit. By the version of the text, or by the beat while its
   * text has only the one.
   */
  plans: Readonly<Record<string, string | null>>;
  /** The version of each beat's text on the page when the document was opened,
   * which is the one the beat's own mark is about. */
  opened: Readonly<Record<string, string>>;
  /** Each beat's text as it was when the beat was last known to tell it. */
  seen: Readonly<Record<string, SeenText>>;
  /** The versions changed to match a beat, until the writer has seen them,
   * and the version each took the place of. */
  matched: Readonly<Record<string, string>>;
}
/** Write & revise, or the drafting of beats: the same work, asked for in
 * different places, each keeping its own. */
export function writingSlot(
  work: DocumentWork,
  documentId: string,
  tool: "writing" | "drafting" = "writing",
) {
  return work.slot<WritingState>(documentId, tool, {
    title: tool === "writing" ? "Write" : "Beat draft",
    ...(tool === "drafting" ? { panel: "beats" } : {}),
    initial: (previous) => ({
      job: "Draft beat",
      direction: "",
      beatId: "",
      cleared: previous?.cleared ?? "",
      drafts: [],
      attempts: [],
      pending: null,
      problem: "",
      note: "",
      selection: null,
      selectionStamp: null,
      excerpt: "",
      stop: null,
      was: null,
      plans: {},
      opened: {},
      seen: {},
      matched: {},
    }),
    pending: (s) =>
      !!(
        s.direction.trim() ||
        s.drafts.length ||
        s.attempts.length ||
        s.problem ||
        s.pending !== null ||
        s.beatId
      ),
    busy: (s) => s.pending !== null || s.drafts.some((d) => d.applying),
  });
}
export type WritingSlot = ReturnType<typeof writingSlot>;
export function updateWriting(slot: WritingSlot, patch: Partial<WritingState>) {
  const next = { ...slot.state.get(), ...patch };
  if (
    slot.invalidated.get() &&
    next.drafts.every((d) => d.sourceRevision === slot.revision.get()) &&
    (!next.selection || next.selectionStamp?.revision === slot.revision.get())
  )
    slot.invalidated.set(false);
  slot.state.set(next);
}
const blocksOf = (session: DocumentSession) => {
  const result = validateDocument(canonicalize(session.editor.children));
  return result.isOk() ? result.value : null;
};

function fingerprint(
  session: DocumentSession,
  target: RewriteTarget | null,
  after: string | null,
  beatId: string | null = target?.kind === "beat" ? target.beatId : null,
  state: PassagesState = getPassagesController(session).state.get(),
) {
  if (state.status !== "ready") return null;
  const blocks = blocksOf(session);
  if (!blocks) return null;
  const ids =
    target?.kind === "beat"
      ? beatAnchoredBlocks(state, target.beatId).map((b) => b.id)
      : target?.kind === "blocks"
        ? target.blockIds
        : target?.kind === "inline"
          ? [target.blockId]
          : after
            ? [after]
            : blocks.map((b) => b.id);
  const positions = ids.map((id) => blocks.findIndex((b) => b.id === id));
  return JSON.stringify({
    target,
    after: blocks.find((b) => b.id === after) ?? null,
    afterIndex: blocks.findIndex((b) => b.id === after),
    ids,
    positions,
    blocks: ids.map((id) => blocks.find((b) => b.id === id) ?? null),
    anchors: ids.map((id) => state.anchors[id] ?? null),
    beat: beatId ? (state.beats.find((b) => b.id === beatId) ?? null) : null,
    beatBlocks: beatId
      ? beatAnchoredBlocks(state, beatId).map((b) => b.id)
      : [],
    branches: state.branches
      .filter((b) =>
        b.kind === "blocks"
          ? b.scope.blockIds.some((id) => ids.includes(id))
          : ids.includes(b.scope.blockId),
      )
      .map((b) => ({
        id: b.id,
        scope: b.scope,
        active: b.activeVersionId,
        versions: b.versions,
      })),
  });
}
export const changedPassage =
  "The original passage or its ownership has changed. Copy or discard this draft, then select the passage and try again.";
const changedSelection =
  "The selected passage has changed. Clear the excerpt and select the passage again. Your direction is kept.";

/** Prose can be selected before apparatus has loaded. Retain its source without
 * treating the controller's initial empty annotations as authoritative. */
function selectionSource(session: DocumentSession, target: RewriteTarget) {
  const blocks = blocksOf(session);
  if (!blocks) return null;
  const ids =
    target.kind === "inline"
      ? [target.blockId]
      : target.kind === "blocks"
        ? target.blockIds
        : [];
  return JSON.stringify({
    target,
    positions: ids.map((id) => blocks.findIndex((b) => b.id === id)),
    blocks: ids.map((id) => blocks.find((b) => b.id === id) ?? null),
  });
}

export function completeWritingSelection(
  slot: WritingSlot,
  session: DocumentSession,
  input: WritingState = slot.state.get(),
) {
  const stamp = input.selectionStamp;
  if (
    !input.selection ||
    !stamp ||
    stamp.fingerprint !== null ||
    stamp.revision !== slot.revision.get() ||
    !stamp.source ||
    stamp.source !== selectionSource(session, input.selection)
  )
    return input;
  const captured = fingerprint(session, input.selection, null);
  if (!captured) return input;
  const selectionStamp = { fingerprint: captured, revision: stamp.revision };
  if (slot.state.get().selectionStamp === stamp)
    updateWriting(slot, { selectionStamp });
  return { ...input, selectionStamp };
}

/** Capture the source when selected, never adopt new prose merely because its ID survived. */
export function captureWritingSelection(
  slot: WritingSlot,
  session: DocumentSession,
  selection: RewriteTarget,
  excerpt: string,
) {
  const captured = fingerprint(session, selection, null);
  updateWriting(slot, {
    selection: structuredClone(selection),
    excerpt,
    selectionStamp: captured
      ? { fingerprint: captured, revision: slot.revision.get() }
      : {
          fingerprint: null,
          revision: slot.revision.get(),
          source: selectionSource(session, selection),
        },
  });
}
export function validWritingSelection(
  slot: WritingSlot,
  session: DocumentSession,
  input: WritingState = slot.state.get(),
) {
  if (!input.excerpt && !input.selection) return true;
  const target = input.selection;
  const blocks = blocksOf(session);
  if (!target || !blocks) return false;
  const text =
    target.kind === "inline"
      ? blocks.find((b) => b.id === target.blockId)
      : null;
  const selected =
    target.kind === "inline"
      ? text && topBlockText(text).slice(target.startOffset, target.endOffset)
      : target.kind === "blocks"
        ? target.blockIds
            .map((id) => blocks.find((b) => b.id === id))
            .map((b) => (b ? topBlockText(b) : ""))
            .join("\n\n")
        : null;
  return (
    selected === input.excerpt &&
    (!input.selectionStamp ||
      (input.selectionStamp.revision === slot.revision.get() &&
        input.selectionStamp.fingerprint !== null &&
        input.selectionStamp.fingerprint ===
          fingerprint(session, target, null)))
  );
}
async function ownerOf(session: DocumentSession) {
  const story = await session.connection.run(loadStory);
  if (story.isErr()) return null;
  const identities = await session.connection.run(loadStoryIdentities);
  if (identities.isErr()) return null;
  const kinds = ["scene", "actor", "object", "entity"] as const;
  return JSON.stringify({
    owners: [
      story.value.scenes,
      story.value.actors,
      story.value.objects,
      story.value.entities,
    ].flatMap((records, kind) =>
      records
        .filter((r) => r.documentId === session.documentId)
        .map((r) => [
          kind,
          r.id,
          identities.value[storyRecordId(kinds[kind] ?? "scene", r.id)] ?? null,
        ]),
    ),
    trash:
      identities.value[
        storyRecordId("trash", "document", session.documentId)
      ] ?? null,
  });
}
/** The beat a chosen passage was written for, by its first paragraph. */
function beatOfTarget(
  { anchors }: PassagesState,
  target: RewriteTarget | null,
): string | undefined {
  if (target?.kind === "beat") return target.beatId;
  const block =
    target?.kind === "inline"
      ? target.blockId
      : target?.kind === "blocks"
        ? target.blockIds[0]
        : undefined;
  return anchors[block ?? ""] ?? undefined;
}

/** Whether there is anything in these blocks to keep or replace. */
export const hasText = (blocks: readonly TopBlock[]) =>
  blocks.some((block) => topBlockText(block).trim() !== "");

export async function runWriting(
  slot: WritingSlot,
  generation: Generation,
  /** A beat's draft: what to ask, and the block it goes after, if any. */
  ask?: { readonly brief: string; readonly after: string | null },
) {
  if (slot.busy()) return;
  let input = slot.state.get();
  const control = new AbortController();
  updateWriting(slot, {
    pending: "",
    stop: () => control.abort(),
    note: "",
    problem: "",
  });
  await slot.operate(async (session) => {
    const controller = getPassagesController(session);
    await controller.ready();
    input = completeWritingSelection(slot, session, input);
    const state = controller.state.get();
    const beat =
      input.job === "Draft beat"
        ? state.beats.find((b) => b.id === input.beatId)
        : undefined;
    const anchored = beat ? beatAnchoredBlocks(state, beat.id) : [];
    if (input.job === "Draft beat" && input.beatId && !beat) {
      updateWriting(slot, {
        problem:
          "The selected beat is no longer available. Choose a beat again.",
      });
      return;
    }
    if (!beat && !validWritingSelection(slot, session, input)) {
      updateWriting(slot, { problem: changedSelection });
      return;
    }
    const quote = beat ? "" : input.excerpt;
    const target = beat
      ? hasText(anchored)
        ? { kind: "beat" as const, beatId: beat.id }
        : null
      : input.selection;
    const first = ask?.after === null && anchored.length === 0;
    const after =
      anchored.at(-1)?.id ??
      ask?.after ??
      (target?.kind === "blocks"
        ? target.blockIds.at(-1)
        : target?.kind === "inline"
          ? target.blockId
          : undefined) ??
      (session.editor.children.at(-1)?.id as string | undefined) ??
      null;
    const source = blocksOf(session);
    const captured = fingerprint(session, target, after, beat?.id);
    if (!source || !captured) {
      updateWriting(slot, {
        problem:
          "The document cannot be read yet. Save valid writing before trying again.",
      });
      return;
    }
    const tree = structuredClone(source);
    const owner = await ownerOf(session);
    if (owner === null) {
      updateWriting(slot, { problem: "Could not read the source document." });
      return;
    }
    const sourceRevision = slot.revision.get();
    const current = () =>
      slot.revision.get() === sourceRevision &&
      slot.availability.get() === "available" &&
      fingerprint(session, target, after, beat?.id) === captured;
    const authorize = async () => {
      const currentOwner = await ownerOf(session);
      return currentOwner === owner && current();
    };
    if (!(await authorize())) {
      updateWriting(slot, { problem: changedSelection });
      return;
    }
    const started = Date.now();
    const result = await generation.tryText(
      session,
      ask?.brief ??
        briefOf(
          input.job,
          quote,
          [beat && beatBrief(beat), input.direction].filter(Boolean).join("\n"),
        ),
      idea(input.job),
      control.signal,
      (delta) =>
        updateWriting(slot, {
          pending: (slot.state.get().pending ?? "") + delta,
        }),
      after ?? undefined,
      { authorize, current },
      beat?.id ?? beatOfTarget(state, target),
    );
    if (result.ok && !control.signal.aborted) {
      const draft: WritingDraft = {
        ...result,
        job: input.job,
        sourceRevision,
        tree,
        target,
        beatId: beat?.id ?? null,
        quote,
        after,
        fingerprint: captured,
        owner,
        started,
        finished: Date.now(),
        insertionId: `writing_${result.record.id}`,
        inserted: false,
        replaced: false,
        first,
        applying: false,
      };
      updateWriting(slot, { drafts: [draft, ...slot.state.get().drafts] });
    } else {
      const problem = result.ok ? "Cancelled." : result.problem;
      const record = result.record;
      updateWriting(slot, {
        problem,
        ...(record
          ? {
              attempts: [
                {
                  job: input.job,
                  record,
                  delivery: result.ok
                    ? "response"
                    : (result.delivery ?? "not_sent"),
                  problem,
                },
                ...slot.state.get().attempts,
              ],
            }
          : {}),
      });
    }
  });
  updateWriting(slot, { pending: null, stop: null });
}
export function writingDraftCurrent(
  slot: WritingSlot,
  session: DocumentSession,
  draft: WritingDraft,
) {
  return (
    slot.revision.get() === draft.sourceRevision &&
    fingerprint(session, draft.target, draft.after, draft.beatId) ===
      draft.fingerprint
  );
}
/** The beat a draft was written for, as it was when the draft was asked for
 * or last put in its place (`retarget`). */
export const beatAsked = (fingerprint: string) =>
  (JSON.parse(fingerprint) as { beat: Beat | null }).beat;
/** Whether the beat a draft was written for still says the same. */
export function sameBeat(session: DocumentSession, draft: WritingDraft) {
  const asked = beatAsked(draft.fingerprint);
  const now = getPassagesController(session)
    .state.get()
    .beats.find((b) => b.id === draft.beatId);
  return now !== undefined && JSON.stringify(now) === JSON.stringify(asked);
}
/** Takes the page as it is now for what a draft goes over or after. */
export function retarget(
  session: DocumentSession,
  draft: WritingDraft,
  to: Pick<WritingDraft, "target" | "after" | "first">,
) {
  const current = fingerprint(session, to.target, to.after, draft.beatId);
  if (current) Object.assign(draft, to, { fingerprint: current });
}
async function validDraft(
  session: DocumentSession,
  draft: WritingDraft,
  slot: WritingSlot,
) {
  if (
    session.readOnly ||
    session.documentId !== draft.record.documentId ||
    slot.revision.get() !== draft.sourceRevision
  )
    return false;
  await getPassagesController(session).ready();
  const active = await session.connection.run((storage) =>
    validateModelRequest(storage, session.documentId, draft.record.trashState),
  );
  return (
    active.isOk() &&
    (await ownerOf(session)) === draft.owner &&
    fingerprint(session, draft.target, draft.after, draft.beatId) ===
      draft.fingerprint
  );
}
/** Returning to a mounted view reads the current source without sending or
 * retaining another editor. Late reads cannot replace a later view's state. */
export async function recheckWriting(
  slot: WritingSlot,
  session: DocumentSession,
  active: () => boolean,
) {
  const state = slot.state.get();
  for (const draft of state.drafts) {
    if (draft.inserted || draft.replaced || draft.applying) continue;
    const valid = await validDraft(session, draft, slot);
    if (!active() || slot.state.get() !== state) return;
    if (!valid) {
      updateWriting(slot, {
        problem: changedPassage,
      });
      return;
    }
  }
}
/** The empty paragraphs just before `index` that a beat's draft replaces: its
 * own, or the only one of a page with nothing on it. */
function blankBefore(session: DocumentSession, index: number) {
  const { anchors } = getPassagesController(session).state.get();
  const { children } = session.editor;
  const empty = (at: number) => {
    const node = children[at];
    return (
      node?.type === "p" &&
      NodeApi.string(node) === "" &&
      (children.length === 1 || Boolean(anchors[String(node.id)]))
    );
  };
  let count = 0;
  while (count < index && empty(index - 1 - count)) count++;
  return count;
}

/** Reserve and consume one effect per request. Failed document+sidecar saves
 * retry through the same session, with the same segment and annotation IDs. */
export async function applyWriting(
  slot: WritingSlot,
  draft: WritingDraft,
  kind: "insert" | "replace",
) {
  if (draft.applying || slot.state.get().pending !== null) return;
  if (
    (kind === "replace" && draft.replaced) ||
    (kind === "insert" && draft.inserted)
  ) {
    await slot.operate(async (session) => {
      const saved = await session.flush();
      updateWriting(slot, {
        note: saved.kind === "saved" ? "Already kept in the document." : "",
        problem:
          saved.kind === "saved" ? "" : "The document has not saved yet.",
      });
    });
    return;
  }
  draft.applying = true;
  updateWriting(slot, { problem: "", note: "" });
  // The text is the model's, wherever the writer puts it.
  const origin: ChangeOrigin = {
    who: "generation",
    change: `generation:${draft.insertionId}`,
    why: { request: draft.record.id },
    label: kind === "insert" ? "insertDraft" : "replaceWithDraft",
  };
  try {
    await slot.operate(async (session) => {
      if (!(await validDraft(session, draft, slot))) {
        updateWriting(slot, {
          problem: changedPassage,
        });
        return;
      }
      // No asynchronous gap between this final live check and the mutation.
      if (
        fingerprint(session, draft.target, draft.after, draft.beatId) !==
        draft.fingerprint
      ) {
        updateWriting(slot, { problem: changedPassage });
        return;
      }
      const request = draft.record.request;
      const provenance = () =>
        provenanceRecord(
          session.documentId,
          draft.insertionId,
          {
            version: PROVENANCE_VERSION,
            requestId: draft.record.id,
            profile: request.profile,
            model: draft.model,
            endpoint: request.endpoint,
            sampler: samplerOf(request.body),
            outcome: "complete",
            finishReason: null,
            error: null,
            text: draft.text,
            received: draft.text,
            logprobs: null,
            startedAt: draft.started,
            finishedAt: draft.finished,
          },
          Date.now(),
        );
      if (kind === "replace") {
        if (!draft.target) {
          updateWriting(slot, {
            problem:
              "This draft has no passage to replace. Insert or copy it instead.",
          });
          return;
        }
        // The controller mutates the retained apparatus before saveWith. Mark
        // this attempt once, so a failed save can only flush those sidecars.
        // Words inside a paragraph can't be marked as AI text of their own.
        const whole = draft.target.kind !== "inline";
        const result = await offerRewriteAlternative(session, {
          target: draft.target,
          origin: { ...origin, change: `${origin.change}/replace` },
          onMutation: (state) => {
            draft.replaced = true;
            if (whole)
              void session.saveWith({ annotations: [provenance()] }, origin);
            // Only our exact synchronous mutation can advance the expected
            // apparatus. A refusal or a later concurrent edit cannot bless it.
            const current = fingerprint(
              session,
              draft.target,
              draft.after,
              draft.beatId,
              state,
            );
            if (current) draft.fingerprint = current;
          },
          valid: () =>
            slot.revision.get() === draft.sourceRevision &&
            fingerprint(session, draft.target, draft.after, draft.beatId) ===
              draft.fingerprint,
          text: draft.text,
          ...(whole ? { segment: draft.insertionId } : {}),
          activate: true,
          label: draft.job,
          request: draft.record.id,
          ...(draft.model ? { model: draft.model } : {}),
        });
        // The words it was asked about have left the text. Still held, they
        // would read as changed by the writer.
        const gone =
          draft.replaced &&
          JSON.stringify(slot.state.get().selection) ===
            JSON.stringify(draft.target);
        updateWriting(slot, {
          ...(gone
            ? { excerpt: "", selection: null, selectionStamp: null }
            : {}),
          note: result.isOk() ? "Replaced. The earlier text is kept." : "",
          problem: result.isErr()
            ? draft.replaced && result.error.kind === "storage"
              ? "The draft is in, but the document has not saved. Retry saves this same draft."
              : describePassageError(result.error)
            : "",
        });
        return;
      }
      const blocks = parseGeneratedText(draft.text);
      if (!blocks.length) {
        updateWriting(slot, {
          problem: "The draft contains no insertable text. Copy or discard it.",
        });
        return;
      }
      const index = draft.first
        ? 0
        : draft.after === null
          ? session.editor.children.length
          : session.editor.children.findIndex((b) => b.id === draft.after) + 1;
      if (!index && draft.after !== null && !draft.first) {
        updateWriting(slot, { problem: changedPassage });
        return;
      }
      const segment: TElement = {
        type: "ai_segment",
        id: draft.insertionId,
        status: "ready",
        children: blocks.map((p) => ({ ...p, id: nanoid() })),
      };
      draft.inserted = true;
      session.mark();
      const blank =
        draft.beatId && !draft.first ? blankBefore(session, index) : 0;
      session.editor.tf.withNewBatch(() => {
        session.editor.tf.insertNodes(segment, { at: [index] });
        // The empty line it was drafted over goes.
        for (let i = 1; i <= blank; i++)
          session.editor.tf.removeNodes({ at: [index - i] });
      });
      const saved = await session.saveWith(
        { annotations: [provenance()] },
        origin,
      );
      const linked = draft.beatId
        ? await getPassagesController(session).anchorBlocks(
            [draft.insertionId],
            draft.beatId,
            origin,
          )
        : null;
      updateWriting(slot, {
        note:
          saved.kind === "saved" && !linked?.isErr()
            ? "Inserted in the document."
            : "",
        problem:
          saved.kind === "failed" || saved.kind === "invalid"
            ? "Draft inserted, but the document has not saved. Retry saves this same insertion."
            : linked?.isErr()
              ? "Inserted, but could not link the beat. Check where its beat stands."
              : "",
      });
    });
  } finally {
    draft.applying = false;
    updateWriting(slot, {});
  }
}
