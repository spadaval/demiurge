import { errAsync, okAsync, ResultAsync } from "neverthrow";
import {
  APP_ORIGIN,
  type ChangeOrigin,
  LOGGED_COLLECTIONS,
  newChangeId,
  STORY_IDENTITY_PREFIX,
  type WorldState,
} from "./change-log";
import {
  createHistory,
  HISTORY_STORES,
  type HistoryStoreName,
  REVISIONS,
  readChanges,
  readEntries,
  readLog,
  readRecordAt,
  readStarts,
  readWorldAt,
  recordCheckout,
  recordFile,
  recordWrite,
  type Touched,
} from "./indexeddb-history";
import {
  beginSync,
  createSync,
  openSynced,
  readAgreed,
  readDetails,
  readPlace,
  readRange,
  readRevisions,
  readSyncState,
  renameDevice,
  SYNC_STORES,
  SYNC_WRITE_STORES,
  type SyncStoreName,
  type WriteRecord,
  writeSync,
} from "./indexeddb-sync";
import {
  changeVersion,
  createVersion,
  createVersions,
  dismissDropped,
  nameMoment,
  openVersion,
  readArchive,
  readVersion,
  readVersions,
  restoreArchive,
  unnameMoment,
} from "./indexeddb-versions";
import {
  batchContext,
  type FailureContext,
  failure,
  notFound,
  restoreContext,
  syncedKey,
  touchedBy,
} from "./internal";
import {
  RevisionConflict,
  type RevisionState,
  type RevisionStorage,
} from "./revisions";
import { SyncMoved, type SyncMovedError } from "./sync-store";
import {
  type AgentRecordCollection,
  type AnnotationCollection,
  type AnnotationRecord,
  COLLECTION_NAMES,
  type Collection,
  type CollectionName,
  type RestoreError,
  type Snapshot,
  type SnapshotCollection,
  type SnapshotInfo,
  type StorageAdapter,
  type StorageError,
  type StoredAgentRecord,
  type StoredStoryRecord,
  type StoredTalkRecord,
  type StoredTreeRecord,
  type SyncedCollectionName,
  type TalkRecordCollection,
  type Tombstone,
  type TreeRecordCollection,
  type WorldRecords,
  type WritingRecords,
} from "./types";

import type { WorldHistory } from "./versions";

/**
 * Bump when the stores or indexes change, and add a step to `upgrade` that
 * moves version N-1 data forward. Never edit an existing step.
 *
 * 1: documents, world entries, annotations, requests, snapshots, outlines,
 *    timelines. 2: story-bible records (`storyRecords`). 3: story agent
 *    sessions (`agentRecords`). 4: tombstones of deleted records
 *    (`tombstones`). 5: talk-page topics and messages (`talkRecords`).
 * 6: Git object store, refs and working-copy token.
 * 7: Same stores. Older tabs must fail to open instead of treating private
 * Scratchpad prose as a draft when they cannot read its owner.
 * 8: Index story records by kind. Earlier builds cannot hide prose in Trash.
 * 9: Same stores. Fences older writers from v2 discussion scopes.
 * 10: story trees (`treeRecords`).
 * 11: the change log (`indexeddb-history.ts`), which starts from what the
 * world holds. Earlier builds would write without recording it.
 * 12: what sync keeps (`indexeddb-sync.ts`), empty until a world syncs.
 * 13: same stores. The versions of the world move from Git's list to the
 * change log (`indexeddb-versions.ts`). Earlier builds would look for the
 * open version in the wrong place.
 */
export const DB_VERSION = 13;
const OBJECTS = "gitObjects";

const DOCUMENT_INDEX = "byDocument";
const SESSION_INDEX = "bySession";
const COLLECTION_INDEX = "byCollection";
const TOPIC_INDEX = "byTopic";
const KIND_INDEX = "byKind";
const TREE_INDEX = "byTree";

/**
 * Snapshot content lives apart from snapshot metadata so listing history
 * never reads every revision's full tree. Both are keyed by snapshot ID and
 * written in one transaction.
 */
const SNAPSHOT_CONTENT = "snapshotContent";

/**
 * Tombstones of every synced collection, keyed by `[collection, key]`. A
 * delete writes one in the same transaction as it removes the record, and a
 * save removes it in the same transaction as it writes the record, so a key
 * never has both. The records' own stores and indexes hold live records only.
 * Its `byCollection` index lists one collection's tombstones.
 */
const TOMBSTONES = "tombstones";

type StoreName =
  | HistoryStoreName
  | SyncStoreName
  | typeof REVISIONS
  | typeof OBJECTS
  | CollectionName
  | typeof SNAPSHOT_CONTENT
  | typeof TOMBSTONES;

interface SnapshotContentRecord {
  readonly id: number;
  readonly content: Snapshot["content"];
}

interface TombstoneRecord extends Tombstone {
  readonly collection: SyncedCollectionName;
}

/** The tombstone store's key for `key` of `collection`. */
const tombstoneKey = (collection: SyncedCollectionName, key: string) => [
  collection,
  key,
];

/** Writes `record` to its store and removes its key's tombstone. */
function putLive(
  tx: IDBTransaction,
  collection: SyncedCollectionName,
  key: string,
  record: unknown,
): void {
  tx.objectStore(collection).put(record);
  tx.objectStore(TOMBSTONES).delete(tombstoneKey(collection, key));
}

