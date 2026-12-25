import type { ResultAsync } from "neverthrow";
import type { ChangeOrigin, HistoryReader, WorldState } from "./change-log";
import type { SyncStore } from "./sync-store";
import type { VersionStore, WorldHistory } from "./versions";

/**
 * Any value that survives a JSON round trip. Document content is stored as
 * this type so storage stays independent of the content schema, which owns
 * the real node types.
 */
export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

/**
 * Every collection the adapter persists, in the order a world dump lists
 * them. Adding one here makes `WorldRecords` (and so `dump`, `restore` and the
 * world file) require it.
 */
export const COLLECTION_NAMES = [
  "documents",
  "worldEntries",
  "annotations",
  "requests",
  "outlines",
  "timelines",
  "storyRecords",
  "agentRecords",
  "talkRecords",
  "treeRecords",
] as const;

/** Names a collection, for errors and for the world dump. */
export type CollectionName = (typeof COLLECTION_NAMES)[number];

/**
 * The collections that sync between devices: all of them. Deleting from one
 * leaves a `Tombstone`.
 */
export type SyncedCollectionName = CollectionName;

/**
 * Each synced collection's key field and change-time field, which a sync
 * backend reads to match and order records across devices. Stored requests
 * are never edited after they are saved, so `createdAt` is their change time.
 * The check at the end of this file holds every record type to these fields.
 */
export const SYNC_FIELDS = {
  documents: { key: "id", changedAt: "updatedAt" },
  worldEntries: { key: "documentId", changedAt: "updatedAt" },
  annotations: { key: "id", changedAt: "updatedAt" },
  requests: { key: "id", changedAt: "createdAt" },
  outlines: { key: "id", changedAt: "updatedAt" },
  timelines: { key: "id", changedAt: "updatedAt" },
  storyRecords: { key: "id", changedAt: "updatedAt" },
  agentRecords: { key: "id", changedAt: "updatedAt" },
  talkRecords: { key: "id", changedAt: "updatedAt" },
  treeRecords: { key: "id", changedAt: "updatedAt" },
} as const satisfies {
  readonly [Name in SyncedCollectionName]: {
    readonly key: string;
    readonly changedAt: "updatedAt" | "createdAt";
  };
};

/**
 * What a delete leaves behind in a synced collection, so another device can
 * learn of it. Saving the key again removes its tombstone.
 */
export interface Tombstone {
  readonly key: string;
  /** Epoch milliseconds, set by the store when the delete ran. */
  readonly deletedAt: number;
}

export type StorageOperation = "open" | "save" | "load" | "list" | "delete";

/** A load asked for a record that does not exist. Expected, not exceptional. */
export interface NotFoundError {
  readonly kind: "not_found";
  readonly collection: CollectionName;
  readonly id: string;
}

/** The backing store failed (closed, quota, uncloneable value, blocked upgrade, …). */
export interface StorageFailure {
  readonly kind: "failure";
  readonly operation: StorageOperation;
  /** Absent only for failures opening the store as a whole. */
  readonly collection?: CollectionName;
  readonly id?: string;
  readonly message: string;
  readonly cause: unknown;
}

/**
 * A write refused because this tab is read-only (another tab is the world's
 * writer). Nothing was written. Expected, not exceptional: never retried.
 */
export interface ReadOnlyError {
  readonly kind: "read_only";
  readonly operation: "save" | "delete";
  readonly collection: CollectionName;
  /** The record's key; absent for a write to the whole world. */
  readonly id?: string;
}

export type StorageError =
  | NotFoundError
  | StorageFailure
  | ReadOnlyError
  | { readonly kind: "ownership_conflict"; readonly message: string };

export interface StoredDocument {
  /** Identifies genuine Scratchpad prose independently of its owner record. */
  readonly purpose?: "world-scratchpad";
  readonly id: string;
  readonly title: string;
  /** The content tree: an array of `{ type, id, children }` blocks. */
  readonly content: JsonValue;
  /** Epoch milliseconds, set by the caller. */
  readonly updatedAt: number;
}

/** Structured facts about the world, one record per document. */
export interface WorldEntry {
  readonly documentId: string;
  readonly facts: JsonValue;
  readonly updatedAt: number;
}

