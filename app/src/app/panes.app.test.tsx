/**
 * The split-pane shell (DESIGN.md, Panes) rendered: Open to the side, focus,
 * one session for a document in two panes, resizing, closing a pane,
 * reload, and merging when the panes don't fit.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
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
import { type KeyValueStore, mergePanes } from "~/workspace/tabs";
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
/** The main area's width, as layout would give it. */
let mainWidth = 1600;
const realRect = HTMLElement.prototype.getBoundingClientRect;

beforeEach(() => {
  mainWidth = 1600;
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const rect = realRect.call(this);
    if (!this.classList.contains("panes")) return rect;
    return { ...rect.toJSON(), width: mainWidth, right: mainWidth } as DOMRect;
  };
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  HTMLElement.prototype.getBoundingClientRect = realRect;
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

const panes = (view: HTMLElement) => [
  ...view.querySelectorAll<HTMLElement>(".panes > .pane"),
];
const tabsOf = (pane: HTMLElement | undefined) =>
  [...(pane?.querySelectorAll(".tab-title") ?? [])].map((t) => t.textContent);
const splitButton = (pane: HTMLElement | undefined) =>
  pane?.querySelector<HTMLButtonElement>(".split-right") ?? null;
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
  expect(tabsOf(panes(view)[0])).toEqual(["The Ford"]);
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
  expect(tabsOf(panes(view)[0])).toEqual(["The Ford", "The Mill"]);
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
  expect(tabsOf(panes(view)[0])).toHaveLength(3);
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
  expect(tabsOf(panes(view)[0])).toEqual(["Settings"]);

  await act(() =>
    router.navigate({ to: "/topic/$topicId", params: { topicId: "gone" } }),
  );
  await until(() => view.querySelector('.page a[href="/talk"]') !== null);
  const link = view.querySelector<HTMLAnchorElement>('.page a[href="/talk"]');
  if (!link) throw Error("Missing link to Discussions");
  await pointerDown(link);
  await act(async () => {
    link.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    link.click();
  });
  await until(() => router.state.location.pathname === "/talk");
  expect(tabsOf(panes(view)[0])).toEqual(["Discussions"]);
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
    expect(workspace.tabs.get().panes[0]?.preview).toBe("doc1");
  }
  await pointerDown(page);
  await act(async () => page.click());
  expect(workspace.tabs.get().panes[0]?.preview).toBe("doc1");
  await act(async () =>
    view.querySelector<HTMLButtonElement>(".layers-button")?.click(),
  );
  expect(workspace.tabs.get().panes[0]?.preview).toBeUndefined();
});

test("a merged strip keeps previews from either pane by keyboard or page interaction", async () => {
  mainWidth = 800;
  const workspace = await open(await storageWithDocuments(), keyValue());
  workspace.commands.showTab("doc1");
  workspace.commands.openToSide("doc2", { canSplit: true });
  const { view } = await render(workspace, "/doc/doc2");
  expect(panes(view)).toHaveLength(1);
  expect(view.querySelectorAll(".tab[data-preview]")).toHaveLength(2);
  const link = view.querySelector<HTMLAnchorElement>(".tab[data-current] a");
  if (!link) throw Error("Missing active link");
  await act(async () => {
    link.focus();
    link.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
  });
  expect(workspace.tabs.get().panes.map((p) => p.preview)).toEqual([
    "doc1",
    undefined,
  ]);
  const inactive = view.querySelector<HTMLAnchorElement>(
    ".tab[data-preview] a",
  );
  if (!inactive) throw Error("Missing inactive preview");
  await act(async () => {
    inactive.focus();
    inactive.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    inactive.click();
  });
  expect(view.querySelector(".tab[data-current][data-preview]")).not.toBeNull();
  await until(
    () => view.querySelector(".prose")?.textContent === "The wheel turned.",
  );
  const prose = view.querySelector(".prose");
  if (!prose) throw Error("Missing prose");
  await pointerDown(prose);
  expect(view.querySelector(".tab[data-preview]")).toBeNull();
});

