/**
 * The World tab's Wiki tree in a real world, not the demo: the starter
 * folders a fresh world is given, and the writer's folders and articles,
 * made, filed, renamed and moved through the bible and kept across a reload.
 */
import { afterEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync, okAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { loadStory } from "~/story/store";
import { createStorageConnection } from "~/workspace/connection";
import type { KeyValueStore } from "~/workspace/tabs";
import { createWorkspace } from "~/workspace/workspace";
import { AppProviders, type AppServices } from "./hooks";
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

const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 10)));

async function until(done: () => boolean) {
  for (let i = 0; i < 40 && !done(); i++) await settle();
  if (!done()) throw new Error("Timed out waiting");
}

const keyValue = (): KeyValueStore => {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
};

async function renderWorld(storage: StorageAdapter = createMemoryStorage()) {
  const workspace = createWorkspace({
    worldId: "real",
    connection: createStorageConnection(storage, () => okAsync(storage)),
    tabStore: keyValue(),
    readOnly: false,
    saveDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  const services: AppServices = await createAppServices({
    workspace,
    keyValue: keyValue(),
    // What a real world gets: no bookkeeping fixtures.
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
    createMemoryHistory({ initialEntries: ["/"] }),
  );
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
  await settle();
  return { view: container, services, router, storage, workspace };
}

const button = (view: HTMLElement, text: string) => {
  const found = [...view.querySelectorAll("button")].find(
    (b) => b.textContent === text,
  );
  if (!found) throw new Error(`No ${text} button`);
  return found;
};

/** The tree as lines, two spaces a level; a folded folder ends in "+". */
function treeLines(view: HTMLElement): string[] {
  const lines: string[] = [];
  const walk = (list: Element, depth: number) => {
    for (const item of list.children) {
      const name = item.querySelector(":scope > .wiki-row .wiki-name");
      const folded =
        item
          .querySelector(":scope > .wiki-row .wiki-chevron")
          ?.getAttribute("aria-expanded") === "false";
      lines.push(
        `${"  ".repeat(depth)}${name?.textContent}${folded ? " +" : ""}`,
      );
      const nested = item.querySelector(":scope > ul");
      if (nested) walk(nested, depth + 1);
    }
  };
  const tree = view.querySelector(".wiki-tree");
  if (tree) walk(tree, 0);
  return lines;
}

const labelled = <T extends Element>(view: HTMLElement, label: string) => {
  const found = view.querySelector<T>(`[aria-label="${label}"]`);
  if (!found) throw new Error(`Nothing labelled ${label}`);
  return found;
};

async function type(field: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  await act(async () => {
    setter?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function choose(select: HTMLSelectElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLSelectElement.prototype,
      "value",
    )?.set?.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

/** Submits the open form with its button `text`. */
async function submit(view: HTMLElement, text: string) {
  const found = [
    ...view.querySelectorAll<HTMLButtonElement>(".wiki-form button"),
  ].find((b) => b.textContent === text);
  if (!found) throw new Error(`No ${text} button in a form`);
  await act(async () => found.click());
  await settle();
}

async function openWorldTab(view: HTMLElement) {
  const tab = view.querySelector<HTMLButtonElement>("#rail-tab-world");
  await act(async () => tab?.click());
  await until(() => view.querySelector(".wiki-tree") !== null);
}

const STARTER = [
  "People",
  "Organizations",
  "Places",
  "Cultures",
  "Magic",
  "Objects",
  "History",
];

test("a fresh world's Wiki tree: a place made in Places, filed in a new folder, renamed, and the same after a reload", async () => {
  const { view, router, storage } = await renderWorld();
  await openWorldTab(view);
  expect(treeLines(view)).toEqual(STARTER);
  expect(view.textContent).not.toContain("No world entries yet.");

  // A place with no folder chosen goes in Places, and opens.
  await act(async () => button(view, "+ Article").click());
  await type(labelled(view, "Article name"), "Saltcombe");
  await choose(labelled(view, "Article kind"), "place");
  await submit(view, "Add article");
  await until(() => treeLines(view).includes("  Saltcombe"));
  const [place] = (await loadStory(storage))._unsafeUnwrap().entities;
  expect(place?.kind).toBe("place");
  expect(router.state.location.pathname).toBe("/world");
  expect(router.state.location.search).toEqual({ at: `entity:${place?.id}` });
  expect(treeLines(view).slice(2, 4)).toEqual(["Places", "  Saltcombe"]);

  // A folder made with Places selected goes inside it.
  await act(async () => button(view, "Places").click());
  await act(async () => button(view, "+ Folder").click());
  await type(labelled(view, "Folder name"), "Coast");
  await submit(view, "Add folder");
  await until(() => treeLines(view).includes("  Coast"));

  // The place moves into Coast, then is renamed.
  const story = (await loadStory(storage))._unsafeUnwrap();
  const coast = story.folders.find((f) => f.name === "Coast");
  await act(async () =>
    labelled<HTMLButtonElement>(view, "Move Saltcombe").click(),
  );
  await choose(labelled(view, "Move Saltcombe to"), `folder:${coast?.id}`);
  await submit(view, "Move");
  await until(() => treeLines(view).includes("    Saltcombe"));
  await act(async () =>
    labelled<HTMLButtonElement>(view, "Rename Saltcombe").click(),
  );
  await type(labelled(view, "New name for Saltcombe"), "Saltcombe Harbour");
  await submit(view, "Rename");
  await until(() => treeLines(view).includes("    Saltcombe Harbour"));

  // A move the command refuses shows the refusal and changes nothing.
  await act(async () =>
    labelled<HTMLButtonElement>(view, "Move Places").click(),
  );
  await choose(labelled(view, "Move Places to"), `folder:${coast?.id}`);
  await submit(view, "Move");
  await until(() => view.querySelector(".wiki-outcome[data-error]") !== null);
  expect(view.querySelector(".wiki-outcome")?.textContent).toContain(
    "can't go inside",
  );

  const tree = treeLines(view);
  expect(tree.slice(2, 5)).toEqual([
    "Places",
    "  Coast",
    "    Saltcombe Harbour",
  ]);

  // A reload reads the same tree from storage.
  act(() => root?.unmount());
  container?.remove();
  const again = await renderWorld(storage);
  await openWorldTab(again.view);
  expect(treeLines(again.view)).toEqual(tree);
});

test("deleting a folder says where what it holds goes, and moves it up a level", async () => {
  const { view, storage } = await renderWorld();
  await openWorldTab(view);
  await act(async () => button(view, "Places").click());
  await act(async () => button(view, "+ Folder").click());
  await type(labelled(view, "Folder name"), "Coast");
  await submit(view, "Add folder");
  await until(() => treeLines(view).includes("  Coast"));

  await act(async () =>
    labelled<HTMLButtonElement>(view, "Delete Places").click(),
  );
  expect(view.querySelector(".wiki-confirm")?.textContent).toContain(
    "What it holds moves up to the top level",
  );
  await act(async () =>
    labelled<HTMLButtonElement>(view, "Yes, delete folder Places").click(),
  );
  await until(() => !treeLines(view).includes("Places"));
  expect(treeLines(view)).toContain("Coast");
  const story = (await loadStory(storage))._unsafeUnwrap();
  expect(story.folders.find((f) => f.name === "Coast")?.parentId).toBeNull();
});

test("deleting an article removes its record, says what else went, and keeps its prose document", async () => {
  const storage = createMemoryStorage();
  const { view, services } = await renderWorld(storage);
  // Made outside the tree, as the agent would: the bible reads it again.
  await act(async () => {
    const added = await services.bible.execute({
      type: "addActor",
      id: "mara",
      name: "Mara",
      kind: "person",
      notes: "",
    });
    expect(added.isOk()).toBe(true);
    (
      await storage.documents.save({
        id: "doc-mara",
        title: "Mara",
        content: [
          { type: "p", id: "p1", children: [{ text: "A ferrywoman." }] },
        ],
        updatedAt: 1,
      })
    )._unsafeUnwrap();
    const linked = await services.bible.execute({
      type: "setArticleDocument",
      ref: { kind: "actor", id: "mara" },
      documentId: "doc-mara",
    });
    expect(linked.isOk()).toBe(true);
    await services.workspace.refreshDocuments();
  });
  await openWorldTab(view);
  await until(() => treeLines(view).includes("  Mara"));

  await act(async () =>
    labelled<HTMLButtonElement>(view, "Delete Mara").click(),
  );
  expect(view.querySelector(".wiki-confirm")?.textContent).toContain(
    "Its prose document is kept",
  );
  await act(async () =>
    labelled<HTMLButtonElement>(view, "Yes, delete Mara").click(),
  );
  await until(() => !treeLines(view).includes("  Mara"));
  expect(view.querySelector(".wiki-outcome")?.textContent).toContain(
    "Deleted “Mara”",
  );
  expect((await loadStory(storage))._unsafeUnwrap().actors).toEqual([]);
  expect((await storage.documents.load("doc-mara")).isOk()).toBe(true);
});

test("a failed write is shown and the tree stays as stored", async () => {
  const storage = createMemoryStorage();
  const { view } = await renderWorld(storage);
  await openWorldTab(view);
  const before = treeLines(view);
  const save = storage.storyRecords.save;
  const batch = storage.batch;
  storage.batch = () =>
    errAsync({
      kind: "failure",
      operation: "save",
      message: "The disk is full",
      cause: null,
    });
  storage.storyRecords.save = () =>
    errAsync({
      kind: "failure",
      operation: "save",
      message: "The disk is full",
      cause: null,
    });
  await act(async () => button(view, "+ Folder").click());
  await type(labelled(view, "Folder name"), "Coast");
  await submit(view, "Add folder");
  await until(() => view.querySelector(".wiki-outcome[data-error]") !== null);
  expect(view.querySelector(".wiki-outcome")?.textContent).toContain(
    "The disk is full",
  );
  expect(treeLines(view)).toEqual(before);
  storage.batch = batch;
  storage.storyRecords.save = save;
});

test("a folder whose ID reads like a choice is still that folder", async () => {
  const { view, services, storage } = await renderWorld();
  await act(async () => {
    for (const id of ["default", "*default", "top"]) {
      const added = await services.bible.execute({
        type: "addFolder",
        id,
        name: `Folder ${JSON.stringify(id)}`,
        parentId: null,
      });
      expect(added.isOk()).toBe(true);
    }
  });
  await openWorldTab(view);
  for (const id of ["default", "*default", "top"]) {
    await act(async () => button(view, "+ Article").click());
    await type(labelled(view, "Article name"), `In ${JSON.stringify(id)}`);
    await choose(labelled(view, "Article kind"), "place");
    await choose(labelled(view, "New article in"), `folder:${id}`);
    await submit(view, "Add article");
    await until(() => view.querySelector(".wiki-form") === null);
  }
  const story = (await loadStory(storage))._unsafeUnwrap();
  expect(
    story.entities.map((e) => [e.name, e.folderId ?? null]).sort(),
  ).toEqual(
    [
      ['In "default"', "default"],
      ['In "*default"', "*default"],
      ['In "top"', "top"],
    ].sort(),
  );
});
