/** A test helper. It is here because only `src/storage` touches IndexedDB. */
import { IDBFactory } from "fake-indexeddb";
import { openIndexedDbStorage } from "./indexeddb";
import type { StorageAdapter } from "./types";

/** A world of its own, in a browser that never had one. */
export const freshWorld = async (): Promise<StorageAdapter> =>
  (
    await openIndexedDbStorage({
      name: crypto.randomUUID(),
      factory: new IDBFactory(),
    })
  )._unsafeUnwrap();
