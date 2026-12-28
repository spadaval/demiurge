/**
 * Carries one world between a device and the server (`docs/rebuild/sync.md`):
 *
 * - `turnOn` makes the world on the server and sends all of it;
 * - `openWorld` fills new storage with a world from the server, and
 *   `fetchLog` then brings its log, a page at a time;
 * - `syncWorld` takes in what other devices sent and sends what is new here.
 *
 * Each can be called again after any error, and goes on from what landed. A
 * network answer that was lost is looked up, never assumed. When this device
 * and another both wrote something, this one combines the two before it sends
 * (`combine/stored.ts`).
 *
 * What arrived is applied in the queues every other command waits in, as an
 * undo is, so neither can land in the middle of the other. Nothing here knows
 * of open editors: the app gives a `Hold`, which saves them first and shows
 * the result after (`app/sync.ts`).
 */
import { err, ok, okAsync, Result, ResultAsync, safeTry } from "neverthrow";
import { canonicalJson } from "~/storage/canonical";
import {
  EMPTY_STATE,
  type HistoryEntry,
  LOGGED_COLLECTIONS,
  type LoggedCollectionName,
  lineSpans,
  newChangeId,
  type WorldState,
} from "~/storage/change-log";
import { failure } from "~/storage/internal";
import { createCommandQueue } from "~/storage/queue";
import {
  type AgreedRecord,
  agreedKey,
  documentInParts,
  type LogPlace,
  type ReceivedEntries,
  type RecordWrite,
  type SyncMovedError,
  type SyncState,
  type SyncWrite,
  sameState,
} from "~/storage/sync-store";
import type {
  AnnotationRecord,
  JsonValue,
  StorageAdapter,
  StorageError,
  StoredDocument,
  StoredStoryRecord,
} from "~/storage/types";
import { checkStoredRecord, type WorldFileError } from "~/storage/world-file";
import { storyFromRecords } from "~/story/store";
import { trashedDocuments } from "~/story/trash";
import { doubtBases, reachOfReceived } from "~/undo/bases";
import { documentsOfBeats } from "~/undo/beats";
import { inQueues, NOTHING_WRITTEN, type Written } from "~/undo/undo";
import type { Unheld } from "~/workspace/workspace";
import { type BundleError, decodeBundle, encodeBundle } from "./bundle";
import { storyProblem } from "./combine/loads";
import { advance, type CombineError, combineStored } from "./combine/stored";
import { stateFrom, worldOf } from "./combine/world";
import {
  type BundleCursor,
  type BundleRow,
  createJoiner,
  type ListedWorld,
  type RecordCursor,
  type RecordRow,
  type SentRecord,
} from "./protocol";
import type { SyncTransport, TransportError } from "./transport";

export type SyncError =
  | TransportError
  | BundleError
  /** Storage failed, or `cannot_combine`: neither side moved. */
  | CombineError
  /**
   * What arrived doesn't have a record's fields. None of it was stored, and
   * the world syncs again once a later revision mends the record
   * (docs/rebuild/sync.md, "A revision a device refuses").
   */
  | {
      readonly kind: "invalid_record";
      readonly error: WorldFileError;
      /** The one that left the record so, or the one all were read at. */
      readonly rev: number;
      readonly collection: LoggedCollectionName;
      readonly key: string;
    }
  /** Sync isn't on for this world. */
  | { readonly kind: "not_syncing" }
  /** Only Main syncs so far, and another version is open. */
  | { readonly kind: "other_version"; readonly version: string }
  /** The storage a world was to be opened in already holds something. */
  | { readonly kind: "not_empty" }
  /** What arrived can't be written here yet. Nothing changed. */
  | { readonly kind: "waiting"; readonly reason: string };

/** Asked just before the write, with no wait between the answer and it. */
export type Permit = (written: Written) => Result<void, SyncError | Unheld>;

/**
 * Runs `write` while the editors of the documents it writes take no input,
 * then shows what it wrote. `documents` are those known to change. The write
 * may find more, and then fails with `unheld`, to be asked again.
 */
export type Hold = <T>(
  documents: ReadonlySet<string>,
  write: (
    permit: Permit,
  ) => ResultAsync<
    { readonly value: T; readonly written: Written },
    SyncError | Unheld
  >,
) => ResultAsync<T, SyncError>;

/** For storage nothing has open. */
const noEditors: Hold = (_, write) =>
  write(() => ok(undefined))
    .map(({ value }) => value)
    .mapErr((error) => {
      if (error.kind === "unheld") throw new Error("nothing asked for a hold");
      return error;
    });

