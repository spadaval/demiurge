/**
 * Provenance of AI output, kept in the annotations sidecar under the AI
 * segment's ID (docs/rebuild/data-model-boundaries.md: "an AI segment is
 * content plus a pointer"). This module owns the shape of those records.
 *
 * A segment ID names one output: regenerating mints a new one, so a record
 * under `ai_provenance` is a fact about that output for good. It stays as it
 * is when the text is accepted, regenerated, undone or deleted, so text that
 * comes back (undo, redo, an alternative) still has its request. The text a
 * regeneration replaced is an alternative (`app/passages-model.ts`), not kept
 * here.
 *
 * `ai_provenance_archived` is what builds before worldcrafter-2zwj turned a
 * record into once its text was accepted or replaced, keeping the replaced
 * text in `archived.content` or in the newer record's `replaces.content`.
 * Nothing writes it any more. It is still read, for the request it names.
 */

import { err, ok, type Result } from "neverthrow";
import type { JsonObject, LlmRequest, TokenLogprob } from "~/llm/types";
import type { AnnotationRecord, JsonValue } from "~/storage/types";

export const PROVENANCE = "ai_provenance";
export const ARCHIVED_PROVENANCE = "ai_provenance_archived";

export const PROVENANCE_VERSION = 1;

/**
 * - `complete`: the model finished (`finishReason` says how).
 * - `cancelled`: the writer stopped it; `text` is what arrived before.
 * - `stopped`: the writer edited the segment while it generated; the
 *   segment kept what it showed, and `text` is what had arrived.
 * - `failed`: the connection or server failed part-way, or showing the text
 *   did; `error` says how and `text` is what arrived before.
 */
export type GenerationOutcome = "complete" | "cancelled" | "stopped" | "failed";

export type Provenance = {
  version: typeof PROVENANCE_VERSION;
  /** The stored request (`context/requests.ts`) that was sent, exactly. */
  requestId: string;
  profile: string;
  endpoint: LlmRequest["endpoint"];
  /** As the server reported it, else as requested, else null. */
  model: string | null;
  /** Every body parameter sent except the input, model and stream flag. */
  sampler: JsonObject;
  /** `interrupted`: saved while it streamed, and nothing said how it ended. */
  outcome: GenerationOutcome | "interrupted";
  finishReason: string | null;
  error: string | null;
  /**
   * The model's raw text the segment shows, before the output grammar was
   * applied. For a stopped or failed generation, what was shown then.
   */
  text: string;
  /** All the raw text that arrived; longer than `text` only when it stopped or failed between renders. */
  received: string;
  logprobs: TokenLogprob[] | null;
  /** Epoch milliseconds. */
  startedAt: number;
  finishedAt: number;
};

const INPUT_KEYS = new Set(["messages", "prompt", "model", "stream"]);

/** The sampler part of a request body. */
export function samplerOf(body: JsonObject): JsonObject {
  const sampler: JsonObject = {};
  for (const [key, value] of Object.entries(body)) {
    if (!INPUT_KEYS.has(key)) sampler[key] = value;
  }
  return sampler;
}

export function provenanceRecord(
  documentId: string,
  segmentId: string,
  provenance: Provenance,
  now: number,
): AnnotationRecord {
  return {
    id: segmentId,
    documentId,
    kind: PROVENANCE,
    data: provenance,
    updatedAt: now,
  };
}

/** What a stored record says about the output in a segment. */
export type StoredProvenance = {
  record: AnnotationRecord;
  data: { [key: string]: JsonValue };
  /** Null only for an archive of output that had no record. */
  requestId: string | null;
  archived: boolean;
};

export function readProvenance(
  record: AnnotationRecord,
): Result<StoredProvenance, string> {
  if (record.kind !== PROVENANCE && record.kind !== ARCHIVED_PROVENANCE) {
    return err(`record ${record.id} is a ${record.kind}, not provenance`);
  }
  const { data } = record;
  if (
    typeof data !== "object" ||
    data === null ||
    Array.isArray(data) ||
    data.version !== PROVENANCE_VERSION ||
    !(
      typeof data.requestId === "string" ||
      (data.requestId === null && record.kind === ARCHIVED_PROVENANCE)
    )
  ) {
    return err(
      `provenance ${record.id} must be a version ${PROVENANCE_VERSION} object with a requestId`,
    );
  }
  return ok({
    record,
    data,
    requestId: data.requestId,
    archived: record.kind === ARCHIVED_PROVENANCE,
  });
}

/** The record of `record`'s output for a copy of its text, segment `id`. */
export function copiedProvenance(
  record: AnnotationRecord,
  id: string,
  now: number,
): AnnotationRecord | null {
  const read = readProvenance(record);
  if (read.isErr() || read.value.requestId === null) return null;
  const { archived: _, replaces: __, ...data } = read.value.data;
  return { ...record, id, kind: PROVENANCE, data, updatedAt: now };
}
