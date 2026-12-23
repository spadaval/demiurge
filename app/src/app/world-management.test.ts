import { expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync } from "neverthrow";
import {
  DB_VERSION,
  type IndexedDbStorageOptions,
  openIndexedDbStorage,
  upgrade,
} from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { exportWorld } from "~/storage/world-file";
import { openWorldRegistry, worldDatabaseName } from "~/storage/world-registry";
import { versionsOf } from "~/test/versions";
import {
  acquireWriterLease,
  type LockRequester,
} from "~/workspace/writer-lock";
import { createWorldManagement, worldUrl } from "./world-management";
import { openRegisteredWorld, resolveWorld } from "./world-startup";

const failure = {
  kind: "failure" as const,
  operation: "save" as const,
  message: "Disk full",
  cause: null,
};
const doc = {
  id: "doc",
  title: "Before",
  content: [{ type: "p", id: "p", children: [{ text: "Keep this." }] }],
  updatedAt: 1,
};

function locks() {
  const held = new Set<string>();
  const names: string[] = [];
  const requester: LockRequester = {
    async request(name, _options, callback) {
      names.push(name);
      if (held.has(name)) {
        await callback(null);
        return;
      }
      held.add(name);
      try {
        await callback({});
      } finally {
        held.delete(name);
      }
    },
  };
  return { requester, held, names };
}
async function fixture() {
  const factory = new IDBFactory();
  const registry = (await openWorldRegistry({ factory }))._unsafeUnwrap();
  const lock = locks();
  const opens: IndexedDbStorageOptions[] = [];
  const open: typeof openIndexedDbStorage = (options) => {
    opens.push(options);
    return openIndexedDbStorage({ ...options, factory });
  };
  const options = { registry, open, locks: lock.requester };
  return {
    ...options,
    factory,
    lock,
    opens,
    worlds: createWorldManagement(options),
  };
}
async function file() {
  const source = createMemoryStorage();
  (await source.documents.save(doc))._unsafeUnwrap();
  return (await exportWorld(source))._unsafeUnwrap();
}

test("create, rename, select, remove and restore retain identity, records and all versions with their history", async () => {
  const f = await fixture();
  const row = (await f.worlds.create("First"))._unsafeUnwrap();
  const storage = (
    await f.open({ name: worldDatabaseName(row.id), create: false })
  )._unsafeUnwrap();
  (await storage.documents.save(doc))._unsafeUnwrap();
  const versions = versionsOf(storage);
  const id = await versions.start("Kept", await versions.now());
  await versions.open(id);
  (
    await storage.documents.save({ ...doc, title: "In the version" })
  )._unsafeUnwrap();
  await versions.open("main");
  const kept = async () => ({
    list: (await storage.versions.list())._unsafeUnwrap(),
    file: (await exportWorld(storage, { history: true }))._unsafeUnwrap(),
  });
  const before = await kept();
  (await f.worlds.rename(row.id, "Renamed"))._unsafeUnwrap();
  (await f.worlds.select(row.id))._unsafeUnwrap();
  expect((await f.registry.lastSelected())._unsafeUnwrap()).toBe(row.id);
  (await f.worlds.remove(row.id))._unsafeUnwrap();
  expect(
    (
      await resolveWorld(
        new URL(`https://app.test/?world=${row.id}`),
        f.registry,
      )
    ).isErr(),
  ).toBe(true);
  expect((await f.worlds.select(row.id)).isErr()).toBe(true);
  expect((await f.worlds.restore(row.id))._unsafeUnwrap()).toMatchObject({
    id: row.id,
    name: "Renamed",
    state: "active",
  });
  expect((await storage.documents.load(doc.id))._unsafeUnwrap()).toEqual(doc);
  expect(await kept()).toEqual(before);
  storage.close();
  f.registry.close();
});