/** Removes `key` from its store and leaves a tombstone for it. */
function putTombstone(
  tx: IDBTransaction,
  collection: SyncedCollectionName,
  key: string,
  deletedAt: number,
): void {
  tx.objectStore(collection).delete(key);
  tx.objectStore(TOMBSTONES).put({
    collection,
    key,
    deletedAt,
  } satisfies TombstoneRecord);
}

const writeRecord: WriteRecord = (
  tx,
  { collection, key, record, deletedAt },
) =>
  record === null
    ? putTombstone(tx, collection, key, deletedAt)
    : putLive(tx, collection, key, record);

/**
 * Moves a database from `oldVersion` to `newVersion` by running each step in
 * between. `newVersion` is `DB_VERSION` except in tests that build a database
 * as an older release left it.
 */
export function upgrade(
  db: IDBDatabase,
  oldVersion: number,
  newVersion: number,
  transaction?: IDBTransaction,
  device: () => string = newChangeId,
): void {
  const step = (version: number) =>
    oldVersion < version && version <= newVersion;
  if (step(1)) {
    db.createObjectStore("documents", { keyPath: "id" });
    db.createObjectStore("worldEntries", { keyPath: "documentId" });
    db.createObjectStore("annotations", { keyPath: "id" }).createIndex(
      DOCUMENT_INDEX,
      "documentId",
    );
    db.createObjectStore("requests", { keyPath: "id" });
    db.createObjectStore("snapshots", {
      keyPath: "id",
      autoIncrement: true,
    }).createIndex(DOCUMENT_INDEX, "documentId");
    db.createObjectStore(SNAPSHOT_CONTENT, { keyPath: "id" });
    // Added to version 1 before any user data existed: no release has
    // opened a real database yet, so v1 is still open. After the first
    // release, schema changes bump DB_VERSION instead.
    db.createObjectStore("outlines", { keyPath: "id" });
    db.createObjectStore("timelines", { keyPath: "id" });
  }
  if (step(2)) {
    db.createObjectStore("storyRecords", { keyPath: "id" });
  }
  if (step(3)) {
    db.createObjectStore("agentRecords", { keyPath: "id" }).createIndex(
      SESSION_INDEX,
      "sessionId",
    );
  }
  if (step(4)) {
    db.createObjectStore(TOMBSTONES, {
      keyPath: ["collection", "key"],
    }).createIndex(COLLECTION_INDEX, "collection");
  }
  if (step(5)) {
    const talk = db.createObjectStore("talkRecords", { keyPath: "id" });
    talk.createIndex(TOPIC_INDEX, "topicId");
    talk.createIndex(KIND_INDEX, "kind");
  }
  if (step(6)) {
    db.createObjectStore(REVISIONS);
    db.createObjectStore(OBJECTS);
  }
  // v9 fences older writers from the new v2 discussion scopes. No stores change.
  if (step(8)) {
    if (!transaction)
      throw Error("The story index requires the upgrade transaction");
    transaction.objectStore("storyRecords").createIndex(KIND_INDEX, "kind");
  }
  if (step(10)) {
    db.createObjectStore("treeRecords", { keyPath: "id" }).createIndex(
      TREE_INDEX,
      "treeId",
    );
  }
  // The versions are read from what the log's own step leaves, which it is
  // still writing when this function returns.
  const versions = () => {
    if (!step(13) || !transaction) return;
    createVersions(transaction, () => transaction.abort());
  };
  if (step(11)) {
    if (!transaction)
      throw Error("The change log requires the upgrade transaction");
    createHistory(db, transaction, oldVersion === 0, device, versions);
  } else versions();
  if (step(12)) createSync(db);
}

export interface IndexedDbStorageOptions {
  readonly name: string;
  /** Defaults to the browser's `indexedDB`. Tests pass `fake-indexeddb`. */
  readonly factory?: IDBFactory;
  /** Only first use or deliberate creation may initialize missing storage. */
  readonly create?: boolean;
  /** A reader must never disconnect an older writer to upgrade its database. */
  readonly allowUpgrade?: boolean;
  /** New worlds require fresh storage. Recovery must match the original intent. */
  readonly initialization?: { token: string; recovery: boolean };
  /**
   * This browser profile's ID (`sync/device.ts`), asked for once, when the
   * change log starts: the log keeps it and stamps every entry with it. A
   * random one by default.
   */
  readonly device?: () => string;
}

/** Opens (creating or upgrading as needed) the database behind the adapter. */
export function openIndexedDbStorage(
  options: IndexedDbStorageOptions,
): ResultAsync<StorageAdapter, StorageError> {
  const context: FailureContext = { operation: "open", id: options.name };
  return ResultAsync.fromPromise(openDatabase(options), (cause) =>
    failure(context, cause),
  ).map(createAdapter);
}

