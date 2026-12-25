/**
 * The change log: every write to a world, recorded in the transaction that
 * makes it (docs/rebuild/history.md, "The change log").
 *
 * An entry is one storage transaction. It is permanent, and its `EntryRef`
 * names it for good. It holds only the parts of each record that changed,
 * before and after. A change is every entry with the same change ID: one thing
 * somebody did, such as an agent run, a command or a burst of typing.
 *
 * This module is the format and the logic both adapters share. It does no I/O:
 * `indexeddb.ts` and `memory.ts` read the records and store the results.
 */
import type { ResultAsync } from "neverthrow";
import {
  type AnnotationRecord,
  type CollectionRecords,
  type JsonValue,
  type StorageError,
  SYNC_FIELDS,
  type SyncedCollectionName,
  type WorldRecords,
} from "./types";

// ------------------------------------------------------------------ Who and why

export type ChangeWho =
  /** The person writing. */
  | "writer"
  /** An agent: a run of a session, an accepted proposal, bookkeeping. */
  | "agent"
  /** Text a model wrote from a stored request. */
  | "generation"
  /** The app itself, and any write that names nobody. */
  | "app";

/** What asked for a change. Each is a link: the log never copies what it names. */
export interface ChangeWhy {
  /** A key of the `requests` collection. */
  readonly request?: string;
  /** The `sessionId` of stored agent records: a session's, or a receipt's. */
  readonly session?: string;
  /** The `topicId` of talk records. */
  readonly topic?: string;
  /** The change this one takes back (`undo/undo.ts`). */
  readonly undoes?: string;
  /** The version and the change it was brought from (`undo/bring.ts`). */
  readonly fromVersion?: string;
  readonly fromChange?: string;
}

/** Who makes a write and why, passed with it (`recordedAs`). */
export interface ChangeOrigin {
  readonly who: ChangeWho;
  readonly why?: ChangeWhy;
  /** What was done, as a name for code (`renameActor`); screens word it. */
  readonly label?: string;
  /**
   * The change this write belongs to. Every write that names the same ID is
   * one change, however far apart. Without one, the write is its own change.
   */
  readonly change?: string;
  /**
   * Typing in one open document, in place of `change`. Storage decides which
   * saves make one change (`continuesBurst`), since only it knows, in the
   * step that writes, whether anyone else changed the document in between.
   */
  readonly burst?: {
    /** One per open session, so closing the document ends the burst. */
    readonly id: string;
    readonly document: string;
  };
}

export const APP_ORIGIN: ChangeOrigin = { who: "app" };

/** A burst of typing ends after this long without a save … */
export const BURST_IDLE_MS = 60_000;
/** … or this long after its first one. */
export const BURST_LENGTH_MS = 5 * 60_000;

// ------------------------------------------------------------------ The format

/** One part of a record. An absent side means the part wasn't there. */
export interface PartChange {
  /** See `splitRecord` for the parts of each kind of record. */
  readonly part: string;
  readonly before?: JsonValue;
  readonly after?: JsonValue;
}

export interface RecordChange {
  readonly collection: LoggedCollectionName;
  readonly key: string;
  /**
   * The record's change time (`SYNC_FIELDS`) before and after; null when the
   * record wasn't there. It moves with every save, so it isn't a part: undo
   * must not compare it.
   */
  readonly before: number | null;
  readonly after: number | null;
  readonly parts: readonly PartChange[];
}

/**
 * A stored request or agent session this transaction wrote. They belong to
 * the whole world and are kept as they are, so the log only names them.
 */
export interface LinkChange {
  readonly collection: "requests" | "agentRecords";
  readonly key: string;
  readonly deleted?: true;
}

/**
 * Where Git and the document snapshots stood at an entry written while the
 * app still had them. Nothing reads it, but entries are permanent and every
 * build that reads a world file expects the field. New entries have `NO_MARK`.
 */
