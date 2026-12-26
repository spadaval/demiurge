import { afterEach, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { err, ok, okAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createAccount } from "~/account/account";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import { openWorldRegistry } from "~/storage/world-registry";
import { createFetchTransport } from "~/sync/transport";
import { chooseMenuItem, menuLabels, openMenu, press } from "~/test/rail";
import { createStorageConnection } from "~/workspace/connection";
import { createStore } from "~/workspace/store";
import { createWorkspace } from "~/workspace/workspace";
import { createAppUpdate } from "./app-update";
import { AppProviders } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppServices } from "./services";
import { SYNC_WORDS } from "./sync-words";
import { preventDeparture } from "./work-guards";
import { WorldChooser, WorldRecovery, WorldSwitcher } from "./world-chooser";
import {
  createWorldManagement,
  type ServerList,
  type ServerWorlds,
} from "./world-management";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
let container: HTMLElement | undefined;
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});
async function fixture(server?: Pick<ServerWorlds, "list" | "open">) {
  const factory = new IDBFactory();
  const registry = (await openWorldRegistry({ factory }))._unsafeUnwrap();
  const worlds = {
    ...createWorldManagement({
      registry,
      open: (options) => openIndexedDbStorage({ ...options, factory }),
      locks: {
        async request(_name, _options, callback) {
          await callback({});
        },
      },
    }),
    ...(server
      ? {
          server: {
            turnOn: async () => ok(undefined),
            turnOff: async () => ok(undefined),
            turning: createStore(new Map()),
            ...server,
          },
        }
      : {}),
  };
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

test("the world's name opens a menu of worlds, and Manage worlds a named dialog that gives focus back", async () => {
  const f = await fixture();
  const current = (await f.worlds.create("Harbor"))._unsafeUnwrap();
  (await f.worlds.create("Atoll"))._unsafeUnwrap();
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
  const trigger = document.querySelector<HTMLButtonElement>(".rail-world");
  expect(trigger?.textContent).toBe("Harbor");
  await act(async () => trigger?.click());
  await until(() => menuLabels().length > 0);
  expect(menuLabels().sort()).toEqual([
    "Atoll",
    "Harbor",
    "Manage worlds…",
    "New world…",
  ]);
  expect(
    [...document.querySelectorAll('.menu [aria-checked="true"]')].map(
      (item) => item.textContent,
    ),
  ).toEqual(["Harbor"]);
  await chooseMenuItem("Manage worlds…");
  const dialog = document.querySelector<HTMLDialogElement>(".world-dialog");
  expect(dialog?.open).toBe(true);
  expect(
    document.getElementById(dialog?.getAttribute("aria-labelledby") ?? "")
      ?.textContent,
  ).toBe("Worlds");
  await act(async () =>
    dialog?.dispatchEvent(
      new Event("cancel", { bubbles: false, cancelable: true }),
    ),
  );
  expect(document.querySelector(".world-dialog")).toBeNull();
  expect(document.activeElement).toBe(trigger);
  f.registry.close();
});

test("a world's name refused or half typed survives closing the chooser, and doesn't block its own save", async () => {
  const f = await fixture();
  const current = (await f.worlds.create("Harbor"))._unsafeUnwrap();
  const atoll = (await f.worlds.create("Atoll"))._unsafeUnwrap();
  const storage = createMemoryStorage();
  const workspace = createWorkspace({
    worldId: current.id,
    connection: createStorageConnection(storage, () => okAsync(storage)),
    tabStore: { getItem: () => null, setItem() {} },
    readOnly: false,
  });
  let refuse = true;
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
    worlds: {
      ...f.worlds,
      rename: async (id, name) =>
        refuse
          ? err({
              kind: "failure",
              operation: "save",
              message: "Refused",
              cause: null,
            })
          : f.worlds.rename(id, name),
    },
  });
  await act(async () =>
    root?.render(
      <AppProviders services={services}>
        <WorldSwitcher />
      </AppProviders>,
    ),
  );
  const open = async () => {
    await act(async () =>
      document.querySelector<HTMLButtonElement>(".rail-world")?.click(),
    );
    await until(() => menuLabels().length > 0);
    await chooseMenuItem("Manage worlds…");
    await until(() => !!document.querySelector(".world-open"));
  };
  const field = () =>
    document.querySelector<HTMLInputElement>(".world-dialog .inline-rename");
  await open();
  await openMenu(document, "Actions for Atoll");
  await chooseMenuItem("Rename");
  const input = field();
  if (!input) throw Error("No field");
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(input, "Haven");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await press(input, "Enter");
  await until(() => field()?.getAttribute("aria-invalid") === "true");
  await act(async () =>
    document
      .querySelector<HTMLButtonElement>('[aria-label="Close worlds"]')
      ?.click(),
  );
  expect(field()).toBeNull();
  expect(preventDeparture(services, "leaving this world")).toContain("names");
  await open();
  await until(() => field() !== null);
  expect(field()?.value).toBe("Haven");
  refuse = false;
  await press(field() as HTMLInputElement, "Enter");
  await until(() => field() === null);
  expect(
    (await f.registry.list())._unsafeUnwrap().find((w) => w.id === atoll.id)
      ?.name,
  ).toBe("Haven");
  expect(preventDeparture(services, "leaving this world")).toBeNull();
  f.registry.close();
});

