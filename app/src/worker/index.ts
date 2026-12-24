/**
 * The Cloudflare Worker (`app/wrangler.jsonc`): serves the built app from
 * `./dist` and the sync API under `/api/sync/` (`src/sync/protocol.ts`),
 * which keeps every world in the D1 database bound as `DB` (`worlds.ts`).
 * The bodies of requests and sessions are in the bucket bound as `REQUESTS`
 * (`bodies.ts`), which nothing else needs.
 * While no database is bound or `SYNC_OFF` is set, sync refuses every request.
 * While a migration is missing, it refuses those that need it (`schema.ts`).
 *
 * The app itself is open to anyone. Under `/api/` everything needs somebody
 * signed in: the API answers only requests that carry a valid Cloudflare
 * Access token (`access.ts`), and what is stored belongs to the person the
 * token's address leads to (`people.ts`). `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` name the Access
 * application; while either is unset it refuses every request.
 *
 * Under `/api/llm/` it is also an optional inference proxy (`proxy.ts`) to
 * the model servers `LLM_UPSTREAMS` lists, behind the same Access check.
 *
 * Imports here are relative: Wrangler bundles this file on its own.
 */

import {
  ACCOUNT_PATH,
  type AccountResponse,
  returnUrl,
  SIGN_IN_PATH,
} from "../account/protocol";
import { LLM_PROXY_PREFIX } from "../llm/proxy";
import { BODY_ROUTE, ROWS_HEADER, SYNC_API_PREFIX } from "../sync/protocol";
import { type AccessVerifier, createAccessVerifier } from "./access";
import { handleBody, type R2Bucket } from "./bodies";
import { personOf } from "./people";
import { handleLlmProxy, type UpstreamFetch } from "./proxy";
import { missingMigration } from "./schema";
import { type D1Database, type D1Result, handleSync } from "./worlds";

/** The parts of the Workers runtime types this Worker uses. */
export interface Fetcher {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  readonly ASSETS: Fetcher;
  /** The database of people and synced worlds. Only the live site has one. */
  readonly DB?: D1Database;
  /** The bodies of requests and sessions. Only the live site has it. */
  readonly REQUESTS?: R2Bucket;
  /** Set to anything, turns those bodies off and leaves the rest of sync on. */
  readonly REQUESTS_OFF?: string;
  /**
   * Set to anything, turns sync and accounts off for everyone. It is a Worker
   * secret, because one takes effect at once and outlives later deploys
   * (docs/rebuild/sync.md, "Turning sync off for everyone").
   */
  readonly SYNC_OFF?: string;
  readonly ACCESS_TEAM_DOMAIN?: string;
  readonly ACCESS_AUD?: string;
  /**
   * The model servers the inference proxy forwards to (`proxy.ts`): a JSON
   * list of `Upstream`s. Their credentials are Worker secrets, read from
   * the environment by the names the list gives.
   */
  readonly LLM_UPSTREAMS?: unknown;
}

const refuse = (status: number, error: string) =>
  Response.json({ error }, { status });

/** `db`, adding up what D1 says each batch read and wrote. */
function counted(db: D1Database) {
  const rows = { read: 0, written: 0 };
  const counting: D1Database = {
    prepare: (sql) => db.prepare(sql),
    async batch(statements) {
      const results: D1Result[] = await db.batch(statements);
      for (const { meta } of results) {
        rows.read += meta?.rows_read ?? 0;
        rows.written += meta?.rows_written ?? 0;
      }
      return results;
    },
  };
  return { db: counting, rows };
}

/**
 * Routes one request: static assets, or an API call checked against Access:
 * a sync call goes to the database (`worlds.ts`), and an inference call to the
 * proxy, which sends it on with `fetchUpstream`.
 */
export async function handleRequest(
  request: Request,
  env: Env,
  verify: AccessVerifier | null,
  fetchUpstream: UpstreamFetch = (upstream) => fetch(upstream),
): Promise<Response> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
  if (verify === null) {
    return refuse(
      503,
      "the API is not configured: set ACCESS_TEAM_DOMAIN and ACCESS_AUD",
    );
  }
  const access = await verify(request);
  if (!access.ok) return refuse(403, access.reason);
  if (url.pathname.startsWith(LLM_PROXY_PREFIX)) {
    return handleLlmProxy(
      request,
      env.LLM_UPSTREAMS,
      (name): unknown => Reflect.get(env, name),
      fetchUpstream,
    );
  }
  if (url.pathname === SIGN_IN_PATH) {
    // Being here is having signed in: Access let the request through.
    return new Response(null, {
      status: 302,
      headers: {
        location: returnUrl(request.url),
        "cache-control": "no-store",
      },
    });
  }
  const account = url.pathname === ACCOUNT_PATH;
  if (!account && !url.pathname.startsWith(SYNC_API_PREFIX))
    return refuse(404, "no such API route");
  if (env.DB === undefined) {
    return refuse(503, "sync is not configured: bind a D1 database as DB");
  }
  if (env.SYNC_OFF) return refuse(503, "sync is turned off for now");
  const operation = account ? "" : url.pathname.slice(SYNC_API_PREFIX.length);
  const { db, rows } = counted(env.DB);
  let person: string;
  try {
    const missing = await missingMigration(env.DB, operation);
    if (missing !== null)
      return refuse(
        503,
        `the sync database is older than this build: apply ${missing}`,
      );
    person = await personOf(db, access.email);
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    return refuse(500, `the account database failed: ${reason}`);
  }
  if (account) {
    const answer: AccountResponse = { email: access.email };
    return Response.json(answer, { headers: { "cache-control": "no-store" } });
  }
  const response =
    operation === BODY_ROUTE
      ? await handleBody(
          request,
          db,
          env.REQUESTS_OFF ? undefined : env.REQUESTS,
          person,
        )
      : await handleSync(request, operation, db, person);
  // For `scripts/sync-live.ts measure`: D1's limits are in these.
  response.headers.set(
    ROWS_HEADER,
    `${rows.read} read, ${rows.written} written`,
  );
  return response;
}

/** One verifier per isolate, so fetched Access keys are reused. */
let verifier: { key: string; verify: AccessVerifier } | null = null;

function verifierFor(env: Env): AccessVerifier | null {
  const teamDomain = env.ACCESS_TEAM_DOMAIN?.trim() ?? "";
  const audience = env.ACCESS_AUD?.trim() ?? "";
  if (teamDomain === "" || audience === "") return null;
  const key = `${teamDomain}\n${audience}`;
  if (verifier?.key !== key) {
    verifier = {
      key,
      verify: createAccessVerifier({
        teamDomain,
        audience,
        fetch: (url) => fetch(url),
        now: Date.now,
      }),
    };
  }
  return verifier.verify;
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env, verifierFor(env));
  },
};
