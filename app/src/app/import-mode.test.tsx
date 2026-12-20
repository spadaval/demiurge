/**
 * The import page (`?import`): it imports with no service running, on both
 * storage adapters.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { okAsync } from "neverthrow";
import { act } from "react";
import type { Root } from "react-dom/client";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { exportWorld } from "~/storage/world-file";
import { openWorldRegistry } from "~/storage/world-registry";
import { prepareWiki } from "~/story/wiki";
import { acquireWriterLock, type WriterRole } from "~/workspace/writer-lock";
import { importUrl, startImport } from "./import-mode";
import { openRegisteredWorld, resolveWorld } from "./world-startup";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const adapters: [string, () => Promise<StorageAdapter>][] = [
  ["memory", async () => createMemoryStorage()],
  [
    "IndexedDB",
    async () =>
      (
        await openIndexedDbStorage({ name: "world", factory: new IDBFactory() })
      )._unsafeUnwrap(),
  ],
];

let root: Root | undefined;
let container: HTMLElement | undefined;
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

/**
 * `storage` recording every call made on it, as `documents.list` or
 * `restore`, so a test can see that nothing but the import touched it.
 */
function recording(storage: StorageAdapter) {
  const calls: string[] = [];
  const wrap = <T extends object>(target: T, prefix: string): T =>
    new Proxy(target, {
      get(object, key) {
        const value = Reflect.get(object, key);
        const name = `${prefix}${String(key)}`;
        if (typeof value === "function") {
          return (...args: unknown[]) => {
            calls.push(name);
            return value.apply(object, args);
          };
        }
        return typeof value === "object" && value !== null
          ? wrap(value, `${name}.`)
          : value;
      },
    });
  return { storage: wrap(storage, ""), calls };
}

async function until(condition: () => boolean, what: string) {
  for (let i = 0; i < 200 && !condition(); i++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  }
  if (!condition()) throw new Error(`timed out waiting for ${what}`);
}

/** Starts the import page over `storage` as a tab with `role`. */
async function page(storage: StorageAdapter, role: WriterRole = "writer") {
  const { storage: watched, calls } = recording(storage);
  const left: number[] = [];
  let opens = 0;
  container = document.createElement("div");
  document.body.append(container);
  const target = container;
  await act(async () => {
    root = await startImport(target, {
      acquireRole: async () => role,
      openStorage: () => {
        opens += 1;
        return okAsync(watched);
      },
      leave: () => left.push(1),
    });
  });
  return { calls, left, opens: () => opens };
}

const alert = () => container?.querySelector("[role=alert]")?.textContent ?? "";

/** Picks `text` as the world file. */
async function pick(text: string) {
  const input = container?.querySelector<HTMLInputElement>("input[type=file]");
  if (!input) throw new Error("no file picker");
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [new File([text], "world.json", { type: "application/json" })],
  });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

/** A world file holding one document. */
async function worldFile() {
  const source = createMemoryStorage();
  (
    await source.documents.save({
      id: "doc-1",
      title: "The storm",
      content: [{ type: "p", id: "b1", children: [{ text: "Rain." }] }],
      updatedAt: 5,
    })
  )._unsafeUnwrap();
  return {
    text: (await exportWorld(source))._unsafeUnwrap(),
    records: (await source.dump())._unsafeUnwrap(),
  };
}