test("removal explains recovery, allows cancellation, and restores the same world", async () => {
  const f = await fixture();
  const row = (await f.worlds.create("Harbor"))._unsafeUnwrap();
  await act(async () => root?.render(<WorldChooser worlds={f.worlds} />));
  await until(() => !!container?.querySelector(".world-open"));
  const askToRemove = async () => {
    await openMenu(document, "Actions for Harbor");
    await chooseMenuItem("Remove…");
  };
  await askToRemove();
  expect(container?.textContent).toContain("Its writing and worldlines stay");
  await act(async () => button("Cancel").click());
  expect(container?.textContent).not.toContain("Remove world");
  expect(document.activeElement?.getAttribute("aria-label")).toBe(
    "Actions for Harbor",
  );
  await askToRemove();
  await act(async () => button("Remove world").click());
  await until(
    () => !!container?.querySelector('[aria-label="Removed worlds"]'),
  );
  expect(container?.querySelector(".world-open")).toBeNull();
  await act(async () => button("Restore").click());
  await until(() => !!container?.querySelector(".world-open"));
  expect((await f.registry.list())._unsafeUnwrap()[0]).toMatchObject({
    id: row.id,
    name: "Harbor",
    state: "active",
  });
  f.registry.close();
});

test("a world is renamed in its row, and a refusal stays there with what was typed", async () => {
  const f = await fixture();
  (await f.worlds.create("Harbor"))._unsafeUnwrap();
  let refuse = true;
  const worlds = {
    ...f.worlds,
    rename: async (
      id: string,
      name: string,
    ): ReturnType<typeof f.worlds.rename> =>
      refuse
        ? err({
            kind: "failure",
            operation: "save",
            message: "Refused",
            cause: null,
          })
        : f.worlds.rename(id, name),
  };
  await act(async () => root?.render(<WorldChooser worlds={worlds} />));
  await until(() => !!container?.querySelector(".world-open"));
  await openMenu(document, "Actions for Harbor");
  await chooseMenuItem("Rename");
  const field = () =>
    container?.querySelector<HTMLInputElement>(".inline-rename") ?? null;
  const input = field();
  if (!input) throw Error("No field");
  expect(document.activeElement).toBe(input);
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(input, "Haven");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await press(input, "Enter");
  await until(() => field()?.getAttribute("aria-invalid") === "true");
  expect(field()?.value).toBe("Haven");
  refuse = false;
  await press(input, "Enter");
  await until(() => field() === null);
  expect((await f.registry.list())._unsafeUnwrap()[0]?.name).toBe("Haven");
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
  expect(button("Create").disabled).toBe(true); // the required name is empty
  expect(button("import it").disabled).toBe(false);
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
  expect(input.getAttribute("aria-label")).toBe("Name of the new world");
  const setter = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(input),
    "value",
  )?.set;
  await act(async () => {
    setter?.call(input, "A second sky");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(button("Create").disabled).toBe(false);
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
  expect(button("Create").disabled).toBe(true);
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
  await until(() => !!container?.querySelector("[aria-haspopup]"));
  await openMenu(document, "Actions for Interrupted");
  await chooseMenuItem("Remove…");
  await act(async () => button("Remove world").click());
  await until(
    () => !!container?.querySelector('[aria-label="Restore Interrupted"]'),
  );
  await act(async () => button("Restore").click());
  await until(
    () => !!container?.querySelector('[aria-label="Recover Interrupted"]'),
  );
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
  await act(async () => button("import it").click());
  expect(button("Other").disabled).toBe(true);
  expect(button("import it").disabled).toBe(true);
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

test("a world only on the server is a row of the one list, and opens with one choice", async () => {
  let list: ServerList = { kind: "unavailable" };
  const calls: string[] = [];
  let answer: (made: Awaited<ReturnType<ServerWorlds["open"]>>) => void =
    () => {};
  const f = await fixture({
    list: async () => list,
    open: ({ name }) => {
      calls.push(name);
      return new Promise((resolve) => {
        answer = resolve;
      });
    },
  });
  const harbor = (await f.worlds.create("Harbor"))._unsafeUnwrap();
  const went: string[] = [];
  const show = async () => {
    await act(async () =>
      root?.render(
        <WorldChooser
          worlds={f.worlds}
          navigate={(href) => void went.push(href)}
        />,
      ),
    );
    await act(async () => void window.dispatchEvent(new Event("focus")));
  };
  const rows = () => [
    ...(container?.querySelectorAll('[aria-label="Worlds"] > li') ?? []),
  ];
  const lighthouse = () =>
    rows().find((row) => row.textContent?.includes("Lighthouse"));
  await show();
  await until(() => rows().length === 1);
  list = {
    kind: "worlds",
    worlds: [{ world: "s1", name: "Lighthouse" }] as never,
  };
  await show();
  await until(() => rows().length === 2);
  expect(container?.querySelectorAll(".world-list")).toHaveLength(1);
  expect(container?.querySelectorAll("h2")).toHaveLength(0);
  expect(lighthouse()?.textContent).toContain(SYNC_WORDS.onlyThere);
  // Nothing here to rename or remove yet.
  expect(lighthouse()?.querySelectorAll("button")).toHaveLength(1);

  const choose = () =>
    act(async () => lighthouse()?.querySelector("button")?.click());
  await choose();
  expect(lighthouse()?.textContent).toContain(SYNC_WORDS.opening);
  await act(async () =>
    answer(err({ kind: "world_unavailable", message: "It was refused." })),
  );
  await until(() => lighthouse()?.textContent?.includes("refused") === true);
  expect(went).toEqual([]);

  await until(() => lighthouse()?.querySelector("button")?.disabled === false);
  await choose();
  expect(lighthouse()?.textContent).not.toContain("refused");
  await act(async () => answer(ok(harbor)));
  await until(() => went.length === 1);
  expect(went[0]).toContain(harbor.id);
  expect(calls).toEqual(["Lighthouse", "Lighthouse"]);

  list = { kind: "problem", message: "It broke." };
  await show();
  await until(
    () => container?.textContent?.includes(SYNC_WORDS.unlisted) === true,
  );
  expect(rows().map((row) => row.textContent)).toEqual(["Harbor"]);
});

test.each([
  ["Access in front of no API", () => new Response(null, { status: 302 })],
  ["a refusal as signed out", () => new Response("", { status: 401 })],
  ["a refusal", () => Response.json({ error: "no" }, { status: 403 })],
  ["a broken server", () => new Response("oops", { status: 502 })],
  ["an API not set up", () => Response.json({ error: "x" }, { status: 503 })],
  ["a stray JSON body", () => Response.json({ hello: "world" })],
] as const)("the chooser shows nothing of a server after %s", async (_, answer) => {
  const asked: string[] = [];
  const fetch = async (url: string) => {
    asked.push(url);
    return answer();
  };
  const base = await fixture();
  const { server } = createWorldManagement({
    registry: base.registry,
    server: {
      transport: createFetchTransport({ fetch }),
      account: createAccount({
        fetch,
        here: () => "https://app.test/",
        go: () => undefined,
        save: async () => undefined,
      }),
    },
  });
  if (!server) throw new Error("no server");
  let listed: ServerList | undefined;
  const worlds = {
    ...base.worlds,
    server: {
      ...server,
      list: async () => {
        listed = await server.list();
        return listed;
      },
    },
  };
  await act(async () => root?.render(<WorldChooser worlds={worlds} />));
  await until(() => listed !== undefined);
  expect(listed).toEqual({ kind: "unavailable" });
  expect(container?.textContent).not.toMatch(/server|sign in/i);
  expect(asked).toEqual(["/api/account"]);
});
