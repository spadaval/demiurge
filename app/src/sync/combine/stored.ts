/**
 * Combining for a device's storage: reads what `rebase` needs, and makes of
 * its answer the one write that applies it (`SyncWrite`). Nothing is written
 * here, and a world that can't be combined is refused with both sides as they
 * were.
 */
import { err, ok, type Result, type ResultAsync, safeTry } from "neverthrow";
import {
  EMPTY_STATE,
  type HistoryEntry,
  type RecordChange,
} from "../../storage/change-log";
import type {
  AgreedRecord,
  ReceivedEntries,
  RecordKey,
  RecordWrite,
  SyncWrite,
} from "../../storage/sync-store";
import type {
  JsonValue,
  StorageAdapter,
  StorageError,
} from "../../storage/types";
import { checkStoredRecord } from "../../storage/world-file";
import { combinedProblem, storyIn, storyProblem } from "./loads";
import { conflictChanges, rebase } from "./rebase";
import {
  applyChange,
  changesBetween,
  type Held,
  type Kept,
  type KeptWorld,
  liveOf,
  liveWorld,
  nameOf,
  put,
  type RecordName,
  recordOf,
  remember,
  replay,
  stateFrom,
  type World,
  worldOf,
} from "./world";

export type CombineError =
  | { readonly kind: "storage"; readonly error: StorageError }
  /** A newer build wrote something this one can't read. */
  | { readonly kind: "newer_app" }
  /**
   * Each device has a world the app can load, and together they would make
   * one it can't.
   */
  | {
      readonly kind: "cannot_combine";
      readonly reason: string;
      /** The records in question that this device wrote in. */
      readonly clashed: readonly RecordKey[];
    }
  /** Something was written here meanwhile. */
  | { readonly kind: "busy" };

const stored = <T>(
  result: ResultAsync<T, StorageError>,
): ResultAsync<T, CombineError> =>
  result.mapErr((error) => ({ kind: "storage", error }));

// ------------------------------------------------------------------ Reading

const agreedWorld = (
  storage: StorageAdapter,
  keys?: readonly RecordKey[],
): ResultAsync<KeptWorld, CombineError> =>
  stored(storage.sync.agreed(keys)).map(
    (records) =>
      new Map(
        records.flatMap(({ collection, record, deleted, lost }) => {
          const [held] = worldOf(stateFrom([{ collection, record }])).values();
          if (held === undefined) return [];
          const { deleted: _, ...said } = held;
          const kept: Kept = {
            ...said,
            ...(deleted ? { deleted } : {}),
            ...(lost ? { lost: new Map(lost) } : {}),
          };
          return [[nameOf(collection, held.key), kept]];
        }),
      ),
  );

const agreedRecord = (kept: Kept): AgreedRecord => ({
  collection: kept.collection,
  record: recordOf(kept),
  ...(kept.deleted ? { deleted: true } : {}),
  ...(kept.lost ? { lost: [...kept.lost] } : {}),
});

const openWorld = (storage: StorageAdapter, version: string) =>
  stored(storage.versions.state(version)).map((state) =>
    worldOf(state ?? EMPTY_STATE),
  );

/** All of this device's log after `after`. */
function entriesAfter(
  storage: StorageAdapter,
  after: number,
): ResultAsync<HistoryEntry[], CombineError> {
  return safeTry(async function* () {
    const all: HistoryEntry[] = [];
    for (;;) {
      const page = yield* stored(
        storage.history.log({ after: all.at(-1)?.seq ?? after }),
      );
      if (page.length === 0) return ok(all);
      all.push(...page);
    }
  });
}

type Part = Pick<ReceivedEntries, "entries" | "starts">;

/**
 * The entries of a version as differences: combining compares records, and a
 * `start` has none. It says what the world was from there on, whatever stood
 * there before, so it changes what differs.
 */
