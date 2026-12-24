/**
 * The part of a device's change log one push carries: JSON, compressed, as
 * base64 text. Only devices open it, so what is in it can change without the
 * server; `BUNDLE_FORMAT` is what tells an older build that it did.
 */
import { err, ok, type Result, ResultAsync } from "neverthrow";
import {
  type HistoryEntry,
  LOGGED_COLLECTIONS,
  type WorldState,
} from "~/storage/change-log";
import type { ReceivedEntries } from "~/storage/sync-store";
import type { ProtocolError, Revision } from "./protocol";

export const BUNDLE_FORMAT = 1;

/** Bytes a string is built from at once: arguments have a limit. */
const CHUNK = 0x8000;

export async function through(
  bytes: Uint8Array<ArrayBuffer>,
  transform: CompressionStream | DecompressionStream,
): Promise<ArrayBuffer> {
  return new Response(
    new Blob([bytes]).stream().pipeThrough(transform),
  ).arrayBuffer();
}

export async function encodeBundle(received: ReceivedEntries): Promise<string> {
  const json = JSON.stringify({ format: BUNDLE_FORMAT, ...received });
  const bytes = new Uint8Array(
    await through(
      new TextEncoder().encode(json),
      new CompressionStream("gzip"),
    ),
  );
  let binary = "";
  for (let i = 0; i < bytes.length; i += CHUNK)
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(binary);
}

export type BundleError =
  | { readonly kind: "protocol"; readonly error: ProtocolError }
  /** A newer build wrote it. Reloading the page gets that build. */
  | { readonly kind: "newer_app" };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is string => typeof value === "string";
const isTime = (value: unknown) => value === null || Number.isFinite(value);

/** Why `value` isn't an entry this build can store and replay, if it isn't. */
function entryProblem(value: unknown): string | null {
  if (!isObject(value)) return "expected an object";
  const { kind, at, version, change, records, links } = value;
  if (kind !== "edit" && kind !== "start" && kind !== "checkout")
    return "unknown kind";
  if (!Number.isFinite(at)) return "at: expected a number";
  if (!isText(version) || !isText(change))
    return "expected a version and a change";
  if (!Array.isArray(records) || !Array.isArray(links))
    return "expected records and links";
  const fine = records.every(
    (record) =>
      isObject(record) &&
      isText(record.collection) &&
      isText(record.key) &&
      isTime(record.before) &&
      isTime(record.after) &&
      Array.isArray(record.parts) &&
      record.parts.every((part) => isObject(part) && isText(part.part)),
  );
  return fine ? null : "records: expected changes";
}

const isState = (value: unknown): value is WorldState =>
  isObject(value) &&
  LOGGED_COLLECTIONS.every((name) => {
    const records = value[name];
    return Array.isArray(records) && records.every(isObject);
  });

function check(
  value: unknown,
  { rev, device, first, last }: Revision,
): Result<ReceivedEntries, BundleError> {
  const invalid = (path: string, reason: string) =>
    err<ReceivedEntries, BundleError>({
      kind: "protocol",
      error: { path: `revision ${rev}: ${path}`, reason },
    });
  if (!isObject(value)) return invalid("bundle", "expected an object");
  if (typeof value.format === "number" && value.format > BUNDLE_FORMAT)
    return err({ kind: "newer_app" });
  const { entries, changes, starts, about } = value;
  if (value.format !== BUNDLE_FORMAT || value.device !== device)
    return invalid("bundle", `expected format 1 from ${device}`);
  if (!Array.isArray(entries) || entries.length !== last - first + 1)
    return invalid("entries", `expected ${first} to ${last}`);
  for (const [i, entry] of entries.entries()) {
    const problem = entryProblem(entry);
    if (problem) return invalid(`entries[${i}]`, problem);
    if (entry.device !== device || entry.seq !== first + i)
      return invalid(`entries[${i}]`, `expected ${device}/${first + i}`);
  }
  const listed = entries as HistoryEntry[];
  // Added since this build. Leaving it out would lose it from the log.
  if (
    listed.some(({ records }) =>
      records.some(
        ({ collection }) => !LOGGED_COLLECTIONS.includes(collection),
      ),
    )
  )
    return err({ kind: "newer_app" });
  if (
    !Array.isArray(changes) ||
    !changes.every(
      (change) =>
        isObject(change) &&
        isText(change.id) &&
        isText(change.version) &&
        isText(change.who) &&
        isObject(change.why),
    )
  )
    return invalid("changes", "expected changes");
  for (const { version, change, seq } of listed)
    if (!changes.some((c) => c.id === change && c.version === version))
      return invalid("changes", `missing the change of entry ${seq}`);
  if (
    !Array.isArray(starts) ||
    !starts.every((start) => isObject(start) && isState(start.state)) ||
    listed.some(
      ({ kind, seq }) =>
        kind === "start" && !starts.some((start) => start.seq === seq),
    )
  )
    return invalid("starts", "expected the state of each start");
  if (!isObject(about) || !Object.values(about).every(isText))
    return invalid("about", "expected document IDs");
  // Each part the app relies on was checked above.
  return ok({
    device,
    entries,
    changes,
    starts,
    about,
  } as unknown as ReceivedEntries);
}

/** Unpacks what `encodeBundle` made, checked against what `revision` says. */
export function decodeBundle(
  text: string,
  revision: Revision,
): ResultAsync<ReceivedEntries, BundleError> {
  return ResultAsync.fromPromise(
    (async (): Promise<unknown> => {
      const binary = atob(text);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const json = await through(bytes, new DecompressionStream("gzip"));
      return JSON.parse(new TextDecoder().decode(json));
    })(),
    (cause): BundleError => ({
      kind: "protocol",
      error: {
        path: `revision ${revision.rev}: bundle`,
        reason: cause instanceof Error ? cause.message : String(cause),
      },
    }),
  ).andThen((value) => check(value, revision));
}