export interface SyncReport {
  /** Entries of other devices taken in. */
  readonly received: number;
  /** Entries of this device's now known to be on the server. */
  readonly sent: number;
}

interface Connection {
  readonly storage: StorageAdapter;
  readonly transport: SyncTransport;
  /** Keeps open editors out of the way; needed wherever there are any. */
  readonly hold?: Hold;
}

/** The version that syncs, until `worldcrafter-9xrl`. */
const MAIN = "main";
/** Most characters of entries, as JSON, in one push of several. */
const PUSH_LENGTH = 4_000_000;
/** Most entries in one push. */
const PUSH_ENTRIES = 500;
/** Most characters of records in one part of the first upload, of several. */
const UPLOAD_LENGTH = 1_000_000;
const UPLOAD_RECORDS = 200;
/** How often a sync starts over because something moved meanwhile. */
const ROUNDS = 5;

const steps = createCommandQueue();
/** For fetches of the log from before a device opened the world. */
const fetches = createCommandQueue();
/** Runs one step at a time for each world, so none works from an old state. */
const queued = <T>(
  { storage }: Connection,
  work: () => ResultAsync<T, SyncError>,
  queue = steps,
): ResultAsync<T, SyncError> =>
  queue<T, SyncError>(storage, work, (cause) =>
    failure({ operation: "save" }, cause),
  ).mapErr((error) =>
    error.kind === "failure" ? { kind: "storage", error } : error,
  );

const stored = <T>(
  result: ResultAsync<T, StorageError>,
): ResultAsync<T, SyncError> =>
  result.mapErr((error) => ({ kind: "storage", error }));

/** A write of sync's. `sync_moved` becomes `moved`. */
const written = <T>(
  result: ResultAsync<T, StorageError | SyncMovedError>,
  moved: SyncError = { kind: "busy" },
): ResultAsync<T, SyncError> =>
  result.mapErr((error) =>
    error.kind === "sync_moved" ? moved : { kind: "storage", error },
  );

/** Refuses entries about a collection this build doesn't have. */
const checkKnown = (
  parts: readonly Pick<ReceivedEntries, "entries">[],
): Result<void, SyncError> =>
  parts.some(({ entries }) =>
    entries.some(({ records }) =>
      records.some(
        ({ collection }) => !LOGGED_COLLECTIONS.includes(collection),
      ),
    ),
  )
    ? err({ kind: "newer_app" })
    : ok(undefined);

/**
 * Refuses a story this build can't read, as it stands or once `records` are
 * written: a newer one wrote it. The app couldn't open the world, and what
 * this build sent would be worked out from what it doesn't understand.
 */
function checkStory(
  storage: StorageAdapter,
  records: readonly RecordWrite[] = [],
): ResultAsync<void, SyncError> {
  const changed = new Map(
    records
      .filter(({ collection }) => collection === "storyRecords")
      .map(({ key, record }) => [key, record]),
  );
  if (records.length > 0 && changed.size === 0) return okAsync(undefined);
  return stored(storage.storyRecords.list()).andThen((held) => {
    const story = [
      ...held.filter(({ id }) => !changed.has(id)),
      ...[...changed.values()].filter((record) => record !== null),
    ];
    const world = worldOf({
      ...EMPTY_STATE,
      // `checkRecords` has seen each one that arrived.
      storyRecords: story as unknown as WorldState["storyRecords"],
    });
    return storyProblem([...world.values()]) === null
      ? ok(undefined)
      : err<never, SyncError>({ kind: "newer_app" });
  });
}

/**
 * Refuses records this build's storage wouldn't have written. `revisionOf`
 * says which revision left a record as it is.
 */
const checkRecords = (
  records: readonly AgreedRecord[],
  revisionOf: (collection: LoggedCollectionName, key: string) => number,
): Result<void, SyncError> =>
  Result.combine(
    records.map((agreed) => {
      const { collection, record } = agreed;
      return checkStoredRecord(collection, record).mapErr(
        (error): SyncError => {
          const key = agreedKey(agreed);
          const rev = revisionOf(collection, key);
          return { kind: "invalid_record", error, rev, collection, key };
        },
      );
    }),
  ).map(() => undefined);

/** The last of `arrived` to change a record; a start changes all of them. */
const lastToChange =
  (arrived: readonly Arrived[]) =>
  (collection: LoggedCollectionName, key: string): number =>
    [...arrived]
      .reverse()
      .find(({ part }) =>
        part.entries.some(
          ({ kind, records }) =>
            kind === "start" ||
            records.some(
              (change) =>
                change.collection === collection && change.key === key,
            ),
        ),
      )?.rev ?? 0;

