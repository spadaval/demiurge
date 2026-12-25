import { errAsync, type ResultAsync } from "neverthrow";
import { batchContext, restoreContext } from "~/storage/internal";
import type { SyncMovedError } from "~/storage/sync-store";
import type {
  AgentRecordCollection,
  AnnotationCollection,
  Collection,
  CollectionName,
  ReadOnlyError,
  StorageAdapter,
  StorageError,
  StoredStoryRecord,
  TalkRecordCollection,
  TreeRecordCollection,
} from "~/storage/types";
import type { StorageConnection } from "./connection";

/**
 * A `StorageAdapter` for stores that take an adapter (world facts, outline,
 * timeline, story bible, talk pages, story trees), so they follow the workspace's connection without depending on
 * the workspace:
 * - Every operation runs through `connection`, so it uses the live adapter,
 *   and a failure it sees reopens the store and retries once, as document
 *   sessions do.
 * - In a read-only tab every write is refused with a `ReadOnlyError` before
 *   it reaches storage; reads still work.
 * - `guardedWrite` retries its whole callback against the reopened adapter;
 *   reads, authorization and outcome checks run again before another batch.
 *
 * It stays the same object across reconnects, so per-adapter command queues
 * (`storage/queue.ts`) keep one queue. `close` closes the connection.
 */
