/**
 * The split-pane shell (DESIGN.md, Panes) rendered: Split right, focus,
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

async function render(workspace: Workspace, path: string) {
  const services = await createAppServices({
    workspace,
    keyValue: keyValue(),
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
  await until(() => container?.querySelector(".prose") !== null, "the prose");
  return { view: container, router };
}

const panes = (view: HTMLElement) => [
  ...view.querySelectorAll<HTMLElement>(".panes > .pane"),
];
const tabsOf = (pane: HTMLElement | undefined) =>
  [...(pane?.querySelectorAll(".tab-title") ?? [])].map((t) => t.textContent);
const splitButton = (pane: HTMLElement | undefined) =>
  pane?.querySelector<HTMLButtonElement>(".split-right") ?? null;
const pointerDown = (element: Element) =>
  act(async () => {
    element.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  });

test("Split right opens the sheet again beside it; one pane edits, the other mirrors the one session", async () => {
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

test("Split right is disabled when another pane wouldn't fit", async () => {
  mainWidth = 1000;
  const workspace = await open(await storageWithDocuments(), keyValue());
  const { view } = await render(workspace, "/doc/doc1");
  const split = splitButton(panes(view)[0]);
  await until(() => split?.disabled === false, "split enabled at 1000px");
  await act(async () => split?.click());
  await until(() => panes(view).length === 2, "two panes");
  expect(splitButton(panes(view)[1])?.disabled).toBe(true);
});
