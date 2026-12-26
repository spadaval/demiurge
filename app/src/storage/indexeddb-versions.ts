/**
 * The versions of a world in IndexedDB (`versions.ts`), and its whole change
 * log for a backup. Each function runs inside one transaction `indexeddb.ts`
 * opens. `indexeddb-history.ts` lists the stores.
 *
 * Only the open version's records are in the world's own stores. The others
 * are what the log says of them, except that one which was open before is set
 * aside exactly as it was left ("parked"): it can hold changes that sync
 * brought, which this device's log doesn't have.
 */
import {
  type ChangeOrigin,
  createReplay,
  type HistoryChange,
  type HistoryEntry,
  type LineSpan,
  lineSpans,
  NO_MARK,
  receiveEntry,
  stateDigest,
  stateOf,
  type WorldState,
} from "./change-log";
import {
  type Abort,
  add,
  askActive,
  CHANGES,
  deviceAt,
  ENTRIES,
  type LogRow,
  META,
  onSuccess,
  REVISIONS,
  readState,
  replayTo,
  STATES,
  stateOfRows,
  TOUCHES,
  type TouchRow,
  whenAll,
  within,
} from "./indexeddb-history";
import { placeOf, putState } from "./indexeddb-sync";
import { documentsIn } from "./sync-store";
import type { BatchWrite, WorldRecords } from "./types";
import {
  basesOf,
  carryCatalog,
  cleanName,
  type DroppedVersions,
  doubted,
  editVersion,
  type GitRefs,
  goesBack,
  type LogArchive,
  listVersions,
  MAIN,
  MOVED_SINCE,
  type NamedMoment,
  type NewMoment,
  NO_MOMENT,
  NO_VERSION,
  sourceOf,
  type VersionList,
  type VersionPlace,
  VersionProblem,
  type VersionStore,
  type WorldHistory,
  type WorldVersion,
  withBase,
  worldlineName,
} from "./versions";

type Run<T> = (tx: IDBTransaction, abort: Abort) => () => T;

const DETAILS = "details";
const MOMENT = "moment";
const PARKED = "parked";
const BASE = "base";
const DROPPED = "dropped";
const writer = (label: string): ChangeOrigin => ({ who: "writer", label });

// ------------------------------------------------------------------ Upgrade

/**
 * Step 13 of `upgrade`: the versions the log has met get records of their own,
 * from Git's list. It reads that list and nothing else of Git's, and changes
 * neither the list nor any record of the world, so it is safe on every world
 * however old. It writes only rows no other step has, so it doesn't matter
 * which steps ran before it.
 */
export function createVersions(tx: IDBTransaction, abort: Abort): void {
  const meta = tx.objectStore(META);
  const refs = tx.objectStore(REVISIONS).get("refs");
  const known = meta.getAllKeys(within("version"));
  const log = meta.get("log");
  whenAll([refs, known, log], abort, () => {
    const { active, renamed, versions, dropped } = carryCatalog({
      catalog: (refs.result as GitRefs | undefined)?.catalog,
      met: new Set((known.result as [string, string][]).map(([, id]) => id)),
      at: Date.now(),
    });
    meta.put(active, "active");
    for (const version of versions) meta.put(version, [DETAILS, version.id]);
    if (dropped) meta.put(dropped satisfies DroppedVersions, DROPPED);
    if (renamed !== null)
      renameToMain(tx, abort, renamed, lineSpans(log.result as LogRow));
  });
}

/**
 * Gives what the log has of version `from` to Main, in a world whose Main it
 * never met. Nothing outside this device can have seen the old ID: only Main
 * has ever synced.
 */