test("Open to the side opens the sheet again beside it; one pane edits, the other mirrors the one session", async () => {
  const workspace = await open(await storageWithDocuments(), keyValue());
  const { view, router } = await render(workspace, "/doc/doc1");
  expect(panes(view)).toHaveLength(1);

  await act(async () => splitButton(panes(view)[0])?.click());
  await until(() => panes(view).length === 2, "two panes");
  const [left, right] = panes(view);
  expect(tabsOf(left)).toEqual(["The Mill"]);
  expect(tabsOf(right)).toEqual(["The Mill"]);
  expect(right?.getAttribute("data-focused")).toBe("true");
  // Only one pane mounts the editor; the other shows the session's text.
  await until(() => right?.querySelector(".prose") !== null, "live editor");
  expect(view.querySelectorAll(".prose")).toHaveLength(1);
  expect(left?.querySelector(".mirror-prose")?.textContent).toBe(
    "The wheel turned.",
  );
  expect(router.state.location.pathname).toBe("/doc/doc1");

  // Focusing the left pane moves the editor there.
  if (left) await pointerDown(left);
  await until(() => left?.querySelector(".prose") !== null, "editor moves");
  expect(right?.querySelector(".mirror-prose")).not.toBeNull();
  expect(workspace.tabs.get().activePaneId).toBe(left?.dataset.paneId ?? "");
});

test("each pane keeps its own tabs; focus decides the URL; closing a pane's last tab closes it", async () => {
  const workspace = await open(await storageWithDocuments(), keyValue());
  const { view, router } = await render(workspace, "/doc/doc1");
  await act(async () => splitButton(panes(view)[0])?.click());
  await until(() => panes(view).length === 2, "two panes");

  // A link followed in the focused (right) pane opens there.
  await act(() =>
    router.navigate({ to: "/doc/$documentId", params: { documentId: "doc2" } }),
  );
  await until(() => tabsOf(panes(view)[1]).length === 2, "doc2 on the right");
  const [left, right] = panes(view);
  expect(tabsOf(left)).toEqual(["The Mill"]);
  expect(tabsOf(right)).toEqual(["The Mill", "The Ford"]);
  await until(
    () => right?.querySelector(".prose")?.textContent === "The river rose.",
    "doc2 shown",
  );
  // doc1 is no longer shown on the right, so the left pane edits it.
  await until(() => left?.querySelector(".prose") !== null, "left editor");

  if (left) await pointerDown(left);
  await until(
    () => router.state.location.pathname === "/doc/doc1",
    "URL follows focus",
  );

  // Close both of the right pane's tabs: the pane goes, the left stays.
  for (const title of ["The Ford", "The Mill"]) {
    const close = panes(view)[1]?.querySelector<HTMLButtonElement>(
      `.tab-close[aria-label="Close ${title}"]`,
    );
    await act(async () => close?.click());
  }
  await until(() => panes(view).length === 1, "one pane");
  expect(tabsOf(panes(view)[0])).toEqual(["The Mill"]);
  // doc1 is still open in the left pane, so its session stays.
  expect(workspace.session("doc1")).toBeDefined();
  expect(workspace.session("doc2")).toBeUndefined();
});

test("the divider resizes the panes, and panes, focus and sizes come back on reload", async () => {
  const storage = await storageWithDocuments();
  const tabStore = keyValue();
  const workspace = await open(storage, tabStore);
  const { view } = await render(workspace, "/doc/doc1");
  await act(async () => splitButton(panes(view)[0])?.click());
  await until(() => panes(view).length === 2, "two panes");

  const divider = view.querySelector<HTMLElement>(".pane-divider");
  expect(divider?.getAttribute("aria-valuenow")).toBe("50");
  await act(async () => {
    divider?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
  });
  const sizes = workspace.tabs.get().panes.map((pane) => pane.size);
  // 1599px between them after the 1px divider: the left gains 24px.
  expect(sizes).toEqual([799.5 + 24, 799.5 - 24]);
  expect(Number(divider?.getAttribute("aria-valuenow"))).toBeGreaterThan(50);

  // Reload: a new workspace from the same stored tabs.
  const reloaded = await open(storage, tabStore);
  expect(reloaded.tabs.get()).toEqual(workspace.tabs.get());
  const { view: again } = await render(reloaded, "/");
  await until(() => panes(again).length === 2, "two panes again");
  expect(panes(again)[1]?.style.flex).toBe(`${799.5 - 24} 1 0px`);
});

