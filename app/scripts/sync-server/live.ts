/**
 * What `scripts/sync-live.ts` does to a server through its own API, as a
 * device would: the tests run it on the Worker's code, the script on the site.
 */
import type { ResultAsync } from "neverthrow";
import { canonicalJson } from "../../src/storage/canonical";
import {
  isModelSettings,
  MODEL_SETTINGS_KEY,
  newChangeId,
} from "../../src/storage/change-log";
import { createMemoryStorage } from "../../src/storage/memory";
import type { JsonValue } from "../../src/storage/types";
import { checkStoredRecord, importWorld } from "../../src/storage/world-file";
import { readingBodies, sendBodies } from "../../src/sync/bodies";
import { encodeBundle } from "../../src/sync/bundle";
import {
  currentRecords,
  fetchLog,
  openWorld,
  syncWorld,
  turnOn,
} from "../../src/sync/client";
import {
  changeBetween,
  type HeldRecord,
  nameOf,
  recordOf,
  stateFrom,
  worldOf,
} from "../../src/sync/combine/world";
import { ROWS_HEADER } from "../../src/sync/protocol";
import type { FetchLike, SyncTransport } from "../../src/sync/transport";

export const value = async <T, E>(result: ResultAsync<T, E>): Promise<T> => {
  const settled = await result;
  if (settled.isErr()) throw new Error(JSON.stringify(settled.error));
  return settled.value;
};

/**
 * Sends two pushes built on the same revision at once, `rounds` times, in a
 * world that is never finished and so never offered to a device. Throws
 * unless exactly one lands each time.
 */
export async function race(
  transport: SyncTransport,
  rounds: number,
): Promise<{ world: string; firstWon: number }> {
  const { world } = await value(
    transport.send("create", {
      token: `race-${crypto.randomUUID()}`,
      name: "Race trial",
    }),
  );
  let firstWon = 0;
  for (let base = 0; base < rounds; base++) {
    const answers = await Promise.all(
      ["a", "b"].map((name) =>
        transport.send("push", {
          world,
          base,
          device: `${name}-${base}`,
          follows: null,
          first: 1,
          last: 1,
          bundle: name,
          version: "main",
          records: [
            {
              collection: "race",
              key: "last",
              json: `"${name}"`,
              deleted: false,
            },
          ],
        }),
      ),
    );
    const said = answers.map((answer) =>
      answer.isOk() ? "landed" : answer.error.kind,
    );
    if ([...said].sort().join() !== "landed,refused")
      throw new Error(
        `round ${base + 1} in world ${world}: one should land and one be refused, and they were ${said.join(" and ")}: ${JSON.stringify(answers)}`,
      );
    if (said[0] === "landed") firstWon += 1;
    const { rev } = await value(
      transport.send("status", { world, device: "a" }),
    );
    if (rev !== base + 1)
      throw new Error(`world ${world} is at revision ${rev}, not ${base + 1}`);
  }
  return { world, firstWon };
}

export interface Measured {
  readonly phase: string;
  readonly operation: string;
  readonly status: number;
  /** Characters sent and answered. */
  readonly sent: number;
  readonly answered: number;
  readonly read: number;
  readonly written: number;
  readonly ms: number;
}

/** `fetch`, noting down what each request took. */
export function measuring(fetch: FetchLike) {
  const calls: Measured[] = [];
  let phase = "";
  const measured: FetchLike = async (url, init) => {
    const started = performance.now();
    const response = await fetch(url, init);
    const text = await response.clone().text();
    const [read = 0, written = 0] = (
      response.headers.get(ROWS_HEADER)?.match(/\d+/g) ?? []
    ).map(Number);
    calls.push({
      phase,
      operation: url.split("/").at(-1) ?? "",
      status: response.status,
      sent: String(init.body ?? "").length,
      answered: text.length,
      read,
      written,
      ms: performance.now() - started,
    });
    return response;
  };
  return {
    fetch: measured,
    calls,
    phase: (name: string) => {
      phase = name;
    },
  };
}

/**
 * Uploads a world, the one in `file` or a scene of 2,000 words, saves the
 * scene `saves` times with a sync after each, and opens it on a second device.
 */
export async function measure(
  transport: SyncTransport,
  phase: (name: string) => void,
  saves: number,
  file?: string,
): Promise<string> {
  const laptop = { storage: createMemoryStorage(), transport };
  const phone = { storage: createMemoryStorage(), transport };
  if (file !== undefined) await value(importWorld(laptop.storage, file));
  const save = (version: number) =>
    value(
      laptop.storage.documents.save({
        id: "sync-trial",
        title: "Sync trial",
        content: Array.from({ length: 25 }, (_, i) => ({
          type: "p",
          id: `sync-trial-${i}`,
          children: [
            {
              text: `${"The lamp turned and the water answered it. ".repeat(10)}${i === 3 ? version : ""}`,
            },
          ],
        })),
        updatedAt: Date.now(),
      }),
    );
  await save(0);
  phase("first upload");
  await value(turnOn({ ...laptop, name: "Sync trial" }));
  const world = (await value(laptop.storage.sync.state()))?.world ?? "";
  phase("new device");
  await value(openWorld({ ...phone, world }));
  await value(fetchLog(phone));
  for (let i = 1; i <= saves; i++) {
    await save(i);
    phase("one save");
    await value(syncWorld(laptop));
    phase("taking it in");
    await value(syncWorld(phone));
  }
  const [a, b] = await Promise.all(
    [laptop, phone].map(({ storage }) =>
      value(storage.documents.load("sync-trial")),
    ),
  );
  if (canonicalJson(a) !== canonicalJson(b))
    throw new Error(`the two devices differ in world ${world}`);
  return world;
}