export interface GitMark {
  readonly head: string | null;
  readonly exact: boolean;
  readonly snapshot: number | null;
}
export const NO_MARK: GitMark = { head: null, exact: false, snapshot: null };

/** An entry's permanent ID, the same wherever the entry is read. */
export interface EntryRef {
  /** The device whose store recorded it; see `IndexedDbStorageOptions.device`. */
  readonly device: string;
  /**
   * Ascending in the order that device's transactions committed. It says
   * nothing about the order of another device's entries.
   */
  readonly seq: number;
}

interface EntryCommon extends EntryRef {
  /** Epoch milliseconds, set by the store. Clocks jump; order by `seq`. */
  readonly at: number;
  /** The version of the world it changed. */
  readonly version: string;
  readonly change: string;
  readonly records: readonly RecordChange[];
  readonly links: readonly LinkChange[];
}

export type HistoryEntry = EntryCommon &
  (
    | { readonly kind: "edit" }
    /**
     * The whole state of a version is stored at this entry, and replay starts
     * from it: the world as an upgrade, a new world or a file gave it, or a
     * version the log had not met or that no longer matched what it held.
     */
    | {
        readonly kind: "start";
        readonly reason: "created" | "upgraded" | "file" | "version";
        readonly mark: GitMark;
        /** The version left, when a checkout made this start. */
        readonly from?: string;
      }
    /**
     * A switch to another version. When Versions ran on Git it could also be
     * a restore or an adoption, whose edits are in `records`.
     */
    | {
        readonly kind: "checkout";
        readonly from: string;
        readonly mark: GitMark;
      }
  );

/**
 * An earlier part of this device's log, under an ID it gave up because a copy
 * of the browser profile used it too (docs/rebuild/sync.md). `seq` goes on
 * from `through` under the next ID, so it is still one ascending list.
 */
export interface LineStep {
  readonly device: string;
  readonly through: number;
}

/** The part of a device's log from `first` to `last` that has one ID. */
export interface LineSpan {
  readonly device: string;
  readonly first: number;
  readonly last: number;
}

