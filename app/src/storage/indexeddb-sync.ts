/**
 * What sync keeps in IndexedDB, and its writes (`sync-store.ts`). Each
 * function here runs inside one transaction `indexeddb.ts` opens.
 *
 *     syncState        "state": `SyncState`; none while the world doesn't sync
 *                      "bodies": `BodyProgress`; none before the first is sent
 *     syncRevisions    by rev: `StoredRevision`
 *     syncRecords      [collection, key]: `AgreedRecord`
 *
 * Entries of other devices go into the change log's own stores under their
 * own device, indexed as `indexeddb-history.ts` indexes this device's.
 */
import {
  type ChangeMade,
  type HistoryChange,
  type HistoryEntry,
  LOGGED_COLLECTIONS,
  lineSpans,
  type RecordChange,
  receiveEntry,
  type WorldState,
} from "./change-log";
import {
  type Abort,
  add,
  askActive,
  BY_CHANGE,
  CHANGES,
  ENTRIES,
  getChange,
  HISTORY_STORES,
  type LogRow,
  META,
  onSuccess,
  REVISIONS,
  readState,
  STATES,
  type StateRow,
  stateOfRows,
  TOUCHES,
  type TouchRow,
  whenAll,
  within,
} from "./indexeddb-history";
import { doubtBases } from "./indexeddb-versions";
import { syncedKey } from "./internal";
import {
  type AgreedRecord,
  agreedKey,
  type BodyProgress,
  checkRebased,
  checkReceived,
  documentsIn,
  type EntryDetails,
  type LogPlace,
  type RebasedEntries,
  type ReceivedEntries,
  type RecordKey,
  type RecordWrite,
  type StoredRevision,
  SyncMoved,
  type SyncState,
  type SyncWrite,
  sameState,
  touchesOf,
} from "./sync-store";
import type { AnnotationRecord, JsonValue } from "./types";

export const STATE = "syncState";
const REVISION_ROWS = "syncRevisions";
const AGREED = "syncRecords";
/** Only a world made at `DB_VERSION` 14 ever had it, and always empty. */
const OUTLIVED = "syncOutlived";
export const SYNC_STORES = [STATE, REVISION_ROWS, AGREED] as const;
export type SyncStoreName = (typeof SYNC_STORES)[number];

/** Every store a sync write can touch, but for the tombstones. */
export const SYNC_WRITE_STORES = [
  ...SYNC_STORES,
  ...HISTORY_STORES,
  ...LOGGED_COLLECTIONS,
  REVISIONS,
] as const;

/** Step 12 of `upgrade`: a world that doesn't sync has all three empty. */
export function createSync(db: IDBDatabase): void {
  db.createObjectStore(STATE);
  db.createObjectStore(REVISION_ROWS, { keyPath: "rev" });
  db.createObjectStore(AGREED);
}

/** Step 14 of `upgrade`, which step 15 takes back. */
export function createOutlived(db: IDBDatabase): void {
  db.createObjectStore(OUTLIVED);
}

/**
 * Step 15 of `upgrade`: agreed records say themselves what was deleted. Those
 * from before stay as they are, for they are all records that are there.
 */
export function removeOutlived(db: IDBDatabase): void {
  db.deleteObjectStore(OUTLIVED);
}

/** Writes a record or its tombstone, as every other write of one does. */
export type WriteRecord = (tx: IDBTransaction, write: RecordWrite) => void;

// ------------------------------------------------------------------ Reading

type Read<T> = (tx: IDBTransaction, abort: Abort) => () => T;

export const readSyncState: Read<SyncState | null> = (tx) => {
  const state = tx.objectStore(STATE).get("state");
  return () => state.result ?? null;
};

export const readBodies: Read<BodyProgress | null> = (tx) => {
  const found = tx.objectStore(STATE).get("bodies");
  return () => found.result ?? null;
};

export const placeOf = (log: LogRow, version: string): LogPlace => ({
  device: log.device,
  last: log.next - 1,
  version,
  line: log.line ?? [],
});

