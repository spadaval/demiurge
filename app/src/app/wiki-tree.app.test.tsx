/**
 * The sidebar's Wiki tree in a real world, not the demo: the starter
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
import { activeStory } from "~/story/trash";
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

async function renderWorld(
  storage: StorageAdapter = createMemoryStorage(),
  readOnly = false,
) {
  const workspace = createWorkspace({
    worldId: "real",
    connection: createStorageConnection(storage, () => okAsync(storage)),
    tabStore: keyValue(),
    readOnly,
    saveDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  const services: AppServices = await createAppServices({
    workspace,
    keyValue: keyValue(),
    // What a real world gets: no bookkeeping fixtures.
    layerSource: createLayerSource(),
    environment: {
      role: readOnly ? "reader" : "writer",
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
        name?.getAttribute("aria-expanded") === "false" &&
        item.querySelector(":scope > .wiki-row .wiki-count") !== null;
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

async function actions(view: HTMLElement, name: string) {
  await act(async () =>
    labelled<HTMLButtonElement>(view, `More actions for ${name}`).click(),
  );
  const panel = view.querySelector<HTMLElement>(".wiki-tools");
  if (!panel) throw Error("No row actions");
  return panel;
}

async function action(view: HTMLElement, name: string, label: string) {
  const panel = await actions(view, name);
  await act(async () => button(panel, label).click());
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

/** Waits for the tree, which the sidebar's World section shows at once. */
async function openWorldTab(view: HTMLElement) {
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
  await act(async () => button(view, "New article").click());
  await type(labelled(view, "Article name"), "Saltcombe");
  await choose(labelled(view, "Article kind"), "place");
  await submit(view, "Add article");
  await until(() => treeLines(view).includes("  Saltcombe"));
  const [place] = (await loadStory(storage))._unsafeUnwrap().entities;
  expect(place?.kind).toBe("place");
  expect(router.state.location.pathname).toBe("/world");
  expect(router.state.location.search).toEqual({ at: `entity:${place?.id}` });
  expect(treeLines(view).slice(2, 4)).toEqual(["Places", "  Saltcombe"]);

  // A folder made from Places goes inside it without a destination picker.
  await action(view, "Places", "New folder");
  expect(view.querySelector('[aria-label="New folder in"]')).toBeNull();
  await type(labelled(view, "Folder name"), "Coast");
  await submit(view, "Add folder");
  await until(() => treeLines(view).includes("  Coast"));

  // The place moves into Coast, then is renamed.
  const story = (await loadStory(storage))._unsafeUnwrap();
  const coast = story.folders.find((f) => f.name === "Coast");
  await action(view, "Saltcombe", "Move");
  await choose(labelled(view, "Move Saltcombe to"), `folder:${coast?.id}`);
  await submit(view, "Move");
  await until(() => treeLines(view).includes("    Saltcombe"));
  await action(view, "Saltcombe", "Rename");
  await type(labelled(view, "New name for Saltcombe"), "Saltcombe Harbour");
  await submit(view, "Rename");
  await until(() => treeLines(view).includes("    Saltcombe Harbour"));

  // The same exclusions apply to the keyboard picker and drag targets.
  await action(view, "Places", "Move");
  const picker = labelled<HTMLSelectElement>(view, "Move Places to");
  expect(picker.textContent).not.toContain("Coast");
  expect(picker.textContent).not.toContain("Places");
  expect(picker.textContent).not.toContain("Wiki root");
  expect(picker.textContent).toContain("People");
  await submit(view, "Cancel");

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
  await action(view, "Places", "New folder");
  expect(view.querySelector('[aria-label="New folder in"]')).toBeNull();
  await type(labelled(view, "Folder name"), "Coast");
  await submit(view, "Add folder");
  await until(() => treeLines(view).includes("  Coast"));

  await action(view, "Places", "Delete");
  expect(view.querySelector(".wiki-confirm")?.textContent).toContain(
    "What it holds moves up to the top level",
  );
  await act(async () =>
    labelled<HTMLButtonElement>(view, "Yes, delete folder Places").click(),
  );
  await until(() => !treeLines(view).includes("Places"));
  expect(treeLines(view)).toContain("Coast");
  expect(document.activeElement).toBe(
    view.querySelector(".wiki-toolbar button"),
  );
  const story = (await loadStory(storage))._unsafeUnwrap();
  expect(story.folders.find((f) => f.name === "Coast")?.parentId).toBeNull();
});

