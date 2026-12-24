/** A world made by the build before `DB_VERSION` 15 loses the store it drops. */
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

test("version 15 drops one store of a world that syncs at 14, and changes nothing else", async () => {
  const factory = await databaseOf(await loadFixture("world-v14.json"));
  const before = await readStores(factory);
  expect(before.dbVersion).toBe(14);
  const { syncOutlived, ...stores } = before.stores;
  expect(syncOutlived).toHaveLength(1);

  const storage = await open(factory);
  // The agreed records from before are read as records that are there.
  const agreed = (await storage.sync.agreed())._unsafeUnwrap();
  expect(agreed).toHaveLength(stores.syncRecords?.length ?? 0);
  expect(agreed.some(({ deleted, lost }) => deleted || lost)).toBe(false);
  expect((await storage.documents.list())._unsafeUnwrap()).not.toEqual([]);
  storage.close();
  expect(await readStores(factory)).toEqual({ dbVersion: DB_VERSION, stores });
});

test("a world from 13 and a new one don't have it either", async () => {
  const old = await databaseOf(await loadFixture("world-v13.json"));
  const { stores: kept } = await readStores(old);
  (await open(old)).close();
  expect((await readStores(old)).stores).toEqual(kept);

  const factory = new IDBFactory();
  (await open(factory)).close();
  expect(Object.keys((await readStores(factory)).stores)).not.toContain(
    "syncOutlived",
  );
});
