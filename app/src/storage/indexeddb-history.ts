/**
 * The change log in IndexedDB (docs/rebuild/history.md, "The change log").
 * `indexeddb.ts` calls the writers here inside its own write transactions, so
 * a record and its history land together or not at all.
 *
 *     historyMeta      "log": this device's ID and the next `seq`
 *                      "active": the ID of the version that is open
 *                      ["details", version]: a `WorldVersion`
 *                      ["moment", id]: a `NamedMoment`
 *                      ["parked", version]: its records are in historyStates
 *                      "dropped": what was there before recording began
 *                      ["version", version]: a `KnownVersion`, which only the
 *                      old Versions code reads
 *                      ["start", device, version, seq]: where replay can start
 *     historyEntries   by [device, seq]
 *     historyChanges   by [device, version, change ID]
 *     historyTouches   by [device, version, subject, change ID]: the last
 *                      entry of the change that touched the subject
 *     historyStates    [device, seq, collection, key]: each record of a start
 *                      ["parked", version, collection, key]: each record of a
 *                      version that isn't open (`indexeddb-versions.ts`)
 *
 * Every key begins with the device, so entries of other devices are kept beside
 * these without a place in their order (`indexeddb-sync.ts`). The readers here
 * list only this device's log. If a copied profile made it take a new ID, the
 * earlier part of that log is still under the old one: "log" then has a `line`,
 * and `lineSpans` says which `seq` is where. Changes, touches and starts are
 * kept under the newest ID for the whole of it.
 *
 * ["start", device, version, 0] is a start without an entry: the records a
 * world opened from the server began with here.
 */
import {
  APP_ORIGIN,
  annotationDocument,
  type ChangeOrigin,
  composeEntry,
  createReplay,
  diffRecord,
  documentSubject,
  type EntryDraft,
  type GitMark,
  type HistoryChange,
  type HistoryEntry,
  type HistoryPage,
  type HistoryQuery,
  isLinked,
  type KnownVersion,
  type LineSpan,
  type LineStep,
  type LinkChange,
  LOGGED_COLLECTIONS,
  type LoggedCollectionName,
  lineSpans,
  planCheckout,
  type RecordChange,
  recordSubject,
  replayRecord,
  stateDigest,
  stateOf,
  subjectOf,
  type WorldState,
} from "./change-log";
import { syncedKey } from "./internal";
import type { CheckoutKind, RevisionState } from "./revisions";
import type {
  CollectionRecords,
  Snapshot,
  SyncedCollectionName,
  WorldRecords,
} from "./types";
import { MAIN } from "./versions";

export const REVISIONS = "revisions";
export const META = "historyMeta";
export const ENTRIES = "historyEntries";
export const CHANGES = "historyChanges";
export const TOUCHES = "historyTouches";
export const STATES = "historyStates";
export const HISTORY_STORES = [
  META,
  ENTRIES,
  CHANGES,
  TOUCHES,
  STATES,
] as const;
export type HistoryStoreName = (typeof HISTORY_STORES)[number];

export const BY_CHANGE = "byChange";
const BY_LAST = "byLast";

export interface LogRow {
  readonly device: string;
  readonly next: number;
  /** Earlier parts of this log, under IDs it gave up (`LineStep`). */
  readonly line?: readonly LineStep[];
}
export interface TouchRow {
  readonly device: string;
  readonly version: string;
  readonly subject: string;
  readonly change: string;
  readonly last: number;
}
export interface StateRow {
  readonly collection: LoggedCollectionName;
  readonly record: CollectionRecords[LoggedCollectionName];
}

export type Abort = (cause: unknown) => void;

/** Every key that begins with `prefix`: arrays sort after other values. */
export const within = (...prefix: IDBValidKey[]) =>
  IDBKeyRange.bound(prefix, [...prefix, []]);

/**
 * Runs `work` when `request` succeeds. What it throws rolls the transaction
 * back with that cause, where the browser would only say it was aborted.
 */
