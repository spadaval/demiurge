/**
 * What a synced world keeps beside its records and change log, and the writes
 * that move it (`docs/rebuild/sync.md`, "What a device keeps"). Like
 * `change-log.ts` this is the format and the logic both adapters share, and
 * does no I/O; `src/sync/client.ts` decides what to write.
 */
import type { ResultAsync } from "neverthrow";
import type {
  ChangeMade,
  ChangeOrigin,
  HistoryEntry,
  LineStep,
  LinkChange,
  LoggedCollectionName,
  RecordChange,
  WorldState,
} from "./change-log";
import { subjectsOf } from "./change-log";
import {
  type BatchWrite,
  type JsonValue,
  type StorageError,
  SYNC_FIELDS,
} from "./types";

export interface SyncState {
  /**
   * Made when sync is turned on and sent with the request for a world, so
   * that asking again after a lost answer finds the same one.
   */
  readonly token: string | null;
  /** The world's ID on the server; null until it has made one. */
  readonly world: string | null;
  /** The version that syncs. */
  readonly version: string;
  /** The newest server revision whose changes are in this device's records. */
  readonly agreed: number;
  /** The last `seq` of this device's log known to be on the server. */
  readonly sent: number;
  /**
   * While the first upload runs: the last `seq` it sends. The agreed records
   * are then the world as it was after that entry, which is what it sends.
   */
  readonly upload: {
    readonly through: number;
    /** What the world is to be called on the server. */
    readonly name: string;
  } | null;
  /**
   * On a device that opened the world from the server, while the log from
   * before that is still arriving: the next revision to fetch, and the last.
   */
  readonly log: { readonly next: number; readonly through: number } | null;
}

/** One device's entries `first` to `last`, which the server keeps as `rev`. */
export interface StoredRevision {
  readonly rev: number;
  readonly device: string;
  readonly first: number;
  readonly last: number;
}

/**
 * How far this device has sent the bodies of its stored requests and agent
 * sessions (`sync/bodies.ts`). It moves apart from `SyncState`, so that
 * neither ever waits for the other.
 */
export interface BodyProgress {
  /** Those named by this device's own entries up to this `seq` are sent. */
  readonly log: number;
  /**
   * Those that were here when it began, which are sent in the order of their
   * keys: the last one sent. Null once all are.
   */
  readonly backlog: {
    readonly collection: LinkChange["collection"];
    readonly after: string;
  } | null;
}

export interface RecordKey {
  readonly collection: LoggedCollectionName;
  readonly key: string;
}

/** A record as a write leaves it. */
export interface RecordWrite extends RecordKey {
  /** Null when it is deleted. */
  readonly record: JsonValue | null;
  /** When it was deleted, by the clock of the device that did. */
  readonly deletedAt: number;
}

/**
 * A record as this device and the server last agreed on it. A deleted one is
 * kept with what it last said, so that a deletion here and an edit elsewhere
 * can be combined. Nothing outside sync ever sees one.
 */
export interface AgreedRecord {
  readonly collection: LoggedCollectionName;
  readonly record: JsonValue;
  readonly deleted?: true;
  /**
   * What was deleted from the record by itself, as it last stood: parts of
   * `splitRecord` that `record` doesn't have.
   */
  readonly lost?: readonly (readonly [part: string, value: JsonValue])[];
}

/** The key of an agreed record. */
export const agreedKey = ({ collection, record }: AgreedRecord): string =>
  // Every logged record has the fields of its collection.
  String(Reflect.get(record as object, SYNC_FIELDS[collection].key));

/** This device's unsent entries as combining leaves them. */
export interface RebasedEntries {
  /**
   * Each takes the place of the one with its name, whose change and version it
   * has. A `start` may become an `edit` that says the differences.
   */
  readonly entries: readonly HistoryEntry[];
  /** The documents of annotations they changed, as in `ReceivedEntries`. */
  readonly about: Readonly<Record<string, string>>;
}

