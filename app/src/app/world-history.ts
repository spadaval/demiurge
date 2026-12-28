/**
 * What Worldlines shows of the world's history: its changes, the world as it was
 * at a moment, and how two states differ (docs/rebuild/history.md,
 * "Worldlines"). It reads the log and changes nothing.
 */
import { err, ok, type Result } from "neverthrow";
import {
  type ChangeWho,
  diffStates,
  EMPTY_STATE,
  type HistoryChange,
  type HistoryEntry,
  type WorldState,
} from "~/storage/change-log";
import type { StorageAdapter, StorageError } from "~/storage/types";
import { storyFromRecords, storyRecordId } from "~/story/store";
import { keepersOf } from "~/undo/beats";
import { describeChange, type Names, type ShownRecord } from "~/undo/describe";
import { changeTitle, loadVersionNames, WHO } from "./document-history";
import { day } from "./history-time";
import { loadAnnotated, ReadProblem, unwrap } from "./undo";

type Read = Pick<StorageAdapter, "history" | "versions" | "annotations">;

const reading = async <T>(
  work: () => Promise<T>,
): Promise<Result<T, StorageError>> => {
  try {
    return ok(await work());
  } catch (cause) {
    if (!(cause instanceof ReadProblem)) throw cause;
    return err(cause.error);
  }
};

// ------------------------------------------------------------------ Changes

/** One thing somebody did to the world, or typing that belongs together. */
export interface WorldRow {
  /** Its newest change's ID. */
  readonly key: string;
  /** Its changes, newest first. Only typing has several. */
  readonly changes: readonly HistoryChange[];
  readonly who: ChangeWho;
  readonly title: string;
  /** What it touched; null for what touched none of the writer's records. */
  readonly detail: string | null;
  readonly startedAt: number;
  readonly endedAt: number;
  /** The moment right after it, and the change of the entry there. */
  readonly seq: number;
}

export interface WorldRows {
  readonly rows: readonly WorldRow[];
  /** Pass as `before` for earlier ones; null when there are none. */
  readonly next: number | null;
}

/** Changes read in one step, and shown at first. */
export const WORLD_PAGE = 40;
/** How far one press looks for the agent's changes before it says so. */
const LOOKED_AT = 1_000;
/** Typing goes on over a pause this long, for a reader of the whole world. */
const TYPING_GAP_MS = 30 * 60_000;

/** Whether a model made it: a run of the story agent, or generated text. */
export const byAgent = ({ who }: Pick<HistoryChange, "who">) =>
  who === "agent" || who === "generation";

/** The names of what a version holds. */
export const namesOf = (state: WorldState): Names => ({
  rows: new Map(state.storyRecords.map((row) => [row.id, row])),
  documents: new Map(state.documents.map((d) => [d.id, d])),
  keepers: keepersOf(state.annotations),
});

/** A few things are named; more are counted. */
const NAMED = 3;

function detailOf(
  entries: readonly HistoryEntry[],
  names: Names,
  annotated: ReadonlyMap<string, string>,
): string | null {
  const shown = describeChange(entries, names, annotated);
  if (shown === null)
    return entries.some(({ records }) =>
      records.some(({ collection }) => collection === "talkRecords"),
    )
      ? "A conversation"
      : null;
  const said = [...new Set(shown.records.map(({ name }) => name))];
  return said.length > NAMED ? shown.summary : said.join(", ");
}

const sameTyping = (newer: WorldRow, older: HistoryChange) => {
  const { burst, who } = newer.changes[0] as HistoryChange;
  return (
    burst !== null &&
    burst === older.burst &&
    who === older.who &&
    newer.startedAt - older.endedAt < TYPING_GAP_MS
  );
};

/** A page of a version's changes, newest first. */
export const loadWorldRows = (
  storage: Read,
  options: {
    readonly version: string;
    readonly names: Names;
    readonly agentOnly: boolean;
    readonly before?: number;
  },
): Promise<Result<WorldRows, StorageError>> =>
  reading(async () => {
    const { version, names, agentOnly } = options;
    let before = options.before;
    let next: number | null = null;
    const found: HistoryChange[] = [];
    for (let looked = 0; looked < LOOKED_AT; ) {
      const page = unwrap(
        await storage.history.changes({
          version,
          limit: agentOnly ? WORLD_PAGE * 5 : WORLD_PAGE,
          ...(before === undefined ? {} : { before }),
        }),
      );
      looked += page.changes.length;
      next = page.next;
      for (const change of page.changes)
        if (!agentOnly || byAgent(change)) found.push(change);
      if (next === null || found.length >= WORLD_PAGE || !agentOnly) break;
      before = next;
    }
    const read = await Promise.all(
      found.map(async (change) =>
        unwrap(await storage.history.entries(change.id, version)),
      ),
    );
    const annotated = await loadAnnotated(storage, read.flat());
    const versions = unwrap(await loadVersionNames(storage, found));
    const rows: { row: WorldRow; entries: readonly HistoryEntry[] }[] = [];
    found.forEach((change, i) => {
      const entries = read[i] as readonly HistoryEntry[];
      const newer = rows.at(-1);
      if (newer && sameTyping(newer.row, change)) {
        const all = [...entries, ...newer.entries];
        rows[rows.length - 1] = {
          entries: all,
          row: {
            ...newer.row,
            changes: [...newer.row.changes, change],
            startedAt: change.startedAt,
            detail: detailOf(all, names, annotated),
          },
        };
        return;
      }
      rows.push({
        entries,
        row: {
          key: change.id,
          changes: [change],
          who: change.who,
          title: changeTitle(change, versions),
          detail: detailOf(entries, names, annotated),
          startedAt: change.startedAt,
          endedAt: change.endedAt,
          seq: change.lastSeq,
        },
      });
    });
    return { rows: rows.map(({ row }) => row), next };
  });