export const readPlace: Read<LogPlace> = (tx) => {
  const log = tx.objectStore(META).get("log");
  const active = askActive(tx);
  return () => placeOf(log.result, active.read());
};

export const readAgreed =
  (keys?: readonly RecordKey[]): Read<AgreedRecord[]> =>
  (tx) => {
    const store = tx.objectStore(AGREED);
    if (keys === undefined) {
      const all = store.getAll();
      return () => all.result;
    }
    const found = keys.map(({ collection, key }) =>
      store.get([collection, key]),
    );
    return () => found.flatMap(({ result }) => result ?? []);
  };

export const readRevisions: Read<StoredRevision[]> = (tx) => {
  const all = tx.objectStore(REVISION_ROWS).getAll();
  return () => all.result;
};

export const readRange =
  (range: {
    readonly device: string;
    readonly first: number;
    readonly last: number;
  }): Read<HistoryEntry[]> =>
  (tx) => {
    const { device, first, last } = range;
    const found = tx
      .objectStore(ENTRIES)
      .getAll(IDBKeyRange.bound([device, first], [device, last]));
    return () => found.result;
  };

const changeKey = ({
  device,
  version,
  change,
}: Pick<HistoryEntry, "device" | "version" | "change">) => [
  device,
  version,
  change,
];

export const readDetails =
  (entries: readonly HistoryEntry[]): Read<EntryDetails> =>
  (tx) => {
    const keys = new Map(
      entries.map((entry) => [JSON.stringify(changeKey(entry)), entry]),
    );
    const changes = [...keys.values()].map((entry) =>
      tx.objectStore(CHANGES).get(changeKey(entry)),
    );
    const starts = entries
      .filter(({ kind }) => kind === "start")
      .map(({ device, seq }) => ({
        seq,
        rows: tx.objectStore(STATES).getAll(within(device, seq)),
      }));
    return () => ({
      changes: changes.map(({ result }): ChangeMade => {
        const { id, version, who, why, label, burst } = result as HistoryChange;
        return { id, version, who, why, label, burst };
      }),
      starts: starts.map(({ seq, rows }) => ({
        seq,
        state: stateOfRows(rows.result),
      })),
    });
  };

// ------------------------------------------------------------------ Writing

const rowsOf = (state: WorldState): (StateRow & { key: string })[] =>
  LOGGED_COLLECTIONS.flatMap((collection) =>
    state[collection].map((record) => ({
      collection,
      record,
      key: syncedKey(collection, record),
    })),
  );

export function putState(
  store: IDBObjectStore,
  state: WorldState,
  ...prefix: IDBValidKey[]
): void {
  for (const { collection, record, key } of rowsOf(state))
    store.put({ collection, record } satisfies StateRow, [
      ...prefix,
      collection,
      key,
    ]);
}

function putAgreed(tx: IDBTransaction, records: readonly AgreedRecord[]): void {
  const store = tx.objectStore(AGREED);
  for (const agreed of records)
    store.put(agreed, [agreed.collection, agreedKey(agreed)]);
}

/** `SyncStore.begin`. */
export const beginSync =
  (token: string, name: string): Read<SyncState> =>
  (tx, abort) => {
    const held = tx.objectStore(STATE).get("state");
    const place = readPlace(tx, abort);
    const live = readState(tx);
    let state: SyncState | undefined;
    whenAll([held, ...live.requests], abort, () => {
      if (held.result !== undefined) throw new SyncMoved();
      const { last, version } = place();
      state = {
        token,
        world: null,
        version,
        agreed: 0,
        sent: 0,
        upload: { through: last, name },
        log: null,
      };
      tx.objectStore(STATE).put(state, "state");
      putState(tx.objectStore(AGREED), live.read());
    });
    return () => state as SyncState;
  };

