import { errAsync, okAsync, type ResultAsync } from "neverthrow";
import {
  APP_ORIGIN,
  annotationDocument,
  type ChangeOrigin,
  diffRecord,
  isLinked,
  type LinkChange,
  LOGGED_COLLECTIONS,
  type LoggedCollectionName,
  type RecordChange,
  stateOf,
  type WorldState,
} from "./change-log";
import {
  batchContext,
  type FailureContext,
  failure,
  notFound,
  restoreContext,
  snapshotInfo,
  syncedKey,
  touchedBy,
} from "./internal";
import { createMemoryHistory, MEMORY_VERSION } from "./memory-history";
import {
  checkReceived,
  type RecordKey,
  type RecordWrite,
  type StoredRevision,
  type SyncMovedError,
  type SyncState,
  type SyncStore,
  sameState,
} from "./sync-store";
import type {
  AgentRecordCollection,
  AnnotationCollection,
  AnnotationRecord,
  BatchWrite,
  Collection,
  JsonValue,
  NewSnapshot,
  Snapshot,
  SnapshotCollection,
  SnapshotInfo,
  StorageAdapter,
  StorageError,
  StoredAgentRecord,
  StoredDocument,
  StoredOutline,
  StoredRequest,
  StoredStoryRecord,
  StoredTalkRecord,
  StoredTimeline,
  StoredTreeRecord,
  SyncedCollectionName,
  TalkRecordCollection,
  Tombstone,
  TreeRecordCollection,
  WorldEntry,
  WorldRecords,
} from "./types";
import {
  COLLECTION_NAMES,
  type CollectionName,
  type CollectionRecords,
  type RestoreError,
} from "./types";
import { editVersion } from "./versions";

/**
 * Storage held in memory, for tests and for running without persistence.
 * Values are deep-copied on the way in and out, as IndexedDB does, so callers
 * can never mutate stored state by reference.
 */
