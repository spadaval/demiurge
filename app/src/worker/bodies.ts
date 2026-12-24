/**
 * The bodies of stored requests and agent sessions, in the R2 bucket bound as
 * `REQUESTS`, with the list of them in D1 (`docs/rebuild/sync.md`, "Requests
 * and sessions"). `PUT` and `GET /api/sync/body` carry one body each, which
 * goes through as a stream: the Worker neither unpacks nor reads it.
 *
 * Nothing else of sync depends on this file. Without a bucket, or while
 * `REQUESTS_OFF` is set, these requests alone are refused.
 *
 * Imports here are relative: Wrangler bundles this file with the Worker.
 */
import {
  type BodyPlace,
  checkBodyPlace,
  MAX_BODY_BYTES,
  NO_BODY,
} from "../sync/protocol";
import type { D1Database } from "./worlds";

/** The parts of Cloudflare's R2 binding this Worker uses. */
export interface R2Bucket {
  /** The length of a stream has to be known, as a request's body's is. */
  put(
    key: string,
    value: ReadableStream<Uint8Array>,
  ): Promise<{ readonly size: number } | null>;
  get(
    key: string,
  ): Promise<{ readonly body: ReadableStream<Uint8Array> } | null>;
}

/** R2 takes keys of up to 1,024 bytes. */
const MAX_NAME = 1024;

/** What a body is called in the bucket. All of a world's start with its ID. */
export const bodyName = ({ world, device, collection, key }: BodyPlace) =>
  [world, collection, device, key].map(encodeURIComponent).join("/");

const refuse = (status: number, error: string) =>
  Response.json({ error }, { status });

/** Whether a request says how long its body is, and that is within the limit. */
function fits(request: Request): boolean {
  const length = request.headers.get("content-length") ?? "";
  return /^\d+$/.test(length) && Number(length) <= MAX_BODY_BYTES;
}

/** Answers `PUT` or `GET /api/sync/body?<place>` from the person `owner`. */
export async function handleBody(
  request: Request,
  db: D1Database,
  bucket: R2Bucket | undefined,
  owner: string,
  now: () => number = Date.now,
): Promise<Response> {
  if (bucket === undefined)
    return refuse(503, "requests and sessions aren't stored on this server");
  if (request.method !== "PUT" && request.method !== "GET")
    return refuse(405, "use PUT or GET");
  if (request.method === "PUT" && !fits(request))
    return refuse(
      413,
      `a body needs a Content-Length of at most ${MAX_BODY_BYTES}`,
    );
  const checked = checkBodyPlace(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (checked.isErr())
    return refuse(400, `${checked.error.path}: ${checked.error.reason}`);
  const place = checked.value;
  const { world, device, collection, key } = place;
  const name = bodyName(place);
  if (name.length > MAX_NAME) return refuse(400, "key: too long");
  try {
    const [found] = await db.batch([
      db
        .prepare(
          "SELECT 1 FROM worlds WHERE world = ?1 AND owner = ?2 AND finished IS NOT NULL",
        )
        .bind(world, owner),
    ]);
    if (!found?.results.length) return refuse(404, "no such world");
    if (request.method === "GET") {
      const held = await bucket.get(name);
      if (held === null) return refuse(404, NO_BODY);
      return new Response(held.body, {
        headers: {
          "content-type": "application/octet-stream",
          "cache-control": "no-store",
        },
      });
    }
    if (request.body === null) return refuse(400, "the body is empty");
    const stored = await bucket.put(name, request.body);
    if (stored === null) throw new Error("the bucket didn't store it");
    // Last, so that whatever is listed is there.
    await db.batch([
      db
        .prepare(
          `INSERT INTO bodies (world, collection, key, device, size, rev, at)
           VALUES (?1, ?2, ?3, ?4, ?5, (SELECT rev FROM worlds WHERE world = ?1), ?6)
           ON CONFLICT (world, collection, key, device)
           DO UPDATE SET size = excluded.size, rev = excluded.rev, at = excluded.at`,
        )
        .bind(world, collection, key, device, stored.size, now()),
    ]);
    return Response.json({});
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    return refuse(500, `the body wasn't carried: ${reason}`);
  }
}
