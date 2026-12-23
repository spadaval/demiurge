import { describeRefusal, describeStorageError } from "~/storage/describe";
import type { SaveStatus } from "~/workspace/document-session";
import type { PersistenceResult } from "~/workspace/persistence";
import type { CommandError } from "~/workspace/workspace";
import type { WriterRole } from "~/workspace/writer-lock";

export { describeRefusal, describeStorageError };

/** Facts about this tab, settled at startup. */
export interface Environment {
  readonly role: WriterRole;
  readonly persistence: PersistenceResult;
  /** `memory`: nothing is saved (the synthetic demo world). */
  readonly storage: "indexeddb" | "memory";
  /** The world's name, when it has one. */
  readonly worldName: string | null;
}

export function describeCommandError(error: CommandError): string {
  switch (error.kind) {
    case "ownership_conflict":
    case "not_found":
    case "failure":
    case "read_only":
      return describeStorageError(error);
    case "closed":
      return "The tab was closed before the document finished opening.";
    case "still_open":
      return "The document was saved, but its tab stayed open: it was opened again, or an earlier close of it hadn't finished.";
    case "unsaved":
      return `Not closed: ${describeSaveStatus(error.status)}`;
  }
}

/** Why a document can't be changed, as a sentence. */
export const READ_ONLY = describeStorageError({ kind: "read_only" });

export function describeSaveStatus(status: SaveStatus): string {
  switch (status.kind) {
    case "saved":
      return "Saved";
    case "unsaved":
      return "Unsaved changes";
    case "saving":
      return "Saving…";
    case "read_only":
      return "Read-only";
    case "invalid":
      return `Not saved: the document has content Demiurge can't store (${status.error.reason}${
        status.error.kind === "invalid_content"
          ? ` at ${status.error.path}`
          : ""
      }). Undo the last change to fix it.`;
    case "failed":
      return status.error.kind === "read_only"
        ? `Not saved: ${describeStorageError(status.error)}`
        : `Not saved: ${describeStorageError(status.error, null)} Retrying.`;
  }
}