/** The whole state a `start` entry stored. */
export interface StartState {
  readonly seq: number;
  readonly state: WorldState;
}

/** What goes with some entries of one device's log, wherever they go. */
export interface EntryDetails {
  /** The changes they belong to: who made them and why. */
  readonly changes: readonly ChangeMade[];
  /** What each `start` among them stored. */
  readonly starts: readonly StartState[];
}

/** Entries of one other device, with what they are found by. */
export interface ReceivedEntries extends EntryDetails {
  readonly device: string;
  readonly entries: readonly HistoryEntry[];
  /**
   * The documents of annotations the entries changed, where the entry doesn't
   * say: only the device that wrote it could look the annotation up.
   */
  readonly about: Readonly<Record<string, string>>;
}

/** Where this device's log stands. */
export interface LogPlace {
  readonly device: string;
  /** Its last entry's `seq`; 0 when it has none. */
  readonly last: number;
  /** The active version. */
  readonly version: string;
  /** Earlier parts of this log, written under IDs it has given up. */
  readonly line: readonly LineStep[];
}

export interface SyncWrite {
  /** The state this was worked out from. Refused if it isn't that any more. */
  readonly from: SyncState;
  readonly to: SyncState;
  readonly revisions?: readonly StoredRevision[];
  /** Moves the agreed records. None is ever taken away. */
  readonly agreed?: readonly AgreedRecord[];
  readonly received?: readonly ReceivedEntries[];
  /**
   * Changes the world's own records, without recording it as a change of this
   * device's. Refused if this device has written anything after entry `last`,
   * or another version is open.
   */
  readonly live?: {
    readonly last: number;
    readonly records: readonly RecordWrite[];
    readonly rebased?: RebasedEntries;
    /** The bases that what arrived may have ended (`undo/bases.ts`). */
    readonly doubts?: Extract<BatchWrite, { kind: "doubtBases" }>;
    /** One entry of this device's to add, whose changes `records` holds. */
    readonly added?: {
      readonly records: readonly RecordChange[];
      readonly origin: ChangeOrigin;
    };
  };
}

/** Something was written since the write was worked out. Nothing changed. */
export interface SyncMovedError {
  readonly kind: "sync_moved";
}

/** Thrown inside a transaction to roll it back as a `SyncMovedError`. */
export class SyncMoved extends Error {
  constructor() {
    super("the world changed while it synced");
  }
}

export interface SyncStore {
  /** Null while the world doesn't sync. */
  state(): ResultAsync<SyncState | null, StorageError>;
  place(): ResultAsync<LogPlace, StorageError>;
  /**
   * Turns sync on: keeps the active version's records as the agreed ones, and
   * where the log stands, in one step. Refused if sync is already on.
   */
  begin(
    token: string,
    name: string,
  ): ResultAsync<SyncState, StorageError | SyncMovedError>;
  /**
   * Fills new storage with a world from the server, whose records are the
   * agreed ones. Nothing of it is recorded as this device's change. The log
   * drops its own beginning, which was an empty world, and starts from these
   * records; `device` is its new ID, when it needs one. Refused unless the
   * storage is as it was made.
   */
  open(options: {
    readonly state: SyncState;
    readonly records: WorldState;
    /** The ones the server keeps as deleted: agreed on, and not in the world. */
    readonly deleted?: readonly AgreedRecord[];
    readonly device?: string;
  }): ResultAsync<void, StorageError | SyncMovedError>;
  /** Null before the first body is sent. */
  bodies(): ResultAsync<BodyProgress | null, StorageError>;
  keepBodies(progress: BodyProgress): ResultAsync<void, StorageError>;
  /**
   * The next keys of a collection the log only names, in order, without
   * reading the records, which can be large.
   */
  linkedKeys(options: {
    readonly collection: LinkChange["collection"];
    readonly after: string;
    readonly limit: number;
  }): ResultAsync<string[], StorageError>;
  /** Everything in `write` in one step, or nothing. */
  write(write: SyncWrite): ResultAsync<void, StorageError | SyncMovedError>;
  /**
   * Gives this device the ID `device` for its entries after `after` and all
   * later ones. The ones up to there keep the old ID, and the log goes on
   * listing them. Refused if `was` isn't this device's ID.
   */
  rename(options: {
    readonly was: string;
    readonly device: string;
    readonly after: number;
  }): ResultAsync<void, StorageError | SyncMovedError>;
  /**
   * The agreed records, deleted ones too: the ones `keys` names that there
   * are, or all of them.
   */
  agreed(
    keys?: readonly RecordKey[],
  ): ResultAsync<AgreedRecord[], StorageError>;
  /** What goes with `entries`, which this store must hold. */
  details(
    entries: readonly HistoryEntry[],
  ): ResultAsync<EntryDetails, StorageError>;
  /** The revisions this device has the entries of, in order. */
  revisions(): ResultAsync<StoredRevision[], StorageError>;
  /** Any device's entries `first` to `last`, this one's or received. */
  entries(range: {
    readonly device: string;
    readonly first: number;
    readonly last: number;
  }): ResultAsync<HistoryEntry[], StorageError>;
}

