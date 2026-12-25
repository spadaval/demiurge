/**
 * Reaches the sync Worker over HTTP. The app and the Worker share an origin,
 * and Cloudflare Access is in front of `/api/`, so the browser sends the Access
 * cookie itself.
 * When the Access session has ended, Access answers with a redirect to its
 * sign-in page; that reads as `signed_out` rather than as a protocol error.
 */

import { err, ok, type Result, ResultAsync } from "neverthrow";
import {
  BODY_ROUTE,
  type BodyPlace,
  checkResponse,
  NO_BODY,
  type ProtocolError,
  SYNC_API_PREFIX,
  type SyncOperation,
  type SyncRequest,
  type SyncResponse,
} from "./protocol";

export type TransportError =
  /** The Worker could not be reached, or its answer was lost. */
  | { readonly kind: "network"; readonly message: string }
  /** The Access session has ended; signing in again (`signInUrl`) fixes it. */
  | { readonly kind: "signed_out" }
  /** The write doesn't fit what the server holds. Nothing changed there. */
  | { readonly kind: "refused"; readonly message: string }
  | { readonly kind: "http"; readonly status: number; readonly message: string }
  /** The Worker answered something that isn't the protocol. */
  | { readonly kind: "protocol"; readonly error: ProtocolError };

/** How a device reaches the Worker. */
export interface SyncTransport {
  send<Op extends SyncOperation>(
    operation: Op,
    request: SyncRequest<Op>,
  ): ResultAsync<SyncResponse<Op>, TransportError>;
  /** Stores one body as it is, in place of the one there. */
  putBody(
    place: BodyPlace,
    body: Uint8Array<ArrayBuffer>,
  ): ResultAsync<void, TransportError>;
  /** Null when the server doesn't have it. */
  getBody(
    place: BodyPlace,
  ): ResultAsync<Uint8Array<ArrayBuffer> | null, TransportError>;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface FetchTransportOptions {
  readonly fetch: FetchLike;
  /** Prefixes the API path; empty for the page's own origin. */
  readonly origin?: string;
}

const isPage = (response: Response) =>
  response.headers.get("content-type")?.includes("text/html") ?? false;

const messageOf = (cause: unknown) =>
  cause instanceof Error ? cause.message : String(cause);

export function createFetchTransport({
  fetch,
  origin = "",
}: FetchTransportOptions): SyncTransport {
  const lost = (cause: unknown): TransportError => ({
    kind: "network",
    message: messageOf(cause),
  });
  /** The Worker's answer, once it is known to be the Worker's. */
  const ask = (
    route: string,
    init: RequestInit,
  ): ResultAsync<Response, TransportError> =>
    ResultAsync.fromPromise(
      fetch(`${origin}${SYNC_API_PREFIX}${route}`, {
        ...init,
        credentials: "same-origin",
        redirect: "manual",
      }),
      lost,
    ).andThen((response) =>
      response.type === "opaqueredirect" ||
      (response.status >= 300 && response.status < 400)
        ? err<Response, TransportError>({ kind: "signed_out" })
        : ok(response),
    );
  const json = (response: Response): ResultAsync<unknown, TransportError> =>
    ResultAsync.fromPromise(response.text(), lost).andThen(
      (text): Result<unknown, TransportError> => {
        let value: unknown;
        try {
          value = JSON.parse(text);
        } catch {
          value = undefined;
        }
        if (!response.ok) {
          const { status } = response;
          const message =
            typeof value === "object" &&
            value !== null &&
            "error" in value &&
            typeof value.error === "string"
              ? value.error
              : text.slice(0, 200);
          return err(
            status === 409
              ? { kind: "refused", message }
              : { kind: "http", status, message },
          );
        }
        if (value === undefined) {
          // Access serves its sign-in page with 200 on some paths.
          return err(
            isPage(response)
              ? { kind: "signed_out" }
              : {
                  kind: "protocol",
                  error: { path: "(root)", reason: "not JSON" },
                },
          );
        }
        return ok(value);
      },
    );
  const bodyRoute = (place: BodyPlace) =>
    `${BODY_ROUTE}?${new URLSearchParams({ ...place })}`;
  return {
    send: <Op extends SyncOperation>(operation: Op, body: SyncRequest<Op>) =>
      ask(operation, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      })
        .andThen(json)
        .andThen((value) =>
          checkResponse(operation, value).mapErr(
            (error): TransportError => ({ kind: "protocol", error }),
          ),
        ),
    putBody: (place, body) =>
      ask(bodyRoute(place), {
        method: "PUT",
        headers: { "content-type": "application/octet-stream" },
        body,
      })
        .andThen(json)
        .map(() => undefined),
    getBody: (place) =>
      ask(bodyRoute(place), { method: "GET" }).andThen((response) => {
        if (response.ok && !isPage(response))
          return ResultAsync.fromPromise(
            response.arrayBuffer().then((bytes) => new Uint8Array(bytes)),
            lost,
          );
        return json(response)
          .andThen(() =>
            err<null, TransportError>({
              kind: "protocol",
              error: { path: "(root)", reason: "not a body" },
            }),
          )
          .orElse((error) =>
            error.kind === "http" && error.message === NO_BODY
              ? ok(null)
              : err(error),
          );
      }),
  };
}
