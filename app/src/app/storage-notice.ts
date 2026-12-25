/**
 * Whether the browser may remove this world, and whether the writer has put
 * the notice about it away. What puts a world at risk is the browser, not the
 * world, so one choice holds for every world here. Settings, Worlds goes on
 * saying it.
 */
import { createStore, type Store } from "~/workspace/store";
import type { KeyValueStore } from "~/workspace/tabs";
import { useEnvironment, useServices, useStore } from "./hooks";

export interface StorageNoticeStore extends Store<boolean> {
  putAway(): void;
}

// Under the old product name, like every key beside it.
const KEY = "worldcrafter:storage-notice";

/** Holds true once the notice is put away. */
export function createStorageNoticeStore(
  keyValue: KeyValueStore,
): StorageNoticeStore {
  const store = createStore(keyValue.getItem(KEY) === "away");
  return {
    ...store,
    putAway() {
      store.set(true);
      try {
        keyValue.setItem(KEY, "away");
      } catch (cause) {
        // It only comes back with the next visit.
        console.warn("Could not save that the notice was put away", cause);
      }
    },
  };
}

/** The open world is only in this browser, which hasn't promised to keep it. */
export function useStorageAtRisk(): boolean {
  const { persistence, storage } = useEnvironment();
  const { sync } = useServices();
  // The server's copy outlasts what this browser removes.
  const { onServer } = useStore(sync.state);
  return (
    storage === "indexeddb" && persistence !== "granted" && onServer === false
  );
}
