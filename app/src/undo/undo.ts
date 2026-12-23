/**
 * Undoes one recorded change, and puts back one older text of it, as a change
 * of its own (docs/rebuild/history.md, "Undoing a change").
 *
 * The whole decision is made against what storage holds, inside the queues
 * every other command waits in, and written there in one batch: nothing can be
 * written between the two. What is in open editors is the caller's to save and
 * hold first (`workspace/workspace.ts`, `outside`).
 *
 * `plan.ts` decides part by part. Here the records are held against each
 * other: something later work uses stays, and so does anything without which
 * the app couldn't read the world.
 */
import {
  err,
  errAsync,
  ok,
  okAsync,
  type Result,
  ResultAsync,
} from "neverthrow";
import {
  PASSAGE_BEATS_KIND,
  PASSAGE_BRANCHES_KIND,
  parseBeatsRecord,
  parseBranchesRecord,
} from "../app/passages-model";
import { canonicalize } from "../content/canonicalize";
import { validateDocument } from "../content/schema";
import { outlineQueue } from "../outline/store";
import {
  type HistoryEntry,
  joinRecord,
  type LoggedCollectionName,
  splitRecord,
} from "../storage/change-log";
import { failure } from "../storage/internal";
import { recordedAs } from "../storage/origin";
import type {
  AnnotationRecord,
  BatchWrite,
  JsonValue,
  StorageAdapter,
  StorageError,
  StoredDocument,
  StoredOutline,
  StoredStoryRecord,
  StoredTimeline,
  StoredTreeRecord,
  WorldEntry,
} from "../storage/types";
import {
  inStoryQueue,
  storyFromRecords,
  storyRecordId,
  storyToRecords,
  storyWrites,
} from "../story/store";
import { type TrashTarget, trashedDocuments } from "../story/trash";
import { hashRecord } from "../sync/state";
import { timelineQueue } from "../time/store";
import { parseTreeRecord } from "../trees/records";
import { treeQueue } from "../trees/store";
import { worldQueue } from "../world/store";
import {
  changedRecords,
  planUndo,
  type RecordName,
  type RecordPlan,
  recordName,
  restoreList,
  type Stayed,
  type StayReason,
  sameRecord,
  type UndoPlan,
} from "./plan";
import { documentOf, ownsDocument, referencesOf } from "./references";

export type UndoError =
  | StorageError
  /** The log has no such change in this version. */
  | { readonly kind: "no_change"; readonly change: string }
  /** The story as it is can't be read, so nothing can be checked against it. */
  | { readonly kind: "invalid_story"; readonly message: string }
  /** The older text can't go back now. */
  | { readonly kind: "refused"; readonly reason: StayReason }
  /**
   * It would write or close documents the caller hasn't saved and held.
   * Nothing was written: hold them all and ask again.
   */
  | { readonly kind: "unheld"; readonly documents: readonly string[] }
  /** The caller's own check (`UndoHooks.beforeCommit`) said no. */
  | { readonly kind: "blocked"; readonly message: string };

/** What an undo wrote, or found it needn't. */
export interface Undone {
  /**
   * - `undone`: all or some of the change was taken back.
   * - `already`: it had been taken back before, so nothing was written.
   * - `nothing`: every part of it has changed since, so nothing was written.
   */
  readonly outcome: "undone" | "already" | "nothing";
  /** The change that took it back; undo that one to have it again. */
  readonly change: string | null;
  readonly stayed: readonly Stayed[];
  readonly written: Written;
}

/** What open editors have to be told (`workspace/workspace.ts`). */
export interface Written {
  /** Each document written, as stored. */
  readonly documents: readonly StoredDocument[];
  /** Annotations written, and the IDs of those removed. */
  readonly annotations: readonly AnnotationRecord[];
  readonly removedAnnotations: readonly string[];
  /** Documents that are gone, or are in Trash now. */
  readonly closed: readonly string[];
  readonly collections: ReadonlySet<LoggedCollectionName>;
  /** The IDs of story records that are gone, or are in Trash now. */
  readonly removedRecords: readonly string[];
}

