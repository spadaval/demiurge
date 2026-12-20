import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { createProviderStore } from "~/generate/providers";
import { draft, Repository } from "~/history/repository";
import { openIndexedDbStorage, openRevisionStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import { type KeyValueStore, loadTabs } from "~/workspace/tabs";
import { draftTabs, openHistory, requestCheckout } from "./history-session";

const previousUrl = window.location.href;
beforeEach(() => {
  window.location.href = "https://demiurge.test/";
});
afterEach(() => {
  window.location.href = previousUrl;
  sessionStorage.clear();
});
const idle = { async flushAll() {}, hasUnsavedChanges: () => false };
async function fixture() {
  const factory = new IDBFactory();
  const name = "worldcrafter-default";
  const storage = (
    await openIndexedDbStorage({ name, factory })
  )._unsafeUnwrap();
  const store = (await openRevisionStorage({ name, factory }))._unsafeUnwrap();
  const repo = new Repository(store, storage, idle);
  (
    await storage.documents.save({
      id: "one",
      title: "Before",
      content: [],
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  const before = (await repo.checkpoint())._unsafeUnwrap();
  (
    await storage.documents.save({
      id: "one",
      title: "After",
      content: [],
      updatedAt: 2,
    })
  )._unsafeUnwrap();
  const after = (await repo.checkpoint())._unsafeUnwrap();
  const ticket = {
    version: after.version,
    working: after.working,
    action: { kind: "restore" as const, oid: draft(before.catalog).head },
  };
  return { storage, store, ticket, name, factory };
}

for (const bound of [true, false]) {
  test(`default consumes a ${bound ? "world-bound" : "legacy"} checkout exactly once`, async () => {
    const { storage, store, ticket, name, factory } = await fixture();
    sessionStorage.setItem(
      "worldcrafter:checkout:one",
      JSON.stringify(bound ? { worldId: "default", ticket } : ticket),
    );
    window.history.replaceState(null, "", "?world=default&checkout=one");
    const open = () => openRevisionStorage({ name, factory, create: false });
    const session = await openHistory(name, storage, "writer", "default", open);
    expect(session.warning).toBeUndefined();
    expect((await storage.documents.load("one"))._unsafeUnwrap().title).toBe(
      "Before",
    );
    expect(sessionStorage.getItem("worldcrafter:checkout:one")).toBeNull();
    expect(new URL(location.href).searchParams.has("checkout")).toBe(false);
    session.store?.close();
    store.close();
    storage.close();
  });
}

for (const rawWorld of ["other", null]) {
  test(`another world refuses a ${rawWorld ?? "legacy"} checkout before writing`, async () => {
    const { storage, store, ticket, name, factory } = await fixture();
    sessionStorage.setItem(
      "worldcrafter:checkout:one",
      JSON.stringify(rawWorld ? { worldId: rawWorld, ticket } : ticket),
    );
    window.history.replaceState(null, "", "?world=target&checkout=one");
    const session = await openHistory(name, storage, "writer", "target", () =>
      openRevisionStorage({ name, factory }),
    );
    expect(session.warning).toContain("another world");
    expect((await storage.documents.load("one"))._unsafeUnwrap().title).toBe(
      "After",
    );
    expect(sessionStorage.getItem("worldcrafter:checkout:one")).toBeNull();
    session.store?.close();
    store.close();
    storage.close();
  });
}

test("History reports missing world storage and creates no replacement", async () => {
  const factory = new IDBFactory();
  const session = await openHistory(
    "worldcrafter-missing",
    createMemoryStorage(),
    "writer",
    "missing",
    () => openRevisionStorage({ name: "worldcrafter-missing", factory }),
  );
  expect(session.warning).toContain("Could not open version history");
  expect(session.store).toBeUndefined();
  expect(await factory.databases()).toEqual([]);
});

test("default keeps original settings, Main tabs and draft tabs without copying providers", () => {
  const data = new Map<string, string>([
    [
      "worldcrafter:default:tabs",
      JSON.stringify({ open: ["one"], active: "one" }),
    ],
    [
      "worldcrafter:default:tabs:draft-1",
      JSON.stringify({ open: ["two"], active: "two" }),
    ],
  ]);
  const keyValue: KeyValueStore = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
  const original = createProviderStore(keyValue, "default");
  original
    .save({
      ...original.get(),
      providers: [
        {
          name: "local",
          label: "local",
          kind: "llamacpp",
          baseUrl: "http://localhost:8080",
          model: "synthetic",
        },
      ],
    })
    ._unsafeUnwrap();
  const before = new Map(data);
  expect(createProviderStore(keyValue, "default").get().providers).toEqual(
    original.get().providers,
  );
  expect(
    loadTabs(draftTabs(keyValue, "main"), "default").panes[0]?.active,
  ).toBe("one");
  expect(
    loadTabs(draftTabs(keyValue, "draft-1"), "default").panes[0]?.active,
  ).toBe("two");
  expect(createProviderStore(keyValue, "other").get().providers).toEqual([]);
  expect(data).toEqual(before);
});

test("checkout returns to World home in the same world and binds a one-shot ticket", async () => {
  const { storage, store, ticket } = await fixture();
  window.history.replaceState(null, "", "?world=other#/doc/one");
  const replace = spyOn(location, "replace").mockImplementation(() => {});
  try {
    requestCheckout(ticket, "target");
    const target = new URL(String(replace.mock.calls[0]?.[0]));
    expect(target.hash).toBe("#/overview");
    expect(target.searchParams.get("world")).toBe("target");
    const nonce = target.searchParams.get("checkout");
    expect(nonce).not.toBeNull();
    expect(
      JSON.parse(
        sessionStorage.getItem(`worldcrafter:checkout:${nonce}`) ?? "null",
      ),
    ).toEqual({ worldId: "target", ticket });
  } finally {
    replace.mockRestore();
    store.close();
    storage.close();
  }
});