// ------------------------------------------------------------------ Sending

/** This device's next entries after `after`, enough for one push. */
function nextEntries(
  storage: StorageAdapter,
  after: number,
  through = Number.POSITIVE_INFINITY,
): ResultAsync<HistoryEntry[], SyncError> {
  return stored(storage.history.log({ after, limit: PUSH_ENTRIES })).map(
    (entries) => {
      let length = 0;
      const end = entries.findIndex((entry, index) => {
        length += JSON.stringify(entry).length;
        return (
          entry.seq > through ||
          (index > 0 &&
            (length > PUSH_LENGTH || entry.device !== entries[0]?.device))
        );
      });
      return end === -1 ? entries : entries.slice(0, end);
    },
  );
}

/** `entries` with everything another device needs to keep them. */
function packed(
  storage: StorageAdapter,
  entries: readonly HistoryEntry[],
): ResultAsync<ReceivedEntries, SyncError> {
  return safeTry(async function* () {
    const about: Record<string, string> = {};
    for (const { device, seq, records } of entries)
      for (const change of records) {
        const { collection, key } = change;
        if (
          collection !== "annotations" ||
          documentInParts(change) !== undefined ||
          Object.hasOwn(about, key)
        )
          continue;
        // This device's own log knows one it made, even if it's gone since.
        // One another device made was in the records they last agreed on.
        const own = yield* stored(
          storage.history.recordAt({ device, seq }, "annotations", key),
        );
        const [agreed] = own?.documentId
          ? []
          : yield* stored(
              storage.sync.agreed([{ collection: "annotations", key }]),
            );
        const documentId =
          own?.documentId ??
          (agreed?.record as AnnotationRecord | undefined)?.documentId;
        if (documentId !== undefined) about[key] = documentId;
      }
    const details = yield* stored(storage.sync.details(entries));
    return ok({ ...details, device: entries[0]?.device ?? "", entries, about });
  });
}

const sentRecords = (records: readonly AgreedRecord[]): SentRecord[] =>
  records.map((agreed) => ({
    collection: agreed.collection,
    key: agreedKey(agreed),
    json: JSON.stringify(agreed.record),
    deleted: agreed.deleted ?? false,
  }));

/** Sends `part` as the revision after `base`. */
function push(
  { transport }: Connection,
  state: SyncState & { readonly world: string },
  base: number,
  place: LogPlace,
  part: ReceivedEntries,
  records: readonly SentRecord[],
): ResultAsync<{ rev: number }, SyncError> {
  const first = part.entries[0]?.seq ?? 0;
  const last = part.entries.at(-1)?.seq ?? 0;
  const spans = lineSpans(place);
  const own = spans.findIndex(({ device }) => device === part.device);
  const before = spans[own - 1];
  return new ResultAsync(
    encodeBundle(part).then((bundle) => ok(bundle)),
  ).andThen((bundle) =>
    transport.send("push", {
      world: state.world,
      base,
      device: part.device,
      follows:
        before && before.last > 0
          ? { device: before.device, seq: before.last }
          : null,
      first,
      last,
      bundle,
      version: state.version,
      records,
    }),
  );
}

const revisionOf = (rev: number, part: ReceivedEntries) => ({
  rev,
  device: part.device,
  first: part.entries[0]?.seq ?? 0,
  last: part.entries.at(-1)?.seq ?? 0,
});

/**
 * The first upload: the log up to where it stood when sync was turned on,
 * then the records as they were at that point, then the end, which shows the
 * world to other devices. What the server already has is not sent again.
 */
