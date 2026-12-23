/**
 * Who makes a write, carried by the adapter it is made through: a module that
 * takes a `StorageAdapter` needs no word of the change log.
 */
import type { ChangeOrigin } from "./change-log";
import type { Collection, StorageAdapter } from "./types";

const roots = new WeakMap<StorageAdapter, StorageAdapter>();

/**
 * The adapter that views made by `recordedAs` stand on. Anything kept per
 * adapter (queues, guards, running sessions) is kept under this, so two
 * writers of one store still share it.
 */
export const rootStorage = (storage: StorageAdapter): StorageAdapter =>
  roots.get(storage) ?? storage;

/**
 * `storage`, with every write recorded as `origin`. A view of a view records
 * the outer one's origin, so the caller nearest the write can say more.
 */
export function recordedAs(
  storage: StorageAdapter,
  origin: ChangeOrigin,
): StorageAdapter {
  const keyed = <T, C extends Collection<T>>(collection: C): C => ({
    ...collection,
    save: (record: T, as?: ChangeOrigin) =>
      collection.save(record, as ?? origin),
    delete: (key: string, as?: ChangeOrigin) =>
      collection.delete(key, as ?? origin),
  });
  const guarded = storage.guardedWrite?.bind(storage);
  const view: StorageAdapter = {
    ...storage,
    documents: keyed(storage.documents),
    worldEntries: keyed(storage.worldEntries),
    annotations: keyed(storage.annotations),
    requests: keyed(storage.requests),
    outlines: keyed(storage.outlines),
    timelines: keyed(storage.timelines),
    storyRecords: keyed(storage.storyRecords),
    agentRecords: keyed(storage.agentRecords),
    talkRecords: keyed(storage.talkRecords),
    treeRecords: keyed(storage.treeRecords),
    ...(guarded
      ? {
          guardedWrite: (attempt, collection) =>
            guarded(
              (current) => attempt(recordedAs(current, origin)),
              collection,
            ),
        }
      : {}),
    batch: (writes, as) => storage.batch(writes, as ?? origin),
    restore: (records, options, as) =>
      storage.restore(records, options, as ?? origin),
  };
  roots.set(view, rootStorage(storage));
  return view;
}