async function openDatabase(
  options: IndexedDbStorageOptions,
): Promise<IDBDatabase> {
  const { name, create = true, initialization } = options;
  const collision = () =>
    new Error(
      "This storage belongs to another world. Create a new world or choose the file again.",
    );
  let created = false;
  const factory = options.factory ?? globalThis.indexedDB;
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    let blocked = false;
    // Asking for a higher version would already send versionchange to the
    // writer before we could abort the upgrade. Readers inspect in place.
    const request =
      options.allowUpgrade === false
        ? factory.open(name)
        : factory.open(name, DB_VERSION);
    request.onupgradeneeded = (event) => {
      // A blocked request can still upgrade after the caller saw a failure.
      // Never upgrade an unrelated database to try to initialize a new world.
      if (
        blocked ||
        (initialization &&
          event.oldVersion !== 0 &&
          (!initialization.recovery ||
            !request.result.objectStoreNames.contains(REVISIONS)))
      ) {
        request.transaction?.abort();
        reject(collision());
        return;
      }
      if (
        event.oldVersion === 0 &&
        (!create || options.allowUpgrade === false)
      ) {
        request.transaction?.abort();
        reject(
          new Error(
            `World storage ${name} is missing. Restore a backup or create a separate world.`,
          ),
        );
        return;
      }
      // An interrupted v6 creation already has its token. Verify it in this
      // transaction so a collision rolls back even the version change.
      const transaction = request.transaction;
      if (initialization && event.oldVersion !== 0 && transaction) {
        const token = transaction.objectStore(REVISIONS).get("creationToken");
        token.onsuccess = () => {
          if (token.result !== initialization.token) {
            transaction.abort();
            reject(collision());
          }
        };
      }
      upgrade(
        request.result,
        event.oldVersion,
        DB_VERSION,
        transaction ?? undefined,
        options.device,
      );
      created = event.oldVersion === 0;
      if (initialization && created) {
        // This local marker commits with the schema, outside JSON and checkout.
        request.transaction
          ?.objectStore(REVISIONS)
          .add(initialization.token, "creationToken");
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) {
        // The caller already got an error; don't leak the connection.
        db.close();
        return;
      }
      if (db.version !== DB_VERSION) {
        db.close();
        reject(
          new Error(
            "This world needs a different app version. Save and close the other tab, then reload Demiurge.",
          ),
        );
        return;
      }
      // Another tab wants a newer schema. Step aside rather than block it;
      // operations here then fail with a StorageFailure instead of writing
      // to a schema they don't understand.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(new Error("upgrade blocked: close other tabs using Demiurge"));
    };
  });
  if (!initialization || created) return database;
  try {
    if (!initialization.recovery) throw collision();
    const token = await transact(database, [REVISIONS], "readonly", (tx) => {
      const request = tx.objectStore(REVISIONS).get("creationToken");
      return () => request.result;
    });
    if (token !== initialization.token) throw collision();
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}

/**
 * Runs `issue` in one transaction over `stores` and, once the transaction
 * commits, resolves with the value its returned getter reads. Either every
 * write in the transaction takes effect or none does. `issue` may call
 * `abort(cause)` from a request callback to roll back with that cause; if
 * `issue` itself throws (e.g. a value that can't be cloned), the transaction
 * is aborted with what it threw, even if it already issued writes.
 *
 * Writes request strict durability, so the browser reports completion only
 * after flushing to disk: a resolved write survives a reload, a crash or a
 * power cut. Not guaranteed: data the browser evicts under storage pressure
 * (unless storage is persisted), the user clearing site data, or a browser
 * that ignores the durability hint.
 */
function transact<T>(
  db: IDBDatabase,
  stores: readonly StoreName[],
  mode: IDBTransactionMode,
  issue: (tx: IDBTransaction, abort: (cause: unknown) => void) => () => T,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx =
      mode === "readwrite"
        ? db.transaction(stores, mode, { durability: "strict" })
        : db.transaction(stores, mode);
    let abortCause: unknown;
    let result: (() => T) | undefined;
    const abort = (cause: unknown) => {
      abortCause = cause;
      try {
        tx.abort();
      } catch {
        // Already finished or aborting: the abort handler reports it.
      }
    };
    tx.oncomplete = () => {
      if (result) resolve(result());
    };
    tx.onabort = () =>
      reject(abortCause ?? tx.error ?? new Error("transaction aborted"));
    try {
      result = issue(tx, abort);
    } catch (cause) {
      abort(cause);
    }
  });
}

/** Tells the old Versions screen that the working copy has changed. */
function putWorkingToken(tx: IDBTransaction): void {
  // Ordinary saves also work on HTTP origins without randomUUID.
  const token = crypto.getRandomValues(new Uint32Array(4)).join("-");
  tx.objectStore(REVISIONS).put(token, "working");
}