function upload(
  connection: Connection,
  start: SyncState,
): ResultAsync<SyncState, SyncError> {
  const { storage, transport } = connection;
  return safeTry(async function* () {
    let state = start;
    const through = state.upload?.through ?? 0;
    if (state.world === null) {
      const { world } = yield* transport.send("create", {
        token: state.token ?? "",
        name: state.upload?.name ?? "",
      });
      const to = { ...state, world };
      yield* written(storage.sync.write({ from: state, to }));
      state = to;
    }
    const synced = { ...state, world: state.world as string };
    const { world, version } = synced;
    const place = yield* stored(storage.sync.place());
    const { device } = place;
    const request = { world, device };

    let held = -1;
    let finished: number | null = null;
    for (;;) {
      const status = yield* transport.send("status", request);
      finished = status.finished;
      if (finished !== null || status.held >= through) break;
      // Neither a push that landed nor one from a copied profile.
      if (status.held === held) return err({ kind: "busy" } as const);
      held = status.held;
      const entries = yield* nextEntries(storage, held, through);
      const part = yield* packed(storage, entries);
      const pushed = await push(
        connection,
        synced,
        status.rev,
        place,
        part,
        [],
      );
      if (pushed.isErr() && pushed.error.kind !== "refused")
        return err(pushed.error);
    }

    const agreed = yield* stored(storage.sync.agreed());
    if (finished === null) {
      for (const batch of batches(sentRecords(agreed))) {
        const sent = await transport.send("upload", {
          world,
          version,
          records: batch,
        });
        // A copied profile finished the same upload.
        if (sent.isErr() && sent.error.kind === "refused") break;
        if (sent.isErr()) return err(sent.error);
      }
    }
    const { rev, revisions } = yield* transport.send("finish", {
      ...request,
      last: through,
      records: agreed.length,
    });
    const to = { ...state, agreed: rev, sent: through, upload: null };
    yield* written(storage.sync.write({ from: state, to, revisions }));
    return ok(to);
  });
}

function batches(records: readonly SentRecord[]): SentRecord[][] {
  const made: SentRecord[][] = [];
  let length = Number.POSITIVE_INFINITY;
  for (const record of records) {
    const size = record.json.length;
    const open = made.at(-1);
    if (
      open &&
      length + size <= UPLOAD_LENGTH &&
      open.length < UPLOAD_RECORDS
    ) {
      open.push(record);
      length += size;
    } else {
      made.push([record]);
      length = size;
    }
  }
  return made;
}

/**
 * Turns sync on for the world in `storage`, under the name `name`, and sends
 * all of it. Called again after an error it finishes what it began; called
 * for a world that already syncs it does nothing.
 */
export function turnOn(
  connection: Connection & { readonly name: string },
): ResultAsync<void, SyncError> {
  const { storage, name } = connection;
  return queued(connection, () =>
    safeTry(async function* () {
      yield* onMain(storage);
      const state =
        (yield* stored(storage.sync.state())) ??
        (yield* written(storage.sync.begin(newChangeId(), name)));
      if (state.upload) yield* upload(connection, state);
      return ok(undefined);
    }),
  );
}

/** Where this device's log stands, if Main is open. */
const onMain = (storage: StorageAdapter): ResultAsync<LogPlace, SyncError> =>
  stored(storage.sync.place()).andThen((place) =>
    place.version === MAIN
      ? ok(place)
      : err({ kind: "other_version" as const, version: place.version }),
  );

// ------------------------------------------------------------------ Receiving

/** A revision from the server, unpacked. */
interface Arrived {
  readonly rev: number;
  readonly part: ReceivedEntries;
}

/**
 * One page of revisions after `after`. `held` joins the rows of a bundle
 * that began on the page before.
 */
function pullPage(
  { transport }: Connection,
  world: string,
  after: BundleCursor,
  through: number | null,
  joiner: ReturnType<typeof createJoiner<BundleRow>>,
): ResultAsync<
  { arrived: Arrived[]; after: BundleCursor; more: boolean },
  SyncError
> {
  return safeTry(async function* () {
    const { rows, more } = yield* transport.send("pull", {
      world,
      after,
      through,
    });
    const arrived: Arrived[] = [];
    for (const row of joiner.add(rows, more))
      arrived.push({
        rev: row.rev,
        part: yield* decodeBundle(row.body, row),
      });
    const { rev, part } = rows.at(-1) ?? after;
    return ok({ arrived, after: { rev, part }, more });
  });
}

/** Before the first row of the revision after `rev`. */
const afterRevision = (rev: number): BundleCursor => ({
  rev: rev + 1,
  part: -1,
});

function pullAll(
  connection: Connection,
  world: string,
  rev: number,
): ResultAsync<Arrived[], SyncError> {
  return safeTry(async function* () {
    const joiner = createJoiner<BundleRow>();
    const all: Arrived[] = [];
    let after = afterRevision(rev);
    for (;;) {
      const page = yield* pullPage(connection, world, after, null, joiner);
      all.push(...page.arrived);
      after = page.after;
      if (!page.more) return ok(all);
    }
  });
}

/**
 * How far this device's log is on the server, by what a pull brought; and
 * whether another device has used this one's ID for an entry of its own.
 */
