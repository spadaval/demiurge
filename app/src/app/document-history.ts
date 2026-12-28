/**
 * How a document, or one paragraph of it, got to what it says
 * (docs/rebuild/history.md, "A document's history"). Everything here is read
 * from the change log when it is asked for. It finds changes by change ID, and
 * keeps nothing of what an entry says beyond the page that shows it.
 */
import { err, ok, type Result } from "neverthrow";
import { type AgentTurn, sessionTurns } from "~/agent/inspect";
import { loadSessionLog } from "~/agent/records";
import { runOrigin } from "~/agent/runner";
import type { Inline } from "~/content/schema";
import { type ContextRequest, createRequestStore } from "~/context/requests";
import { countWords } from "~/manuscript/words";
import {
  BURST_IDLE_MS,
  type ChangeWho,
  type ChangeWhy,
  type EntryRef,
  type HistoryChange,
  type HistoryEntry,
  type HistoryPage,
  type PartChange,
  type RecordChange,
  splitRecord,
} from "~/storage/change-log";
import { describeStorageError } from "~/storage/describe";
import type { JsonValue, StorageAdapter, StorageError } from "~/storage/types";
import { displayWorldlineName, madeAs } from "~/storage/versions";
import { restoreList, samePart } from "~/undo/plan";
import { isContentPart, type Moment, undoState } from "~/undo/undo";
import { type ComparedText, compareText } from "./compare-text";
import { branchesAnnotationId } from "./passages-model";

type Read = Pick<
  StorageAdapter,
  | "history"
  | "versions"
  | "annotations"
  | "documents"
  | "agentRecords"
  | "requests"
>;

/** How many changes one page of a history reads. */
export const HISTORY_PAGE = 50;

/** A failed read, thrown between here and `reading`. */
class ReadProblem extends Error {
  constructor(readonly error: StorageError) {
    super(error.kind);
  }
}
const take = async <T>(
  read: PromiseLike<Result<T, StorageError>>,
): Promise<T> => {
  const result = await read;
  if (result.isErr()) throw new ReadProblem(result.error);
  return result.value;
};
const reading = async <T>(
  work: () => Promise<T>,
): Promise<Result<T, StorageError>> => {
  try {
    return ok(await work());
  } catch (cause) {
    if (cause instanceof ReadProblem) return err(cause.error);
    throw cause;
  }
};
const orNull = async <T>(
  read: PromiseLike<Result<T, StorageError>>,
): Promise<T | null> => {
  const result = await read;
  if (result.isOk()) return result.value;
  if (result.error.kind === "not_found") return null;
  throw new ReadProblem(result.error);
};

// ------------------------------------------------------------------ One change

/** Newest first. Only one device's entries can be ordered by `seq`. */
const newestFirst = (a: EntryRef & { at: number }, b: typeof a) =>
  a.device === b.device ? b.seq - a.seq : b.at - a.at;

/** The commands a writer would know, by the label the log has of them. */
const COMMANDS: Readonly<Record<string, string>> = {
  createDocument: "Created",
  createScratchpad: "Created",
  addScene: "Created",
  startScene: "Created",
  simulateNext: "Created from a simulation",
  simulate: "Added a simulation’s beats",
  redirect: "Replaced a simulation’s beats",
  changeUpstream: "Changed what a simulation suggested",
  addArticle: "Created",
  importWorld: "Imported",
  acceptGeneration: "Accepted AI text",
  insertDraft: "Inserted a draft",
  replaceWithDraft: "Replaced a passage with a draft",
  offerDraft: "Offered another version of a passage",
  branchBlocks: "Kept another version of a passage",
  branchInline: "Kept another version of a passage",
  addAlternative: "Added another version of a passage",
  updateAlternative: "Edited another version of a passage",
  switchAlternative: "Switched to another version of a passage",
  deleteAlternative: "Deleted another version of a passage",
  removeBranch: "Stopped keeping versions of a passage",
  createBeat: "Added a beat",
  updateBeat: "Edited a beat",
  deleteBeat: "Deleted a beat",
  anchorBlocks: "Set which beat paragraphs belong to",
  reorderBeats: "Reordered the beats",
  discardUnreadable: "Discarded unreadable beats or versions",
  saveSource: "Saved a citation",
  deleteSource: "Deleted a citation",
  editFacts: "Edited its facts",
  repairDocument: "Repaired",
  clearReplacedText: "Removed old copies of regenerated text",
  undoChange: "Undid a change",
  putBack: "Put back an older text",
  restoreText: "Restored an earlier text",
  restoreParagraph: "Put back an earlier paragraph",
  switchVersion: "Switched to another worldline",
  restoreVersion: "Restored a checkpoint of the world",
  adoptVersion: "Adopted another worldline",
  restoreActivity: "Restored an earlier state of the world",
  createVersion: "Started a worldline",
  restoreWorld: "Took the world back to an earlier moment",
  useAsMain: "Used another worldline as Prime",
  mergeVersion: "Brought in another worldline's changes",
};

/** What worldlines are called, by ID, for what says it came from one. */
export type VersionNames = ReadonlyMap<string, string>;

/** The names those changes need. Most lists need none, and read nothing. */
export async function loadVersionNames(
  { versions }: Pick<StorageAdapter, "versions">,
  changes: readonly Pick<HistoryChange, "why">[],
): Promise<Result<VersionNames, StorageError>> {
  if (changes.every(({ why }) => why.fromVersion === undefined))
    return ok(new Map());
  return versions
    .list()
    .map(
      (list) =>
        new Map(
          list.versions.map(
            (version) => [version.id, displayWorldlineName(version)] as const,
          ),
        ),
    );
}