/** `SyncStore.open`. */
export const openSynced =
  (
    options: {
      readonly state: SyncState;
      readonly records: WorldState;
      readonly deleted?: readonly AgreedRecord[];
      readonly device?: string;
    },
    write: WriteRecord,
  ): Read<void> =>
  (tx, abort) => {
    const { state, records, deleted = [] } = options;
    const meta = tx.objectStore(META);
    const held = tx.objectStore(STATE).get("state");
    const log = meta.get("log");
    const active = askActive(tx);
    const live = readState(tx);
    whenAll([held, log, active.request, ...live.requests], abort, () => {
      const { device: was, last, version } = placeOf(log.result, active.read());
      if (
        held.result !== undefined ||
        last !== 1 ||
        version !== state.version ||
        rowsOf(live.read()).length > 0
      )
        throw new SyncMoved();
      // The one entry says an empty world was made here, and nothing follows
      // from it: no other device needs to hear of it.
      for (const store of [ENTRIES, CHANGES, TOUCHES, STATES])
        tx.objectStore(store).clear();
      meta.delete(["start", was, version, 1]);
      const device = options.device ?? was;
      meta.put({ device, next: 1 } satisfies LogRow, "log");
      meta.put(true, ["start", device, version, 0]);
      putState(tx.objectStore(STATES), records, device, 0);
      putState(tx.objectStore(AGREED), records);
      putAgreed(tx, deleted);
      tx.objectStore(STATE).put(state, "state");
      for (const { collection, record, key } of rowsOf(records))
        write(tx, {
          collection,
          key,
          record: record as unknown as JsonValue,
          deletedAt: 0,
        });
    });
    return () => undefined;
  };

/** `SyncStore.write`. */
export const writeSync =
  (
    { from, to, revisions = [], agreed = [], received = [], live }: SyncWrite,
    write: WriteRecord,
  ): Read<void> =>
  (tx, abort) => {
    const held = tx.objectStore(STATE).get("state");
    const place = readPlace(tx, abort);
    const log = tx.objectStore(META).get("log");
    // Asked for last, so that the place has been read too.
    const ready = tx.objectStore(STATE).count();
    whenAll([held, ready], abort, () => {
      const { last, version } = place();
      if (
        !sameState(held.result, from) ||
        (live && (live.last !== last || version !== from.version))
      )
        throw new SyncMoved();
      tx.objectStore(STATE).put(to, "state");
      for (const { rev, device, first, last } of revisions)
        tx.objectStore(REVISION_ROWS).put({
          rev,
          device,
          first,
          last,
        } satisfies StoredRevision);
      putAgreed(tx, agreed);
      // One at a time: two pushes can carry parts of the same change.
      const next = (index: number) => {
        const entries = received[index];
        if (entries) receive(tx, abort, entries, () => next(index + 1));
      };
      next(0);
      if (!live) return;
      for (const record of live.records) write(tx, record);
      const row = log.result as LogRow;
      if (live.rebased) rewrite(tx, abort, row, live.rebased);
      if (live.doubts) doubtBases(tx, abort, live.doubts);
      if (live.added)
        add(tx, abort, {
          log: row,
          draft: {
            kind: "edit",
            at: Date.now(),
            version,
            records: live.added.records,
            links: [],
          },
          origin: live.added.origin,
          documentOf: (id) => documentsAbout(live.added?.records).get(id),
        });
    });
    return () => undefined;
  };

const documentsAbout = (records: readonly RecordChange[] = []) =>
  documentsIn([{ records }]);

/**
 * Puts entries of this device's in place of the ones with their names. What a
 * change is found by comes from its entries, so that is worked out again.
 */