function recognise(
  storage: StorageAdapter,
  place: LogPlace,
  sent: number,
  arrived: readonly Arrived[],
): ResultAsync<{ sent: number; copied: boolean }, SyncError> {
  return safeTry(async function* () {
    const ids = new Set(lineSpans(place).map(({ device }) => device));
    let known = sent;
    for (const { part } of arrived) {
      if (!ids.has(part.device)) continue;
      const own = yield* stored(
        storage.history.log({ after: known, limit: part.entries.length }),
      );
      for (const entry of part.entries) {
        const mine = own.find(({ seq }) => seq === entry.seq);
        if (
          entry.seq === known + 1 &&
          mine?.device === entry.device &&
          canonicalJson(mine) === canonicalJson(entry)
        )
          known += 1;
        else if (entry.device === place.device)
          return ok({ sent: known, copied: true });
      }
    }
    return ok({ sent: known, copied: false });
  });
}

interface Taken {
  readonly value: { readonly state: SyncState; readonly received: number };
  readonly written: Written;
}

/** The documents that `arrived` says it changes. */
function documentsIn(arrived: readonly Arrived[]): ReadonlySet<string> {
  const found = new Set<string>();
  for (const { part } of arrived)
    for (const { records } of part.entries)
      for (const change of records) {
        const { collection, key } = change;
        const document =
          collection === "documents"
            ? key
            : collection === "annotations"
              ? (documentInParts(change) ?? part.about[key])
              : undefined;
        if (document) found.add(document);
      }
  return found;
}