export interface Group {
  readonly who: string;
  readonly rows: WorldRow[];
}
export interface Day {
  readonly name: string;
  readonly groups: Group[];
}

/** By day, and in a day by who: a run of one maker's changes is one group. */
export function daysOf(rows: readonly WorldRow[]): readonly Day[] {
  const days: Day[] = [];
  for (const row of rows) {
    const name = day(row.endedAt);
    let last = days.at(-1);
    if (last?.name !== name) {
      last = { name, groups: [] };
      days.push(last);
    }
    const who = byAgent(row) ? "Agent" : WHO[row.who];
    const group = last.groups.at(-1);
    if (group?.who === who) group.rows.push(row);
    else last.groups.push({ who, rows: [row] });
  }
  return days;
}

/** What a row's changes did, record by record. */
export const loadRecords = (
  storage: Read,
  { changes }: WorldRow,
  names: Names,
): Promise<Result<readonly ShownRecord[], StorageError>> =>
  reading(async () => {
    const entries: HistoryEntry[] = [];
    for (const { id, version } of [...changes].reverse())
      entries.push(...unwrap(await storage.history.entries(id, version)));
    const annotated = await loadAnnotated(storage, entries);
    return describeChange(entries, names, annotated)?.records ?? [];
  });

// ------------------------------------------------------------------ States

/** Everything of one kind: every scene, or every character. */
export interface KindView {
  readonly kind: string;
  readonly things: readonly ThingView[];
}

/** One scene or article, with every record about it. */
export interface ThingView {
  readonly key: string;
  readonly name: string;
  readonly did: ShownRecord["did"];
  readonly records: readonly ShownRecord[];
}

/** What is in `after` and not in `before`, and the reverse, by what it is of. */
export function compareStates(
  before: WorldState,
  after: WorldState,
): readonly KindView[] {
  const annotated = new Map(
    [...before.annotations, ...after.annotations].map((record) => [
      record.id,
      record.documentId,
    ]),
  );
  const [was, is] = [namesOf(before), namesOf(after)];
  const shown = describeChange(
    [
      {
        kind: "edit",
        device: "",
        seq: 1,
        at: 0,
        version: "",
        change: "",
        links: [],
        records: diffStates(before, after),
      },
    ],
    {
      rows: new Map([...was.rows, ...is.rows]),
      documents: new Map([...was.documents, ...is.documents]),
    },
    annotated,
  );
  const kinds = new Map<string, Map<string, ShownRecord[]>>();
  for (const record of shown?.records ?? []) {
    const things = kinds.get(record.kind) ?? new Map<string, ShownRecord[]>();
    kinds.set(record.kind, things);
    const records = things.get(record.name) ?? [];
    things.set(record.name, records);
    records.push(record);
  }
  const order = new Map(
    storyFromRecords([...after.storyRecords])
      .map(({ scenes }) => scenes)
      .unwrapOr([])
      .map(({ id }, i) => [`storyRecords/${storyRecordId("scene", id)}`, i]),
  );
  const placeOf = ({ records }: ThingView) =>
    Math.min(
      ...records.map(({ key }) => order.get(key) ?? Number.POSITIVE_INFINITY),
    );
  return [...kinds]
    .map(([kind, things]) => ({
      kind,
      things: [...things]
        .map(
          ([name, records]): ThingView => ({
            key: records[0]?.key ?? name,
            name,
            did: records.every(({ did }) => did === "added")
              ? "added"
              : records.every(({ did }) => did === "removed")
                ? "removed"
                : "changed",
            records,
          }),
        )
        .sort((a, b) => compareNumbers(placeOf(a), placeOf(b))),
    }))
    .sort((a, b) => Number(b.kind === "Scene") - Number(a.kind === "Scene"));
}

/** Two without a place stay as they are; their difference isn't a number. */
const compareNumbers = (a: number, b: number) => (a === b ? 0 : a - b);

/** Everything a world held. */
export const describeState = (state: WorldState) =>
  compareStates(EMPTY_STATE, state);