function createAdapter(db: IDBDatabase): StorageAdapter {
  // Values read back are trusted to have the shape this module wrote; the
  // schema is versioned by DB_VERSION and moved forward only by `upgrade`.
  function runIn<T>(
    context: FailureContext,
    stores: readonly StoreName[],
    mode: IDBTransactionMode,
    issue: (tx: IDBTransaction, abort: (cause: unknown) => void) => () => T,
  ): ResultAsync<T, StorageError> {
    const writing = mode === "readwrite";
    return ResultAsync.fromPromise(
      transact(
        db,
        writing ? [...stores, REVISIONS] : stores,
        mode,
        (tx, abort) => {
          if (writing) putWorkingToken(tx);
          return issue(tx, abort);
        },
      ),
      (cause) => failure(context, cause),
    );
  }

  /** `runIn` for a write to `touched`, recorded in the change log with it. */
  function writeIn<T>(
    context: FailureContext,
    stores: readonly StoreName[],
    touched: Touched,
    origin: ChangeOrigin | undefined,
    issue: (tx: IDBTransaction, abort: (cause: unknown) => void) => () => T,
  ): ResultAsync<T, StorageError> {
    return runIn(
      context,
      [...stores, TOMBSTONES, ...HISTORY_STORES],
      "readwrite",
      (tx, abort) => {
        let result: (() => T) | undefined;
        recordWrite(tx, abort, touched, origin, () => {
          result = issue(tx, abort);
        });
        return () => (result as () => T)();
      },
    );
  }

  /** Reads the change log in one step. */
  function readHistory<T>(
    read: (tx: IDBTransaction, abort: (cause: unknown) => void) => () => T,
  ): ResultAsync<T, StorageError> {
    return runIn(
      { operation: "list" },
      [REVISIONS, ...HISTORY_STORES],
      "readonly",
      read,
    );
  }

  /** Reads what sync keeps in one step. */
  function readSync<T>(
    read: (tx: IDBTransaction, abort: (cause: unknown) => void) => () => T,
  ): ResultAsync<T, StorageError> {
    return runIn(
      { operation: "list" },
      [REVISIONS, ...HISTORY_STORES, ...SYNC_STORES],
      "readonly",
      read,
    );
  }

  /** One write of sync's, which the change log doesn't record. */
  function writeForSync<T>(
    /** Whether it can change the world's own records. */
    changes: boolean,
    write: (tx: IDBTransaction, abort: (cause: unknown) => void) => () => T,
  ): ResultAsync<T, StorageError | SyncMovedError> {
    return ResultAsync.fromPromise(
      transact(
        db,
        [...SYNC_WRITE_STORES, TOMBSTONES],
        "readwrite",
        (tx, abort) => {
          if (changes) putWorkingToken(tx);
          return write(tx, abort);
        },
      ),
      (cause) =>
        cause instanceof SyncMoved
          ? { kind: "sync_moved" }
          : failure({ operation: "save" }, cause),
    );
  }

  /** Every record of the world, and what `read` reads, in one step. */
  function dumpWith<T>(
    read: (tx: IDBTransaction, abort: (cause: unknown) => void) => () => T,
  ): ResultAsync<{ records: WorldRecords; also: T }, StorageError> {
    return runIn(
      { operation: "list" },
      [...COLLECTION_NAMES, SNAPSHOT_CONTENT, ...HISTORY_STORES],
      "readonly",
      (tx, abort) => {
        const all = (store: StoreName) => tx.objectStore(store).getAll();
        const requests = {
          documents: all("documents"),
          worldEntries: all("worldEntries"),
          annotations: all("annotations"),
          requests: all("requests"),
          snapshots: all("snapshots"),
          snapshotContent: all(SNAPSHOT_CONTENT),
          outlines: all("outlines"),
          timelines: all("timelines"),
          storyRecords: all("storyRecords"),
          agentRecords: all("agentRecords"),
          talkRecords: all("talkRecords"),
          treeRecords: all("treeRecords"),
        };
        const also = read(tx, abort);
        return () => {
          const read = <T>(request: IDBRequest) => request.result as T[];
          // Annotated, not asserted, so a collection left out fails the
          // type check. The order is the order of keys in the world file.
          const records: Omit<WorldRecords, "snapshots"> = {
            documents: read(requests.documents),
            worldEntries: read(requests.worldEntries),
            annotations: read(requests.annotations),
            requests: read(requests.requests),
            outlines: read(requests.outlines),
            timelines: read(requests.timelines),
            storyRecords: read(requests.storyRecords),
            agentRecords: read(requests.agentRecords),
            talkRecords: read(requests.talkRecords),
            treeRecords: read(requests.treeRecords),
          };
          return {
            records,
            infos: read<SnapshotInfo>(requests.snapshots),
            contents: read<SnapshotContentRecord>(requests.snapshotContent),
            also: also(),
          };
        };
      },
    ).andThen(({ records, infos, contents, also }) => {
      const byId = new Map(contents.map((record) => [record.id, record]));
      const snapshots: Snapshot[] = [];
      for (const info of infos) {
        const record = byId.get(info.id);
        if (record === undefined) {
          return errAsync(
            failure(
              { operation: "list", collection: "snapshots", id: info.id },
              new Error("snapshot metadata exists but its content is missing"),
            ),
          );
        }
        snapshots.push({ ...info, content: record.content });
      }
      return okAsync({ records: { ...records, snapshots }, also });
    });
  }

  /** One write of Versions', which adds to the log what it has to say. */
  function writeVersions<T>(
    write: (tx: IDBTransaction, abort: (cause: unknown) => void) => () => T,
  ): ResultAsync<T, StorageError> {
    return runIn(
      { operation: "save" },
      [...LOGGED_COLLECTIONS, TOMBSTONES, ...HISTORY_STORES],
      "readwrite",
      write,
    );
  }

  /** One request against the context's own collection. */
  function run<T>(
    context: FailureContext & { readonly collection: CollectionName },
    mode: IDBTransactionMode,
    issue: (store: IDBObjectStore) => IDBRequest,
  ): ResultAsync<T, StorageError> {
    return runIn(context, [context.collection], mode, (tx) => {
      const request = issue(tx.objectStore(context.collection));
      return () => request.result as T;
    });
  }

  function load<T>(
    collection: CollectionName,
    key: IDBValidKey,
  ): ResultAsync<T, StorageError> {
    const id = String(key);
    return run<T | undefined>(
      { operation: "load", collection, id },
      "readonly",
      (store) => store.get(key),
    ).andThen((record) =>
      record === undefined
        ? errAsync(notFound(collection, id))
        : okAsync(record),
    );
  }

  function keyed<T>(
    collection: SyncedCollectionName,
    keyOf: (record: T) => string,
  ): Collection<T> {
    return {
      save: (record, origin) =>
        writeIn(
          { operation: "save", collection, id: keyOf(record) },
          [collection],
          new Map([[collection, new Set([keyOf(record)])]]),
          origin,
          (tx) => {
            putLive(tx, collection, keyOf(record), record);
            return () => undefined;
          },
        ),
      load: (key) => load<T>(collection, key),
      list: () =>
        run<T[]>({ operation: "list", collection }, "readonly", (store) =>
          store.getAll(),
        ),
      delete: (key, origin) => {
        const deletedAt = Date.now();
        return writeIn(
          { operation: "delete", collection, id: key },
          [collection],
          new Map([[collection, new Set([key])]]),
          origin,
          (tx) => {
            putTombstone(tx, collection, key, deletedAt);
            return () => undefined;
          },
        );
      },
      listTombstones: () =>
        runIn(
          { operation: "list", collection },
          [TOMBSTONES],
          "readonly",
          (tx) => {
            // The index orders one collection's tombstones by primary key,
            // `[collection, key]`, so this is by key.
            const request = tx
              .objectStore(TOMBSTONES)
              .index(COLLECTION_INDEX)
              .getAll(collection);
            return () =>
              (request.result as TombstoneRecord[]).map(
                ({ key, deletedAt }): Tombstone => ({ key, deletedAt }),
              );
          },
        ),
    };
  }

  const annotationStore = keyed<AnnotationRecord>(
    "annotations",
    (record) => record.id,
  );
  const annotations: AnnotationCollection = {
    ...annotationStore,
    listForDocument: (documentId) =>
      run<AnnotationRecord[]>(
        { operation: "list", collection: "annotations", id: documentId },
        "readonly",
        (store) => store.index(DOCUMENT_INDEX).getAll(documentId),
      ),
  };

  const agentRecords: AgentRecordCollection = {
    ...keyed<StoredAgentRecord>("agentRecords", (record) => record.id),
    // The index orders equal session IDs by primary key, so this is by ID.
    listForSession: (sessionId) =>
      run<StoredAgentRecord[]>(
        { operation: "list", collection: "agentRecords", id: sessionId },
        "readonly",
        (store) => store.index(SESSION_INDEX).getAll(sessionId),
      ),
  };

  const talkRecords: TalkRecordCollection = {
    ...keyed<StoredTalkRecord>("talkRecords", (record) => record.id),
    // Each index orders equal values by primary key, so these are by ID.
    listForTopic: (topicId) =>
      run<StoredTalkRecord[]>(
        { operation: "list", collection: "talkRecords", id: topicId },
        "readonly",
        (store) => store.index(TOPIC_INDEX).getAll(topicId),
      ),
    listOfKind: (kind) =>
      run<StoredTalkRecord[]>(
        { operation: "list", collection: "talkRecords", id: kind },
        "readonly",
        (store) => store.index(KIND_INDEX).getAll(kind),
      ),
  };

  const treeRecords: TreeRecordCollection = {
    ...keyed<StoredTreeRecord>("treeRecords", (record) => record.id),
    // The index orders equal tree IDs by primary key, so this is by ID.
    listForTree: (treeId) =>
      run<StoredTreeRecord[]>(
        { operation: "list", collection: "treeRecords", id: treeId },
        "readonly",
        (store) => store.index(TREE_INDEX).getAll(treeId),
      ),
  };

  const snapshots: SnapshotCollection = {
    save: (input) => {
      const info: Omit<SnapshotInfo, "id"> = {
        documentId: input.documentId,
        reason: input.reason,
        createdAt: Date.now(),
      };
      return runIn(
        { operation: "save", collection: "snapshots", id: input.documentId },
        ["snapshots", SNAPSHOT_CONTENT],
        "readwrite",
        (tx, abort) => {
          const add = tx.objectStore("snapshots").add(info);
          add.onsuccess = () => {
            const record: SnapshotContentRecord = {
              id: Number(add.result),
              content: input.content,
            };
            try {
              tx.objectStore(SNAPSHOT_CONTENT).put(record);
            } catch (cause) {
              // E.g. uncloneable content: don't keep metadata without content.
              abort(cause);
            }
          };
          return () => add.result;
        },
      ).andThen((id) =>
        typeof id === "number"
          ? okAsync({ ...info, id })
          : errAsync(
              failure(
                { operation: "save", collection: "snapshots" },
                new Error(`expected a numeric key, got ${String(id)}`),
              ),
            ),
      );
    },
    // The index orders equal documentIds by primary key, which is the
    // auto-incremented snapshot ID, so this is oldest first.
    list: (documentId) =>
      run<SnapshotInfo[]>(
        { operation: "list", collection: "snapshots", id: documentId },
        "readonly",
        (store) => store.index(DOCUMENT_INDEX).getAll(documentId),
      ),
    load: (id) =>
      runIn(
        { operation: "load", collection: "snapshots", id },
        ["snapshots", SNAPSHOT_CONTENT],
        "readonly",
        (tx) => {
          const info = tx.objectStore("snapshots").get(id);
          const record = tx.objectStore(SNAPSHOT_CONTENT).get(id);
          return () => ({
            info: info.result as SnapshotInfo | undefined,
            record: record.result as SnapshotContentRecord | undefined,
          });
        },
      ).andThen(({ info, record }) => {
        if (info === undefined) return errAsync(notFound("snapshots", id));
        if (record === undefined) {
          return errAsync(
            failure(
              { operation: "load", collection: "snapshots", id },
              new Error("snapshot metadata exists but its content is missing"),
            ),
          );
        }
        return okAsync({ ...info, content: record.content });
      }),
  };

  return {
    documents: keyed("documents", (record) => record.id),
    worldEntries: keyed("worldEntries", (record) => record.documentId),
    annotations,
    requests: keyed("requests", (record) => record.id),
    snapshots,
    outlines: keyed("outlines", (record) => record.id),
    timelines: keyed("timelines", (record) => record.id),
    storyRecords: {
      ...keyed<StoredStoryRecord>("storyRecords", (record) => record.id),
      listOfKind: (kind) =>
        run<StoredStoryRecord[]>(
          { operation: "list", collection: "storyRecords" },
          "readonly",
          (store) => store.index(KIND_INDEX).getAll(kind),
        ),
    },
    agentRecords,
    talkRecords,
    treeRecords,
    readWriting: () =>
      runIn(
        { operation: "list" },
        ["documents", "storyRecords", "worldEntries"],
        "readonly",
        (tx) => {
          const documents = tx.objectStore("documents").getAll();
          const storyRecords = tx.objectStore("storyRecords").getAll();
          const worldEntries = tx.objectStore("worldEntries").getAll();
          return (): WritingRecords => ({
            documents: documents.result,
            storyRecords: storyRecords.result,
            worldEntries: worldEntries.result,
          });
        },
      ),
    batch: (writes, origin) => {
      if (writes.length === 0) return okAsync([]);
      const touched = touchedBy(writes);
      const stores: StoreName[] = [...touched.keys()];
      if (writes.some(({ kind }) => kind === "saveSnapshot"))
        stores.push("snapshots", SNAPSHOT_CONTENT);
      return writeIn(
        batchContext(writes),
        stores,
        touched,
        origin,
        (tx, abort) => {
          const added: { info: Omit<SnapshotInfo, "id">; add: IDBRequest }[] =
            [];
          const now = Date.now();
          for (const write of writes) {
            switch (write.kind) {
              case "saveDocument":
                putLive(tx, "documents", write.record.id, write.record);
                break;
              case "saveAnnotation":
                putLive(tx, "annotations", write.record.id, write.record);
                break;
              case "saveSnapshot": {
                const { content, ...rest } = write.snapshot;
                const info = { ...rest, createdAt: Date.now() };
                const add = tx.objectStore("snapshots").add(info);
                add.onsuccess = () => {
                  try {
                    tx.objectStore(SNAPSHOT_CONTENT).put({
                      id: Number(add.result),
                      content,
                    } satisfies SnapshotContentRecord);
                  } catch (cause) {
                    abort(cause);
                  }
                };
                added.push({ info, add });
                break;
              }
              case "saveStoryRecord":
                putLive(tx, "storyRecords", write.record.id, write.record);
                break;
              case "deleteStoryRecord":
                putTombstone(tx, "storyRecords", write.id, now);
                break;
              case "saveAgentRecord":
                putLive(tx, "agentRecords", write.record.id, write.record);
                break;
              case "saveTalkRecord":
                putLive(tx, "talkRecords", write.record.id, write.record);
                break;
              case "saveTreeRecord":
                putLive(tx, "treeRecords", write.record.id, write.record);
                break;
              case "deleteTreeRecord":
                putTombstone(tx, "treeRecords", write.id, now);
                break;
              case "deleteDocument":
                putTombstone(tx, "documents", write.id, now);
                break;
              case "deleteAnnotation":
                putTombstone(tx, "annotations", write.id, now);
                break;
              case "saveWorldEntry":
                putLive(
                  tx,
                  "worldEntries",
                  write.record.documentId,
                  write.record,
                );
                break;
              case "deleteWorldEntry":
                putTombstone(tx, "worldEntries", write.id, now);
                break;
              case "saveOutline":
                putLive(tx, "outlines", write.record.id, write.record);
                break;
              case "deleteOutline":
                putTombstone(tx, "outlines", write.id, now);
                break;
              case "saveTimeline":
                putLive(tx, "timelines", write.record.id, write.record);
                break;
              case "deleteTimeline":
                putTombstone(tx, "timelines", write.id, now);
                break;
            }
          }
          return () =>
            added.map(({ info, add }) => ({ ...info, id: Number(add.result) }));
        },
      );
    },
    dump: () => dumpWith(() => () => null).map(({ records }) => records),
    restore: (records, options = {}, origin) => {
      // Set when the check below finds the store holding records.
      let filled: CollectionName | undefined;
      return runIn(
        restoreContext(records),
        [...COLLECTION_NAMES, SNAPSHOT_CONTENT, TOMBSTONES, ...HISTORY_STORES],
        "readwrite",
        (tx, abort) => {
          // The check reads in the same transaction as the writes, so no
          // write can land between them.
          const counts = new Map(
            COLLECTION_NAMES.filter((name) => name !== "storyRecords").map(
              (name) => [name, tx.objectStore(name).count()] as const,
            ),
          );
          const story = tx.objectStore("storyRecords").getAll();
          // Requests complete in order: every count has its result here.
          story.onsuccess = () => {
            try {
              const existing = story.result as StoredStoryRecord[];
              const replaceable = options.replaceableStory ?? (() => false);
              filled = COLLECTION_NAMES.find((name) =>
                name === "storyRecords"
                  ? existing.length > 0 && !replaceable(existing)
                  : (counts.get(name)?.result ?? 0) > 0,
              );
              if (filled !== undefined) {
                abort(new Error(`the store already has ${filled}`));
                return;
              }
              writeAll(tx, records, existing);
              if (options.history)
                restoreArchive(
                  tx,
                  abort,
                  options.history,
                  records,
                  origin ?? APP_ORIGIN,
                );
              else recordFile(tx, abort, records, origin);
            } catch (cause) {
              abort(cause);
            }
          };
          return () => undefined;
        },
      ).orElse((error) =>
        errAsync<void, RestoreError>(
          filled === undefined
            ? error
            : { kind: "store_not_empty", collection: filled },
        ),
      );
    },
    history: {
      changes: (query = {}) => readHistory(readChanges(query)),
      entries: (change, version) => readHistory(readEntries(change, version)),
      log: (options) => readHistory(readLog(options)),
      starts: () => readHistory(readStarts()),
      worldAt: (options = {}) => readHistory(readWorldAt(options)),
      recordAt: (entry, collection, key) =>
        readHistory(readRecordAt(entry, collection, key)),
    },
    versions: {
      list: () => readHistory(readVersions),
      state: (id) =>
        runIn(
          { operation: "list" },
          [...LOGGED_COLLECTIONS, ...HISTORY_STORES],
          "readonly",
          readVersion(id),
        ),
      create: (options) => writeVersions(createVersion(options)),
      edit: (id, change) => writeVersions(changeVersion(id, change)),
      name: (moment) => writeVersions(nameMoment(moment)),
      unname: (id) => writeVersions(unnameMoment(id)),
      dismissDropped: () => writeVersions(dismissDropped),
      open: (id, expected) =>
        writeVersions(openVersion(id, expected, installState)),
      archive: () =>
        dumpWith<WorldHistory>(readArchive).map(({ records, also }) => ({
          records,
          history: also,
        })),
    },
    sync: {
      state: () => readSync(readSyncState),
      place: () => readSync(readPlace),
      begin: (token, name) => writeForSync(false, beginSync(token, name)),
      open: (options) => writeForSync(true, openSynced(options, writeRecord)),
      write: (write) =>
        writeForSync(
          (write.live?.records.length ?? 0) > 0,
          writeSync(write, writeRecord),
        ),
      rename: (options) => writeForSync(false, renameDevice(options)),
      agreed: (keys) => readSync(readAgreed(keys)),
      details: (entries) => readSync(readDetails(entries)),
      revisions: () => readSync(readRevisions),
      entries: (range) => readSync(readRange(range)),
    },
    close: () => db.close(),
  };
}

