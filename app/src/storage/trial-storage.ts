/** The storages that sync's three-device runs use (`sync/combine/stored-trial.ts`). */
import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { openIndexedDbStorage } from "./indexeddb";
import { createMemoryStorage } from "./memory";
// `bun test` loads it for every test; the script has only this.
import "./test-key-range";
import type { StorageAdapter } from "./types";

export interface TrialStorage {
  /** Storage as a new browser profile has it. */
  open(): Promise<StorageAdapter>;
  /**
   * Makes the transaction that asks for the `nth` change from now fail there.
   * Returns how to call that off. Absent where a write is never half done.
   */
  readonly tear?: (nth: number) => () => void;
}

/** Counts down the changes left until a transaction fails; 0 for never. */
let left = 0;
let watched = false;

/** Lets `left` end a transaction at any change it makes. */
function watch(): void {
  if (watched) return;
  watched = true;
  for (const name of ["put", "add", "delete", "clear"] as const) {
    const real = IDBObjectStore.prototype[name] as (
      ...args: unknown[]
    ) => unknown;
    Object.defineProperty(IDBObjectStore.prototype, name, {
      configurable: true,
      writable: true,
      value(this: IDBObjectStore, ...args: unknown[]) {
        const request = real.apply(this, args);
        // A browser ends one from outside, never within the call that asks.
        if (left > 0 && --left === 0)
          queueMicrotask(() => this.transaction.abort());
        return request;
      },
    });
  }
}

export const TRIAL_STORAGES: Readonly<
  Record<"memory" | "IndexedDB", TrialStorage>
> = {
  // Memory makes a write in one go: it never stops halfway.
  memory: { open: async () => createMemoryStorage() },
  IndexedDB: {
    open: async () =>
      (
        await openIndexedDbStorage({
          name: "worldcrafter-trial",
          factory: new IDBFactory(),
        })
      )._unsafeUnwrap(),
    tear(nth) {
      watch();
      left = nth;
      return () => {
        left = 0;
      };
    },
  },
};
