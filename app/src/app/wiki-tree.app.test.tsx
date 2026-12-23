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
import {
  chooseMenuItem,
  clickRow,
  dragEvent,
  dragOnto,
  menuLabels,
  nameRow,
  openMenu,
  press,
  railLines,
  railRow,
  rowMenu,
  showEmptyFolders,
} from "~/test/rail";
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
  // Wide enough for the sidebar to stand beside the page.
  (
    window as unknown as {
      happyDOM: { setViewport(size: { width: number }): void };
    }
  ).happyDOM.setViewport({ width: 1400 });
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

const treeLines = (view: HTMLElement) => railLines(view, "World");

const labelled = <T extends Element>(view: HTMLElement, label: string) => {
  const found = view.querySelector<T>(`[aria-label="${label}"]`);
  if (!found) throw new Error(`Nothing labelled ${label}`);
  return found;
};

async function type(field: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(field),
    "value",
  )?.set;
  await act(async () => {
    setter?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function nameArticle(view: HTMLElement, name: string) {
  const field = labelled<HTMLInputElement>(view, "Title");
  await type(field, name);
  await act(async () =>
    field.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  await settle();
}

/** Shows the World, with the starter folders nobody has used yet. */
async function openWorldTab(view: HTMLElement) {
  await showEmptyFolders(view);
  await until(() => treeLines(view).length > 0);
}

const STARTER = [
  "Empty folders",
  "  People",
  "  Organizations",
  "  Places",
  "  Cultures",
  "  Magic",
  "  Objects",
  "  History",
];

const toast = () => document.querySelector(".toast")?.textContent ?? "";
const addTo = (view: HTMLElement, ...path: string[]) =>
  openMenu(view, "New article or folder").then(() => chooseMenuItem(...path));

test("a fresh world's tree: a place made in Places, filed in a new folder, renamed, and the same after a reload", async () => {
  const { view, router, storage } = await renderWorld();
  await openWorldTab(view);
  expect(treeLines(view)).toEqual(STARTER);

  // A place with no folder chosen goes in Places, and opens.
  await addTo(view, "New place");
  await nameArticle(view, "Saltcombe");
  await until(() => treeLines(view).includes("  Saltcombe"));
  const [place] = (await loadStory(storage))._unsafeUnwrap().entities;
  expect(place?.kind).toBe("place");
  expect(router.state.location.search).toEqual({ at: `entity:${place?.id}` });
  // In use now, Places heads the World over what is in it.
  expect(treeLines(view).slice(0, 3)).toEqual([
    "Places",
    "  Saltcombe",
    "Empty folders",
  ]);

  // A folder made from Places goes inside it, and is named where it stands.
  await rowMenu(view, "Places", "New folder");
  await until(() => view.querySelector(".rail .inline-rename") !== null);
  expect(document.activeElement).toBe(
    view.querySelector(".rail .inline-rename"),
  );
  await nameRow(view, "Coast");
  await until(() => treeLines(view).includes("  Coast"));
  expect(document.activeElement).toBe(railRow(view, "Coast"));

  // The place moves into Coast, then is renamed with F2.
  await rowMenu(view, "Saltcombe", "Move to folder", "Places / Coast");
  await until(() => treeLines(view).includes("    Saltcombe"));
  await press(railRow(view, "Saltcombe"), "F2");
  await nameRow(view, "Saltcombe Harbour");
  await until(() => treeLines(view).includes("    Saltcombe Harbour"));

  // A folder is never offered itself or what is inside it.
  await openMenu(railRow(view, "Places"), "Actions for");
  await chooseMenuItem("Move to folder");
  expect(menuLabels()).toContain("People");
  expect(menuLabels()).not.toContain("Places");
  expect(menuLabels()).not.toContain("Places / Coast");
  expect(
    document.querySelector('.menu [aria-checked="true"]')?.textContent,
  ).toBe("No folder");
  await press(document.querySelector(".menu") as Element, "Escape");
  await press(document.querySelector(".menu") as Element, "Escape");
  expect(document.querySelector(".menu")).toBeNull();

  const tree = treeLines(view);
  expect(tree.slice(0, 3)).toEqual([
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

test("deleting a folder asks only when it holds something, moves that up, and Undo puts it all back", async () => {
  const { view, services, storage } = await renderWorld();
  await openWorldTab(view);
  const run = (command: Parameters<typeof services.bible.execute>[0]) =>
    act(async () => {
      (await services.bible.execute(command))._unsafeUnwrap();
    });
  const places = (await loadStory(storage))
    ._unsafeUnwrap()
    .folders.find((f) => f.name === "Places");
  if (!places) throw Error("No Places");
  await run({
    type: "addFolder",
    id: "coast",
    name: "Coast",
    parentId: places.id,
  });
  await run({
    type: "addEntity",
    id: "salt",
    name: "Saltcombe",
    kind: "place",
    notes: "",
    folderId: places.id,
  });
  await run({
    type: "setFolderMetadata",
    id: places.id,
    description: "Everywhere",
    defaultKind: "place",
  });
  await until(() => treeLines(view).includes("  Saltcombe"));
  const before = treeLines(view);

  railRow(view, "Places").focus();
  await rowMenu(view, "Places", "Delete folder…");
  const dialog = document.querySelector<HTMLDialogElement>("dialog.confirm");
  expect(dialog?.textContent).toContain("Delete “Places”?");
  expect(dialog?.textContent).toContain(
    "Its 1 folder and 1 article move up to the top of World.",
  );
  await act(async () =>
    dialog?.querySelector<HTMLButtonElement>(".button-danger-solid")?.click(),
  );
  await until(() => !treeLines(view).includes("Places"));
  expect(treeLines(view)).toContain("Coast");
  // In no folder now, under a heading that says so.
  expect(treeLines(view).slice(1, 3)).toEqual(["No folder", "  Saltcombe"]);
  // Focus lands on the row now standing where it was.
  expect(document.activeElement?.closest(".rail-row")).not.toBeNull();
  await until(() => toast().includes("Deleted “Places”."));

  await act(async () =>
    [...document.querySelectorAll<HTMLButtonElement>(".toast button")]
      .find((b) => b.textContent === "Undo")
      ?.click(),
  );
  await until(() => treeLines(view).includes("Places"));
  expect(treeLines(view)).toEqual(before);
  expect(toast()).toBe("");
  expect(
    (await loadStory(storage))
      ._unsafeUnwrap()
      .folders.find((f) => f.id === places.id),
  ).toMatchObject({
    description: "Everywhere",
    defaultKind: "place",
    order: places.order,
  });

  // An empty one just goes.
  await press(railRow(view, "Cultures"), "Delete");
  await until(() => !treeLines(view).includes("  Cultures"));
  expect(document.querySelector("dialog.confirm")).toBeNull();
});

test("a folder with unfinished fields is kept until they are saved or discarded", async () => {
  const { view, services } = await renderWorld();
  await openWorldTab(view);
  await act(async () =>
    services.folders.field("starter-people", "description").type("Half a tho"),
  );
  await press(railRow(view, "People"), "Delete");
  await settle();
  expect(toast()).toContain("unfinished fields");
  expect(treeLines(view)).toContain("  People");
});

test("Move to Trash from the tree asks nothing, and keeps an article's prose and references", async () => {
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

  await rowMenu(view, "Mara", "Move to Trash");
  await until(() => !treeLines(view).includes("  Mara"));
  expect(document.querySelector(".toasts")?.textContent).toContain(
    "Moved “Mara” to Trash",
  );
  expect(
    activeStory((await loadStory(storage))._unsafeUnwrap()).actors,
  ).toEqual([]);
  expect((await storage.documents.load("doc-mara")).isOk()).toBe(true);
});

test("an unfinished summary blocks Trash, and is settled in the dialog that says so", async () => {
  const { view, services } = await renderWorld();
  await act(async () => {
    (
      await services.bible.execute({
        type: "addActor",
        id: "mara",
        name: "Mara",
        kind: "person",
        notes: "",
      })
    )._unsafeUnwrap();
  });
  await openWorldTab(view);
  await until(() => treeLines(view).includes("  Mara"));
  const summary = services.articles.summary({ kind: "actor", id: "mara" });
  await act(async () => summary.type("A ferry"));
  await press(railRow(view, "Mara"), "Delete");
  await until(() => document.querySelector("dialog.confirm") !== null);
  const dialog = document.querySelector("dialog.confirm") as HTMLElement;
  expect(dialog.textContent).toContain("unfinished summary");
  expect(summary.state.get().text).toBe("A ferry");
  const button = (text: string) => {
    const found = [
      ...dialog.querySelectorAll<HTMLButtonElement>("button"),
    ].find((b) => b.textContent === text);
    if (!found) throw Error(`No ${text}`);
    return found;
  };
  await act(async () => button("Discard summary").click());
  await act(async () => button("Try again").click());
  await until(() => !treeLines(view).includes("  Mara"));
  expect(document.querySelector("dialog.confirm")).toBeNull();
});

test("a failed write is shown and the tree stays as stored", async () => {
  const storage = createMemoryStorage();
  const { view } = await renderWorld(storage);
  await openWorldTab(view);
  const before = treeLines(view);
  const save = storage.storyRecords.save;
  const batch = storage.batch;
  const full = () =>
    errAsync({
      kind: "failure" as const,
      operation: "save" as const,
      message: "The disk is full",
      cause: null,
    });
  storage.batch = full;
  storage.storyRecords.save = full;
  await addTo(view, "New folder");
  await until(() =>
    toast().includes("Not saved. This browser is out of space."),
  );
  expect(treeLines(view)).toEqual(before);

  // A name that couldn't be saved stays in its field, with the reason.
  await press(railRow(view, "Places"), "F2");
  await nameRow(view, "Shores");
  await settle();
  const field = view.querySelector<HTMLInputElement>(".rail .inline-rename");
  expect(field?.value).toBe("Shores");
  expect(field?.getAttribute("aria-invalid")).toBe("true");
  expect(view.querySelector(".rail .rename-problem")?.textContent).toContain(
    "Not renamed.",
  );
  storage.batch = batch;
  storage.storyRecords.save = save;
});

test("a folder supplies the type even in a subfolder", async () => {
  const { view, storage } = await renderWorld();
  await openWorldTab(view);
  await rowMenu(view, "Places", "New folder");
  await until(() => view.querySelector(".rail .inline-rename") !== null);
  await nameRow(view, "Coast");
  await until(() => treeLines(view).includes("  Coast"));
  await rowMenu(view, "Coast", "New place");
  expect(labelled<HTMLInputElement>(view, "Title").value).toBe(
    "Untitled place",
  );
  await nameArticle(view, "Saltcombe");
  expect(treeLines(view)).toContain("    Saltcombe");
  const story = (await loadStory(storage))._unsafeUnwrap();
  expect(story.entities[0]?.folderId).toBe(
    story.folders.find((f) => f.name === "Coast")?.id,
  );
  // Escape in the list of kinds goes back, then closes, and makes nothing.
  await openMenu(railRow(view, "Coast"), "Actions for");
  await chooseMenuItem("New article of another kind");
  expect(menuLabels()).not.toContain("New place");
  await press(document.querySelector(".menu") as Element, "Escape");
  expect(menuLabels()).toContain("New place");
  await press(document.querySelector(".menu") as Element, "Escape");
  expect(document.querySelector(".menu")).toBeNull();
  expect((await loadStory(storage))._unsafeUnwrap().entities).toHaveLength(1);
});

test("dragging a folder keeps a draft, excludes descendants and can move it back to the top", async () => {
  const { view, services, storage } = await renderWorld();
  await openWorldTab(view);
  await act(async () =>
    services.folders.field("starter-places", "name").type("Unfinished"),
  );
  await dragEvent(railRow(view, "People"), "dragstart");
  expect(await dragEvent(railRow(view, "History"), "dragover")).toBe(true);
  expect(railRow(view, "History").dataset.drop).toBe("inside");
  await dragEvent(railRow(view, "History"), "drop");
  await until(() => treeLines(view).includes("History"));
  expect(treeLines(view).slice(0, 2)).toEqual(["History", "  People"]);
  expect(
    services.folders.field("starter-places", "name").state.get().text,
  ).toBe("Unfinished");
  const history = railRow(view, "History");
  expect(await dragOnto(history, history)).toBe(false);
  expect(await dragOnto(history, railRow(view, "People"))).toBe(false);
  const top = view.querySelector(".rail-add");
  if (!top) throw Error("Nowhere to drop it");
  expect(await dragOnto(railRow(view, "People"), top)).toBe(true);
  await until(() => !treeLines(view).includes("History"));
  expect(
    (await loadStory(storage))
      ._unsafeUnwrap()
      .folders.find((f) => f.name === "People")?.parentId,
  ).toBeNull();
});

test("a read-only world keeps the tree but offers no change and drags nothing", async () => {
  const { storage } = await renderWorld();
  act(() => root?.unmount());
  container?.remove();
  const { view } = await renderWorld(storage, true);
  await openWorldTab(view);
  expect(treeLines(view)).toEqual(STARTER);
  expect(view.querySelector('.rail [draggable="true"]')).toBeNull();
  expect(view.querySelector(".rail .rail-add")).toBeNull();
  await openMenu(railRow(view, "Places"), "Actions for");
  expect(menuLabels()).toEqual(["Open to the side"]);
  await press(document.querySelector(".menu") as Element, "Escape");
  await press(railRow(view, "Places"), "F2");
  await press(railRow(view, "Places"), "Delete");
  expect(view.querySelector(".inline-rename")).toBeNull();
  expect(document.querySelector("dialog.confirm")).toBeNull();
  expect(treeLines(view)).toEqual(STARTER);
  await clickRow(view, "Places");
  expect(view.querySelector(".collection-page")).not.toBeNull();
});

test("a missing destination refuses creation instead of silently filing at the top", async () => {
  const { view, services, storage } = await renderWorld();
  await openWorldTab(view);
  await act(async () => {
    (
      await services.bible.execute({
        type: "removeFolder",
        id: "starter-people",
      })
    )._unsafeUnwrap();
  });
  await act(() =>
    services.articles.create({ inside: "starter-people", kind: "person" }),
  );
  expect(services.articles.creation.get().problem).toContain("does not exist");
  expect((await loadStory(storage))._unsafeUnwrap().actors).toHaveLength(0);
});

test("an unchanged rename returns focus to its row and never takes it back later", async () => {
  const { view, services } = await renderWorld();
  await openWorldTab(view);
  railRow(view, "Places").focus();
  await press(railRow(view, "Places"), "F2");
  await nameRow(view, " Places ");
  expect(document.activeElement).toBe(railRow(view, "Places"));
  const home = view.querySelector<HTMLElement>(".rail-place");
  if (!home) throw Error("No planning link");
  home.focus();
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
  expect(document.activeElement).toBe(home);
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
  await rowMenu(view, "Places", "New object");
  expect(labelled<HTMLInputElement>(view, "Title").value).toBe(
    "Untitled object",
  );
  await nameArticle(view, "Beacon");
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

test("the arrow keys walk and fold the tree from one tab stop, and typing finds a name", async () => {
  const { view, services } = await renderWorld();
  await openWorldTab(view);
  await act(async () => {
    (
      await services.bible.execute({
        type: "addActor",
        id: "mara",
        name: "Mara",
        kind: "person",
        notes: "",
      })
    )._unsafeUnwrap();
  });
  await until(() => treeLines(view).includes("  Mara"));
  const tree = view.querySelector('[role=tree][aria-label="World"]');
  const stops = () => tree?.querySelectorAll('.rail-row[tabindex="0"]').length;
  const at = () => document.activeElement?.getAttribute("aria-label");
  const key = (name: string) => press(document.activeElement as Element, name);
  expect(stops()).toBe(1);
  railRow(view, "People").focus();
  await key("ArrowDown");
  expect(at()).toBe("Mara");
  await key("ArrowLeft");
  expect(at()).toBe("People");
  await key("ArrowLeft");
  expect(treeLines(view)[0]).toBe("People +");
  await key("ArrowRight");
  await key("ArrowRight");
  expect(at()).toBe("Mara");
  await key("End");
  expect(at()).toBe("History");
  await key("Home");
  await key("o");
  expect(at()).toBe("Organizations");
  await key("b");
  expect(at()).toBe("Objects");
  await key("Enter");
  expect(view.querySelector(".collection-page")).not.toBeNull();
  expect(railRow(view, "Objects").getAttribute("aria-current")).toBe("page");
  expect(stops()).toBe(1);
});