test("two tabs cannot manage an open world, and temporary locks are released", async () => {
  const f = await fixture();
  const row = (await f.worlds.create("First"))._unsafeUnwrap();
  const lease = await acquireWriterLease(f.locks, row.id);
  expect(lease.role).toBe("writer");
  const second = (
    await openWorldRegistry({ factory: f.factory })
  )._unsafeUnwrap();
  const other = createWorldManagement({
    registry: second,
    locks: f.locks,
    open: f.open,
  });
  expect((await other.remove(row.id)).isErr()).toBe(true);
  expect((await other.rename(row.id, "Lost")).isErr()).toBe(true);
  expect((await other.select(row.id)).isOk()).toBe(true); // opening read-only is safe
  await lease.release();
  (await other.remove(row.id))._unsafeUnwrap();
  expect(f.lock.held.size).toBe(0);
  (await other.restore(row.id))._unsafeUnwrap();
  expect(f.lock.held.size).toBe(0);
  second.close();
  f.registry.close();
});

for (const entry of ["recovery", "switcher"] as const) {
  test(`${entry} leaves an older writer connected and preserves its final save`, async () => {
    const f = await fixture();
    const source = (await f.worlds.create("Other world"))._unsafeUnwrap();
    (await f.registry.select(source.id))._unsafeUnwrap();
    const { id } = (await f.registry.defaultIntent())._unsafeUnwrap();
    (await f.registry.ready(id))._unsafeUnwrap();
    const lease = await acquireWriterLease(f.locks, id);
    const name = worldDatabaseName(id);
    let disconnected = false;
    const writer = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = f.factory.open(name, 6);
      request.onupgradeneeded = () => upgrade(request.result, 0, 6);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          disconnected = true;
          db.close();
        };
        resolve(db);
      };
    });
    const chooser =
      entry === "switcher"
        ? createWorldManagement({
            ...f,
            current: { id: source.id, role: "writer" },
          })
        : f.worlds;
    const result = await chooser.select(id);
    expect(disconnected).toBe(false);
    expect(result._unsafeUnwrapErr()).toMatchObject({
      kind: "failure",
      message: expect.stringContaining("Save and close"),
    });
    expect((await f.registry.lastSelected())._unsafeUnwrap()).toBe(source.id);
    expect(await f.factory.databases()).toContainEqual({ name, version: 6 });
    const tx = writer.transaction("documents", "readwrite");
    tx.objectStore("documents").add(doc);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    writer.close();
    await lease.release();

    (await chooser.select(id))._unsafeUnwrap();
    expect(f.lock.held.size).toBe(0);
    expect(await f.factory.databases()).toContainEqual({
      name,
      version: DB_VERSION,
    });
    const reopened = (await f.open({ name, create: false }))._unsafeUnwrap();
    expect((await reopened.documents.load(doc.id))._unsafeUnwrap()).toEqual(
      doc,
    );
    reopened.close();
    f.registry.close();
  });
}

test("a read-only or unguarded source can create and import, but cannot rename or remove itself", async () => {
  for (const role of ["reader", "unguarded"] as const) {
    const f = await fixture();
    const source = (await f.worlds.create("Source"))._unsafeUnwrap();
    const worlds = createWorldManagement({
      ...f,
      current: { id: source.id, role },
    });
    expect((await worlds.rename(source.id, "Changed")).isErr()).toBe(true);
    expect((await worlds.remove(source.id)).isErr()).toBe(true);
    expect((await worlds.create("New")).isOk()).toBe(true);
    expect((await worlds.import("Imported", await file())).isOk()).toBe(true);
    f.registry.close();
  }
});

for (const populated of [false, true]) {
  test(`JSON import never opens or writes the ${populated ? "populated" : "empty"} source`, async () => {
    const f = await fixture();
    const source = (await f.worlds.create("Source"))._unsafeUnwrap();
    const storage = (
      await f.open({ name: worldDatabaseName(source.id), create: false })
    )._unsafeUnwrap();
    if (populated) (await storage.documents.save(doc))._unsafeUnwrap();
    const before = (await storage.dump())._unsafeUnwrap();
    f.opens.length = 0;
    f.lock.names.length = 0;
    const imported = (
      await f.worlds.import("Copy", await file())
    )._unsafeUnwrap();
    expect(imported.id).not.toBe(source.id);
    expect(f.opens).toEqual([
      {
        name: worldDatabaseName(imported.id),
        create: true,
        initialization: { token: expect.any(String), recovery: false },
        device: expect.any(Function),
      },
    ]);
    expect(f.lock.names).toEqual([`worldcrafter:${imported.id}:writer`]);
    expect((await storage.dump())._unsafeUnwrap()).toEqual(before);
    const copy = (
      await f.open({ name: worldDatabaseName(imported.id), create: false })
    )._unsafeUnwrap();
    expect((await copy.documents.load(doc.id))._unsafeUnwrap()).toEqual(doc);
    copy.close();
    storage.close();
    f.registry.close();
  });
}

