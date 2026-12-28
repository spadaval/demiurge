/**
 * Undoes one recorded change, puts back one older text of it, or takes a
 * document or a paragraph back to a moment, as a change of its own
 * (docs/rebuild/history.md, "Undoing a change" and "A document's history").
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
  beatsAnnotationId,
  branchesAnnotationId,
  PASSAGE_BEATS_KIND,
  PASSAGE_BRANCHES_KIND,
  parseBeatsRecord,
  parseBranchesRecord,
} from "../app/passages-model";
import { canonicalize } from "../content/canonicalize";
import { validateDocument } from "../content/schema";
import { outlineQueue } from "../outline/store";
import { hashRecord } from "../storage/canonical";
import {
  type EntryRef,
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
import { rootOf } from "../storage/versions";
import {
  inStoryQueue,
  storyFromRecords,
  storyRecordId,
  storyToRecords,
  storyWrites,
} from "../story/store";
import { parseBeat } from "../story/story";
import { type TrashTarget, trashedDocuments } from "../story/trash";
import {
  type Ended,
  isConflictKey,
  type ListedText,
  listedKey,
  readConflict,
  sameText,
} from "../sync/combine/conflicts";
import { placeOf as unitPlace } from "../sync/combine/merge";
import { type Held, nameOf, type World as Parted } from "../sync/combine/world";
import { talkQueue } from "../talk/records";
import { timelineQueue } from "../time/store";
import { parseTreeRecord } from "../trees/records";
import { treeQueue } from "../trees/store";
import { worldQueue } from "../world/store";
import {
  doubtBases,
  type Reach,
  type ReachingLabel,
  reachOfRestore,
  reachOfUndo,
} from "./bases";
import {
  beatsAt,
  documentsOfBeats,
  type Keepers,
  loadKeepers,
  moveBeats,
  sceneOfBeatKey,
  withBeatRows,
} from "./beats";
import { idsIn, missingIn, type PartMap, readingsBack } from "./passages";
import {
  changedRecords,
  isListPart,
  olderOrder,
  planUndo,
  type RecordName,
  type RecordPlan,
  recordName,
  restoreList,
  type Stayed,
  type StayedPart,
  type StayReason,
  samePart,
  sameRecord,
  type UndoPlan,
  undoable,
  withOlder,
} from "./plan";
import { documentOf, namesOf, ownsDocument, referencesOf } from "./references";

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
  /** Documents whose beats, which are the story's, may have changed. */
  readonly beatsOf: readonly string[];
  readonly collections: ReadonlySet<LoggedCollectionName>;
  /** The IDs of story records that are gone, or are in Trash now. */
  readonly removedRecords: readonly string[];
}