test("when the panes don't fit they merge into one strip, and come back when they do", async () => {
  const workspace = await open(await storageWithDocuments(), keyValue());
  const { view, router } = await render(workspace, "/doc/doc1");
  await act(async () => splitButton(panes(view)[0])?.click());
  await until(() => panes(view).length === 2, "two panes");
  await act(() =>
    router.navigate({ to: "/doc/$documentId", params: { documentId: "doc2" } }),
  );
  await until(() => tabsOf(panes(view)[1]).length === 2, "doc2 opened");
  const saved = workspace.tabs.get();

  // Too narrow for two 420px panes: re-render at 800px.
  mainWidth = 800;
  const { view: narrow } = await render(workspace, "/doc/doc2");
  expect(panes(narrow)).toHaveLength(1);
  expect(tabsOf(panes(narrow)[0])).toEqual(["The Mill", "The Ford"]);
  expect(splitButton(panes(narrow)[0])).toBeNull();
  expect(workspace.tabs.get()).toEqual(saved);
  expect(mergePanes(saved)).toEqual({
    open: ["doc1", "doc2"],
    active: "doc2",
  });

  mainWidth = 1600;
  const { view: wide } = await render(workspace, "/doc/doc2");
  expect(panes(wide)).toHaveLength(2);
});

test("Open to the side is disabled when another pane wouldn't fit", async () => {
  mainWidth = 1000;
  const workspace = await open(await storageWithDocuments(), keyValue());
  const { view } = await render(workspace, "/doc/doc1");
  const split = splitButton(panes(view)[0]);
  await until(() => split?.disabled === false, "split enabled at 1000px");
  await act(async () => split?.click());
  await until(() => panes(view).length === 2, "two panes");
  expect(splitButton(panes(view)[1])?.disabled).toBe(true);
});

test("a title typed in one pane survives focusing the other, which moves the editor", async () => {
  const storage = await storageWithDocuments();
  const workspace = await open(storage, keyValue());
  const { view } = await render(workspace, "/doc/doc1");
  await act(async () => splitButton(panes(view)[0])?.click());
  await until(
    () => panes(view)[1]?.querySelector(".prose") !== null,
    "right edits",
  );
  const [left, right] = panes(view);
  await type(
    right?.querySelector<HTMLInputElement>(".title-field"),
    "The New Mill",
  );

  // No Enter, no blur: the click on the left pane moves the editor first.
  if (left) await pointerDown(left);
  await until(
    () =>
      left?.querySelector<HTMLInputElement>("input.title-field")?.value ===
      "The New Mill",
    "the draft kept",
  );
  await until(
    () => workspace.session("doc1")?.title.get() === "The New Mill",
    "renamed",
  );
  await act(async () => {
    await workspace.flushAll();
  });
  expect((await storage.documents.load("doc1"))._unsafeUnwrap().title).toBe(
    "The New Mill",
  );
});

const SAVED_PROFILE = {
  name: "Demo model",
  kind: "generic",
  baseUrl: "http://localhost:9/v1",
  apiKey: "key",
  model: "demo",
  sampler: { temperature: 0.8 },
};