function renameToMain(
  tx: IDBTransaction,
  abort: Abort,
  from: string,
  spans: readonly LineSpan[],
): void {
  const meta = tx.objectStore(META);
  const is = (version: string) => (version === from ? MAIN : version);
  for (const device of new Set(spans.map((span) => span.device))) {
    const range = within(device);
    const entries = tx.objectStore(ENTRIES).openCursor(range);
    onSuccess(entries, abort, () => {
      const cursor = entries.result;
      if (!cursor) return;
      const entry = cursor.value as HistoryEntry;
      const left = "from" in entry ? entry.from : undefined;
      if (entry.version === from || left === from)
        cursor.update({
          ...entry,
          version: is(entry.version),
          ...(left === undefined ? {} : { from: is(left) }),
        });
      cursor.continue();
    });
    for (const name of [CHANGES, TOUCHES] as const) {
      const store = tx.objectStore(name);
      const rows = store.getAll(within(device, from));
      onSuccess(rows, abort, () => {
        store.delete(within(device, from));
        for (const row of rows.result) store.put({ ...row, version: MAIN });
      });
    }
    const starts = meta.getAllKeys(within("start", device, from));
    onSuccess(starts, abort, () => {
      for (const key of starts.result as [string, string, string, number][]) {
        meta.delete(key);
        meta.put(true, ["start", device, MAIN, key[3]]);
      }
    });
  }
  const known = meta.get(["version", from]);
  onSuccess(known, abort, () => {
    meta.delete(["version", from]);
    if (known.result)
      meta.put({ ...known.result, version: MAIN }, ["version", MAIN]);
  });
}

// ------------------------------------------------------------------ Reading

export const readVersions: Run<VersionList> = (tx, abort) => {
  const meta = tx.objectStore(META);
  const active = askActive(tx);
  const versions = meta.getAll(within(DETAILS));
  const moments = meta.getAll(within(MOMENT));
  const dropped = meta.get(DROPPED);
  const sources: Record<string, string> = {};
  const starts: Record<string, number> = {};
  onSuccess(dropped, abort, () => {
    for (const { id } of versions.result as WorldVersion[])
      firstStart(tx, abort, id, (start) => {
        const source = sourceOf(start);
        if (!start || source === null) return;
        sources[id] = source;
        starts[id] = start.seq;
      });
  });
  return () =>
    listVersions(
      active.read(),
      versions.result,
      moments.result,
      dropped.result ?? null,
      sources,
      starts,
    );
};

/** The entry a version began with, if this device's log has it. */
function firstStart(
  tx: IDBTransaction,
  abort: Abort,
  version: string,
  work: (start: HistoryEntry | undefined) => void,
): void {
  const meta = tx.objectStore(META);
  const log = meta.get("log");
  onSuccess(log, abort, () => {
    const row = log.result as LogRow;
    const key = meta.getKey(within("start", row.device, version));
    onSuccess(key, abort, () => {
      const seq = (
        key.result as [string, string, string, number] | undefined
      )?.[3];
      // 0 is a start without an entry (`indexeddb-history.ts`).
      if (!seq) return work(undefined);
      const entry = tx
        .objectStore(ENTRIES)
        .get([deviceAt(lineSpans(row), seq), seq]);
      onSuccess(entry, abort, () => work(entry.result));
    });
  });
}

/** `VersionStore.bases`. */
export const readBases =
  (version: string): Run<readonly WorldState[] | null> =>
  (tx, abort) => {
    const meta = tx.objectStore(META);
    const states = tx.objectStore(STATES);
    let found: (IDBRequest | null)[] | null = null;
    const details = meta.get([DETAILS, version]);
    onSuccess(details, abort, () => {
      if (!details.result) return;
      const bases = basesOf(details.result as WorldVersion);
      const rows: (IDBRequest | null)[] = bases.map(() => null);
      found = rows;
      for (const [index, base] of bases.entries()) {
        if (base === "start")
          firstStart(tx, abort, version, (start) => {
            if (start && sourceOf(start) !== null)
              rows[index] = states.getAll(within(start.device, start.seq));
          });
        else {
          const held = meta.get([BASE, base.change]);
          onSuccess(held, abort, () => {
            if (held.result)
              rows[index] = states.getAll(within(BASE, base.change));
          });
        }
      }
    });
    return () => {
      const all = found?.flatMap((rows) =>
        rows ? [stateOfRows(rows.result)] : [],
      );
      return all && all.length === found?.length ? all : null;
    };
  };

/** What a version that isn't open holds; null when there is no such version. */
function stored(
  tx: IDBTransaction,
  abort: Abort,
  version: string,
  work: (state: WorldState | null) => void,
): void {
  const parked = tx.objectStore(META).get([PARKED, version]);
  onSuccess(parked, abort, () => {
    if (!parked.result) return replayTo(tx, abort, { version }, work);
    const rows = tx.objectStore(STATES).getAll(within(PARKED, version));
    onSuccess(rows, abort, () => work(stateOfRows(rows.result)));
  });
}