function rewrite(
  tx: IDBTransaction,
  abort: Abort,
  log: LogRow,
  { entries, about }: RebasedEntries,
): void {
  const store = tx.objectStore(ENTRIES);
  const now = new Map(entries.map((entry) => [entry.seq, entry]));
  const held = entries.map(({ device, seq }) => store.get([device, seq]));
  const spans = lineSpans(log);
  const changes = [
    ...new Map(
      entries.map(({ version, change }) => [
        `${version}\n${change}`,
        { version, change },
      ]),
    ).values(),
  ].map(({ version, change }) => ({
    version,
    change,
    entries: getChange(tx, spans, version, change),
  }));
  // Asked for last, so that every read above has been answered.
  const ready = store.count([log.device, 0]);
  whenAll([ready], abort, () => {
    const touches = tx.objectStore(TOUCHES);
    entries.forEach((entry, index) => {
      const was = held[index]?.result as HistoryEntry | undefined;
      checkRebased(was, entry);
      store.put(entry);
      if (was?.kind !== "start" || entry.kind === "start") return;
      const { device, version, seq } = entry;
      tx.objectStore(META).delete(["start", log.device, version, seq]);
      tx.objectStore(STATES).delete(within(device, seq));
    });
    for (const { version, change, entries } of changes) {
      const was = entries();
      const next = was.map((entry) => now.get(entry.seq) ?? entry);
      const documents = documentsIn([...was, ...next]);
      const documentOf = (id: string) => about[id] ?? documents.get(id);
      const { device } = log;
      const left = touchesOf(next, documentOf);
      for (const subject of touchesOf(was, documentOf).keys())
        if (!left.has(subject))
          touches.delete([device, version, subject, change]);
      for (const [subject, last] of left)
        touches.put({
          device,
          version,
          subject,
          change,
          last,
        } satisfies TouchRow);
    }
  });
}

/** Adds another device's entries to the log, and calls `done`. */
function receive(
  tx: IDBTransaction,
  abort: Abort,
  received: ReceivedEntries,
  done: () => void,
): void {
  checkReceived(received);
  const { device, entries, changes, starts, about } = received;
  const store = tx.objectStore(CHANGES);
  const made = new Map(changes.map((c) => [`${c.version}\n${c.id}`, c]));
  const held = changes.map((change) =>
    store.get([device, change.version, change.id]),
  );
  whenAll(held, abort, () => {
    const now = new Map<string, HistoryChange>();
    /** The last entry this device already had of each change. */
    const before = new Map<string, number>();
    held.forEach(({ result }, index) => {
      const change = changes[index];
      if (result === undefined || change === undefined) return;
      const id = `${change.version}\n${change.id}`;
      now.set(id, result);
      before.set(id, (result as HistoryChange).lastSeq);
    });
    const touched = new Map<string, TouchRow>();
    for (const entry of entries) {
      const { seq, version, change } = entry;
      const id = `${version}\n${change}`;
      const of = made.get(id) as ChangeMade;
      tx.objectStore(ENTRIES).add(entry);
      const added = receiveEntry(entry, of, now.get(id), (key) => about[key]);
      now.set(id, added.change);
      for (const subject of added.subjects)
        touched.set(`${id}\n${subject}`, {
          device,
          version,
          subject,
          change,
          last: seq,
        });
    }
    for (const change of now.values()) store.put(change);
    const touches = tx.objectStore(TOUCHES);
    for (const row of touched.values()) {
      const later = before.get(`${row.version}\n${row.change}`) ?? 0;
      if (later < row.last) {
        touches.put(row);
        continue;
      }
      // Later entries of the change are here already, so its touch may be too.
      const known = touches.get([device, row.version, row.subject, row.change]);
      onSuccess(known, abort, () => {
        const last = (known.result as TouchRow | undefined)?.last ?? 0;
        if (last < row.last) touches.put(row);
      });
    }
    for (const { seq, state } of starts) {
      const start = entries.find((entry) => entry.seq === seq) as HistoryEntry;
      tx.objectStore(META).put(true, ["start", device, start.version, seq]);
      putState(tx.objectStore(STATES), state, device, seq);
    }
    done();
  });
}

/**
 * `SyncStore.rename`. The new ID gets the changes, touches and starts of the
 * whole log, so that every reader finds them as before. What the old ID keeps
 * is rebuilt from the entries that stay with it: it is another device's log
 * from here on, and goes on arriving.
 */