/**
 * An annotation or provenance record kept beside the content tree. `id` is the
 * block ID or AI segment ID it describes.
 */
export interface AnnotationRecord {
  readonly id: string;
  readonly documentId: string;
  readonly kind: string;
  readonly data: JsonValue;
  readonly updatedAt: number;
}

/**
 * A manuscript outline: ordered books of ordered chapters of scenes. Scenes
 * are references to documents by ID, never their content. The outline module
 * (`src/outline`) owns the invariants and the commands that edit it.
 */
export interface StoredOutline {
  readonly id: string;
  readonly books: readonly OutlineBook[];
  /** Epoch milliseconds, set by the caller. */
  readonly updatedAt: number;
}

export interface OutlineBook {
  readonly id: string;
  readonly title: string;
  readonly chapters: readonly OutlineChapter[];
}

export interface OutlineChapter {
  readonly id: string;
  readonly title: string;
  /** Document IDs of the chapter's scenes, in reading order. */
  readonly scenes: readonly string[];
}

/**
 * A world's story time: events, ordering constraints, frames and reveals. The
 * story-time module (`src/time`) owns its shape, checks it on load and owns
 * the commands that edit it; storage keeps it as JSON.
 */
export interface StoredTimeline {
  readonly id: string;
  readonly timeline: JsonValue;
  /** Epoch milliseconds, set by the caller. */
  readonly updatedAt: number;
}

/**
 * One record of a world's story bible: an actor, a drive, a scene, a timeline
 * event, and so on. The story module (`src/story/store.ts`) owns the kinds,
 * how `id` is built from a record's own identity, the shape of `data`, and the
 * checks on load; storage keeps `data` as JSON. A world has one bible, stored
 * one record per item so that devices can sync and merge it record by record.
 */
export interface StoredStoryRecord {
  /** `<kind>/<part>/...`, unique across the bible; see `src/story/store.ts`. */
  readonly id: string;
  readonly kind: string;
  readonly data: JsonValue;
  /** Epoch milliseconds, set by the caller when the record last changed. */
  readonly updatedAt: number;
}

/**
 * One record of a story agent session: the session itself, or one step of it
 * (the request sent, what the model answered, the tool calls it made and what
 * they did). The agent module (`src/agent/`) owns the kinds, how `id` is
 * built, and the shape of `data`; storage keeps `data` as JSON.
 */
export interface StoredAgentRecord {
  /** `<sessionId>/<part>/...`; see `src/agent/records.ts`. */
  readonly id: string;
  readonly sessionId: string;
  readonly kind: string;
  readonly data: JsonValue;
  /** Epoch milliseconds, set by the caller when the record last changed. */
  readonly updatedAt: number;
}

/**
 * One record of a talk page: a topic, or one message (turn) in it. The talk
 * module (`src/talk/`) owns the kinds, how `id` is built, and the shape of
 * `data`; storage keeps `data` as JSON.
 */
export interface StoredTalkRecord {
  /** `<topicId>/<part>/...`; see `src/talk/records.ts`. */
  readonly id: string;
  readonly topicId: string;
  /** `topic` or `message`. */
  readonly kind: string;
  readonly data: JsonValue;
  /** Epoch milliseconds, set by the caller when the record last changed. */
  readonly updatedAt: number;
}

/**
 * One record of a story tree: the tree itself, one node of it, or a marker.
 * The trees module (`src/trees/records.ts`) owns the kinds, how `id` is built,
 * and the shape of `data`; storage keeps `data` as JSON, and keeps records of
 * a kind or version this build doesn't know as they are.
 */
export interface StoredTreeRecord {
  /** `<treeId>/<part>/...`; see `src/trees/records.ts`. */
  readonly id: string;
  readonly treeId: string;
  readonly kind: string;
  readonly data: JsonValue;
  /** Epoch milliseconds, set by the caller when the record last changed. */
  readonly updatedAt: number;
}

/** An assembled LLM request, kept so it can be viewed and debugged. */
export interface StoredRequest {
  readonly id: string;
  readonly documentId: string | null;
  readonly request: JsonValue;
  readonly createdAt: number;
}

