/**
 * What a device and the sync Worker (`src/worker/worlds.ts`) say to each
 * other; `docs/rebuild/sync.md` explains why. Each operation of `SyncApi` is
 * `POST /api/sync/<operation>` under Cloudflare Access, with a JSON body, and
 * answers JSON. An error answers `{ error }`: 404 for a world this identity
 * can't see, whether or not it exists, and 409 for a write that doesn't fit
 * what the server holds, after which the device asks again.
 *
 * Bundles and records can be longer than a database row. The server splits
 * them with `splitText` and sends the rows as they are, so no answer has to
 * hold a whole one; the device joins them with `createJoiner`.
 *
 * The bodies of requests and sessions go apart from all that, one to a
 * request: `PUT` and `GET /api/sync/body`, with a `BodyPlace` as the query and
 * the body as it is (`bodies.ts`).
 *
 * Imports here are relative: Wrangler bundles this file with the Worker.
 */
import { err, ok, type Result } from "neverthrow";

export const SYNC_API_PREFIX = "/api/sync/";
/** Under the prefix, where one body goes or comes from. */
export const BODY_ROUTE = "body";
/** The error of a `GET` for a body the server doesn't have. */
export const NO_BODY = "no such body";
/**
 * Most bytes of one body as it is sent, compressed. The largest measured is
 * 0.1 MB, and a full context of a million tokens takes about 2 MB
 * (`docs/rebuild/sync.md`, "Requests and sessions").
 */
export const MAX_BODY_BYTES = 10_000_000;
/** On each answer, the database rows it took: "12 read, 7 written". */
export const ROWS_HEADER = "x-sync-rows";

/**
 * Most UTF-16 units of text in one row. D1 allows a row 2 MB of UTF-8, and a
 * unit is at most three bytes of it.
 */
export const ROW_LENGTH = 500_000;
/**
 * A page of rows stops before it would pass this many units, unless its first
 * row does. A Worker has 128 MB of memory, and a browser unpacks bundles to
 * many times their size.
 */
export const PAGE_LENGTH = 1_000_000;
/** The collections whose bodies are kept in the bucket. */
export const BODY_COLLECTIONS = ["requests", "agentRecords"] as const;
export type BodyCollection = (typeof BODY_COLLECTIONS)[number];

/** Which body: the record it is, and the device that sent it. */
export interface BodyPlace {
  readonly world: string;
  readonly device: string;
  readonly collection: BodyCollection;
  readonly key: string;
}

/** A body the server has. */
export interface ListedBody {
  readonly key: string;
  readonly device: string;
}

/** Most rows in one page. */
export const PAGE_ROWS = 1000;

/** One record as a device sends it. */
export interface SentRecord {
  readonly collection: string;
  readonly key: string;
  /** Its JSON, which the server stores without reading. */
  readonly json: string;
  /** Whether it is deleted; `json` is then what it last said. */
  readonly deleted: boolean;
}

/** One push: a device's entries `first` to `last`, as revision `rev`. */
export interface Revision {
  readonly rev: number;
  readonly device: string;
  readonly first: number;
  readonly last: number;
}

export interface ListedWorld {
  readonly world: string;
  readonly name: string;
  readonly rev: number;
  /** Epoch milliseconds by the server's clock. */
  readonly createdAt: number;
  readonly changedAt: number;
}

/** A place in the rows of a pull. */
export interface BundleCursor {
  readonly rev: number;
  readonly part: number;
}

export interface BundleRow extends Revision, BundleCursor {
  readonly body: string;
}

/** A place in the rows of a world's records. */
export interface RecordCursor {
  readonly collection: string;
  readonly key: string;
  readonly part: number;
}

export interface RecordRow extends RecordCursor {
  readonly body: string;
  readonly deleted: boolean;
}

