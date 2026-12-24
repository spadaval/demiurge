/**
 * Reaches the sync Worker over HTTP. The app and the Worker share an origin,
 * and Cloudflare Access is in front of `/api/`, so the browser sends the Access
 * cookie itself.
 * When the Access session has ended, Access answers with a redirect to its
 * sign-in page; that reads as `signed_out` rather than as a protocol error.
 */

import { errAsync, okAsync, ResultAsync } from "neverthrow";
import {
  checkResponse,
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
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface FetchTransportOptions {
  readonly fetch: FetchLike;
  /** Prefixes the API path; empty for the page's own origin. */
  readonly origin?: string;
}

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
  return {
    send: <Op extends SyncOperation>(operation: Op, body: SyncRequest<Op>) =>
      ResultAsync.fromPromise(
        fetch(`${origin}${SYNC_API_PREFIX}${operation}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          credentials: "same-origin",
          redirect: "manual",
        }),
        lost,
      ).andThen((response) => {
        if (
          response.type === "opaqueredirect" ||
          (response.status >= 300 && response.status < 400)
        ) {
          return errAsync<SyncResponse<Op>, TransportError>({
            kind: "signed_out",
          });
        }
        return ResultAsync.fromPromise(response.text(), lost).andThen(
          (text): ResultAsync<SyncResponse<Op>, TransportError> => {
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
              return errAsync(
                status === 409
                  ? { kind: "refused", message }
                  : { kind: "http", status, message },
              );
            }
            if (value === undefined) {
              // Access serves its sign-in page with 200 on some paths.
              return errAsync(
                response.headers.get("content-type")?.includes("text/html")
                  ? { kind: "signed_out" }
                  : {
                      kind: "protocol",
                      error: { path: "(root)", reason: "not JSON" },
                    },
              );
            }
            const checked = checkResponse(operation, value);
            return checked.isOk()
              ? okAsync(checked.value)
              : errAsync({ kind: "protocol", error: checked.error });
          },
        );
      }),
  };
}
