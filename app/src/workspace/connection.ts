import { errAsync, okAsync, type ResultAsync } from "neverthrow";
import type {
  StorageAdapter,
  StorageError,
  StorageFailure,
} from "~/storage/types";
import { versionProblem } from "~/storage/versions";
import { createStore, type Store } from "./store";

export type ConnectionStatus =
  | { readonly kind: "open" }
  /** Reopening failed; nothing can be saved until it succeeds. */
  | { readonly kind: "lost"; readonly error: StorageFailure };

/**
 * The live storage adapter, reopened when it stops working. An IndexedDB
 * connection can close under the app (another tab upgrades the schema, the
 * browser closes it, WebKit drops it after backgrounding) and then every
 * operation fails. Each failed operation here reopens the store once and
 * retries; if reopening fails the status becomes `lost`, so the UI can tell
 * the writer instead of appearing to save.
 */
export interface StorageConnection {
  readonly status: Store<ConnectionStatus>;
  /**
   * Retries `operation` after a reopen only when it fails with a `failure`
   * that isn't a `VersionProblem`, which is storage refusing and not failing.
   * An operation may fail with errors of its own besides `StorageError`, such
   * as `restore`'s `store_not_empty`; they pass through untouched.
   * The callback defines the retry boundary: guarded story writes supply their
   * full read/check/write attempt, not only the batch it prepared. A failure
   * does not prove that a write failed to commit.
   */
  run<T, E extends { readonly kind: string } = StorageError>(
    operation: (storage: StorageAdapter) => ResultAsync<T, E | StorageError>,
  ): ResultAsync<T, E | StorageError>;
  close(): void;
}

export function createStorageConnection(
  initial: StorageAdapter,
  reopen: () => ResultAsync<StorageAdapter, StorageError>,
): StorageConnection {
  let current = initial;
  let reopening: ResultAsync<StorageAdapter, StorageError> | null = null;
  const status = createStore<ConnectionStatus>({ kind: "open" });

  const reconnect = (failed: StorageAdapter) => {
    // Another operation may already have replaced the adapter.
    if (current !== failed) return okAsync(current);
    if (!reopening) {
      failed.close();
      reopening = reopen()
        .map((storage) => {
          current = storage;
          status.set({ kind: "open" });
          return storage;
        })
        .mapErr((error) => {
          if (error.kind === "failure") status.set({ kind: "lost", error });
          return error;
        });
      void reopening.then(() => {
        reopening = null;
      });
    }
    return reopening;
  };

  return {
    status,
    run<T, E extends { readonly kind: string }>(
      operation: (storage: StorageAdapter) => ResultAsync<T, E | StorageError>,
    ): ResultAsync<T, E | StorageError> {
      const used = current;
      return operation(used).orElse((error) => {
        if (error.kind !== "failure") return errAsync(error);
        // Storage works and said no, as to a name that is taken. Closing it
        // and asking again would change nothing.
        if (versionProblem(error as StorageFailure) !== null)
          return errAsync(error);
        return reconnect(used).andThen(operation);
      });
    },
    close: () => current.close(),
  };
}