/**
 * A keyed collection. `save` inserts or replaces (last write wins). `load` of
 * a missing key fails with `NotFoundError`. `list` is ascending by key.
 *
 * `delete` removes the record and leaves a `Tombstone` for its key, so sync
 * can carry the delete to other devices; it succeeds for a missing key too,
 * leaving a tombstone, since the record may exist on another device. A
 * tombstoned key loads as `not_found` and is left out of every list. `save`
 * of a tombstoned key brings the record back and removes the tombstone.
 *
 * Each write is recorded in the change log in the same step
 * (`StorageAdapter.history`). `origin` says who makes it and why, and is best
 * given with `recordedAs`; a write without one is recorded as the app's.
 */
export interface Collection<T> {
  save(record: T, origin?: ChangeOrigin): ResultAsync<void, StorageError>;
  load(key: string): ResultAsync<T, StorageError>;
  list(): ResultAsync<T[], StorageError>;
  delete(key: string, origin?: ChangeOrigin): ResultAsync<void, StorageError>;
  /** Every deleted key not saved since, ascending by key. */
  listTombstones(): ResultAsync<Tombstone[], StorageError>;
}

export interface AnnotationCollection extends Collection<AnnotationRecord> {
  /** Annotations of one document, ascending by ID. */
  listForDocument(
    documentId: string,
  ): ResultAsync<AnnotationRecord[], StorageError>;
}

export interface AgentRecordCollection extends Collection<StoredAgentRecord> {
  /** The records of one session, ascending by ID. */
  listForSession(
    sessionId: string,
  ): ResultAsync<StoredAgentRecord[], StorageError>;
}

export interface StoryRecordCollection extends Collection<StoredStoryRecord> {
  /** Read ownership markers without loading the whole bible on every save. */
  listOfKind(kind: string): ResultAsync<StoredStoryRecord[], StorageError>;
}

export interface TalkRecordCollection extends Collection<StoredTalkRecord> {
  /** The records of one topic, ascending by ID. */
  listForTopic(topicId: string): ResultAsync<StoredTalkRecord[], StorageError>;
  /** The records of one kind (every topic, say), ascending by ID. */
  listOfKind(kind: string): ResultAsync<StoredTalkRecord[], StorageError>;
}

export interface TreeRecordCollection extends Collection<StoredTreeRecord> {
  /** The records of one story tree, ascending by ID. */
  listForTree(treeId: string): ResultAsync<StoredTreeRecord[], StorageError>;
}

/**
 * One write in a `StorageAdapter.batch`. The kinds are the ones accepting an
 * AI segment needs together (the document and its provenance record), the
 * story-bible record writes that saving a story
 * makes together, the agent records a session step updates together,
 * the talk records a turn updates together (its message and its topic), and
 * the story-tree records a change writes together; add a kind when another
 * flow needs one.
 */
export type BatchWrite =
  | { readonly kind: "saveDocument"; readonly record: StoredDocument }
  | { readonly kind: "saveAnnotation"; readonly record: AnnotationRecord }
  | { readonly kind: "saveStoryRecord"; readonly record: StoredStoryRecord }
  | { readonly kind: "deleteStoryRecord"; readonly id: string }
  | { readonly kind: "saveAgentRecord"; readonly record: StoredAgentRecord }
  | { readonly kind: "saveTalkRecord"; readonly record: StoredTalkRecord }
  | { readonly kind: "saveTreeRecord"; readonly record: StoredTreeRecord }
  | { readonly kind: "deleteTreeRecord"; readonly id: string }
  // Undoing a change can take back any record it wrote (`undo/undo.ts`).
  | { readonly kind: "deleteDocument"; readonly id: string }
  | { readonly kind: "deleteAnnotation"; readonly id: string }
  | { readonly kind: "saveWorldEntry"; readonly record: WorldEntry }
  | { readonly kind: "deleteWorldEntry"; readonly id: string }
  | { readonly kind: "saveOutline"; readonly record: StoredOutline }
  | { readonly kind: "deleteOutline"; readonly id: string }
  | { readonly kind: "saveTimeline"; readonly record: StoredTimeline }
  | { readonly kind: "deleteTimeline"; readonly id: string }
  /**
   * Keeps `state` as what `version` and the one it was started from have in
   * common, set by `change` to the open version (`WorldVersion.bases`). It
   * writes no record, so alone it leaves no entry in the change log.
   */
  | {
      readonly kind: "saveBase";
      readonly version: string;
      readonly change: string;
      readonly state: WorldState;
    }
  /**
   * Drops the bases that may not hold once the open version lost what changes
   * after entry `after` gave it (`withoutBases`), but for those of `except`.
   */
  | {
      readonly kind: "dropBases";
      readonly after: number;
      readonly except?: string;
    };

