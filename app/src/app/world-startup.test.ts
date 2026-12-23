import { expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync } from "neverthrow";
import {
  openIndexedDbStorage,
  openRevisionStorage,
  upgrade,
} from "~/storage/indexeddb";
import { WORLD_ID_PATTERN } from "~/storage/limits";
import type { StorageFailure } from "~/storage/types";
import {
  openWorldRegistry,
  type RegisteredWorld,
  WORLD_REGISTRY_DATABASE,
  type WorldRegistry,
  worldDatabaseName,
} from "~/storage/world-registry";
import { createStorageConnection } from "~/workspace/connection";
import { acquireWriterLock } from "~/workspace/writer-lock";
import {
  openRegisteredWorld,
  pinWorldUrl,
  resolveWorld,
} from "./world-startup";

const url = (query = "") => new URL(`https://demiurge.test/${query}`);
const failed: StorageFailure = {
  kind: "failure",
  operation: "save",
  message: "Registry write refused",
  cause: null,
};
async function fixture() {
  const factory = new IDBFactory();
  const registry = (await openWorldRegistry({ factory }))._unsafeUnwrap();
  const open = (options: { name: string; create: boolean }) =>
    openIndexedDbStorage({ ...options, factory });
  const resolve = (query = "") => resolveWorld(url(query), registry);
  const start = async (query = "", role: "writer" | "reader" = "writer") =>
    openRegisteredWorld(
      registry,
      (await resolve(query))._unsafeUnwrap(),
      role,
      open,
    );
  return { factory, registry, open, resolve, start };
}
async function removeDatabase(factory: IDBFactory, name: string) {
  await new Promise<void>((resolve, reject) => {
    const request = factory.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}
async function setRow(factory: IDBFactory, row: RegisteredWorld) {
  await new Promise<void>((resolve, reject) => {
    const request = factory.open(WORLD_REGISTRY_DATABASE);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("worlds", "readwrite");
      tx.objectStore("worlds").put(row);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => reject(tx.error);
    };
    request.onerror = () => reject(request.error);
  });
}

test("concurrent first registrations adopt default exactly once and reopen in place", async () => {
  const { factory, registry, start, resolve } = await fixture();
  const second = (await openWorldRegistry({ factory }))._unsafeUnwrap();
  const intents = await Promise.all([
    resolve(),
    resolveWorld(url("?world=default"), second),
  ]);
  expect(intents.map((r) => r._unsafeUnwrap().id)).toEqual([
    "default",
    "default",
  ]);
  const opens = await Promise.all([start(), start()]);
  for (const result of opens) result._unsafeUnwrap().storage.close();
  expect((await registry.list())._unsafeUnwrap()).toEqual([
    { id: "default", name: null, state: "active", source: "legacy" },
  ]);
  expect((await factory.databases()).map((d) => d.name).sort()).toEqual(
    [WORLD_REGISTRY_DATABASE, "worldcrafter-default"].sort(),
  );
  registry.close();
  second.close();
  const again = (await openWorldRegistry({ factory }))._unsafeUnwrap();
  expect((await resolveWorld(url(), again))._unsafeUnwrap().state).toBe(
    "active",
  );
  again.close();
});

test("adoption and a failed registration preserve the original records and resume", async () => {
  const { factory, registry, open, resolve, start } = await fixture();
  const original = (
    await openIndexedDbStorage({ name: "worldcrafter-default", factory })
  )._unsafeUnwrap();
  const record = {
    id: "prose",
    title: "Original",
    content: [{ type: "p", id: "p", children: [{ text: "Keep this." }] }],
    updatedAt: 1,
  };
  (await original.documents.save(record))._unsafeUnwrap();
  const before = (await original.dump())._unsafeUnwrap();
  original.close();
  const intent = (await resolve())._unsafeUnwrap();
  const broken: WorldRegistry = { ...registry, ready: () => errAsync(failed) };
  expect(
    (await openRegisteredWorld(broken, intent, "writer", open)).isErr(),
  ).toBe(true);
  expect((await registry.list())._unsafeUnwrap()[0]?.state).toBe(
    "initializing",
  );
  const resumed = (await start())._unsafeUnwrap();
  expect((await resumed.storage.dump())._unsafeUnwrap()).toEqual(before);
  resumed.storage.close();
  registry.close();
});

test("a failed intent writes no world database", async () => {
  const { factory, registry, resolve } = await fixture();
  registry.close();
  expect((await resolve()).isErr()).toBe(true);
  expect(
    (await factory.databases()).some((d) => d.name === "worldcrafter-default"),
  ).toBe(false);
});

test("normal opens, reconnects and revision opens never replace a missing registered world", async () => {
  const { factory, registry, start } = await fixture();
  const first = (await start())._unsafeUnwrap();
  const connection = createStorageConnection(first.storage, first.reopen);
  first.storage.close();
  await removeDatabase(factory, "worldcrafter-default");
  expect((await start()).isErr()).toBe(true);
  expect((await connection.run((s) => s.documents.list())).isErr()).toBe(true);
  expect(connection.status.get().kind).toBe("lost");
  expect(
    (
      await openRevisionStorage({ name: "worldcrafter-default", factory })
    ).isErr(),
  ).toBe(true);
  expect(
    (await factory.databases()).some((d) => d.name === "worldcrafter-default"),
  ).toBe(false);
  registry.close();
});

test("IDs are immutable sync path segments and names are separate from Story", async () => {
  const { factory, registry, open } = await fixture();
  const rows = await Promise.all([
    registry.allocate("First"),
    registry.allocate("Second"),
  ]);
  const [first, second] = rows.map((r) => r._unsafeUnwrap());
  if (!first || !second) throw Error("Missing allocation");
  expect(first.id).not.toBe(second.id);
  expect(WORLD_ID_PATTERN.test(first.id)).toBe(true);
  const storage = (
    await open({ name: worldDatabaseName(first.id), create: true })
  )._unsafeUnwrap();
  (await registry.ready(first.id))._unsafeUnwrap();
  expect((await registry.rename(first.id, "Renamed"))._unsafeUnwrap().id).toBe(
    first.id,
  );
  expect((await storage.storyRecords.list())._unsafeUnwrap()).toEqual([]);
  storage.close();
  registry.close();
  expect(
    (await factory.databases()).some(
      (d) => d.name === worldDatabaseName(first.id),
    ),
  ).toBe(true);
});

for (const query of [
  "?world=",
  "?world=../default",
  "?world=a%2Fb",
  "?world=default&world=default",
  "?world=unknown",
  `?world=${"a".repeat(65)}`,
]) {
  test(`invalid or unknown explicit identity refuses without fallback: ${query}`, async () => {
    const { factory, registry, resolve } = await fixture();
    expect((await resolve(query)).isErr()).toBe(true);
    expect(
      (await factory.databases()).some(
        (d) => d.name === "worldcrafter-default",
      ),
    ).toBe(false);
    registry.close();
  });
}

test("bare launch uses active selection, old document links use default, and URLs stay pinned", async () => {
  const { registry, resolve, start } = await fixture();
  const original = (await start())._unsafeUnwrap();
  original.storage.close();
  const other = (await registry.allocate("Other"))._unsafeUnwrap();
  (await registry.ready(other.id))._unsafeUnwrap();
  (await registry.select(other.id))._unsafeUnwrap();
  expect((await resolve())._unsafeUnwrap().id).toBe(other.id);
  expect((await resolve("#/doc/prose"))._unsafeUnwrap().id).toBe("default");
  expect(
    (await resolve(`?world=${other.id}#/doc/prose`))._unsafeUnwrap().id,
  ).toBe(other.id);
  const pinned = pinWorldUrl(url("?import#/doc/prose"), "default");
  expect(new URL(pinned).searchParams.get("world")).toBe("default");
  expect(new URL(pinned).searchParams.has("import")).toBe(true);
  expect(new URL(pinned).hash).toBe("#/doc/prose");
  (await registry.select("default"))._unsafeUnwrap();
  expect(
    (
      await resolveWorld(new URL(pinWorldUrl(url(), other.id)), registry)
    )._unsafeUnwrap().id,
  ).toBe(other.id);
  registry.close();
});

test("removed default is not revived, and interrupted new creation is not resumed as an import", async () => {
  const { factory, registry, resolve } = await fixture();
  await setRow(factory, {
    id: "default",
    state: "removed",
    name: "Removed",
    source: "legacy",
  });
  expect((await resolve()).isErr()).toBe(true);
  expect((await resolve("?world=default")).isErr()).toBe(true);
  expect((await registry.defaultIntent())._unsafeUnwrap().state).toBe(
    "removed",
  );
  const row = (await registry.allocate("Interrupted"))._unsafeUnwrap();
  expect((await resolve(`?world=${row.id}`)).isErr()).toBe(true);
  expect((await registry.list())._unsafeUnwrap()).toHaveLength(2);
  registry.close();
});

test("default still takes the original writer lock", async () => {
  const { registry, resolve } = await fixture();
  const row = (await resolve())._unsafeUnwrap();
  let name = "";
  const role = await acquireWriterLock(
    {
      async request(key, _options, callback) {
        name = key;
        void callback(null);
      },
    },
    row.id,
  );
  expect(name).toBe("worldcrafter:default:writer");
  expect(role).toBe("reader");
  registry.close();
});

test("a stale initial intent cannot recreate storage after another tab finished registration", async () => {
  const { factory, registry, open, resolve, start } = await fixture();
  const oldIntent = (await resolve())._unsafeUnwrap();
  const first = (await start())._unsafeUnwrap();
  first.storage.close();
  await removeDatabase(factory, "worldcrafter-default");
  expect(
    (await openRegisteredWorld(registry, oldIntent, "writer", open)).isErr(),
  ).toBe(true);
  expect(
    (await factory.databases()).some(
      (db) => db.name === "worldcrafter-default",
    ),
  ).toBe(false);
  registry.close();
});

test("resolution rejects a default removed after the initial registry read", async () => {
  const { registry, factory } = await fixture();
  const staleRows = (await registry.list())._unsafeUnwrap();
  await setRow(factory, {
    id: "default",
    state: "removed",
    name: null,
    source: "legacy",
  });
  const result = await resolveWorld(url(), {
    ...registry,
    list: () => okAsync(staleRows),
  });
  expect(result._unsafeUnwrapErr().kind).toBe("world_unavailable");
  registry.close();
});

for (const version of [6, 7, 8]) {
  test(`a new reader leaves a v${version} writer connected, then v${version} cannot open upgraded documents`, async () => {
    const { factory, registry, start } = await fixture();
    const name = worldDatabaseName("default");
    let disconnected = false;
    const writer = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = factory.open(name, version);
      open.onupgradeneeded = () =>
        upgrade(open.result, 0, version, open.transaction ?? undefined);
      open.onsuccess = () => {
        open.result.onversionchange = () => {
          disconnected = true;
          open.result.close();
        };
        resolve(open.result);
      };
      open.onerror = () => reject(open.error);
    });
    expect((await start("", "reader")).isErr()).toBe(true);
    expect(disconnected).toBe(false);
    const record = {
      id: "open",
      title: "Last edit",
      content: [],
      updatedAt: 3,
    };
    const transaction = writer.transaction("documents", "readwrite");
    transaction.objectStore("documents").add(record);
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    writer.close();
    const { storage } = (await start())._unsafeUnwrap();
    expect((await storage.documents.load(record.id))._unsafeUnwrap()).toEqual(
      record,
    );
    const error = await new Promise<string | undefined>((resolve, reject) => {
      const open = factory.open(name, version);
      open.onerror = () => resolve(open.error?.name);
      open.onsuccess = () => {
        open.result.close();
        reject(new Error("Older build opened private prose"));
      };
    });
    expect(error).toBe("VersionError");
    storage.close();
    registry.close();
  });
}