/** Whether two states are the same, so a write can tell it is still current. */
export const sameState = (
  a: SyncState | null | undefined,
  b: SyncState | null,
): boolean => JSON.stringify(a ?? null) === JSON.stringify(b);

/**
 * Throws, to fail the write it is part of, unless `received` is complete: an
 * entry stored without its change or its start's state could never be read.
 */
export function checkReceived(received: ReceivedEntries): void {
  const { device, entries, changes, starts } = received;
  const problem = (seq: number, what: string) =>
    new Error(`entry ${device}/${seq} ${what}`);
  const seen = new Set<number>();
  for (const { device: by, seq, kind, version, change } of entries) {
    if (by !== device) throw problem(seq, `is of device ${by}`);
    if (seen.has(seq)) throw problem(seq, "arrived twice");
    seen.add(seq);
    if (!changes.some((c) => c.id === change && c.version === version))
      throw problem(seq, "has no change");
    if (kind === "start" && !starts.some((start) => start.seq === seq))
      throw problem(seq, "is a start without its state");
  }
  for (const { seq } of starts)
    if (!entries.some((entry) => entry.seq === seq && entry.kind === "start"))
      throw problem(seq, "has a state and isn't a start");
}

/** Throws unless `entry` may take the place of `held`, the one it rewrites. */
export function checkRebased(
  held: HistoryEntry | undefined,
  entry: HistoryEntry,
): void {
  const same =
    held?.device === entry.device &&
    held.seq === entry.seq &&
    held.change === entry.change &&
    held.version === entry.version &&
    (held.kind === entry.kind ||
      (held.kind === "start" && entry.kind === "edit"));
  if (!same)
    throw new Error(`entry ${entry.device}/${entry.seq} rewrites another`);
}

/** The last of `entries` to touch each subject. */
export function touchesOf(
  entries: readonly HistoryEntry[],
  documentOf: (annotation: string) => string | undefined,
): Map<string, number> {
  const last = new Map<string, number>();
  for (const entry of entries)
    for (const subject of subjectsOf(entry, documentOf))
      last.set(subject, Math.max(entry.seq, last.get(subject) ?? 0));
  return last;
}

/** The document an entry itself says an annotation is about. */
export function documentInParts({
  parts,
}: Pick<RecordChange, "parts">): string | undefined {
  const field = parts.find(({ part }) => part === "field:documentId");
  const id = field?.after ?? field?.before;
  return typeof id === "string" ? id : undefined;
}

/** The documents that `entries` themselves say annotations are about. */
export const documentsIn = (
  entries: readonly Pick<HistoryEntry, "records">[],
): Map<string, string> =>
  new Map(
    entries.flatMap(({ records }) =>
      records.flatMap((record): [string, string][] => {
        const document =
          record.collection === "annotations" && documentInParts(record);
        return document ? [[record.key, document]] : [];
      }),
    ),
  );