export interface RestoreOptions {
  /**
   * Whether the story records the store holds may be replaced, such as a
   * new world's starter folders (`StorageAdapter.restore`). By default none
   * may.
   */
  readonly replaceableStory?: (
    records: readonly StoredStoryRecord[],
  ) => boolean;
  /**
   * The world's change log, which comes with `records`. The restored world
   * then has every version and change of it, and goes on from there.
   */
  readonly history?: WorldHistory;
}

/** A restore refused: the store holds records, first found in `collection`. */
export interface StoreNotEmptyError {
  readonly kind: "store_not_empty";
  readonly collection: CollectionName;
}

export type RestoreError = StorageError | StoreNotEmptyError;

/** The record type each collection holds. */
export interface CollectionRecords {
  readonly documents: StoredDocument;
  readonly worldEntries: WorldEntry;
  readonly annotations: AnnotationRecord;
  readonly requests: StoredRequest;
  readonly outlines: StoredOutline;
  readonly timelines: StoredTimeline;
  readonly storyRecords: StoredStoryRecord;
  readonly agentRecords: StoredAgentRecord;
  readonly talkRecords: StoredTalkRecord;
  readonly treeRecords: StoredTreeRecord;
}

/**
 * Every record of a world, by collection, ascending by key as `list` returns
 * them. Tombstones are left out: a world file carries what the world holds,
 * not what was deleted from it.
 */
export type WorldRecords = {
  readonly [Name in CollectionName]: readonly CollectionRecords[Name][];
};

/** Current writing and every claim on it, without requests or annotations. */
export type WritingRecords = Pick<
  WorldRecords,
  "documents" | "storyRecords" | "worldEntries"
>;

/**
 * The only way the app persists data. Deleting a document does not delete its
 * world entry, annotations or requests; callers delete those explicitly. What
 * it said stays in the change log (`history`).
 */
