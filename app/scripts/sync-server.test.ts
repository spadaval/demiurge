/** The scripts for the real server, on the Worker's own code and SQL. */
import { beforeEach, expect, test } from "bun:test";
import { describeSyncError } from "../src/app/sync-words";
import { MODEL_SETTINGS_KEY, stateOf } from "../src/storage/change-log";
import { createMemoryStorage } from "../src/storage/memory";
import { modelSettingsRecord } from "../src/storage/model-settings";
import type { JsonValue, StorageAdapter } from "../src/storage/types";
import { importWorld, parseWorldFile } from "../src/storage/world-file";
import { openWorld, syncWorld, turnOn } from "../src/sync/client";
import { createFetchTransport } from "../src/sync/transport";
import { inProcessWorker, sqliteD1 } from "../src/worker/testing";
import { compare, worldFileAt, worldsIn } from "./sync-server/dump";
import {
  bodies,
  measure,
  measuring,
  mend,
  race,
  readRecord,
  report,
  shown,
  value,
} from "./sync-server/live";

let db = sqliteD1();
let worker = inProcessWorker(undefined, { db });
const transport = createFetchTransport({
  fetch: (url, init) => worker.fetch(url, init),
});
beforeEach(() => {
  db = sqliteD1();
  worker = inProcessWorker(undefined, { db });
});

const scene = (id: string, ...words: string[]) => ({
  id,
  title: `Scene ${id}`,
  content: words.map((text, i) => ({
    type: "p",
    id: `${id}-${i}`,
    children: [{ text }],
  })),
  updatedAt: 1,
});
const count = (id: string, notes: string): JsonValue & object => ({
  id: `count/${id}`,
  kind: "count",
  data: { id, label: id, notes, values: [] },
  updatedAt: 1,
});
const save = (storage: StorageAdapter, id: string, ...words: string[]) =>
  value(storage.documents.save(scene(id, ...words)));
const textOf = async (storage: StorageAdapter, id: string) =>
  JSON.stringify((await value(storage.documents.load(id))).content);

/** A world written on two devices, with deletions from before and after. */
async function together() {
  const laptop = { storage: createMemoryStorage(), transport };
  const phone = { storage: createMemoryStorage(), transport };
  await save(laptop.storage, "early", "Gone before sync");
  await value(laptop.storage.documents.delete("early"));
  await save(laptop.storage, "one", "Bells", "Water");
  await save(laptop.storage, "two", "Fog");
  await value(
    laptop.storage.storyRecords.save(count("boats", "é 🏮") as never),
  );
  await value(turnOn({ ...laptop, name: "Lighthouse" }));
  const world = worldsIn(db.sqlite)[0]?.world ?? "";
  await value(openWorld({ ...phone, world }));
  await save(phone.storage, "one", "Bells", "Water rising");
  await value(syncWorld(phone));
  await value(syncWorld(laptop));
  await value(laptop.storage.documents.delete("two"));
  await value(syncWorld(laptop));
  await value(syncWorld(phone));
  return { laptop, phone, world };
}
const only = () => {
  const [world] = worldsIn(db.sqlite);
  if (!world) throw new Error("no world");
  return world;
};

test("the log makes the server's records again, and says which differ", async () => {
  await together();
  expect(await compare(db.sqlite, only())).toEqual({
    same: 3,
    differences: [],
  });
  const spoil = async (sql: string) => {
    db.sqlite.run("SAVEPOINT spoiled");
    db.sqlite.run(sql);
    const { differences } = await compare(db.sqlite, only());
    db.sqlite.run("ROLLBACK TO spoiled");
    return differences;
  };
  expect(
    await spoil(
      "UPDATE records SET body = replace(body, 'rising', 'falling') WHERE key = 'one'",
    ),
  ).toEqual(["documents/one: says something else in the records"]);
  expect(await spoil("DELETE FROM records WHERE key = 'one'")).toEqual([
    "documents/one: in the log, and not in the records",
  ]);
  expect(
    await spoil("UPDATE records SET deleted = 0 WHERE key = 'two'"),
  ).toEqual(["documents/two: deleted by the log, and there in the records"]);
  expect(
    await spoil("UPDATE records SET key = 'three' WHERE key = 'two'"),
  ).toEqual([
    "documents/two: in the log, and not in the records",
    "documents/three: in the records, and not in the log",
  ]);
  expect(spoil("DELETE FROM bundles WHERE rev = 2")).rejects.toThrow(
    "revision 2: part of its bundle is missing",
  );
});