export const renameDevice =
  (options: {
    readonly was: string;
    readonly device: string;
    readonly after: number;
  }): Read<void> =>
  (tx, abort) => {
    const { was, device, after } = options;
    const meta = tx.objectStore(META);
    const log = meta.get("log");
    const changes = tx.objectStore(CHANGES).getAll(within(was));
    const touches = tx.objectStore(TOUCHES).getAll(within(was));
    const starts = meta.getAllKeys(within("start", was));
    const moving = tx
      .objectStore(ENTRIES)
      .getAll(IDBKeyRange.bound([was, after], [was, []], true));
    const annotations = tx.objectStore("annotations").getAll();
    whenAll([log, changes, touches, starts, moving, annotations], abort, () => {
      const row = log.result as LogRow;
      if (row.device !== was) throw new SyncMoved();
      const from = lineSpans(row).at(-1)?.first ?? 0;
      const rows = changes.result as HistoryChange[];
      const touched = touches.result as TouchRow[];
      for (const change of rows)
        tx.objectStore(CHANGES).put({ ...change, device });
      for (const touch of touched)
        tx.objectStore(TOUCHES).put({ ...touch, device });

      for (const entry of moving.result as HistoryEntry[]) {
        tx.objectStore(ENTRIES).delete([was, entry.seq]);
        tx.objectStore(ENTRIES).add({ ...entry, device });
      }
      for (const key of starts.result as [string, string, string, number][]) {
        const [, , version, seq] = key;
        meta.put(true, ["start", device, version, seq]);
        // It stays with the ID its entry is under, or an earlier one's.
        if (seq >= from && seq <= after) continue;
        meta.delete(key);
        if (seq < from) continue;
        const state = tx.objectStore(STATES).getAll(within(was, seq));
        onSuccess(state, abort, () => {
          tx.objectStore(STATES).delete(within(was, seq));
          putState(
            tx.objectStore(STATES),
            stateOfRows(state.result),
            device,
            seq,
          );
        });
      }

      const mixed = rows.filter(
        ({ firstSeq, lastSeq }) => firstSeq < from || lastSeq > after,
      );
      const entries = mixed.map(({ version, id }) =>
        tx.objectStore(ENTRIES).index(BY_CHANGE).getAll([was, version, id]),
      );
      whenAll(entries, abort, () => {
        const of = (change: HistoryChange) => `${change.version}\n${change.id}`;
        const stale = new Set(mixed.map(of));
        for (const { version, id } of mixed)
          tx.objectStore(CHANGES).delete([was, version, id]);
        for (const { version, change, subject } of touched)
          if (stale.has(`${version}\n${change}`))
            tx.objectStore(TOUCHES).delete([was, version, subject, change]);
        const about = Object.fromEntries([
          ...documentsIn([
            ...(moving.result as HistoryEntry[]),
            ...entries.flatMap(({ result }) => result as HistoryEntry[]),
          ]),
          ...(annotations.result as AnnotationRecord[]).map(
            ({ id, documentId }) => [id, documentId],
          ),
        ]);
        mixed.forEach((change, index) => {
          let kept: HistoryChange | undefined;
          for (const entry of entries[index]?.result as HistoryEntry[]) {
            const { seq, version } = entry;
            const added = receiveEntry(entry, change, kept, (id) => about[id]);
            kept = added.change;
            for (const subject of added.subjects)
              tx.objectStore(TOUCHES).put({
                device: was,
                version,
                subject,
                change: change.id,
                last: seq,
              } satisfies TouchRow);
          }
          if (kept) tx.objectStore(CHANGES).put(kept);
        });
      });
      meta.put(
        {
          device,
          next: row.next,
          line: [...(row.line ?? []), { device: was, through: after }],
        } satisfies LogRow,
        "log",
      );
    });
    return () => undefined;
  };
