/** A world of the build before the change log, and its versions, meet it. */
import { expect, test } from "bun:test";
import type { IDBFactory } from "fake-indexeddb";
import { fromBackup, versionsOf } from "~/test/versions";
import { NO_MARK, stateOf } from "./change-log";
import {
  bytes,
  databaseOf,
  FIXTURE_NAME,
  type Fixture,
  loadFixture,
  openRaw,
  readStores,
} from "./fixtures/old-world";
import { DB_VERSION, openIndexedDbStorage } from "./indexeddb";
import type { JsonValue, StorageAdapter, WorldRecords } from "./types";

const fixture = await loadFixture("world-v10.json");
const logged = await loadFixture("world-v11.json");
const name = FIXTURE_NAME;

/** The fixture's database, as the older build left it. */
async function oldWorld(from = fixture): Promise<IDBFactory> {
  const factory = await databaseOf(from);
  const { stores } = await readStores(factory);
  expect(Object.keys(stores).sort()).toEqual(Object.keys(from.stores).sort());
  return factory;
}

/**
 * Every record `from` had is still in the database, as it was, and nothing
 * else is but what `versions-upgrade.test.ts` is about.
 */
async function expectKept(factory: IDBFactory, from: Fixture) {
  const { dbVersion, stores } = await readStores(factory);
  expect(dbVersion).toBe(DB_VERSION);
  for (const [store, rows] of Object.entries(from.stores))
    expect([
      store,
      stores[store]?.filter(
        ([key]) =>
          store !== "historyMeta" ||
          !["active", "dropped", "details"].includes(String([key].flat()[0])),
      ),
    ]).toEqual([store, rows.map(([key, value]) => [key, bytes(value)])]);
}

const open = async (factory: IDBFactory): Promise<StorageAdapter> =>
  (
    await openIndexedDbStorage({ name, factory, device: () => "laptop" })
  )._unsafeUnwrap();

const dump = async (storage: StorageAdapter): Promise<WorldRecords> =>
  (await storage.dump())._unsafeUnwrap();

test("a world of the live build keeps every record and starts its log from them", async () => {
  const factory = await oldWorld();
  (await open(factory)).close();

  await expectKept(factory, fixture);

  const again = await open(factory);
  const entries = (await again.history.log())._unsafeUnwrap();
  expect(entries).toEqual([
    {
      kind: "start",
      reason: "upgraded",
      device: "laptop",
      seq: 1,
      at: expect.any(Number),
      version: "main",
      change: expect.any(String),
      records: [],
      links: [],
      mark: NO_MARK,
    },
  ]);
  expect((await again.history.worldAt())._unsafeUnwrap()).toEqual(
    stateOf(await dump(again)),
  );
});

test("an older tab cannot write to the world, or open it again", async () => {
  const factory = await oldWorld();
  const older = await openRaw(factory, fixture.dbVersion);
  // What every build does when another tab asks for a newer schema.
  older.onversionchange = () => older.close();
  const storage = await open(factory);
  expect(() => older.transaction(["documents"], "readwrite")).toThrow();
  const reopened = await openRaw(factory, fixture.dbVersion).then(
    () => "opened",
    (cause: DOMException) => cause.name,
  );
  expect(reopened).toBe("VersionError");
  storage.close();
});

test("requests and agent sessions stay through a switch, going back and a backup", async () => {
  const storage = await open(await oldWorld(logged));
  const versions = versionsOf(storage);
  const other = (await storage.versions.list())
    ._unsafeUnwrap()
    .versions.find(({ id }) => id !== "main");
  if (!other) throw new Error("the fixture has another version");
  const [document] = (await storage.documents.list())._unsafeUnwrap();
  if (!document) throw new Error("the fixture has documents");
  const first = await versions.now();
  const request = {
    id: "req-new",
    documentId: document.id,
    request: { prompt: "On." } as JsonValue,
    createdAt: 5,
  };
  const session = {
    id: "s-new/session",
    sessionId: "s-new",
    kind: "session",
    data: { runs: 1 } as JsonValue,
    updatedAt: 5,
  };
  (await storage.requests.save(request))._unsafeUnwrap();
  (await storage.agentRecords.save(session))._unsafeUnwrap();
  (
    await storage.documents.save(
      { ...document, title: "The agent's" },
      {
        who: "agent",
        change: "agent-run:s-new/0",
        why: { request: "req-new", session: "s-new" },
      },
    )
  )._unsafeUnwrap();
  const requests = (await storage.requests.list())._unsafeUnwrap();
  const markers = async () =>
    (await storage.agentRecords.listForSession("story-identities"))
      ._unsafeUnwrap()
      .map((marker) => marker.id);
  const ofMain = await markers();
  const kept = async (world = storage) => {
    const { changes } = (
      await world.history.changes({ version: "main", limit: 200 })
    )._unsafeUnwrap();
    const change = changes.find((c) => c.id === "agent-run:s-new/0");
    expect(change?.why).toEqual({ request: "req-new", session: "s-new" });
    expect((await world.requests.list())._unsafeUnwrap()).toEqual(requests);
    expect(
      (await world.agentRecords.listForSession("s-new"))._unsafeUnwrap(),
    ).toEqual([session]);
    expect((await world.history.worldAt())._unsafeUnwrap()).toEqual(
      stateOf(await dump(world)),
    );
  };

  await versions.open(other.id);
  await kept();
  await versions.open("main");
  await kept();
  expect(await markers()).toEqual(ofMain);
  await versions.open(await versions.start("Before the agent", first));
  await kept();
  expect(
    (await storage.documents.load(document.id))._unsafeUnwrap().title,
  ).toBe(document.title);
  await kept(await fromBackup(storage));
});

test("a world of the build with the change log keeps every store, and its log goes on", async () => {
  const factory = await oldWorld(logged);
  const storage = await open(factory);
  expect((await storage.sync.state())._unsafeUnwrap()).toBeNull();
  expect((await storage.sync.agreed())._unsafeUnwrap()).toEqual([]);
  storage.close();
  await expectKept(factory, logged);

  const again = await open(factory);
  const entries = logged.stores.historyEntries?.map(([, entry]) => entry);
  const log = async () =>
    (await again.history.log())._unsafeUnwrap() as unknown[];
  expect(await log()).toEqual(entries ?? []);
  expect((await again.history.worldAt())._unsafeUnwrap()).toEqual(
    stateOf(await dump(again)),
  );
  // It can be synced from here: what turning sync on keeps is the world.
  const state = (await again.sync.begin("token", "Lighthouse"))._unsafeUnwrap();
  expect(state.upload?.through).toBe(entries?.length);
  const kept = (await again.sync.agreed())._unsafeUnwrap();
  expect(kept).toHaveLength(
    Object.values(stateOf(await dump(again))).flat().length,
  );
  (
    await again.storyRecords.save({
      id: "probe/3",
      kind: "probe",
      data: {},
      updatedAt: 9,
    })
  )._unsafeUnwrap();
  expect(await log()).toHaveLength((entries?.length ?? 0) + 1);
  expect((await versionsOf(again).now()).seq).toBe((entries?.length ?? 0) + 1);
});
