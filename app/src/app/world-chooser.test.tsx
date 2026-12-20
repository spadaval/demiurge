import { afterEach, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { okAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import { openWorldRegistry } from "~/storage/world-registry";
import { createStorageConnection } from "~/workspace/connection";
import { createWorkspace } from "~/workspace/workspace";
import { createAppUpdate } from "./app-update";
import { AppProviders } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppServices } from "./services";
import { WorldChooser, WorldRecovery, WorldSwitcher } from "./world-chooser";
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
  const worlds = createWorldManagement({
    registry,
    open: (options) => openIndexedDbStorage({ ...options, factory }),
    locks: {
      async request(_name, _options, callback) {
        await callback({});
      },
    },
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  return { registry, worlds };
}
async function until(check: () => boolean) {
  for (let i = 0; i < 100 && !check(); i++)
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  expect(check()).toBe(true);
}
function button(text: string) {
  const found = [
    ...document.querySelectorAll<HTMLButtonElement>("button"),
  ].find((b) => b.textContent?.trim() === text);
  if (!found) throw Error(`Missing button ${text}`);
  return found;
}

test("switcher opens a named modal, Escape closes it and returns keyboard focus", async () => {
  const f = await fixture();
  const current = (await f.worlds.create("Harbor"))._unsafeUnwrap();
  const storage = createMemoryStorage();
  const workspace = createWorkspace({
    worldId: current.id,
    connection: createStorageConnection(storage, () => okAsync(storage)),
    tabStore: { getItem: () => null, setItem() {} },
    readOnly: false,
  });
  const services = await createAppServices({
    workspace,
    keyValue: { getItem: () => null, setItem() {} },
    layerSource: createLayerSource(),
    environment: {
      role: "writer",
      storage: "indexeddb",
      persistence: "granted",
      worldName: "Harbor",
    },
    worlds: f.worlds,
  });
  await act(async () =>
    root?.render(
      <AppProviders services={services}>
        <WorldSwitcher />
      </AppProviders>,
    ),
  );
  const trigger = document.querySelector<HTMLButtonElement>(".world-switch");
  await act(async () => trigger?.click());
  const dialog = document.querySelector<HTMLDialogElement>(".world-dialog");
  expect(dialog?.open).toBe(true);
  expect(
    document.getElementById(dialog?.getAttribute("aria-labelledby") ?? "")
      ?.textContent,
  ).toBe("Your worlds");
  await act(async () =>
    dialog?.dispatchEvent(
      new Event("cancel", { bubbles: false, cancelable: true }),
    ),
  );
  expect(document.querySelector(".world-dialog")).toBeNull();
  expect(document.activeElement).toBe(trigger);
  f.registry.close();
});

test("removal explains recovery, allows cancellation, and restores the same world", async () => {
  const f = await fixture();
  const row = (await f.worlds.create("Harbor"))._unsafeUnwrap();
  await act(async () => root?.render(<WorldChooser worlds={f.worlds} />));
  await until(() => !!container?.querySelector(".world-open"));
  await act(async () => button("Remove Harbor").click());
  expect(container?.textContent).toContain("All writing and versions stay");
  await act(async () => button("Keep world").click());
  expect(container?.textContent).not.toContain("Remove world");
  await act(async () => button("Remove Harbor").click());
  await act(async () => button("Remove world").click());
  await until(() => !!container?.querySelector(".world-recovery"));
  expect(container?.querySelector(".world-open")).toBeNull();
  await act(async () => button("Restore Harbor").click());
  await until(() => !!container?.querySelector(".world-open"));
  expect((await f.registry.list())._unsafeUnwrap()[0]).toMatchObject({
    id: row.id,
    name: "Harbor",
    state: "active",
  });
  f.registry.close();
});

test("an unfinished title blocks selecting another world without unmounting the chooser", async () => {
  const f = await fixture();
  const row = (await f.worlds.create("Other"))._unsafeUnwrap();
  const guard = createAppUpdate({ pageBuild: null, serviceWorker: null });
  guard.addGuard(() => "Finish the title first.");
  const navigated: string[] = [];
  await act(async () =>
    root?.render(
      <WorldChooser
        worlds={f.worlds}
        guard={guard}
        navigate={(href) => navigated.push(href)}
      />,
    ),
  );
  await until(() => !!container?.querySelector(".world-open"));
  await act(async () => button("Other").click());
  expect(container?.querySelector("[role=alert]")?.textContent).toContain(
    "Finish the title",
  );
  await until(
    () =>
      container?.querySelector(".world-chooser")?.getAttribute("aria-busy") ===
      "false",
  );
  expect(navigated).toEqual([]);
  expect((await f.registry.lastSelected())._unsafeUnwrap()).toBeNull();
  expect((await f.registry.list())._unsafeUnwrap()[0]?.id).toBe(row.id);
  f.registry.close();
});

test("unavailable registry remains an actionable error without opening a world", async () => {
  const f = await fixture();
  f.registry.close();
  await act(async () => root?.render(<WorldChooser worlds={f.worlds} />));
  await until(() => !!container?.querySelector("[role=alert]"));
  expect(container?.querySelector("[role=alert]")?.textContent).toBeTruthy();
  expect(button("Create world").disabled).toBe(true); // the required name is empty
  expect(button("Import JSON…").disabled).toBe(false);
});

test("the labelled new-world form creates a named identity and navigates to its own tabs", async () => {
  const f = await fixture();
  const navigated: string[] = [];
  await act(async () =>
    root?.render(
      <WorldChooser
        worlds={f.worlds}
        navigate={(href) => navigated.push(href)}
      />,
    ),
  );
  await until(() => !!container?.querySelector(".world-create input"));
  const input = container?.querySelector<HTMLInputElement>(
    ".world-create input",
  );
  if (!input) throw Error("missing new-world name");
  expect(
    container?.querySelector(`label[for="${input.id}"]`)?.textContent,
  ).toBe("A new world");
  const setter = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(input),
    "value",
  )?.set;
  await act(async () => {
    setter?.call(input, "A second sky");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(button("Create world").disabled).toBe(false);
  await act(async () =>
    container?.querySelector<HTMLFormElement>(".world-create")?.requestSubmit(),
  );
  await until(() => navigated.length === 1);
  await until(
    () =>
      container?.querySelector(".world-chooser")?.getAttribute("aria-busy") ===
      "false",
  );
  // A second click while navigation is pending cannot create another copy.
  expect(button("Create world").disabled).toBe(true);
  expect(input.value).toBe("");
  const row = (await f.registry.list())._unsafeUnwrap()[0];
  expect(row).toMatchObject({ name: "A second sky", state: "active" });
  expect(new URL(navigated[0] ?? "").searchParams.get("world")).toBe(
    row?.id ?? "",
  );
  expect(new URL(navigated[0] ?? "").hash).toBe("");
  f.registry.close();
});

test("an unfinished import can be removed and restored without opening missing storage", async () => {
  const f = await fixture();
  const row = (
    await f.registry.allocate("Interrupted", "import")
  )._unsafeUnwrap();
  await act(async () => root?.render(<WorldChooser worlds={f.worlds} />));
  await until(() => !!container?.querySelector(".world-remove"));
  await act(async () => button("Remove Interrupted").click());
  await act(async () => button("Remove world").click());
  await until(() => !!container?.textContent?.includes("Restore Interrupted"));
  await act(async () => button("Restore Interrupted").click());
  await until(() => !!container?.textContent?.includes("Recover Interrupted"));
  expect((await f.registry.list())._unsafeUnwrap()).toEqual([row]);
  f.registry.close();
});

test("import waits for the departure flush and refuses competing chooser actions", async () => {
  const f = await fixture();
  (await f.worlds.create("Other"))._unsafeUnwrap();
  const guard = createAppUpdate({ pageBuild: null, serviceWorker: null });
  const flush = Promise.withResolvers<void>();
  guard.setPersistence({
    flush: () => flush.promise,
    hasUnsavedChanges: () => true,
  });
  const navigated: string[] = [];
  await act(async () =>
    root?.render(
      <WorldChooser
        worlds={f.worlds}
        guard={guard}
        navigate={(href) => navigated.push(href)}
      />,
    ),
  );
  await until(() => !!container?.querySelector(".world-open"));
  await act(async () => button("Import JSON…").click());
  expect(button("Other").disabled).toBe(true);
  expect(button("Import JSON…").disabled).toBe(true);
  await act(async () => flush.resolve());
  await until(() => !button("Other").disabled);
  expect(document.activeElement).toBe(document.querySelector("[role=alert]"));
  expect(container?.querySelector("[role=alert]")?.textContent).toContain(
    "could not be saved",
  );
  expect(navigated).toEqual([]);
  f.registry.close();
});

test("retrying recovery after lock denial shows one current error and opens no storage", async () => {
  const f = await fixture();
  (await f.worlds.create("Harbor"))._unsafeUnwrap();
  let opened = false;
  const worlds = createWorldManagement({
    registry: f.registry,
    locks: {
      async request() {
        throw new Error("Denied");
      },
    },
    open: () => {
      opened = true;
      return okAsync(createMemoryStorage());
    },
  });
  await act(async () =>
    root?.render(<WorldRecovery worlds={worlds} problem="Initial failure" />),
  );
  await until(() => !!container?.querySelector(".world-open"));
  expect(container?.textContent).toContain("Initial failure");
  await act(async () => button("Harbor").click());
  await until(
    () =>
      container?.querySelector(".world-chooser")?.getAttribute("aria-busy") ===
      "false",
  );
  expect(opened).toBe(false);
  expect(container?.querySelectorAll("[role=alert]")).toHaveLength(1);
  expect(container?.textContent).not.toContain("Initial failure");
  expect(container?.textContent).toContain("couldn’t check");
  expect((await f.registry.lastSelected())._unsafeUnwrap()).toBeNull();
  f.registry.close();
});