const NOTHING_WRITTEN: Written = {
  removedRecords: [],
  documents: [],
  annotations: [],
  removedAnnotations: [],
  closed: [],
  collections: new Set(),
};

export interface UndoHooks {
  /** The documents whose editors are saved and held; all of them by default. */
  readonly held?: ReadonlySet<string>;
  /** Asked at the last moment, with no wait between the answer and the write. */
  readonly beforeCommit?: (writes: Written) => Result<void, UndoError>;
  readonly now?: () => number;
  readonly newId?: () => string;
}

// ------------------------------------------------------------------ What happened

/** The change that takes `change` back for the `nth` time. */
const undoId = (change: string, nth: number) => `undo/${nth}/${change}`;

/** Whether a change is taken back now, and by which change. */
export interface UndoState {
  /** The latest change that took it back, whether or not it still is. */
  readonly latest: string | null;
  readonly times: number;
  readonly undone: boolean;
}

/**
 * An undo has an ID made from the change it takes back, so the log itself
 * says what was undone: the last undo of it stands unless that was undone too.
 */
export async function undoState(
  storage: Pick<StorageAdapter, "history">,
  change: string,
): Promise<Result<UndoState, StorageError>> {
  let times = 0;
  for (;;) {
    const next = await storage.history.entries(undoId(change, times + 1));
    if (next.isErr()) return err(next.error);
    if (next.value.length === 0) break;
    times++;
  }
  if (times === 0) return ok({ latest: null, times, undone: false });
  const latest = undoId(change, times);
  const itself = await undoState(storage, latest);
  return itself.map(({ undone }) => ({ latest, times, undone: !undone }));
}

const REPORTS = "undo-reports";

const reportId = async (undo: string) => `${REPORTS}/${await hashRecord(undo)}`;

/** What stayed when `undo` was made, stored with it. */
export function loadStayed(
  storage: Pick<StorageAdapter, "agentRecords">,
  undo: string,
): ResultAsync<readonly Stayed[], StorageError> {
  return ResultAsync.fromSafePromise(reportId(undo)).andThen((id) =>
    storage.agentRecords
      .load(id)
      .map(({ data }) =>
        typeof data === "object" &&
        data !== null &&
        !Array.isArray(data) &&
        Array.isArray(data.stayed)
          ? // This module wrote it, below.
            (data.stayed as unknown as readonly Stayed[])
          : [],
      )
      .orElse((error) =>
        error.kind === "not_found" ? okAsync([]) : errAsync(error),
      ),
  );
}

// ------------------------------------------------------------------ The world

/** What a decision is made against, read in the queue that then writes. */
interface World {
  readonly records: ReadonlyMap<RecordName, unknown>;
  readonly story: ReadonlyMap<string, StoredStoryRecord>;
  readonly trashed: ReadonlySet<string>;
  /** The IDs of the story records in Trash. */
  readonly trash: readonly string[];
  readonly entries: ReadonlyMap<string, WorldEntry>;
  /** Documents an annotation or fact in question is about, by whether they exist. */
  readonly documents: ReadonlySet<string>;
  /** Every annotation of a document the change made. */
  readonly annotations: readonly AnnotationRecord[];
  /** Every record of a tree the change wrote in. */
  readonly trees: readonly StoredTreeRecord[];
}

const absent = <T>(read: ResultAsync<T, StorageError>) =>
  read
    .map((value): T | undefined => value)
    .orElse((error) =>
      error.kind === "not_found"
        ? okAsync<T | undefined, StorageError>(undefined)
        : errAsync(error),
    );

/** Each name's place in its collection. */
interface Place {
  readonly collection: LoggedCollectionName;
  readonly key: string;
  readonly created: boolean;
}

