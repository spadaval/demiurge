/**
 * Stored requests and agent sessions between devices, over the Worker's code
 * with a bucket in memory (`worker/testing.ts`).
 */
import { describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { IDBFactory } from "fake-indexeddb";
import type { ResultAsync } from "neverthrow";
import { openIndexedDbStorage } from "../storage/indexeddb";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter } from "../storage/types";
import { BODIES_MIGRATION, WRITING_MIGRATION } from "../worker/schema";
import {
  inProcessWorker,
  memoryBucket,
  migrations,
  sqliteD1,
} from "../worker/testing";
import { type BodyError, readingBodies, sendBodies } from "./bodies";
import { fetchLog, listWorlds, openWorld, syncWorld, turnOn } from "./client";
import { MAX_BODY_BYTES } from "./protocol";
import { createFetchTransport } from "./transport";

async function value<T, E>(result: ResultAsync<T, E>): Promise<T> {
  return (await result)._unsafeUnwrap();
}

const ADAPTERS: [string, () => Promise<StorageAdapter>][] = [
  ["memory", async () => createMemoryStorage()],
  [
    "IndexedDB",
    () => value(openIndexedDbStorage({ name: "w", factory: new IDBFactory() })),
  ],
];

const request = (id: string, prompt = `On, ${id} 🏮.`) => ({
  id,
  documentId: "one",
  request: { prompt },
  createdAt: 1,
});
const record = (sessionId: string, part: string, data = {}) => ({
  id: `${sessionId}/${part}`,
  sessionId,
  kind: part.split("/")[0] ?? "",
  data,
  updatedAt: 1,
});

/** A server, and devices whose requests `net` can spoil. */
function server(
  bucket: ReturnType<typeof memoryBucket> | null,
  db = sqliteD1(),
) {
  const has = { bucket };
  const device = (storage: StorageAdapter, name: string) => {
    const asked: string[] = [];
    const net = { spoil: (_operation: string): boolean => false };
    const transport = createFetchTransport({
      fetch: async (url, init) => {
        const operation = `${url.split(/[/?]/)[3]}${init.method === "GET" ? " read" : ""}`;
        asked.push(operation);
        const worker = inProcessWorker(undefined, { db, bucket: has.bucket });
        const response = await worker.fetch(url, init);
        if (net.spoil(operation)) throw new TypeError("offline");
        return response;
      },
    });
    const errors: BodyError[] = [];
    return {
      storage,
      transport,
      net,
      asked,
      errors,
      send: () => sendBodies({ storage, transport, name }),
      reading: readingBodies({ storage, transport }, (error) => {
        errors.push(error);
        return error.kind;
      }),
    };
  };
  return { db, has, device };
}