test("Settings open in two panes: each form has its own IDs, and saves never undo each other", async () => {
  const settings = keyValue();
  settings.setItem(
    "worldcrafter:w1:backend-profile",
    JSON.stringify(SAVED_PROFILE),
  );
  const workspace = await open(await storageWithDocuments(), keyValue());
  const { view, services } = await render(workspace, "/model", settings);
  await until(() => view.querySelector("form.model-role") !== null, "settings");
  await act(async () => splitButton(panes(view)[0])?.click());
  await until(
    () => view.querySelectorAll(".settings-sheet").length === 2,
    "two sheets",
  );
  const [left, right] = panes(view);
  const field = (pane: HTMLElement | undefined, label: string) => {
    const labelled = [
      ...(pane?.querySelectorAll<HTMLLabelElement>("label[for]") ?? []),
    ].find((l) => l.textContent === label);
    const id = labelled?.htmlFor ?? "";
    // The label's field is in the same pane, and its ID is used once.
    expect(view.querySelectorAll(`[id="${id}"]`)).toHaveLength(1);
    return pane?.querySelector<HTMLInputElement>(`[id="${id}"]`);
  };
  const save = async (pane: HTMLElement | undefined) => {
    const submit = pane?.querySelector<HTMLButtonElement>(
      ".provider-dialog button[type=submit]",
    );
    await act(async () => submit?.click());
  };

  const edit = async (pane: HTMLElement | undefined) => {
    await act(async () =>
      pane?.querySelector<HTMLButtonElement>(".provider-list button")?.click(),
    );
  };
  await edit(right);
  await type(field(right, "Name"), "Renamed on right");
  await save(right);
  // The form's Name is the profile's label.
  expect(services.generation.profile.get()?.label).toBe("Renamed on right");
  // The other form follows the save.
  await edit(left);
  expect(field(left, "Name")?.value).toBe("Renamed on right");

  await type(field(left, "Default model"), "changed-on-left");
  await save(left);
  expect(services.generation.profile.get()).toMatchObject({
    label: "Renamed on right",
    model: "changed-on-left",
  });
  await edit(right);
  expect(field(right, "Default model")?.value).toBe("changed-on-left");

  // An unsaved key belongs to the server the writer entered it for.
  // Changing the destination in the other pane must never carry it over.
  await act(async () =>
    right
      ?.querySelector<HTMLButtonElement>(
        '.provider-dialog [aria-label="Close"]',
      )
      ?.click(),
  );
  await edit(left);
  await type(field(left, "API key"), "draft-for-first-server");
  // A native modal makes the other pane inert. Simulate an external store update.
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
  expect(field(left, "Base URL")?.value).toBe("https://another.example/v1");
  expect(field(left, "API key")?.value).toBe("");
  await save(left);
  expect(services.generation.profile.get()?.apiKey).toBeUndefined();
});

