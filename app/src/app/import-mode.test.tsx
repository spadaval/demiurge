import { afterEach, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { err } from "neverthrow";
import { act } from "react";
import type { Root } from "react-dom/client";
import lighthouse from "~/storage/fixtures/lighthouse-v3.json";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import { exportWorld, serializeWorldFile } from "~/storage/world-file";
import { openWorldRegistry, worldDatabaseName } from "~/storage/world-registry";
import { importUrl, startImport } from "./import-mode";
import {
  createWorldManagement,
  type WorldManagement,
} from "./world-management";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
let container: HTMLElement | undefined;
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});
async function fixture(
  edit: (worlds: WorldManagement) => WorldManagement = (w) => w,
) {
  const factory = new IDBFactory();
  const registry = (await openWorldRegistry({ factory }))._unsafeUnwrap();
  const names: string[] = [];
  const worlds = edit(
    createWorldManagement({
      registry,
      open: (options) => openIndexedDbStorage({ ...options, factory }),
      locks: {
        async request(name, _options, callback) {
          names.push(name);
          await callback({});
        },
      },
    }),
  );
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
async function pickFile(file: File) {
  const input = container?.querySelector<HTMLInputElement>("input[type=file]");
  if (!input) throw Error("missing picker");
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [file],
  });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function pick(text: string, name = "Harbor.json") {
  await pickFile(new File([text], name, { type: "application/json" }));
}
function button(label: string) {
  const found = [...(container?.querySelectorAll("button") ?? [])].find(
    (b) => b.textContent === label,
  );
  if (!found) throw Error(`missing button: ${label}`);
  return found;
}
async function confirm() {
  await act(async () => button("Create separate world").click());
}
async function rename(name: string) {
  const field =
    container?.querySelector<HTMLInputElement>("#import-world-name");
  if (!field) throw Error("missing name");
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(field, name);
    field.dispatchEvent(new Event("input", { bubbles: true }));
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

test("Escape on the initial page returns once without creating a world", async () => {
  const f = await fixture();
  const escapeEvent = () =>
    new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
  const first = escapeEvent();
  await act(async () => {
    document.body.dispatchEvent(first);
    document.body.dispatchEvent(escapeEvent());
  });
  expect(first.defaultPrevented).toBe(true);
  expect(f.backs()).toBe(1);
  expect(f.names).toEqual([]);
  expect((await f.registry.list())._unsafeUnwrap()).toEqual([]);
  f.registry.close();
});

test("Escape belongs to the input method or a control that already handled it", async () => {
  const f = await fixture();
  await pick(JSON.stringify(lighthouse));
  await until(() => !!container?.querySelector("form"));
  const options = { key: "Escape", bubbles: true, cancelable: true };
  const composing = new KeyboardEvent("keydown", {
    ...options,
    isComposing: true,
  });
  const handled = new KeyboardEvent("keydown", options);
  handled.preventDefault();
  await act(async () => {
    document.activeElement?.dispatchEvent(composing);
    document.activeElement?.dispatchEvent(handled);
  });
  expect(composing.defaultPrevented).toBe(false);
  expect(f.backs()).toBe(0);
  expect(container?.querySelector("form")).not.toBeNull();
  act(() => root?.unmount());
  root = undefined;
  document.body.dispatchEvent(new KeyboardEvent("keydown", options));
  expect(f.backs()).toBe(0);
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
  await until(() => !!container?.querySelector("form"));
  expect(f.opened).toEqual([]);
  await confirm();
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

test("validated inventory and editable name precede allocation; cancellation changes no world or selection", async () => {
  const f = await fixture();
  const source = (await f.worlds.create("Source"))._unsafeUnwrap();
  (await f.worlds.select(source.id))._unsafeUnwrap();
  const before = (await f.registry.list())._unsafeUnwrap();
  const databases = await f.factory.databases();
  f.names.length = 0;
  await pick(JSON.stringify(lighthouse));
  await until(() => !!container?.querySelector("form"));
  expect(
    [...(container?.querySelectorAll("dt") ?? [])].map((e) => e.textContent),
  ).toEqual([
    "Documents",
    "Legacy world entries",
    "Annotations",
    "Generation requests",
    "Legacy outlines",
    "Legacy timelines",
    "Story records",
    "Agent records",
    "Discussion records",
    "Story tree records",
  ]);
  expect(
    [...(container?.querySelectorAll("dd") ?? [])].map((e) =>
      Number(e.textContent),
    ),
  ).toEqual([3, 0, 0, 0, 1, 1, 50, 0, 0, 0]);
  const field =
    container?.querySelector<HTMLInputElement>("#import-world-name");
  expect(field?.value).toBe("Harbor");
  expect(document.activeElement).toBe(field ?? null);
  expect(container?.querySelector("label")?.htmlFor).toBe(field?.id);
  await rename("  My Lighthouse  ");
  expect(field?.value).toBe("  My Lighthouse  ");
  expect(f.names).toEqual([]);
  expect(f.opened).toEqual([]);
  expect((await f.registry.list())._unsafeUnwrap()).toEqual(before);
  expect((await f.registry.lastSelected())._unsafeUnwrap()).toBe(source.id);
  expect(await f.factory.databases()).toEqual(databases);
  await act(async () => button("Cancel").click());
  expect(f.backs()).toBe(1);
  expect((await f.registry.list())._unsafeUnwrap()).toEqual(before);
  expect(await f.factory.databases()).toEqual(databases);
  f.registry.close();
});

test("form submission imports the exact preview with a trimmed name and refuses whitespace names", async () => {
  const f = await fixture();
  await pick(JSON.stringify(lighthouse));
  await until(() => !!container?.querySelector("form"));
  await rename("   ");
  expect(button("Create separate world").disabled).toBe(true);
  await act(async () =>
    container
      ?.querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect((await f.registry.list())._unsafeUnwrap()).toEqual([]);
  await rename("  Keeper's copy  ");
  await act(async () =>
    container
      ?.querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  await until(() => f.opened.length === 1);
  expect((await f.registry.list())._unsafeUnwrap()[0]?.name).toBe(
    "Keeper's copy",
  );
  const copy = (
    await openIndexedDbStorage({
      factory: f.factory,
      name: worldDatabaseName(f.opened[0] ?? ""),
      create: false,
    })
  )._unsafeUnwrap();
  const { snapshots: _, ...records } = lighthouse.records;
  expect((await copy.dump())._unsafeUnwrap()).toEqual({
    ...records,
    treeRecords: [],
  });
  copy.close();
  f.registry.close();
});

test("Escape cancels a preview without a write, and an unreadable replacement clears the old preview", async () => {
  const f = await fixture();
  await pick(JSON.stringify(lighthouse));
  await until(() => !!container?.querySelector("form"));
  const unreadable = new File([], "broken.json");
  unreadable.text = () => Promise.reject(Error("Not readable"));
  await pickFile(unreadable);
  expect(container?.querySelector("form")).toBeNull();
  expect(container?.querySelector("[role=alert]")?.textContent).toContain(
    "could not be read",
  );
  expect(document.activeElement).toBe(
    container?.querySelector("[role=alert]") ?? null,
  );
  await pick(JSON.stringify(lighthouse));
  await until(() => !!container?.querySelector("form"));
  await act(async () =>
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    ),
  );
  expect(f.backs()).toBe(1);
  expect(f.names).toEqual([]);
  expect((await f.registry.list())._unsafeUnwrap()).toEqual([]);
  f.registry.close();
});

test("cancelling an in-flight file read ignores its late result and allocates nothing", async () => {
  const f = await fixture();
  let finish!: (text: string) => void;
  const slow = new File([], "slow.json");
  slow.text = () =>
    new Promise((resolve) => {
      finish = resolve;
    });
  await pickFile(slow);
  expect(container?.textContent).toContain("Reading file");
  await act(async () => button("Back to Demiurge").click());
  await act(async () => finish(JSON.stringify(lighthouse)));
  expect(container?.querySelector("form")).toBeNull();
  expect(f.backs()).toBe(1);
  expect(f.names).toEqual([]);
  expect(f.opened).toEqual([]);
  expect((await f.registry.list())._unsafeUnwrap()).toEqual([]);
  f.registry.close();
});

test("Escape cancels a pending read even after the file button loses focus", async () => {
  const f = await fixture();
  const read = Promise.withResolvers<string>();
  const slow = new File([], "slow.json");
  slow.text = () => read.promise;
  await pickFile(slow);
  await act(async () =>
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    ),
  );
  await act(async () => read.resolve(JSON.stringify(lighthouse)));
  expect(f.backs()).toBe(1);
  expect(container?.querySelector("form")).toBeNull();
  expect(f.names).toEqual([]);
  f.registry.close();
});

test("creation is explicit, single-flight and cannot be cancelled after allocation starts", async () => {
  let complete!: () => void;
  let calls = 0;
  const f = await fixture((worlds) => ({
    ...worlds,
    async import(name, text) {
      calls++;
      await new Promise<void>((resolve) => {
        complete = resolve;
      });
      return worlds.import(name, text);
    },
  }));
  await pick(JSON.stringify(lighthouse));
  await until(() => !!container?.querySelector("form"));
  const escapeEvent = new KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
  });
  await act(async () => {
    const form = container?.querySelector("form");
    form?.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    form?.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    form?.dispatchEvent(escapeEvent);
  });
  expect(escapeEvent.defaultPrevented).toBe(false);
  expect(button("Cancel").disabled).toBe(true);
  expect(calls).toBe(1);
  expect(f.backs()).toBe(0);
  await act(async () => complete());
  await until(() => f.opened.length === 1);
  // Navigation is asynchronous. A second activation can still reach this page.
  expect(button("Cancel").disabled).toBe(true);
  await act(async () => {
    container
      ?.querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });
  expect(calls).toBe(1);
  expect(f.backs()).toBe(0);
  expect((await f.registry.list())._unsafeUnwrap()).toHaveLength(1);
  f.registry.close();
});

test("failed creation keeps the preview and name and explains recovery without navigating", async () => {
  const f = await fixture((worlds) => ({
    ...worlds,
    async import() {
      return err({
        kind: "world_unavailable",
        message: "World is open in another tab.",
      });
    },
  }));
  await pick(JSON.stringify(lighthouse));
  await until(() => !!container?.querySelector("form"));
  await rename("Kept name");
  await confirm();
  expect(container?.querySelector("[role=alert]")?.textContent).toContain(
    "recovery entry is in Worlds",
  );
  expect(
    container?.querySelector<HTMLInputElement>("#import-world-name")?.value,
  ).toBe("Kept name");
  expect(document.activeElement).toBe(
    container?.querySelector("[role=alert]") ?? null,
  );
  expect(f.opened).toEqual([]);
  f.registry.close();
});

test("empty and old files still require confirmation; invalid replacement files cannot import a stale preview", async () => {
  const f = await fixture();
  const empty = (await createMemoryStorage().dump())._unsafeUnwrap();
  for (const text of [
    serializeWorldFile(empty),
    JSON.stringify({
      ...lighthouse,
      version: 1,
      records: Object.fromEntries(
        Object.entries(lighthouse.records).filter(
          ([name]) => name !== "agentRecords" && name !== "talkRecords",
        ),
      ),
    }),
  ]) {
    await pick(text, ".json");
    await until(() => !!container?.querySelector("form"));
    expect(
      container?.querySelector<HTMLInputElement>("#import-world-name")?.value,
    ).toBe("Imported world");
    expect((await f.registry.list())._unsafeUnwrap()).toEqual([]);
  }
  for (const text of [
    "bad",
    JSON.stringify({ ...lighthouse, version: 99 }),
    JSON.stringify({
      ...lighthouse,
      records: { ...lighthouse.records, documents: [{ id: "broken" }] },
    }),
  ]) {
    await pick(text);
    expect(container?.querySelector("form")).toBeNull();
    expect(container?.querySelector("[role=alert]")).not.toBeNull();
    expect((await f.registry.list())._unsafeUnwrap()).toEqual([]);
  }
  expect(f.names).toEqual([]);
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
