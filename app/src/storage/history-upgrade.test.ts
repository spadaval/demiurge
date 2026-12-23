/** A world of the build before the change log, and its versions, meet it. */
import { expect, test } from "bun:test";
import type { IDBFactory } from "fake-indexeddb";
import { type Checkout, draft, Repository } from "~/history/repository";
import { changesOf } from "~/test/change-log";
import { stateOf } from "./change-log";
import {
  bytes,
  databaseOf,
  FIXTURE_NAME,
  type Fixture,
  loadFixture,
  openRaw,
  readStores,
} from "./fixtures/old-world";
import {
  DB_VERSION,
  openIndexedDbStorage,
  openRevisionStorage,
} from "./indexeddb";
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

async function open(factory: IDBFactory) {
  const storage = (
    await openIndexedDbStorage({ name, factory, device: () => "laptop" })
  )._unsafeUnwrap();
  const store = (await openRevisionStorage({ name, factory }))._unsafeUnwrap();
  const repo = new Repository(store, storage, {
    async flushAll() {},
    hasUnsavedChanges: () => false,
  });
  const checkout = async (action: Checkout) => {
    const state = (await repo.checkpoint())._unsafeUnwrap();
    return (await repo.checkout({ ...state, action }))._unsafeUnwrap();
  };
  const last = async () => {
    const entry = (await storage.history.log())._unsafeUnwrap().at(-1);
    if (!entry) throw new Error("expected an entry");
    return entry;
  };
  return { storage, store, repo, checkout, last };
}

const dump = async (storage: StorageAdapter): Promise<WorldRecords> =>
  (await storage.dump())._unsafeUnwrap();
const versionNamed = (
  catalog: { drafts: { id: string; name: string }[] },
  title: string,
) => catalog.drafts.find((d) => d.name === title)?.id ?? "";

test("a world of the live build keeps every record and starts its log from them", async () => {
  const factory = await oldWorld();
  const { storage, store, last } = await open(factory);
  storage.close();
  store.close();

  await expectKept(factory, fixture);

  const again = await open(factory);
  const entries = (await again.storage.history.log())._unsafeUnwrap();
  const { catalog } = (await again.store.state())._unsafeUnwrap();
  const records = await dump(again.storage);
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
      mark: {
        head: draft(catalog).head,
        // The fixture has an edit since that checkpoint.
        exact: false,
        snapshot: Math.max(...records.snapshots.map(({ id }) => id)),
      },
    },
  ]);
  expect((await again.storage.history.worldAt())._unsafeUnwrap()).toEqual(
    stateOf(records),
  );
  void last;
});

test("an older tab cannot write to the world, or open it again", async () => {
  const factory = await oldWorld();
  const older = await openRaw(factory, fixture.dbVersion);
  // What every build does when another tab asks for a newer schema.
  older.onversionchange = () => older.close();
  const { storage } = await open(factory);
  expect(() => older.transaction(["documents"], "readwrite")).toThrow();
  const reopened = await openRaw(factory, fixture.dbVersion).then(
    () => "opened",
    (cause: DOMException) => cause.name,
  );
  expect(reopened).toBe("VersionError");
  storage.close();
});

test("each version starts its log the first time it is met, and a return to it is one switch", async () => {
  const { storage, store, repo, checkout, last } = await open(await oldWorld());
  const { catalog } = (await store.state())._unsafeUnwrap();
  const met: string[] = ["main"];
  for (const title of ["She stays", "Untouched"]) {
    const id = versionNamed(catalog, title);
    await checkout({ kind: "switch", id });
    const records = await dump(storage);
    const entry = await last();
    expect(entry).toMatchObject({
      kind: "start",
      reason: "version",
      version: id,
      from: met.at(-1),
      records: [],
      mark: {
        head: draft(catalog, id).head,
        exact: true,
        snapshot: Math.max(...records.snapshots.map((s) => s.id)),
      },
    });
    expect((await storage.history.worldAt())._unsafeUnwrap()).toEqual(
      stateOf(records),
    );
    met.push(id);
  }
  for (const id of ["main", ...met.slice(1), "main"]) {
    const state = await checkout({ kind: "switch", id });
    expect(await last()).toMatchObject({
      kind: "checkout",
      version: id,
      records: [],
      mark: { head: draft(state.catalog).head, exact: true },
    });
    expect((await storage.history.worldAt())._unsafeUnwrap()).toEqual(
      stateOf(await dump(storage)),
    );
  }
  expect((await storage.history.starts())._unsafeUnwrap()).toHaveLength(3);
  const { changes } = (await storage.history.changes())._unsafeUnwrap();
  expect(changes[0]).toMatchObject({ who: "writer", label: "switchVersion" });
  void repo;
});