function asDifferences(
  from: World,
  version: string,
  parts: readonly Part[],
): HistoryEntry[] {
  const world = new Map(from);
  return parts.flatMap(({ entries, starts }) =>
    entries
      .filter((entry) => entry.version === version)
      .map((entry): HistoryEntry => {
        const state =
          entry.kind === "start" &&
          starts.find(({ seq }) => seq === entry.seq)?.state;
        const { device, seq, at, change, links } = entry;
        const made: HistoryEntry = state
          ? {
              kind: "edit",
              device,
              seq,
              at,
              version,
              change,
              links,
              records: changesBetween(world, worldOf(state)),
            }
          : entry;
        for (const record of made.records) {
          const name = nameOf(record.collection, record.key);
          put(world, name, applyChange(world.get(name), record));
        }
        return made;
      }),
  );
}

// ------------------------------------------------------------------ Writing

const jsonIn = (held: Held) => recordOf(held) as Record<string, JsonValue>;

/** When each record that `entries` delete was deleted last. */
const deletionsIn = (entries: readonly HistoryEntry[]) =>
  new Map<RecordName, number>(
    entries.flatMap(({ at, records }) =>
      records
        .filter(({ after }) => after === null)
        .map(({ collection, key }) => [nameOf(collection, key), at] as const),
    ),
  );

const writeOf = (
  { collection, key }: RecordKey,
  held: Held | undefined,
  deletedAt: ReadonlyMap<RecordName, number>,
): RecordWrite => ({
  collection,
  key,
  record: held ? jsonIn(held) : null,
  deletedAt: deletedAt.get(nameOf(collection, key)) ?? 0,
});

/** The records that differ between two worlds, as the second has them. */
const writesTo = (
  from: World,
  to: World,
  deletedAt: ReadonlyMap<RecordName, number>,
): RecordWrite[] =>
  changesBetween(from, to).map((change) =>
    writeOf(change, to.get(nameOf(change.collection, change.key)), deletedAt),
  );

/** What `parts`, in the server's order, make of the records they touched. */
export interface Advanced {
  /** For the agreed records, the deleted ones among them marked. */
  readonly agreed: readonly AgreedRecord[];
  /** The same for a world that had nothing unsent. */
  readonly records: readonly RecordWrite[];
}

/**
 * Moves the agreed records past `parts`. The log is the only source, for what
 * is sent as much as for what arrives, so the records and the log can't come
 * to say different things.
 */
export function advance(
  storage: StorageAdapter,
  version: string,
  parts: readonly Part[],
): ResultAsync<Advanced, CombineError> {
  const entries = parts
    .flatMap((part) => part.entries)
    .filter((entry) => entry.version === version);
  // A start replaces the whole version, so every record may have changed.
  const keys = entries.some(({ kind }) => kind === "start")
    ? undefined
    : entries.flatMap(({ records }) => records);
  return agreedWorld(storage, keys).map((stood) => {
    const made = asDifferences(liveWorld(stood), version, parts);
    const { world } = remember(stood, made);
    const deletedAt = deletionsIn(made);
    const touched = new Map(
      made.flatMap(({ records }) =>
        records.map((record) => [
          nameOf(record.collection, record.key),
          record,
        ]),
      ),
    );
    const now = [...touched.keys()].flatMap((name) => world.get(name) ?? []);
    return {
      agreed: now.map(agreedRecord),
      records: now.map((kept) => writeOf(kept, liveOf(kept), deletedAt)),
    };
  });
}

/** The documents of the annotations `entries` touch, as any of `worlds` say. */
function documentsAbout(
  entries: readonly HistoryEntry[],
  worlds: readonly KeptWorld[],
): Record<string, string> {
  const about: Record<string, string> = {};
  for (const { records } of entries)
    for (const { collection, key } of records) {
      if (collection !== "annotations" || key in about) continue;
      for (const world of worlds) {
        const id = world
          .get(nameOf(collection, key))
          ?.parts.get("field:documentId");
        if (typeof id === "string") about[key] = id;
      }
    }
  return about;
}

/** What `SyncWrite` needs of a combination. */
export type Combined = Required<Pick<SyncWrite, "agreed">> & {
  readonly live: NonNullable<SyncWrite["live"]>;
};

/**
 * Combines what arrived with everything this device wrote after entry `sent`,
 * up to entry `last`.
 */