/** What a change is called, and the version it was brought from. */
export function changeTitle(
  change: Pick<HistoryChange, "who" | "label" | "burst" | "why">,
  versions: VersionNames = new Map(),
): string {
  const { fromVersion } = change.why;
  if (fromVersion === undefined) return madeTitle(change);
  const name = versions.get(fromVersion);
  return `${madeTitle(change)}, from ${name === undefined ? "another worldline" : `“${name}”`}`;
}

/**
 * What a change is called. A label nobody has worded says only who made it:
 * the text below it says what it did, and a wrong name would mislead.
 */
function madeTitle({
  who,
  label,
  burst,
  why,
}: Pick<HistoryChange, "who" | "label" | "burst" | "why">): string {
  if (why.undoes?.startsWith("undo/")) return "Brought back an undone change";
  if (why.undoes !== undefined) return "Undid a change";
  const known = label === null ? undefined : COMMANDS[label];
  if (known !== undefined) return known;
  if (burst !== null) return "Typing";
  switch (who) {
    case "generation":
      return "Wrote text";
    case "app":
      return "Updated";
    default:
      return "Edited";
  }
}

export const WHO: Readonly<Record<ChangeWho, string>> = {
  writer: "You",
  agent: "Story agent",
  generation: "AI text",
  app: "Demiurge",
};

/** Changes to one document that History itself makes, and can take back. */
const OWN = new Set(["putBack", "restoreText", "restoreParagraph"]);

/** One thing somebody did to a document, or typing that belongs together. */
export interface HistoryRow {
  /** Its newest change's ID. */
  readonly key: string;
  /** Its changes' IDs, newest first. Only typing has several. */
  readonly changes: readonly string[];
  readonly title: string;
  readonly who: ChangeWho;
  readonly why: ChangeWhy;
  readonly startedAt: number;
  readonly endedAt: number;
  readonly version: string;
  readonly burst: string | null;
  /** The last entry of it that touched the document. */
  readonly entry: EntryRef;
  /** What it did, as "2 paragraphs changed, 40 more words"; null for nothing. */
  readonly detail: string | null;
  readonly undoable: boolean;
}

export interface HistoryRows {
  readonly rows: readonly HistoryRow[];
  readonly next: number | null;
}

const isObject = (
  value: unknown,
): value is { readonly [key: string]: JsonValue } =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const ids = (value: JsonValue | undefined): string[] =>
  Array.isArray(value) ? value.map(String) : [];

type Parts = ReadonlyMap<string, JsonValue>;

/** The entries of one change that touched the document, oldest first. */
async function entriesOf(
  storage: Read,
  document: string,
  { id, version }: Pick<HistoryChange, "id" | "version">,
): Promise<HistoryEntry[]> {
  const entries = await take(storage.history.entries(id, version));
  const about = new Map<string, string | undefined>();
  const isAbout = async ({ collection, key, parts }: RecordChange) => {
    if (collection === "documents" || collection === "worldEntries")
      return key === document;
    if (collection !== "annotations") return false;
    if (!about.has(key)) {
      const said = parts.find(({ part }) => part === "field:documentId");
      about.set(
        key,
        said
          ? String(said.after ?? said.before)
          : (await orNull(storage.annotations.load(key)))?.documentId,
      );
    }
    return about.get(key) === document;
  };
  const found: HistoryEntry[] = [];
  for (const entry of entries) {
    const records: RecordChange[] = [];
    for (const record of entry.records)
      if (await isAbout(record)) records.push(record);
    if (records.length > 0) found.push({ ...entry, records });
  }
  return found;
}

/**
 * What entries did to each part of the document. When someone else changed a
 * part in between, only what these did last counts, so nothing shows as theirs
 * that isn't.
 */
function fold(
  document: string,
  entries: readonly HistoryEntry[],
): ReadonlyMap<string, PartChange> {
  const parts = new Map<string, PartChange>();
  for (const { records } of entries)
    for (const { collection, key, parts: changed } of records) {
      if (collection !== "documents" || key !== document) continue;
      for (const change of changed) {
        const known = parts.get(change.part);
        const goesOn = known && samePart(known.after, change.before);
        const { after } = change;
        const before = goesOn ? known.before : change.before;
        parts.set(change.part, {
          part: change.part,
          ...(before === undefined ? {} : { before }),
          ...(after === undefined ? {} : { after }),
        });
      }
    }
  for (const [part, { before, after }] of parts)
    if (samePart(before, after)) parts.delete(part);
  return parts;
}

const isSegment = (block: JsonValue | undefined) =>
  isObject(block) && block.type === "ai_segment";

/** The text of a block, as a reader sees it. */
export function blockText(value: JsonValue | undefined): string {
  if (!isObject(value)) return "";
  if (typeof value.text === "string") return value.text;
  return Array.isArray(value.children)
    ? value.children.map(blockText).join("")
    : "";
}

const LIST = new Intl.ListFormat("en-GB", { type: "unit" });
const many = (n: number, one: string) =>
  `${n.toLocaleString("en")} ${one}${n === 1 ? "" : "s"}`;

/**
 * What changed in the prose, or null when nothing in it did. `titled` is
 * whether the document goes by its own title (`isTitled`).
 */
