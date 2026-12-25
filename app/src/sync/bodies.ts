/**
 * Stored requests and agent sessions on other devices (`docs/rebuild/sync.md`,
 * "Requests and sessions"). The log names each one a device wrote, so every
 * device knows of them; what they say goes to a bucket on the server, and is
 * fetched when somebody opens one.
 *
 * What is fetched is only shown. It is never put in this device's own
 * `requests` or `agentRecords`, so nothing here can go on with a session that
 * another device started, and no two devices ever write the same one.
 */
import { err, ok, okAsync, type Result, ResultAsync } from "neverthrow";
import { hasAllPieces, isPiece } from "~/agent/conversation";
import { isLinked, isLocalAgentRecord } from "~/storage/change-log";
import { failure } from "~/storage/internal";
import { rootStorage } from "~/storage/origin";
import { createCommandQueue } from "~/storage/queue";
import type { BodyProgress } from "~/storage/sync-store";
import type {
  StorageAdapter,
  StorageError,
  StoredAgentRecord,
  StoredRequest,
} from "~/storage/types";
import { through } from "./bundle";
import {
  BODY_COLLECTIONS,
  type BodyCollection,
  type ListedBody,
  MAX_BODY_BYTES,
} from "./protocol";
import type { SyncTransport, TransportError } from "./transport";

/**
 * 2 for a piece of a session (`agent/conversation.ts`), and 1 for the rest.
 * Builds that keep a session whole then say that a newer one wrote it, and
 * go on reading what they can.
 */
export const BODY_FORMAT = 2;

export type BodyError =
  | TransportError
  | { readonly kind: "storage"; readonly error: StorageError }
  /** The server doesn't have it yet. `device` is its device's name. */
  | { readonly kind: "not_sent"; readonly device: string | null }
  /** Sync is turned off on this device. */
  | { readonly kind: "off" }
  /** A newer build wrote it. */
  | { readonly kind: "newer_app" }
  | { readonly kind: "unreadable"; readonly message: string };

/** Marks the writer dismissed are about this device's own changes. */
const travels = (collection: BodyCollection, key: string) =>
  isLinked(collection, key) &&
  !key.startsWith("agent-marks/") &&
  !isLocalAgentRecord(collection, key);

const stored = <T>(
  result: ResultAsync<T, StorageError>,
): ResultAsync<T, BodyError> =>
  result.mapErr((error) => ({ kind: "storage", error }));

