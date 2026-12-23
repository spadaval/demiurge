/**
 * What builds before the change log kept of a world's past goes, and nothing
 * else: worlds of every build since, compared store by store.
 */
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import {
  databaseOf,
  FIXTURE_NAME,
  type Fixture,
  finished,
  loadFixture,
  openRaw,
  readStores,
} from "./fixtures/old-world";
import { DB_VERSION, openIndexedDbStorage, upgrade } from "./indexeddb";
import type { StorageAdapter } from "./types";

const open = async (factory: IDBFactory): Promise<StorageAdapter> =>
  (
    await openIndexedDbStorage({
      name: FIXTURE_NAME,
      factory,
      device: () => "laptop",
    })
  )._unsafeUnwrap();
const remove = async (storage: StorageAdapter) =>
  (await storage.removeOldHistory())._unsafeUnwrap();
const versionsIn = async (storage: StorageAdapter) =>
  (await storage.versions.list())._unsafeUnwrap();

const WORLDS = [
  "world-v10.json",
  "world-v10-regenerated.json",
  "world-v11.json",
  "world-v12.json",
  "world-v13.json",
] as const;
const EMPTIED = ["gitObjects", "snapshots", "snapshotContent"];
const isOld = (key: IDBValidKey) =>
  key === "refs" || key === "working" || String(key).startsWith("op:");

/** Every row but the old data, and how many rows that was. */
async function split(factory: IDBFactory) {
  const { stores } = await readStores(factory);
  let old = 0;
  const kept: Fixture["stores"] = {};
  for (const [store, rows] of Object.entries(stores)) {
    kept[store] = rows.filter(
      ([key]) =>
        !EMPTIED.includes(store) && !(store === "revisions" && isOld(key)),
    );
    old += rows.length - kept[store].length;
  }
  return { kept, old };
}

/** Adds a row to the world as only a raw writer can. */
async function put(factory: IDBFactory, key: string, value: unknown) {
  const db = await openRaw(factory);
  const tx = db.transaction("revisions", "readwrite");
  tx.objectStore("revisions").put(value, key);
  await finished(tx);
  db.close();
}

for (const file of WORLDS)
  test(`${file} keeps every other row of every store, and its versions`, async () => {
    const from = await loadFixture(file);
    const factory = await databaseOf(from);
    await put(factory, "creationToken", "ours");
    await put(factory, "from a later build", { any: "thing" });
    const storage = await open(factory);
    const before = await split(factory);
    const list = await versionsIn(storage);
    expect(before.old).toBeGreaterThan(100);
    // The versions have left Git's list before that list can go: Main, and
    // each one the log had met, as Git's list had it.
    const { catalog } = (from.stores.revisions?.find(
      ([key]) => key === "refs",
    )?.[1] ?? {}) as {
      catalog: { drafts: { id: string; name: string; archived?: boolean }[] };
    };
    const known = from.stores.historyMeta
      ?.map(([key]) => [key].flat())
      .filter(([kind]) => kind === "version" || kind === "details")
      .map(([, id]) => id) ?? ["main"];
    expect(list.versions.map(({ id }) => id).sort()).toEqual(
      [...new Set(known as string[])].sort(),
    );
    if (from.dbVersion < 13)
      for (const { id, name, archived } of list.versions)
        expect({ name, archived }).toEqual({
          name: catalog.drafts.find((draft) => draft.id === id)?.name ?? "",
          archived:
            catalog.drafts.find((draft) => draft.id === id)?.archived ?? false,
        });

    await remove(storage);
    expect(await split(factory)).toEqual({ kept: before.kept, old: 0 });
    // Current records, and everything logged, are what the older build left.
    for (const [store, rows] of Object.entries(from.stores))
      if (![...EMPTIED, "revisions", "historyMeta"].includes(store)) {
        const now = new Map(
          before.kept[store]?.map(([k, v]) => [JSON.stringify(k), v]),
        );
        for (const [key, value] of rows)
          expect([store, now.get(JSON.stringify(key))]).toEqual([store, value]);
      }
    expect(await versionsIn(storage)).toEqual(list);
    storage.close();

    // The next open finds the same world, and has nothing left to do.
    const again = await open(factory);
    await remove(again);
    expect(await versionsIn(again)).toEqual(list);
    expect((await split(factory)).kept).toEqual(before.kept);
    again.close();
  });

