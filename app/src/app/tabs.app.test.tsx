/**
 * The tab strip rendered (DESIGN.md, Tabs): previews, opening a link in a new
 * tab, reordering, and layouts saved when there were panes.
 */
import { afterEach, expect, test } from "bun:test";
import {
  createMemoryHistory,
  type RouterHistory,
  RouterProvider,
} from "@tanstack/react-router";
import { errAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { createStorageConnection } from "~/workspace/connection";
import { type KeyValueStore, SCRATCHPAD_TAB } from "~/workspace/tabs";
import { createWorkspace, type Workspace } from "~/workspace/workspace";
import { AppProviders } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let container: HTMLElement | undefined;
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

const keyValue = (): KeyValueStore => {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
};

const paragraph = (id: string, text: string) => ({
  type: "p",
  id,
  children: [{ text }],
});

async function storageWithDocuments() {
  const storage = createMemoryStorage();
  for (const [id, title, text] of [
    ["doc1", "The Mill", "The wheel turned."],
    ["doc2", "The Ford", "The river rose."],
  ] as const) {
    (
      await storage.documents.save({
        id,
        title,
        content: [paragraph(`${id}-p`, text)],
        updatedAt: 1,
      })
    )._unsafeUnwrap();
  }
  return storage;
}

async function open(storage: StorageAdapter, tabStore: KeyValueStore) {
  const workspace = createWorkspace({
    worldId: "w1",
    connection: createStorageConnection(storage, () =>
      errAsync({
        kind: "failure",
        operation: "open",
        message: "no reopen",
        cause: null,
      }),
    ),
    tabStore,
    readOnly: false,
    saveDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  return workspace;
}

async function until(condition: () => boolean, what = "condition") {
  for (let i = 0; i < 200 && !condition(); i++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  }
  if (!condition()) throw new Error(`timed out waiting for ${what}`);
}

async function render(
  workspace: Workspace,
  path: string,
  settings: KeyValueStore = keyValue(),
) {
  const services = await createAppServices({
    workspace,
    keyValue: settings,
    layerSource: createLayerSource(),
    environment: {
      role: "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: null,
    },
  });
  const history: RouterHistory = createMemoryHistory({
    initialEntries: [path],
  });
  const router = createAppRouter(workspace, history);
  act(() => root?.unmount());
  container?.remove();
  container = document.createElement("div");
  document.body.append(container);
  const target = createRoot(container);
  root = target;
  await act(async () => {
    target.render(
      <AppProviders services={services}>
        <RouterProvider router={router} />
      </AppProviders>,
    );
  });
  if (path.startsWith("/doc/")) {
    await until(() => container?.querySelector(".prose") !== null, "the prose");
  }
  return { view: container, router, services };
}

const tabsOf = (view: HTMLElement) =>
  [...view.querySelectorAll(".tab-title")].map((t) => t.textContent);
/** Sets a field's value the way React notices, without blurring it. */
async function type(field: HTMLInputElement | null | undefined, value: string) {
  if (!field) throw new Error("no field");
  const setter = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(field),
    "value",
  )?.set;
  await act(async () => {
    setter?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const pointerDown = (element: Element) =>
  act(async () => {
    element.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  });

test("browsing replaces a preview, double-click keeps it, and typing keeps the next one", async () => {
  const workspace = await open(await storageWithDocuments(), keyValue());
  const { view, router } = await render(workspace, "/doc/doc1");
  const preview = () =>
    view.querySelector<HTMLAnchorElement>(".tab[data-preview] a");
  expect(preview()?.textContent).toBe("The Mill");
  await act(async () => preview()?.click());
  expect(preview()?.textContent).toBe("The Mill");
  await act(() =>
    router.navigate({ to: "/doc/$documentId", params: { documentId: "doc2" } }),
  );
  await until(() => preview()?.textContent === "The Ford");
  expect(tabsOf(view)).toEqual(["The Ford"]);
  expect(workspace.session("doc1")).toBeUndefined();
  await act(async () => {
    preview()?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  });
  expect(preview()).toBeNull();
  await act(() =>
    router.navigate({ to: "/doc/$documentId", params: { documentId: "doc1" } }),
  );
  await until(
    () =>
      view.querySelector<HTMLInputElement>(".title-field")?.value ===
      "The Mill",
  );
  expect(tabsOf(view)).toEqual(["The Ford", "The Mill"]);
  expect(preview()?.textContent).toBe("The Mill");
  await type(
    view.querySelector<HTMLInputElement>(".title-field"),
    "The Old Mill",
  );
  expect(preview()).toBeNull();
  await act(async () =>
    view.querySelector<HTMLElement>('.rail a[href="/overview"]')?.click(),
  );
  await until(() => preview()?.textContent === "World home");
  expect(tabsOf(view)).toHaveLength(3);
});

test("following Overview actions and in-page links reuses the preview", async () => {
  const workspace = await open(await storageWithDocuments(), keyValue());
  const { view, router } = await render(workspace, "/overview");
  const settings = view.querySelector<HTMLButtonElement>(
    ".page .home-model button",
  );
  if (!settings) throw Error("Missing Settings action");
  await pointerDown(settings);
  await act(async () => settings.click());
  await until(() => router.state.location.pathname === "/settings");
  // Settings opens over the page, whose tab stays as it was.
  expect(tabsOf(view)).toEqual(["World home"]);

  await act(() => router.navigate({ to: "/overview" }));
  const inPage = () =>
    view.querySelector<HTMLAnchorElement>('.page a[href^="/doc/"]');
  await until(() => inPage() !== null);
  const link = inPage();
  if (!link) throw Error("Missing link to a document");
  await pointerDown(link);
  await act(async () => {
    link.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    link.click();
  });
  await until(() => router.state.location.pathname.startsWith("/doc/"));
  expect(tabsOf(view)).toHaveLength(1);
  expect(tabsOf(view)).not.toEqual(["World home"]);
  expect(view.querySelector(".tab[data-preview]")).not.toBeNull();
});

test("scrolling, shortcuts and clicking empty space leave a preview temporary", async () => {
  const workspace = await open(await storageWithDocuments(), keyValue());
  const { view } = await render(workspace, "/doc/doc1");
  const page = view.querySelector<HTMLElement>(".page");
  const prose = view.querySelector<HTMLElement>(".prose");
  if (!page || !prose) throw Error("Missing page");
  for (const init of [
    { key: "PageDown" },
    { key: "ArrowUp" },
    { key: "Escape" },
    { key: "b", metaKey: true },
    { key: "c", ctrlKey: true },
  ]) {
    await act(async () => {
      prose.dispatchEvent(
        new KeyboardEvent("keydown", {
          ...init,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(workspace.tabs.get().preview).toBe("doc1");
  }
  await pointerDown(page);
  await act(async () => page.click());
  expect(workspace.tabs.get().preview).toBe("doc1");
  await act(async () =>
    view.querySelector<HTMLButtonElement>(".layers-button")?.click(),
  );
  expect(workspace.tabs.get().preview).toBeUndefined();
});

/** A click as the browser sends it; returns whether the app took it. */
async function click(link: Element | null, init: MouseEventInit) {
  if (!link) throw Error("Missing link");
  const event = new MouseEvent(init.button === 1 ? "auxclick" : "click", {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  await act(async () => {
    link.dispatchEvent(event);
  });
  return event.defaultPrevented;
}

test("Ctrl-click, ⌘-click and middle click open a link in a new tab and leave the page", async () => {
  const workspace = await open(await storageWithDocuments(), keyValue());
  const { view, router } = await render(workspace, "/doc/doc1");
  const prose = view.querySelector(".prose");
  const clicks = [
    ["/trash", { ctrlKey: true }],
    ["/overview", { metaKey: true }],
    ["/scratchpad", { button: 1 }],
  ] as const;
  for (const [href, init] of clicks) {
    const link = view.querySelector(`.rail a[href="${href}"]`);
    // Left to the browser, it would open a second copy of the app.
    expect(await click(link, init)).toBe(true);
  }
  expect(workspace.tabs.get()).toEqual({
    open: ["doc1", SCRATCHPAD_TAB, "sheet:overview", "sheet:trash"],
    active: "doc1",
    preview: "doc1",
  });
  expect(router.state.location.pathname).toBe("/doc/doc1");
  expect(view.querySelector(".prose") === prose).toBe(true);
});

test("Ctrl-click on a tab leaves the strip alone, and a middle click closes the tab", async () => {
  const workspace = await open(await storageWithDocuments(), keyValue());
  const { view } = await render(workspace, "/doc/doc1");
  await act(async () =>
    workspace.commands.showTab("doc2", { background: true }),
  );
  const tab = () => view.querySelector('.tab a[href="/doc/doc2"]');
  expect(await click(tab(), { ctrlKey: true })).toBe(true);
  expect(workspace.tabs.get().active).toBe("doc1");
  expect(await click(tab(), { button: 1 })).toBe(true);
  await until(() => tab() === null, "the close");
  expect(workspace.tabs.get().active).toBe("doc1");
});

test("a new tab from the home page of a world with none open stays on the home page", async () => {
  const workspace = await open(await storageWithDocuments(), keyValue());
  const { view, router } = await render(workspace, "/");
  await click(view.querySelector('.rail a[href="/trash"]'), { ctrlKey: true });
  await until(() => router.state.location.pathname === "/overview");
  expect(workspace.tabs.get()).toEqual({
    open: ["sheet:overview", "sheet:trash"],
    active: "sheet:overview",
  });
});

test("a link to somewhere else is left to the browser", async () => {
  const workspace = await open(await storageWithDocuments(), keyValue());
  const { view } = await render(workspace, "/doc/doc1");
  const link = document.createElement("a");
  link.href = "https://example.com/#/doc/doc2";
  link.target = "_blank";
  view.querySelector(".page")?.append(link);
  expect(await click(link, { ctrlKey: true })).toBe(false);
  expect(workspace.tabs.get().open).toEqual(["doc1"]);
  link.remove();
});

test("a layout saved with two panes shows as one page with every tab", async () => {
  const tabStore = keyValue();
  tabStore.setItem(
    "worldcrafter:w1:tabs",
    JSON.stringify({
      panes: [
        { id: "p1", open: ["doc1"], active: "doc1", size: 0.5 },
        {
          id: "p2",
          open: ["doc1", "sheet:trash", "doc2"],
          active: "doc2",
          size: 0.5,
        },
      ],
      activePaneId: "p2",
      open: ["doc1", "sheet:trash", "doc2"],
      active: "doc2",
    }),
  );
  const workspace = await open(await storageWithDocuments(), tabStore);
  const { view, router } = await render(workspace, "/");
  await until(
    () => view.querySelector(".prose")?.textContent === "The river rose.",
    "what the focused pane showed",
  );
  expect(router.state.location.pathname).toBe("/doc/doc2");
  expect(view.querySelectorAll(".page")).toHaveLength(1);
  expect(tabsOf(view)).toEqual(["The Mill", "Trash", "The Ford"]);
});

const SAVED_PROFILE = {
  name: "Demo model",
  kind: "generic",
  baseUrl: "http://localhost:9/v1",
  apiKey: "key",
  model: "demo",
  sampler: { temperature: 0.8 },
};

test("a provider's unsaved key belongs to the server it was typed for", async () => {
  const settings = keyValue();
  settings.setItem(
    "worldcrafter:w1:backend-profile",
    JSON.stringify(SAVED_PROFILE),
  );
  const workspace = await open(await storageWithDocuments(), keyValue());
  const { view, services } = await render(workspace, "/model", settings);
  await until(() => view.querySelector("form.model-role") !== null, "settings");
  const field = (label: string) => {
    const labelled = [
      ...view.querySelectorAll<HTMLLabelElement>("dialog label[for]"),
    ].find((l) => l.textContent === label);
    return view.querySelector<HTMLInputElement>(`[id="${labelled?.htmlFor}"]`);
  };
  await act(async () =>
    view.querySelector<HTMLButtonElement>(".provider-list button")?.click(),
  );
  await type(field("API key"), "draft-for-first-server");
  // Another tab's change can move the saved server under the draft.
  const providers = services.models.providers;
  const catalog = providers.get();
  await act(async () => {
    providers
      .save({
        ...catalog,
        providers: catalog.providers.map(({ apiKey: _, ...p }) => ({
          ...p,
          baseUrl: "https://another.example/v1",
        })),
      })
      ._unsafeUnwrap();
  });
  expect(field("Base URL")?.value).toBe("https://another.example/v1");
  expect(field("API key")?.value).toBe("");
  await act(async () =>
    view
      .querySelector<HTMLButtonElement>(".provider-page button[type=submit]")
      ?.click(),
  );
  expect(services.generation.profile.get()?.apiKey).toBeUndefined();
});

async function dragTab(source: HTMLElement, target: HTMLElement) {
  const dataTransfer = new DataTransfer();
  for (const kind of ["dragstart", "dragover", "drop", "dragend"]) {
    const node = kind === "dragstart" || kind === "dragend" ? source : target;
    const e = new MouseEvent(kind, { bubbles: true, cancelable: true });
    Object.defineProperty(e, "dataTransfer", { value: dataTransfer });
    await act(async () => {
      node.dispatchEvent(e);
    });
  }
}

test("dragging a tab reorders the strip and keeps what is typed to the co-author", async () => {
  const workspace = await open(await storageWithDocuments(), keyValue());
  // Without a model there is no message box to type in.
  const settings = keyValue();
  settings.setItem(
    "worldcrafter:w1:backend-profile",
    JSON.stringify(SAVED_PROFILE),
  );
  const { view, services } = await render(workspace, "/doc/doc1", settings);
  await act(async () => workspace.commands.keepTab("doc1"));
  const id = services.coAuthor.state.get().fresh;
  await act(async () => {
    services.coAuthor.begin();
    services.talk.setUnsent(id, { text: "Keep this message" });
    workspace.commands.showTab("doc2");
  });
  await until(() => view.querySelector(".composer textarea") !== null);
  const source = view.querySelector<HTMLElement>('.tab a[href="/doc/doc1"]');
  const strip = view.querySelector<HTMLElement>(".tab-strip");
  if (!source || !strip) throw Error("No drag endpoints");
  await dragTab(source, strip);
  expect(workspace.tabs.get()).toMatchObject({
    open: ["doc2", "doc1"],
    active: "doc2",
  });
  expect(services.talk.drafts.get().has(id)).toBe(true);
  expect(
    view.querySelector<HTMLTextAreaElement>(".composer textarea")?.value,
  ).toBe("Keep this message");
});

test("Overview gets a selection marker after navigation", async () => {
  const workspace = await open(await storageWithDocuments(), keyValue());
  const { view, router } = await render(workspace, "/doc/doc1");
  await act(async () =>
    view.querySelector<HTMLElement>('.rail a[href="/overview"]')?.click(),
  );
  await until(() => router.state.location.pathname === "/overview");
  const link = view.querySelector('.rail a[href="/overview"]');
  expect(link?.getAttribute("aria-current")).toBe("page");
});

test("Settings opens over the page without moving its tabs", async () => {
  const workspace = await open(await storageWithDocuments(), keyValue());
  const { view, router } = await render(workspace, "/doc/doc1");
  const before = workspace.tabs.get();
  await act(() =>
    router.navigate({ to: "/settings", search: { section: "worlds" } }),
  );
  const file = () => view.querySelector<HTMLElement>('[data-section="worlds"]');
  await until(() => file()?.hidden === false);
  expect(workspace.tabs.get()).toBe(before);
  await act(async () => router.history.back());
  await until(() => router.state.location.pathname === "/doc/doc1");
  expect(file()).toBeNull();
  expect(workspace.tabs.get()).toBe(before);
});