test("invalid files, unsupported versions and blank names allocate no identity or storage", async () => {
  const f = await fixture();
  for (const text of [
    "bad",
    '{"format":"demiurge-world","version":99,"records":{}}',
  ]) {
    expect((await f.worlds.import("Invalid", text)).isErr()).toBe(true);
  }
  expect((await f.worlds.create("  ")).isErr()).toBe(true);
  expect((await f.registry.list())._unsafeUnwrap()).toEqual([]);
  expect(f.opens).toEqual([]);
  expect(f.lock.names).toEqual([]);
  f.registry.close();
});

test("an interrupted empty creation resumes once, while active missing storage is never recreated", async () => {
  const f = await fixture();
  const intent = (await f.registry.allocate("Interrupted"))._unsafeUnwrap();
  expect((await f.worlds.recover(intent.id))._unsafeUnwrap().state).toBe(
    "active",
  );
  expect((await f.worlds.recover(intent.id)).isErr()).toBe(true);
  await new Promise<void>((resolve) => {
    f.factory.deleteDatabase(worldDatabaseName(intent.id)).onsuccess = () =>
      resolve();
  });
  expect((await f.worlds.select(intent.id)).isErr()).toBe(true);
  (await f.worlds.remove(intent.id))._unsafeUnwrap();
  expect((await f.worlds.restore(intent.id)).isErr()).toBe(true);
  expect((await f.registry.list())._unsafeUnwrap()[0]?.state).toBe("removed");
  f.registry.close();
});

test("a failed ready write leaves imported records discoverable and recovery never replays the file", async () => {
  const f = await fixture();
  const broken = createWorldManagement({
    ...f,
    registry: { ...f.registry, ready: () => errAsync(failure) },
  });
  expect(
    (await broken.import("Interrupted import", await file())).isErr(),
  ).toBe(true);
  const row = (await f.registry.list())._unsafeUnwrap()[0];
  if (!row) throw Error("missing intent");
  expect(row).toMatchObject({ state: "initializing", creation: "import" });
  f.opens.length = 0;
  (await f.worlds.recover(row.id))._unsafeUnwrap();
  expect(f.opens).toEqual([
    {
      name: worldDatabaseName(row.id),
      create: false,
      initialization: { token: expect.any(String), recovery: true },
      device: expect.any(Function),
    },
  ]);
  const storage = (
    await f.open({ name: worldDatabaseName(row.id), create: false })
  )._unsafeUnwrap();
  expect((await storage.documents.load(doc.id))._unsafeUnwrap()).toEqual(doc);
  storage.close();
  f.registry.close();
});

test("a failed import leaves its intent, never creates missing storage on recovery, and refuses unlocked writes", async () => {
  const f = await fixture();
  const broken = createWorldManagement({ registry: f.registry, open: f.open });
  expect((await broken.import("No lock", await file())).isErr()).toBe(true);
  expect((await broken.create("No lock")).isErr()).toBe(true);
  expect((await f.registry.list())._unsafeUnwrap()).toEqual([]);
  const unavailable = createWorldManagement({
    ...f,
    open: () => errAsync(failure),
  });
  expect((await unavailable.import("Missing", await file())).isErr()).toBe(
    true,
  );
  const row = (await f.registry.list())._unsafeUnwrap()[0];
  if (!row) throw Error("missing intent");
  expect((await f.worlds.recover(row.id)).isErr()).toBe(true);
  expect(
    (await f.factory.databases()).some(
      (d) => d.name === worldDatabaseName(row.id),
    ),
  ).toBe(false);
  expect(f.lock.held.size).toBe(0);
  f.registry.close();
});