/** What writing `records` does, for whoever has the world open. */
function writtenBy(
  storage: StorageAdapter,
  records: readonly RecordWrite[],
): ResultAsync<Written, SyncError> {
  const of = (name: LoggedCollectionName) =>
    records.filter(({ collection }) => collection === name);
  const gone = (name: LoggedCollectionName) =>
    of(name).flatMap(({ key, record }) => (record === null ? [key] : []));
  // `checkRecords` has seen each one that arrived.
  const kept = <T>(name: LoggedCollectionName) =>
    of(name).flatMap(({ record }) =>
      record === null ? [] : [record as unknown as T],
    );
  const story = of("storyRecords");
  const trashed = (rows: readonly StoredStoryRecord[]) =>
    storyFromRecords(rows).map(trashedDocuments).unwrapOr(new Set<string>());
  // Only these can hide a document or change what its editor shows.
  const shown = story.some(({ key }) => /^(trash|beat|scene)\//.test(key))
    ? stored(storage.storyRecords.list()).map((held) => {
        const was = new Map(held.map((row) => [row.id, row]));
        const is = new Map(was);
        for (const key of gone("storyRecords")) is.delete(key);
        for (const row of kept<StoredStoryRecord>("storyRecords"))
          is.set(row.id, row);
        const beatsOf = documentsOfBeats(was, is);
        if (!story.some(({ key }) => key.startsWith("trash/")))
          return { closed: [], beatsOf };
        const before = trashed(held);
        const after = trashed([...is.values()]);
        const closed = [...after].filter((id) => !before.has(id));
        return { closed, beatsOf };
      })
    : okAsync<{ closed: string[]; beatsOf: string[] }, SyncError>({
        closed: [],
        beatsOf: [],
      });
  return shown.map(({ closed, beatsOf }) => ({
    documents: kept<StoredDocument>("documents"),
    annotations: kept<AnnotationRecord>("annotations"),
    removedAnnotations: gone("annotations"),
    closed: [...gone("documents"), ...closed],
    beatsOf: beatsOf.filter(
      (id) => !closed.includes(id) && !gone("documents").includes(id),
    ),
    collections: new Set(records.map(({ collection }) => collection)),
    removedRecords: gone("storyRecords"),
  }));
}

/**
 * `takeIn` with open editors held, in the queues an undo waits in: neither
 * can read the world before the other writes and write after it.
 */
function apply(
  { storage, transport, hold = noEditors }: Connection,
  state: SyncState,
  arrived: readonly Arrived[],
): ResultAsync<Taken["value"], SyncError> {
  type Refused = {
    readonly kind: "sync";
    readonly error: SyncError | Unheld;
  };
  return hold(documentsIn(arrived), (permit) => {
    /** What this call wrote last, should storage lose the answer. */
    let tried: Taken | null = null;
    return inQueues<Taken, Refused>(
      storage,
      new Set(LOGGED_COLLECTIONS),
      (current) =>
        current.sync.state().andThen((now) =>
          tried && sameState(now, tried.value.state)
            ? okAsync<Taken, Refused | StorageError>(tried)
            : takeIn({ storage: current, transport }, state, arrived, {
                permit,
                writing: (taken) => {
                  tried = taken;
                },
              }).mapErr(
                // Bare, a failure of storage reopens it and tries again.
                (error): Refused | StorageError =>
                  error.kind === "storage"
                    ? error.error
                    : { kind: "sync", error },
              ),
        ),
    ).mapErr((error) =>
      error.kind === "sync" ? error.error : { kind: "storage", error },
    );
  });
}

/** Takes in everything `arrived`, or stops having changed nothing. */
function takeIn(
  { storage }: Connection,
  state: SyncState,
  arrived: readonly Arrived[],
  about: {
    readonly permit: Permit;
    /** Told what is about to be written. */
    readonly writing: (taken: Taken) => void;
  },
): ResultAsync<Taken, SyncError | Unheld> {
  return safeTry(async function* () {
    let place = yield* onMain(storage);
    let known = yield* recognise(storage, place, state.sent, arrived);
    if (known.copied) {
      yield* written(
        storage.sync.rename({
          was: place.device,
          device: newChangeId(),
          after: known.sent,
        }),
      );
      place = yield* onMain(storage);
      known = yield* recognise(storage, place, state.sent, arrived);
    }
    const spans = lineSpans(place);
    const isOwn = ({ device, seq }: HistoryEntry) =>
      spans.some(
        (span) =>
          span.device === device &&
          seq >= span.first &&
          seq <= Math.min(span.last, known.sent),
      );

    let now = state;
    // An earlier push of this device's landed, though its answer was lost.
    const others = arrived.findIndex(({ part }) => !part.entries.every(isOwn));
    const landed = others === -1 ? arrived : arrived.slice(0, others);
    if (landed.length > 0) {
      const parts = landed.map(({ part }) => part);
      const to = {
        ...now,
        agreed: landed.at(-1)?.rev ?? now.agreed,
        sent: parts.at(-1)?.entries.at(-1)?.seq ?? now.sent,
      };
      yield* written(
        storage.sync.write({
          from: now,
          to,
          agreed: (yield* advance(storage, now.version, parts)).agreed,
          revisions: landed.map(({ rev, part }) => revisionOf(rev, part)),
        }),
      );
      now = to;
    }
    if (others === -1)
      return ok({
        value: { state: now, received: 0 },
        written: NOTHING_WRITTEN,
      });

    const rest = arrived.slice(others);
    const parts = rest.map(({ part }) => part);
    yield* checkKnown(parts);
    const { agreed, records } = yield* advance(storage, now.version, parts);
    yield* checkRecords(agreed, lastToChange(rest));
    let combined: Pick<SyncWrite, "agreed" | "live">;
    if (place.last > known.sent)
      combined = yield* combineStored(storage, {
        version: now.version,
        sent: known.sent,
        agreedSent: now.sent,
        last: place.last,
        parts,
        isOwn,
      });
    else {
      // Nothing here is unsent, so the records become the server's.
      yield* checkStory(storage, records);
      const live = { last: place.last, records };
      combined = { agreed, live };
    }
    const received = parts.map((part) => ({
      ...part,
      // This device's own are in its log already.
      entries: part.entries.filter((entry) => !isOwn(entry)),
      starts: part.starts.filter(({ seq }) =>
        part.entries.some((entry) => entry.seq === seq && !isOwn(entry)),
      ),
    }));
    // Another device may have taken the version back past a merge made here.
    const reach = yield* stored(
      ResultAsync.fromSafePromise(
        reachOfReceived(storage, received, now.version),
      ),
    );
    const [doubts] = doubtBases(yield* stored(storage.versions.list()), reach);
    if (combined.live && doubts?.kind === "doubtBases")
      combined = { ...combined, live: { ...combined.live, doubts } };
    const to = {
      ...now,
      agreed: rest.at(-1)?.rev ?? now.agreed,
      sent: known.sent,
    };
    const taken: Taken = {
      value: {
        state: to,
        received: received.reduce(
          (sum, { entries }) => sum + entries.length,
          0,
        ),
      },
      written: yield* writtenBy(storage, combined.live?.records ?? []),
    };
    yield* about.permit(taken.written);
    about.writing(taken);
    yield* written(
      storage.sync.write({
        from: now,
        to,
        ...combined,
        received,
        revisions: rest.map(({ rev, part }) => revisionOf(rev, part)),
      }),
    );
    return ok(taken);
  });
}

/**
 * One sync: takes in what other devices sent, then sends what this one has
 * written. It finishes a first upload that stopped halfway, too.
 */
export function syncWorld(
  connection: Connection,
): ResultAsync<SyncReport, SyncError> {
  const { storage } = connection;
  return queued(connection, () =>
    safeTry(async function* () {
      yield* onMain(storage);
      const found = yield* stored(storage.sync.state());
      if (found === null) return err<never, SyncError>({ kind: "not_syncing" });
      let state = found.upload ? yield* upload(connection, found) : found;
      const world = state.world as string;
      const sentBefore = state.sent;
      let received = 0;
      for (let round = 0; round < ROUNDS; round += 1) {
        const arrived = yield* pullAll(connection, world, state.agreed);
        const taken =
          arrived.length === 0
            ? ok({ state, received: 0 })
            : await apply(connection, state, arrived);
        // Something was written here while the pull ran.
        if (taken.isErr() && taken.error.kind === "busy") {
          state = (yield* stored(storage.sync.state())) ?? state;
          continue;
        }
        if (taken.isErr()) return err(taken.error);
        state = taken.value.state;
        received += taken.value.received;

        const pushed = await pushAll(connection, state);
        if (pushed.isOk())
          return ok({ received, sent: pushed.value.sent - sentBefore });
        // Another device pushed since the pull, or this one's answer to an
        // earlier push was lost. The next pull tells.
        if (pushed.error.kind !== "refused") return err(pushed.error);
        state = (yield* stored(storage.sync.state())) ?? state;
      }
      return err<never, SyncError>({ kind: "busy" });
    }),
  );
}

function pushAll(
  connection: Connection,
  start: SyncState,
): ResultAsync<SyncState, SyncError> {
  const { storage } = connection;
  return safeTry(async function* () {
    let state = start;
    for (;;) {
      const place = yield* onMain(storage);
      const entries = yield* nextEntries(storage, state.sent);
      if (entries.length === 0) return ok(state);
      if (state === start) yield* checkStory(storage);
      const part = yield* packed(storage, entries);
      const { agreed } = yield* advance(storage, state.version, [part]);
      const { rev } = yield* push(
        connection,
        { ...state, world: state.world as string },
        state.agreed,
        place,
        part,
        sentRecords(agreed),
      );
      const revision = revisionOf(rev, part);
      const to = { ...state, agreed: rev, sent: revision.last };
      yield* written(
        storage.sync.write({
          from: state,
          to,
          agreed,
          revisions: [revision],
        }),
      );
      state = to;
    }
  });
}

// ------------------------------------------------------------------ Opening

/** The worlds this identity can open on this device. */
export const listWorlds = (
  transport: SyncTransport,
): ResultAsync<readonly ListedWorld[], SyncError> =>
  transport.send("list", {}).map(({ worlds }) => worlds);

/** A world from the server, ready to be put in new storage. */
export type Downloaded = Parameters<StorageAdapter["sync"]["open"]>[0];

/**
 * The server's world `world` as it is now, for the storage of a device with
 * the ID `device`. Nothing is written, so a download that fails leaves nothing.
 */
export function downloadWorld(
  transport: SyncTransport,
  world: string,
  device: string,
): ResultAsync<Downloaded, SyncError> {
  return safeTry(async function* () {
    const { rev, rows } = yield* currentRecords(transport, world);
    // Asked after the records: what comes under this device's ID later than
    // this is after `rev` too, and the next pull brings it.
    const { held } = yield* transport.send("status", { world, device });
    const agreed: AgreedRecord[] = [];
    for (const { collection, body, deleted } of rows) {
      const name = LOGGED_COLLECTIONS.find((known) => known === collection);
      if (!name) return err<never, SyncError>({ kind: "newer_app" });
      const record = yield* parseRecord(body);
      agreed.push({
        collection: name,
        record,
        ...(deleted ? { deleted } : {}),
      });
    }
    yield* checkRecords(agreed, () => rev);
    return ok({
      records: stateFrom(agreed.filter(({ deleted }) => !deleted)),
      deleted: agreed.filter(({ deleted }) => deleted),
      state: {
        token: null,
        world,
        version: MAIN,
        agreed: rev,
        sent: 0,
        upload: null,
        log: rev > 0 ? { next: 1, through: rev } : null,
      },
      // This browser had the world before, under this ID: its entries are
      // on the server, and the numbers after them aren't free.
      ...(held > 0 ? { device: newChangeId() } : {}),
    });
  });
}

/**
 * Puts a downloaded world in `storage`, which must be as it was made. The
 * writer can write in it from then on; `fetchLog` brings the log from before.
 */
export const putDownloaded = (
  storage: StorageAdapter,
  downloaded: Downloaded,
): ResultAsync<void, SyncError> =>
  written(storage.sync.open(downloaded), { kind: "not_empty" });

/** Both at once, for storage that is there already. */
export function openWorld(
  connection: Connection & { readonly world: string },
): ResultAsync<void, SyncError> {
  const { storage, transport, world } = connection;
  return queued(connection, () =>
    onMain(storage)
      .andThen(({ device }) => downloadWorld(transport, world, device))
      .andThen((downloaded) => putDownloaded(storage, downloaded)),
  );
}

const parseRecord = Result.fromThrowable(
  (body: string): JsonValue => JSON.parse(body),
  (): SyncError => ({
    kind: "protocol",
    error: { path: "records", reason: "a record is not JSON" },
  }),
);

/** Every record of the world, all as one revision left them. */
export function currentRecords(
  transport: SyncTransport,
  world: string,
): ResultAsync<{ rev: number; rows: RecordRow[] }, SyncError> {
  return safeTry(async function* () {
    for (let round = 0; round < ROUNDS; round += 1) {
      const joiner = createJoiner<RecordRow>();
      const rows: RecordRow[] = [];
      let after: RecordCursor | null = null;
      let rev: number | null = null;
      for (;;) {
        const page: {
          rev: number;
          rows: readonly RecordRow[];
          more: boolean;
        } = yield* transport.send("records", { world, version: MAIN, after });
        rev ??= page.rev;
        // Another device pushed meanwhile: these pages are of two worlds.
        if (page.rev !== rev) break;
        rows.push(...joiner.add(page.rows, page.more));
        if (!page.more) return ok({ rev, rows });
        const end = page.rows.at(-1);
        if (end)
          after = { collection: end.collection, key: end.key, part: end.part };
      }
    }
    return err<never, SyncError>({ kind: "busy" });
  });
}

/**
 * Brings the log from before this device opened the world, oldest first, and
 * keeps each page as it comes, so that it can stop anywhere and go on later.
 * Resolves with whether all of it is here. `pages` stops it sooner: after that
 * many have been stored. A bundle longer than a page counts once, when all of
 * it has come, because nothing of it can be kept before.
 */
export function fetchLog(
  connection: Connection,
  pages = Number.POSITIVE_INFINITY,
): ResultAsync<boolean, SyncError> {
  // One at a time: two would each store pages the other is still joining.
  // Syncs have a queue of their own, and go on between pages.
  return queued(connection, () => fetchPages(connection, pages), fetches);
}

function fetchPages(
  connection: Connection,
  pages: number,
): ResultAsync<boolean, SyncError> {
  const { storage } = connection;
  return safeTry(async function* () {
    let joiner = createJoiner<BundleRow>();
    /** Null to start from what is stored. */
    let after: BundleCursor | null = null;
    for (let kept = 0; kept < pages; ) {
      // Syncs can run between pages, so each starts from the stored state.
      const state = yield* stored(storage.sync.state());
      if (state === null || state.world === null)
        return err<never, SyncError>({ kind: "not_syncing" });
      if (state.log === null) return ok(true);
      const { next, through } = state.log;
      if (after === null) {
        joiner = createJoiner<BundleRow>();
        after = afterRevision(next - 1);
      }
      const pulled: {
        arrived: Arrived[];
        after: BundleCursor;
        more: boolean;
      } = yield* pullPage(connection, state.world, after, through, joiner);
      after = pulled.after;
      const { arrived, more } = pulled;
      const last = arrived.at(-1)?.rev ?? next - 1;
      if (arrived.length === 0 && more) continue;
      const landed = yield* queued(connection, () =>
        stored(storage.sync.state()).andThen((from) => {
          // Another call has been here meanwhile.
          if (from?.log?.next !== next) return ok(false);
          return written(
            storage.sync.write({
              from,
              to: { ...from, log: more ? { next: last + 1, through } : null },
              received: arrived.map(({ part }) => part),
              revisions: arrived.map(({ rev, part }) => revisionOf(rev, part)),
            }),
          ).map(() => true);
        }),
      );
      if (!landed) after = null;
      else if (!more) return ok(true);
      else kept += 1;
    }
    return ok(false);
  });
}