export const onSuccess = (
  request: IDBRequest,
  abort: Abort,
  work: () => void,
) => {
  request.onsuccess = () => {
    try {
      work();
    } catch (cause) {
      abort(cause);
    }
  };
};

/** Calls `work` once every request in `requests` has succeeded: now, if none. */
export const whenAll = (
  requests: readonly IDBRequest[],
  abort: Abort,
  work: () => void,
) => {
  // A transaction's requests succeed in the order they were made.
  const last = requests.at(-1);
  if (last) return onSuccess(last, abort, work);
  try {
    work();
  } catch (cause) {
    abort(cause);
  }
};

export const readState = (tx: IDBTransaction) => {
  const requests = LOGGED_COLLECTIONS.map(
    (name) => [name, tx.objectStore(name).getAll()] as const,
  );
  return {
    requests: requests.map(([, request]) => request),
    read: (): WorldState =>
      stateOf(
        Object.fromEntries(
          requests.map(([name, request]) => [name, request.result]),
        ) as unknown as WorldState,
      ),
  };
};

type Refs = Pick<RevisionState, "captured" | "catalog"> | undefined;
const activeInGit = (refs: Refs) => refs?.catalog.active ?? MAIN;
/** The version that is open, once `request` for "active" has succeeded. */
export const askActive = (tx: IDBTransaction) => {
  const request = tx.objectStore(META).get("active");
  return {
    request,
    read: () => (request.result as string | undefined) ?? MAIN,
  };
};
/** An entry of now has no old history to mark a place in. */
export const NO_MARK: GitMark = { head: null, exact: false, snapshot: null };
const headOf = (refs: Refs) =>
  refs?.catalog.drafts.find(({ id }) => id === activeInGit(refs))?.head ?? null;

const newestSnapshot = (snapshots: readonly Pick<Snapshot, "id">[]) =>
  snapshots.reduce<number | null>(
    (newest, { id }) => (newest === null || id > newest ? id : newest),
    null,
  );

// ------------------------------------------------------------------ Writing

/** Adds an entry, its change and its touches; `state` too, when it starts. */
export function add(
  tx: IDBTransaction,
  abort: Abort,
  options: {
    readonly log: LogRow;
    readonly draft: EntryDraft;
    readonly origin: ChangeOrigin;
    readonly state?: WorldState | null;
    readonly documentOf?: (annotation: string) => string | undefined;
  },
): void {
  const { log, draft, origin, state } = options;
  const { device, next: seq } = log;
  const { version } = draft;
  const changes = tx.objectStore(CHANGES);
  const touches = tx.objectStore(TOUCHES);
  const write = (found: { named?: HistoryChange; latest?: HistoryChange }) => {
    const { entry, change, subjects } = composeEntry(
      draft,
      origin,
      { device, seq, ...found },
      options.documentOf ?? (() => undefined),
    );
    tx.objectStore(ENTRIES).add(entry);
    changes.put(change);
    for (const subject of subjects)
      touches.put({
        device,
        version,
        subject,
        change: change.id,
        last: seq,
      } satisfies TouchRow);
    tx.objectStore(META).put({ ...log, next: seq + 1 } satisfies LogRow, "log");
    if (!state) return;
    tx.objectStore(META).put(true, ["start", device, version, seq]);
    const states = tx.objectStore(STATES);
    for (const collection of LOGGED_COLLECTIONS)
      for (const record of state[collection])
        states.add({ collection, record } satisfies StateRow, [
          device,
          seq,
          collection,
          syncedKey(collection, record),
        ]);
  };
  if (origin.change !== undefined) {
    const named = changes.get([device, version, origin.change]);
    onSuccess(named, abort, () => write({ named: named.result }));
  } else if (origin.burst !== undefined) {
    const latest = touches
      .index(BY_LAST)
      .openCursor(
        within(device, version, documentSubject(origin.burst.document)),
        "prev",
      );
    onSuccess(latest, abort, () => {
      const touch = latest.result?.value as TouchRow | undefined;
      if (touch === undefined) return write({});
      const change = changes.get([device, version, touch.change]);
      onSuccess(change, abort, () => write({ latest: change.result }));
    });
  } else write({});
}