/** This device's log by the IDs it was written under, oldest first. */
export function lineSpans(log: {
  readonly device: string;
  readonly line?: readonly LineStep[];
}): LineSpan[] {
  let first = 0;
  const spans = (log.line ?? []).map(({ device, through }) => {
    const span = { device, first, last: through };
    first = through + 1;
    return span;
  });
  return [
    ...spans,
    { device: log.device, first, last: Number.POSITIVE_INFINITY },
  ];
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
  ? Omit<T, K>
  : never;
/** An entry before the store gives it a place and a change. */
export type EntryDraft = DistributiveOmit<
  HistoryEntry,
  keyof EntryRef | "change"
>;

/** What one device recorded of a change in one version. */
export interface HistoryChange {
  readonly device: string;
  readonly id: string;
  readonly version: string;
  readonly who: ChangeWho;
  readonly why: ChangeWhy;
  readonly label: string | null;
  /** The `ChangeOrigin.burst` it is, when it is typing. */
  readonly burst: string | null;
  readonly startedAt: number;
  readonly endedAt: number;
  readonly firstSeq: number;
  readonly lastSeq: number;
  /** How many entries it has. */
  readonly entries: number;
}

/** What a change is, apart from which of its entries a device holds. */
export type ChangeMade = Pick<
  HistoryChange,
  "id" | "version" | "who" | "why" | "label" | "burst"
>;

export interface HistoryQuery {
  /** The active version by default. */
  readonly version?: string;
  /** Only changes to this document, or to annotations about it. */
  readonly document?: string;
  /** Only changes to this block of `document`, inside an AI segment or not. */
  readonly block?: string;
  /** `HistoryPage.next` of the page before. */
  readonly before?: number;
  /** 50 by default. */
  readonly limit?: number;
}

export interface HistoryPage {
  /**
   * Newest first, by the last time each touched what the query asks about.
   * A change that wrote nothing but requests or agent sessions is not listed.
   */
  readonly changes: readonly HistoryChange[];
  /** Pass as `before` for the next page; null when this is the last. */
  readonly next: number | null;
}

/**
 * What the log can rebuild: every record but stored requests and agent
 * sessions. `agentRecords` holds only the story's identity markers,
 * which say which record of an ID this is, so they belong to a version.
 */
export type WorldState = Omit<WorldRecords, "requests">;

/**
 * Reads what this device recorded. Nothing here writes: storage records by
 * itself. A `version` left out means the active one.
 */
export interface HistoryReader {
  changes(query?: HistoryQuery): ResultAsync<HistoryPage, StorageError>;
  /** One change's entries in a version, in order. */
  entries(
    change: string,
    version?: string,
  ): ResultAsync<HistoryEntry[], StorageError>;
  /** Every version's entries after `after`, in order; 500 by default. */
  log(options?: {
    readonly after?: number;
    readonly limit?: number;
  }): ResultAsync<HistoryEntry[], StorageError>;
  /** Every entry that stored a whole state, in order. */
  starts(): ResultAsync<HistoryEntry[], StorageError>;
  /**
   * A version as it was right after entry `seq`, or as it is now; null when
   * the log hadn't met that version yet.
   */
  worldAt(options?: {
    readonly version?: string;
    readonly seq?: number;
  }): ResultAsync<WorldState | null, StorageError>;
  /**
   * One record as it was right after an entry, in that entry's version; null
   * when there was none. Reads only the entries that touched the record.
   */
  recordAt<Name extends LoggedCollectionName>(
    entry: EntryRef,
    collection: Name,
    key: string,
  ): ResultAsync<CollectionRecords[Name] | null, StorageError>;
}

// ------------------------------------------------------------------ Collections

/** Collections whose records the log can hold parts of. */
export type LoggedCollectionName = Exclude<SyncedCollectionName, "requests">;

export const LOGGED_COLLECTIONS = [
  "documents",
  "worldEntries",
  "annotations",
  "outlines",
  "timelines",
  "storyRecords",
  "agentRecords",
  "talkRecords",
  "treeRecords",
] as const satisfies readonly LoggedCollectionName[];

/** The key prefix of the markers `src/story/store.ts` keeps in agent records. */
export const STORY_IDENTITY_PREFIX = "story-identities/";

/**
 * The agent record with a synced world's model settings, API keys included
 * (`generate/shared-settings.ts`, docs/rebuild/sync.md, "Model settings"). A
 * world that never synced has none.
 *
 * It is under the markers' prefix because those are the agent records the log
 * keeps. Combining takes one device's whole record there and lists no
 * conflict, and undo and restoring leave it alone. No marker's key has a
 * literal slash after the prefix except in `long/`, and whoever reads markers
 * skips a record of another session or kind.
 */
export const MODEL_SETTINGS_KEY = `${STORY_IDENTITY_PREFIX}settings/models`;

export const isModelSettings = (collection: string, key: string): boolean =>
  collection === "agentRecords" && key === MODEL_SETTINGS_KEY;

/**
 * True for a stored request or an agent session's record: the log links it,
 * and no switch of version removes it. Told by key alone, so a delete can be
 * recorded without the record.
 */
export function isLinked(
  collection: SyncedCollectionName,
  key: string,
): collection is LinkChange["collection"] {
  return (
    collection === "requests" ||
    (collection === "agentRecords" && !key.startsWith(STORY_IDENTITY_PREFIX))
  );
}

/**
 * True for a record that says only how far a discussion's agent has got on
 * this device (`agent/durable.ts`). Nobody else can use one, so the log
 * doesn't name it and sync doesn't send it. A long discussion has thousands.
 */
export const isLocalAgentRecord = (
  collection: SyncedCollectionName,
  key: string,
): boolean => collection === "agentRecords" && /^[^/]+\/state\//.test(key);

/** The part of a world's records the log keeps. */
export function stateOf(records: Omit<WorldRecords, "requests">): WorldState {
  const state = Object.fromEntries(
    LOGGED_COLLECTIONS.map((name) => [name, records[name]]),
  ) as unknown as WorldState;
  return {
    ...state,
    agentRecords: records.agentRecords.filter(
      ({ id }) => !isLinked("agentRecords", id),
    ),
  };
}

export const EMPTY_STATE: WorldState = {
  documents: [],
  worldEntries: [],
  annotations: [],
  outlines: [],
  timelines: [],
  storyRecords: [],
  agentRecords: [],
  talkRecords: [],
  treeRecords: [],
};

// ------------------------------------------------------------------ Parts

type JsonObject = { readonly [key: string]: JsonValue };
type Parts = Map<string, JsonValue>;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const text = (value: unknown) => JSON.stringify(value);

function without(value: JsonObject, ...keys: string[]): JsonObject {
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => !keys.includes(key)),
  );
}