/** What a version holds now, whether or not it is the one that is open. */
function current(
  tx: IDBTransaction,
  abort: Abort,
  version: string,
  work: (state: WorldState | null) => void,
): void {
  const active = askActive(tx);
  onSuccess(active.request, abort, () => {
    if (active.read() !== version) return stored(tx, abort, version, work);
    const live = readState(tx);
    whenAll(live.requests, abort, () => work(live.read()));
  });
}

export const readVersion =
  (version: string): Run<WorldState | null> =>
  (tx, abort) => {
    let found: WorldState | null = null;
    current(tx, abort, version, (state) => {
      found = state;
    });
    return () => found;
  };

// ------------------------------------------------------------------ Writing

/**
 * The changes of a version after entry `seq` of this device's log. Another
 * device's may have arrived before or after it, so all of them count.
 */
const since = (
  log: LogRow,
  changes: readonly HistoryChange[],
  version: string,
  seq = log.next,
) => {
  const own = new Set(lineSpans(log).map(({ device }) => device));
  return changes.filter(
    (change) =>
      change.version === version &&
      (change.lastSeq > seq || !own.has(change.device)),
  );
};

const labelIn = (changes: readonly HistoryChange[]) => {
  const labels = new Map(changes.map(({ id, label }) => [id, label]));
  return (id: string) => labels.get(id);
};

export const createVersion =
  ({
    id,
    name,
    from: { version: source, seq },
  }: Parameters<VersionStore["create"]>[0]): Run<void> =>
  (tx, abort) => {
    const meta = tx.objectStore(META);
    const log = meta.get("log");
    const held = meta.getAll(within(DETAILS));
    const made = seq === undefined ? [] : [tx.objectStore(CHANGES).getAll()];
    whenAll([log, held, ...made], abort, () => {
      const versions = held.result as WorldVersion[];
      const origin = versions.find((version) => version.id === source);
      if (!origin) throw new VersionProblem(NO_VERSION);
      if (versions.some((version) => version.id === id))
        throw new Error(`version ${id} is there already`);
      const at = Date.now();
      const row = log.result as LogRow;
      const changes = made.flatMap(({ result }) => result as HistoryChange[]);
      const start = (state: WorldState | null) => {
        if (state === null) throw new VersionProblem(NO_MOMENT);
        meta.put(
          {
            id,
            name: worldlineName(name, versions),
            archived: false,
            note: null,
            // One made from another version has of Main what that one had.
            base: source === MAIN ? (seq ?? row.next - 1) : origin.base,
            // Versions are listed by this, so none ties with one made before.
            createdAt: Math.max(
              at,
              ...versions.map(({ createdAt }) => createdAt + 1),
            ),
            updatedAt: at,
            // The source may have gone back since the moment this copies.
            ...(goesBack(since(row, changes, source, seq), labelIn(changes))
              ? { startInDoubt: true as const }
              : {}),
          } satisfies WorldVersion,
          [DETAILS, id],
        );
        add(tx, abort, {
          log: row,
          draft: {
            kind: "start",
            reason: "version",
            mark: NO_MARK,
            from: source,
            at,
            version: id,
            records: [],
            links: [],
          },
          origin: writer("createVersion"),
          state,
        });
      };
      if (seq === undefined) return current(tx, abort, source, start);
      if (seq >= row.next) throw new VersionProblem(NO_MOMENT);
      replayTo(tx, abort, { version: source, seq }, start);
    });
    return () => undefined;
  };

export const changeVersion =
  (id: string, change: Parameters<VersionStore["edit"]>[1]): Run<void> =>
  (tx, abort) => {
    const meta = tx.objectStore(META);
    const held = meta.getAll(within(DETAILS));
    const active = askActive(tx);
    whenAll([held, active.request], abort, () => {
      const versions = held.result as WorldVersion[];
      const version = versions.find((each) => each.id === id);
      if (!version) throw new VersionProblem(NO_VERSION);
      const list = { active: active.read(), versions };
      meta.put(editVersion(version, change, list, Date.now()), [DETAILS, id]);
    });
    return () => undefined;
  };