export function combineStored(
  storage: StorageAdapter,
  options: {
    readonly version: string;
    /** The last of this device's entries that is on the server. */
    readonly sent: number;
    /** The same when the agreed records were stored; at most `sent`. */
    readonly agreedSent: number;
    readonly last: number;
    /** All since the agreed revision, in the server's order. */
    readonly parts: readonly ReceivedEntries[];
    /** Whether an entry in `parts` is this device's own. */
    isOwn(entry: HistoryEntry): boolean;
  },
): ResultAsync<Combined, CombineError> {
  const { version, sent, agreedSent, last, parts, isOwn } = options;
  return safeTry(async function* () {
    const stood = yield* agreedWorld(storage);
    const log = yield* entriesAfter(storage, agreedSent);
    const { starts } = yield* stored(storage.sync.details(log));
    const live = yield* openWorld(storage, version);
    const before = liveWorld(stood);
    const written = asDifferences(before, version, [{ entries: log, starts }]);
    const local = replay(before, written);
    // Read in more than one step, or what is here isn't what the log says.
    // Either way nothing may be worked out from it.
    if ((yield* stored(storage.sync.place())).last !== last)
      return err<never, CombineError>({ kind: "busy" });
    const [astray] = changesBetween(local, live);
    if (astray)
      throw new Error(
        `${astray.collection}/${astray.key} is not what the change log says`,
      );

    // Entries of this device's can arrive with another's when a copy of its
    // browser profile sent them. Both had made them, so they are agreed on.
    const landed = written.filter(({ seq }) => seq <= sent);
    const agreed = remember(stood, landed).world;
    const entries = written.filter(({ seq }) => seq > sent);
    const arrived = asDifferences(before, version, parts).filter(
      (entry) => !isOwn(entry),
    );
    const kept = remember(agreed, arrived);
    const server = liveWorld(kept.world);
    if (storyProblem(storyIn(server)) !== null)
      return err<never, CombineError>({ kind: "newer_app" });
    const {
      entries: rebased,
      world,
      conflicts,
    } = rebase(agreed, kept, entries);

    const added = conflictChanges(world, conflicts, Date.now());
    const combined = replay(world, [{ records: added }]);
    const deletedAt = deletionsIn([...arrived, ...rebased]);
    const records = writesTo(live, combined, deletedAt);
    yield* check(combined, server, live, entries, records);

    const was = new Map(log.map((entry) => [entry.seq, entry]));
    const changed = rebased.filter((entry) => was.get(entry.seq) !== entry);
    return ok({
      agreed: [...kept.world]
        .filter(([name, held]) => stood.get(name) !== held)
        .map(([, held]) => agreedRecord(held)),
      live: {
        last,
        records,
        ...(changed.length > 0
          ? {
              rebased: {
                entries: changed,
                about: documentsAbout(changed, [kept.world, live, world]),
              },
            }
          : {}),
        ...(added.length > 0
          ? { added: { records: added, origin: CONFLICT_ORIGIN } }
          : {}),
      },
    });
  });
}

export const CONFLICT_ORIGIN = { who: "app", label: "listConflicts" } as const;

/** Refuses a combined world the app couldn't load. */
function check(
  combined: World,
  server: World,
  local: World,
  entries: readonly HistoryEntry[],
  records: readonly RecordWrite[],
): Result<void, CombineError> {
  const problem = combinedProblem(combined, server, local);
  const refuse = (reason: string, about: (change: RecordChange) => boolean) => {
    const clashed = new Map(
      entries
        .flatMap((entry) => entry.records)
        .filter(about)
        .map(({ collection, key }) => [
          nameOf(collection, key),
          { collection, key },
        ]),
    );
    return err<never, CombineError>({
      kind: "cannot_combine",
      reason,
      clashed: [...clashed.values()],
    });
  };
  if (problem) {
    const { record, reason } = problem;
    return refuse(reason, ({ collection, key }) =>
      record === null
        ? collection === "storyRecords"
        : nameOf(collection, key) === record,
    );
  }
  for (const { collection, key, record } of records) {
    // What the server has came through this check when it arrived.
    const name = nameOf(collection, key);
    if (record === null || combined.get(name) === server.get(name)) continue;
    const checked = checkStoredRecord(collection, record);
    if (checked.isErr())
      return refuse(
        JSON.stringify(checked.error),
        (change) => nameOf(change.collection, change.key) === name,
      );
  }
  return ok(undefined);
}