test("failed removal does not change registry state, data or last selection", async () => {
  const f = await fixture();
  const row = (await f.worlds.create("Kept"))._unsafeUnwrap();
  (await f.worlds.select(row.id))._unsafeUnwrap();
  const worlds = createWorldManagement({
    ...f,
    registry: { ...f.registry, remove: () => errAsync(failure) },
  });
  expect((await worlds.remove(row.id)).isErr()).toBe(true);
  expect((await f.registry.list())._unsafeUnwrap()[0]?.state).toBe("active");
  expect((await f.registry.lastSelected())._unsafeUnwrap()).toBe(row.id);
  expect(f.lock.held.size).toBe(0);
  f.registry.close();
});

test("removing the last default world opens recovery without reviving default; restore keeps its identity", async () => {
  const f = await fixture();
  const intent = (await f.registry.defaultIntent())._unsafeUnwrap();
  const original = (
    await openRegisteredWorld(f.registry, intent, "writer", f.open)
  )._unsafeUnwrap();
  original.storage.close();
  (await f.worlds.remove("default"))._unsafeUnwrap();
  expect(
    (await resolveWorld(new URL("https://app.test/"), f.registry)).isErr(),
  ).toBe(true);
  expect((await f.registry.defaultIntent())._unsafeUnwrap().state).toBe(
    "removed",
  );
  expect((await f.worlds.restore("default"))._unsafeUnwrap().id).toBe(
    "default",
  );
  expect(
    (
      await resolveWorld(new URL("https://app.test/"), f.registry)
    )._unsafeUnwrap().id,
  ).toBe("default");
  f.registry.close();
});

test("new world URLs drop another world's checkout, import and document addresses", () => {
  expect(
    worldUrl(
      "https://app.test/?world=default&checkout=old&import#/doc/old",
      "fresh",
    ),
  ).toBe("https://app.test/?world=fresh");
  expect(worldUrl("https://app.test/?world=default#/doc/old")).toBe(
    "https://app.test/?worlds=",
  );
});

test("concurrent imports get independent worlds, and a storage failure leaves a recoverable intent", async () => {
  const f = await fixture();
  const text = await file();
  const [first, second] = await Promise.all([
    f.worlds.import("First", text),
    f.worlds.import("Second", text),
  ]);
  expect(first._unsafeUnwrap().id).not.toBe(second._unsafeUnwrap().id);
  const unavailable = createWorldManagement({
    ...f,
    open: () => errAsync(failure),
  });
  expect((await unavailable.create("Waiting for storage")).isErr()).toBe(true);
  const intent = (await f.registry.list())
    ._unsafeUnwrap()
    .find((r) => r.name === "Waiting for storage");
  if (!intent) throw Error("missing intent");
  expect(intent.state).toBe("initializing");
  expect((await f.worlds.recover(intent.id))._unsafeUnwrap().state).toBe(
    "active",
  );
  expect(f.lock.held.size).toBe(0);
  f.registry.close();
});