/** `items` by their `id`, or null unless each is an object with its own. */
function byId(items: JsonValue | undefined): Map<string, JsonObject> | null {
  if (!Array.isArray(items)) return null;
  const found = new Map<string, JsonObject>();
  for (const item of items) {
    if (!isObject(item) || typeof item.id !== "string") return null;
    if (found.has(item.id)) return null;
    found.set(item.id, item);
  }
  return found;
}

/**
 * A document's blocks:
 *
 *     order                  the IDs of the top-level blocks
 *     block:<id>             a block; for an AI segment, all but its blocks
 *     children:<segment>     the IDs of the blocks the segment holds
 *
 * A block has the same part inside a segment and outside it, so accepting the
 * segment, which moves its blocks out, leaves their history unbroken. Null
 * when the IDs can't tell the blocks apart.
 */
function splitContent(content: JsonValue): Parts | null {
  const top = byId(content);
  if (top === null) return null;
  const parts: Parts = new Map([["order", [...top.keys()]]]);
  for (const [id, block] of top) {
    if (block.type !== "ai_segment") {
      if (parts.has(`block:${id}`)) return null;
      parts.set(`block:${id}`, block);
      continue;
    }
    const held = byId(block.children);
    if (held === null || parts.has(`block:${id}`)) return null;
    parts.set(`block:${id}`, without(block, "children"));
    parts.set(`children:${id}`, [...held.keys()]);
    for (const [child, node] of held) {
      if (parts.has(`block:${child}`)) return null;
      parts.set(`block:${child}`, node);
    }
  }
  return parts;
}

const list = (value: JsonValue | undefined): string[] =>
  Array.isArray(value) ? value.map(String) : [];

function joinContent(parts: Parts): JsonValue {
  const block = (id: string): JsonValue => {
    const node = parts.get(`block:${id}`) ?? null;
    const held = parts.get(`children:${id}`);
    return held === undefined || !isObject(node)
      ? node
      : { ...node, children: list(held).map(block) };
  };
  return list(parts.get("order")).map(block);
}

/**
 * The passage records keep everything about a document in one record
 * (`src/app/passages-model.ts`), so each beat, paragraph assignment and
 * alternative is a part:
 *
 *     beats, beat:<id>, anchor:<block>
 *     branches, branch:<id>, versions:<branch>, version:<branch>/<id>
 *
 * Null when the data isn't in that shape.
 */