/** Runs `work`, whose awaited `Err`s are thrown as `Halt`. */
class Halt<E> {
  constructor(readonly error: E) {}
}
const take = async <T, E>(read: PromiseLike<Result<T, E>>): Promise<T> => {
  return takeNow(await read);
};
const takeNow = <T, E>(result: Result<T, E>): T => {
  if (result.isErr()) throw new Halt(result.error);
  return result.value;
};
const run = <T>(work: () => Promise<T>): ResultAsync<T, UndoError> =>
  ResultAsync.fromPromise(work(), (cause) =>
    cause instanceof Halt
      ? (cause.error as UndoError)
      : failure({ operation: "save" }, cause),
  );

/** The ID of the record a Trash marker hides; a draft has no record. */
const trashedRecord = (target: TrashTarget) =>
  target.kind === "document"
    ? `document/${target.id}`
    : storyRecordId(target.kind, target.id);

async function readWorld(
  storage: StorageAdapter,
  places: ReadonlyMap<RecordName, Place>,
): Promise<World> {
  const records = new Map<RecordName, unknown>();
  const put = (name: RecordName, record: unknown) => {
    if (record !== undefined) records.set(name, record);
  };
  const story = new Map(
    (await take(storage.storyRecords.list())).map((r) => [r.id, r]),
  );
  const entries = new Map(
    (await take(storage.worldEntries.list())).map((e) => [e.documentId, e]),
  );
  const annotations: AnnotationRecord[] = [];
  const treeIds = new Set<string>();
  const about = new Set<string>();
  for (const [name, { collection, key, created }] of places)
    switch (collection) {
      case "documents":
        put(name, await take(absent(storage.documents.load(key))));
        if (created)
          annotations.push(
            ...(await take(storage.annotations.listForDocument(key))),
          );
        break;
      case "annotations": {
        put(name, await take(absent(storage.annotations.load(key))));
        break;
      }
      case "outlines":
        put(name, await take(absent(storage.outlines.load(key))));
        break;
      case "timelines":
        put(name, await take(absent(storage.timelines.load(key))));
        break;
      case "storyRecords":
        put(name, story.get(key));
        break;
      case "worldEntries":
        put(name, entries.get(key));
        about.add(key);
        break;
      case "treeRecords":
        treeIds.add(key.slice(0, key.indexOf("/")));
        break;
    }
  const trees: StoredTreeRecord[] = [];
  for (const tree of treeIds)
    trees.push(...(await take(storage.treeRecords.listForTree(tree))));
  for (const record of trees) {
    const name = recordName("treeRecords", record.id);
    if (places.has(name)) put(name, record);
  }
  const documents = new Set<string>();
  for (const id of about)
    if ((await take(absent(storage.documents.load(id)))) !== undefined)
      documents.add(id);
  const read = storyFromRecords([...story.values()]);
  if (read.isErr())
    throw new Halt<UndoError>({
      kind: "invalid_story",
      message: read.error.message,
    });
  return {
    records,
    story,
    trashed: trashedDocuments(read.value),
    trash: (read.value.trash ?? []).map(trashedRecord),
    entries,
    documents,
    annotations,
    trees,
  };
}

// ------------------------------------------------------------------ Holding back

type Holds = Map<RecordName, StayReason>;

const plannedOr = (plan: UndoPlan, name: RecordName, held: unknown) => {
  const planned = plan.records.get(name);
  return planned === undefined ? held : planned.next;
};

const changes = (plan: UndoPlan, collection: LoggedCollectionName) =>
  [...plan.records].filter(
    ([, record]) =>
      record.collection === collection && record.next !== record.current,
  );

/** An outline of beats or alternatives that holds none. */
function isEmptyPassages(record: AnnotationRecord): boolean {
  if (record.kind === PASSAGE_BEATS_KIND)
    return parseBeatsRecord(record).match(
      ({ beats }) => beats.length === 0,
      () => false,
    );
  return (
    record.kind === PASSAGE_BRANCHES_KIND &&
    parseBranchesRecord(record).match(
      ({ branches }) => branches.length === 0,
      () => false,
    )
  );
}