export interface SyncApi {
  /** This identity's worlds whose first upload has finished. */
  list: {
    request: Record<string, never>;
    response: { readonly worlds: readonly ListedWorld[] };
  };
  /** Makes a world, or finds the one already made with this `token`. */
  create: {
    request: { readonly token: string; readonly name: string };
    response: { readonly world: string };
  };
  status: {
    request: { readonly world: string; readonly device: string };
    response: {
      readonly rev: number;
      /** The revision the first upload ended at; null until it has. */
      readonly finished: number | null;
      /** The last `seq` held of `device`; 0 for none. */
      readonly held: number;
    };
  };
  /** Adds one revision, whole or not at all. 409 unless `base` is newest. */
  push: {
    request: {
      readonly world: string;
      readonly base: number;
      readonly device: string;
      /**
       * The entry a renamed device's first one follows, under its old name:
       * numbering goes on from there. Null for a device that starts at 1.
       */
      readonly follows: {
        readonly device: string;
        readonly seq: number;
      } | null;
      readonly first: number;
      readonly last: number;
      /** `encodeBundle` of the entries. */
      readonly bundle: string;
      readonly version: string;
      /** Every record of `version` the entries changed, as they left it. */
      readonly records: readonly SentRecord[];
    };
    response: { readonly rev: number };
  };
  /** Stores current records during the first upload. 409 after it. */
  upload: {
    request: {
      readonly world: string;
      readonly version: string;
      readonly records: readonly SentRecord[];
    };
    response: Record<string, never>;
  };
  /**
   * Ends the first upload, which shows the world to other devices. 409 unless
   * the server holds `records` records and `device`'s log up to `last`. Asked
   * again, it answers the same.
   */
  finish: {
    request: {
      readonly world: string;
      readonly device: string;
      readonly last: number;
      readonly records: number;
    };
    response: {
      readonly rev: number;
      /** The revisions the upload made, in order. */
      readonly revisions: readonly Revision[];
    };
  };
  /** Bundles after `after`, up to revision `through`, in order. */
  pull: {
    request: {
      readonly world: string;
      readonly after: BundleCursor;
      readonly through: number | null;
    };
    response: { readonly rows: readonly BundleRow[]; readonly more: boolean };
  };
  /** Says what a device is called, for the others to name it by. */
  device: {
    request: {
      readonly world: string;
      readonly device: string;
      readonly name: string;
    };
    response: Record<string, never>;
  };
  /**
   * The bodies the server has of record `key`, or with `under` of all records
   * whose keys start with `key` and a slash, and what the devices are called.
   */
  bodies: {
    request: {
      readonly world: string;
      readonly collection: BodyCollection;
      readonly key: string;
      readonly under: boolean;
    };
    response: {
      readonly bodies: readonly ListedBody[];
      readonly devices: readonly {
        readonly device: string;
        readonly name: string;
      }[];
    };
  };
  /**
   * A version's records after `after`, the deleted ones too, and the revision
   * they are at.
   */
  records: {
    request: {
      readonly world: string;
      readonly version: string;
      readonly after: RecordCursor | null;
    };
    response: {
      readonly rev: number;
      readonly rows: readonly RecordRow[];
      readonly more: boolean;
    };
  };
}

export type SyncOperation = keyof SyncApi;
export type SyncRequest<Op extends SyncOperation> = SyncApi[Op]["request"];
export type SyncResponse<Op extends SyncOperation> = SyncApi[Op]["response"];

// ------------------------------------------------------------------ Rows

/** `text` in pieces a row can hold, never parting a surrogate pair. */
export function splitText(text: string): string[] {
  const parts: string[] = [];
  let from = 0;
  do {
    let to = Math.min(from + ROW_LENGTH, text.length);
    const unit = text.charCodeAt(to - 1);
    // UTF-8 can't hold half a pair: the database would replace it.
    if (to < text.length && unit >= 0xd800 && unit <= 0xdbff) to -= 1;
    parts.push(text.slice(from, to));
    from = to;
  } while (from < text.length);
  return parts;
}

/**
 * Joins rows that arrive in order, over any number of pages. A text is whole
 * once the next one starts or there are no more rows.
 */
export function createJoiner<Row extends { part: number; body: string }>() {
  let open: { row: Row; bodies: string[] } | null = null;
  const close = () => {
    if (!open) return [];
    const whole = { ...open.row, body: open.bodies.join("") };
    open = null;
    return [whole];
  };
  return {
    /** Takes a page's rows and gives the texts it completes. */
    add(rows: readonly Row[], more: boolean): Row[] {
      const whole: Row[] = [];
      for (const row of rows) {
        if (row.part === 0) {
          whole.push(...close());
          open = { row, bodies: [] };
        }
        open?.bodies.push(row.body);
      }
      return more ? whole : [...whole, ...close()];
    },
  };
}

// ------------------------------------------------------------------ Checks

/** A message that isn't the protocol: `path` locates the problem. */
export interface ProtocolError {
  readonly path: string;
  readonly reason: string;
}

type Check<T> = (value: unknown, path: string) => T;

class Invalid extends Error {
  constructor(
    readonly path: string,
    readonly reason: string,
  ) {
    super(reason);
  }
}

/** Runs a check, which throws `Invalid` where `value` isn't what it says. */
export function checked<T>(
  check: Check<T>,
  value: unknown,
): Result<T, ProtocolError> {
  try {
    return ok(check(value, ""));
  } catch (cause) {
    if (!(cause instanceof Invalid)) throw cause;
    return err({ path: cause.path || "(root)", reason: cause.reason });
  }
}