function splitPassages(data: JsonObject): Parts | null {
  const parts: Parts = new Map();
  if (data.beats !== undefined) {
    const beats = byId(data.beats);
    if (beats === null || !isObject(data.anchors)) return null;
    parts.set("beats", [...beats.keys()]);
    for (const [id, beat] of beats) parts.set(`beat:${id}`, beat);
    for (const [id, beat] of Object.entries(data.anchors))
      parts.set(`anchor:${id}`, beat);
  } else {
    const branches = byId(data.branches);
    if (branches === null) return null;
    parts.set("branches", [...branches.keys()]);
    for (const [id, branch] of branches) {
      const versions = byId(branch.versions);
      if (versions === null || id.includes("/")) return null;
      parts.set(`branch:${id}`, without(branch, "versions"));
      parts.set(`versions:${id}`, [...versions.keys()]);
      for (const [version, reading] of versions)
        parts.set(`version:${id}/${version}`, reading);
    }
  }
  const rest = without(data, "beats", "anchors", "branches");
  for (const [key, value] of Object.entries(rest))
    parts.set(`data:${key}`, value);
  return parts;
}

function joinPassages(parts: Parts): JsonObject {
  const beats = parts.get("beats");
  if (beats !== undefined)
    return {
      beats: list(beats).map((id) => parts.get(`beat:${id}`) ?? null),
      anchors: named(parts, "anchor:"),
    };
  return {
    branches: list(parts.get("branches")).map((id) => {
      const branch = parts.get(`branch:${id}`);
      return {
        ...(isObject(branch) ? branch : {}),
        versions: list(parts.get(`versions:${id}`)).map(
          (version) => parts.get(`version:${id}/${version}`) ?? null,
        ),
      };
    }),
  };
}

/** The parts whose names start with `prefix`, as an object without it. */
const named = (parts: Parts, prefix: string): JsonObject =>
  Object.fromEntries(
    [...parts]
      .filter(([part]) => part.startsWith(prefix))
      .map(([part, value]) => [part.slice(prefix.length), value]),
  );

/** Records whose `data` is one part per field. The rest keep it whole. */
const BY_FIELD: ReadonlySet<LoggedCollectionName> = new Set([
  "storyRecords",
  "treeRecords",
  // A topic is saved again with every turn; only what the turn changed is new.
  "talkRecords",
]);

const PASSAGE_KINDS: ReadonlySet<unknown> = new Set([
  "passage_beats",
  "passage_branches",
]);

/**
 * A record's parts, by name. `field:<name>` is a field of the record itself
 * and `data:<name>` one of its `data`; `content` and `data` are those fields
 * whole, when they have no smaller parts. `joinRecord` is the way back.
 */
export function splitRecord(
  collection: LoggedCollectionName,
  record: unknown,
): ReadonlyMap<string, JsonValue> {
  const parts: Parts = new Map();
  if (!isObject(record)) return parts;
  const add = (more: Parts) => {
    for (const [part, value] of more) parts.set(part, value);
  };
  const { key, changedAt } = SYNC_FIELDS[collection];
  for (const [name, value] of Object.entries(record)) {
    // A field set to undefined is the same as no field in every backup.
    if (name === key || name === changedAt || value === undefined) continue;
    if (collection === "documents" && name === "title")
      parts.set("title", value);
    else if (collection === "documents" && name === "content") {
      const blocks = splitContent(value);
      if (blocks) add(blocks);
      else parts.set("content", value);
    } else if (name === "data" && isObject(value)) {
      const passages = PASSAGE_KINDS.has(record.kind)
        ? splitPassages(value)
        : null;
      if (passages) add(passages);
      else if (BY_FIELD.has(collection))
        for (const [field, item] of Object.entries(value)) {
          if (item !== undefined) parts.set(`data:${field}`, item);
        }
      else parts.set("data", value);
    } else if (name === "data") parts.set("data", value);
    else parts.set(`field:${name}`, value);
  }
  return parts;
}