function describeProse(
  parts: ReadonlyMap<string, PartChange>,
  titled: boolean,
): string | null {
  let [added, removed, changed, words] = [0, 0, 0, 0];
  for (const { part, before, after } of parts.values()) {
    if (!part.startsWith("block:")) continue;
    // A segment is only the box around its paragraphs.
    if (isSegment(before ?? after)) continue;
    if (before === undefined) added++;
    else if (after === undefined) removed++;
    else changed++;
    words +=
      countWords(blockText(after)).words - countWords(blockText(before)).words;
  }
  const said = [
    ...(added > 0 ? [`${many(added, "paragraph")} added`] : []),
    ...(changed > 0
      ? [`${added > 0 ? changed : many(changed, "paragraph")} changed`]
      : []),
    ...(removed > 0
      ? [
          `${added + changed > 0 ? removed : many(removed, "paragraph")} removed`,
        ]
      : []),
    ...(words === 0
      ? []
      : [`${many(Math.abs(words), "word")} ${words > 0 ? "more" : "fewer"}`]),
  ];
  const title = parts.get("title");
  if (titled && title?.after !== undefined && title.before !== undefined)
    said.push(`title now “${String(title.after)}”`);
  if (said.length === 0 && parts.has("content")) said.push("text changed");
  if (said.length === 0 && movedIn(parts)) said.push("paragraphs moved");
  return said.length === 0 ? null : LIST.format(said);
}

const movedIn = (parts: ReadonlyMap<string, PartChange>) =>
  [...parts.values()].some(({ part, before, after }) => {
    if (part !== "order" && !part.startsWith("children:")) return false;
    const [was, is] = [new Set(ids(before)), new Set(ids(after))];
    return (
      ids(before)
        .filter((id) => is.has(id))
        .join("\0") !==
      ids(after)
        .filter((id) => was.has(id))
        .join("\0")
    );
  });

/** Whether two rows are one stretch of typing something else ran through. */
const sameTyping = (newer: HistoryRow, older: HistoryRow) =>
  newer.burst !== null &&
  newer.burst === older.burst &&
  newer.version === older.version &&
  newer.startedAt - older.endedAt < BURST_IDLE_MS;

/**
 * Whether a change by a model put new AI text where there was some. The new
 * text has a segment of its own, so another one goes.
 */
const regenerates = (
  { who }: Pick<HistoryChange, "who">,
  entries: readonly HistoryEntry[],
) => {
  if (who !== "generation") return false;
  const segments = entries.flatMap(({ records }) =>
    records
      .filter(({ collection }) => collection === "documents")
      .flatMap(({ parts }) => parts)
      .filter(({ before, after }) => isSegment(before ?? after)),
  );
  const made = new Set(
    segments.flatMap(({ part, before }) =>
      before === undefined ? [part] : [],
    ),
  );
  return segments.some(
    ({ part, after }) => after === undefined && !made.has(part),
  );
};

/** What a change is called, by what it wrote as well. */
const titleOf = (
  change: HistoryChange,
  entries: readonly HistoryEntry[],
  versions: VersionNames,
) =>
  regenerates(change, entries)
    ? "Regenerated AI text"
    : changeTitle(change, versions);

/** The name of the record whose prose a document was, if both went at once. */
const ownerDeletedIn = (
  entries: readonly HistoryEntry[],
  document: string,
): string | undefined => {
  for (const { records } of entries)
    for (const { collection, after, parts } of records) {
      if (collection !== "storyRecords" || after !== null) continue;
      const was = (field: string) =>
        parts.find(({ part }) => part === `data:${field}`)?.before;
      if (was("documentId") === document)
        return String(was("title") ?? was("name") ?? "");
    }
  return undefined;
};

/**
 * Whether a document goes by its own title. One that a scene or an article
 * has goes by that record's name, and its title is only what it was made
 * with: no one sees or edits it, and Restore leaves the name alone.
 */
async function isTitled(
  storage: Read,
  document: string,
  loose: boolean,
): Promise<boolean> {
  if (!loose || (await orNull(storage.documents.load(document)))) return loose;
  // Deleted, so only the log still knows whose it was.
  const { changes } = await take(
    storage.history.changes({ document, limit: 1 }),
  );
  const [last] = changes;
  if (!last) return true;
  const entries = await take(storage.history.entries(last.id, last.version));
  return ownerDeletedIn(entries, document) === undefined;
}

async function rowOf(
  storage: Read,
  document: string,
  change: HistoryChange,
  titled: boolean,
  versions: VersionNames,
): Promise<{ row: HistoryRow; entries: HistoryEntry[] } | null> {
  const entries = await entriesOf(storage, document, change);
  const last = entries.at(-1);
  const first = entries[0];
  if (!last || !first) return null;
  const records = entries.flatMap((entry) =>
    entry.records.filter(
      ({ collection, key }) => collection === "documents" && key === document,
    ),
  );
  const deleted = records.at(-1)?.after === null;
  return {
    entries,
    row: {
      key: change.id,
      changes: [change.id],
      title: deleted ? "Deleted" : titleOf(change, entries, versions),
      who: change.who,
      why: change.why,
      startedAt: first.at,
      endedAt: last.at,
      version: change.version,
      burst: change.burst,
      entry: { device: last.device, seq: last.seq },
      detail: describeProse(fold(document, entries), titled),
      undoable: change.label !== null && OWN.has(change.label),
    },
  };
}

/**
 * A page of a document's changes, newest first. Typing the log had to split,
 * because text was generated in between, is one row again.
 */