/**
 * Sends a request of 200 KB from one device and reads it on another, which
 * tries the bucket: it fails unless the same comes back.
 */
export async function bodies(transport: SyncTransport): Promise<string> {
  const laptop = { storage: createMemoryStorage(), transport };
  const phone = { storage: createMemoryStorage(), transport };
  const sent = {
    id: crypto.randomUUID(),
    documentId: null,
    request: { prompt: "The lamp 🏮 turned. ".repeat(10_000) },
    createdAt: Date.now(),
  };
  await value(laptop.storage.requests.save(sent));
  await value(turnOn({ ...laptop, name: "Sync trial" }));
  const world = (await value(laptop.storage.sync.state()))?.world ?? "";
  await value(sendBodies({ ...laptop, name: "sync-live" }));
  await value(openWorld({ ...phone, world }));
  const reading = readingBodies(phone, (error) => JSON.stringify(error));
  const read = await value(reading.requests.load(sent.id));
  if (canonicalJson(read) !== canonicalJson(sent))
    throw new Error(`the request came back different in world ${world}`);
  return world;
}

/** A line for each phase and operation, with medians and the most. */
export function report(calls: readonly Measured[]): string[] {
  const groups = new Map<string, Measured[]>();
  for (const call of calls) {
    const name = `${call.phase}, ${call.operation}`;
    groups.set(name, [...(groups.get(name) ?? []), call]);
  }
  return [...groups].map(([name, group]) => {
    const said = (pick: (call: Measured) => number) => {
      const sorted = group.map(pick).sort((a, b) => a - b);
      const middle = sorted[Math.floor(sorted.length / 2)] ?? 0;
      return `${Math.round(middle)} (most ${Math.round(sorted.at(-1) ?? 0)})`;
    };
    return `${name}: ${group.length} requests; rows read ${said((c) => c.read)}, written ${said((c) => c.written)}; ms ${said((c) => c.ms)}; characters sent ${said((c) => c.sent)}, answered ${said((c) => c.answered)}`;
  });
}

/** One record of a world as the server has it, and why this build refuses it. */
export async function readRecord(
  transport: SyncTransport,
  world: string,
  collection: string,
  key: string,
): Promise<{ rev: number; held: HeldRecord; problem: string | null }> {
  const { rev, rows } = await value(currentRecords(transport, world));
  const row = rows.find((r) => r.collection === collection && r.key === key);
  if (!row) throw new Error(`the world has no record ${collection}/${key}`);
  if (row.deleted) throw new Error(`${collection}/${key} is deleted`);
  const held: HeldRecord = {
    // A row's collection is one a device logged.
    collection: collection as HeldRecord["collection"],
    record: JSON.parse(row.body) as JsonValue,
  };
  return { rev, held, problem: problemOf(held) };
}

/** A record as the script prints it: of one with API keys, only its length. */
export const shown = ({ collection, record }: HeldRecord): string => {
  const text = JSON.stringify(record, null, 2);
  return isModelSettings(collection, String((record as { id?: unknown }).id))
    ? `${collection}/${MODEL_SETTINGS_KEY} is there, ${JSON.stringify(record).length} characters long. It holds API keys, so it isn't printed.`
    : text;
};

const problemOf = ({ collection, record }: HeldRecord): string | null =>
  checkStoredRecord(collection, record).match(
    () => null,
    (error) => JSON.stringify(error),
  );

/**
 * Pushes one more revision, as a device of its own, that makes a record say
 * `record`. A device that refused what was there takes both in together, and
 * goes on. `unchecked` lets through what this build refuses, for a trial.
 */
export async function mend(
  transport: SyncTransport,
  world: string,
  collection: string,
  key: string,
  record: JsonValue,
  { unchecked = false }: { unchecked?: boolean } = {},
): Promise<number> {
  // `record` doesn't print it, so a file to mend it with can't be whole.
  if (isModelSettings(collection, key))
    throw new Error(
      "model settings aren't mended by hand: save them again in the app, under Settings, Models",
    );
  const { rev, held } = await readRecord(transport, world, collection, key);
  const next: HeldRecord = { collection: held.collection, record };
  const problem = problemOf(next);
  if (problem !== null && !unchecked)
    throw new Error(`the new record is refused too: ${problem}`);
  const name = nameOf(held.collection, key);
  const after = worldOf(stateFrom([next])).get(name);
  if (!after) throw new Error(`the new record's key isn't ${key}`);
  const before = worldOf(stateFrom([held])).get(name);
  const change = changeBetween(before, after);
  if (!change) throw new Error("the record says that already");
  const device = newChangeId();
  const id = newChangeId();
  const about = after.parts.get("field:documentId");
  const bundle = await encodeBundle({
    device,
    entries: [
      {
        kind: "edit",
        device,
        seq: 1,
        at: Date.now(),
        version: "main",
        change: id,
        links: [],
        records: [change],
      },
    ],
    changes: [
      { id, version: "main", who: "app", why: {}, label: "mend", burst: null },
    ],
    starts: [],
    about:
      collection === "annotations" && typeof about === "string"
        ? { [key]: about }
        : {},
  });
  const pushed = await value(
    transport.send("push", {
      world,
      base: rev,
      device,
      follows: null,
      first: 1,
      last: 1,
      bundle,
      version: "main",
      records: [
        {
          collection,
          key,
          json: JSON.stringify(recordOf(after)),
          deleted: false,
        },
      ],
    }),
  );
  return pushed.rev;
}
