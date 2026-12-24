/** The storages that sync's three-device runs use (`sync/combine/stored-trial.ts`). */
import { IDBFactory } from "fake-indexeddb";
import { openIndexedDbStorage } from "./indexeddb";
import { createMemoryStorage } from "./memory";
// `bun test` loads it for every test; the script has only this.
import "./test-key-range";
import type { StorageAdapter } from "./types";

export interface TrialStorage {
  /** Storage as a new browser profile has it. */
  open(): Promise<StorageAdapter>;
  /**
   * Makes the transaction that asks `storage`, which `open` gave, for the
   * `nth` change from now fail there. Returns how to call that off. Absent
   * where a write is never half done.
   */
  readonly tear?: (storage: StorageAdapter, nth: number) => () => void;
}

/** Counts down the changes left until a transaction fails; 0 for never. */
interface Fuse {
  left: number;
}
const fuses = new WeakMap<StorageAdapter, Fuse>();

/** Lets `fuse` end a transaction of this one connection at any change it makes. */
function watch(database: IDBDatabase, fuse: Fuse): void {
  const watched = new WeakSet<IDBObjectStore>();
  const watchStore = (store: IDBObjectStore) => {
    if (watched.has(store)) return store;
    watched.add(store);
    for (const name of ["put", "add", "delete", "clear"] as const) {
      const real = store[name].bind(store) as (...args: unknown[]) => unknown;
      Object.defineProperty(store, name, {
        value(...args: unknown[]) {
          const request = real(...args);
          // A browser ends one from outside, never within the call that asks.
          if (fuse.left > 0 && --fuse.left === 0)
            queueMicrotask(() => store.transaction.abort());
          return request;
        },
      });
    }
    return store;
  };
  const begin = database.transaction.bind(database);
  Object.defineProperty(database, "transaction", {
    value(...args: Parameters<IDBDatabase["transaction"]>) {
      const transaction = begin(...args);
      const store = transaction.objectStore.bind(transaction);
      Object.defineProperty(transaction, "objectStore", {
        value: (name: string) => watchStore(store(name)),
      });
      return transaction;
    },
  });
}

async function openTearable(): Promise<StorageAdapter> {
  const fuse: Fuse = { left: 0 };
  const factory = new IDBFactory();
  const open = factory.open.bind(factory);
  factory.open = (name, version) => {
    const request = open(name, version);
    request.addEventListener("success", () => watch(request.result, fuse));
    return request;
  };
  const opened = await openIndexedDbStorage({
    name: "worldcrafter-trial",
    factory,
  });
  const storage = opened._unsafeUnwrap();
  fuses.set(storage, fuse);
  return storage;
}

export const TRIAL_STORAGES: Readonly<
  Record<"memory" | "IndexedDB", TrialStorage>
> = {
  // Memory makes a write in one go: it never stops halfway.
  memory: { open: async () => createMemoryStorage() },
  IndexedDB: {
    open: openTearable,
    tear(storage, nth) {
      const fuse = fuses.get(storage);
      if (fuse === undefined)
        throw new Error("`open` didn't give this storage");
      fuse.left = nth;
      return () => {
        fuse.left = 0;
      };
    },
  },
};