export interface StorageAdapter {
  readonly documents: Collection<StoredDocument>;
  /** Keyed by `documentId`. */
  readonly worldEntries: Collection<WorldEntry>;
  readonly annotations: AnnotationCollection;
  readonly requests: Collection<StoredRequest>;
  /** Keyed by `id`. A world has one outline, saved and loaded whole. */
  readonly outlines: Collection<StoredOutline>;
  /** Keyed by `id`. A world has one timeline, saved and loaded whole. */
  readonly timelines: Collection<StoredTimeline>;
  /**
   * Keyed by `id`. The world's story bible, one record per item; saved
   * through `src/story/store.ts`, which writes only the records that changed.
   */
  readonly storyRecords: StoryRecordCollection;
  /**
   * Keyed by `id`. Story agent sessions and their steps, written through
   * `src/agent/records.ts`, kept so a session can be inspected and replayed.
   */
  readonly agentRecords: AgentRecordCollection;
  /**
   * Keyed by `id`. Talk-page topics and their messages, written through
   * `src/talk/records.ts`.
   */
  readonly talkRecords: TalkRecordCollection;
  /**
   * Keyed by `id`. Story trees, one record per tree and per node, written
   * through `src/trees/store.ts`. Nothing in a tree is canon, so nothing that
   * reads the bible or the manuscript reads these.
   */
  readonly treeRecords: TreeRecordCollection;
  /**
   * Applies `writes` in order as one atomic step: either all take effect or
   * none does. A failure names the first write's collection.
   */
  batch(
    writes: readonly BatchWrite[],
    origin?: ChangeOrigin,
  ): ResultAsync<void, StorageError>;
  /**
   * Connected adapters retry the complete read/check/write operation once on
   * storage failure, instead of replaying its prepared batch. `attempt` must
   * use the supplied adapter for every storage operation, revalidate its
   * authorization, and reconcile a possibly committed first attempt. It must
   * not allocate new effect IDs on retry. This does not acquire a writer queue
   * or provide a cross-tab transaction; the story store owns serialization.
   * Refused before `attempt` runs in a read-only connection; the refusal
   * names `collection`, the story bible's unless given.
   */
  guardedWrite?<T, E extends { readonly kind: string }>(
    attempt: (storage: StorageAdapter) => ResultAsync<T, E | StorageError>,
    collection?: CollectionName,
  ): ResultAsync<T, E | StorageError>;
  /**
   * Every record in every collection, read as one consistent step: no write
   * lands part-way through. For the world file (`storage/world-file.ts`).
   */
  dump(): ResultAsync<WorldRecords, StorageError>;
  /**
   * Read the current story, documents and legacy ownership in one consistent
   * step, with detached values. No write can land between these collections.
   * Does not load requests, annotations or discussion transcripts.
   */
  readWriting(): ResultAsync<WritingRecords, StorageError>;
  /**
   * Writes every record of `records` as one atomic step, inserting or
   * replacing by key and removing the tombstone of each key it writes.
   * Restoring a dump into an empty store makes `dump` return it unchanged. A failure names the first
   * collection that has a record.
   *
   * It fills only an empty store, checked in the same step as it writes, so
   * nothing written before can be overwritten: a store with a live record
   * refuses with `store_not_empty` and is left as it was. With
   * `replaceableStory`, story records it accepts don't count, and those the
   * file lacks are deleted in the same step, each leaving a tombstone, so
   * the world afterwards is exactly `records`.
   */
  restore(
    records: WorldRecords,
    options?: RestoreOptions,
    origin?: ChangeOrigin,
  ): ResultAsync<void, RestoreError>;
  /**
   * The change log: every write above, recorded in the transaction that made
   * it (`storage/change-log.ts`).
   */
  readonly history: HistoryReader;
  /** The versions of the world, named moments, and the log for a backup. */
  readonly versions: VersionStore;
  /** What sync keeps, and the write for what it brings (`src/sync/`). */
  readonly sync: SyncStore;
  /**
   * Deletes what builds before the change log kept of the past: Git's objects,
   * its list of versions and the Recovery list, and document snapshots.
   * Nothing reads them. It touches no record of the world and nothing the log
   * holds, and does nothing in a world that has none.
   *
   * Each kind goes in a transaction of its own, so a failure, or a page that
   * closes halfway, leaves the rest for the next call.
   */
  removeOldHistory(): ResultAsync<void, StorageError>;
  /** Releases the store. Later operations fail with a `StorageFailure`. */
  close(): void;
}

/**
 * The record type a synced collection of `StorageAdapter` holds, or `never`
 * if the member is not a `Collection`.
 */
type SyncedRecord<Name extends SyncedCollectionName> =
  StorageAdapter[Name] extends Collection<infer R> ? R : never;

/**
 * True when `R` has a string `Key` and a numeric change time `ChangedAt`: the
 * fields a sync backend needs to match and order a record across devices.
 */
export type SyncReady<R, Key extends string, ChangedAt extends string> = [
  R,
] extends [never]
  ? false
  : R extends { readonly [K in Key]: string } & {
        readonly [K in ChangedAt]: number;
      }
    ? true
    : false;

type AssertTrue<T extends true> = T;

/**
 * Fails to compile when a synced collection's record type lacks the key or
 * change time `SYNC_FIELDS` names for it, or when a collection is added to
 * `COLLECTION_NAMES` without an entry in `SYNC_FIELDS` (the `satisfies` there
 * fails first).
 */
export type SyncedCollectionsAreSyncReady = AssertTrue<
  {
    [Name in SyncedCollectionName]: SyncReady<
      SyncedRecord<Name>,
      (typeof SYNC_FIELDS)[Name]["key"],
      (typeof SYNC_FIELDS)[Name]["changedAt"]
    >;
  }[SyncedCollectionName]
>;
