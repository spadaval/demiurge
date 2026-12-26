/** Worlds with several versions, as older builds left them, meet Versions. */
import { expect, test } from "bun:test";
import type { IDBFactory } from "fake-indexeddb";
import { mergeVersion } from "../undo/merge";
import { stateOf, type WorldState } from "./change-log";
import {
  bytes,
  databaseOf,
  FIXTURE_NAME,
  type Fixture,
  finished,
  loadFixture,
  openRaw,
  readStores,
} from "./fixtures/old-world";
import { DB_VERSION, openIndexedDbStorage } from "./indexeddb";
import type { StorageAdapter } from "./types";
import { type VersionPlace, versionProblem } from "./versions";

const name = FIXTURE_NAME;
/** Three versions, of which the log met Main, "She stays" and an archived one. */
const several = await loadFixture("world-v12.json");
const STAYS = "8da6c610-f5ff-49b9-97bb-09038cbaf30c";
const DARK = "a84df3ae-487d-43b1-9a8c-8d53b04c42a4";

const open = async (factory: IDBFactory): Promise<StorageAdapter> =>
  (
    await openIndexedDbStorage({ name, factory, device: () => "laptop" })
  )._unsafeUnwrap();

const live = async (storage: StorageAdapter): Promise<WorldState> =>
  stateOf((await storage.dump())._unsafeUnwrap());
const list = async (storage: StorageAdapter) =>
  (await storage.versions.list())._unsafeUnwrap();
const placeNow = async (storage: StorageAdapter): Promise<VersionPlace> => {
  const { device, last, version } = (
    await storage.sync.place()
  )._unsafeUnwrap();
  return { device, seq: last, version };
};

/** Every row of `from` is still there. */
async function expectKept(factory: IDBFactory, from: Fixture) {
  const { dbVersion, stores } = await readStores(factory);
  expect(dbVersion).toBe(DB_VERSION);
  for (const [store, rows] of Object.entries(from.stores)) {
    const now = new Map(
      stores[store]?.map(([key, value]) => [JSON.stringify(key), value]),
    );
    for (const [key, value] of rows)
      expect([store, key, now.get(JSON.stringify(key))]).toEqual([
        store,
        key,
        bytes(value),
      ]);
  }
}

test("a world of the live build opens on the version it was on, with those the log met", async () => {
  const factory = await databaseOf(several);
  const storage = await open(factory);
  const { active, versions, moments, dropped } = await list(storage);
  expect(active).toBe(STAYS);
  expect(
    versions.map(({ id, name, archived, note, base }) => ({
      id,
      name,
      archived,
      note,
      base,
    })),
  ).toEqual([
    { id: "main", name: "Main", archived: false, note: null, base: null },
    {
      id: STAYS,
      name: "She stays",
      archived: false,
      note: "Let her stay",
      base: null,
    },
    {
      id: DARK,
      name: "The lamp goes out",
      archived: true,
      note: null,
      base: null,
    },
  ]);
  expect(moments).toEqual([]);
  expect(dropped).toEqual({ names: ["Untouched"] });
  // Its records are what the log says, with the edit no checkpoint had.
  expect((await storage.history.worldAt())._unsafeUnwrap()).toEqual(
    await live(storage),
  );
  storage.close();
  await expectKept(factory, several);
});

test("what is no longer kept is said once", async () => {
  const factory = await databaseOf(several);
  const storage = await open(factory);
  (await storage.versions.dismissDropped())._unsafeUnwrap();
  storage.close();
  expect((await list(await open(factory))).dropped).toBeNull();
});

test("every kept version opens with what it held, and the one left stays as it was", async () => {
  const storage = await open(await databaseOf(several));
  const before = await live(storage);
  const ofMain = (await storage.versions.state("main"))._unsafeUnwrap();
  expect(ofMain).not.toEqual(before);
  (
    await storage.versions.open("main", await placeNow(storage))
  )._unsafeUnwrap();
  expect(await live(storage)).toEqual(ofMain as WorldState);
  expect((await storage.versions.state(STAYS))._unsafeUnwrap()).toEqual(before);
  const refused = await storage.versions.open(DARK, await placeNow(storage));
  expect(versionProblem(refused._unsafeUnwrapErr())).toContain("archived");
  (await storage.versions.edit(DARK, { archived: false }))._unsafeUnwrap();
  for (const id of [DARK, STAYS])
    (await storage.versions.open(id, await placeNow(storage)))._unsafeUnwrap();
  expect(await live(storage)).toEqual(before);
  expect((await storage.history.worldAt())._unsafeUnwrap()).toEqual(before);
});