test("a version that changed while away starts again from what it holds", async () => {
  const { storage, store, repo, checkout, last } = await open(await oldWorld());
  const { catalog } = (await store.state())._unsafeUnwrap();
  const id = versionNamed(catalog, "Untouched");
  await checkout({ kind: "switch", id });
  await checkout({ kind: "switch", id: "main" });
  const state = (await repo.checkpoint())._unsafeUnwrap();
  // Moves the version to another checkpoint, as going back to an earlier
  // list of versions can.
  const moved = structuredClone(state.catalog);
  const target = moved.drafts.find((d) => d.id === id);
  if (target) target.head = draft(moved, versionNamed(moved, "She stays")).head;
  (await store.publish(state, moved, new Map(), "moved"))._unsafeUnwrap();
  await checkout({ kind: "switch", id });
  expect(await last()).toMatchObject({ kind: "start", version: id });
  expect((await storage.history.worldAt())._unsafeUnwrap()).toEqual(
    stateOf(await dump(storage)),
  );
});

test("requests and agent sessions stay through a switch, an adoption, a restore and an undone one", async () => {
  const { storage, store, checkout, last } = await open(await oldWorld());
  const { catalog } = (await store.state())._unsafeUnwrap();
  const id = versionNamed(catalog, "She stays");
  const [document] = (await storage.documents.list())._unsafeUnwrap();
  if (!document) throw new Error("the fixture has documents");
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
    await storage.storyRecords.save(
      { id: "probe/1", kind: "probe", data: {}, updatedAt: 5 },
      {
        who: "agent",
        change: "agent-run:s-new/0",
        why: { request: "req-new", session: "s-new" },
      },
    )
  )._unsafeUnwrap();

  const markers = async () =>
    (await storage.agentRecords.listForSession("story-identities"))
      ._unsafeUnwrap()
      .map((marker) => marker.id);
  const ofMain = await markers();
  const kept = async (extra: string[]) => {
    const { changes } = (
      await storage.history.changes({ version: "main", limit: 200 })
    )._unsafeUnwrap();
    const change = changes.find((c) => c.id === "agent-run:s-new/0");
    expect(
      (await storage.requests.load(change?.why.request ?? ""))._unsafeUnwrap(),
    ).toEqual(request);
    expect(
      (
        await storage.agentRecords.listForSession(change?.why.session ?? "")
      )._unsafeUnwrap(),
    ).toEqual([session]);
    expect(
      (await storage.requests.list())._unsafeUnwrap().map((r) => r.id),
    ).toEqual(["req-main", "req-new", ...extra]);
    expect((await storage.history.worldAt())._unsafeUnwrap()).toEqual(
      stateOf(await dump(storage)),
    );
  };

  const before = await checkout({ kind: "switch", id });
  // The version's own request, which only its checkpoint had, is added.
  await kept(["req-stays"]);
  const back = await checkout({ kind: "switch", id: "main" });
  await kept(["req-stays"]);
  expect(await markers()).toEqual(ofMain);
  await checkout({ kind: "restore", oid: draft(back.catalog).base });
  await kept(["req-stays"]);
  const restored = await last();
  expect(restored).toMatchObject({ kind: "checkout", version: "main" });
  expect(restored.records.length).toBeGreaterThan(0);
  await checkout({ kind: "operation", id: before.version });
  expect((await changesOf(storage)).at(-1)?.label).toBe("restoreActivity");
  await kept(["req-stays"]);
});

test("adopting a version is one entry, and sessions kept from another version don't refuse it", async () => {
  const { storage, checkout, repo, last } = await open(await oldWorld());
  /** What each checkout into Main is called, oldest first. */
  const labels = async () =>
    (await changesOf(storage, { version: "main" })).flatMap(({ label }) =>
      label?.endsWith("Version") ? [label] : [],
    );
  // Goes back to where "She stays" began, so that it can be adopted.
  const start = (await repo.checkpoint())._unsafeUnwrap();
  const id = versionNamed(start.catalog, "She stays");
  const base = draft(start.catalog, id).base;
  await checkout({ kind: "restore", oid: base });
  await checkout({ kind: "switch", id });
  const theirs = stateOf(await dump(storage));
  await checkout({ kind: "switch", id: "main" });
  // An edit undone again checkpoints the sessions Main took in meanwhile.
  const [document] = (await storage.documents.list())._unsafeUnwrap();
  if (!document) throw new Error("the fixture has documents");
  for (const title of ["Changed", document.title]) {
    (await storage.documents.save({ ...document, title }))._unsafeUnwrap();
    (await repo.checkpoint())._unsafeUnwrap();
  }
  await checkout({ kind: "adopt", id });
  const entry = await last();
  expect(entry).toMatchObject({
    kind: "checkout",
    version: "main",
    from: "main",
  });
  expect(entry.records.length).toBeGreaterThan(0);
  expect(await labels()).toEqual([
    "restoreVersion",
    "switchVersion",
    "adoptVersion",
  ]);
  expect(stateOf(await dump(storage))).toEqual(theirs);
  expect((await storage.history.worldAt())._unsafeUnwrap()).toEqual(theirs);
  expect((await storage.requests.load("req-main")).isOk()).toBe(true);
  expect((await storage.requests.load("req-stays")).isOk()).toBe(true);
});