/** The keys a write touches, by collection. */
export type Touched = ReadonlyMap<SyncedCollectionName, ReadonlySet<string>>;

/**
 * Issues `write`, which saves or deletes `touched`, and records what it
 * changed: each record is read before and after, in the same transaction.
 */
export function recordWrite(
  tx: IDBTransaction,
  abort: Abort,
  touched: Touched,
  origin: ChangeOrigin | undefined,
  write: () => void,
): void {
  const at = Date.now();
  const keys = [...touched].flatMap(([collection, of]) =>
    [...of].map((key) => ({ collection, key })),
  );
  const read = () =>
    keys.map(({ collection, key }) =>
      isLinked(collection, key)
        ? // Only whether it is still there: a request can be large.
          tx.objectStore(collection).count(key)
        : tx.objectStore(collection).get(key),
    );
  const before = read();
  write();
  const after = read();
  const log = tx.objectStore(META).get("log");
  const active = askActive(tx);
  whenAll([...before, ...after, log, active.request], abort, () => {
    const records: RecordChange[] = [];
    const links: LinkChange[] = [];
    const documents = new Map<string, string | undefined>();
    keys.forEach(({ collection, key }, index) => {
      const old = before[index]?.result;
      const now = after[index]?.result;
      if (isLinked(collection, key)) {
        if (now > 0) links.push({ collection, key });
        else if (old > 0) links.push({ collection, key, deleted: true });
        return;
      }
      // `isLinked` is true of every request, so this is a logged collection.
      const name = collection as LoggedCollectionName;
      const change = diffRecord(name, key, old, now);
      if (change) records.push(change);
      if (name === "annotations")
        documents.set(key, annotationDocument(old, now));
    });
    if (records.length === 0 && links.length === 0) return;
    add(tx, abort, {
      log: log.result,
      draft: {
        kind: "edit",
        at,
        version: active.read(),
        records,
        links,
      },
      origin: origin ?? APP_ORIGIN,
      documentOf: (annotation) => documents.get(annotation),
    });
  });
}

/** Records that the active version now holds `state`, whatever it was. */
function recordStart(
  tx: IDBTransaction,
  abort: Abort,
  options: {
    readonly log: LogRow;
    readonly version: string;
    readonly mark: GitMark;
    readonly reason: "created" | "upgraded" | "file";
    readonly state: WorldState;
    readonly origin: ChangeOrigin;
  },
): void {
  const { version, mark, reason, state } = options;
  tx.objectStore(META).put({ version, left: null } satisfies KnownVersion, [
    "version",
    version,
  ]);
  add(tx, abort, {
    log: options.log,
    draft: {
      kind: "start",
      reason,
      mark,
      at: Date.now(),
      version,
      records: [],
      links: [],
    },
    origin: options.origin,
    state,
  });
}

/** `StorageAdapter.restore`: `records` is everything the world now holds. */
export function recordFile(
  tx: IDBTransaction,
  abort: Abort,
  records: WorldRecords,
  origin: ChangeOrigin | undefined,
): void {
  const log = tx.objectStore(META).get("log");
  const active = askActive(tx);
  whenAll([log, active.request], abort, () =>
    recordStart(tx, abort, {
      log: log.result,
      version: active.read(),
      mark: { ...NO_MARK, snapshot: newestSnapshot(records.snapshots) },
      reason: "file",
      state: stateOf(records),
      origin: origin ?? APP_ORIGIN,
    }),
  );
}

/**
 * Step 11 of `upgrade`: the stores, and the world as the log finds it. Calls
 * `done` once a later step can read what this one wrote.
 */
