import {
  type BatchWrite,
  COLLECTION_NAMES,
  type CollectionName,
  type CollectionRecords,
  type NotFoundError,
  type Snapshot,
  type SnapshotInfo,
  type StorageFailure,
  type StorageOperation,
  SYNC_FIELDS,
  type SyncedCollectionName,
  type WorldRecords,
} from "./types";

export function notFound(
  collection: CollectionName,
  id: string | number,
): NotFoundError {
  return { kind: "not_found", collection, id: String(id) };
}

export interface FailureContext {
  readonly operation: StorageOperation;
  readonly collection?: CollectionName;
  readonly id?: string | number;
}

export function failure(
  context: FailureContext,
  cause: unknown,
): StorageFailure {
  const reason = cause instanceof Error ? cause.message : String(cause);
  const target = [context.collection, context.id].filter(
    (part) => part !== undefined,
  );
  const where = target.length > 0 ? ` ${target.join("/")}` : "";
  return {
    kind: "failure",
    operation: context.operation,
    ...(context.collection === undefined
      ? {}
      : { collection: context.collection }),
    ...(context.id === undefined ? {} : { id: String(context.id) }),
    message: `Storage ${context.operation}${where} failed: ${reason}`,
    cause,
  };
}

/** The key of a synced collection's record, from the field `SYNC_FIELDS` names. */
export function syncedKey<Name extends SyncedCollectionName>(
  name: Name,
  record: CollectionRecords[Name],
): string {
  // `SyncedCollectionsAreSyncReady` (types.ts) holds every synced record type
  // to a string key field; TypeScript can't follow that through `Name`.
  const fields = record as unknown as Record<string, unknown>;
  return String(fields[SYNC_FIELDS[name].key]);
}

export function snapshotInfo(snapshot: Snapshot): SnapshotInfo {
  return {
    id: snapshot.id,
    documentId: snapshot.documentId,
    reason: snapshot.reason,
    createdAt: snapshot.createdAt,
  };
}

/** Where a batch failure is reported: its first write's collection and key. */
export function batchContext(writes: readonly BatchWrite[]): FailureContext {
  const first = writes[0];
  if (first === undefined) return { operation: "save" };
  switch (first.kind) {
    case "saveDocument":
      return {
        operation: "save",
        collection: "documents",
        id: first.record.id,
      };
    case "saveAnnotation":
      return {
        operation: "save",
        collection: "annotations",
        id: first.record.id,
      };
    case "saveSnapshot":
      return {
        operation: "save",
        collection: "snapshots",
        id: first.snapshot.documentId,
      };
    case "saveStoryRecord":
      return {
        operation: "save",
        collection: "storyRecords",
        id: first.record.id,
      };
    case "deleteStoryRecord":
      return {
        operation: "delete",
        collection: "storyRecords",
        id: first.id,
      };
    case "saveAgentRecord":
      return {
        operation: "save",
        collection: "agentRecords",
        id: first.record.id,
      };
    case "saveTalkRecord":
      return {
        operation: "save",
        collection: "talkRecords",
        id: first.record.id,
      };
    case "saveTreeRecord":
      return {
        operation: "save",
        collection: "treeRecords",
        id: first.record.id,
      };
    case "deleteTreeRecord":
      return { operation: "delete", collection: "treeRecords", id: first.id };
    case "deleteDocument":
      return { operation: "delete", collection: "documents", id: first.id };
    case "deleteAnnotation":
      return { operation: "delete", collection: "annotations", id: first.id };
    case "saveWorldEntry":
      return {
        operation: "save",
        collection: "worldEntries",
        id: first.record.documentId,
      };
    case "deleteWorldEntry":
      return { operation: "delete", collection: "worldEntries", id: first.id };
    case "saveOutline":
      return {
        operation: "save",
        collection: "outlines",
        id: first.record.id,
      };
    case "deleteOutline":
      return { operation: "delete", collection: "outlines", id: first.id };
    case "saveTimeline":
      return {
        operation: "save",
        collection: "timelines",
        id: first.record.id,
      };
    case "deleteTimeline":
      return { operation: "delete", collection: "timelines", id: first.id };
  }
}

/** The records a batch saves or deletes; its snapshots have no key yet. */
export function touchedBy(
  writes: readonly BatchWrite[],
): Map<SyncedCollectionName, Set<string>> {
  const touched = new Map<SyncedCollectionName, Set<string>>();
  for (const write of writes) {
    const { collection, id } = batchContext([write]);
    if (collection === undefined || collection === "snapshots") continue;
    const keys = touched.get(collection) ?? new Set();
    touched.set(collection, keys.add(String(id)));
  }
  return touched;
}

/** Where a restore failure is reported: the first collection with a record. */
export function restoreContext(records: WorldRecords): FailureContext {
  const collection = COLLECTION_NAMES.find((name) => records[name].length > 0);
  return collection === undefined
    ? { operation: "save" }
    : { operation: "save", collection };
}