/** Writes `records`, deleting the existing story records they lack. */
function writeAll(
  tx: IDBTransaction,
  records: WorldRecords,
  existing: StoredStoryRecord[],
) {
  const now = Date.now();
  const kept = new Set(records.storyRecords.map((r) => r.id));
  for (const { id } of existing) {
    if (!kept.has(id)) putTombstone(tx, "storyRecords", id, now);
  }
  const putAll = <Name extends SyncedCollectionName>(name: Name) => {
    for (const record of records[name]) {
      putLive(tx, name, syncedKey(name, record), record);
    }
  };
  for (const name of COLLECTION_NAMES) {
    if (name !== "snapshots") putAll(name);
  }
  // An explicit key above the key generator's moves it past that
  // key, so later snapshot saves get higher IDs.
  for (const { content, ...info } of records.snapshots) {
    tx.objectStore("snapshots").put(info);
    tx.objectStore(SNAPSHOT_CONTENT).put({
      id: info.id,
      content,
    } satisfies SnapshotContentRecord);
  }
}

/** The story's identity markers: the agent records a version has its own of. */
const identities = () =>
  IDBKeyRange.bound(STORY_IDENTITY_PREFIX, `${STORY_IDENTITY_PREFIX}\uffff`);

/** Every key of `collection`'s that begins with `prefix`, in the tombstones. */
const tombstonesOf = (collection: SyncedCollectionName, prefix?: string) =>
  prefix === undefined
    ? IDBKeyRange.bound([collection], [collection, []])
    : IDBKeyRange.bound([collection, prefix], [collection, `${prefix}\uffff`]);