export function createHistory(
  db: IDBDatabase,
  tx: IDBTransaction,
  created: boolean,
  device: () => string,
  done: () => void,
): void {
  db.createObjectStore(META);
  db.createObjectStore(ENTRIES, { keyPath: ["device", "seq"] }).createIndex(
    BY_CHANGE,
    ["device", "version", "change"],
  );
  db.createObjectStore(CHANGES, { keyPath: ["device", "version", "id"] });
  db.createObjectStore(TOUCHES, {
    keyPath: ["device", "version", "subject", "change"],
  }).createIndex(BY_LAST, ["device", "version", "subject", "last"]);
  db.createObjectStore(STATES);
  const abort = () => tx.abort();
  const revisions = tx.objectStore(REVISIONS);
  const refs = revisions.get("refs");
  const working = revisions.get("working");
  const newest = tx.objectStore("snapshots").openKeyCursor(null, "prev");
  const state = readState(tx);
  whenAll([refs, working, newest, ...state.requests], abort, () => {
    const head = headOf(refs.result);
    recordStart(tx, abort, {
      log: { device: device(), next: 1 },
      version: activeInGit(refs.result),
      mark: {
        head,
        exact: head !== null && refs.result.captured === working.result,
        snapshot: newest.result ? Number(newest.result.key) : null,
      },
      reason: created ? "created" : "upgraded",
      state: state.read(),
      origin: APP_ORIGIN,
    });
    done();
  });
}

/**
 * Records that the working copy is replaced by the checkpoint `next`, as
 * `install` then does. Runs before anything is replaced, to see what was.
 */
const CHECKOUT_LABELS: Record<CheckoutKind, string> = {
  switch: "switchVersion",
  adopt: "adoptVersion",
  restore: "restoreVersion",
  operation: "restoreActivity",
};

export function recordCheckout(
  tx: IDBTransaction,
  abort: Abort,
  options: {
    readonly from: string;
    readonly refs: Pick<RevisionState, "captured" | "catalog">;
    readonly kind: CheckoutKind;
    readonly next: WorldRecords;
    readonly install: () => void;
  },
): void {
  const { from, refs, next } = options;
  const to = activeInGit(refs);
  const meta = tx.objectStore(META);
  const log = meta.get("log");
  const known = meta.get(["version", to]);
  const live = readState(tx);
  whenAll([log, known, ...live.requests], abort, () => {
    const before = live.read();
    const { entry, state } = planCheckout({
      from,
      to,
      known: known.result,
      live: before,
      next: stateOf(next),
      at: Date.now(),
      mark: {
        head: headOf(refs),
        exact: true,
        snapshot: newestSnapshot(next.snapshots),
      },
    });
    if (from !== to)
      meta.put(
        { version: from, left: stateDigest(before) } satisfies KnownVersion,
        ["version", from],
      );
    meta.put({ version: to, left: null } satisfies KnownVersion, [
      "version",
      to,
    ]);
    meta.put(to, "active");
    options.install();
    // An annotation can be on either side only.
    const documents = new Map(
      [...before.annotations, ...next.annotations].map((annotation) => [
        annotation.id,
        annotation.documentId,
      ]),
    );
    add(tx, abort, {
      log: log.result,
      draft: entry,
      origin: { who: "writer", label: CHECKOUT_LABELS[options.kind] },
      state,
      documentOf: (annotation) => documents.get(annotation),
    });
  });
}

// ------------------------------------------------------------------ Reading

/** The ID entry `seq` of this device's log is under. */
export const deviceAt = (spans: readonly LineSpan[], seq: number): string =>
  (spans.find(({ last }) => seq <= last) as LineSpan).device;

/** Requests entries after `after`, up to `last`, from wherever they are. */
const getSpans = (
  tx: IDBTransaction,
  spans: readonly LineSpan[],
  after: number,
  last: number = Number.POSITIVE_INFINITY,
  limit?: number,
): IDBRequest[] =>
  spans
    .map(({ device, ...span }) => ({
      device,
      first: Math.max(after + 1, span.first),
      last: Math.min(last, span.last),
    }))
    // IndexedDB refuses an empty range.
    .filter((span) => span.first <= span.last)
    .map((span) =>
      tx
        .objectStore(ENTRIES)
        .getAll(
          IDBKeyRange.bound(
            [span.device, span.first],
            [span.device, span.last],
          ),
          limit,
        ),
    );