test("a world is restored from its log to a file the app imports, now or at a revision", async () => {
  const { laptop, world } = await together();
  // The records aren't read: the log is enough.
  db.sqlite.run("DELETE FROM records");
  const now = await worldFileAt(db.sqlite, world, only().rev);
  const restored = createMemoryStorage();
  await value(importWorld(restored, now));
  expect(stateOf(await value(restored.dump()))).toEqual(
    stateOf(await value(laptop.storage.dump())),
  );
  const first = parseWorldFile(
    await worldFileAt(db.sqlite, world, only().finished ?? 0),
  )._unsafeUnwrap();
  expect(first.documents.map(({ id }) => id)).toEqual(["one", "two"]);
  expect(JSON.stringify(first)).not.toContain("rising");
});

test("a record a device refuses is named with its revision, and mending it lets the device go on with its own writing", async () => {
  const { laptop, phone, world } = await together();
  const boats = [world, "storyRecords", "count/boats"] as const;
  const { held, problem } = await readRecord(transport, ...boats);
  expect(problem).toBeNull();
  const bad = { ...(held.record as object), colour: "blue" };
  expect(mend(transport, ...boats, bad)).rejects.toThrow("refused too");
  const rev = await mend(transport, ...boats, bad, { unchecked: true });
  expect((await readRecord(transport, ...boats)).problem).toContain("colour");

  await save(phone.storage, "one", "Bells", "Water rising", "Unsent");
  const before = await value(phone.storage.sync.state());
  for (const device of [laptop, phone]) {
    const refused = (await syncWorld(device))._unsafeUnwrapErr();
    const words = describeSyncError(refused);
    expect(words).toContain(`revision ${rev}`);
    expect(words).toContain("storyRecords/count/boats");
    expect(words).toContain("record.colour: not a field of this record");
  }
  // A new device can't open it either, and says the same.
  const late = { storage: createMemoryStorage(), transport };
  expect(
    (await openWorld({ ...late, world }))._unsafeUnwrapErr(),
  ).toMatchObject({ kind: "invalid_record", rev, key: "count/boats" });
  expect(await value(phone.storage.sync.state())).toEqual(before);
  expect(await textOf(phone.storage, "one")).toContain("Unsent");

  const mended = count("boats", "mended");
  expect(await mend(transport, ...boats, mended)).toBe(rev + 1);
  for (const device of [phone, laptop]) await value(syncWorld(device));
  expect(await textOf(laptop.storage, "one")).toContain("Unsent");
  for (const { storage } of [laptop, phone])
    expect(
      (await value(storage.storyRecords.list())).find(
        ({ id }) => id === "count/boats",
      ),
    ).toEqual(mended as never);
  await value(openWorld({ ...late, world }));
  expect((await compare(db.sqlite, only())).differences).toEqual([]);
});

test("of two pushes at once one lands, and the trial world is never offered", async () => {
  const { world } = await race(transport, 5);
  expect(worldsIn(db.sqlite)).toMatchObject([
    { world, rev: 5, finished: null },
  ]);
  expect((await value(transport.send("list", {}))).worlds).toEqual([]);
});

test("measuring syncs a world between two devices and reports each request", async () => {
  const meter = measuring((url, init) => worker.fetch(url, init));
  await measure(createFetchTransport({ fetch: meter.fetch }), meter.phase, 2);
  const lines = report(meter.calls).join("\n");
  for (const name of [
    "first upload, push: 1 requests",
    "one save, push: 2 requests",
    "taking it in, pull: 2 requests",
  ])
    expect(lines).toContain(name);
  expect((await compare(db.sqlite, only())).differences).toEqual([]);
});

test("the scripts never print an API key or put one in a file", async () => {
  const { laptop, world } = await together();
  const save = (apiKey: string) =>
    value(
      laptop.storage.agentRecords.save(
        modelSettingsRecord({ providers: [{ apiKey }] }, 1),
      ),
    );
  await save("sk-test-123");
  await value(syncWorld(laptop));
  const place = [world, "agentRecords", MODEL_SETTINGS_KEY] as const;
  const { held } = await readRecord(transport, ...place);
  expect(JSON.stringify(held)).toContain("sk-test-123");
  expect(shown(held)).toBe(
    `agentRecords/${MODEL_SETTINGS_KEY} is there, ${JSON.stringify(held.record).length} characters long. It holds API keys, so it isn't printed.`,
  );
  expect(shown({ collection: "documents", record: { id: "one" } })).toContain(
    '"id": "one"',
  );
  expect(mend(transport, ...place, held.record)).rejects.toThrow("by hand");
  expect(await worldFileAt(db.sqlite, world, only().rev)).not.toContain("sk-");
  db.sqlite.run("UPDATE records SET body = replace(body, '123', '456')");
  expect((await compare(db.sqlite, only())).differences).toEqual([
    `agentRecords/${MODEL_SETTINGS_KEY}: says something else in the records`,
  ]);
});

test("a request goes to the bucket and comes back", async () => {
  expect(await bodies(transport)).not.toBe("");
  const fetch = inProcessWorker(undefined, { bucket: null }).fetch;
  await expect(bodies(createFetchTransport({ fetch }))).rejects.toThrow();
});