/**
 * Replaces the world's records with `next`, another version's. Stored requests
 * and agent sessions belong to the world and stay, and so do snapshots.
 */
function installState(tx: IDBTransaction, next: WorldState): void {
  const tombstones = tx.objectStore(TOMBSTONES);
  for (const name of LOGGED_COLLECTIONS) {
    if (name === "agentRecords") continue;
    tx.objectStore(name).clear();
    tombstones.delete(tombstonesOf(name));
  }
  tx.objectStore("agentRecords").delete(identities());
  tombstones.delete(tombstonesOf("agentRecords", STORY_IDENTITY_PREFIX));
  const putAll = <Name extends keyof WorldState>(name: Name) => {
    for (const record of next[name])
      putLive(tx, name, syncedKey(name, record), record);
  };
  for (const name of LOGGED_COLLECTIONS) putAll(name);
}

/**
 * Replaces the working copy with the checkpoint `next`. Stored requests and
 * agent sessions belong to the world, not to a version, and the change log
 * links to them: the world keeps its own and takes in only those of `next`
 * whose key it lacks. The story's identity markers are the exception among
 * agent records: they say which record of an ID is here, so they switch.
 */
function installCheckout(
  tx: IDBTransaction,
  abort: (cause: unknown) => void,
  next: WorldRecords,
) {
  const tombstones = tx.objectStore(TOMBSTONES);
  for (const name of COLLECTION_NAMES) {
    if (name === "requests" || name === "agentRecords") continue;
    tx.objectStore(name).clear();
    if (name !== "snapshots") tombstones.delete(tombstonesOf(name));
  }
  tx.objectStore(SNAPSHOT_CONTENT).clear();
  const agents = tx.objectStore("agentRecords");
  agents.delete(identities());
  tombstones.delete(tombstonesOf("agentRecords", STORY_IDENTITY_PREFIX));
  writeAll(tx, { ...next, requests: [], agentRecords: [] }, []);
  const addNew = (name: "requests" | "agentRecords") => {
    const held = tx.objectStore(name).getAllKeys();
    held.onsuccess = () => {
      try {
        const keys = new Set(held.result);
        for (const record of next[name])
          if (!keys.has(record.id)) putLive(tx, name, record.id, record);
      } catch (cause) {
        abort(cause);
      }
    };
  };
  addNew("requests");
  addNew("agentRecords");
}

