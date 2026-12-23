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
  OutlivedRecord,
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
import { stillHeld } from "./merge";
import { conflictChanges, rebase } from "./rebase";
import {
  applyChange,
  changesBetween,
  type Held,
  nameOf,
  put,
  type RecordName,
  recordOf,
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

const heldAsWorld = (
  records: readonly OutlivedRecord[],
): Map<RecordName, Held> =>
  new Map(
    records.map(({ parts, ...held }) => [
      nameOf(held.collection, held.key),
      { ...held, parts: new Map(parts) },
    ]),
  );

const outlivedOf = (world: World): OutlivedRecord[] =>
  [...world.values()].map(({ parts, ...held }) => ({
    ...held,
    parts: [...parts],
  }));

const agreedWorld = (storage: StorageAdapter) =>
  stored(storage.sync.agreed()).map((records) => worldOf(stateFrom(records)));

const liveWorld = (storage: StorageAdapter, version: string) =>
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

/**
 * The records this device deleted, sent, and has brought back by undoing that,
 * as they were when it deleted them, where `server` has them again for an edit
 * of another device's. That text is the last both had in common. Without it
 * every paragraph brought back would pass for writing of this device's, and
 * stand over the other's edit.
 */
function undoneDeletions(
  storage: StorageAdapter,
  options: {
    readonly agreed: World;
    readonly server: World;
    readonly entries: readonly HistoryEntry[];
    readonly version: string;
    readonly sent: number;
  },
): ResultAsync<Map<RecordName, Held>, CombineError> {
  const { agreed, server, entries, version, sent } = options;
  return safeTry(async function* () {
    const found = new Map<RecordName, Held>();
    for (const { change, records } of entries) {
      const undo = /^undo\/(\d+)\/(.*)$/s.exec(change);
      const names = new Set(
        records
          .filter(({ before }) => before === null)
          .map(({ collection, key }) => nameOf(collection, key))
          .filter((name) => server.has(name) && !agreed.has(name)),
      );
      if (undo === null || names.size === 0) continue;
      const [, times, undone = ""] = undo;
      // Taking back an undo is a change of the same name with the next number.
      const earlier = [undone];
      for (let nth = 1; nth < Number(times); nth++)
        earlier.push(`undo/${nth}/${undone}`);
      const past: HistoryEntry[] = [];
      for (const id of earlier)
        past.push(...(yield* stored(storage.history.entries(id, version))));
      for (const entry of past.sort((a, b) => a.seq - b.seq)) {
        if (entry.seq > sent) continue;
        for (const { collection, key, before, after, parts } of entry.records) {
          const name = nameOf(collection, key);
          if (after !== null || before === null || !names.has(name)) continue;
          found.set(name, {
            collection,
            key,
            at: before,
            parts: new Map(
              parts.flatMap(({ part, before: value }) =>
                value === undefined ? [] : [[part, value] as const],
              ),
            ),
          });
        }
      }
    }
    return ok(found);
  });
}

// ------------------------------------------------------------------ Writing

const jsonIn = (held: Held) => recordOf(held) as Record<string, JsonValue>;

/** The records that differ between two worlds, as the second has them. */
const writesTo = (
  from: World,
  to: World,
  deletedAt: ReadonlyMap<RecordName, number>,
): RecordWrite[] =>
  changesBetween(from, to).map(({ collection, key }) => {
    const name = nameOf(collection, key);
    const held = to.get(name);
    return {
      collection,
      key,
      record: held ? jsonIn(held) : null,
      deletedAt: deletedAt.get(name) ?? 0,
    };
  });

/** The documents of the annotations `entries` touch, as any of `worlds` say. */
function documentsAbout(
  entries: readonly HistoryEntry[],
  worlds: readonly World[],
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
export type Combined = Required<Pick<SyncWrite, "agreed" | "outlived">> & {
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
    const live = yield* liveWorld(storage, version);
    const written = asDifferences(stood, version, [{ entries: log, starts }]);
    const local = replay(stood, written);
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
    const agreed = replay(stood, landed);
    const kept = heldAsWorld(yield* stored(storage.sync.outlived()));
    const known = landed.length
      ? stillHeld(agreed, live, new Map(), kept)
      : kept;
    const entries = written.filter(({ seq }) => seq > sent);
    const arrived = asDifferences(stood, version, parts).filter(
      (entry) => !isOwn(entry),
    );
    const server = replay(agreed, arrived);
    if (storyProblem(storyIn(server)) !== null)
      return err<never, CombineError>({ kind: "newer_app" });
    const undone = yield* undoneDeletions(storage, {
      agreed,
      server,
      entries,
      version,
      sent,
    });
    const {
      entries: rebased,
      world,
      conflicts,
      outlived,
    } = rebase(agreed, arrived, entries, new Map([...undone, ...known]));

    const added = conflictChanges(world, conflicts, Date.now());
    const combined = replay(world, [{ records: added }]);
    const deletedAt = new Map<RecordName, number>();
    for (const { at, records } of [...arrived, ...rebased])
      for (const { collection, key, after } of records)
        if (after === null) deletedAt.set(nameOf(collection, key), at);
    const records = writesTo(live, combined, deletedAt);
    yield* check(combined, server, live, entries, records);

    const was = new Map(log.map((entry) => [entry.seq, entry]));
    const changed = rebased.filter((entry) => was.get(entry.seq) !== entry);
    return ok({
      agreed: writesTo(stood, server, deletedAt),
      outlived: outlivedOf(outlived),
      live: {
        last,
        records,
        ...(changed.length > 0
          ? {
              rebased: {
                entries: changed,
                about: documentsAbout(changed, [agreed, server, live, world]),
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

/**
 * What to remember once this device's own entries have landed, and `agreed`
 * are the records they changed on the server.
 */
export function outlivedAfter(
  storage: StorageAdapter,
  version: string,
  agreed: readonly RecordWrite[],
): ResultAsync<OutlivedRecord[], CombineError> {
  return safeTry(async function* () {
    const kept = yield* stored(storage.sync.outlived());
    // Only taking in what others wrote adds to it.
    if (kept.length === 0) return ok([]);
    const world = new Map(yield* agreedWorld(storage));
    for (const { collection, key, record } of agreed) {
      const name = nameOf(collection, key);
      const [held] = record
        ? worldOf({ ...EMPTY_STATE, [collection]: [record] }).values()
        : [];
      put(world, name, held);
    }
    const live = yield* liveWorld(storage, version);
    return ok(outlivedOf(stillHeld(world, live, new Map(), heldAsWorld(kept))));
  });
}
