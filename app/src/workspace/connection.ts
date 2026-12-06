import { errAsync, okAsync, type ResultAsync } from "neverthrow";
import type {
  StorageAdapter,
  StorageError,
  StorageFailure,
} from "~/storage/types";
import { createConnectedStorage } from "./connected-storage";
import { createStore, type Store } from "./store";

/** `storage` with every write refused as read-only; reads pass through. */
const refusingWrites = (storage: StorageAdapter): StorageAdapter =>
  createConnectedStorage(
    {
      status: createStore<ConnectionStatus>({ kind: "open" }),
      run: (operation) => operation(storage),
      seal: () => null,
      close: () => undefined,
    },
    true,
  );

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
  /** Retries `operation` after a reopen only when it fails with a `failure`. */
  run<T, E extends { readonly kind: string } = StorageError>(
    operation: (storage: StorageAdapter) => ResultAsync<T, E | StorageError>,
  ): ResultAsync<T, E | StorageError>;
  /**
   * Takes the world for one writer, such as an import replacing it: until
   * `release`, every operation run otherwise sees storage that refuses
   * writes as read-only, so a command that read the world before can't
   * write over what the holder wrote. Null while another holds it.
   */
  seal(): Seal | null;
  close(): void;
}

/** The world held by one writer (`StorageConnection.seal`). */
export interface Seal {
  /** Runs `operation` with writes allowed. */
  run: StorageConnection["run"];
  /** Lets every operation write again. */
  release(): void;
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

  let sealed: Seal | null = null;
  /** Runs `operation` against the live adapter, reopening it once on a failure. */
  function live<T, E extends { readonly kind: string }>(
    operation: (storage: StorageAdapter) => ResultAsync<T, E | StorageError>,
  ): ResultAsync<T, E | StorageError> {
    const used = current;
    return operation(used).orElse((error) => {
      if (error.kind !== "failure") return errAsync(error);
      return reconnect(used).andThen(operation);
    });
  }

  return {
    status,
    run<T, E extends { readonly kind: string }>(
      operation: (storage: StorageAdapter) => ResultAsync<T, E | StorageError>,
    ): ResultAsync<T, E | StorageError> {
      // Checked on every attempt, so a retry after a reopen that comes once
      // the world is sealed is refused too.
      return live((storage) =>
        operation(sealed === null ? storage : refusingWrites(storage)),
      );
    },
    seal() {
      if (sealed !== null) return null;
      const seal: Seal = {
        run: live,
        release: () => {
          if (sealed === seal) sealed = null;
        },
      };
      sealed = seal;
      return seal;
    },
    close: () => current.close(),
  };
}