function readable({ collection, next }: RecordPlan): boolean {
  if (next === undefined) return true;
  if (collection === "documents")
    return validateDocument((next as StoredDocument).content).isOk();
  if (collection === "treeRecords")
    return parseTreeRecord(next as StoredTreeRecord) !== null;
  if (collection !== "annotations") return true;
  const record = next as AnnotationRecord;
  if (record.kind === PASSAGE_BEATS_KIND)
    return parseBeatsRecord(record).isOk();
  return (
    record.kind !== PASSAGE_BRANCHES_KIND || parseBranchesRecord(record).isOk()
  );
}

/** What `plan` takes away that something left behind uses, and the reverse. */
function uses(plan: UndoPlan, world: World): Holds {
  const holds: Holds = new Map();
  const rows = candidateStory(plan, world);
  for (const row of rows.values()) {
    const name = recordName("storyRecords", row.id);
    const old = world.story.get(row.id);
    const had = old && old !== row ? referencesOf(old) : null;
    for (const id of referencesOf(row)) {
      if (rows.has(id)) continue;
      if (world.story.has(id))
        holds.set(recordName("storyRecords", id), "needed");
      else if (old !== row && !had?.has(id)) holds.set(name, "missing");
    }
  }
  for (const [
    name,
    { collection, key, created, current, next },
  ] of plan.records) {
    if (collection !== "documents" || current === undefined) continue;
    if (next === undefined) {
      const used =
        [...rows.values()].some((row) => documentOf(row) === key) ||
        plannedOr(
          plan,
          recordName("worldEntries", key),
          world.entries.get(key),
        ) !== undefined ||
        world.annotations.some((record) => {
          if (record.documentId !== key) return false;
          const left = plannedOr(
            plan,
            recordName("annotations", record.id),
            record,
          );
          return (
            left !== undefined && !isEmptyPassages(left as AnnotationRecord)
          );
        });
      if (used) holds.set(name, "needed");
    } else if (created)
      // Writing that stays keeps the scene or article it belongs to.
      for (const row of world.story.values())
        if (!rows.has(row.id) && ownsDocument(row, key))
          holds.set(recordName("storyRecords", row.id), "needed");
  }
  for (const [name, { key }] of changes(plan, "worldEntries")) {
    const document = plan.records.get(recordName("documents", key));
    const there = document
      ? document.next !== undefined
      : world.documents.has(key);
    if (!there && plan.records.get(name)?.next !== undefined)
      holds.set(name, "missing");
  }
  if (world.trees.length > 0) {
    const left = [
      ...world.trees.filter(
        ({ id }) => !plan.records.has(recordName("treeRecords", id)),
      ),
      ...[...plan.records.values()].flatMap(({ collection, next }) =>
        collection === "treeRecords" && next !== undefined
          ? [next as StoredTreeRecord]
          : [],
      ),
    ];
    for (const [name, { key, next }] of changes(plan, "treeRecords")) {
      if (next !== undefined) continue;
      const tree = key.slice(0, key.indexOf("/"));
      const node = /^[^/]*\/node\/(.*)$/.exec(key)?.[1];
      const used = left.some((record) => {
        if (record.treeId !== tree) return false;
        if (key === `${tree}/tree`) return true;
        if (node === undefined) return false;
        const read = parseTreeRecord(record);
        return (
          (read?.kind === "node" && read.data.parent === node) ||
          ((read?.kind === "label" || read?.kind === "pruned") &&
            read.node === node)
        );
      });
      if (used) holds.set(name, "needed");
    }
  }
  return holds;
}

type Row = Pick<StoredStoryRecord, "id" | "kind" | "data">;

function candidateStory(
  plan: UndoPlan,
  world: World,
  only?: ReadonlySet<RecordName>,
): Map<string, Row> {
  const rows = new Map<string, Row>(world.story);
  for (const [name, { collection, key, current, next }] of plan.records) {
    if (collection !== "storyRecords" || next === current) continue;
    if (only && !only.has(name)) continue;
    if (next === undefined) rows.delete(key);
    else rows.set(key, next as StoredStoryRecord);
  }
  return rows;
}

const readStory = (rows: ReadonlyMap<string, Row>) =>
  storyFromRecords([...rows.values()]);

/** Whether the app can read and save the story `rows` make. */
const storyHolds = (rows: ReadonlyMap<string, Row>) =>
  readStory(rows).andThen(storyToRecords).isOk();

