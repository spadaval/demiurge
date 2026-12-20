import { afterEach, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { act } from "react";
import type { Root } from "react-dom/client";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import { exportWorld } from "~/storage/world-file";
import { openWorldRegistry, worldDatabaseName } from "~/storage/world-registry";
import { importUrl, startImport } from "./import-mode";
import { createWorldManagement } from "./world-management";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
let container: HTMLElement | undefined;
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});
async function fixture() {
  const factory = new IDBFactory();
  const registry = (await openWorldRegistry({ factory }))._unsafeUnwrap();
  const names: string[] = [];
  const worlds = createWorldManagement({
    registry,
    open: (options) => openIndexedDbStorage({ ...options, factory }),
    locks: {
      async request(name, _options, callback) {
        names.push(name);
        await callback({});
      },
    },
  });
  const opened: string[] = [];
  let backs = 0;
  container = document.createElement("div");
  document.body.append(container);
  const target = container;
  await act(async () => {
    root = await startImport(target, {
      worlds,
      open: (id) => opened.push(id),
      leave: () => {
        backs++;
      },
    });
  });
  return { worlds, factory, registry, names, opened, backs: () => backs };
}
async function pick(text: string) {
  const input = container?.querySelector<HTMLInputElement>("input[type=file]");
  if (!input) throw Error("missing picker");
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [new File([text], "Harbor.json", { type: "application/json" })],
  });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function until(check: () => boolean) {
  for (let i = 0; i < 100 && !check(); i++)
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  expect(check()).toBe(true);
}

test("import page allocates nothing on visit or cancellation", async () => {
  const f = await fixture();
  expect(f.names).toEqual([]);
  expect((await f.registry.list())._unsafeUnwrap()).toEqual([]);
  expect(container?.textContent).toContain("separate world");
  const back = [...(container?.querySelectorAll("button") ?? [])].find(
    (b) => b.textContent === "Back to Demiurge",
  );
  await act(async () => back?.click());
  expect(f.backs()).toBe(1);
  expect(f.opened).toEqual([]);
  expect((await f.registry.list())._unsafeUnwrap()).toEqual([]);
  f.registry.close();
});

test("invalid files show a useful error before allocating an identity or lock", async () => {
  const f = await fixture();
  await pick("not json");
  await until(() => !!container?.querySelector("[role=alert]"));
  expect(container?.querySelector("[role=alert]")?.textContent).toContain(
    "isn't a world file",
  );
  expect(f.names).toEqual([]);
  expect(f.opened).toEqual([]);
  expect((await f.registry.list())._unsafeUnwrap()).toEqual([]);
  f.registry.close();
});

test("a legacy import URL with removed default can import into a new identity", async () => {
  const f = await fixture();
  (await f.registry.defaultIntent())._unsafeUnwrap();
  (await f.registry.remove("default"))._unsafeUnwrap();
  const source = createMemoryStorage();
  (
    await source.documents.save({
      id: "prose",
      title: "Harbor",
      content: [],
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  const text = (await exportWorld(source))._unsafeUnwrap();
  await pick(text);
  await until(() => f.opened.length === 1);
  const id = f.opened[0];
  if (!id) throw Error("missing destination");
  expect(id).not.toBe("default");
  expect(f.names).toEqual([`worldcrafter:${id}:writer`]);
  const storage = (
    await openIndexedDbStorage({
      name: worldDatabaseName(id),
      create: false,
      factory: f.factory,
    })
  )._unsafeUnwrap();
  expect((await storage.dump())._unsafeUnwrap()).toEqual(
    (await source.dump())._unsafeUnwrap(),
  );
  expect(
    (await f.registry.list())._unsafeUnwrap().find((r) => r.id === "default")
      ?.state,
  ).toBe("removed");
  storage.close();
  f.registry.close();
});

test("import URLs retain the source only as the return address", () => {
  const source = "https://app.test/?world=source#/settings?section=file";
  const importing = importUrl(source, true);
  expect(new URL(importing).hash).toBe("");
  expect(new URL(importing).searchParams.get("world")).toBe("source");
  expect(importUrl(importing, false)).toBe(source);
  expect(importUrl("https://app.test/?world=removed&import", false)).toBe(
    "https://app.test/?world=removed",
  );
});
