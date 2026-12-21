import { nanoid, type TElement } from "platejs";
import { canonicalize } from "~/content/canonicalize";
import { parseGeneratedText } from "~/content/generated-text";
import { type TopBlock, validateDocument } from "~/content/schema";
import {
  PROVENANCE_VERSION,
  provenanceRecord,
  samplerOf,
} from "~/generate/provenance";
import {
  loadStory,
  loadStoryIdentities,
  storyRecordId,
  validateModelRequest,
} from "~/story/store";
import type { DocumentSession } from "~/workspace/document-session";
import type { DocumentWork } from "./document-work";
import type { Generation, WritingResult } from "./generation";
import {
  beatAnchoredBlocks,
  getPassagesController,
  offerRewriteAlternative,
  type RewriteTarget,
} from "./passages-controller";
import type { Beat } from "./passages-model";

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

export function beatBrief(beat: Beat) {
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
  alternative: boolean;
  applying: boolean;
}
export interface WritingState {
  job: Job;
  direction: string;
  beatId: string;
  cleared: string;
  drafts: WritingDraft[];
  pending: string | null;
  problem: string;
  note: string;
  history: TopBlock[][] | null;
  selection: RewriteTarget | null;
  excerpt: string;
  stop: (() => void) | null;
}
export function writingSlot(work: DocumentWork, documentId: string) {
  return work.slot<WritingState>(documentId, "writing", {
    title: "Write & revise",
    initial: () => ({
      job: "Draft beat",
      direction: "",
      beatId: "",
      cleared: "",
      drafts: [],
      pending: null,
      problem: "",
      note: "",
      history: null,
      selection: null,
      excerpt: "",
      stop: null,
    }),
    pending: (s) =>
      !!(
        s.direction.trim() ||
        s.drafts.length ||
        s.problem ||
        s.pending !== null ||
        s.excerpt ||
        s.beatId
      ),
    busy: (s) => s.pending !== null || s.drafts.some((d) => d.applying),
  });
}
export type WritingSlot = ReturnType<typeof writingSlot>;
export function updateWriting(slot: WritingSlot, patch: Partial<WritingState>) {
  slot.state.set({ ...slot.state.get(), ...patch });
}
const blocksOf = (session: DocumentSession) => {
  const result = validateDocument(canonicalize(session.editor.children));
  return result.isOk() ? result.value : null;
};

function fingerprint(
  session: DocumentSession,
  target: RewriteTarget | null,
  after: string | null,
) {
  const state = getPassagesController(session).state.get();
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
    beat:
      target?.kind === "beat"
        ? (state.beats.find((b) => b.id === target.beatId) ?? null)
        : null,
    branches: state.branches
      .filter((b) =>
        b.kind === "blocks"
          ? b.scope.blockIds.some((id) => ids.includes(id))
          : ids.includes(b.scope.blockId),
      )
      .map((b) => ({ id: b.id, scope: b.scope, active: b.activeVersionId })),
  });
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
export async function runWriting(slot: WritingSlot, generation: Generation) {
  if (slot.busy() || slot.invalidated.get()) return;
  const input = slot.state.get();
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
    const state = controller.state.get();
    const beat =
      input.job === "Draft beat"
        ? state.beats.find((b) => b.id === input.beatId)
        : undefined;
    const anchored = beat ? beatAnchoredBlocks(state, beat.id) : [];
    const target = beat
      ? { kind: "beat" as const, beatId: beat.id }
      : input.selection;
    const after =
      anchored.at(-1)?.id ??
      (target?.kind === "blocks"
        ? target.blockIds.at(-1)
        : target?.kind === "inline"
          ? target.blockId
          : undefined) ??
      (session.editor.children.at(-1)?.id as string | undefined) ??
      null;
    const source = blocksOf(session);
    const captured = fingerprint(session, target, after);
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
    const started = Date.now();
    const result = await generation.tryText(
      session,
      briefOf(
        input.job,
        input.excerpt,
        [beat && beatBrief(beat), input.direction].filter(Boolean).join("\n"),
      ),
      idea(input.job),
      control.signal,
      (delta) =>
        updateWriting(slot, {
          pending: (slot.state.get().pending ?? "") + delta,
        }),
      after ?? undefined,
    );
    if (control.signal.aborted) return;
    if (result.ok) {
      const draft: WritingDraft = {
        ...result,
        job: input.job,
        tree,
        target,
        beatId: beat?.id ?? null,
        quote: input.excerpt,
        after,
        fingerprint: captured,
        owner,
        started,
        finished: Date.now(),
        insertionId: `writing_${result.record.id}`,
        inserted: false,
        alternative: false,
        applying: false,
      };
      updateWriting(slot, { drafts: [draft, ...slot.state.get().drafts] });
    } else updateWriting(slot, { problem: result.problem });
  });
  updateWriting(slot, { pending: null, stop: null });
}
async function validDraft(
  session: DocumentSession,
  draft: WritingDraft,
  slot: WritingSlot,
) {
  if (
    session.readOnly ||
    session.documentId !== draft.record.documentId ||
    slot.invalidated.get()
  )
    return false;
  await getPassagesController(session).ready();
  const active = await session.connection.run((storage) =>
    validateModelRequest(storage, session.documentId, draft.record.trashState),
  );
  return (
    active.isOk() &&
    (await ownerOf(session)) === draft.owner &&
    fingerprint(session, draft.target, draft.after) === draft.fingerprint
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
    if (draft.inserted || draft.alternative || draft.applying) continue;
    const valid = await validDraft(session, draft, slot);
    if (!active() || slot.state.get() !== state) return;
    if (!valid) {
      updateWriting(slot, {
        problem:
          "The original passage or its ownership has changed. Copy or discard this draft, then select the passage and try again.",
      });
      return;
    }
  }
}
/** Reserve and consume one effect per request. Failed document+sidecar saves
 * retry through the same session, with the same segment and annotation IDs. */