export const loadRows = (
  storage: Read,
  document: string,
  /** No scene or article has this document, so its title is its own. */
  loose: boolean,
  options: { readonly before?: number; readonly limit?: number } = {},
): Promise<Result<HistoryRows, StorageError>> =>
  reading(async () => {
    const page = await take(
      storage.history.changes({
        document,
        limit: options.limit ?? HISTORY_PAGE,
        ...(options.before === undefined ? {} : { before: options.before }),
      }),
    );
    const titled = await isTitled(storage, document, loose);
    const versions = await take(loadVersionNames(storage, page.changes));
    const found = await Promise.all(
      page.changes.map((change) =>
        rowOf(storage, document, change, titled, versions),
      ),
    );
    const rows: HistoryRow[] = [];
    let entries: HistoryEntry[] = [];
    for (const each of found) {
      if (each === null) continue;
      const newer = rows.at(-1);
      if (newer === undefined || !sameTyping(newer, each.row)) {
        rows.push(each.row);
        entries = each.entries;
        continue;
      }
      entries = [...each.entries, ...entries];
      rows[rows.length - 1] = {
        ...newer,
        changes: [...newer.changes, ...each.row.changes],
        startedAt: each.row.startedAt,
        detail: describeProse(fold(document, entries), titled),
      };
    }
    return { rows, next: page.next };
  });

/** The document as recording found it, before its first recorded change. */
export interface Beginning {
  readonly entry: EntryRef;
  readonly at: number;
}

/**
 * Where the log took the document in, before `oldest`, the oldest change it
 * has of it. Null when the document was made after that.
 */
export const loadBeginning = (
  storage: Read,
  document: string,
  version: string,
  oldest: HistoryRow | undefined,
): Promise<Result<Beginning | null, StorageError>> =>
  reading(async () => {
    const starts = await take(storage.history.starts());
    const start = starts
      .filter(
        (entry) =>
          entry.version === version &&
          (oldest === undefined ||
            (entry.device === oldest.entry.device
              ? entry.seq < oldest.entry.seq
              : entry.at <= oldest.startedAt)),
      )
      .at(-1);
    if (!start) return null;
    const { device, seq, at } = start;
    const record = await take(
      storage.history.recordAt({ device, seq }, "documents", document),
    );
    return record === null ? null : { entry: { device, seq }, at };
  });

// ------------------------------------------------------------------ A moment

export type Mark =
  | "same"
  | "added"
  | "removed"
  | "changed"
  /** The words are the same, and how they are set is not. */
  | "format"
  | "moved"
  /** It was AI text and now is the document's own. */
  | "accepted";

/** One stretch of a text: as it was, taken out, or put in. */
export interface Piece {
  readonly text: string;
  readonly did: "same" | "removed" | "added";
}

/** Where an older paragraph can be put back from. */
export type Source =
  | { readonly kind: "moment"; readonly moment: Moment }
  /** What `change` replaced or removed. */
  | {
      readonly kind: "before";
      readonly change: string;
      readonly document: string;
      readonly block: string;
    };

export interface ViewBlock {
  readonly id: string;
  /** Null when the block isn't one a page can set, and shows as plain text. */
  readonly type: string;
  readonly indent: number;
  readonly list: string | null;
  readonly text: string;
  readonly inlines: readonly Inline[];
  readonly mark: Mark;
  /** With `changed`: the text, with what went and what came. */
  readonly pieces: readonly Piece[];
  /** It is AI text that wasn't accepted yet. */
  readonly ai: boolean;
  /** How to put it back, when the document says something else now. */
  readonly source: Source | null;
}

/** What the document is now, for what can be done with an older text. */
export type Now = "same" | "differs" | "gone";

export interface MomentView {
  /** Empty when the document goes by the name of its scene or article. */
  readonly title: string;
  readonly blocks: readonly ViewBlock[];
  /** The document didn't exist then: what shows is what was deleted. */
  readonly deleted: boolean;
  readonly now: Now;
  readonly moment: Moment;
}

/** The two sides of a comparison as one text. */
export function mergeCompared({
  before,
  after,
}: {
  before: readonly ComparedText[];
  after: readonly ComparedText[];
}): Piece[] {
  const pieces: Piece[] = [];
  const add = (text: string, did: Piece["did"]) => {
    if (text === "") return;
    const last = pieces.at(-1);
    if (last?.did === did)
      pieces[pieces.length - 1] = { did, text: last.text + text };
    else pieces.push({ did, text });
  };
  const old = before.map((part) => ({ ...part }));
  const next = after.map((part) => ({ ...part }));
  while (old.length > 0 || next.length > 0) {
    const [a] = old;
    const [b] = next;
    if (a?.changed) {
      add(a.text, "removed");
      old.shift();
    } else if (b?.changed) {
      add(b.text, "added");
      next.shift();
    } else if (a && b) {
      const length = Math.min(a.text.length, b.text.length);
      add(a.text.slice(0, length), "same");
      a.text = a.text.slice(length);
      b.text = b.text.slice(length);
      if (a.text === "") old.shift();
      if (b.text === "") next.shift();
    } else {
      // Both sides hold the same unmarked text, so neither ends first.
      add((a ?? b)?.text ?? "", "same");
      old.shift();
      next.shift();
    }
  }
  return readable(pieces);
}

const wordsIn = (pieces: readonly Piece[], did?: Piece["did"]) =>
  countWords(
    pieces
      .filter((piece) => did === undefined || piece.did === did)
      .map(({ text }) => text)
      .join(" "),
  ).words;

/** Below this share of words in common, two texts are told apart whole. */
const ENOUGH_SHARED = 0.3;