async function pack(
  record: StoredRequest | StoredAgentRecord,
): Promise<Uint8Array<ArrayBuffer>> {
  const format = "sessionId" in record && isPiece(record) ? BODY_FORMAT : 1;
  const json = JSON.stringify({ format, record });
  return new Uint8Array(
    await through(
      new TextEncoder().encode(json),
      new CompressionStream("gzip"),
    ),
  );
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The record in a body, as far as storage would know it by its fields. */
async function unpack(
  bytes: Uint8Array<ArrayBuffer>,
  collection: BodyCollection,
  key: string,
): Promise<Result<StoredRequest | StoredAgentRecord, BodyError>> {
  const unreadable = (message: string) =>
    err<never, BodyError>({ kind: "unreadable", message });
  let value: unknown;
  try {
    value = JSON.parse(
      new TextDecoder().decode(
        await through(bytes, new DecompressionStream("gzip")),
      ),
    );
  } catch (cause) {
    return unreadable(cause instanceof Error ? cause.message : String(cause));
  }
  if (!isObject(value)) return unreadable("expected an object");
  if (typeof value.format === "number" && value.format > BODY_FORMAT)
    return err({ kind: "newer_app" });
  const { record } = value;
  if (!isObject(record) || record.id !== key)
    return unreadable(`expected the record ${key}`);
  const fine =
    collection === "requests"
      ? "request" in record && typeof record.createdAt === "number"
      : typeof record.sessionId === "string" &&
        typeof record.kind === "string" &&
        "data" in record;
  // Whoever opens it checks what `request` and `data` hold, as for its own.
  return fine
    ? ok(record as unknown as StoredRequest | StoredAgentRecord)
    : unreadable("expected a stored record");
}

// ------------------------------------------------------------------ Sending

/** Most entries looked through, and most kept ones sent, between two marks. */
const ENTRIES = 50;
const KEPT = 10;

const sending = createCommandQueue();

/**
 * Sends the bodies the server doesn't have as they are now: first those named
 * by entries it already holds, then the ones from before. It can stop
 * anywhere, and the next call goes on; a body sent twice only replaces itself.
 */
export function sendBodies(connection: {
  readonly storage: StorageAdapter;
  readonly transport: SyncTransport;
  /** What this device is called. */
  readonly name: string;
}): ResultAsync<void, BodyError> {
  const { storage } = connection;
  return sending<void, BodyError>(
    storage,
    () => new ResultAsync(sendAll(connection)),
    (cause) => failure({ operation: "load" }, cause),
  ).mapErr((error) =>
    error.kind === "failure" ? { kind: "storage", error } : error,
  );
}

/** Which devices have told the server what they are called, by this page. */
const told = new WeakMap<StorageAdapter, string>();

async function sendAll({
  storage,
  transport,
  name,
}: Parameters<typeof sendBodies>[0]): Promise<Result<void, BodyError>> {
  for (;;) {
    const state = await stored(storage.sync.state());
    if (state.isErr()) return err(state.error);
    if (!state.value?.world || state.value.upload) return ok(undefined);
    const { world, sent } = state.value;
    const place = await stored(storage.sync.place());
    if (place.isErr()) return err(place.error);
    const { device } = place.value;
    if (told.get(rootStorage(storage)) !== device) {
      const said = await transport.send("device", { world, device, name });
      if (said.isErr()) return err(said.error);
      told.set(rootStorage(storage), device);
    }
    const found = await stored(storage.sync.bodies());
    if (found.isErr()) return err(found.error);
    const progress: BodyProgress = found.value ?? {
      log: sent,
      backlog: { collection: BODY_COLLECTIONS[0], after: "" },
    };
    const next = await stored(nextBodies(storage, progress, sent));
    if (next.isErr()) return err(next.error);
    if (next.value === null) return ok(undefined);
    for (const { collection, key } of next.value.bodies) {
      const record = await (
        storage[collection] as {
          load(
            key: string,
          ): ResultAsync<StoredRequest | StoredAgentRecord, StorageError>;
        }
      ).load(key);
      if (record.isErr()) {
        // Deleted since.
        if (record.error.kind === "not_found") continue;
        return err({ kind: "storage", error: record.error });
      }
      const body = await pack(record.value);
      if (body.length > MAX_BODY_BYTES) {
        // The server would refuse it, and the others shouldn't wait for it.
        console.warn(`${collection}/${key} is too large to send`, body.length);
        continue;
      }
      const put = await transport.putBody(
        { world, device, collection, key },
        body,
      );
      if (put.isOk()) continue;
      const { error } = put;
      // It never will take this one, and the others shouldn't wait for it.
      if (error.kind === "http" && [400, 413].includes(error.status)) {
        console.warn(`The server refused ${collection}/${key}`, error);
        continue;
      }
      return err(error);
    }
    const kept = await stored(storage.sync.keepBodies(next.value.progress));
    if (kept.isErr()) return err(kept.error);
  }
}

interface Batch {
  readonly bodies: readonly {
    readonly collection: BodyCollection;
    readonly key: string;
  }[];
  /** Where it stands once they are sent. */
  readonly progress: BodyProgress;
}

/** What to send next, given that entries up to `sent` are on the server. */
function nextBodies(
  storage: StorageAdapter,
  progress: BodyProgress,
  sent: number,
): ResultAsync<Batch | null, StorageError> {
  const { log, backlog } = progress;
  if (log < sent)
    return storage.history
      .log({ after: log, limit: ENTRIES })
      .map((entries): Batch => {
        const known = entries.filter(({ seq }) => seq <= sent);
        const named = new Map(
          known.flatMap(({ links }) =>
            links
              .filter((link) => !link.deleted)
              .map(({ collection, key }) => [
                `${collection}/${key}`,
                { collection, key },
              ]),
          ),
        );
        return {
          bodies: [...named.values()].filter(({ collection, key }) =>
            travels(collection, key),
          ),
          progress: { log: known.at(-1)?.seq ?? sent, backlog },
        };
      });
  if (backlog === null) return okAsync(null);
  const { collection } = backlog;
  return storage.sync
    .linkedKeys({ ...backlog, limit: KEPT })
    .map((keys): Batch => {
      const last = keys.at(-1);
      const following =
        BODY_COLLECTIONS[BODY_COLLECTIONS.indexOf(collection) + 1];
      return {
        bodies: keys
          .filter((key) => travels(collection, key))
          .map((key) => ({ collection, key })),
        progress: {
          log,
          backlog:
            last !== undefined
              ? { collection, after: last }
              : following
                ? { collection: following, after: "" }
                : null,
        },
      };
    });
}

// ------------------------------------------------------------------ Reading

/** Most bodies of one session fetched at once. */
const AT_ONCE = 6;

interface Reading {
  readonly storage: StorageAdapter;
  readonly transport: SyncTransport;
  /** Whether sync is turned off here, so that nothing may be fetched. */
  readonly off?: () => boolean;
}

/**
 * The bodies of record `key`, or of those under it, from the server; empty
 * for a world that doesn't sync, and `not_sent` when the server has none.
 */
async function fetchBodies(
  reading: Reading,
  collection: BodyCollection,
  key: string,
  under: boolean,
): Promise<Result<(StoredRequest | StoredAgentRecord)[], BodyError>> {
  const { storage, transport } = reading;
  const state = await stored(storage.sync.state());
  if (state.isErr()) return err(state.error);
  const world = state.value?.world;
  if (!world || state.value?.upload) return ok([]);
  /** `error`, if it is another device's; nothing, if it is nobody's. */
  const without = async (
    error: BodyError,
    devices: readonly { readonly device: string; readonly name: string }[] = [],
  ): Promise<Result<[], BodyError>> => {
    const writer = await writerOf(storage, collection, key, under);
    if (writer.isErr()) return err(writer.error);
    const { value } = writer;
    // Unless the log is still arriving, it names what other devices wrote.
    if (value === "here" || (value === null && state.value?.log === null))
      return ok([]);
    if (error.kind !== "not_sent") return err(error);
    const known = devices.find(({ device }) => device === value);
    return err({ kind: "not_sent", device: known?.name ?? null });
  };
  if (reading.off?.()) return without({ kind: "off" });
  const listed = await transport.send("bodies", {
    world,
    collection,
    key,
    under,
  });
  if (listed.isErr()) return without(listed.error);
  const { bodies, devices } = listed.value;
  // Two devices have the same key only after a browser profile was copied.
  // One device's are then read, and not a mixture.
  const from = bodies[0]?.device;
  const wanted = bodies.filter(({ device }) => device === from);
  if (from === undefined)
    return without({ kind: "not_sent", device: null }, devices);
  const records: (StoredRequest | StoredAgentRecord)[] = [];
  for (let at = 0; at < wanted.length; at += AT_ONCE) {
    const some = await Promise.all(
      wanted.slice(at, at + AT_ONCE).map(async (body: ListedBody) => {
        const bytes = await transport.getBody({ world, collection, ...body });
        if (bytes.isErr()) return err<never, BodyError>(bytes.error);
        return bytes.value === null
          ? err<never, BodyError>({ kind: "not_sent", device: null })
          : unpack(bytes.value, collection, body.key);
      }),
    );
    for (const record of some) {
      if (record.isErr()) return err(record.error);
      records.push(record.value);
    }
  }
  if (under && !isWhole(records)) {
    const known = devices.find(({ device }) => device === from);
    return err({ kind: "not_sent", device: known?.name ?? null });
  }
  return ok(records);
}

/** Whether a session is here with every step it says it has. */
function isWhole(
  records: readonly (StoredRequest | StoredAgentRecord)[],
): boolean {
  const kinds = records.flatMap((record) => ("kind" in record ? [record] : []));
  if (kinds.some(isPiece)) return hasAllPieces(kinds);
  const session = kinds.find(({ kind }) => kind === "session");
  if (!session) return false;
  const steps = isObject(session.data) ? session.data.steps : undefined;
  return (
    typeof steps !== "number" ||
    kinds.filter(({ kind }) => kind === "step").length >= steps
  );
}

/** Revisions looked through at once. */
const REVISIONS = 100;

/**
 * The device whose log names a record: the newest to, "here" for this one, or
 * null for none.
 */
function writerOf(
  storage: StorageAdapter,
  collection: BodyCollection,
  key: string,
  under: boolean,
): ResultAsync<string | null, BodyError> {
  const names = (link: { collection: string; key: string }) =>
    link.collection === collection &&
    (under ? link.key.startsWith(`${key}/`) : link.key === key);
  const find = async (): Promise<Result<string | null, StorageError>> => {
    const place = await storage.sync.place();
    if (place.isErr()) return err(place.error);
    const own = new Set([
      place.value.device,
      ...place.value.line.map(({ device }) => device),
    ]);
    const revisions = await storage.sync.revisions();
    if (revisions.isErr()) return err(revisions.error);
    const newest = revisions.value.reverse();
    for (let at = 0; at < newest.length; at += REVISIONS) {
      const ranges = newest.slice(at, at + REVISIONS);
      const read = await Promise.all(
        ranges.map((range) => storage.sync.entries(range)),
      );
      for (const [index, entries] of read.entries()) {
        if (entries.isErr()) return err(entries.error);
        const device = ranges[index]?.device ?? "";
        if (entries.value.some(({ links }) => links.some(names)))
          return ok(own.has(device) ? "here" : device);
      }
    }
    return ok(null);
  };
  return stored(new ResultAsync(find()));
}

/**
 * `storage` for whoever shows a request or a session: one that isn't on this
 * device is fetched, and nothing of it is kept. What stops that is a storage
 * failure whose message `describe` gives. Everything else is `storage`'s own.
 */
export function readingBodies(
  reading: Reading,
  describe: (error: BodyError) => string,
): StorageAdapter {
  const { storage } = reading;
  const fetched = <T extends StoredRequest | StoredAgentRecord>(
    collection: BodyCollection,
    key: string,
    under: boolean,
  ): ResultAsync<T[], StorageError> =>
    new ResultAsync(fetchBodies(reading, collection, key, under))
      .map((records) => records as T[])
      .mapErr(
        (error): StorageError =>
          error.kind === "storage"
            ? error.error
            : {
                kind: "failure",
                operation: "load",
                collection,
                id: key,
                message: describe(error),
                cause: error,
              },
      );
  return {
    ...storage,
    requests: {
      ...storage.requests,
      load: (id) =>
        storage.requests
          .load(id)
          .orElse((missing) =>
            missing.kind === "not_found"
              ? fetched<StoredRequest>("requests", id, false).andThen(
                  ([record]) => (record ? ok(record) : err(missing)),
                )
              : err(missing),
          ),
    },
    agentRecords: {
      ...storage.agentRecords,
      listForSession: (id) =>
        storage.agentRecords
          .listForSession(id)
          .andThen((records) =>
            records.length > 0
              ? okAsync(records)
              : fetched<StoredAgentRecord>("agentRecords", id, true).map(
                  (found) => found.filter(({ sessionId }) => sessionId === id),
                ),
          ),
    },
  };
}
