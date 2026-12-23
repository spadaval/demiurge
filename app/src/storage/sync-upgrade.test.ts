/** A world made by the build before `DB_VERSION` 14 gets the store it adds. */
import { expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import {
  databaseOf,
  FIXTURE_NAME,
  loadFixture,
  readStores,
} from "./fixtures/old-world";
import { DB_VERSION, openIndexedDbStorage } from "./indexeddb";

const open = async (factory: IDBFactory) =>
  (await openIndexedDbStorage({ name: FIXTURE_NAME, factory }))._unsafeUnwrap();

test("version 14 adds an empty store to a world made at 13, and changes nothing else", async () => {
  const factory = await databaseOf(await loadFixture("world-v13.json"));
  const before = await readStores(factory);
  expect(before.dbVersion).toBe(13);
  expect(Object.keys(before.stores)).not.toContain("syncOutlived");

  const storage = await open(factory);
  expect((await storage.sync.outlived())._unsafeUnwrap()).toEqual([]);
  expect((await storage.documents.list())._unsafeUnwrap()).not.toEqual([]);
  storage.close();
  expect(await readStores(factory)).toEqual({
    dbVersion: DB_VERSION,
    stores: { ...before.stores, syncOutlived: [] },
  });
});

test("a new world has it too", async () => {
  const factory = new IDBFactory();
  (await open(factory)).close();
  const { stores } = await readStores(factory);
  expect(stores.syncOutlived).toEqual([]);
});
