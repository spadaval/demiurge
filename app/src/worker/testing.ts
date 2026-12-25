/**
 * The Worker run in-process for tests, with `bun:sqlite` standing in for D1:
 * the same SQL and the real migrations, one transaction for each batch, and
 * the limits D1 has that this code could meet.
 */

import { Database } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import type { AccessVerifier } from "./access";
import type { R2Bucket } from "./bodies";
import { type Env, handleRequest } from "./index";
import type { UpstreamFetch } from "./proxy";
import type { D1Database, D1Statement } from "./worlds";

const MIGRATIONS = new URL("../../migrations/", import.meta.url);
/** The names of the migrations, in the order Wrangler applies them. */
export const migrations = (): string[] => readdirSync(MIGRATIONS).sort();

const MAX_VALUES = 100;
const MAX_ROW_BYTES = 2_000_000;

type Value = string | number | null;
interface Bound extends D1Statement {
  readonly sql: string;
  readonly values: readonly Value[];
}

/**
 * A D1 database in memory, with the first `applied` migrations. `sqlite` is
 * what it holds, for tests to read.
 */
export function sqliteD1(
  applied = migrations().length,
): D1Database & { readonly sqlite: Database } {
  const sqlite = new Database(":memory:");
  // As D1 always has it.
  sqlite.exec("PRAGMA foreign_keys = ON");
  // As Wrangler keeps count of them.
  sqlite.exec(
    "CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)",
  );
  for (const name of migrations().slice(0, applied)) {
    sqlite.exec(readFileSync(new URL(name, MIGRATIONS), "utf8"));
    sqlite.run("INSERT INTO d1_migrations (name) VALUES (?)", [name]);
  }
  const statement = (sql: string, values: readonly Value[]): Bound => ({
    sql,
    values,
    bind: (...next) => statement(sql, next),
  });
  return {
    sqlite,
    prepare: (sql) => statement(sql, []),
    async batch(statements) {
      // A real database is a round trip away: other requests run meanwhile.
      await Bun.sleep(0);
      return sqlite.transaction(() =>
        (statements as Bound[]).map(({ sql, values }) => {
          const bytes = values.reduce<number>(
            (sum, value) => sum + Buffer.byteLength(String(value)),
            0,
          );
          if (values.length > MAX_VALUES || bytes > MAX_ROW_BYTES)
            throw new Error("D1_ERROR: string or blob too big: SQLITE_TOOBIG");
          return { results: sqlite.query(sql).all(...values) };
        }),
      )();
    },
  };
}

/** A bucket in memory. `held` is what it holds, for tests to read. */
export function memoryBucket(): R2Bucket & {
  readonly held: Map<string, Uint8Array<ArrayBuffer>>;
} {
  const held = new Map<string, Uint8Array<ArrayBuffer>>();
  return {
    held,
    async put(key, value) {
      if (Buffer.byteLength(key) > 1024) throw new Error("the key is too long");
      const bytes = new Uint8Array(await new Response(value).arrayBuffer());
      held.set(key, bytes);
      return { size: bytes.length };
    },
    async get(key) {
      const bytes = held.get(key);
      return bytes ? { body: new Blob([bytes]).stream() } : null;
    },
  };
}

export const allowAll: AccessVerifier = async () => ({
  ok: true,
  email: "writer@example.com",
});

/**
 * A `fetch` that reaches an in-process Worker. `vars` are laid over its
 * environment (variables and secrets, such as `LLM_UPSTREAMS`), and
 * `fetchUpstream` answers what the inference proxy sends on.
 */
export function inProcessWorker(
  verify: AccessVerifier | null = allowAll,
  {
    vars = {},
    fetchUpstream = async () => new Response(null, { status: 599 }),
    db = sqliteD1(),
    bucket = memoryBucket(),
  }: {
    vars?: Record<string, unknown>;
    fetchUpstream?: UpstreamFetch;
    /** Null for a Worker with no database bound. */
    db?: D1Database | null;
    /** Null for a Worker with no bucket bound. */
    bucket?: R2Bucket | null;
  } = {},
): {
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  readonly env: Env;
} {
  const env: Env = {
    ...vars,
    ASSETS: { fetch: async () => new Response("asset") },
    ...(db ? { DB: db } : {}),
    ...(bucket ? { REQUESTS: bucket } : {}),
  };
  return {
    env,
    fetch: async (url, init) => {
      const request = new Request(new URL(url, "https://app.test"), init);
      // A real fetch says so whenever it knows the length.
      const { body } = init;
      if (typeof body === "string" || body instanceof Uint8Array)
        request.headers.set("content-length", String(Buffer.byteLength(body)));
      return disconnectOnAbort(
        await handleRequest(request, env, verify, fetchUpstream),
        init.signal ?? null,
      );
    },
  };
}

/**
 * `response` as a real `fetch` gives it: aborting `signal` first rejects,
 * and aborting it later errors the body
 * the client reads and cancels the Worker's, as a client disconnecting does.
 */
function disconnectOnAbort(
  response: Response,
  signal: AbortSignal | null,
): Response {
  // A real fetch aborted before its answer rejects instead.
  signal?.throwIfAborted();
  if (signal === null || response.body === null) return response;
  const pipe = new TransformStream<Uint8Array, Uint8Array>();
  response.body.pipeTo(pipe.writable, { signal }).catch(() => undefined);
  return new Response(pipe.readable, response);
}