/** The story records whose undo the story couldn't be read with. */
function unreadable(plan: UndoPlan, world: World): Holds {
  const names = changes(plan, "storyRecords").map(([name]) => name);
  if (names.length === 0 || storyHolds(candidateStory(plan, world)))
    return new Map();
  const taken = new Set<RecordName>();
  /** Takes in all of `group` it can, by halves, so most cost one check. */
  const add = (group: readonly RecordName[]): RecordName[] => {
    if (group.length === 0) return [];
    const all = new Set([...taken, ...group]);
    if (storyHolds(candidateStory(plan, world, all))) {
      for (const name of group) taken.add(name);
      return [];
    }
    if (group.length === 1) return [...group];
    const half = Math.ceil(group.length / 2);
    return [...add(group.slice(0, half)), ...add(group.slice(half))];
  };
  let left = add(names);
  // One that only reads together with another can go in once that one has.
  for (let before = Infinity; left.length < before; ) {
    before = left.length;
    left = add(left);
  }
  return new Map(left.map((name) => [name, "unreadable"] as const));
}

/** Records to leave as they are, for this plan to be one the app can read. */
function holdBack(plan: UndoPlan, world: World): Holds {
  const broken: Holds = new Map();
  for (const [name, record] of plan.records)
    if (record.next !== record.current && !readable(record))
      broken.set(name, "unreadable");
  if (broken.size > 0) return broken;
  const used = uses(plan, world);
  if (used.size > 0) return used;
  const unread = unreadable(plan, world);
  if (unread.size > 0) return unread;
  const story = readStory(candidateStory(plan, world));
  if (story.isErr()) return new Map();
  const trashed = trashedDocuments(story.value);
  const hidden: Holds = new Map();
  for (const [name, { collection, key, next, current }] of plan.records) {
    if (next === current || next === undefined) continue;
    const document =
      collection === "documents"
        ? key
        : collection === "annotations"
          ? (next as AnnotationRecord).documentId
          : null;
    if (document !== null && trashed.has(document)) hidden.set(name, "trashed");
  }
  return hidden;
}

// ------------------------------------------------------------------ Writing

const recordWrites: {
  readonly [Name in LoggedCollectionName]?: {
    save(record: unknown): BatchWrite;
    remove(id: string): BatchWrite;
  };
} = {
  // Each record is what `joinRecord` or storage gave, so it has its type.
  documents: {
    save: (record) => ({
      kind: "saveDocument",
      record: record as StoredDocument,
    }),
    remove: (id) => ({ kind: "deleteDocument", id }),
  },
  annotations: {
    save: (record) => ({
      kind: "saveAnnotation",
      record: record as AnnotationRecord,
    }),
    remove: (id) => ({ kind: "deleteAnnotation", id }),
  },
  worldEntries: {
    save: (record) => ({
      kind: "saveWorldEntry",
      record: record as WorldEntry,
    }),
    remove: (id) => ({ kind: "deleteWorldEntry", id }),
  },
  outlines: {
    save: (record) => ({
      kind: "saveOutline",
      record: record as StoredOutline,
    }),
    remove: (id) => ({ kind: "deleteOutline", id }),
  },
  timelines: {
    save: (record) => ({
      kind: "saveTimeline",
      record: record as StoredTimeline,
    }),
    remove: (id) => ({ kind: "deleteTimeline", id }),
  },
  treeRecords: {
    save: (record) => ({
      kind: "saveTreeRecord",
      record: record as StoredTreeRecord,
    }),
    remove: (id) => ({ kind: "deleteTreeRecord", id }),
  },
};

