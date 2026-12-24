/**
 * The Cloudflare Worker (`app/wrangler.jsonc`): serves the built app from
 * `./dist` and the sync API under `/api/sync/` (`src/sync/protocol.ts`),
 * which keeps every world in the D1 database bound as `DB` (`worlds.ts`).
 * While none is bound, sync refuses every request.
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
import { SYNC_API_PREFIX } from "../sync/protocol";
import { type AccessVerifier, createAccessVerifier } from "./access";
import { personOf } from "./people";
import { handleLlmProxy, type UpstreamFetch } from "./proxy";
import { type D1Database, handleSync } from "./worlds";

/** The parts of the Workers runtime types this Worker uses. */
export interface Fetcher {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  readonly ASSETS: Fetcher;
  /** The database of people and synced worlds. Bound when sync goes live. */
  readonly DB?: D1Database;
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
  let person: string;
  try {
    person = await personOf(env.DB, access.email);
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    return refuse(500, `the account database failed: ${reason}`);
  }
  if (account) {
    const answer: AccountResponse = { email: access.email };
    return Response.json(answer, { headers: { "cache-control": "no-store" } });
  }
  return handleSync(
    request,
    url.pathname.slice(SYNC_API_PREFIX.length),
    env.DB,
    person,
  );
}

/**
 * The Durable Object an earlier design kept each world in. Nothing calls it.
 * It stays exported and bound, because removing the class deletes what it
 * holds, and that this is nothing has to be checked first
 * (`worldcrafter-zcsu`).
 */
export class SyncWorld {
  fetch(): Response {
    return refuse(410, "worlds are not kept here any more");
  }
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