describe.each(ADAPTERS)("requests and sessions on %s", (_, open) => {
  /** One written before sync was on, and a phone that opened the world. */
  async function together(bucket = memoryBucket(), db = sqliteD1()) {
    const to = server(bucket, db);
    const laptop = to.device(await open(), "Firefox on Linux");
    await value(laptop.storage.requests.save(request("old")));
    await value(turnOn({ ...laptop, name: "World" }));
    const [listed] = await value(listWorlds(laptop.transport));
    const world = listed?.world ?? "";
    const phone = to.device(await open(), "Chrome on Android");
    await value(openWorld({ ...phone, world }));
    await value(fetchLog(phone));
    return { ...to, laptop, phone, world, bucket };
  }

  test("reach the other device when it opens them, and are never its own", async () => {
    const { laptop, phone, world, bucket } = await together();
    await value(laptop.storage.requests.save(request("new")));
    await value(
      laptop.storage.agentRecords.save(record("s", "session", { steps: 1 })),
    );
    await value(laptop.storage.agentRecords.save(record("s", "step/000001")));
    await value(
      laptop.storage.agentRecords.save({
        ...record("agent-marks/one", "x"),
        kind: "agent-mark-dismissal",
      }),
    );
    await value(syncWorld(laptop));
    await value(laptop.send());
    expect(bucket.held.size).toBe(4);
    for (const name of bucket.held.keys())
      expect(name).toStartWith(`${world}/`);

    await value(syncWorld(phone));
    await value(fetchLog(phone));
    expect(phone.asked).not.toContain("body read");
    for (const id of ["old", "new"])
      expect(await value(phone.reading.requests.load(id))).toEqual(request(id));
    expect(await value(phone.reading.agentRecords.listForSession("s"))).toEqual(
      [record("s", "session", { steps: 1 }), record("s", "step/000001")],
    );
    expect(await value(phone.storage.requests.list())).toEqual([]);
    expect(await value(phone.storage.agentRecords.listForSession("s"))).toEqual(
      [],
    );
    // Nor does it send them back.
    await value(phone.send());
    expect(phone.asked).not.toContain("body");
  });

  test("of a session in pieces show once all are there, in a format older builds refuse", async () => {
    const { laptop, phone, bucket } = await together();
    const piece = (part: string, data = {}) => record("s", part, data);
    const step = (index: number, more = {}) =>
      piece(`step/00000${index}`, { version: 2, ...more });
    const save = (...records: ReturnType<typeof record>[]) =>
      value(
        laptop.storage.batch(
          records.map((record) => ({ kind: "saveAgentRecord", record })),
        ),
      );
    const synced = async () => {
      await value(syncWorld(laptop));
      await value(laptop.send());
      await value(syncWorld(phone));
      await value(fetchLog(phone));
    };
    const shown = async () =>
      (await phone.reading.agentRecords.listForSession("s")).map((records) =>
        records.map(({ id }) => id),
      );
    const first = [
      piece("conversation", { settings: 1, runs: 1, steps: 1 }),
      piece("run/000001"),
      piece("settings/000001"),
      piece("start"),
      step(1),
    ];
    // How far its library has got is this device's own business.
    await save(...first, piece("state/000001"));
    await synced();
    expect((await shown())._unsafeUnwrap()).toEqual(first.map(({ id }) => id));
    const formats = await Promise.all(
      [...bucket.held].map(async ([name, bytes]) => [
        decodeURIComponent(name.split("/").at(-1) ?? ""),
        JSON.parse(
          new TextDecoder().decode(Bun.gunzipSync(new Uint8Array(bytes))),
        ).format,
      ]),
    );
    expect(Object.fromEntries(formats)).toEqual({
      old: 1,
      ...Object.fromEntries(first.map(({ id }) => [id, 2])),
    });

    const late = { message: "not_sent" };
    // The head names a step, and that step a message, that haven't come yet.
    await save(piece("conversation", { settings: 1, runs: 1, steps: 2 }));
    await synced();
    expect((await shown())._unsafeUnwrapErr()).toMatchObject(late);
    await save(step(2, { joined: 1 }));
    await synced();
    expect((await shown())._unsafeUnwrapErr()).toMatchObject(late);
    await save(piece("joined/000001"));
    await synced();
    expect((await shown())._unsafeUnwrap()).toHaveLength(7);
  });

  test("go once, and again only when they change", async () => {
    const { laptop, phone } = await together();
    await value(laptop.send());
    laptop.asked.length = 0;
    await value(laptop.send());
    expect(laptop.asked).toEqual([]);
    await value(
      laptop.storage.agentRecords.save(record("s", "session", { steps: 0 })),
    );
    await value(syncWorld(laptop));
    await value(laptop.send());
    await value(
      laptop.storage.agentRecords.save(record("s", "session", { more: true })),
    );
    // Not before the writing it explains.
    await value(laptop.send());
    expect(laptop.asked.filter((each) => each === "body")).toHaveLength(1);
    await value(syncWorld(laptop));
    await value(laptop.send());
    expect(
      (await value(phone.reading.agentRecords.listForSession("s")))[0]?.data,
    ).toEqual({ more: true });
  });

  test("go on from where a failure stopped them, with none left out", async () => {
    const { laptop, phone } = await together();
    const ids = Array.from({ length: 30 }, (_, i) => `r${i}`);
    for (const id of ids)
      await value(laptop.storage.requests.save(request(id)));
    await value(syncWorld(laptop));
    let count = 0;
    laptop.net.spoil = () => ++count % 13 === 0;
    let failures = 0;
    while ((await laptop.send()).isErr()) failures += 1;
    expect(failures).toBeGreaterThan(1);
    for (const id of [...ids, "old"])
      expect(await value(phone.reading.requests.load(id))).toEqual(request(id));
  });

  test("don't hold up writing while there is no bucket, and go once there is", async () => {
    const { has, laptop, phone, bucket } = await together();
    has.bucket = null;
    await value(laptop.storage.requests.save(request("new")));
    await value(
      laptop.storage.documents.save({
        id: "one",
        title: "",
        content: [],
        updatedAt: 1,
      }),
    );
    await value(syncWorld(laptop));
    expect((await laptop.send())._unsafeUnwrapErr()).toMatchObject({
      kind: "http",
      status: 503,
    });
    await value(syncWorld(phone));
    await value(phone.storage.documents.load("one"));
    expect((await phone.reading.requests.load("new")).isErr()).toBe(true);
    has.bucket = bucket;
    await value(laptop.send());
    await value(phone.reading.requests.load("new"));
  });

  test("wait for their migration, while writing goes on syncing without it", async () => {
    const { db, laptop, phone, bucket } = await together(
      memoryBucket(),
      sqliteD1(migrations().indexOf(WRITING_MIGRATION) + 1),
    );
    const one = { id: "one", title: "", content: [], updatedAt: 1 };
    await value(laptop.storage.documents.save(one));
    await value(syncWorld(laptop));
    expect((await laptop.send())._unsafeUnwrapErr()).toMatchObject({
      kind: "http",
      status: 503,
    });
    await value(syncWorld(phone));
    expect(await value(phone.storage.documents.load("one"))).toMatchObject(one);
    expect(bucket.held.size).toBe(0);
    db.sqlite.exec(
      readFileSync(
        new URL(`../../migrations/${BODIES_MIGRATION}`, import.meta.url),
        "utf8",
      ),
    );
    db.sqlite.run("INSERT INTO d1_migrations (name) VALUES (?)", [
      BODIES_MIGRATION,
    ]);
    await value(laptop.send());
    expect(await value(phone.reading.requests.load("old"))).toEqual(
      request("old"),
    );
  });

  test("that are too large stay on the device, and the others go", async () => {
    const { laptop, phone, bucket } = await together();
    // Random, so that it is no shorter compressed.
    const large = randomBytes(MAX_BODY_BYTES).toString("base64");
    await value(laptop.storage.requests.save(request("large", large)));
    await value(laptop.storage.requests.save(request("new")));
    await value(syncWorld(laptop));
    laptop.asked.length = 0;
    await value(laptop.send());
    expect(laptop.asked.filter((each) => each === "body")).toHaveLength(2);
    expect(bucket.held.size).toBe(2);
    await value(phone.reading.requests.load("new"));
  });

  test("that can't be shown say why, and which device has them", async () => {
    const { laptop, phone } = await together();
    await value(laptop.send());
    await value(laptop.storage.requests.save(request("new")));
    await value(
      laptop.storage.agentRecords.save(record("s", "session", { steps: 2 })),
    );
    await value(syncWorld(laptop));
    await value(syncWorld(phone));
    const why = async (read: ResultAsync<unknown, unknown>) => {
      phone.errors.length = 0;
      const error = (await read)._unsafeUnwrapErr();
      return phone.errors[0] ?? error;
    };
    const notSent = { kind: "not_sent", device: "Firefox on Linux" } as const;
    expect(await why(phone.reading.requests.load("new"))).toEqual(notSent);
    expect(await why(phone.reading.agentRecords.listForSession("s"))).toEqual(
      notSent,
    );
    await value(laptop.send());
    // Its steps haven't come.
    expect(await why(phone.reading.agentRecords.listForSession("s"))).toEqual(
      notSent,
    );
    // Nobody ever wrote this one.
    const nobody = { kind: "not_found", collection: "requests", id: "x" };
    expect(await why(phone.reading.requests.load("x"))).toMatchObject(nobody);
    phone.net.spoil = () => true;
    expect(await why(phone.reading.requests.load("new"))).toMatchObject({
      kind: "network",
    });
    expect(await why(phone.reading.requests.load("x"))).toMatchObject(nobody);
    const off = readingBodies(
      { ...phone, off: () => true },
      ({ kind }) => kind,
    );
    expect((await off.requests.load("new"))._unsafeUnwrapErr()).toMatchObject({
      message: "off",
    });
  });
});
