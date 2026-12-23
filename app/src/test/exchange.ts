/**
 * Two stores that hold records written on two devices. How devices combine
 * their changes is `src/sync/`'s to say; code that reads records has to cope
 * with whatever mix that gives, and this makes one: each side gets every
 * record the other changed, and `first` wins one that both did.
 */
import { canonicalJson } from "~/storage/canonical";
import { LOGGED_COLLECTIONS } from "~/storage/change-log";
import { syncedKey } from "~/storage/internal";
import type { Collection, StorageAdapter } from "~/storage/types";

type AnyRecord = Parameters<typeof syncedKey>[1];

export function createExchange(first: StorageAdapter, second: StorageAdapter) {
  /** What both held when they last exchanged. */
  const shared = new Map<string, string>();
  const read = async (storage: StorageAdapter) => {
    const found = new Map<string, AnyRecord>();
    for (const name of LOGGED_COLLECTIONS)
      for (const record of (await storage[name].list())._unsafeUnwrap())
        found.set(`${name}\n${syncedKey(name, record)}`, record);
    return found;
  };
  return async (): Promise<void> => {
    const [a, b] = [await read(first), await read(second)];
    for (const place of new Set([...shared.keys(), ...a.keys(), ...b.keys()])) {
      const [name = "", key = ""] = place.split("\n");
      const text = (records: typeof a) =>
        records.has(place) ? canonicalJson(records.get(place)) : undefined;
      const changed = text(a) !== shared.get(place);
      const [to, record, kept] = changed
        ? [second, a.get(place), text(a)]
        : [first, b.get(place), text(b)];
      if (kept === undefined) shared.delete(place);
      else shared.set(place, kept);
      if (text(a) === text(b)) continue;
      // `place` was made from a collection's name and a record of it.
      const collection = to[
        name as (typeof LOGGED_COLLECTIONS)[number]
      ] as unknown as Collection<AnyRecord>;
      (record === undefined
        ? await collection.delete(key)
        : await collection.save(record)
      )._unsafeUnwrap();
    }
  };
}