async function writesOf(
  plan: UndoPlan,
  world: World,
  now: number,
): Promise<{ readonly writes: BatchWrite[]; readonly written: Written }> {
  const writes: BatchWrite[] = [];
  const documents: StoredDocument[] = [];
  const annotations: AnnotationRecord[] = [];
  const removedAnnotations: string[] = [];
  const closed = new Set<string>();
  const collections = new Set<LoggedCollectionName>();
  const removedRecords: string[] = [];
  for (const { collection, key, current, next } of plan.records.values()) {
    if (next === current) continue;
    collections.add(collection);
    const kinds = recordWrites[collection];
    if (kinds === undefined) continue;
    writes.push(next === undefined ? kinds.remove(key) : kinds.save(next));
    if (collection === "documents") {
      if (next === undefined) closed.add(key);
      else documents.push(next as StoredDocument);
    } else if (collection === "annotations") {
      if (next === undefined) removedAnnotations.push(key);
      else annotations.push(next as AnnotationRecord);
    }
  }
  // What an open document kept about itself goes with it, if it says nothing.
  for (const record of world.annotations)
    if (
      closed.has(record.documentId) &&
      !plan.records.has(recordName("annotations", record.id))
    )
      writes.push({ kind: "deleteAnnotation", id: record.id });
  if (changes(plan, "storyRecords").length > 0) {
    const candidate = candidateStory(plan, world);
    const story = takeNow(readStory(candidate));
    for (const id of world.story.keys())
      if (!candidate.has(id)) removedRecords.push(id);
    const before = new Set(world.trash);
    for (const target of story.trash ?? [])
      if (!before.has(trashedRecord(target)))
        removedRecords.push(trashedRecord(target));
    const rows = takeNow(storyToRecords(story));
    writes.push(...(await storyWrites([...world.story.values()], rows, now)));
    for (const id of trashedDocuments(story))
      if (!world.trashed.has(id)) closed.add(id);
  }
  return {
    writes,
    written: {
      documents,
      annotations,
      removedAnnotations,
      closed: [...closed],
      collections,
      removedRecords,
    },
  };
}

/** The documents a write reaches, whose open editors have to be held. */
export const reached = ({ documents, annotations, closed }: Written) =>
  new Set([
    ...documents.map(({ id }) => id),
    ...annotations.map(({ documentId }) => documentId),
    ...closed,
  ]);

/** Lets the hooks refuse; resolves with nothing written if they do. */
function permit(written: Written, hooks: UndoHooks): void {
  const { held } = hooks;
  const missing =
    held === undefined
      ? []
      : [...reached(written)].filter((id) => !held.has(id));
  if (missing.length > 0)
    throw new Halt<UndoError>({ kind: "unheld", documents: missing });
  const answer = hooks.beforeCommit?.(written);
  if (answer?.isErr()) throw new Halt(answer.error);
}

/** Runs `attempt` in the queue of every store whose records may change. */
function inQueues<T>(
  storage: StorageAdapter,
  collections: ReadonlySet<LoggedCollectionName>,
  attempt: (current: StorageAdapter) => ResultAsync<T, UndoError>,
): ResultAsync<T, UndoError> {
  const onThrow = (cause: unknown) => failure({ operation: "save" }, cause);
  // The story's is innermost, since a fact command saves a document in it.
  const queues = [
    ["treeRecords", treeQueue],
    ["outlines", outlineQueue],
    ["timelines", timelineQueue],
    ["worldEntries", worldQueue],
  ] as const;
  return queues.reduceRight<() => ResultAsync<T, UndoError>>(
    (inner, [collection, queue]) =>
      collections.has(collection)
        ? () => queue(storage, inner, onThrow)
        : inner,
    () => inStoryQueue<T, UndoError>(storage, attempt),
  )();
}

const placesOf = (entries: readonly HistoryEntry[]) =>
  new Map(
    [...changedRecords(entries)].map(([name, records]) => {
      const [first] = records;
      return [
        name,
        {
          collection: first?.collection as LoggedCollectionName,
          key: first?.key as string,
          created: first?.before === null,
        } satisfies Place,
      ] as const;
    }),
  );