export const NOTHING_WRITTEN: Written = {
  removedRecords: [],
  documents: [],
  annotations: [],
  removedAnnotations: [],
  closed: [],
  beatsOf: [],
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

/** Names a change that takes the whole world to a moment (`world.ts`). */
export const wholeId = (id: string) => `world/${id}`;
/**
 * Whether a change is one of those, or was brought from another version, or is
 * the undoing of one. Each may have written in Trash.
 */
export const isWhole = (change: string) =>
  /^(world|brought)\//.test(rootOf(change));

export { rootOf };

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

/** What an undo keeps about itself: names in the log, never its contents. */
interface UndoReport {
  readonly undo: string;
  readonly change: string;
  readonly stayed: readonly StayedPart[];
}

const reportId = async (undo: string) => `${REPORTS}/${await hashRecord(undo)}`;

/**
 * What stayed when `undo` was made. Which parts, and why, is stored with it.
 * What they said is read from the log.
 */
export function loadStayed(
  storage: Pick<
    StorageAdapter,
    "agentRecords" | "annotations" | "history" | "storyRecords"
  >,
  undo: string,
): ResultAsync<readonly Stayed[], StorageError> {
  return ResultAsync.fromSafePromise(reportId(undo))
    .andThen((id) => storage.agentRecords.load(id))
    .andThen(({ data }) => {
      // `undoChange` wrote it.
      const report = data as unknown as UndoReport;
      return storage.history
        .entries(report.change)
        .andThen((entries) =>
          storage.storyRecords
            .list()
            .andThen((rows) =>
              readKeepers(storage, entries).map((keepers): readonly Stayed[] =>
                withOlder(entries, report.stayed, rows, keepers),
              ),
            ),
        );
    })
    .orElse((error) =>
      error.kind === "not_found" ? okAsync([]) : errAsync(error),
    );
}

/** The annotations that `entries` have beats in, as they are stored now. */
export const readKeepers = (
  storage: Pick<StorageAdapter, "annotations">,
  entries: readonly HistoryEntry[],
): ResultAsync<Keepers, StorageError> =>
  new ResultAsync(
    (async () => {
      try {
        return ok(
          await loadKeepers(entries, async (id) =>
            take(absent(storage.annotations.load(id))),
          ),
        );
      } catch (cause) {
        if (cause instanceof Halt) return err(cause.error as StorageError);
        throw cause;
      }
    })(),
  );

// ------------------------------------------------------------------ The world

/** What a decision is made against, read in the queue that then writes. */
export interface World {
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
  /** Where the change is of beats, what moving them out of annotations took. */
  readonly beats?: {
    /** The story's records as stored, before `story` had them all. */
    readonly stored: ReadonlyMap<string, StoredStoryRecord>;
    /** The annotations that held some, without them. */
    readonly emptied: readonly AnnotationRecord[];
    /** Each scene's annotation with the paragraphs of its beats, by document. */
    readonly anchors: ReadonlyMap<string, AnnotationRecord>;
  };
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
export class Halt<E> {
  constructor(readonly error: E) {}
}
export const take = async <T, E>(
  read: PromiseLike<Result<T, E>>,
): Promise<T> => {
  return takeNow(await read);
};
export const takeNow = <T, E>(result: Result<T, E>): T => {
  if (result.isErr()) throw new Halt(result.error);
  return result.value;
};
export const run = <T>(work: () => Promise<T>): ResultAsync<T, UndoError> =>
  ResultAsync.fromPromise(work(), (cause) =>
    cause instanceof Halt
      ? (cause.error as UndoError)
      : failure({ operation: "save" }, cause),
  );

/** The ID of the record a Trash marker hides; a draft has no record. */
export const trashedRecord = (target: TrashTarget) =>
  target.kind === "document"
    ? `document/${target.id}`
    : storyRecordId(target.kind, target.id);

/**
 * The world for a change of these scenes' beats. Any that are still in an
 * annotation are moved into the story, for the write to save with the rest.
 */
async function withBeats(
  storage: StorageAdapter,
  world: World,
  scenes: ReadonlySet<string>,
  now: number,
): Promise<World> {
  if (scenes.size === 0) return world;
  const kept = (await take(storage.annotations.list())).filter(
    ({ kind }) => kind === PASSAGE_BEATS_KIND,
  );
  const { story, emptied } = moveBeats(world.story, kept, scenes, now);
  const records = new Map(world.records);
  for (const row of story.values()) {
    const name = recordName("storyRecords", row.id);
    const scene = sceneOfBeatKey(row.id);
    if (records.has(name) || (scene !== null && scenes.has(scene)))
      records.set(name, row);
  }
  for (const record of emptied) {
    const name = recordName("annotations", record.id);
    if (records.has(name)) records.set(name, record);
  }
  const anchors = new Map(
    [...kept, ...emptied].map((record) => [record.documentId, record]),
  );
  const beats = { stored: world.story, emptied, anchors };
  return { ...world, records, story, beats };
}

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
            // A conflict listed for a document is no use of it.
            ...(await take(storage.annotations.listForDocument(key))).filter(
              ({ id }) => undoable("annotations", id),
            ),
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
      // Where the beats are records, it is the paragraphs on them that count.
      ({ beats, anchors }) =>
        beats.length === 0 &&
        Object.values(anchors).every((beat) => beat === null),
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

export function readable({ collection, next }: RecordPlan): boolean {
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
  const left = new Set([...rows.values()].flatMap(namesOf));
  /** Each name there is now, by the record that has it. */
  const owners = new Map(
    [...world.story.values()].flatMap((row) =>
      namesOf(row).map((name) => [name, row.id] as const),
    ),
  );
  const named = new Set<string>();
  for (const row of rows.values()) {
    const name = recordName("storyRecords", row.id);
    const old = world.story.get(row.id);
    const had = old && old !== row ? referencesOf(old).records : null;
    const { records, documents } = referencesOf(row);
    for (const id of documents) named.add(id);
    for (const id of records) {
      if (left.has(id)) continue;
      const owner = owners.get(id);
      if (owner !== undefined)
        holds.set(recordName("storyRecords", owner), "needed");
      else if (old !== row && !had?.has(id)) holds.set(name, "missing");
    }
  }
  for (const [name, { collection, key, current, next }] of plan.records) {
    if (collection !== "storyRecords" || !current || next !== undefined)
      continue;
    const beat = world.story.get(key);
    const data = beat?.kind === "beat" ? parseBeat(beat.data) : null;
    if (!data?.isOk()) continue;
    // A paragraph was put on it since.
    const scene = world.story.get(storyRecordId("scene", data.value.sceneId));
    const held = scene && world.beats?.anchors.get(documentOf(scene) ?? "");
    const left =
      held && plannedOr(plan, recordName("annotations", held.id), held);
    const isOn = [...splitRecord("annotations", left)].some(
      ([part, on]) => part.startsWith("anchor:") && on === data.value.id,
    );
    if (isOn) holds.set(name, "needed");
  }
  for (const [
    name,
    { collection, key, created, current, next },
  ] of plan.records) {
    if (collection !== "documents" || current === undefined) continue;
    if (next === undefined) {
      const used =
        named.has(key) ||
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
    const gone = plan.records.get(name)?.next === undefined;
    if (gone && named.has(key)) holds.set(name, "needed");
    else if (!gone && !there) holds.set(name, "missing");
  }
  if (world.trees.length > 0) {
    const pieces = [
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
      const used = pieces.some((record) => {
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

/**
 * Keeps the link to a text the change made, where the text stays and its
 * article or scene does too, since a text nothing links can't be found. The
 * notes the text was made of (`story/article-text.ts`) stay cleared with it:
 * the text says them now. Whether it kept anything it hadn't yet.
 */
function holdLinks(
  plan: UndoPlan,
  world: World,
  entries: readonly HistoryEntry[],
  needed: Map<RecordName, Set<string>>,
): boolean {
  const rows = candidateStory(plan, world);
  const changed = changedRecords(entries);
  let more = false;
  for (const { collection, key, created, next } of plan.records.values()) {
    if (collection !== "documents" || !created || next === undefined) continue;
    for (const row of world.story.values()) {
      const left = rows.get(row.id);
      if (!left || !ownsDocument(row, key) || ownsDocument(left, key)) continue;
      const name = recordName("storyRecords", row.id);
      if (needed.has(name)) continue;
      const cleared = changed
        .get(name)
        ?.flatMap(({ parts }) => parts)
        .filter(({ part }) => part === "data:notes")
        .at(-1);
      needed.set(
        name,
        new Set([
          "data:documentId",
          ...(cleared?.after === "" ? ["data:notes"] : []),
        ]),
      );
      more = true;
    }
  }
  return more;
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

/**
 * The plan without the paragraphs it would put back on a beat that isn't
 * there once it is done. Each stays on what it is on, and is listed so.
 */
function withoutLostBeats(plan: UndoPlan, world: World, now: number): UndoPlan {
  const records = new Map(plan.records);
  const stayed = [...plan.stayed];
  let story: ReadonlyMap<string, Row> | undefined;
  for (const [name, record] of plan.records) {
    const { collection, key, current, next } = record;
    if (collection !== "annotations" || next === undefined || next === current)
      continue;
    if ((next as AnnotationRecord).kind !== PASSAGE_BEATS_KIND) continue;
    story ??= candidateStory(plan, world);
    const { documentId } = next as AnnotationRecord;
    const there = beatsAt(documentId, story.values(), next);
    const was = splitRecord(collection, current);
    const parts = new Map(splitRecord(collection, next));
    let lost = false;
    for (const [part, beat] of [...parts]) {
      if (!part.startsWith("anchor:") || samePart(was.get(part), beat))
        continue;
      if (typeof beat !== "string" || there.has(beat)) continue;
      const held = was.get(part);
      if (held === undefined) parts.delete(part);
      else parts.set(part, held);
      stayed.push({ collection, key, part, reason: "missing", older: beat });
      lost = true;
    }
    if (!lost) continue;
    const changed = joinRecord(collection, key, now, parts);
    records.set(name, {
      ...record,
      next: sameRecord(collection, current, changed) ? current : changed,
    });
  }
  return { records, stayed };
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

/**
 * Records to leave as they are, for this plan to be one the app can read.
 * `whole` is for a change that took the whole world to a moment, Trash and
 * all: writing in Trash goes back with the rest.
 */
function holdBack(plan: UndoPlan, world: World, whole = false): Holds {
  const broken: Holds = new Map();
  for (const [name, record] of plan.records)
    if (record.next !== record.current && !readable(record))
      broken.set(name, "unreadable");
  if (broken.size > 0) return broken;
  const used = uses(plan, world);
  if (used.size > 0) return used;
  const unread = unreadable(plan, world);
  if (unread.size > 0) return unread;
  if (whole) return new Map();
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

/** One document's text and passages, around the change that is taken back. */
interface Passages {
  readonly text: { readonly name: RecordName; readonly now: unknown };
  readonly branches: { readonly name: RecordName; readonly now: unknown };
  /** What passages named that wasn't in the text, now and before the change. */
  readonly missing: ReadonlySet<string>;
}

/** Each passage and block once: another passage may miss the same block. */
const named = (missing: ReadonlyMap<string, readonly string[]>) =>
  [...missing].flatMap(([branch, ids]) => ids.map((id) => `${branch}/${id}`));

/** The passages of every document whose text or passages the change wrote. */
async function readPassages(
  storage: StorageAdapter,
  entries: readonly HistoryEntry[],
  world: World,
): Promise<readonly Passages[]> {
  const documents = new Set(
    [...changedRecords(entries).values()].flatMap(([first]) => {
      if (first?.collection === "documents") return [first.key];
      if (first?.collection !== "annotations") return [];
      const name = recordName("annotations", first.key);
      const record = world.records.get(name) as AnnotationRecord | undefined;
      const id = record?.documentId ?? documentIn(entries, first.key);
      return id !== undefined && first.key === branchesAnnotationId(id)
        ? [id]
        : [];
    }),
  );
  const found: Passages[] = [];
  for (const id of documents) {
    const key = branchesAnnotationId(id);
    const text = await take(absent(storage.documents.load(id)));
    const branches = await take(absent(storage.annotations.load(key)));
    const before = async (
      collection: "documents" | "annotations",
      of: string,
    ) =>
      joinRecord(
        collection,
        of,
        0,
        await partsBeforeChange(storage, entries, collection, of),
      );
    found.push({
      text: { name: recordName("documents", id), now: text },
      branches: { name: recordName("annotations", key), now: branches },
      missing: new Set([
        ...named(missingIn(branches, text)),
        ...named(
          missingIn(
            await before("annotations", key),
            await before("documents", id),
          ),
        ),
      ]),
    });
  }
  return found;
}

/** What a record said right before a change, by its parts. */
async function partsBeforeChange(
  storage: StorageAdapter,
  entries: readonly HistoryEntry[],
  collection: "documents" | "annotations",
  key: string,
): Promise<PartMap> {
  const [first] = entries;
  if (!first) return new Map();
  const parts = new Map(
    splitRecord(
      collection,
      await take(storage.history.recordAt(first, collection, key)),
    ),
  );
  for (const record of first.records)
    if (record.collection === collection && record.key === key)
      for (const { part, before } of record.parts)
        if (before === undefined) parts.delete(part);
        else parts.set(part, before);
  return parts;
}

/**
 * Holds back what would leave a passage naming text that isn't there: the
 * text stays while a passage made of it since does, and a passage whose text
 * is gone isn't put back. What was so already is left so. Whether it held
 * anything that it hadn't yet.
 */
function holdPassages(
  plan: UndoPlan,
  passages: readonly Passages[],
  keep: Holds,
  used: Map<RecordName, Set<string>>,
): boolean {
  let more = false;
  for (const { text, branches, missing } of passages) {
    const next = plannedOr(plan, text.name, text.now);
    const left = plannedOr(plan, branches.name, branches.now);
    if (next === undefined || left === undefined) continue;
    const there = new Set(idsIn(splitRecord("documents", text.now), "order"));
    for (const each of named(missingIn(left, next))) {
      if (missing.has(each)) continue;
      const id = each.slice(each.indexOf("/") + 1);
      const held = used.get(text.name) ?? new Set();
      if (there.has(id) && !held.has(id)) {
        used.set(text.name, held.add(id));
        more = true;
      } else if (!there.has(id) && !keep.has(branches.name)) {
        keep.set(branches.name, "missing");
        more = true;
      }
    }
  }
  return more;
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

export async function writesOf(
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
  // Beats leave an annotation only together with the change that is of them.
  const emptied =
    writes.length > 0 || changes(plan, "storyRecords").length > 0
      ? (world.beats?.emptied ?? [])
      : [];
  for (const record of emptied) {
    const name = recordName("annotations", record.id);
    const planned = plan.records.get(name);
    if (planned && planned.next !== planned.current) continue;
    writes.push({ kind: "saveAnnotation", record });
    annotations.push(record);
    collections.add("annotations");
  }
  const beatsOf = new Set<string>();
  const changedStory = changes(plan, "storyRecords");
  if (changedStory.length > 0 || emptied.length > 0) {
    const candidate = candidateStory(plan, world);
    const story = takeNow(readStory(candidate));
    for (const id of world.story.keys())
      if (!candidate.has(id)) removedRecords.push(id);
    const before = new Set(world.trash);
    for (const target of story.trash ?? [])
      if (!before.has(trashedRecord(target)))
        removedRecords.push(trashedRecord(target));
    const rows = takeNow(storyToRecords(story));
    const stored = world.beats?.stored ?? world.story;
    writes.push(...(await storyWrites([...stored.values()], rows, now)));
    for (const id of trashedDocuments(story))
      if (!world.trashed.has(id)) closed.add(id);
    for (const id of documentsOfBeats(world.story, candidate)) beatsOf.add(id);
  }
  return {
    writes,
    written: {
      documents,
      annotations,
      removedAnnotations,
      closed: [...closed],
      beatsOf: [...beatsOf].filter((id) => !closed.has(id)),
      collections,
      removedRecords,
    },
  };
}

/** The documents a write reaches, whose open editors have to be held. */
export const reached = ({ documents, annotations, closed, beatsOf }: Written) =>
  new Set(
    [
      ...beatsOf,
      ...documents.map(({ id }) => id),
      ...annotations.map(({ documentId }) => documentId),
      ...closed,
      // A conflict about anything but a document has none.
    ].filter((id) => id !== ""),
  );

/** Lets the hooks refuse; resolves with nothing written if they do. */
export function permit(written: Written, hooks: UndoHooks): void {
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
export function inQueues<T, E extends { readonly kind: string } = UndoError>(
  storage: StorageAdapter,
  collections: ReadonlySet<LoggedCollectionName>,
  attempt: (current: StorageAdapter) => ResultAsync<T, E | StorageError>,
): ResultAsync<T, E | StorageError> {
  const onThrow = (cause: unknown) => failure({ operation: "save" }, cause);
  // The story's is innermost, since a fact command saves a document in it.
  const queues = [
    ["talkRecords", talkQueue],
    ["treeRecords", treeQueue],
    ["outlines", outlineQueue],
    ["timelines", timelineQueue],
    ["worldEntries", worldQueue],
  ] as const;
  return queues.reduceRight<() => ResultAsync<T, E | StorageError>>(
    (inner, [collection, queue]) =>
      collections.has(collection)
        ? () => queue(storage, inner, onThrow)
        : inner,
    () => inStoryQueue<T, E>(storage, attempt),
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
export function settled(plan: UndoPlan, blankId: string): UndoPlan {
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

/** How a text was ended before a change, and by it. */
type Endings = ReadonlyMap<
  string,
  readonly [Ended | undefined, Ended | undefined]
>;

/** The conflicts a change settled, by key, with each text it ended. */
export function settledBy(
  entries: readonly Pick<HistoryEntry, "records">[],
): ReadonlyMap<string, Endings> {
  const ends = new Map<
    string,
    Map<string, readonly [Ended | undefined, Ended | undefined]>
  >();
  for (const { collection, key, before, after, parts } of entries.flatMap(
    ({ records }) => records,
  )) {
    if (collection !== "annotations" || !isConflictKey(key)) continue;
    // One it made or removed wasn't settled by it.
    if (before === null || after === null) continue;
    const data = parts.find(({ part }) => part === "data");
    const was = textsIn(data?.before);
    const found = ends.get(key) ?? new Map();
    for (const text of textsIn(data?.after)) {
      const old = was.find((other) => listedKey(other) === listedKey(text));
      if (old && old.ended !== text.ended)
        found.set(listedKey(text), [
          (found.get(listedKey(text)) ?? [old.ended])[0],
          text.ended,
        ]);
    }
    ends.set(key, found);
  }
  return ends;
}

/**
 * A conflict's `data` with those texts as they were before the change; null
 * when none is still as it left them.
 */
export function relist(data: JsonValue, changed: Endings): JsonValue | null {
  let differs = false;
  const texts = textsIn(data).map((text): ListedText => {
    const [was, became] = changed.get(listedKey(text)) ?? [];
    if (!changed.has(listedKey(text)) || text.ended !== became) return text;
    differs = true;
    const { ended: _, ...rest } = text;
    return { ...(rest as ListedText), ...(was ? { ended: was } : {}) };
  });
  return differs
    ? {
        ...(data as Record<string, JsonValue>),
        texts: texts as unknown as JsonValue,
      }
    : null;
}

/**
 * What an undo of `entries` may do of `changed` to the conflict `held`, from
 * `was` to `is`. A listing that was settled because its text stood in place
 * ends again only if the text is there again. When somebody has written over
 * that place since, the text stays out of it, and the listing is its only
 * record.
 */
export function endsAgain(
  held: Held,
  changed: Endings,
  entries: readonly Pick<HistoryEntry, "records">[],
  was: Parted,
  is: Parted,
): Endings {
  const conflict = readConflict(held);
  if (!conflict) return changed;
  const { collection, key } = conflict;
  const name = nameOf(collection, key);
  const parts = new Map(was.get(name)?.parts);
  const changes = entries
    .flatMap(({ records }) => records)
    .filter((made) => made.collection === collection && made.key === key);
  for (const made of changes.reverse())
    for (const { part, before } of made.parts)
      if (before === undefined) parts.delete(part);
      else parts.set(part, before);
  const before = new Map([[name, { collection, key, at: held.at, parts }]]);
  const stood = unitPlace(conflict, before);
  const stands = unitPlace(conflict, is);
  if (!stood || "gone" in stood || (stands && sameText(stood, stands)))
    return changed;
  const texts = new Map(conflict.texts.map((text) => [listedKey(text), text]));
  // One that is `gone` is listed wherever its place is back (`Ended`).
  const isOpen = (ended: Ended | undefined) => !ended || ended === "gone";
  return new Map(
    [...changed].filter(([key, [ended, became]]) => {
      const text = texts.get(key);
      return (
        isOpen(ended) || !isOpen(became) || !text || !sameText(text, stood)
      );
    }),
  );
}

/**
 * The conflicts among `conflicts` that a change from `was` to `is` has to list
 * a text of again, with their new `data`. The text stood in place, so settling
 * its listing cost nothing. Now that it goes, that listing is its only record.
 *
 * Every change that isn't an ordinary edit asks this (`reachOfUndo`): a writer
 * who edits or undoes an edit takes the text out, and these only go back. The
 * worlds need no more than the records that change.
 */
export function listAgain(
  conflicts: Iterable<Held>,
  was: Parted,
  is: Parted,
): ReadonlyMap<string, JsonValue> {
  const changed = new Map<string, JsonValue>();
  for (const held of conflicts) {
    const conflict = readConflict(held);
    const stood = conflict && unitPlace(conflict, was);
    if (!stood || "gone" in stood) continue;
    const stands = unitPlace(conflict, is);
    if (stands && sameText(stood, stands)) continue;
    const same = conflict.texts.filter((text) => sameText(text, stood));
    const text = same.at(-1);
    // Of a place that is gone too, it is listed once that is back (`Ended`).
    const ended = stands === null ? "gone" : undefined;
    if (!text || same.some((one) => !one.ended || one.ended === ended))
      continue;
    const data = relist(
      held.parts.get("data") as JsonValue,
      new Map([[listedKey(text), [ended, text.ended]]]),
    );
    if (data) changed.set(held.key, data);
  }
  return changed;
}

/** The records of a plan as they are, or as they will be. */
const partedOf = (
  { records }: Pick<UndoPlan, "records">,
  side: "current" | "next",
  at: number,
): Parted =>
  new Map(
    [...records.values()].flatMap(({ collection, key, [side]: said }) => {
      if (said === undefined) return [];
      const parts = splitRecord(collection, said);
      return [[nameOf(collection, key), { collection, key, at, parts }]];
    }),
  );
const heldConflict = (record: AnnotationRecord, at: number): Held => ({
  collection: "annotations",
  key: record.id,
  at,
  parts: splitRecord("annotations", record),
});

/** `listAgain` for the records of a plan: the conflicts to save. */
export function listedAgain(
  annotations: readonly AnnotationRecord[],
  plan: Pick<UndoPlan, "records">,
  now: number,
): AnnotationRecord[] {
  const conflicts = new Map(
    annotations
      .filter(({ id }) => isConflictKey(id))
      .map((record) => [record.id, record]),
  );
  if (conflicts.size === 0) return [];
  const held = [...conflicts.values()].map((one) => heldConflict(one, now));
  const [was, is] = [
    partedOf(plan, "current", now),
    partedOf(plan, "next", now),
  ];
  return [...listAgain(held, was, is)].map(([key, data]) => ({
    ...(conflicts.get(key) as AnnotationRecord),
    data,
    updatedAt: now,
  }));
}

/**
 * The conflicts a change settled (`sync/conflicts.ts`), with each text it
 * ended back on the list. The record itself is otherwise left alone: other
 * texts may have joined it since. Undoing that ends them again (`endsAgain`).
 */
async function relisted(
  storage: StorageAdapter,
  entries: readonly HistoryEntry[],
  plan: UndoPlan,
  now: number,
): Promise<Map<string, AnnotationRecord>> {
  const found = new Map<string, AnnotationRecord>();
  const [was, is] = [
    partedOf(plan, "current", now),
    partedOf(plan, "next", now),
  ];
  for (const [key, changed] of settledBy(entries)) {
    const record = await take(absent(storage.annotations.load(key)));
    if (!record) continue;
    const held = heldConflict(record, now);
    const ends = endsAgain(held, changed, entries, was, is);
    const data = relist(record.data as JsonValue, ends);
    if (data) found.set(key, { ...record, data, updatedAt: now });
  }
  return found;
}

const textsIn = (data: JsonValue | undefined): readonly ListedText[] =>
  typeof data === "object" &&
  data !== null &&
  !Array.isArray(data) &&
  Array.isArray(data.texts)
    ? (data.texts as unknown as readonly ListedText[])
    : [];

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
      const logged = await take(current.history.entries(change));
      if (logged.length === 0)
        throw new Halt<UndoError>({ kind: "no_change", change });
      const { undone, latest, times } = await take(undoState(current, change));
      if (undone)
        return {
          outcome: "already",
          change: latest,
          stayed: await take(loadStayed(current, latest as string)),
          written: NOTHING_WRITTEN,
        };
      const { entries, scenes } = withBeatRows(
        logged,
        await take(current.storyRecords.list()),
        await take(readKeepers(current, logged)),
      );
      const world = await withBeats(
        current,
        await readWorld(current, placesOf(entries)),
        scenes,
        now,
      );
      const keep: Holds = new Map();
      const used = new Map<RecordName, Set<string>>();
      const needed = new Map<RecordName, Set<string>>();
      const passages = await readPassages(current, entries, world);
      let plan: UndoPlan;
      for (;;) {
        plan = settled(
          withoutLostBeats(
            planUndo(entries, world.records, now, keep, used, needed),
            world,
            now,
          ),
          blankId,
        );
        const holds = [...holdBack(plan, world, isWhole(change))].filter(
          ([name]) => !keep.has(name),
        );
        for (const [name, reason] of holds) keep.set(name, reason);
        if (holds.length > 0) continue;
        if (holdLinks(plan, world, entries, needed)) continue;
        if (!holdPassages(plan, passages, keep, used)) break;
      }
      const { stayed } = plan;
      const { writes, written } = await writesOf(plan, world, now);
      const reach = await reachOfUndo(current, rootOf(change));
      const listed = await relisted(current, entries, plan, now);
      if (reach !== "edit") {
        const held = new Map(
          (await take(current.annotations.list())).map((one) => [one.id, one]),
        );
        const all = [...new Map([...held, ...listed]).values()];
        for (const record of listedAgain(all, plan, now))
          listed.set(record.id, record);
      }
      for (const record of listed.values())
        writes.push({ kind: "saveAnnotation", record });
      if (writes.length === 0)
        return { outcome: "nothing", change: null, stayed, written };
      const undo = undoId(change, times + 1);
      const report: UndoReport = {
        undo,
        change,
        stayed: stayed.map(({ older: _, ...part }) => part),
      };
      writes.push(...doubtBases(await take(current.versions.list()), reach));
      if (stayed.length > 0)
        writes.push({
          kind: "saveAgentRecord",
          record: {
            id: await reportId(undo),
            sessionId: REPORTS,
            kind: "undo-report",
            data: JSON.parse(JSON.stringify(report)),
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

export const defaultId = () => crypto.randomUUID();

// ------------------------------------------------------------------ Putting back

/** Where a paragraph that is gone goes: what its list held around it. */
interface Around {
  readonly list: string;
  readonly ids: readonly string[];
}

/**
 * A record's parts with an older one put back, or null when that would change
 * nothing or can't be done by itself. Of a list, only the order goes back:
 * what was added since stays, where it is.
 */
function withOlderPart(
  { collection, key, older }: Stayed,
  part: string,
  now: ReadonlyMap<string, JsonValue>,
  around: Around,
): Map<string, JsonValue> | null {
  if (older === null) return null;
  const parts = new Map(now);
  if (isListPart(collection, key, part)) {
    const items = olderOrder(now.get(part), older);
    return items && parts.set(part, items);
  }
  if (now.has(part))
    return samePart(now.get(part), older) ? null : parts.set(part, older);
  if (part.startsWith("data:")) return parts.set(part, older);
  // A segment is only the box around its paragraphs, which are parts of
  // their own.
  if (!part.startsWith("block:") || isSegment(older)) return null;
  const { list, ids } = around;
  const held = now.get(list);
  const { items } = restoreList(
    Array.isArray(held) ? held.map(String) : [],
    ids,
    ids,
    new Set(),
    new Set([part.slice("block:".length)]),
  );
  return parts.set(part, older).set(list, items);
}

const isSegment = (block: JsonValue) =>
  typeof block === "object" &&
  block !== null &&
  !Array.isArray(block) &&
  block.type === "ai_segment";

/** Whether an older text can be put back by itself, given its record now. */
export function canPutBack(stay: Stayed, current: unknown): boolean {
  const { collection, part, older } = stay;
  if (part === null) return older !== null;
  return (
    current !== undefined &&
    withOlderPart(stay, part, splitRecord(collection, current), {
      list: "order",
      ids: [part.slice("block:".length)],
    }) !== null
  );
}

/** Whether the older text is there again, so nothing is left to say of it. */
export function isBack(
  { collection, key, part, older }: Stayed,
  current: unknown,
): boolean {
  const now = splitRecord(collection, current);
  if (part === null)
    return older === null
      ? current === undefined
      : current !== undefined &&
          Object.entries(older).every(([name, value]) =>
            samePart(now.get(name), value),
          );
  return isListPart(collection, key, part)
    ? olderOrder(now.get(part), older ?? undefined) === null
    : samePart(now.get(part), older ?? undefined);
}

/** A write over what is there now, decided in the queue that then writes. */
interface Rewrite {
  readonly label: ReachingLabel;
  readonly collections: ReadonlySet<LoggedCollectionName>;
  /** The records it may write, read from storage or the log. */
  places(current: StorageAdapter): Promise<ReadonlyMap<RecordName, Place>>;
  /** Each record as it should be; none when there is nothing to do. */
  next(
    current: StorageAdapter,
    world: World,
    now: number,
  ): Promise<ReadonlyMap<RecordName, unknown>>;
  /** How far back it takes the version, once `records` are written. */
  reach(
    current: StorageAdapter,
    records: ReadonlyMap<RecordName, RecordPlan>,
  ): Promise<Reach>;
}

/** Does a `Rewrite` as one change of the writer's, under the rules of undo. */
function rewrite(
  storage: StorageAdapter,
  { label, collections, places: placesFor, next, reach }: Rewrite,
  hooks: UndoHooks,
): ResultAsync<Undone, UndoError> {
  const now = hooks.now?.() ?? Date.now();
  const id = (hooks.newId ?? defaultId)();
  let tried: Undone | null = null;
  const already: Undone = {
    outcome: "already",
    change: null,
    stayed: [],
    written: NOTHING_WRITTEN,
  };
  const attempt = (current: StorageAdapter) =>
    run(async (): Promise<Undone> => {
      if (tried && (await take(current.history.entries(id))).length > 0)
        return tried;
      const places = await placesFor(current);
      const world = await readWorld(current, places);
      const records = new Map<RecordName, RecordPlan>();
      for (const [name, record] of await next(current, world, now)) {
        const { collection, key } = places.get(name) as Place;
        records.set(name, {
          collection,
          key,
          created: false,
          current: world.records.get(name),
          next: record,
        });
      }
      const plan = settled({ records, stayed: [] }, id);
      const [refused] = holdBack(plan, world).values();
      if (refused !== undefined)
        throw new Halt<UndoError>({ kind: "refused", reason: refused });
      const { writes, written } = await writesOf(plan, world, now);
      if (writes.length === 0) return already;
      const annotations = await take(current.annotations.list());
      for (const record of listedAgain(annotations, plan, now))
        writes.push({ kind: "saveAnnotation", record });
      writes.push(
        ...doubtBases(
          await take(current.versions.list()),
          await reach(current, plan.records),
        ),
      );
      permit(written, hooks);
      tried = { outcome: "undone", change: id, stayed: [], written };
      await take(
        recordedAs(current, { who: "writer", label, change: id }).batch(writes),
      );
      return tried;
    });
  return inQueues(storage, collections, attempt);
}

/**
 * Puts one older text back over what is there now, as a change of its own:
 * the writer saw both and chose. `change` is the change that had replaced it.
 */
export function putBack(
  storage: StorageAdapter,
  change: string,
  left: StayedPart,
  hooks: UndoHooks = {},
): ResultAsync<Undone, UndoError> {
  const { collection, key, part } = left;
  const name = recordName(collection, key);
  return rewrite(
    storage,
    {
      label: "putBack",
      collections: new Set([collection]),
      places: async () =>
        new Map([[name, { collection, key, created: false }]]),
      async next(current, world, now) {
        const held = world.records.get(name);
        const entries = await take(current.history.entries(change));
        const rows = world.story.values();
        const [stay] = withOlder(
          entries,
          [left],
          rows,
          await take(readKeepers(current, entries)),
        ) as [Stayed];
        if (isBack(stay, held)) return new Map();
        if (!canPutBack(stay, held))
          throw new Halt<UndoError>({ kind: "refused", reason: "removed" });
        const parted = splitRecord(collection, held);
        const parts =
          part === null
            ? new Map(Object.entries(stay.older as Record<string, JsonValue>))
            : (withOlderPart(
                stay,
                part,
                parted,
                await placeOf(current, entries, key, part, parted),
              ) as Map<string, JsonValue>);
        const next = joinRecord(collection, key, now, parts);
        if (collection === "annotations") {
          // An older passage may be of text that is gone since.
          const { documentId } = held as AnnotationRecord;
          const text = await take(absent(current.documents.load(documentId)));
          const already = new Set(named(missingIn(held, text)));
          if (named(missingIn(next, text)).some((each) => !already.has(each)))
            throw new Halt<UndoError>({ kind: "refused", reason: "missing" });
        }
        return new Map([[name, next]]);
      },
      // The text it goes over may be one that a merge brought since.
      async reach(current) {
        const [first] = await take(current.history.entries(change));
        return first ? first.seq - 1 : "unknown";
      },
    },
    hooks,
  );
}

// ------------------------------------------------------------------ Restoring

/** A document as it was right after an entry, or one paragraph of it. */
export interface Moment {
  readonly document: string;
  readonly entry: EntryRef;
  /** Only this paragraph; the whole document without it. */
  readonly block?: string;
}

/** The parts of a document that are what it says, and not what it is called. */
export const isContentPart = (part: string) =>
  part === "content" ||
  part === "order" ||
  part.startsWith("block:") ||
  part.startsWith("children:");

/**
 * Takes a document, or one paragraph, back to a moment, as one change that
 * can be undone. What it says is read from the log in the step that writes.
 *
 * With the text go the things that say what it is: a returning paragraph's
 * beat, the record of where returning AI text came from, and which version of
 * a passage is the one in the text. Alternatives and beats made since stay,
 * because they are choices the writer still has. A scene's or article's name
 * is its own record's, so only a loose document's title goes back.
 */
export function restoreMoment(
  storage: StorageAdapter,
  { document, entry, block }: Moment,
  hooks: UndoHooks = {},
): ResultAsync<Undone, UndoError> {
  const beats = beatsAnnotationId(document);
  const branches = branchesAnnotationId(document);
  const inDocument = recordName("documents", document);
  const gone = () =>
    new Halt<UndoError>({ kind: "refused", reason: "removed" });
  const partsAt = async (
    current: StorageAdapter,
    collection: "documents" | "annotations",
    key: string,
  ) =>
    splitRecord(
      collection,
      await take(current.history.recordAt(entry, collection, key)),
    );
  /** Blocks that were there and are not now, which come back. */
  const returning = (then: PartMap, now: PartMap) =>
    [...then.keys()].flatMap((part) =>
      part.startsWith("block:") &&
      !now.has(part) &&
      (block === undefined || part === `block:${block}`)
        ? [part.slice("block:".length)]
        : [],
    );
  return rewrite(
    storage,
    {
      label: block === undefined ? "restoreText" : "restoreParagraph",
      collections: new Set(["documents", "annotations"]),
      async places(current) {
        const then = await partsAt(current, "documents", document);
        const now = splitRecord(
          "documents",
          await take(absent(current.documents.load(document))),
        );
        // A segment's record of its request has the segment's own ID.
        const segments = returning(then, now).filter((id) =>
          then.has(`children:${id}`),
        );
        const place = (collection: LoggedCollectionName, key: string) =>
          [
            recordName(collection, key),
            { collection, key, created: false },
          ] as const;
        return new Map([
          place("documents", document),
          ...[beats, branches, ...segments].map((id) =>
            place("annotations", id),
          ),
        ]);
      },
      async next(current, world, at) {
        const held = world.records.get(inDocument);
        const then = await partsAt(current, "documents", document);
        if (held === undefined || then.size === 0) throw gone();
        const now = splitRecord("documents", held);
        const back = returning(then, now);
        let parts: Map<string, JsonValue>;
        if (block === undefined) {
          const owned = [...world.story.values()].some((row) =>
            ownsDocument(row, document),
          );
          parts = new Map([...now].filter(([part]) => !isContentPart(part)));
          for (const [part, value] of then)
            if (isContentPart(part) || (part === "title" && !owned))
              parts.set(part, value);
        } else {
          const part = `block:${block}`;
          const older = then.get(part);
          if (older === undefined) throw gone();
          if (samePart(now.get(part), older)) return new Map();
          const restored = withOlderPart(
            {
              collection: "documents",
              key: document,
              part,
              reason: "changed",
              older,
            },
            part,
            now,
            aroundIn(then, block, now) ?? { list: "order", ids: [block] },
          );
          if (restored === null) throw gone();
          parts = restored;
        }
        const next = new Map<RecordName, unknown>([
          [inDocument, joinRecord("documents", document, at, parts)],
        ]);
        const annotation = async (
          id: string,
          change: (then: PartMap, now: PartMap) => PartMap,
        ) => {
          const name = recordName("annotations", id);
          const record = world.records.get(name);
          // Empty when there was no such record yet.
          const older = await partsAt(current, "annotations", id);
          const was = splitRecord("annotations", record);
          const parts = change(older, was);
          if (parts.size === 0) return;
          const changed = joinRecord("annotations", id, at, parts);
          if (!sameRecord("annotations", record, changed))
            next.set(name, changed);
        };
        const there = beatsAt(
          document,
          world.story.values(),
          world.records.get(recordName("annotations", beats)),
        );
        await annotation(beats, (older, was) =>
          beatsBack(older, was, back, there),
        );
        if (block === undefined)
          await annotation(branches, (older, was) =>
            readingsBack(older, was, parts),
          );
        // AI text that comes back is waiting again, so its record says so too.
        for (const id of back)
          if (then.has(`children:${id}`))
            await annotation(id, (older, was) => (older.size ? older : was));
        return next;
      },
      async reach(current, records) {
        const { active } = await take(current.versions.list());
        const then = new Map<string, unknown>();
        for (const [name, { collection, key }] of records)
          then.set(
            name,
            await take(current.history.recordAt(entry, collection, key)),
          );
        // The moment may be of another version or another device's log.
        const [at] = await take(
          current.history.log({ after: entry.seq - 1, limit: 1 }),
        );
        const own =
          at?.device === entry.device &&
          at.seq === entry.seq &&
          at.version === active;
        return reachOfRestore(
          own ? entry.seq : null,
          records.values(),
          (...of) => then.get(recordName(...of)),
        );
      },
    },
    hooks,
  );
}

/** What a record of beats says apart from any beat or paragraph. */
const isOutline = ([part, value]: readonly [string, JsonValue]) =>
  part.startsWith("field:") ||
  part.startsWith("data:") ||
  (part === "beats" && Array.isArray(value) && value.length === 0);

/**
 * The paragraphs' beats as they are, with those of `blocks` as `then` had
 * them, where the beat is one of the scene's still (`there`).
 */
function beatsBack(
  then: PartMap,
  now: PartMap,
  blocks: readonly string[],
  there: ReadonlySet<string>,
): PartMap {
  const back = blocks.flatMap((id) => {
    const beat = then.get(`anchor:${id}`);
    return typeof beat === "string" && there.has(beat)
      ? [[`anchor:${id}`, beat] as const]
      : [];
  });
  if (back.length === 0) return now;
  // The record goes when no paragraph is on a beat; the beats stay, and are
  // the scene's. So it comes back with no beats in it.
  const record = now.size > 0 ? now : new Map([...then].filter(isOutline));
  return new Map([...record, ...back]);
}

/** Where a paragraph that is gone was, before the change. */
async function placeOf(
  storage: StorageAdapter,
  entries: readonly HistoryEntry[],
  document: string,
  part: string,
  now: PartMap,
): Promise<Around> {
  const block = part.slice("block:".length);
  if (part.startsWith("block:") && !now.has(part))
    for (const entry of entries)
      for (const { collection, key, parts } of entry.records) {
        if (collection !== "documents" || key !== document) continue;
        const after = await take(
          storage.history.recordAt(entry, "documents", document),
        );
        const then = new Map(splitRecord("documents", after));
        for (const change of parts)
          if (change.before === undefined) then.delete(change.part);
          else then.set(change.part, change.before);
        const around = aroundIn(then, block, now);
        if (around) return around;
      }
  return { list: "order", ids: [block] };
}

/**
 * Where a paragraph was, in a document as it was: its AI segment while there
 * is one, or else among the document's own paragraphs, with those of each
 * segment where the segment stood. Null when it wasn't there.
 */
function aroundIn(then: PartMap, block: string, now: PartMap): Around | null {
  const list = [...then.keys()].find(
    (name) =>
      (name === "order" || name.startsWith("children:")) &&
      idsIn(then, name).includes(block),
  );
  if (list === undefined) return null;
  if (list !== "order" && now.has(list))
    return { list, ids: idsIn(then, list) };
  return {
    list: "order",
    ids: idsIn(then, "order").flatMap((id) => [
      id,
      ...idsIn(then, `children:${id}`),
    ]),
  };
}