/** The `saveBase` of a batch, in the transaction that records its change. */
export function saveBase(
  tx: IDBTransaction,
  abort: Abort,
  {
    version,
    change,
    state,
  }: Pick<
    Extract<BatchWrite, { kind: "saveBase" }>,
    "version" | "change" | "state"
  >,
): void {
  const meta = tx.objectStore(META);
  const held = meta.get([DETAILS, version]);
  const log = meta.get("log");
  const active = askActive(tx);
  whenAll([held, log, active.request], abort, () => {
    if (!held.result) throw new VersionProblem(NO_VERSION);
    // The batch's own entry is added after this, and takes this `seq`.
    const { next: seq } = log.result as LogRow;
    meta.put(
      withBase(held.result, { change, into: active.read(), seq }, Date.now()),
      [DETAILS, version],
    );
    meta.put(true, [BASE, change]);
    putState(tx.objectStore(STATES), state, BASE, change);
  });
}

/** The `doubtBases` of a batch. */
export function doubtBases(
  tx: IDBTransaction,
  abort: Abort,
  {
    versions,
    after,
  }: Pick<Extract<BatchWrite, { kind: "doubtBases" }>, "versions" | "after">,
): void {
  const meta = tx.objectStore(META);
  for (const id of versions)
    firstStart(tx, abort, id, (start) => {
      const held = meta.get([DETAILS, id]);
      onSuccess(held, abort, () => {
        if (!held.result) throw new VersionProblem(NO_VERSION);
        const next = doubted(held.result, after, start?.seq ?? 0, Date.now());
        if (next) meta.put(next, [DETAILS, id]);
      });
    });
}

export const nameMoment =
  (moment: NewMoment): Run<void> =>
  (tx, abort) => {
    const meta = tx.objectStore(META);
    const log = meta.get("log");
    onSuccess(log, abort, () => {
      const spans = lineSpans(log.result as LogRow);
      const { seq } = moment;
      const entry = tx.objectStore(ENTRIES).get([deviceAt(spans, seq), seq]);
      onSuccess(entry, abort, () => {
        const found = entry.result as HistoryEntry | undefined;
        if (found?.change !== moment.change || found.version !== moment.version)
          throw new VersionProblem(NO_MOMENT);
        meta.put(
          {
            ...moment,
            name: cleanName(moment.name),
            at: found.at,
            updatedAt: Date.now(),
          } satisfies NamedMoment,
          [MOMENT, moment.id],
        );
      });
    });
    return () => undefined;
  };

export const unnameMoment =
  (id: string): Run<void> =>
  (tx) => {
    tx.objectStore(META).delete([MOMENT, id]);
    return () => undefined;
  };

export const dismissDropped: Run<void> = (tx) => {
  tx.objectStore(META).delete(DROPPED);
  return () => undefined;
};

/** `VersionStore.open`. `install` replaces the world's own records. */
export const openVersion =
  (
    to: string,
    expected: VersionPlace,
    install: (tx: IDBTransaction, state: WorldState) => void,
  ): Run<void> =>
  (tx, abort) => {
    const meta = tx.objectStore(META);
    const log = meta.get("log");
    const active = askActive(tx);
    const details = meta.get([DETAILS, to]);
    whenAll([log, active.request, details], abort, () => {
      const from = active.read();
      const { device, last } = placeOf(log.result, from);
      const next = details.result as WorldVersion | undefined;
      if (!next) throw new VersionProblem(NO_VERSION);
      if (next.archived)
        throw new VersionProblem("Reopen the archived worldline first.");
      if (
        expected.version !== from ||
        expected.seq !== last ||
        expected.device !== device
      )
        throw new VersionProblem(MOVED_SINCE);
      if (from === to) return;
      stored(tx, abort, to, (state) => {
        if (state === null) throw new VersionProblem(NO_VERSION);
        const live = readState(tx);
        whenAll(live.requests, abort, () => {
          const states = tx.objectStore(STATES);
          states.delete(within(PARKED, to));
          meta.delete([PARKED, to]);
          putState(states, live.read(), PARKED, from);
          meta.put(true, [PARKED, from]);
          meta.put(to, "active");
          install(tx, state);
          add(tx, abort, {
            log: log.result,
            draft: {
              kind: "checkout",
              from,
              mark: NO_MARK,
              at: Date.now(),
              version: to,
              records: [],
              links: [],
            },
            origin: writer("switchVersion"),
          });
        });
      });
    });
    return () => undefined;
  };