describe.each(adapters)("the import page over %s storage", (_, open) => {
  test("fills a new world with the file, with nothing else touching storage, then opens the app", async () => {
    const target = await open();
    (await prepareWiki(target, 1))._unsafeUnwrap();
    const file = await worldFile();
    const { calls, left } = await page(target);
    await pick(file.text);
    await until(() => left.length === 1, "the app to open");
    expect((await target.dump())._unsafeUnwrap()).toEqual(file.records);
    // No workspace, bible, story queue or agent ran: the import's one
    // restore is the only call storage saw.
    expect(calls).toEqual(["restore"]);
    target.close();
  });

  test("a world with content changes nothing and points at Export", async () => {
    const target = await open();
    (
      await target.documents.save({
        id: "mine",
        title: "Mine",
        content: [],
        updatedAt: 1,
      })
    )._unsafeUnwrap();
    const before = (await target.dump())._unsafeUnwrap();
    const { left } = await page(target);
    await pick((await worldFile()).text);
    await until(() => alert() !== "", "the refusal");
    expect(alert()).toContain("Export as JSON");
    expect((await target.dump())._unsafeUnwrap()).toEqual(before);
    expect(left).toHaveLength(0);
    target.close();
  });

  test("a file that isn't a world file shows its error and changes nothing", async () => {
    const target = await open();
    (await prepareWiki(target, 1))._unsafeUnwrap();
    const before = (await target.dump())._unsafeUnwrap();
    const { left } = await page(target);
    await pick("{not json");
    await until(() => alert() !== "", "the refusal");
    expect(alert()).toStartWith(
      "Not imported: this isn't a world file Demiurge can read",
    );
    expect((await target.dump())._unsafeUnwrap()).toEqual(before);
    expect(left).toHaveLength(0);
    // The way back to the app.
    const back = [...(container?.querySelectorAll("button") ?? [])].find(
      (b) => b.textContent === "Back to Demiurge",
    );
    await act(async () => back?.click());
    expect(left).toHaveLength(1);
    target.close();
  });

  test("a tab that isn't the writer imports nothing and says another tab has the world", async () => {
    const target = await open();
    const before = (await target.dump())._unsafeUnwrap();
    const { calls, opens } = await page(target, "reader");
    expect(alert()).toContain("another tab has this world open");
    expect(container?.querySelector("input[type=file]")).toBeNull();
    expect(opens()).toBe(0);
    expect(calls).toEqual([]);
    expect((await target.dump())._unsafeUnwrap()).toEqual(before);
    target.close();
  });
});

describe.each(
  adapters,
)("the import page without a writer lock, over %s storage", (_, open) => {
  for (const [why, locks] of [
    ["no Web Locks", undefined],
    [
      "a lock request that fails",
      { request: () => Promise.reject(new Error("refused")) },
    ],
  ] as const) {
    test(`with ${why}, it imports nothing and says it couldn't get sole access`, async () => {
      const target = await open();
      (await prepareWiki(target, 1))._unsafeUnwrap();
      const before = (await target.dump())._unsafeUnwrap();
      // The role the real lock gives in that browser.
      const role = await acquireWriterLock(locks, "default");
      expect(role).toBe("unguarded");
      const { calls, opens, left } = await page(target, role);
      expect(alert()).toContain("couldn’t give Demiurge sole access");
      expect(container?.querySelector("input[type=file]")).toBeNull();
      expect(opens()).toBe(0);
      expect(calls).toEqual([]);
      expect(left).toHaveLength(0);
      expect((await target.dump())._unsafeUnwrap()).toEqual(before);
      target.close();
    });
  }
});

test("the import page's address, and the app's after it", () => {
  expect(importUrl("https://app.test/?x=1#/settings", true)).toBe(
    "https://app.test/?x=1&import=",
  );
  expect(importUrl("https://app.test/?x=1&import=", false)).toBe(
    "https://app.test/?x=1",
  );
});

test("import visibly refuses missing registered storage without creating an empty replacement", async () => {
  const factory = new IDBFactory();
  const registry = (await openWorldRegistry({ factory }))._unsafeUnwrap();
  const world = (
    await resolveWorld(
      new URL("https://demiurge.test/?world=default&import"),
      registry,
    )
  )._unsafeUnwrap();
  const open = (options: { name: string; create: boolean }) =>
    openIndexedDbStorage({ ...options, factory });
  const first = (
    await openRegisteredWorld(registry, world, "writer", open)
  )._unsafeUnwrap();
  first.storage.close();
  await new Promise<void>((resolve, reject) => {
    const request = factory.deleteDatabase("worldcrafter-default");
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
  container = document.createElement("div");
  document.body.append(container);
  const target = container;
  await act(async () => {
    root = await startImport(target, {
      acquireRole: async () => "writer",
      openStorage: () =>
        openRegisteredWorld(registry, first.world, "writer", open).map(
          ({ storage }) => storage,
        ),
      leave: () => {},
    });
  });
  expect(alert()).toContain("is missing");
  expect(container.querySelector("input[type=file]")).toBeNull();
  expect(
    (await factory.databases()).some(
      (db) => db.name === "worldcrafter-default",
    ),
  ).toBe(false);
  registry.close();
});