test("repeated imports bring the file's history and go on independently while a source tab keeps writing", async () => {
  const f = await fixture();
  const source = (await f.worlds.create("Original"))._unsafeUnwrap();
  const storage = (
    await f.open({ name: worldDatabaseName(source.id), create: false })
  )._unsafeUnwrap();
  (await storage.documents.save(doc))._unsafeUnwrap();
  await versionsOf(storage).start("Kept", await versionsOf(storage).now());
  const text = (await exportWorld(storage, { history: true }))._unsafeUnwrap();
  const logOf = async (from: StorageAdapter) =>
    (await from.history.log())._unsafeUnwrap();
  const log = await logOf(storage);
  const lease = await acquireWriterLease(f.locks, source.id);
  f.lock.names.length = 0;
  const firstPromise = f.worlds.import("Same name", text);
  (
    await storage.documents.save({
      ...doc,
      title: "Concurrent edit",
      updatedAt: 2,
    })
  )._unsafeUnwrap();
  const first = (await firstPromise)._unsafeUnwrap();
  const second = (await f.worlds.import("Same name", text))._unsafeUnwrap();
  expect(new Set([source.id, first.id, second.id]).size).toBe(3);
  expect(f.lock.names).toEqual([
    `worldcrafter:${first.id}:writer`,
    `worldcrafter:${second.id}:writer`,
  ]);
  expect((await storage.documents.load(doc.id))._unsafeUnwrap()?.title).toBe(
    "Concurrent edit",
  );
  // The source's log only went on with that edit.
  expect((await logOf(storage)).slice(0, -1)).toEqual(log);
  for (const imported of [first, second]) {
    const copy = (
      await f.open({ name: worldDatabaseName(imported.id), create: false })
    )._unsafeUnwrap();
    expect((await copy.documents.load(doc.id))._unsafeUnwrap()).toEqual(doc);
    // The second copy has none of what the first did after its import.
    expect(await logOf(copy)).toEqual(log);
    const names = async () =>
      (await copy.versions.list())
        ._unsafeUnwrap()
        .versions.map(({ name }) => name);
    expect(await names()).toEqual(["Main", "Kept"]);
    await versionsOf(copy).start("Own", await versionsOf(copy).now());
    expect(await names()).toEqual(["Main", "Kept", "Own"]);
    copy.close();
  }
  await lease.release();
  storage.close();
  f.registry.close();
});

test("a failed restore leaves only its fresh intent and recovery never retries the file", async () => {
  const f = await fixture();
  const worlds = createWorldManagement({
    ...f,
    open: (options) =>
      f
        .open(options)
        .map((storage) => ({ ...storage, restore: () => errAsync(failure) })),
  });
  expect((await worlds.import("Failed copy", await file())).isErr()).toBe(true);
  const row = (await f.registry.list())._unsafeUnwrap()[0];
  if (!row) throw Error("Missing import intent");
  expect(row).toMatchObject({ state: "initializing", creation: "import" });
  const storage = (
    await f.open({ name: worldDatabaseName(row.id), create: false })
  )._unsafeUnwrap();
  expect((await storage.documents.list())._unsafeUnwrap()).toEqual([]);
  storage.close();
  expect((await f.worlds.recover(row.id))._unsafeUnwrap().state).toBe("active");
  const recovered = (
    await f.open({ name: worldDatabaseName(row.id), create: false })
  )._unsafeUnwrap();
  expect((await recovered.documents.list())._unsafeUnwrap()).toEqual([]);
  expect(f.lock.held.size).toBe(0);
  recovered.close();
  f.registry.close();
});

for (const creation of ["empty", "import"] as const) {
  test(`${creation} cannot claim another world's empty database, even on recovery`, async () => {
    const f = await fixture();
    const row = (
      await f.registry.allocate("Collision", creation)
    )._unsafeUnwrap();
    const name = worldDatabaseName(row.id);
    const other = (
      await f.open({
        name,
        initialization: { token: "different intent", recovery: false },
      })
    )._unsafeUnwrap();
    const before = (await other.dump())._unsafeUnwrap();
    const worlds = createWorldManagement({
      ...f,
      registry: { ...f.registry, allocate: () => okAsync(row) },
    });
    const result =
      creation === "import"
        ? await worlds.import("Collision", await file())
        : await worlds.create("Collision");
    expect(result.isErr()).toBe(true);
    expect((await worlds.recover(row.id)).isErr()).toBe(true);
    expect((await worlds.select(row.id)).isErr()).toBe(true);
    expect((await other.dump())._unsafeUnwrap()).toEqual(before);
    expect(f.lock.held.size).toBe(0);
    other.close();
    f.registry.close();
  });
}

test("temporary lease cleanup settles even when the lock manager rejects after grant", async () => {
  const lease = await acquireWriterLease(
    {
      async request(_name, _options, callback) {
        await callback({});
        throw Error("Lock lost");
      },
    },
    "unavailable",
  );
  expect(lease.role).toBe("writer");
  await lease.release();
});

test("a denied lock request cannot grant unguarded writer access", async () => {
  const lease = await acquireWriterLease(
    {
      async request() {
        throw new Error("Denied");
      },
    },
    "default",
  );
  expect(lease.role).toBe("reader");
  expect(lease.problem).toContain("couldn’t check");
  await lease.release();
});