// ------------------------------------------------------------------ A backup

const inSpan = (spans: readonly LineSpan[], device: string, seq: number) =>
  spans.some(
    (span) => span.device === device && seq >= span.first && seq <= span.last,
  );

/** The change log whole. */
export const readArchive: Run<WorldHistory> = (tx, abort) => {
  const meta = tx.objectStore(META);
  const list = readVersions(tx, abort);
  const log = meta.get("log");
  const starts = meta.getAllKeys(within("start"));
  const parked = meta.getAllKeys(within(PARKED));
  const bases = meta.getAllKeys(within(BASE));
  const entries = tx.objectStore(ENTRIES).getAll();
  const changes = tx.objectStore(CHANGES).getAll();
  const states = tx.objectStore(STATES).getAll();
  const stateKeys = tx.objectStore(STATES).getAllKeys();
  return () => {
    const row = log.result as LogRow;
    const spans = lineSpans(row);
    const rows = new Map<string, typeof states.result>();
    const at = (...prefix: IDBValidKey[]) => JSON.stringify(prefix);
    (stateKeys.result as IDBValidKey[][]).forEach(([a, b], index) => {
      const key = at(a as string, b as string);
      const held = rows.get(key) ?? [];
      held.push(states.result[index]);
      rows.set(key, held);
    });
    const stateAt = (...prefix: IDBValidKey[]) =>
      stateOfRows(rows.get(at(...prefix)) ?? []);
    const all = entries.result as HistoryEntry[];
    const made = changes.result as HistoryChange[];
    const begun = starts.result as [string, string, string, number][];
    const archive = (
      device: string,
      of: readonly HistoryEntry[],
      has: (seq: number) => boolean,
      stateDevice: (seq: number) => string,
    ): LogArchive => {
      const wanted = new Set(of.map((e) => `${e.version}\n${e.change}`));
      return {
        device,
        entries: of,
        changes: made
          .filter(
            (change) =>
              change.device === device &&
              wanted.has(`${change.version}\n${change.id}`),
          )
          .map(({ id, version, who, why, label, burst }) => ({
            id,
            version,
            who,
            why,
            label,
            burst,
          })),
        starts: begun
          .filter(([, by, , seq]) => by === device && has(seq))
          .map(([, , version, seq]) => ({
            seq,
            version,
            state: stateAt(stateDevice(seq), seq),
          })),
      };
    };
    const own = (entry: HistoryEntry) => inSpan(spans, entry.device, entry.seq);
    const devices = new Set(
      all.filter((entry) => !own(entry)).map(({ device }) => device),
    );
    const { active, versions, moments } = list();
    return {
      active,
      versions,
      moments,
      log: {
        ...archive(
          row.device,
          all.filter(own).sort((a, b) => a.seq - b.seq),
          () => true,
          (seq) => deviceAt(spans, seq),
        ),
        line: row.line ?? [],
      },
      others: [...devices].map((device) =>
        archive(
          device,
          all.filter((entry) => entry.device === device && !own(entry)),
          (seq) => !inSpan(spans, device, seq),
          () => device,
        ),
      ),
      parked: (parked.result as [string, string][]).map(([, version]) => ({
        version,
        state: stateAt(PARKED, version),
      })),
      ...(bases.result.length > 0
        ? {
            bases: (bases.result as [string, string][]).map(([, change]) => ({
              change,
              state: stateAt(BASE, change),
            })),
          }
        : {}),
    };
  };
};

/** What an archived log says a version holds now, or null if it can't. */
export function replayArchive(
  { log }: WorldHistory,
  version: string,
): WorldState | null {
  const start = log.starts
    .filter((each) => each.version === version)
    .sort((a, b) => a.seq - b.seq)
    .at(-1);
  if (!start) return null;
  const replay = createReplay(start.state);
  for (const entry of log.entries)
    if (entry.version === version && entry.seq > start.seq) replay.apply(entry);
  return replay.state();
}