/** A segment nobody is writing into, and a document with a line to write on. */
function settled(plan: UndoPlan, blankId: string): UndoPlan {
  const records = new Map(plan.records);
  for (const [name, record] of records) {
    if (record.collection !== "documents" || record.next === undefined)
      continue;
    if (record.next === record.current) continue;
    const document = record.next as StoredDocument;
    if (!Array.isArray(document.content)) continue;
    const content = document.content.map((block) =>
      typeof block === "object" &&
      block !== null &&
      !Array.isArray(block) &&
      block.status === "generating"
        ? { ...block, status: "ready" }
        : block,
    );
    if (content.length === 0)
      content.push({ type: "p", id: blankId, children: [{ text: "" }] });
    const next = {
      ...document,
      content: canonicalize(content) as JsonValue,
    };
    records.set(name, {
      ...record,
      next: sameRecord("documents", record.current, next)
        ? record.current
        : next,
    });
  }
  return { ...plan, records };
}

/**
 * The documents a change wrote in, whose open editors have to be saved and
 * held before it is undone. Undoing may reach more (`UndoError`, `unheld`).
 */
export function documentsOf(
  storage: Pick<StorageAdapter, "history" | "annotations">,
  change: string,
): ResultAsync<ReadonlySet<string>, UndoError> {
  return run(async () => {
    const entries = await take(storage.history.entries(change));
    const found = new Set<string>();
    for (const { collection, key } of placesOf(entries).values())
      if (collection === "documents") found.add(key);
      else if (collection === "annotations") {
        const record = await take(absent(storage.annotations.load(key)));
        const document = record?.documentId ?? documentIn(entries, key);
        if (document !== undefined) found.add(document);
      }
    return found;
  });
}

/** The document an annotation that is gone was about. */
function documentIn(entries: readonly HistoryEntry[], key: string) {
  for (const { records } of entries)
    for (const record of records)
      if (record.collection === "annotations" && record.key === key)
        for (const { part, before, after } of record.parts)
          if (part === "field:documentId") return String(before ?? after);
  return undefined;
}

/**
 * Takes `change` back. Undoing the change that did that brings it again.
 * Nothing is ever removed from the log.
 */
export function undoChange(
  storage: StorageAdapter,
  change: string,
  hooks: UndoHooks = {},
): ResultAsync<Undone, UndoError> {
  const now = hooks.now?.() ?? Date.now();
  const blankId = (hooks.newId ?? defaultId)();
  /** What this call wrote, should storage lose the answer. */
  let tried: Undone | null = null;
  const attempt = (current: StorageAdapter) =>
    run(async (): Promise<Undone> => {
      if (tried?.change) {
        const saved = await take(current.history.entries(tried.change));
        if (saved.length > 0) return tried;
      }
      const entries = await take(current.history.entries(change));
      if (entries.length === 0)
        throw new Halt<UndoError>({ kind: "no_change", change });
      const { undone, latest, times } = await take(undoState(current, change));
      if (undone)
        return {
          outcome: "already",
          change: latest,
          stayed: await take(loadStayed(current, latest as string)),
          written: NOTHING_WRITTEN,
        };
      const world = await readWorld(current, placesOf(entries));
      const keep: Holds = new Map();
      let plan: UndoPlan;
      for (;;) {
        plan = settled(planUndo(entries, world.records, now, keep), blankId);
        const holds = [...holdBack(plan, world)].filter(
          ([name]) => !keep.has(name),
        );
        if (holds.length === 0) break;
        for (const [name, reason] of holds) keep.set(name, reason);
      }
      const { stayed } = plan;
      const { writes, written } = await writesOf(plan, world, now);
      if (writes.length === 0)
        return { outcome: "nothing", change: null, stayed, written };
      const undo = undoId(change, times + 1);
      if (stayed.length > 0)
        writes.push({
          kind: "saveAgentRecord",
          record: {
            id: await reportId(undo),
            sessionId: REPORTS,
            kind: "undo-report",
            data: JSON.parse(JSON.stringify({ undo, change, stayed })),
            updatedAt: now,
          },
        });
      permit(written, hooks);
      tried = { outcome: "undone", change: undo, stayed, written };
      await take(
        recordedAs(current, {
          who: "writer",
          label: "undoChange",
          change: undo,
          why: { undoes: change },
        }).batch(writes),
      );
      return tried;
    });
  return ResultAsync.fromPromise(
    Promise.resolve(storage.history.entries(change)),
    (cause) => failure({ operation: "list" }, cause),
  )
    .andThen((entries) => entries)
    .mapErr((error): UndoError => error)
    .andThen((entries) =>
      inQueues(
        storage,
        new Set([...placesOf(entries).values()].map((p) => p.collection)),
        attempt,
      ),
    );
}