/**
 * Word by word, a rewritten sentence turns into scraps nobody can read. So a
 * space or a comma two changes share doesn't part them, and texts with little
 * in common show whole, one after the other.
 */
function readable(pieces: readonly Piece[]): Piece[] {
  const shared = wordsIn(pieces, "same");
  const longest =
    shared + Math.max(wordsIn(pieces, "removed"), wordsIn(pieces, "added"));
  const apart = shared < longest * ENOUGH_SHARED;
  const result: Piece[] = [];
  let [removed, added] = ["", ""];
  const flush = () => {
    if (removed !== "") result.push({ text: removed, did: "removed" });
    if (added !== "") result.push({ text: added, did: "added" });
    [removed, added] = ["", ""];
  };
  pieces.forEach(({ text, did }, i) => {
    if (did === "removed") removed += text;
    else if (did === "added") added += text;
    else if (
      apart ||
      (i > 0 && i < pieces.length - 1 && !/[\p{L}\p{N}]/u.test(text))
    ) {
      removed += text;
      added += text;
    } else {
      flush();
      result.push({ text, did });
    }
  });
  flush();
  return result;
}

const setBlock = (id: string, value: JsonValue | undefined, ai: boolean) => {
  const block = isObject(value) ? value : {};
  return {
    id,
    type: typeof block.type === "string" ? block.type : "p",
    indent: typeof block.indent === "number" ? block.indent : 0,
    list: typeof block.listStyleType === "string" ? block.listStyleType : null,
    text: blockText(value),
    // The log has what the app saved, which is always a valid document.
    inlines: (Array.isArray(block.children)
      ? block.children
      : []) as unknown as Inline[],
    ai,
  };
};

/** The paragraphs in reading order, and the segment each is in. */
function flat(parts: Parts): Map<string, string | null> {
  const found = new Map<string, string | null>();
  for (const id of ids(parts.get("order"))) {
    const held = parts.get(`children:${id}`);
    if (held === undefined) found.set(id, null);
    else for (const child of ids(held)) found.set(child, id);
  }
  return found;
}

/** The fewest items to say moved: all but the longest run still in order. */
export function movedItems(
  before: readonly string[],
  after: readonly string[],
): ReadonlySet<string> {
  const was = new Map(before.map((id, index) => [id, index]));
  const shared = after.filter((id) => was.has(id));
  /** The item that ends the best run of each length, and what comes before. */
  const ends: string[] = [];
  const previous = new Map<string, string | undefined>();
  const at = (id: string | undefined) => was.get(id ?? "") ?? -1;
  for (const id of shared) {
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (at(ends[middle]) < at(id)) low = middle + 1;
      else high = middle;
    }
    previous.set(id, ends[low - 1]);
    ends[low] = id;
  }
  const kept = new Set<string>();
  for (let id = ends.at(-1); id !== undefined; id = previous.get(id))
    kept.add(id);
  return new Set(shared.filter((id) => !kept.has(id)));
}

/** `items` with those taken out of them back beside a neighbour they had. */
function withRemoved(
  items: readonly string[],
  before: readonly string[],
  removed: readonly string[],
): string[] {
  // The order is the same on both sides, so nothing else is moved.
  const found = restoreList(items, before, before, new Set(), new Set(removed));
  return [...new Set([...found.items, ...removed])];
}

/** Compares a document as it was with what a row did to it. */
export function viewOf(
  document: string,
  then: Parts,
  now: Parts | null,
  own: ReadonlyMap<string, PartChange>,
  options: {
    readonly entry: EntryRef;
    /** The change of the row that last wrote a part. */
    readonly by: (part: string) => string | undefined;
  },
): readonly ViewBlock[] {
  const before = new Map(then);
  for (const { part, before: was, after } of own.values()) {
    if (!samePart(then.get(part), after)) continue;
    if (was === undefined) before.delete(part);
    else before.set(part, was);
  }
  const is = flat(then);
  const was = flat(before);
  const moved = movedItems([...was.keys()], [...is.keys()]);
  const removed = [...own.values()].flatMap(({ part, before: old, after }) =>
    part.startsWith("block:") &&
    after === undefined &&
    !then.has(part) &&
    !isSegment(old)
      ? [part.slice("block:".length)]
      : [],
  );
  const order = withRemoved([...is.keys()], [...was.keys()], removed);
  const sourceOf = (
    id: string,
    value: JsonValue | undefined,
    gone: boolean,
  ): Source | null => {
    const part = `block:${id}`;
    if (now === null || samePart(now.get(part), value)) return null;
    if (!gone)
      return {
        kind: "moment",
        moment: { document, entry: options.entry, block: id },
      };
    const change = options.by(part);
    return change === undefined
      ? null
      : { kind: "before", change, document, block: id };
  };
  return order.map((id): ViewBlock => {
    const part = `block:${id}`;
    const value = then.get(part);
    const change = own.get(part);
    if (value === undefined) {
      const old = change?.before;
      const set = setBlock(id, old, was.get(id) != null);
      return {
        ...set,
        mark: "removed",
        pieces: [{ text: set.text, did: "removed" }],
        source: sourceOf(id, old, true),
      };
    }
    const segment = is.get(id) ?? null;
    const set = setBlock(id, value, segment !== null);
    const source = sourceOf(id, value, false);
    const mine = change !== undefined && samePart(change.after, value);
    if (mine && change.before === undefined)
      return {
        ...set,
        mark: "added",
        pieces: [{ text: set.text, did: "added" }],
        source,
      };
    if (mine) {
      const old = blockText(change.before);
      return {
        ...set,
        source,
        ...(old === set.text
          ? { mark: "format", pieces: [] }
          : {
              mark: "changed",
              pieces: mergeCompared(compareText(old, set.text)),
            }),
      };
    }
    const accepted = segment === null && was.get(id) != null;
    return {
      ...set,
      source,
      pieces: [],
      mark: accepted ? "accepted" : moved.has(id) ? "moved" : "same",
    };
  });
}