/**
 * Fills the log of a new world with a backup's, in place of its own first
 * entry. This browser goes on with the log under its own ID; what is in the
 * file stays under the one it had, as an earlier part of the same log.
 * `records` is what the world now holds. If the log doesn't lead there, it
 * goes on from those records, so it never says what the world doesn't.
 */
export function restoreArchive(
  tx: IDBTransaction,
  abort: Abort,
  history: WorldHistory,
  records: WorldRecords,
  origin: ChangeOrigin,
): void {
  const meta = tx.objectStore(META);
  const held = meta.get("log");
  onSuccess(held, abort, () => {
    const { device } = held.result as LogRow;
    const { log, others, active, versions, moments, parked, bases } = history;
    for (const name of [META, ENTRIES, CHANGES, TOUCHES, STATES])
      tx.objectStore(name).clear();
    const last = log.entries.reduce((max, { seq }) => Math.max(max, seq), 0);
    const line =
      log.device === device
        ? log.line
        : [...log.line, { device: log.device, through: last }];
    const row: LogRow = {
      device,
      next: last + 1,
      ...(line.length > 0 ? { line } : {}),
    };
    const spans = lineSpans(row);
    const live = stateOf(records);
    const everything = [log, ...others].flatMap(({ entries }) => entries);
    const documents = new Map([
      ...[
        live,
        ...parked.map(({ state }) => state),
        ...[log, ...others].flatMap(({ starts }) => starts.map((s) => s.state)),
      ].flatMap(({ annotations }) =>
        annotations.map(({ id, documentId }) => [id, documentId] as const),
      ),
      ...documentsIn(everything),
    ]);
    for (const entry of everything) tx.objectStore(ENTRIES).add(entry);
    /** Writes what `entries` are found by, under `as`. */
    const index = (
      as: string,
      of: LogArchive,
      has: (seq: number) => boolean,
    ) => {
      const made = new Map(of.changes.map((c) => [`${c.version}\n${c.id}`, c]));
      const changes = new Map<string, HistoryChange>();
      const touches = new Map<string, TouchRow>();
      for (const entry of of.entries) {
        if (!has(entry.seq)) continue;
        const { version, change, seq } = entry;
        const key = `${version}\n${change}`;
        const by = made.get(key);
        if (!by) throw new Error(`entry ${entry.device}/${seq} has no change`);
        const added = receiveEntry(entry, by, changes.get(key), (id) =>
          documents.get(id),
        );
        changes.set(key, { ...added.change, device: as });
        for (const subject of added.subjects)
          touches.set(`${key}\n${subject}`, {
            device: as,
            version,
            subject,
            change,
            last: seq,
          });
      }
      for (const change of changes.values())
        tx.objectStore(CHANGES).put(change);
      for (const touch of touches.values()) tx.objectStore(TOUCHES).put(touch);
      for (const { version, seq } of of.starts)
        if (has(seq)) meta.put(true, ["start", as, version, seq]);
    };
    index(device, log, () => true);
    // Each earlier part is also that ID's own log (`SyncStore.rename`).
    for (const span of spans)
      if (span.device !== device)
        index(span.device, log, (seq) => seq >= span.first && seq <= span.last);
    const states = tx.objectStore(STATES);
    for (const { seq, state } of log.starts)
      putState(states, state, deviceAt(spans, seq), seq);
    for (const other of others) {
      index(other.device, other, () => true);
      for (const { seq, state } of other.starts)
        putState(states, state, other.device, seq);
    }
    for (const version of versions) meta.put(version, [DETAILS, version.id]);
    for (const moment of moments) meta.put(moment, [MOMENT, moment.id]);
    for (const { version, state } of parked) {
      putState(states, state, PARKED, version);
      meta.put(true, [PARKED, version]);
    }
    for (const { change, state } of bases ?? []) {
      putState(states, state, BASE, change);
      meta.put(true, [BASE, change]);
    }
    meta.put(active, "active");
    meta.put(row, "log");
    const said = replayArchive(history, active);
    if (said && stateDigest(said) === stateDigest(live)) return;
    add(tx, abort, {
      log: row,
      draft: {
        kind: "start",
        reason: "file",
        mark: NO_MARK,
        at: Date.now(),
        version: active,
        records: [],
        links: [],
      },
      origin,
      state: live,
    });
  });
}
