import { afterEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { okAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryStorage } from "~/storage/memory";
import { SCRATCHPAD_ID } from "~/story/scratchpad-id";
import { addScratchpadDocument, loadScratchpad } from "~/story/store";
import { createStorageConnection } from "~/workspace/connection";
import { SCRATCHPAD_TAB } from "~/workspace/tabs";
import { createWorkspace } from "~/workspace/workspace";
import { AppProviders } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const viewport = (width: number) =>
  (
    window as unknown as {
      happyDOM: { setViewport(size: { width: number; height: number }): void };
    }
  ).happyDOM.setViewport({ width, height: 900 });
let root: Root | undefined;
let container: HTMLElement | undefined;
const originalRect = HTMLElement.prototype.getBoundingClientRect;
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  HTMLElement.prototype.getBoundingClientRect = originalRect;
  viewport(1024);
});

async function render(
  initial = "/scratchpad",
  content?: "owned" | "collision",
  width = 1600,
) {
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const rect = originalRect.call(this);
    return this.classList.contains("panes")
      ? ({ ...rect.toJSON(), width, right: width } as DOMRect)
      : rect;
  };
  viewport(width);
  const storage = createMemoryStorage();
  const doc = {
    id: SCRATCHPAD_ID,
    purpose: "world-scratchpad" as const,
    title: "World Scratchpad",
    content: [{ id: "p", type: "p", children: [{ text: "Private idea" }] }],
    updatedAt: 1,
  };
  if (content === "owned")
    (await addScratchpadDocument(storage, doc))._unsafeUnwrap();
  if (content === "collision") {
    const { purpose: _, ...ordinary } = doc;
    (await storage.documents.save(ordinary))._unsafeUnwrap();
  }
  const data = new Map<string, string>();
  const kv = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
  const workspace = createWorkspace({
    worldId: "pad",
    readOnly: false,
    tabStore: kv,
    connection: createStorageConnection(storage, () => okAsync(storage)),
    schedule: () => () => {},
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  const services = await createAppServices({
    workspace,
    keyValue: kv,
    layerSource: createLayerSource(),
    environment: {
      role: "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: null,
    },
  });
  const router = createAppRouter(
    workspace,
    createMemoryHistory({ initialEntries: [initial] }),
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      <AppProviders services={services}>
        <RouterProvider router={router} />
      </AppProviders>,
    );
    await services.scratchpad.open();
  });
  await act(async () => {
    await router.load();
  });
  return { storage, services, workspace, router, view: container };
}

test("viewing creates nothing, the first edit keeps the editor, and returning restores saved prose", async () => {
  const { storage, services, workspace, router, view } = await render();
  expect(view.querySelector('[aria-label="Scratchpad text"]')).not.toBeNull();
  expect((await loadScratchpad(storage))._unsafeUnwrap()).toBeNull();
  const editor = services.scratchpad.state.get().editor;
  if (!editor) throw new Error("missing editor");
  await act(async () => {
    editor.tf.select({ path: [0, 0], offset: 0 });
    editor.tf.insertText("An unprocessed idea");
    await workspace.flushAll();
  });
  expect(services.scratchpad.state.get().session?.editor).toBe(editor);
  expect(view.querySelectorAll('[contenteditable="true"]')).toHaveLength(1);
  expect(workspace.documents.get()).toHaveLength(0);
  expect(view.textContent).toContain("Saved");
  expect(view.querySelector(".document-tools")).toBeNull();
  await act(async () => {
    await router.navigate({ to: "/overview" });
    await router.navigate({ to: "/scratchpad" });
  });
  expect(
    view.querySelector('[aria-label="Scratchpad text"]')?.textContent,
  ).toContain("An unprocessed idea");
});

test("an old document URL opens the owned Scratchpad sheet", async () => {
  const { view, router } = await render(
    `/doc/${encodeURIComponent(SCRATCHPAD_ID)}`,
    "owned",
  );
  expect(router.state.location.pathname).toBe("/scratchpad");
  expect(
    view.querySelector('[aria-label="Scratchpad text"]')?.textContent,
  ).toContain("Private idea");
  expect(view.querySelector('[aria-label="Document text"]')).toBeNull();
});

test("an orphan reserved document is quarantined from Drafts and the direct route", async () => {
  const { view, storage } = await render(
    `/doc/${encodeURIComponent(SCRATCHPAD_ID)}`,
    "collision",
  );
  expect(view.querySelector('[aria-label="Scratchpad text"]')).toBeNull();
  expect(view.textContent).not.toContain("Private idea");
  expect(view.textContent).toContain("Existing prose was kept");
  expect(
    view.querySelector(".article-prose [role=alert] button")?.textContent,
  ).toBe("Try opening again");
  expect(view.querySelector("#sidebar-drafts")).toBeNull();
  expect(
    (await storage.documents.load(SCRATCHPAD_ID))._unsafeUnwrap().purpose,
  ).toBeUndefined();
});

for (const width of [400, 860, 1600]) {
  test(`Scratchpad shares one editor across panes at ${width}px`, async () => {
    const { workspace, view } = await render("/scratchpad", "owned", width);
    await act(async () => {
      workspace.commands.splitRight();
    });
    expect(
      workspace.tabs.get().panes.every((p) => p.active === SCRATCHPAD_TAB),
    ).toBe(true);
    expect(view.querySelectorAll('[contenteditable="true"]')).toHaveLength(1);
    const panes = view.querySelectorAll(".pane");
    expect(panes.length).toBe(width <= 860 ? 1 : 2);
    if (width > 860)
      expect(
        view.querySelector('[aria-label="Scratchpad mirror"]')?.textContent,
      ).toContain("Private idea");
  });
}