const contentOf = (parts: Parts) =>
  new Map([...parts].filter(([part]) => isContentPart(part)));
const sameContent = (a: Parts, b: Parts) => {
  const [x, y] = [contentOf(a), contentOf(b)];
  return (
    x.size === y.size &&
    [...x].every(([part, value]) => samePart(value, y.get(part)))
  );
};

/**
 * The document right after a row, with what the row did marked. Only reads:
 * looking changes nothing.
 */
export const loadMoment = (
  storage: Read,
  document: string,
  /** A row, or where recording began. */
  at: HistoryRow | Beginning,
  /** No scene or article has it, so its title is its own and goes back too. */
  loose: boolean,
): Promise<Result<MomentView, StorageError>> =>
  reading(async () => {
    const { entry } = at;
    const [record, current] = await Promise.all([
      take(storage.history.recordAt(entry, "documents", document)),
      orNull(storage.documents.load(document)),
    ]);
    const writers = new Map<string, string>();
    let entries: HistoryEntry[] = [];
    if ("changes" in at) {
      const read = await Promise.all(
        at.changes.map((id) =>
          entriesOf(storage, document, { id, version: at.version }),
        ),
      );
      entries = read.flat().sort((a, b) => newestFirst(b, a));
      for (const { change, records } of entries)
        for (const { collection, parts } of records)
          if (collection === "documents")
            for (const { part } of parts) writers.set(part, change);
    }
    const own = fold(document, entries);
    const then = splitRecord("documents", record);
    const now = current ? splitRecord("documents", current) : null;
    const title = (await isTitled(storage, document, loose))
      ? (then.get("title") ?? own.get("title")?.before)
      : undefined;
    return {
      title: typeof title === "string" ? title : "",
      deleted: record === null,
      moment: { document, entry },
      now:
        now === null
          ? "gone"
          : sameContent(then, now) &&
              (!loose || samePart(then.get("title"), now.get("title")))
            ? "same"
            : "differs",
      blocks: viewOf(document, then, now, own, {
        entry,
        by: (part) => writers.get(part),
      }).map((block) =>
        // All of it went, so marking each paragraph would say nothing.
        record === null ? { ...block, mark: "same", pieces: [] } : block,
      ),
    };
  });

// ------------------------------------------------------------------ A paragraph

/** What one change left a paragraph saying. */
export interface Wording {
  readonly key: string;
  readonly change: string;
  readonly title: string;
  readonly who: ChangeWho;
  readonly at: number;
  readonly version: string;
  /** Null when it took the paragraph out. */
  readonly text: string | null;
  readonly mark: Mark;
  readonly pieces: readonly Piece[];
  readonly source: Source | null;
  readonly undoable: boolean;
  /** What a model was asked, when a model wrote these words. */
  readonly behind: Behind | null;
}

/** What to look up to show the request behind a text. */
export type Behind =
  | { readonly kind: "request"; readonly request: string }
  | {
      readonly kind: "agent";
      readonly session: string;
      readonly change: string;
    }
  /**
   * An alternative the writer switched to, from before one named its request.
   * The change that made it has it, and is looked for only when asked for.
   */
  | {
      readonly kind: "alternative";
      readonly document: string;
      readonly branch: string;
      readonly alternative: string;
      readonly model: string | null;
    };

/** The request behind a change, when a model wrote what it says. */
export function behindChange({
  who,
  why,
  id,
}: Pick<HistoryChange, "who" | "why" | "id">): Behind | null {
  if (why.request !== undefined)
    return { kind: "request", request: why.request };
  return who === "agent" && why.session !== undefined
    ? { kind: "agent", session: why.session, change: madeAs(id) }
    : null;
}

/** The passage version an entry put in the text, if a model wrote it. */
async function switchedTo(
  storage: Read,
  document: string,
  block: string,
  entry: HistoryEntry,
): Promise<Behind | null> {
  const key = branchesAnnotationId(document);
  for (const record of entry.records) {
    if (record.collection !== "annotations" || record.key !== key) continue;
    for (const { part, before, after } of record.parts) {
      if (!part.startsWith("branch:") || !isObject(after)) continue;
      const { scope, activeVersionId } = after;
      if (
        !isObject(scope) ||
        typeof activeVersionId !== "string" ||
        (isObject(before) && before.activeVersionId === activeVersionId) ||
        !(scope.blockId === block || ids(scope.blockIds).includes(block))
      )
        continue;
      const branch = part.slice("branch:".length);
      const then = splitRecord(
        "annotations",
        await take(storage.history.recordAt(entry, "annotations", key)),
      );
      const reading = then.get(`version:${branch}/${activeVersionId}`);
      if (!isObject(reading) || !isObject(reading.source)) continue;
      if (reading.source.kind !== "rewrite") continue;
      const { model, request } = reading.source;
      // The change that made it may have made it from text already there, and
      // names the request for the text it put beside that.
      if (typeof request === "string") return { kind: "request", request };
      return {
        kind: "alternative",
        document,
        branch,
        alternative: activeVersionId,
        model: typeof model === "string" ? model : null,
      };
    }
  }
  return null;
}