/** The record `splitRecord` took apart, with its key and change time. */
export function joinRecord(
  collection: LoggedCollectionName,
  key: string,
  changedAt: number,
  stored: ReadonlyMap<string, JsonValue>,
): JsonObject {
  const parts: Parts = new Map(stored);
  const fields = SYNC_FIELDS[collection];
  const record: JsonObject = {
    [fields.key]: key,
    ...named(parts, "field:"),
    [fields.changedAt]: changedAt,
  };
  if (collection === "documents")
    return {
      ...record,
      title: parts.get("title") ?? "",
      content: parts.get("content") ?? joinContent(parts),
    };
  const data = parts.get("data");
  if (data !== undefined) return { ...record, data };
  if (parts.has("beats") || parts.has("branches"))
    return {
      ...record,
      data: { ...named(parts, "data:"), ...joinPassages(parts) },
    };
  return BY_FIELD.has(collection)
    ? { ...record, data: named(parts, "data:") }
    : record;
}

/** What changed between two states of one record; null when nothing did. */
export function diffRecord(
  collection: LoggedCollectionName,
  key: string,
  before: unknown,
  after: unknown,
): RecordChange | null {
  if (before === undefined && after === undefined) return null;
  const old = splitRecord(collection, before);
  const next = splitRecord(collection, after);
  const parts: PartChange[] = [];
  for (const [part, value] of old) {
    const now = next.get(part);
    if (now === undefined) parts.push({ part, before: value });
    else if (text(now) !== text(value))
      parts.push({ part, before: value, after: now });
  }
  for (const [part, value] of next)
    if (!old.has(part)) parts.push({ part, after: value });
  const { changedAt } = SYNC_FIELDS[collection];
  const time = (record: unknown) =>
    isObject(record) ? Number(record[changedAt]) : null;
  const change = { before: time(before), after: time(after) };
  return parts.length === 0 && change.before === change.after
    ? null
    : { collection, key, ...change, parts };
}

/** Every difference between two states of a version. */
export function diffStates(
  before: WorldState,
  after: WorldState,
): RecordChange[] {
  return LOGGED_COLLECTIONS.flatMap((name) => {
    const old = keyedRecords(name, before);
    const next = keyedRecords(name, after);
    return [...new Set([...old.keys(), ...next.keys()])].flatMap((key) => {
      const change = diffRecord(name, key, old.get(key), next.get(key));
      return change ? [change] : [];
    });
  });
}

const keyedRecords = (name: LoggedCollectionName, state: WorldState) =>
  new Map(
    state[name].map((record) => [
      String(Reflect.get(record, SYNC_FIELDS[name].key)),
      record,
    ]),
  );

// ------------------------------------------------------------------ Replay

/** A version's state, moved forward one entry at a time. */
export function createReplay(start: WorldState) {
  type Held = { at: number; readonly parts: Parts };
  const held = new Map(
    LOGGED_COLLECTIONS.map((name) => [
      name,
      new Map(
        [...keyedRecords(name, start)].map(([key, record]): [string, Held] => [
          key,
          {
            at: Number(Reflect.get(record, SYNC_FIELDS[name].changedAt)),
            parts: new Map(splitRecord(name, record)),
          },
        ]),
      ),
    ]),
  );
  return {
    apply(entry: Pick<HistoryEntry, "records">): void {
      for (const { collection, key, after, parts } of entry.records) {
        const records = held.get(collection);
        if (after === null) {
          records?.delete(key);
          continue;
        }
        const record = records?.get(key) ?? { at: after, parts: new Map() };
        record.at = after;
        for (const change of parts) {
          if (change.after === undefined) record.parts.delete(change.part);
          else record.parts.set(change.part, change.after);
        }
        records?.set(key, record);
      }
    },
    state(): WorldState {
      // Each record is what `splitRecord` was given, so it has its type.
      return Object.fromEntries(
        [...held].map(([name, records]) => [
          name,
          [...records]
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([key, { at, parts }]) => joinRecord(name, key, at, parts)),
        ]),
      ) as unknown as WorldState;
    },
  };
}