test("a step of another build's between them changes nothing", async () => {
  const alone = await open(await databaseOf(several));
  const factory = await databaseOf(several);
  // The step makes no store and reads only what it lists, so a store that
  // another build added first is left alone.
  const { upgrade } = await import("./indexeddb");
  const db = await openRaw(factory, DB_VERSION, (request) => {
    request.result.createObjectStore("clashes");
    upgrade(
      request.result,
      several.dbVersion,
      DB_VERSION,
      request.transaction ?? undefined,
    );
  });
  expect([...db.objectStoreNames]).toContain("clashes");
  db.close();
  const after = await open(factory);
  const plain = async (storage: StorageAdapter) => ({
    ...(await list(storage)),
    versions: (await list(storage)).versions.map(({ id, name }) => [id, name]),
  });
  expect(await plain(after)).toEqual(await plain(alone));
  expect(await live(after)).toEqual(await live(alone));
});

/** `world-v10.json` open on "She stays", so its log never meets Main. */
async function withoutMain(through: readonly number[]): Promise<IDBFactory> {
  const old = await loadFixture("world-v10.json");
  const factory = await databaseOf(old);
  const db = await openRaw(factory);
  const tx = db.transaction("revisions", "readwrite");
  const store = tx.objectStore("revisions");
  const refs = store.get("refs");
  refs.onsuccess = () => {
    const { catalog } = refs.result;
    const active = catalog.drafts.find(
      (draft: { name: string }) => draft.name === "She stays",
    ).id;
    store.put({ ...refs.result, catalog: { ...catalog, active } }, "refs");
  };
  await finished(tx);
  db.close();
  const { upgrade } = await import("./indexeddb");
  for (const version of through) {
    const step = await openRaw(factory, version, (request) =>
      upgrade(
        request.result,
        old.dbVersion,
        version,
        request.transaction ?? undefined,
      ),
    );
    step.close();
  }
  return factory;
}

for (const [label, through] of [
  ["straight from before the log", []],
  ["by way of the build with the log", [12]],
] as const)
  test(`a world whose log never met Main makes its open version Main, ${label}`, async () => {
    const storage = await open(await withoutMain(through));
    const { active, versions, dropped } = await list(storage);
    expect(active).toBe("main");
    expect(versions).toMatchObject([
      {
        id: "main",
        name: "Main",
        was: { id: expect.any(String), name: "She stays" },
      },
    ]);
    expect(dropped?.names).toContain("Main");
    const log = (await storage.history.log())._unsafeUnwrap();
    expect(log.map(({ version }) => version)).toEqual(["main"]);
    expect((await storage.history.worldAt())._unsafeUnwrap()).toEqual(
      await live(storage),
    );
    // It goes on as Main's.
    const [document] = (await storage.documents.list())._unsafeUnwrap();
    if (!document) throw new Error("the fixture has documents");
    (
      await storage.documents.save({ ...document, title: "Renamed" })
    )._unsafeUnwrap();
    const { changes } = (await storage.history.changes())._unsafeUnwrap();
    expect(changes).toHaveLength(1);
    expect(changes.every(({ version }) => version === "main")).toBe(true);
    expect((await storage.history.worldAt())._unsafeUnwrap()).toEqual(
      await live(storage),
    );
  });

test("a new world has Main alone and nothing to say about the past", async () => {
  const storage = await open(new (await import("fake-indexeddb")).IDBFactory());
  expect(await list(storage)).toMatchObject({
    active: "main",
    versions: [{ id: "main", name: "Main", base: null }],
    moments: [],
    dropped: null,
  });
});

test("a version nobody stored the beginning of says so, and isn't merged", async () => {
  const storage = await open(await databaseOf(several));
  expect((await list(storage)).sources).toEqual({});
  const before = await live(storage);
  const refused = await mergeVersion(storage, "main");
  expect(refused._unsafeUnwrapErr()).toEqual({
    kind: "blocked",
    message:
      "“She stays” is from before Demiurge kept what a worldline began with, so it can't tell what has changed since. Nothing was brought in.",
  });
  expect(await live(storage)).toEqual(before);
  // One started now has a beginning, whatever it was started from.
  (
    await storage.versions.create({
      id: "new",
      name: "New",
      from: { version: STAYS },
    })
  )._unsafeUnwrap();
  expect((await list(storage)).sources).toEqual({ new: STAYS });
});