export async function applyWriting(
  slot: WritingSlot,
  draft: WritingDraft,
  kind: "insert" | "alternative",
) {
  if (draft.applying || slot.state.get().pending !== null) return;
  if (
    (kind === "alternative" && draft.alternative) ||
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
  try {
    await slot.operate(async (session) => {
      if (!(await validDraft(session, draft, slot))) {
        updateWriting(slot, {
          problem:
            "The original passage or its ownership has changed. Copy or discard this draft, then select the passage and try again.",
        });
        return;
      }
      // No asynchronous gap between this final live check and the mutation.
      if (fingerprint(session, draft.target, draft.after) !== draft.fingerprint)
        return;
      if (kind === "alternative") {
        if (!draft.target) return;
        // The controller mutates the retained apparatus before saveWith. Mark
        // this attempt once, so a failed save can only flush those sidecars.
        const result = await offerRewriteAlternative(session, {
          target: draft.target,
          onMutation: () => {
            draft.alternative = true;
          },
          valid: () =>
            !slot.invalidated.get() &&
            fingerprint(session, draft.target, draft.after) ===
              draft.fingerprint,
          text: draft.text,
          label: draft.job,
          ...(draft.model ? { model: draft.model } : {}),
        });
        // Adding an inactive version preserves the source but may create its
        // original branch. Capture that identity for a later Insert action.
        const current = fingerprint(session, draft.target, draft.after);
        const sourceOnly = (value: string) => {
          const data = JSON.parse(value) as Record<string, unknown>;
          delete data.branches;
          return JSON.stringify(data);
        };
        if (current && sourceOnly(current) === sourceOnly(draft.fingerprint))
          draft.fingerprint = current;
        updateWriting(slot, {
          note: result.isOk()
            ? "Kept in Outline & versions. Your current text is unchanged."
            : "",
          problem: result.isErr()
            ? "Could not save this version. Retry to save the same attempt."
            : "",
        });
        return;
      }
      const blocks = parseGeneratedText(draft.text);
      if (!blocks.length) return;
      const index =
        draft.after === null
          ? session.editor.children.length
          : session.editor.children.findIndex((b) => b.id === draft.after) + 1;
      if (!index && draft.after !== null) return;
      const segment: TElement = {
        type: "ai_segment",
        id: draft.insertionId,
        status: "ready",
        children: blocks.map((p) => ({ ...p, id: nanoid() })),
      };
      draft.inserted = true;
      session.editor.tf.withNewBatch(() =>
        session.editor.tf.insertNodes(segment, { at: [index] }),
      );
      const request = draft.record.request;
      const provenance = provenanceRecord(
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
          replaces: null,
        },
        Date.now(),
      );
      const saved = await session.saveWith({ annotations: [provenance] });
      const linked = draft.beatId
        ? await getPassagesController(session).anchorBlocks(
            [draft.insertionId],
            draft.beatId,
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
              ? "Inserted, but could not link the beat. Check its assignment in Outline & versions."
              : "",
      });
    });
  } finally {
    draft.applying = false;
    updateWriting(slot, {});
  }
}