test("Open to the side saves sizes that keep every pane at 420px or more", async () => {
  mainWidth = 2000;
  const workspace = await open(await storageWithDocuments(), keyValue());
  const { view } = await render(workspace, "/doc/doc1");
  for (let i = 0; i < 3; i++) {
    const last = panes(view).at(-1);
    await act(async () => splitButton(last)?.click());
  }
  await until(() => panes(view).length === 4, "four panes");
  const sizes = workspace.tabs.get().panes.map((pane) => pane.size);
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(420);
  // A fifth wouldn't fit.
  expect(splitButton(panes(view)[3])?.disabled).toBe(true);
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

test("cross-pane drag keeps unsaved document content and its session", async () => {
  const storage = await storageWithDocuments();
  const workspace = await open(storage, keyValue());
  const { view } = await render(workspace, "/doc/doc1");
  await act(async () => workspace.commands.keepTab("doc1"));
  await act(async () => workspace.commands.openDocument("doc2"));
  await act(async () => splitButton(panes(view)[0])?.click());
  await until(() => panes(view).length === 2);
  const session = workspace.session("doc1");
  if (!session) throw Error("No first session");
  await act(async () => {
    session.editor.tf.insertText("Unsaved ", {
      at: { path: [0, 0], offset: 0 },
    });
  });
  const left = panes(view)[0],
    right = panes(view)[1];
  const source = left?.querySelector<HTMLElement>('.tab a[href="/doc/doc1"]');
  const dest = right?.querySelector<HTMLElement>(".tab-strip");
  if (!source || !dest) throw Error("No drag endpoints");
  await dragTab(source, dest);
  await until(
    () =>
      right?.querySelector(".prose")?.textContent?.startsWith("Unsaved ") ??
      false,
  );
  expect(workspace.session("doc1") === session).toBe(true);
  expect(workspace.tabs.get().panes.map((p) => p.open)).toEqual([
    ["doc2"],
    ["doc2", "doc1"],
  ]);
  await act(async () => {
    await workspace.flushAll();
  });
  const saved = (await storage.documents.load("doc1"))._unsafeUnwrap();
  expect(saved.content).toMatchObject([
    { children: [{ text: "Unsaved The wheel turned." }] },
  ]);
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

test("keyboard transfer keeps focus on the moved tab", async () => {
  const workspace = await open(await storageWithDocuments(), keyValue());
  const { view } = await render(workspace, "/doc/doc1");
  await act(async () => workspace.commands.keepTab("doc1"));
  await act(async () => workspace.commands.openDocument("doc2"));
  await act(async () => splitButton(panes(view)[0])?.click());
  await until(() => panes(view).length === 2);
  const source = panes(view)[0]?.querySelector<HTMLElement>(
    '.tab a[href="/doc/doc1"]',
  );
  if (!source) throw Error("No source tab");
  await act(async () => source.focus());
  await act(async () => {
    source.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        key: "ArrowRight",
        altKey: true,
        shiftKey: true,
      }),
    );
  });
  expect(workspace.tabs.get().panes.map((p) => p.open)).toEqual([
    ["doc2"],
    ["doc2", "doc1"],
  ]);
  expect(
    document.activeElement ===
      panes(view)[1]?.querySelector('.tab a[href="/doc/doc1"]'),
  ).toBe(true);
});

test("dragging a new topic preserves its unsent title and message", async () => {
  const workspace = await open(await storageWithDocuments(), keyValue());
  const { view, services } = await render(workspace, "/doc/doc1");
  await act(async () => splitButton(panes(view)[0])?.click());
  await until(() => panes(view).length === 2);
  const id = services.talk.draft({ kind: "world" });
  const tab = `sheet:topic/${id}`;
  await act(async () => {
    services.talk.setUnsent(id, {
      title: "Still drafting",
      text: "Keep this message",
    });
    workspace.commands.showTab(tab);
  });
  await until(() => view.querySelector(".composer textarea") !== null);
  const source = panes(view)[1]?.querySelector<HTMLElement>(
    `.tab a[href="/topic/${id}"]`,
  );
  const dest = panes(view)[0]?.querySelector<HTMLElement>(".tab-strip");
  if (!source || !dest) throw Error("No topic endpoints");
  await dragTab(source, dest);
  expect(services.talk.drafts.get().has(id)).toBe(true);
  expect(services.talk.unsent.get().get(id)).toMatchObject({
    title: "Still drafting",
    text: "Keep this message",
  });
  expect(
    view.querySelector<HTMLTextAreaElement>(".composer textarea")?.value,
  ).toBe("Keep this message");
});

test("refocusing World File leaves its actions available in a split pane", async () => {
  const workspace = await open(await storageWithDocuments(), keyValue());
  const { view, router } = await render(workspace, "/doc/doc1");
  await act(async () => splitButton(panes(view)[0])?.click());
  await until(() => panes(view).length === 2);
  await act(() =>
    router.navigate({ to: "/settings", search: { section: "file" } }),
  );
  const [left, right] = panes(view);
  if (!left || !right) throw new Error("Expected two panes");
  const file = () => right.querySelector<HTMLElement>('[data-section="file"]');
  await until(() => file()?.hidden === false);
  await pointerDown(left);
  await until(() => router.state.location.pathname === "/doc/doc1");
  expect(file()?.hidden).toBe(false);
  await pointerDown(right);
  await until(() => router.state.location.pathname === "/settings");
  expect(file()?.hidden).toBe(false);
  expect(router.state.location.searchStr).toContain("section=file");
});
