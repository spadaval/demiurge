/**
 * This browser profile's ID, kept in a key-value store (localStorage in the
 * browser), like the tabs. A world's change log takes it when the log starts
 * and keeps its own copy, which sync replaces if another profile turns out to
 * use the same one (`docs/rebuild/sync.md`, "A copied profile"). The key keeps
 * the old product name, as `workspace/tabs.ts` does.
 */
import { newChangeId } from "~/storage/change-log";
import type { KeyValueStore } from "~/workspace/tabs";

const DEVICE_ID_KEY = "worldcrafter:device-id";

/**
 * This browser profile's device ID, minted on first use. If the store can't
 * keep it, the ID lasts until the page closes.
 */
export function loadDeviceId(
  store: KeyValueStore,
  mint: () => string = () => crypto.randomUUID(),
): string {
  const known = store.getItem(DEVICE_ID_KEY);
  if (known) return known;
  const id = mint();
  try {
    store.setItem(DEVICE_ID_KEY, id);
  } catch {
    // Storage is full or blocked; sync still works with this ID for now.
  }
  return id;
}

/** `loadDeviceId` in this browser, for the change log of a world it opens. */
export function thisDevice(): string {
  try {
    // `randomUUID` is missing on plain HTTP origins, where saving works.
    return loadDeviceId(globalThis.localStorage, newChangeId);
  } catch {
    // The browser refuses localStorage. The world still has to open, and its
    // log keeps the ID it gets.
    return newChangeId();
  }
}