test("deleting an article moves it to Trash with its prose and references", async () => {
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

  await action(view, "Mara", "Delete");
  expect(view.querySelector(".wiki-confirm")?.textContent).toContain(
    "Its prose and references are kept",
  );
  await act(async () =>
    labelled<HTMLButtonElement>(view, "Yes, delete Mara").click(),
  );
  await until(() => !treeLines(view).includes("  Mara"));
  expect(document.activeElement).toBe(button(view, "People"));
  expect(view.querySelector(".wiki-outcome")?.textContent).toContain(
    "Moved “Mara” to Trash",
  );
  expect(
    activeStory((await loadStory(storage))._unsafeUnwrap()).actors,
  ).toEqual([]);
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
  await act(async () => button(view, "New folder").click());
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
    await act(async () => button(view, "New article").click());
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

test("a folder supplies the type even in a subfolder, and Escape cancels without navigating", async () => {
  const { view, storage } = await renderWorld();
  await openWorldTab(view);
  await act(async () => button(view, "Places").click());
  const tools = view.querySelector<HTMLElement>(".wiki-tools");
  if (!tools) throw Error("Empty folder did not open");
  await act(async () => button(tools, "New folder").click());
  await type(labelled(view, "Folder name"), "Coast");
  await submit(view, "Add folder");
  expect(document.activeElement).toBe(button(view, "Coast"));
  await action(view, "Coast", "New article");
  expect(labelled<HTMLSelectElement>(view, "Article kind").value).toBe("place");
  expect(view.querySelector('[aria-label="New article in"]')).toBeNull();
  await type(labelled(view, "Article name"), "Saltcombe");
  await submit(view, "Add article");
  expect(treeLines(view)).toContain("    Saltcombe");
  const story = (await loadStory(storage))._unsafeUnwrap();
  expect(story.entities[0]?.folderId).toBe(
    story.folders.find((f) => f.name === "Coast")?.id,
  );
  await action(view, "Coast", "New folder");
  const field = labelled<HTMLInputElement>(view, "Folder name");
  await type(field, "Unfinished");
  await act(async () => {
    field.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  expect(view.querySelector(".wiki-form")).toBeNull();
  expect(treeLines(view)).not.toContain("    Unfinished");
});

test("dragging a folder keeps a draft, excludes descendants and can move it back to the root", async () => {
  const { view, storage } = await renderWorld();
  await openWorldTab(view);
  const row = (name: string) => {
    const found = button(view, name).closest<HTMLElement>(".wiki-row");
    if (!found) throw Error(name);
    return found;
  };
  const event = async (node: Element, type: string) => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true });
    Object.defineProperty(e, "dataTransfer", { value: new DataTransfer() });
    await act(async () => {
      node.dispatchEvent(e);
    });
    return e.defaultPrevented;
  };
  await act(async () => button(view, "New folder").click());
  await type(labelled(view, "Folder name"), "Unfinished");
  await event(button(view, "People"), "dragstart");
  expect(await event(row("History"), "dragover")).toBe(true);
  expect(row("History").dataset.drop).toBe("inside");
  await event(row("History"), "drop");
  await until(() => treeLines(view).includes("  People"));
  expect(labelled<HTMLInputElement>(view, "Folder name").value).toBe(
    "Unfinished",
  );
  await event(button(view, "History"), "dragstart");
  expect(await event(row("History"), "dragover")).toBe(false);
  expect(await event(row("People"), "dragover")).toBe(false);
  await event(button(view, "History"), "dragend");
  await event(button(view, "People"), "dragstart");
  const rootDrop = view.querySelector(".wiki-root-drop");
  if (!rootDrop) throw Error("No root drop");
  expect(await event(rootDrop, "dragover")).toBe(true);
  await event(rootDrop, "drop");
  await until(() => treeLines(view).includes("People"));
  expect(
    (await loadStory(storage))
      ._unsafeUnwrap()
      .folders.find((f) => f.name === "People")?.parentId,
  ).toBeNull();
  await submit(view, "Add folder");
  expect(treeLines(view)).toContain("Unfinished");
});

test("a read-only wiki keeps the tree but exposes no edits or drag sources", async () => {
  const { storage } = await renderWorld();
  act(() => root?.unmount());
  container?.remove();
  const { view } = await renderWorld(storage, true);
  await openWorldTab(view);
  expect(treeLines(view)).toEqual(STARTER);
  expect(
    view.querySelector(
      '.wiki :is(.wiki-toolbar,.wiki-more,[draggable="true"])',
    ),
  ).toBeNull();
  await act(async () => button(view, "Places").click());
  expect(view.querySelector(".wiki-tools")).toBeNull();
});

test("losing a destination while typing keeps the name and offers another folder", async () => {
  const { view, services } = await renderWorld();
  await openWorldTab(view);
  await action(view, "People", "New article");
  await type(labelled(view, "Article name"), "Anthea");
  await act(async () => {
    (
      await services.bible.execute({
        type: "removeFolder",
        id: "starter-people",
      })
    )._unsafeUnwrap();
  });
  expect(labelled<HTMLInputElement>(view, "Article name").value).toBe("Anthea");
  expect(labelled<HTMLSelectElement>(view, "New article in").value).toBe("top");
  expect(view.querySelector(".wiki-outcome")?.textContent).toContain(
    "folder was removed",
  );
  await submit(view, "Add article");
  expect(treeLines(view)).toContain("Anthea");
});

test("an unchanged rename returns focus immediately and never steals it on a later write", async () => {
  const { view, services } = await renderWorld();
  await openWorldTab(view);
  const panel = await actions(view, "Places");
  expect(labelled(panel, "New article in Places")).toBe(
    button(panel, "New article"),
  );
  expect(labelled(panel, "New folder in Places")).toBe(
    button(panel, "New folder"),
  );
  await act(async () => button(panel, "Rename").click());
  await type(labelled(view, "New name for Places"), " Places ");
  await submit(view, "Rename");
  expect(document.activeElement).toBe(button(view, "Places"));
  const overview = view.querySelector<HTMLElement>(".overview-link");
  if (!overview) throw Error("No Overview link");
  overview.focus();
  await act(async () => {
    (
      await services.bible.execute({
        type: "addFolder",
        id: "other",
        name: "Other",
        parentId: null,
      })
    )._unsafeUnwrap();
  });
  await until(() => treeLines(view).includes("Other"));
  expect(document.activeElement).toBe(overview);
});

test("an explicit folder default suggests new article kinds without changing existing articles", async () => {
  const { view, services, storage } = await renderWorld();
  await openWorldTab(view);
  const story = (await loadStory(storage))._unsafeUnwrap();
  const places = story.folders.find((f) => f.name === "Places");
  if (!places) throw new Error("Missing Places folder");
  await act(async () => {
    (
      await services.bible.execute(
        {
          type: "setFolderMetadata",
          id: places.id,
          description: "Coastal things",
          defaultKind: "object",
        },
        15,
      )
    )._unsafeUnwrap();
  });
  await action(view, "Places", "New article");
  expect(labelled<HTMLSelectElement>(view, "Article kind").value).toBe(
    "object",
  );
  await type(labelled(view, "Article name"), "Beacon");
  await submit(view, "Add article");
  const after = (await loadStory(storage))._unsafeUnwrap();
  expect(after.objects[0]).toMatchObject({
    name: "Beacon",
    folderId: places.id,
  });
  expect(after.folders.find((f) => f.id === places.id)).toMatchObject({
    defaultKind: "object",
    description: "Coastal things",
  });
});
