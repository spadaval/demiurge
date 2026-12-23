import { describePassageError } from "~/app/passages-model";
import type { LlmError } from "~/llm/types";
import type { GenerateError, GenerationResult } from "./generator";

/** A sentence for the writer about why a generate command failed. */
export function describeGenerateError(error: GenerateError): string {
  switch (error.kind) {
    case "read_only":
      // A storage refusal (no reason) also means another tab holds the world.
      return !("reason" in error) || error.reason.kind === "other_tab"
        ? "This tab is read-only because Demiurge is open in another tab."
        : "This document is read-only because Demiurge couldn't save a copy of it before editing. Free up disk space, then close and reopen it.";
    case "busy":
      return "A generation is already running in this document. Stop it first.";
    case "unknown_profile":
      return `There is no backend profile named "${error.profile}".`;
    case "invalid_request":
      return `Not sent: ${error.message}.`;
    case "block_not_found":
      return "The place to generate at is no longer in the document.";
    case "segment_not_found":
      return "That AI text is no longer in the document.";
    case "segment_generating":
      return "That AI text is still being generated.";
    case "no_provenance":
      return "Demiurge has no record of the request that made this AI text, so it can't regenerate it.";
    case "invalid_provenance":
      return `The record of this AI text is damaged (${error.reason}).`;
    case "alternatives_unavailable":
      return `Not sent, because the text it would replace can't be kept as an alternative. ${describePassageError(error.error)}`;
    case "generation_failed":
      return `Generation stopped on an unexpected error (${error.message}). The text so far is kept.`;
    case "world_context_failed":
      return `The world notes couldn't be loaded (${error.error.kind}).`;
    case "bible_context_failed":
      return `The story bible couldn't be read for this scene (${"message" in error.error ? error.error.message : error.error.kind}).`;
    case "private_document":
      return "The World Scratchpad is excluded from model requests.";
    case "unknown_pin":
      return `A pinned entry no longer exists (${error.entry}). Unpin it to generate.`;
    case "budget_too_small":
      return `The budget of ${error.limit} ${error.unit} is too small: the instruction and the shortest story window need ${error.required}.`;
    case "cursor_not_found":
    case "invalid_cursor":
      return "The cursor position is no longer in the document.";
    case "invalid_content":
      return `The document has content Demiurge can't read (${error.reason} at ${error.path}).`;
    case "invalid_markdown":
      return `The document has content Demiurge can't read (${error.reason}).`;
    case "invalid_request_record":
      return `The stored request ${error.id} is damaged (${error.reason}).`;
    case "not_found":
      return `The ${error.collection} record ${error.id} no longer exists.`;
    case "ownership_conflict":
    case "failure":
      return error.message;
  }
}

/** Said when a request went out retargeted (`GenerationResult.retargeted`). */
export const RETARGETED =
  "The model settings had changed since this request was made, so it went to the server and model set there now.";

/** Sentences for the writer about how a generation ended, or null if it simply finished. */
export function describeGenerationResult(
  result: GenerationResult,
): string | null {
  const outcome = describeOutcome(result);
  if (!result.retargeted) return outcome;
  return outcome ? `${outcome} ${RETARGETED}` : RETARGETED;
}

function describeOutcome(result: GenerationResult): string | null {
  const nothing = result.segmentId === null;
  const back = result.restored ? " The earlier text is back." : "";
  switch (result.outcome) {
    case "complete":
      return nothing ? `The model returned no text.${back}` : null;
    case "cancelled":
      return nothing
        ? `Stopped. No text was kept.${back}`
        : "Stopped. The text so far is kept.";
    case "stopped":
      return "Stopped because you edited the AI text. What it showed is kept.";
    case "failed": {
      const reason = result.error
        ? llmReason(result.error)
        : "the request failed";
      return nothing
        ? `Generation failed: ${reason}${back && `.${back}`}`
        : `Generation failed part-way (${reason}). The text so far is kept.`;
    }
  }
}

/** Why an LLM request failed, with what to check when it never got an answer. */
export function llmReason(error: LlmError): string {
  return error.kind === "network"
    ? `${error.message}. Is the server running, and does it accept requests from this page (CORS)?`
    : error.message;
}