const defaultId = () => crypto.randomUUID();

// ------------------------------------------------------------------ Putting back

/** Whether an older text can be put back by itself, given its record now. */
export function canPutBack(stay: Stayed, current: unknown): boolean {
  const { collection, part, older } = stay;
  if (older === null) return false;
  if (part === null) return true;
  if (current === undefined) return false;
  if (splitRecord(collection, current).has(part)) return true;
  return part.startsWith("block:") || part.startsWith("data:");
}

/**
 * Puts one older text back over what is there now, as a change of its own:
 * the writer saw both and chose. `change` is the change that had replaced it.
 */
export function putBack(
  storage: StorageAdapter,
  change: string,
  stay: Stayed,
  hooks: UndoHooks = {},
): ResultAsync<Undone, UndoError> {
  const now = hooks.now?.() ?? Date.now();
  const id = (hooks.newId ?? defaultId)();
  const { collection, key, part, older } = stay;
  const name = recordName(collection, key);
  let tried: Undone | null = null;
  const attempt = (current: StorageAdapter) =>
    run(async (): Promise<Undone> => {
      if (tried && (await take(current.history.entries(id))).length > 0)
        return tried;
      const world = await readWorld(
        current,
        new Map([[name, { collection, key, created: false }]]),
      );
      const held = world.records.get(name);
      if (older === null || !canPutBack(stay, held))
        throw new Halt<UndoError>({ kind: "refused", reason: "removed" });
      const parts = new Map(splitRecord(collection, held));
      if (part === null) {
        parts.clear();
        for (const [field, value] of Object.entries(older))
          parts.set(field, value as JsonValue);
      } else {
        if (part.startsWith("block:") && !parts.has(part)) {
          const block = part.slice("block:".length);
          const order = await orderAround(current, change, key, block);
          parts.set(
            "order",
            restoreList(
              (parts.get("order") as string[] | undefined) ?? [],
              order,
              order,
              new Set(),
              new Set([block]),
            ).items,
          );
        }
        parts.set(part, older);
      }
      const plan = settled(
        {
          records: new Map([
            [
              name,
              {
                collection,
                key,
                created: false,
                current: held,
                next: joinRecord(collection, key, now, parts),
              },
            ],
          ]),
          stayed: [],
        },
        id,
      );
      const [refused] = holdBack(plan, world).values();
      if (refused !== undefined)
        throw new Halt<UndoError>({ kind: "refused", reason: refused });
      const { writes, written } = await writesOf(plan, world, now);
      if (writes.length === 0)
        return { outcome: "already", change: null, stayed: [], written };
      permit(written, hooks);
      tried = { outcome: "undone", change: id, stayed: [], written };
      await take(
        recordedAs(current, {
          who: "writer",
          label: "putBack",
          change: id,
        }).batch(writes),
      );
      return tried;
    });
  return inQueues(storage, new Set([collection]), attempt);
}

/** A document's blocks as they stood when it last held `block`. */
async function orderAround(
  storage: StorageAdapter,
  change: string,
  document: string,
  block: string,
): Promise<string[]> {
  const entries = await take(storage.history.entries(change));
  for (const { records } of entries)
    for (const record of records) {
      if (record.collection !== "documents" || record.key !== document)
        continue;
      for (const { part, before, after } of record.parts)
        if (part === "order")
          for (const side of [before, after])
            if (Array.isArray(side) && side.includes(block))
              return side.map(String);
    }
  const [first] = entries;
  if (first === undefined) return [];
  const then = await take(
    storage.history.recordAt(first, "documents", document),
  );
  const order = splitRecord("documents", then).get("order");
  return Array.isArray(order) ? order.map(String) : [];
}