export function createConnectedStorage(
  connection: StorageConnection,
  readOnly: boolean,
): StorageAdapter {
  const run: StorageConnection["run"] = (operation) =>
    connection.run(operation);

  const write = <T, E extends { readonly kind: string } = StorageError>(
    refusal: ReadOnlyError,
    operation: (storage: StorageAdapter) => ResultAsync<T, E | StorageError>,
  ): ResultAsync<T, E | StorageError> =>
    readOnly ? errAsync(refusal) : run(operation);

  const versionWrite = <T>(
    operation: (storage: StorageAdapter) => ResultAsync<T, StorageError>,
  ) =>
    write<T>(
      { kind: "read_only", operation: "save", collection: "documents" },
      operation,
    );

  const syncWrite = <T>(
    operation: (
      storage: StorageAdapter,
    ) => ResultAsync<T, StorageError | SyncMovedError>,
  ) =>
    write<T, StorageError | SyncMovedError>(
      { kind: "read_only", operation: "save", collection: "documents" },
      operation,
    );

  const refused = (
    operation: ReadOnlyError["operation"],
    collection: CollectionName,
    id: string,
  ): ReadOnlyError => ({ kind: "read_only", operation, collection, id });

  const keyed = <T>(
    name: CollectionName,
    select: (storage: StorageAdapter) => Collection<T>,
    keyOf: (record: T) => string,
  ): Collection<T> => ({
    save: (record, origin) =>
      write(refused("save", name, keyOf(record)), (storage) =>
        select(storage).save(record, origin),
      ),
    load: (key) => run((storage) => select(storage).load(key)),
    list: () => run((storage) => select(storage).list()),
    delete: (key, origin) =>
      write(refused("delete", name, key), (storage) =>
        select(storage).delete(key, origin),
      ),
    listTombstones: () => run((storage) => select(storage).listTombstones()),
  });

  const annotations: AnnotationCollection = {
    ...keyed(
      "annotations",
      (storage) => storage.annotations,
      (r) => r.id,
    ),
    listForDocument: (documentId) =>
      run((storage) => storage.annotations.listForDocument(documentId)),
  };

  const agentRecords: AgentRecordCollection = {
    ...keyed(
      "agentRecords",
      (storage) => storage.agentRecords,
      (r) => r.id,
    ),
    listForSession: (sessionId) =>
      run((storage) => storage.agentRecords.listForSession(sessionId)),
  };

  const talkRecords: TalkRecordCollection = {
    ...keyed(
      "talkRecords",
      (storage) => storage.talkRecords,
      (r) => r.id,
    ),
    listForTopic: (topicId) =>
      run((storage) => storage.talkRecords.listForTopic(topicId)),
    listOfKind: (kind) =>
      run((storage) => storage.talkRecords.listOfKind(kind)),
  };

  const treeRecords: TreeRecordCollection = {
    ...keyed(
      "treeRecords",
      (storage) => storage.treeRecords,
      (r) => r.id,
    ),
    listForTree: (treeId) =>
      run((storage) => storage.treeRecords.listForTree(treeId)),
  };

  return {
    documents: keyed(
      "documents",
      (storage) => storage.documents,
      (r) => r.id,
    ),
    worldEntries: keyed(
      "worldEntries",
      (storage) => storage.worldEntries,
      (r) => r.documentId,
    ),
    annotations,
    requests: keyed(
      "requests",
      (storage) => storage.requests,
      (r) => r.id,
    ),
    outlines: keyed(
      "outlines",
      (storage) => storage.outlines,
      (r) => r.id,
    ),
    timelines: keyed(
      "timelines",
      (storage) => storage.timelines,
      (r) => r.id,
    ),
    storyRecords: {
      ...keyed<StoredStoryRecord>(
        "storyRecords",
        (storage) => storage.storyRecords,
        (r) => r.id,
      ),
      listOfKind: (kind) =>
        run((storage) => storage.storyRecords.listOfKind(kind)),
    },
    agentRecords,
    talkRecords,
    treeRecords,
    guardedWrite: (attempt, collection = "storyRecords") =>
      write({ kind: "read_only", operation: "save", collection }, attempt),
    batch: (writes, origin) => {
      const { collection = "documents", id, operation } = batchContext(writes);
      return write(
        {
          kind: "read_only",
          operation: operation === "delete" ? "delete" : "save",
          collection,
          ...(id === undefined ? {} : { id: String(id) }),
        },
        (storage) => storage.batch(writes, origin),
      );
    },
    dump: () => run((storage) => storage.dump()),
    readWriting: () => run((storage) => storage.readWriting()),
    restore: (records, options, origin) => {
      const { collection = "documents" } = restoreContext(records);
      return write(
        { kind: "read_only", operation: "save", collection },
        (storage) => storage.restore(records, options, origin),
      );
    },
    history: {
      changes: (query) => run((storage) => storage.history.changes(query)),
      entries: (change, version) =>
        run((storage) => storage.history.entries(change, version)),
      log: (options) => run((storage) => storage.history.log(options)),
      starts: () => run((storage) => storage.history.starts()),
      worldAt: (options) => run((storage) => storage.history.worldAt(options)),
      recordAt: (entry, collection, key) =>
        run((storage) => storage.history.recordAt(entry, collection, key)),
    },
    versions: {
      list: () => run((storage) => storage.versions.list()),
      state: (id) => run((storage) => storage.versions.state(id)),
      bases: (id) => run((storage) => storage.versions.bases(id)),
      create: (options) =>
        versionWrite((storage) => storage.versions.create(options)),
      edit: (id, change) =>
        versionWrite((storage) => storage.versions.edit(id, change)),
      name: (moment) =>
        versionWrite((storage) => storage.versions.name(moment)),
      unname: (id) => versionWrite((storage) => storage.versions.unname(id)),
      dismissDropped: () =>
        versionWrite((storage) => storage.versions.dismissDropped()),
      open: (id, expected) =>
        versionWrite((storage) => storage.versions.open(id, expected)),
      archive: () => run((storage) => storage.versions.archive()),
    },
    sync: {
      state: () => run((storage) => storage.sync.state()),
      place: () => run((storage) => storage.sync.place()),
      begin: (token, name) =>
        syncWrite((storage) => storage.sync.begin(token, name)),
      open: (options) => syncWrite((storage) => storage.sync.open(options)),
      bodies: () => run((storage) => storage.sync.bodies()),
      keepBodies: (progress) =>
        write(
          { kind: "read_only", operation: "save", collection: "requests" },
          (storage) => storage.sync.keepBodies(progress),
        ),
      linkedKeys: (options) =>
        run((storage) => storage.sync.linkedKeys(options)),
      write: (write) => syncWrite((storage) => storage.sync.write(write)),
      rename: (options) => syncWrite((storage) => storage.sync.rename(options)),
      agreed: (keys) => run((storage) => storage.sync.agreed(keys)),
      details: (entries) => run((storage) => storage.sync.details(entries)),
      revisions: () => run((storage) => storage.sync.revisions()),
      entries: (range) => run((storage) => storage.sync.entries(range)),
    },
    removeOldHistory: () =>
      write(
        { kind: "read_only", operation: "delete", collection: "documents" },
        (storage) => storage.removeOldHistory(),
      ),
    close: () => connection.close(),
  };
}