const joined = (requests: readonly IDBRequest[]): HistoryEntry[] =>
  requests.flatMap(({ result }) => result as HistoryEntry[]);

/** What a read of the log needs first: the device, and the active version. */
function open(
  tx: IDBTransaction,
  abort: Abort,
  work: (device: string, active: string, spans: LineSpan[]) => void,
): void {
  const log = tx.objectStore(META).get("log");
  const active = askActive(tx);
  whenAll([log, active.request], abort, () =>
    work(
      (log.result as LogRow).device,
      active.read(),
      lineSpans(log.result as LogRow),
    ),
  );
}

type Read<T> = (tx: IDBTransaction, abort: Abort) => () => T;

export const readChanges =
  ({ version, limit = 50, ...query }: HistoryQuery): Read<HistoryPage> =>
  (tx, abort) => {
    const found: IDBRequest[] = [];
    let next: number | null = null;
    open(tx, abort, (device, active) => {
      const subject = [device, version ?? active, subjectOf(query)];
      const cursor = tx
        .objectStore(TOUCHES)
        .index(BY_LAST)
        .openCursor(
          IDBKeyRange.bound(
            subject,
            [...subject, query.before ?? []],
            false,
            true,
          ),
          "prev",
        );
      let last = 0;
      onSuccess(cursor, abort, () => {
        if (!cursor.result) return;
        const touch = cursor.result.value as TouchRow;
        if (found.length === limit) {
          next = last;
          return;
        }
        last = touch.last;
        found.push(
          tx
            .objectStore(CHANGES)
            .get([touch.device, touch.version, touch.change]),
        );
        cursor.result.continue();
      });
    });
    return () => ({ changes: found.map(({ result }) => result), next });
  };

/** Requests a change's entries, under every ID this device's log has had. */
const getChange = (
  tx: IDBTransaction,
  spans: readonly LineSpan[],
  version: string,
  change: string,
): (() => HistoryEntry[]) => {
  const found = spans.map(
    (span) =>
      [
        span,
        tx
          .objectStore(ENTRIES)
          .index(BY_CHANGE)
          .getAll([span.device, version, change]),
      ] as const,
  );
  return () =>
    found.flatMap(([{ first, last }, { result }]) =>
      (result as HistoryEntry[]).filter(
        ({ seq }) => seq >= first && seq <= last,
      ),
    );
};

export const readEntries =
  (change: string, version?: string): Read<HistoryEntry[]> =>
  (tx, abort) => {
    let found: (() => HistoryEntry[]) | undefined;
    open(tx, abort, (_, active, spans) => {
      found = getChange(tx, spans, version ?? active, change);
    });
    return () => found?.() ?? [];
  };

export const readLog =
  ({
    after = 0,
    limit = 500,
  }: {
    after?: number;
    limit?: number;
  } = {}): Read<HistoryEntry[]> =>
  (tx, abort) => {
    let found: IDBRequest[] = [];
    open(tx, abort, (_, __, spans) => {
      found = getSpans(tx, spans, after, undefined, limit);
    });
    return () => joined(found).slice(0, limit);
  };

export const readStarts = (): Read<HistoryEntry[]> => (tx, abort) => {
  const found: IDBRequest[] = [];
  open(tx, abort, (device, _, spans) => {
    const keys = tx.objectStore(META).getAllKeys(within("start", device));
    onSuccess(keys, abort, () => {
      // A world opened from the server started without an entry.
      for (const [, , , seq] of keys.result as [
        string,
        string,
        string,
        number,
      ][])
        if (seq > 0)
          found.push(tx.objectStore(ENTRIES).get([deviceAt(spans, seq), seq]));
    });
  });
  return () =>
    found
      .map(({ result }) => result as HistoryEntry)
      .sort((a, b) => a.seq - b.seq);
};