/** Only the startup path with an exclusive writer lock can install a checkout.
 * Keep the journal outside dump(), or every save would recursively copy it. */
export function openRevisionStorage(
  options: IndexedDbStorageOptions,
): ResultAsync<RevisionStorage, StorageError> {
  const failed = (cause: unknown) =>
    failure({ operation: "open", id: options.name }, cause);
  return ResultAsync.fromPromise(
    // Opening history follows the primary open. Never upgrade an older
    // writer's database merely to inspect its revision journal.
    openDatabase({
      ...options,
      create: options.create ?? false,
      allowUpgrade: options.allowUpgrade ?? options.create ?? false,
    }),
    failed,
  ).map((db): RevisionStorage => {
    function inspect(tx: IDBTransaction) {
      const store = tx.objectStore(REVISIONS);
      const token = store.get("working");
      const ref = store.get("refs");
      return {
        ref,
        read: (): RevisionState => ({
          working: token.result ?? "initial",
          version: ref.result?.version ?? "initial",
          captured: ref.result?.captured ?? null,
          catalog: ref.result?.catalog ?? {
            active: "main",
            drafts: [],
          },
        }),
      };
    }
    return {
      close: () => db.close(),
      state: () =>
        ResultAsync.fromPromise(
          transact(db, [REVISIONS], "readonly", (tx) => inspect(tx).read),
          failed,
        ),
      operation: (id) =>
        ResultAsync.fromPromise(
          transact(db, [REVISIONS], "readonly", (tx) => {
            const op = tx.objectStore(REVISIONS).get(`op:${id}`);
            return () => op.result;
          }),
          failed,
        ),
      object: (path) =>
        ResultAsync.fromPromise(
          transact(db, [OBJECTS], "readonly", (tx) => {
            const req = tx.objectStore(OBJECTS).get(path);
            return () => req.result;
          }),
          failed,
        ),
      objects: () =>
        ResultAsync.fromPromise(
          transact(db, [OBJECTS], "readonly", (tx) => {
            const store = tx.objectStore(OBJECTS);
            const keys = store.getAllKeys();
            const values = store.getAll();
            return () =>
              new Map(
                keys.result.map((key, index) => [
                  String(key),
                  values.result[index],
                ]),
              );
          }),
          failed,
        ),
      publish: (expected, catalog, files, label, checkout) =>
        ResultAsync.fromPromise(
          transact(
            db,
            checkout
              ? [
                  ...COLLECTION_NAMES,
                  SNAPSHOT_CONTENT,
                  TOMBSTONES,
                  REVISIONS,
                  OBJECTS,
                  ...HISTORY_STORES,
                ]
              : [REVISIONS, OBJECTS],
            "readwrite",
            (tx, abort) => {
              const { ref, read } = inspect(tx);
              const version =
                label === null ? expected.version : crypto.randomUUID();
              const working = checkout ? version : expected.working;
              const state = { version, working, captured: working, catalog };
              ref.onsuccess = () => {
                try {
                  const actual = read();
                  if (
                    actual.version !== expected.version ||
                    actual.working !== expected.working
                  ) {
                    abort(new RevisionConflict());
                    return;
                  }
                  for (const [path, value] of files)
                    tx.objectStore(OBJECTS).put(value, path);
                  if (checkout) {
                    recordCheckout(tx, abort, {
                      from: actual.catalog.active,
                      refs: state,
                      kind: checkout.kind,
                      next: checkout.records,
                      install: () =>
                        installCheckout(tx, abort, checkout.records),
                    });
                    tx.objectStore(REVISIONS).put(working, "working");
                  }
                  if (label !== null)
                    tx.objectStore(REVISIONS).add(
                      {
                        id: version,
                        parent: expected.version,
                        at: Date.now(),
                        text: label,
                        catalog,
                      },
                      `op:${version}`,
                    );
                  tx.objectStore(REVISIONS).put(state, "refs");
                } catch (error) {
                  abort(error);
                }
              };
              return () => state;
            },
          ),
          (cause) => failure({ operation: "save" }, cause),
        ),
    };
  });
}