describe("a removal that doesn't finish", () => {
  let restore = () => {};
  afterEach(() => restore());

  for (const store of ["gitObjects", "snapshotContent", "revisions"])
    test(`failing at ${store} leaves a world that opens and saves, and the next open finishes it`, async () => {
      const factory = await databaseOf(await loadFixture("world-v13.json"));
      const storage = await open(factory);
      const { kept } = await split(factory);
      const list = await versionsIn(storage);
      const spies = (["clear", "delete"] as const).map((method) => {
        const real = IDBObjectStore.prototype[method];
        return spyOn(IDBObjectStore.prototype, method).mockImplementation(
          function (this: IDBObjectStore, ...args: unknown[]) {
            if (this.name === store) throw new Error("the disk is gone");
            return Reflect.apply(real, this, args);
          },
        );
      });
      restore = () => {
        for (const spy of spies) spy.mockRestore();
      };
      expect((await storage.removeOldHistory()).isErr()).toBe(true);
      restore();
      const half = await split(factory);
      expect(half.old).toBeGreaterThan(0);
      expect(half.kept).toEqual(kept);
      storage.close();

      const again = await open(factory);
      expect(await versionsIn(again)).toEqual(list);
      const [document] = (await again.documents.list())._unsafeUnwrap();
      if (!document) throw new Error("the fixture has documents");
      (
        await again.documents.save({ ...document, title: "Saved" })
      )._unsafeUnwrap();
      await remove(again);
      expect((await split(factory)).old).toBe(0);
      expect(
        (await again.documents.load(document.id))._unsafeUnwrap().title,
      ).toBe("Saved");
      again.close();
    });

  test("cut off by the page closing, it is finished on the next open", async () => {
    const factory = await databaseOf(await loadFixture("world-v12.json"));
    const storage = await open(factory);
    const { kept } = await split(factory);
    const going = storage.removeOldHistory();
    storage.close();
    await going;
    expect((await split(factory)).old).toBeGreaterThan(0);
    const again = await open(factory);
    await remove(again);
    expect(await split(factory)).toEqual({ kept, old: 0 });
    again.close();
  });
});

test("Git's list stays while the log doesn't have the versions", async () => {
  const factory = await databaseOf(await loadFixture("world-v13.json"));
  const db = await openRaw(factory);
  const tx = db.transaction("historyMeta", "readwrite");
  tx.objectStore("historyMeta").delete(["details", "main"]);
  await finished(tx);
  db.close();
  const storage = await open(factory);
  expect((await storage.removeOldHistory()).isErr()).toBe(true);
  const { stores } = await readStores(factory);
  expect(stores.revisions?.map(([key]) => key)).toContain("refs");
  storage.close();
});

test("another build's step before or after the removal changes nothing for either", async () => {
  const from = await loadFixture("world-v12.json");
  const alone = await databaseOf(from);
  const storage = await open(alone);
  await remove(storage);
  storage.close();
  const { kept } = await split(alone);

  // Before: its store is there when the world upgrades and when this runs.
  const first = await databaseOf(from);
  const upgraded = await openRaw(first, DB_VERSION, (request) => {
    request.result.createObjectStore("clashes").put("one", "a");
    upgrade(
      request.result,
      from.dbVersion,
      DB_VERSION,
      request.transaction ?? undefined,
    );
  });
  upgraded.close();
  const after = await open(first);
  await remove(after);
  after.close();
  const withStep = await split(first);
  expect(withStep.old).toBe(0);
  expect(withStep.kept.clashes).toEqual([["a", "one"]]);
  expect(Object.keys(withStep.kept).sort()).toEqual(
    [...Object.keys(kept), "clashes"].sort(),
  );
  for (const store of ["documents", "annotations", "historyStates"])
    expect(withStep.kept[store]).toEqual(kept[store] ?? []);

  // After: a later step finds every store it may name, empty or not.
  const later = await openRaw(alone, DB_VERSION + 1, (request) =>
    request.result.createObjectStore("clashes"),
  );
  later.close();
  expect(await split(alone)).toEqual({
    kept: { ...kept, clashes: [] },
    old: 0,
  });
});

test("the guard against another world's storage holds after the removal", async () => {
  const factory = new IDBFactory();
  const name = "worldcrafter-interrupted";
  const as = (token: string, recovery: boolean) =>
    openIndexedDbStorage({
      name,
      factory,
      initialization: { token, recovery },
    });
  const made = (await as("ours", false))._unsafeUnwrap();
  await remove(made);
  made.close();
  expect((await as("theirs", true)).isErr()).toBe(true);
  expect((await as("ours", false)).isErr()).toBe(true);
  (await as("ours", true))._unsafeUnwrap().close();
});