export interface Paragraph {
  /** What it says now; null when it isn't in the document. */
  readonly text: string | null;
  readonly wordings: readonly Wording[];
  /**
   * What it said before the first change this version has of it. One that has
   * none is only here to say what a model was asked for it.
   */
  readonly earliest: {
    readonly text: string;
    readonly source: Source | null;
    readonly behind: Behind | null;
  } | null;
  /** Pass as `pages` to read further back; null when this is all. */
  readonly more: number | null;
}

/** One change's writes to a paragraph with nobody else's in between. */
interface Run {
  readonly change: HistoryChange;
  /** Oldest first. */
  readonly entries: HistoryEntry[];
  readonly before: JsonValue | undefined;
  readonly after: JsonValue | undefined;
}

/**
 * What a model was asked for each thing a paragraph said in other versions.
 * A version started later, and Main once it uses one, has the words and not
 * the change that wrote them.
 */
async function writtenElsewhere(
  storage: Read,
  document: string,
  block: string,
): Promise<ReadonlyMap<string, Behind>> {
  const { active, versions } = await take(storage.versions.list());
  const wrote = new Map<string, Behind>();
  for (const { id: version } of versions) {
    if (version === active) continue;
    let next: number | null = null;
    do {
      const page: HistoryPage = await take(
        storage.history.changes({
          version,
          document,
          block,
          limit: HISTORY_PAGE,
          ...(next === null ? {} : { before: next }),
        }),
      );
      for (const change of page.changes)
        for (const entry of await entriesOf(storage, document, change))
          for (const { collection, parts } of entry.records)
            for (const { part, after } of parts) {
              if (collection !== "documents" || part !== `block:${block}`)
                continue;
              const behind =
                after === undefined
                  ? null
                  : (behindChange(change) ??
                    (await switchedTo(storage, document, block, entry)));
              if (behind && after !== undefined)
                wrote.set(blockText(after), behind);
            }
      next = page.next;
    } while (next !== null);
  }
  wrote.delete("");
  return wrote;
}

/**
 * What a paragraph has said, newest first. It is followed by its ID, so its
 * history goes on through a split, a join, a move, and out of AI text.
 */
export const loadParagraph = (
  storage: Read,
  document: string,
  block: string,
  pages = 1,
): Promise<Result<Paragraph, StorageError>> =>
  reading(async () => {
    const part = `block:${block}`;
    const changes: HistoryChange[] = [];
    let next: number | null = null;
    for (let page = 0; page < pages; page++) {
      const read: HistoryPage = await take(
        storage.history.changes({
          document,
          block,
          limit: HISTORY_PAGE,
          ...(next === null ? {} : { before: next }),
        }),
      );
      changes.push(...read.changes);
      next = read.next;
      if (next === null) break;
    }
    const writes = (
      await Promise.all(
        changes.map(async (change) =>
          (
            await entriesOf(storage, document, change)
          ).flatMap((entry) => {
            const written = entry.records
              .filter(({ collection }) => collection === "documents")
              .flatMap(({ parts }) => parts)
              .find((each) => each.part === part);
            return written ? [{ change, entry, written }] : [];
          }),
        ),
      )
    )
      .flat()
      // A change still to be read may have written before this, or after it.
      .filter(({ entry }) => next === null || entry.seq >= next)
      .sort((a, b) => newestFirst(a.entry, b.entry));
    const runs: Run[] = [];
    for (const { change, entry, written } of writes) {
      const newer = runs.at(-1);
      const goesOn =
        newer !== undefined &&
        samePart(newer.before, written.after) &&
        (newer.change.id === change.id ||
          (change.burst !== null &&
            change.burst === newer.change.burst &&
            (newer.entries[0]?.at ?? 0) - entry.at < BURST_IDLE_MS));
      if (goesOn)
        runs[runs.length - 1] = {
          ...newer,
          entries: [entry, ...newer.entries],
          before: written.before,
        };
      else
        runs.push({
          change,
          entries: [entry],
          before: written.before,
          after: written.after,
        });
    }
    const current = await orNull(storage.documents.load(document));
    const now = current ? splitRecord("documents", current).get(part) : null;
    const canPutBack = (value: JsonValue | undefined) =>
      current !== null &&
      value !== undefined &&
      !samePart(now ?? undefined, value);
    const versions = await take(
      loadVersionNames(
        storage,
        runs.map(({ change }) => change),
      ),
    );
    const wordings: Wording[] = [];
    // Oldest first, so words that come back know what wrote them.
    const wrote = new Map(await writtenElsewhere(storage, document, block));
    for (const run of [...runs].reverse()) {
      const { change, entries, before, after } = run;
      if (samePart(before, after)) continue;
      const last = entries.at(-1) as HistoryEntry;
      const text = after === undefined ? null : blockText(after);
      const behind =
        text === null
          ? null
          : (behindChange(change) ??
            (await switchedTo(storage, document, block, last)) ??
            wrote.get(text) ??
            null);
      if (behind && text) wrote.set(text, behind);
      const old = before === undefined ? null : blockText(before);
      const ref = { device: last.device, seq: last.seq };
      wordings.push({
        key: `${last.device}/${last.seq}`,
        change: change.id,
        title:
          before === undefined && change.burst !== null
            ? "First written"
            : text === null
              ? `${titleOf(change, entries, versions)}: taken out`
              : titleOf(change, entries, versions),
        who: change.who,
        at: last.at,
        version: change.version,
        text,
        ...(text === null
          ? {
              mark: "removed",
              pieces: [{ text: old ?? "", did: "removed" }],
            }
          : old === null
            ? { mark: "added", pieces: [{ text, did: "same" }] }
            : old === text
              ? { mark: "format", pieces: [{ text, did: "same" }] }
              : {
                  mark: "changed",
                  pieces: mergeCompared(compareText(old, text)),
                }),
        source: canPutBack(after)
          ? { kind: "moment", moment: { document, entry: ref, block } }
          : null,
        undoable: change.label !== null && OWN.has(change.label),
        behind,
      });
    }
    const oldest = runs.at(-1);
    const text = now === null || now === undefined ? null : blockText(now);
    const unchanged = (text !== null && wrote.get(text)) || null;
    return {
      text,
      wordings: wordings.reverse(),
      earliest:
        next === null && oldest === undefined && text !== null && unchanged
          ? { text, source: null, behind: unchanged }
          : next !== null || oldest?.before === undefined
            ? null
            : {
                text: blockText(oldest.before),
                behind: wrote.get(blockText(oldest.before)) ?? null,
                source: canPutBack(oldest.before)
                  ? {
                      kind: "before",
                      change: oldest.change.id,
                      document,
                      block,
                    }
                  : null,
              },
      more: next === null ? null : pages + 1,
    };
  });