export function createMemoryStorage(): StorageAdapter {
  let closed = false;

  /** Runs `work` unless the store is closed, turning throws into failures. */
  function run<T>(
    context: FailureContext,
    work: () => T,
  ): ResultAsync<T, StorageError> {
    if (closed) {
      return errAsync(failure(context, new Error("storage is closed")));
    }
    try {
      return okAsync(work());
    } catch (cause) {
      return errAsync(failure(context, cause));
    }
  }

  function sorted<T>(records: Map<string, T>): T[] {
    return [...records.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([, record]) => record);
  }

  /** Deleted keys and when, per synced collection. */
  const tombstones = new Map<SyncedCollectionName, Map<string, number>>();
  const tombstonesOf = (collection: SyncedCollectionName) => {
    let deleted = tombstones.get(collection);
    if (deleted === undefined) {
      deleted = new Map();
      tombstones.set(collection, deleted);
    }
    return deleted;
  };
  /** Stores an already-copied record and removes its key's tombstone. */
  const put = <T>(
    collection: SyncedCollectionName,
    records: Map<string, T>,
    key: string,
    record: T,
  ) => {
    records.set(key, record);
    tombstonesOf(collection).delete(key);
  };
  const remove = (
    collection: SyncedCollectionName,
    records: Map<string, unknown>,
    key: string,
    deletedAt: number,
  ) => {
    records.delete(key);
    tombstonesOf(collection).set(key, deletedAt);
  };

  const history = createMemoryHistory();
  /**
   * Runs `write`, which saves or deletes `touched`, and records what it
   * changed. If either throws, both are undone.
   */
  function recorded<T>(
    touched: ReadonlyMap<SyncedCollectionName, ReadonlySet<string>>,
    origin: ChangeOrigin = APP_ORIGIN,
    write: () => T,
  ): T {
    const at = Date.now();
    const before = [...touched].flatMap(([collection, keys]) =>
      [...keys].map((key) => ({
        collection,
        key,
        record: maps[collection].get(key),
        deletedAt: tombstonesOf(collection).get(key),
      })),
    );
    const heldSnapshots = new Map(snapshotRecords);
    const heldSnapshotId = nextSnapshotId;
    try {
      const result = write();
      const records: RecordChange[] = [];
      const links: LinkChange[] = [];
      const documents = new Map<string, string | undefined>();
      for (const { collection, key, record } of before) {
        const now = maps[collection].get(key);
        if (isLinked(collection, key)) {
          if (now) links.push({ collection, key });
          else if (record) links.push({ collection, key, deleted: true });
          continue;
        }
        // `isLinked` is true of every request, so this is a logged collection.
        const name = collection as LoggedCollectionName;
        const change = diffRecord(name, key, record, now);
        if (change) records.push(change);
        if (name === "annotations")
          documents.set(key, annotationDocument(record, now));
      }
      if (records.length > 0 || links.length > 0)
        history.add(
          { kind: "edit", at, version: MEMORY_VERSION, records, links },
          origin,
          (annotation) => documents.get(annotation),
        );
      return result;
    } catch (cause) {
      for (const { collection, key, record, deletedAt } of before) {
        const map: Map<string, unknown> = maps[collection];
        if (record === undefined) map.delete(key);
        else map.set(key, record);
        if (deletedAt === undefined) tombstonesOf(collection).delete(key);
        else tombstonesOf(collection).set(key, deletedAt);
      }
      snapshotRecords.clear();
      for (const [id, snapshot] of heldSnapshots)
        snapshotRecords.set(id, snapshot);
      nextSnapshotId = heldSnapshotId;
      throw cause;
    }
  }

  function keyed<T>(
    collection: SyncedCollectionName,
    keyOf: (record: T) => string,
    records = new Map<string, T>(),
  ): Collection<T> {
    return {
      save: (record, origin) =>
        run({ operation: "save", collection, id: keyOf(record) }, () => {
          const key = keyOf(record);
          const copy = structuredClone(record);
          recorded(new Map([[collection, new Set([key])]]), origin, () =>
            put(collection, records, key, copy),
          );
        }),
      load: (key) =>
        run({ operation: "load", collection, id: key }, () =>
          records.get(key),
        ).andThen((record) =>
          record === undefined
            ? errAsync(notFound(collection, key))
            : okAsync(structuredClone(record)),
        ),
      list: () =>
        run({ operation: "list", collection }, () =>
          structuredClone(sorted(records)),
        ),
      delete: (key, origin) =>
        run({ operation: "delete", collection, id: key }, () => {
          recorded(new Map([[collection, new Set([key])]]), origin, () =>
            remove(collection, records, key, Date.now()),
          );
        }),
      listTombstones: () =>
        run({ operation: "list", collection }, () =>
          [...tombstonesOf(collection).entries()]
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([key, deletedAt]): Tombstone => ({ key, deletedAt })),
        ),
    };
  }

  const documentRecords = new Map<string, StoredDocument>();
  const worldEntryRecords = new Map<string, WorldEntry>();
  const requestRecords = new Map<string, StoredRequest>();
  const outlineRecords = new Map<string, StoredOutline>();
  const timelineRecords = new Map<string, StoredTimeline>();
  const storyRecords = new Map<string, StoredStoryRecord>();
  const agentRecordMap = new Map<string, StoredAgentRecord>();
  const agentStore = keyed<StoredAgentRecord>(
    "agentRecords",
    (record) => record.id,
    agentRecordMap,
  );
  const agentRecords: AgentRecordCollection = {
    ...agentStore,
    listForSession: (sessionId) =>
      agentStore
        .list()
        .map((all) => all.filter((record) => record.sessionId === sessionId)),
  };
  const talkRecordMap = new Map<string, StoredTalkRecord>();
  const talkStore = keyed<StoredTalkRecord>(
    "talkRecords",
    (record) => record.id,
    talkRecordMap,
  );
  const talkRecords: TalkRecordCollection = {
    ...talkStore,
    listForTopic: (topicId) =>
      talkStore
        .list()
        .map((all) => all.filter((record) => record.topicId === topicId)),
    listOfKind: (kind) =>
      talkStore
        .list()
        .map((all) => all.filter((record) => record.kind === kind)),
  };
  const treeRecordMap = new Map<string, StoredTreeRecord>();
  const treeStore = keyed<StoredTreeRecord>(
    "treeRecords",
    (record) => record.id,
    treeRecordMap,
  );
  const treeRecords: TreeRecordCollection = {
    ...treeStore,
    listForTree: (treeId) =>
      treeStore
        .list()
        .map((all) => all.filter((record) => record.treeId === treeId)),
  };
  const annotationRecords = new Map<string, AnnotationRecord>();
  const annotationStore = keyed<AnnotationRecord>(
    "annotations",
    (record) => record.id,
    annotationRecords,
  );
  const annotations: AnnotationCollection = {
    ...annotationStore,
    listForDocument: (documentId) =>
      annotationStore
        .list()
        .map((all) => all.filter((record) => record.documentId === documentId)),
  };

  /** Every keyed collection's records, so a restore can't leave one out. */
  const maps: {
    readonly [Name in SyncedCollectionName]: Map<
      string,
      CollectionRecords[Name]
    >;
  } = {
    documents: documentRecords,
    worldEntries: worldEntryRecords,
    annotations: annotationRecords,
    requests: requestRecords,
    outlines: outlineRecords,
    timelines: timelineRecords,
    storyRecords,
    agentRecords: agentRecordMap,
    talkRecords: talkRecordMap,
    treeRecords: treeRecordMap,
  };

  const snapshotRecords = new Map<number, Snapshot>();
  let nextSnapshotId = 1;
  /** Stores an already-copied snapshot. */
  const addSnapshot = (input: NewSnapshot) => {
    const snapshot: Snapshot = {
      ...input,
      id: nextSnapshotId,
      createdAt: Date.now(),
    };
    snapshotRecords.set(snapshot.id, snapshot);
    nextSnapshotId += 1;
    return snapshotInfo(snapshot);
  };
  const snapshots: SnapshotCollection = {
    save: (input) =>
      run(
        { operation: "save", collection: "snapshots", id: input.documentId },
        () => addSnapshot(structuredClone(input)),
      ),
    list: (documentId) =>
      run({ operation: "list", collection: "snapshots", id: documentId }, () =>
        [...snapshotRecords.values()]
          .filter((snapshot) => snapshot.documentId === documentId)
          .sort((a, b) => a.id - b.id)
          .map(snapshotInfo),
      ),
    load: (id) =>
      run({ operation: "load", collection: "snapshots", id }, () =>
        snapshotRecords.get(id),
      ).andThen((snapshot) =>
        snapshot === undefined
          ? errAsync(notFound("snapshots", id))
          : okAsync(structuredClone(snapshot)),
      ),
  };

  /** What sync keeps (`sync-store.ts`). */
  function createSync(): SyncStore {
    let state: SyncState | null = null;
    const revisions = new Map<number, StoredRevision>();
    const agreed = new Map<string, { write: RecordWrite; at: string }>();
    const place = ({ collection, key }: RecordKey) => `${collection}/${key}`;
    const live = () =>
      stateOf(
        Object.fromEntries(
          LOGGED_COLLECTIONS.map((name) => [name, sorted<unknown>(maps[name])]),
        ) as unknown as WorldState,
      );
    const writesOf = (records: WorldState): RecordWrite[] =>
      LOGGED_COLLECTIONS.flatMap((collection) =>
        records[collection].map((record) => ({
          collection,
          key: syncedKey(collection, record),
          record: record as unknown as JsonValue,
          deletedAt: 0,
        })),
      );
    const keep = (write: RecordWrite) => {
      const at = place(write);
      if (write.record === null) agreed.delete(at);
      else agreed.set(at, { write, at });
    };
    const writeLive = ({ collection, key, record, deletedAt }: RecordWrite) => {
      const records: Map<string, unknown> = maps[collection];
      if (record === null) remove(collection, records, key, deletedAt);
      else put(collection, records, key, structuredClone(record));
    };
    const read = <T>(work: () => T) =>
      run({ operation: "list" }, () => structuredClone(work()));
    /**
     * Copies `input` and has `check` pass it before `work` changes anything,
     * so that nothing after that can fail.
     */
    const write = <I, T>(
      input: I,
      check: (input: I) => boolean,
      work: (input: I) => T,
    ): ResultAsync<T, StorageError | SyncMovedError> =>
      run({ operation: "save" }, () => {
        const copy = structuredClone(input);
        return check(copy) ? { done: structuredClone(work(copy)) } : null;
      }).andThen((result) =>
        result
          ? okAsync(result.done)
          : errAsync<T, SyncMovedError>({ kind: "sync_moved" }),
      );
    return {
      state: () => read(() => state),
      place: () => read(() => history.place()),
      begin: (token, name) =>
        write(
          { token, name },
          () => state === null,
          () => {
            const { last, version } = history.place();
            state = {
              token,
              world: null,
              version,
              agreed: 0,
              sent: 0,
              upload: { through: last, name },
              log: null,
            };
            structuredClone(writesOf(live())).forEach(keep);
            return state;
          },
        ),
      open: (options) =>
        write(
          options,
          ({ state: next }) =>
            state === null &&
            history.place().last === 1 &&
            next.version === MEMORY_VERSION &&
            writesOf(live()).length === 0,
          ({ state: next, records, device }) => {
            history.open(records, device);
            state = next;
            for (const record of writesOf(records)) {
              keep(record);
              writeLive(record);
            }
          },
        ),
      write: (input) =>
        write(
          input,
          ({ from, live, received = [] }) => {
            for (const part of received) {
              checkReceived(part);
              for (const { device, seq } of part.entries)
                if (history.range({ device, first: seq, last: seq }).length > 0)
                  throw new Error(`entry ${device}/${seq} is here already`);
            }
            return (
              sameState(state, from) &&
              (!live || live.last === history.place().last)
            );
          },
          (next) => {
            state = next.to;
            for (const revision of next.revisions ?? [])
              revisions.set(revision.rev, revision);
            next.agreed?.forEach(keep);
            next.received?.forEach(history.receive);
            next.live?.records.forEach(writeLive);
          },
        ),
      rename: (options) =>
        write(
          options,
          ({ was }) => was === history.place().device,
          ({ device, after }) => history.rename(device, after),
        ),
      agreed: (keys) =>
        read(() =>
          (keys
            ? keys.flatMap((key) => agreed.get(place(key)) ?? [])
            : [...agreed.values()].sort((a, b) => (a.at < b.at ? -1 : 1))
          ).flatMap(({ write: { collection, record } }) =>
            record === null ? [] : [{ collection, record }],
          ),
        ),
      details: (entries) => read(() => history.details(entries)),
      revisions: () =>
        read(() => [...revisions.values()].sort((a, b) => a.rev - b.rev)),
      entries: (range) => read(() => history.range(range)),
    };
  }

  const read = <T>(work: () => T) =>
    run({ operation: "list" }, () => structuredClone(work()));

  const everything = () =>
    ({
      documents: sorted(documentRecords),
      worldEntries: sorted(worldEntryRecords),
      annotations: sorted(annotationRecords),
      requests: sorted(requestRecords),
      snapshots: [...snapshotRecords.values()].sort((a, b) => a.id - b.id),
      outlines: sorted(outlineRecords),
      timelines: sorted(timelineRecords),
      storyRecords: sorted(storyRecords),
      agentRecords: sorted(agentRecordMap),
      talkRecords: sorted(talkRecordMap),
      treeRecords: sorted(treeRecordMap),
    }) satisfies WorldRecords;
  const live = () => stateOf(everything());

  return {
    documents: keyed("documents", (record) => record.id, documentRecords),
    worldEntries: keyed(
      "worldEntries",
      (record) => record.documentId,
      worldEntryRecords,
    ),
    annotations,
    requests: keyed("requests", (record) => record.id, requestRecords),
    snapshots,
    outlines: keyed("outlines", (record) => record.id, outlineRecords),
    timelines: keyed("timelines", (record) => record.id, timelineRecords),
    storyRecords: {
      ...keyed<StoredStoryRecord>(
        "storyRecords",
        (record) => record.id,
        storyRecords,
      ),
      listOfKind: (kind) =>
        run({ operation: "list", collection: "storyRecords" }, () =>
          structuredClone(sorted(storyRecords).filter((r) => r.kind === kind)),
        ),
    },
    agentRecords,
    talkRecords,
    treeRecords,
    readWriting: () =>
      run({ operation: "list" }, () =>
        structuredClone({
          documents: sorted(documentRecords),
          storyRecords: sorted(storyRecords),
          worldEntries: sorted(worldEntryRecords),
        }),
      ),
    batch: (writes, origin) =>
      run(batchContext(writes), () => {
        // Copy every value before changing anything, so a value that can't
        // be stored fails the batch with nothing written.
        const copies = structuredClone(writes);
        const saved: SnapshotInfo[] = [];
        const now = Date.now();
        const apply = (write: BatchWrite) => {
          switch (write.kind) {
            case "saveDocument":
              put("documents", documentRecords, write.record.id, write.record);
              break;
            case "saveAnnotation":
              put(
                "annotations",
                annotationRecords,
                write.record.id,
                write.record,
              );
              break;
            case "saveSnapshot":
              saved.push(addSnapshot(write.snapshot));
              break;
            case "saveStoryRecord":
              put("storyRecords", storyRecords, write.record.id, write.record);
              break;
            case "deleteStoryRecord":
              remove("storyRecords", storyRecords, write.id, now);
              break;
            case "saveAgentRecord":
              put(
                "agentRecords",
                agentRecordMap,
                write.record.id,
                write.record,
              );
              break;
            case "saveTalkRecord":
              put("talkRecords", talkRecordMap, write.record.id, write.record);
              break;
            case "saveTreeRecord":
              put("treeRecords", treeRecordMap, write.record.id, write.record);
              break;
            case "deleteTreeRecord":
              remove("treeRecords", treeRecordMap, write.id, now);
              break;
            case "deleteDocument":
              remove("documents", documentRecords, write.id, now);
              break;
            case "deleteAnnotation":
              remove("annotations", annotationRecords, write.id, now);
              break;
            case "saveWorldEntry":
              put(
                "worldEntries",
                worldEntryRecords,
                write.record.documentId,
                write.record,
              );
              break;
            case "deleteWorldEntry":
              remove("worldEntries", worldEntryRecords, write.id, now);
              break;
            case "saveOutline":
              put("outlines", outlineRecords, write.record.id, write.record);
              break;
            case "deleteOutline":
              remove("outlines", outlineRecords, write.id, now);
              break;
            case "saveTimeline":
              put("timelines", timelineRecords, write.record.id, write.record);
              break;
            case "deleteTimeline":
              remove("timelines", timelineRecords, write.id, now);
              break;
          }
        };
        recorded(touchedBy(copies), origin, () => copies.forEach(apply));
        return saved;
      }),
    dump: () => read(everything),
    restore: (records, options = {}, origin = APP_ORIGIN) => {
      const holding = (): CollectionName | undefined => {
        const size = (name: CollectionName) =>
          name === "snapshots" ? snapshotRecords.size : maps[name].size;
        const replaceable = options.replaceableStory ?? (() => false);
        return COLLECTION_NAMES.find(
          (name) =>
            size(name) > 0 &&
            !(name === "storyRecords" && replaceable(sorted(storyRecords))),
        );
      };
      // Checked and written in one synchronous step: nothing lands between.
      const filled = closed ? undefined : holding();
      if (filled !== undefined) {
        return errAsync<void, RestoreError>({
          kind: "store_not_empty",
          collection: filled,
        });
      }
      return run(restoreContext(records), () => {
        if (options.history) history.one();
        // Copy everything first, so a value that can't be stored fails the
        // restore with nothing written.
        const copy = structuredClone(records);
        const now = Date.now();
        const kept = new Set(copy.storyRecords.map((r) => r.id));
        for (const id of [...storyRecords.keys()]) {
          if (!kept.has(id)) remove("storyRecords", storyRecords, id, now);
        }
        const putAll = <Name extends SyncedCollectionName>(name: Name) => {
          const target: Map<string, CollectionRecords[Name]> = maps[name];
          for (const record of copy[name]) {
            put(name, target, syncedKey(name, record), record);
          }
        };
        for (const name of COLLECTION_NAMES) {
          if (name !== "snapshots") putAll(name);
        }
        for (const snapshot of copy.snapshots) {
          snapshotRecords.set(snapshot.id, snapshot);
          nextSnapshotId = Math.max(nextSnapshotId, snapshot.id + 1);
        }
        const newest = Math.max(...copy.snapshots.map(({ id }) => id));
        history.add(
          {
            kind: "start",
            reason: "file",
            mark: {
              head: null,
              exact: false,
              snapshot: copy.snapshots.length > 0 ? newest : null,
            },
            at: now,
            version: MEMORY_VERSION,
            records: [],
            links: [],
          },
          origin,
          () => undefined,
          stateOf(copy),
        );
      });
    },
    history: {
      changes: (query = {}) => read(() => history.changes(query)),
      entries: (change, version) =>
        read(() => history.entries(change, version)),
      log: (options) => read(() => history.log(options)),
      starts: () => read(() => history.starts()),
      worldAt: (options = {}) => read(() => history.worldAt(options)),
      recordAt: (entry, collection, key) =>
        read(() => history.recordAt(entry, collection, key)),
    },
    versions: {
      list: () => read(() => history.list()),
      state: (id) => read(() => (id === MEMORY_VERSION ? live() : null)),
      create: () => run({ operation: "save" }, () => history.one()),
      edit: (id, change) =>
        run({ operation: "save" }, () => {
          history.known(id);
          editVersion(history.mainVersion, change, MEMORY_VERSION, Date.now());
        }),
      name: (moment) => run({ operation: "save" }, () => history.name(moment)),
      unname: (id) => run({ operation: "save" }, () => history.unname(id)),
      dismissDropped: () => run({ operation: "save" }, () => undefined),
      open: (id) =>
        run({ operation: "save" }, () => {
          if (id !== MEMORY_VERSION) history.one();
        }),
      archive: () =>
        read(() => ({ records: everything(), history: history.archive() })),
    },
    sync: createSync(),
    close: () => {
      closed = true;
    },
  };
}