const string: Check<string> = (value, path) => {
  if (typeof value !== "string") throw new Invalid(path, "expected a string");
  return value;
};
const name: Check<string> = (value, path) => {
  const text = string(value, path);
  if (text === "" || text.length > 200)
    throw new Invalid(path, "expected 1 to 200 characters");
  return text;
};
const filled: Check<string> = (value, path) => {
  const text = string(value, path);
  if (text === "")
    throw new Invalid(path, "expected a string that isn't empty");
  return text;
};
const bodyCollection: Check<BodyCollection> = (value, path) => {
  const found = BODY_COLLECTIONS.find((known) => known === value);
  if (!found)
    throw new Invalid(path, `expected ${BODY_COLLECTIONS.join(" or ")}`);
  return found;
};
const integer =
  (least: number): Check<number> =>
  (value, path) => {
    if (!Number.isSafeInteger(value) || (value as number) < least)
      throw new Invalid(path, `expected an integer of at least ${least}`);
    return value as number;
  };
const count = integer(0);
const boolean: Check<boolean> = (value, path) => {
  if (typeof value !== "boolean") throw new Invalid(path, "expected a boolean");
  return value;
};
const orNull =
  <T>(check: Check<T>): Check<T | null> =>
  (value, path) =>
    value === null ? null : check(value, path);
const listOf =
  <T>(check: Check<T>): Check<T[]> =>
  (value, path) => {
    if (!Array.isArray(value)) throw new Invalid(path, "expected an array");
    return value.map((item, i) => check(item, `${path}[${i}]`));
  };
/** Exactly the named fields, each checked; others are left out. */
const object =
  <T extends object>(fields: { [Name in keyof T]: Check<T[Name]> }): Check<T> =>
  (value, path) => {
    if (typeof value !== "object" || value === null || Array.isArray(value))
      throw new Invalid(path, "expected an object");
    return Object.fromEntries(
      Object.entries<Check<unknown>>(fields).map(([field, check]) => [
        field,
        check(
          Reflect.get(value, field),
          path === "" ? field : `${path}.${field}`,
        ),
      ]),
    ) as T;
  };

const revision = {
  rev: integer(1),
  device: name,
  first: integer(1),
  last: integer(1),
};
const recordCursor = { collection: name, key: filled, part: count };
const sentRecords = listOf(
  object<SentRecord>({
    collection: name,
    key: filled,
    json: filled,
    deleted: boolean,
  }),
);

const REQUESTS: { [Op in SyncOperation]: Check<SyncRequest<Op>> } = {
  list: object({}),
  create: object({ token: name, name }),
  status: object({ world: name, device: name }),
  push: object<SyncRequest<"push">>({
    world: name,
    base: count,
    device: name,
    follows: orNull(object({ device: name, seq: integer(1) })),
    first: integer(1),
    last: integer(1),
    bundle: filled,
    version: name,
    records: sentRecords,
  }),
  upload: object<SyncRequest<"upload">>({
    world: name,
    version: name,
    records: sentRecords,
  }),
  finish: object({
    world: name,
    device: name,
    last: integer(1),
    records: count,
  }),
  pull: object<SyncRequest<"pull">>({
    world: name,
    // Part -1 is before a revision's first row.
    after: object({ rev: count, part: integer(-1) }),
    through: orNull(count),
  }),
  device: object({ world: name, device: name, name }),
  bodies: object<SyncRequest<"bodies">>({
    world: name,
    collection: bodyCollection,
    key: filled,
    under: boolean,
  }),
  records: object<SyncRequest<"records">>({
    world: name,
    version: name,
    after: orNull(object(recordCursor)),
  }),
};

const RESPONSES: { [Op in SyncOperation]: Check<SyncResponse<Op>> } = {
  list: object({
    worlds: listOf(
      object({
        world: name,
        name,
        rev: count,
        createdAt: count,
        changedAt: count,
      }),
    ),
  }),
  create: object({ world: name }),
  status: object({ rev: count, finished: orNull(count), held: count }),
  push: object({ rev: integer(1) }),
  upload: object({}),
  finish: object({ rev: count, revisions: listOf(object(revision)) }),
  pull: object({
    rows: listOf(object({ ...revision, part: count, body: string })),
    more: boolean,
  }),
  device: object({}),
  bodies: object({
    bodies: listOf(object({ key: filled, device: name })),
    devices: listOf(object({ device: name, name })),
  }),
  records: object({
    rev: count,
    rows: listOf(object({ ...recordCursor, body: string, deleted: boolean })),
    more: boolean,
  }),
};

export const isSyncOperation = (value: string): value is SyncOperation =>
  Object.hasOwn(REQUESTS, value);

export const checkBodyPlace = (
  value: unknown,
): Result<BodyPlace, ProtocolError> =>
  checked(
    object<BodyPlace>({
      world: name,
      device: name,
      collection: bodyCollection,
      key: filled,
    }),
    value,
  );

export const checkRequest = <Op extends SyncOperation>(
  operation: Op,
  value: unknown,
): Result<SyncRequest<Op>, ProtocolError> =>
  checked(REQUESTS[operation], value);

export const checkResponse = <Op extends SyncOperation>(
  operation: Op,
  value: unknown,
): Result<SyncResponse<Op>, ProtocolError> =>
  checked(RESPONSES[operation], value);