/** The `seq` of the version's last start at or before `seq`, if any. */
function findStart(
  tx: IDBTransaction,
  abort: Abort,
  [device, version, seq]: readonly [string, string, number | undefined],
  work: (start: number) => void,
): void {
  const from = ["start", device, version];
  const cursor = tx
    .objectStore(META)
    .openKeyCursor(IDBKeyRange.bound(from, [...from, seq ?? []]), "prev");
  onSuccess(cursor, abort, () => {
    if (cursor.result) work((cursor.result.key as number[])[3] as number);
  });
}

/** The state whose records `rows` are. */
export function stateOfRows(rows: readonly StateRow[]): WorldState {
  const state = Object.fromEntries(
    LOGGED_COLLECTIONS.map((name): [string, unknown[]] => [name, []]),
  );
  for (const { collection, record } of rows) state[collection]?.push(record);
  return state as unknown as WorldState;
}

/** Works out a version as it was right after entry `seq`, or is by the log. */
export function replayTo(
  tx: IDBTransaction,
  abort: Abort,
  options: { readonly version?: string; readonly seq?: number },
  work: (state: WorldState | null) => void,
): void {
  open(tx, abort, (device, active, spans) => {
    const version = options.version ?? active;
    let met = false;
    findStart(tx, abort, [device, version, options.seq], (start) => {
      met = true;
      const states = tx
        .objectStore(STATES)
        .getAll(within(deviceAt(spans, start), start));
      const entries = getSpans(tx, spans, start, options.seq);
      whenAll([states, ...entries], abort, () => {
        const replay = createReplay(stateOfRows(states.result));
        for (const entry of joined(entries))
          if (entry.version === version) replay.apply(entry);
        work(replay.state());
      });
    });
    // Asked for after the start, so it is answered after it.
    const none = tx.objectStore(META).count("log");
    onSuccess(none, abort, () => {
      if (!met) work(null);
    });
  });
}

export const readWorldAt =
  (options: {
    readonly version?: string;
    readonly seq?: number;
  }): Read<WorldState | null> =>
  (tx, abort) => {
    let found: WorldState | null = null;
    replayTo(tx, abort, options, (state) => {
      found = state;
    });
    return () => found;
  };

export const readRecordAt =
  <Name extends LoggedCollectionName>(
    ref: { readonly device: string; readonly seq: number },
    collection: Name,
    key: string,
  ): Read<CollectionRecords[Name] | null> =>
  (tx, abort) => {
    let state: IDBRequest | undefined;
    let start = 0;
    const found: (() => HistoryEntry[])[] = [];
    const { device, seq } = ref;
    const at = tx.objectStore(ENTRIES).get([device, seq]);
    const log = tx.objectStore(META).get("log");
    whenAll([at, log], abort, () => {
      const entry = at.result as HistoryEntry | undefined;
      if (!entry) return;
      const { version } = entry;
      // An entry of this device's log is found by its newest ID, whichever it
      // is under itself. Any other log is all in one place.
      const line = lineSpans(log.result as LogRow);
      const own = line.some(
        (span) =>
          span.device === device && seq >= span.first && seq <= span.last,
      );
      const by = own ? (log.result as LogRow).device : device;
      const spans = own ? line : lineSpans({ device });
      findStart(tx, abort, [by, version, seq], (from) => {
        start = from;
        state = tx
          .objectStore(STATES)
          .get([deviceAt(spans, start), start, collection, key]);
        const touches = tx
          .objectStore(TOUCHES)
          .index(BY_LAST)
          .getAll(
            IDBKeyRange.bound(
              [by, version, recordSubject(collection, key), start],
              [by, version, recordSubject(collection, key), []],
            ),
          );
        onSuccess(touches, abort, () => {
          for (const { change } of touches.result as TouchRow[])
            found.push(getChange(tx, spans, version, change));
        });
      });
    });
    return () => {
      const entries = found
        .flatMap((read) => read())
        .filter((entry) => entry.seq > start && entry.seq <= seq)
        .sort((a, b) => a.seq - b.seq);
      return replayRecord(
        collection,
        key,
        (state?.result as StateRow | undefined)?.record as
          | CollectionRecords[Name]
          | undefined,
        entries,
      );
    };
  };