// ------------------------------------------------------------------ Requests

export type Request =
  | { readonly kind: "request"; readonly record: ContextRequest }
  | { readonly kind: "turn"; readonly turn: AgentTurn };

/** The request behind a text, or why it can't be shown. */
export async function loadBehind(
  storage: StorageAdapter,
  behind: Behind,
): Promise<Result<Request, string>> {
  const MISSING = "The request behind this isn't on this device.";
  if (behind.kind === "request") {
    const record = await createRequestStore(storage).load(behind.request);
    return record
      .map((found): Request => ({ kind: "request", record: found }))
      .mapErr((error) =>
        error.kind === "failure" ? describeStorageError(error) : MISSING,
      );
  }
  if (behind.kind === "agent") {
    const { session, change } = behind;
    const log = await loadSessionLog(storage, session);
    if (log.isErr() && log.error.kind === "failure")
      return err(describeStorageError(log.error));
    const turn = log.isOk()
      ? sessionTurns(log.value).find(
          ({ run }) => runOrigin(session, run.index).change === change,
        )
      : undefined;
    return turn ? ok({ kind: "turn", turn }) : err(MISSING);
  }
  const madeIn = async (version: string): Promise<string | null> => {
    const part = `version:${behind.branch}/${behind.alternative}`;
    let next: number | null = null;
    do {
      const page: HistoryPage = await take(
        storage.history.changes({
          version,
          document: behind.document,
          ...(next === null ? {} : { before: next }),
        }),
      );
      // Typing changes an alternative, and never makes one with a model.
      for (const change of page.changes) {
        if (change.why.request === undefined) continue;
        const entries = await take(
          storage.history.entries(change.id, change.version),
        );
        const makes = entries.some(({ records }) =>
          records.some(
            ({ collection, key, parts }) =>
              collection === "annotations" &&
              key === branchesAnnotationId(behind.document) &&
              parts.some(
                (each) => each.part === part && each.before === undefined,
              ),
          ),
        );
        if (makes) return change.why.request;
      }
      next = page.next;
    } while (next !== null);
    return null;
  };
  const made = await reading(async () => {
    const { versions } = await take(storage.versions.list());
    for (const { id } of versions) {
      const request = await madeIn(id);
      if (request !== null) return request;
    }
    return null;
  });
  return made.isOk() && made.value !== null
    ? loadBehind(storage, { kind: "request", request: made.value })
    : err(MISSING);
}

// ------------------------------------------------------------------ Deleted

/** A document the log knows and the world no longer has. */
export interface DeletedDocument {
  readonly id: string;
  readonly title: string;
  readonly at: number;
}

/**
 * Documents that were deleted in a version, newest first. Typing can't delete
 * one, so only the other changes are read.
 */
export const loadDeleted = (
  storage: Read,
  version?: string,
): Promise<Result<readonly DeletedDocument[], StorageError>> =>
  reading(async () => {
    const found = new Map<string, DeletedDocument>();
    const seen = new Set<string>();
    let next: number | null = null;
    do {
      const page: HistoryPage = await take(
        storage.history.changes({
          limit: 500,
          ...(version === undefined ? {} : { version }),
          ...(next === null ? {} : { before: next }),
        }),
      );
      for (const change of page.changes) {
        if (change.burst !== null) continue;
        const entries = await take(
          storage.history.entries(change.id, change.version),
        );
        for (const { records, at } of [...entries].reverse())
          for (const { collection, key, after, parts } of records) {
            if (collection !== "documents" || after !== null) continue;
            if (seen.has(key)) continue;
            seen.add(key);
            const title = parts.find(({ part }) => part === "title")?.before;
            found.set(key, {
              id: key,
              title:
                ownerDeletedIn(entries, key) ??
                (typeof title === "string" ? title : ""),
              at,
            });
          }
      }
      next = page.next;
    } while (next !== null);
    for (const id of found.keys())
      if (await orNull(storage.documents.load(id))) found.delete(id);
    return [...found.values()].sort((a, b) => b.at - a.at);
  });

/** Whether a change that History offers to undo is undone already. */
export const isUndone = async (
  storage: Pick<StorageAdapter, "history">,
  change: string,
): Promise<boolean> =>
  (await undoState(storage, change)).match(
    ({ undone }) => undone,
    () => false,
  );