test("a restore that changes only annotations is in their documents' history", async () => {
  const { storage, checkout, repo } = await open(await oldWorld());
  const [document] = (await storage.documents.list())._unsafeUnwrap();
  if (!document) throw new Error("the fixture has documents");
  const annotation = (id: string, data: JsonValue) => ({
    id,
    documentId: document.id,
    kind: "note",
    data,
    updatedAt: 5,
  });
  const save = async (id: string, data: JsonValue) =>
    (await storage.annotations.save(annotation(id, data)))._unsafeUnwrap();
  const head = async () =>
    draft((await repo.checkpoint())._unsafeUnwrap().catalog).head;
  const listed = async () =>
    (await changesOf(storage, { document: document.id })).map(
      ({ label }) => label,
    );
  // One changed, one removed by going back, and one brought back.
  await save("changed", "One");
  const first = await head();
  await save("changed", "Two");
  await save("added", "New");
  const second = await head();
  await checkout({ kind: "restore", oid: first });
  expect((await listed()).at(-1)).toBe("restoreVersion");
  (await storage.annotations.delete("changed"))._unsafeUnwrap();
  await checkout({ kind: "restore", oid: second });
  expect((await listed()).filter((label) => label !== null)).toEqual([
    "restoreVersion",
    "restoreVersion",
  ]);
});

test("a checkout that fails changes neither the world nor the log", async () => {
  const { storage, store, repo } = await open(await oldWorld());
  const state = (await repo.checkpoint())._unsafeUnwrap();
  const records = await dump(storage);
  const log = (await storage.history.log())._unsafeUnwrap();
  const broken = {
    ...records,
    storyRecords: [
      ...records.storyRecords,
      {
        id: "bad",
        kind: "bad",
        data: (() => undefined) as unknown as JsonValue,
        updatedAt: 1,
      },
    ],
  };
  expect(
    (
      await store.publish(state, state.catalog, new Map(), "broken", {
        kind: "restore",
        records: broken,
      })
    ).isErr(),
  ).toBe(true);
  expect(await dump(storage)).toEqual(records);
  expect((await storage.history.log())._unsafeUnwrap()).toEqual(log);
});

test("a world of the build with the change log keeps every store, and its log goes on", async () => {
  const factory = await oldWorld(logged);
  const { storage, store } = await open(factory);
  expect((await storage.sync.state())._unsafeUnwrap()).toBeNull();
  expect((await storage.sync.agreed())._unsafeUnwrap()).toEqual([]);
  storage.close();
  store.close();
  await expectKept(factory, logged);

  const again = await open(factory);
  const entries = logged.stores.historyEntries?.map(([, entry]) => entry);
  const log = async () =>
    (await again.storage.history.log())._unsafeUnwrap() as unknown[];
  expect(await log()).toEqual(entries ?? []);
  expect((await again.storage.history.worldAt())._unsafeUnwrap()).toEqual(
    stateOf(await dump(again.storage)),
  );
  // It can be synced from here: what turning sync on keeps is the world.
  const state = (
    await again.storage.sync.begin("token", "Lighthouse")
  )._unsafeUnwrap();
  expect(state.upload?.through).toBe(entries?.length);
  const kept = (await again.storage.sync.agreed())._unsafeUnwrap();
  expect(kept).toHaveLength(
    Object.values(stateOf(await dump(again.storage))).flat().length,
  );
  (
    await again.storage.storyRecords.save({
      id: "probe/3",
      kind: "probe",
      data: {},
      updatedAt: 9,
    })
  )._unsafeUnwrap();
  expect(await log()).toHaveLength((entries?.length ?? 0) + 1);
  expect((await again.last()).seq).toBe((entries?.length ?? 0) + 1);
});
