/**
 * Settings' "Test connection": one tiny chat request to a profile, sent the
 * way generation sends (`send`: directly with the profile's key, or through
 * the app's Worker when the profile is proxied), so it fails where
 * generation would. What it hit is sorted into the few cases a writer can
 * act on, each said in plain words (`describeConnection`).
 */

import { buildRequest, send } from "./client";
import type { BackendProfile, Fetch, LlmError } from "./types";

export type ConnectionResult =
  /** The model answered. `model` is the one the server says answered. */
  | { readonly kind: "ok"; readonly model: string | null }
  /**
   * Nothing usable came back from the URL: it is mistyped or unreachable,
   * the browser blocked it (CORS), or what answered isn't an
   * OpenAI-compatible server.
   */
  | { readonly kind: "unreachable"; readonly detail: string }
  /** The server refused the credentials. */
  | { readonly kind: "auth"; readonly detail: string }
  /** The server is there but doesn't have the model, or hasn't loaded it. */
  | { readonly kind: "model"; readonly detail: string }
  /** Anything else the server answered with. */
  | { readonly kind: "other"; readonly detail: string };

/** The one message the test sends. */
const PROBE = "Reply with the word OK.";

/**
 * Sends one short chat request with `profile` as generation would, and says
 * what came of it. Never rejects.
 */
export async function testConnection(
  profile: BackendProfile,
  options: { fetch?: Fetch; signal?: AbortSignal } = {},
): Promise<ConnectionResult> {
  const request = buildRequest(
    profile,
    profile.layout === "completion"
      ? { kind: "completion", prompt: PROBE }
      : { kind: "chat", messages: [{ role: "user", content: PROBE }] },
    { stream: false },
  );
  // The answer is thrown away. Enough for "OK" on servers that refuse a very
  // small limit.
  request.body.max_tokens = 16;
  const sent = await send(profile, request, {
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });
  return sent.isOk()
    ? { kind: "ok", model: sent.value.model }
    : classify(sent.error, profile.proxied === true);
}

const MENTIONS_MODEL = /\bmodels?\b/i;
const MENTIONS_LOADING = /\bload(ed|ing)?\b/i;
/** The Worker's refusal of an upstream it isn't configured for (`worker/proxy.ts`). */
const NOT_FORWARDED = /does not forward to/;

/** Which case an LLM error is. */
export function classify(error: LlmError, proxied: boolean): ConnectionResult {
  const detail = error.message;
  switch (error.kind) {
    case "network":
    case "malformed":
      return { kind: "unreachable", detail };
    case "server":
      return MENTIONS_MODEL.test(detail)
        ? { kind: "model", detail }
        : { kind: "other", detail };
    case "http": {
      const { status } = error;
      // The Worker refuses a base URL it isn't configured for, or couldn't
      // reach the upstream, or the upstream redirected.
      if (
        proxied &&
        (status === 502 || (status === 403 && NOT_FORWARDED.test(detail)))
      ) {
        return { kind: "unreachable", detail };
      }
      if (status === 401 || status === 403) return { kind: "auth", detail };
      if (status === 503 && MENTIONS_LOADING.test(detail)) {
        return { kind: "model", detail };
      }
      if (MENTIONS_MODEL.test(detail) && status >= 400 && status < 500) {
        return { kind: "model", detail };
      }
      // No such endpoint: the base URL is wrong (a missing `/v1`, say).
      if (status === 404 || status === 405) {
        return { kind: "unreachable", detail };
      }
      return { kind: "other", detail };
    }
    default:
      return { kind: "other", detail };
  }
}

/** What a test found, as one or two sentences for the writer. */
export function describeConnection(
  result: ConnectionResult,
  profile: Pick<BackendProfile, "baseUrl" | "proxied">,
): string {
  const where = profile.proxied
    ? `${profile.baseUrl} through this app's server`
    : profile.baseUrl;
  switch (result.kind) {
    case "ok":
      return result.model
        ? `Connected. ${result.model} answered from ${where}.`
        : `Connected. The model at ${where} answered.`;
    case "unreachable":
      return profile.proxied
        ? `Couldn't reach a model server at ${where}. Check the base URL, and that the app's server lists it. (${result.detail})`
        : `Couldn't reach a model server at ${where}. Check the base URL for a typo, that the server is running, and that it accepts requests from this page (CORS). (${result.detail})`;
    case "auth":
      return profile.proxied
        ? `The server refused the request: the app's server holds the key for ${profile.baseUrl}, so check it there. (${result.detail})`
        : `The server refused the key. Check the API key. (${result.detail})`;
    case "model":
      return `The server answered, but the model isn't available: check the model ID, or load the model on the server. (${result.detail})`;
    case "other":
      return `The server answered with an error. (${result.detail})`;
  }
}
