/**
 * What a storage failure is called where the writer reads it. The one place
 * that says so: a failure's own `message` names the store, the record's key
 * and the browser's exception, and is for a log.
 */
import type { StorageError } from "./types";

/** A failure in the store's own words (`failure` in `./internal.ts`). */
const RAW = /^Storage (open|save|load|list|delete)\b/;
const FULL = /quota|(disk|storage|device) (is )?full|no space|out of space/i;

const isFull = (message: string, cause: unknown) =>
  (cause instanceof Error && cause.name === "QuotaExceededError") ||
  FULL.test(message);

/**
 * Says what went wrong and what to do, as sentences. `read_only` is a
 * refusal in a read-only tab: neither a failure nor a missing record, and
 * never retried. `next` is what to do about it, where trying again isn't it;
 * null when it is being done already.
 */
export function describeStorageError(
  error: StorageError | { readonly kind: "read_only" },
  next: string | null = "try again",
): string {
  const then = next === null ? "" : `, then ${next}`;
  const now =
    next === null ? "" : ` ${next.charAt(0).toUpperCase()}${next.slice(1)}.`;
  switch (error.kind) {
    case "ownership_conflict":
      return error.message;
    case "not_found":
      return error.collection === "documents"
        ? "That document no longer exists."
        : "It is no longer in this world.";
    case "read_only":
      return "This tab is read-only because Demiurge is open in another tab.";
    case "failure":
      if (isFull(error.message, error.cause))
        return `This browser is out of space. Free some up on this device${then}.`;
      // Written for the writer by whoever wrapped it.
      if (!RAW.test(error.message))
        return /[.!?]$/.test(error.message)
          ? error.message
          : `${error.message}.`;
      switch (error.operation) {
        case "open":
          return "This browser couldn’t open the world’s storage. Reload to try again.";
        case "load":
        case "list":
          return `This browser couldn’t read it.${now}`;
        case "save":
        case "delete":
          return `This browser couldn’t save it.${now}`;
      }
  }
}

/** The kinds `describeStorageError` words; any other error brings its own. */
const isStorage = (error: { readonly kind: string }): error is StorageError =>
  error.kind === "failure" ||
  error.kind === "not_found" ||
  error.kind === "read_only" ||
  error.kind === "ownership_conflict";

/** The same for an edit that storage, or the story itself, may refuse. */
export const describeRefusal = (
  error:
    | StorageError
    | { readonly kind: string; readonly message: string }
    | { readonly kind: "read_only" },
): string =>
  isStorage(error)
    ? describeStorageError(error)
    : "message" in error
      ? error.message
      : "This tab is read-only.";