/** One record moved from `start` through `entries`; null when it is gone. */
export function replayRecord<Name extends LoggedCollectionName>(
  collection: Name,
  key: string,
  start: CollectionRecords[Name] | undefined,
  entries: readonly HistoryEntry[],
): CollectionRecords[Name] | null {
  const replay = createReplay({
    ...EMPTY_STATE,
    [collection]: start === undefined ? [] : [start],
  });
  for (const { records } of entries)
    replay.apply({
      records: records.filter(
        (record) => record.collection === collection && record.key === key,
      ),
    });
  const [record] = replay.state()[collection];
  return (record as CollectionRecords[Name] | undefined) ?? null;
}

// ------------------------------------------------------------------ Grouping

/** Whether typing goes on with `latest`, the last change to its document. */
export function continuesBurst(
  origin: ChangeOrigin,
  latest: HistoryChange | undefined,
  now: number,
): boolean {
  return (
    origin.burst !== undefined &&
    latest?.burst === origin.burst.id &&
    // A clock set back ends the burst too; it could never end otherwise.
    now >= latest.endedAt &&
    now - latest.endedAt < BURST_IDLE_MS &&
    now - latest.startedAt < BURST_LENGTH_MS
  );
}

/** Works on origins without `randomUUID`, as other ordinary saves do. */
export const newChangeId = (): string =>
  [...crypto.getRandomValues(new Uint8Array(16))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

/** `change` (or a new one) with `entry` in it. */
function extendChange(
  change: HistoryChange | undefined,
  entry: HistoryEntry,
  origin: ChangeOrigin,
): HistoryChange {
  return {
    device: entry.device,
    id: entry.change,
    version: entry.version,
    // Who began a change made it; a later write can still add a link.
    who: change?.who ?? origin.who,
    why: { ...origin.why, ...change?.why },
    label: change?.label ?? origin.label ?? null,
    burst: change?.burst ?? origin.burst?.id ?? null,
    startedAt: change?.startedAt ?? entry.at,
    endedAt: entry.at,
    firstSeq: change?.firstSeq ?? entry.seq,
    lastSeq: entry.seq,
    entries: (change?.entries ?? 0) + 1,
  };
}

/** Gives an entry its place, its change, and what it can be found by. */
export function composeEntry(
  draft: EntryDraft,
  origin: ChangeOrigin,
  place: EntryRef & {
    /** The change `origin.change` names, if this version has it. */
    readonly named?: HistoryChange | undefined;
    /** The last change to `origin.burst.document` in this version. */
    readonly latest?: HistoryChange | undefined;
  },
  documentOf: (annotation: string) => string | undefined,
): {
  readonly entry: HistoryEntry;
  readonly change: HistoryChange;
  readonly subjects: ReadonlySet<string>;
} {
  const joined =
    origin.change !== undefined
      ? place.named
      : continuesBurst(origin, place.latest, draft.at)
        ? place.latest
        : undefined;
  const entry: HistoryEntry = {
    ...draft,
    device: place.device,
    seq: place.seq,
    change: origin.change ?? joined?.id ?? newChangeId(),
  };
  return {
    entry,
    change: extendChange(joined, entry, origin),
    subjects: subjectsOf(entry, documentOf),
  };
}

/**
 * What an entry another device recorded adds to its change, and what it can be
 * found by. Entries can arrive in any order: the log of a newly opened world
 * comes after what was written since.
 */
export function receiveEntry(
  entry: HistoryEntry,
  made: ChangeMade,
  held: HistoryChange | undefined,
  documentOf: (annotation: string) => string | undefined,
): { readonly change: HistoryChange; readonly subjects: ReadonlySet<string> } {
  const { at, seq, device } = entry;
  const starts = held === undefined || seq < held.firstSeq;
  const ends = held === undefined || seq > held.lastSeq;
  return {
    change: {
      ...made,
      device,
      why: { ...made.why, ...held?.why },
      startedAt: starts ? at : held.startedAt,
      endedAt: ends ? at : held.endedAt,
      firstSeq: starts ? seq : held.firstSeq,
      lastSeq: ends ? seq : held.lastSeq,
      entries: (held?.entries ?? 0) + 1,
    },
    subjects: subjectsOf(entry, documentOf),
  };
}

// ------------------------------------------------------------------ Lookup

export const WORLD_SUBJECT = "world";
export const documentSubject = (document: string) => `document:${document}`;
export const blockSubject = (document: string, block: string) =>
  `block:${document}/${block}`;

/** Every entry that wrote the record, whether or not a part changed. */
export const recordSubject = (collection: LoggedCollectionName, key: string) =>
  `record:${collection}/${key}`;

export const subjectOf = ({ document, block }: HistoryQuery): string =>
  document === undefined
    ? WORLD_SUBJECT
    : block === undefined
      ? documentSubject(document)
      : blockSubject(document, block);

/** What a change can be looked up by, for one of its entries. */
export function subjectsOf(
  entry: HistoryEntry,
  /** The document an annotation in `records` is about. */
  documentOf: (annotation: string) => string | undefined,
): Set<string> {
  const subjects = new Set<string>();
  // Where the log began is nobody's change; `HistoryReader.starts` has it.
  if (
    entry.kind === "checkout" ||
    (entry.kind === "start" &&
      (entry.reason === "file" || entry.reason === "version"))
  )
    subjects.add(WORLD_SUBJECT);
  for (const record of entry.records) {
    const { collection, key, parts } = record;
    subjects.add(recordSubject(collection, key));
    // Nothing a writer could read or take back, and it holds API keys.
    if (isModelSettings(collection, key)) continue;
    // Saved again as it was: only its time moved, so it isn't worth listing.
    if (parts.length === 0 && record.before !== null && record.after !== null)
      continue;
    subjects.add(WORLD_SUBJECT);
    if (collection === "documents") {
      subjects.add(documentSubject(key));
      for (const { part } of parts)
        if (part.startsWith("block:"))
          subjects.add(blockSubject(key, part.slice("block:".length)));
    } else if (collection === "worldEntries") {
      subjects.add(documentSubject(key));
    } else if (collection === "annotations") {
      const document = documentOf(key);
      if (document !== undefined) subjects.add(documentSubject(document));
    }
  }
  return subjects;
}

/**
 * Whether a list of the world's changes shows a change for this entry: not when
 * it only wrote requests or agent sessions, or saved something as it was.
 */
export const isListed = (entry: HistoryEntry): boolean =>
  subjectsOf(entry, () => undefined).has(WORLD_SUBJECT);

/** The document of an annotation, from it before and after a write. */
export const annotationDocument = (
  before: unknown,
  after: unknown,
): string | undefined =>
  ((after ?? before) as AnnotationRecord | undefined)?.documentId;

// ------------------------------------------------------------------ Versions

/** What the log knows of a version it has met. */
export interface KnownVersion {
  readonly version: string;
  /** What builds that ran Versions on Git kept to see if it had changed. */
  readonly left: string | null;
}

function ordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ordered);
  if (!isObject(value)) return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, ordered(value[key])]),
  );
}

/**
 * A fingerprint of a state, to tell whether a version still is what the log
 * last saw. Made inside a transaction, where `crypto.subtle` can't be awaited;
 * it guards against drift, not against anyone (two 32-bit FNV-1a passes).
 */
export function stateDigest(state: WorldState): string {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (const name of LOGGED_COLLECTIONS) {
    const records = [...keyedRecords(name, state)].sort(([x], [y]) =>
      x < y ? -1 : x > y ? 1 : 0,
    );
    const all = `${name}${text(records.map(([, record]) => ordered(record)))}`;
    for (let i = 0; i < all.length; i++) {
      const code = all.charCodeAt(i);
      a = Math.imul(a ^ code, 0x01000193);
      b = Math.imul(b ^ code, 0x85ebca6b) ^ (b >>> 13);
    }
  }
  return `${(a >>> 0).toString(16)}-${(b >>> 0).toString(16)}`;
}
