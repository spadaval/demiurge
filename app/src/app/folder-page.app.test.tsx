import { afterEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import type { StoryCommand } from "~/story/commands";
import { executeStoryCommand, loadStory } from "~/story/store";
import {
  chooseMenuItem,
  foldRow,
  menuLabels,
  openMenu,
  railRow,
} from "~/test/rail";
import { createStorageConnection } from "~/workspace/connection";
import { activeTab, type KeyValueStore } from "~/workspace/tabs";
import { createWorkspace } from "~/workspace/workspace";
import { preventSwitch } from "./history-control";
import { AppProviders } from "./hooks";
import { createLayerSource } from "./layers";
import { pendingPageFields } from "./page-field";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
import { folderTab, tabRoute } from "./tab-routes";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let view: HTMLElement;
afterEach(() => {
  act(() => root?.unmount());
  view?.remove();
});
const keyValue = (): KeyValueStore => {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
};
const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 10)));
async function until(done: () => boolean) {
  for (let i = 0; i < 60 && !done(); i++) await settle();
  expect(done()).toBe(true);
}
function deferred() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const ID = "west/α %#?+";
const commands: StoryCommand[] = [
  { type: "addFolder", id: ID, name: "Maps", parentId: null },
  {
    type: "setFolderMetadata",
    id: ID,
    description: "Where the stories happen",
    defaultKind: "place",
  },
  { type: "addFolder", id: "lost:maps", name: "Maps", parentId: ID },
  { type: "addFolder", id: "other", name: "Maps", parentId: null },
  {
    type: "addEntity",
    id: "harbor",
    name: "Harbor",
    kind: "place",
    notes: "PRIVATE NOTES",
    folderId: ID,
  },
  {
    type: "setArticleMetadata",
    ref: { kind: "entity", id: "harbor" },
    summary: "A harbor in the rain",
  },
  {
    type: "addActor",
    id: "hidden",
    name: "Removed person",
    kind: "person",
    notes: "hidden",
    folderId: ID,
  },
  { type: "removeActor", id: "hidden" },
];
async function render({
  storage = createMemoryStorage(),
  tabs = keyValue(),
  path = `/folder?id=${encodeURIComponent(ID)}`,
  readOnly = false,
  seed = true,
}: {
  storage?: StorageAdapter;
  tabs?: KeyValueStore;
  path?: string;
  readOnly?: boolean;
  seed?: boolean;
} = {}) {
  act(() => root?.unmount());
  view?.remove();
  if (seed)
    for (const command of commands)
      (await executeStoryCommand(storage, command))._unsafeUnwrap();
  const workspace = createWorkspace({
    worldId: "folder-test",
    connection: createStorageConnection(storage, () => okAsync(storage)),
    tabStore: tabs,
    readOnly,
    saveDelayMs: 60000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  const services = await createAppServices({
    workspace,
    keyValue: keyValue(),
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
    createMemoryHistory({ initialEntries: [path] }),
  );
  view = document.createElement("div");
  document.body.append(view);
  root = createRoot(view);
  await act(async () =>
    root?.render(
      <AppProviders services={services}>
        <RouterProvider router={router} />
      </AppProviders>,
    ),
  );
  await settle();
  return { view, workspace, services, router, storage, tabs };
}
function control<T extends HTMLElement>(node: ParentNode, label: string): T {
  const labelled = node.querySelector<T>(`[aria-label="${label}"]`);
  if (labelled) return labelled;
  const tag = [...node.querySelectorAll<HTMLLabelElement>("label")].find(
    (l) => l.textContent === label,
  );
  const el = document.getElementById(tag?.htmlFor ?? "");
  if (!el) throw Error(label);
  return el as T;
}
function button(node: ParentNode, text: string) {
  const found = [...node.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.textContent === text,
  );
  if (!found) throw Error(text);
  return found;
}
async function type(
  input: HTMLInputElement | HTMLTextAreaElement,
  text: string,
) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(input),
      "value",
    )?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const page = () =>
  view.querySelector<HTMLElement>('[aria-label="Wiki folder"]') ?? view;
/** Opens the menu a page's control names, and picks from it. */
async function pick(control: string, ...items: string[]) {
  const opener = page().querySelector<HTMLButtonElement>(
    `[aria-label="${control}"]`,
  );
  if (!opener) throw Error(control);
  await act(async () => {
    opener.focus();
    opener.click();
  });
  for (const item of items) await choosing(item);
}
async function choosing(item: string) {
  const found = [
    ...document.querySelectorAll<HTMLElement>('.menu [role^="menuitem"]'),
  ].find((i) => i.querySelector(".menu-label")?.textContent === item);
  if (!found) throw Error(item);
  await act(async () => found.click());
}
async function save(label: string) {
  await act(async () => button(page(), `Save ${label.toLowerCase()}`).click());
}

test("a folder's direct contents use tree order, authored summaries and complete identities", async () => {
  const f = await render();
  expect(control<HTMLInputElement>(page(), "Folder name").value).toBe("Maps");
  expect(view.querySelector(".tab .lucide-folder")).not.toBeNull();
  expect(page().textContent).toContain("Where the stories happen");
  const children = [
    ...page().querySelectorAll<HTMLAnchorElement>(".contents a"),
  ];
  expect(children.map((a) => a.querySelector("span")?.textContent)).toEqual([
    "Maps",
    "Harbor",
  ]);
  expect(page().textContent).toContain("A harbor in the rain");
  expect(page().textContent).not.toContain("PRIVATE NOTES");
  expect(page().textContent).not.toContain("Removed person");
  const route = f.router.state.location.href;
  await foldRow(view, "Maps");
  expect(f.router.state.location.href).toBe(route);
  expect(railRow(view, "Maps").getAttribute("aria-expanded")).toBe("false");
  await act(async () => children[0]?.click());
  expect(f.router.state.location.search).toEqual({ id: "lost:maps" });
  expect(activeTab(f.workspace.tabs.get())).toBe(folderTab("lost:maps"));
  expect(page().textContent).toContain("Nothing is filed here yet.");
  await act(async () => f.router.history.back());
  await settle();
  expect(f.router.state.location.search).toEqual({ id: ID });
  await act(async () =>
    page()
      .querySelector<HTMLAnchorElement>('.contents a[href*="entity"]')
      ?.click(),
  );
  expect(f.router.state.location.search).toEqual({ at: "entity:harbor" });
});

test("folder fields keep first input, share panes and save through tab replacement and reload", async () => {
  const f = await render();
  const input = control<HTMLInputElement>(page(), "Folder name");
  let previewAtTarget: string | undefined;
  input.addEventListener(
    "input",
    () => {
      previewAtTarget = f.workspace.tabs.get().panes[0]?.preview;
    },
    { once: true },
  );
  await type(input, "Pasted maps");
  expect(previewAtTarget).toBe(folderTab(ID));
  expect(f.workspace.tabs.get().panes[0]?.preview).toBeUndefined();
  expect(input.value).toBe("Pasted maps");
  await save("Folder name");
  expect(
    [...view.querySelectorAll(".tab-title")].some(
      (t) => t.textContent === "Pasted maps",
    ),
  ).toBe(true);
  await act(async () => f.workspace.commands.splitRight());
  const pages = view.querySelectorAll('[aria-label="Wiki folder"]');
  expect(pages).toHaveLength(2);
  const descriptions = [...pages].map((p) =>
    control<HTMLTextAreaElement>(p, "Description"),
  );
  await type(descriptions[0] as HTMLTextAreaElement, "Shared description");
  expect(descriptions[1]?.value).toBe("Shared description");
  const second = f.workspace.tabs.get().panes[1]?.id;
  await act(async () => f.workspace.commands.focusPane(second ?? ""));
  await act(async () =>
    f.router.navigate({ to: "/world", search: { at: "cast" } }),
  );
  expect(f.services.folders.field(ID, "description").state.get().text).toBe(
    "Shared description",
  );
  await act(async () => f.router.navigate(tabRoute(folderTab(ID))));
  await save("Description");
  expect(f.services.folders.hasPending()).toBe(false);
  const again = await render({
    storage: f.storage,
    tabs: f.tabs,
    seed: false,
    path: "/",
  });
  expect(
    again.view.querySelectorAll('[aria-label="Wiki folder"]'),
  ).toHaveLength(2);
  expect(control<HTMLInputElement>(page(), "Folder name").value).toBe(
    "Pasted maps",
  );
  expect(control<HTMLTextAreaElement>(page(), "Description").value).toBe(
    "Shared description",
  );
});

test("failed saves keep typed fields, refuse departure, and retry without changing another field", async () => {
  const base = createMemoryStorage();
  let fail = false;
  const storage: StorageAdapter = {
    ...base,
    close() {},
    batch: (writes) =>
      fail
        ? errAsync({
            kind: "failure",
            operation: "save",
            message: "Disk full",
            cause: null,
          })
        : base.batch(writes),
  };
  const f = await render({ storage });
  await type(control(page(), "Description"), "Kept words");
  fail = true;
  await save("Description");
  expect(page().textContent).toContain("out of space");
  expect(preventSwitch(f.services)).toContain("folder fields");
  let left = false;
  await act(async () => {
    expect(
      await f.services.appUpdate.leave(() => {
        left = true;
        return true;
      }),
    ).toBe(false);
  });
  expect(left).toBe(false);
  await act(async () => f.router.navigate({ to: "/overview" }));
  await act(async () => f.router.navigate(tabRoute(folderTab(ID))));
  expect(control<HTMLTextAreaElement>(page(), "Description").value).toBe(
    "Kept words",
  );
  fail = false;
  await act(async () =>
    (
      await f.services.bible.execute({
        type: "setFolderMetadata",
        id: ID,
        defaultKind: "species",
      })
    )._unsafeUnwrap(),
  );
  await save("Description");
  expect(
    (await loadStory(base))._unsafeUnwrap().folders.find((f) => f.id === ID),
  ).toMatchObject({ description: "Kept words", defaultKind: "species" });
  expect(f.services.folders.hasPending()).toBe(false);
});

test("a held folder save cannot replace newer typing or edits on another folder", async () => {
  const base = createMemoryStorage();
  const release = deferred();
  let hold = false;
  const storage: StorageAdapter = {
    ...base,
    close() {},
    batch: (writes) =>
      hold
        ? ResultAsync.fromSafePromise(release.promise).andThen(() =>
            base.batch(writes),
          )
        : base.batch(writes),
  };
  const f = await render({ storage });
  await type(control(page(), "Description"), "First save");
  hold = true;
  await act(async () => {
    button(page(), "Save description").click();
  });
  await until(
    () => f.services.folders.field(ID, "description").state.get().saving,
  );
  await type(control(page(), "Description"), "Newer typing");
  await act(async () => f.router.navigate(tabRoute(folderTab("other"))));
  await type(control(page(), "Description"), "Other folder");
  hold = false;
  await act(async () => release.resolve());
  await until(
    () => !f.services.folders.field(ID, "description").state.get().saving,
  );
  expect(f.services.folders.field(ID, "description").state.get()).toMatchObject(
    { text: "Newer typing", dirty: true },
  );
  expect(control<HTMLTextAreaElement>(page(), "Description").value).toBe(
    "Other folder",
  );
  await act(async () => f.router.navigate(tabRoute(folderTab(ID))));
  await save("Description");
  expect(
    (await loadStory(base))._unsafeUnwrap().folders.find((f) => f.id === ID)
      ?.description,
  ).toBe("Newer typing");
});

test("nested defaults inherit, clear and keep article creation at the chosen destination", async () => {
  const f = await render({ path: "/folder?id=lost%3Amaps" });
  const chosen = (text: string) =>
    pick("Actions for Maps", "Default article kind", text);
  await chosen("Object");
  await until(() => !f.services.folders.hasPending());
  // Saved, so nothing about it stays on the page.
  expect(page().querySelector("select")).toBeNull();
  await pick("New in Maps", "New object");
  expect(control<HTMLInputElement>(view, "Title").value).toBe(
    "Untitled object",
  );
  await act(() => f.router.navigate(tabRoute(folderTab("lost:maps"))));
  await chosen("Chosen by the folder above");
  await until(() => !f.services.folders.hasPending());
  await pick("New in Maps", "New place");
  const title = control<HTMLInputElement>(view, "Title");
  await type(title, "Coast");
  await act(async () =>
    title.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    ),
  );
  await settle();
  expect(
    (await loadStory(f.storage))
      ._unsafeUnwrap()
      .entities.find((e) => e.name === "Coast"),
  ).toMatchObject({ kind: "place", folderId: "lost:maps" });
});

test("create a child folder directly, focus its title, then preserve destination through moves and deletion", async () => {
  const f = await render();
  await pick("New in Maps", "New folder");
  const child = (await loadStory(f.storage))
    ._unsafeUnwrap()
    .folders.find((f) => f.name === "Untitled folder");
  expect(child?.parentId).toBe(ID);
  expect(document.activeElement).toBe(control(page(), "Folder name"));
  expect(view.querySelector(".rail .inline-rename")).toBeNull();
  await type(control(page(), "Folder name"), "A new folder");
  await act(async () => control(page(), "Folder name").blur());
  await openMenu(page(), "Actions for A new folder");
  await chooseMenuItem("Move to folder");
  // It can't go inside itself.
  expect(menuLabels()).not.toContain("A new folder");
  // The other top-level Maps: names repeat, and the last is not the parent.
  const places = [...document.querySelectorAll<HTMLElement>(".menu-item")];
  expect(menuLabels()).toEqual([
    "Move to folder",
    "Maps",
    "Maps / Maps",
    "Maps",
    "No folder",
  ]);
  await act(async () => places[3]?.click());
  await until(
    () => railRow(view, "A new folder").getAttribute("aria-level") === "2",
  );
  expect(
    (await loadStory(f.storage))
      ._unsafeUnwrap()
      .folders.find((folder) => folder.id === child?.id)?.parentId,
  ).toBe("other");
  expect(f.router.state.location.search).toEqual({ id: child?.id });
  await type(control(page(), "Description"), "Unfinished before removal");
  await act(async () =>
    (
      await f.services.bible.execute({
        type: "removeFolder",
        id: child?.id ?? "",
      })
    )._unsafeUnwrap(),
  );
  await until(
    () => view.textContent?.includes("This folder is unavailable.") ?? false,
  );
  expect(f.services.folders.hasPending()).toBe(true);
  await act(async () => button(view, "Discard folder edits").click());
  expect(f.services.folders.hasPending()).toBe(false);
  expect(view.textContent).not.toContain("Discard folder edits");
});

for (const width of [320, 860])
  test(`folder controls support keyboard use at ${width}px and readers see saved fields`, async () => {
    const happy = window as unknown as {
      happyDOM: { setViewport(size: { width: number; height: number }): void };
    };
    happy.happyDOM.setViewport({ width, height: 900 });
    const f = await render();
    const input = control<HTMLInputElement>(page(), "Folder name");
    await act(async () => input.focus());
    await type(input, "Keyboard maps");
    await act(async () =>
      input
        .closest("form")
        ?.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        ),
    );
    expect(document.activeElement).toBe(input);
    expect(f.services.folders.hasPending()).toBe(false);
    await type(control(page(), "Description"), "Discard this");
    await act(async () => button(page(), "Discard description").click());
    expect(control<HTMLTextAreaElement>(page(), "Description").value).toBe(
      "Where the stories happen",
    );
    const reader = await render({
      storage: f.storage,
      seed: false,
      readOnly: true,
    });
    expect(control<HTMLInputElement>(page(), "Folder name").readOnly).toBe(
      true,
    );
    expect(page().querySelector(".section-title button")).toBeNull();
    // The rows still open to the side, but the folder has nothing to offer.
    expect(page().querySelector(".page-head button")).toBeNull();
    expect(reader.view.querySelector('.wiki [draggable="true"]')).toBeNull();
    happy.happyDOM.setViewport({ width: 1024, height: 900 });
  });

test("folder creation retries a failed write once and a held create stays in its initiating pane", async () => {
  const base = createMemoryStorage();
  const release = deferred();
  let fail = false;
  let hold = false;
  const storage: StorageAdapter = {
    ...base,
    close() {},
    batch: (writes) =>
      fail
        ? errAsync({
            kind: "failure",
            operation: "save",
            message: "Folder disk full",
            cause: null,
          })
        : hold
          ? ResultAsync.fromSafePromise(release.promise).andThen(() =>
              base.batch(writes),
            )
          : base.batch(writes),
  };
  const f = await render({ storage });
  const first = f.workspace.tabs.get().panes[0]?.id;
  await act(async () => f.workspace.commands.splitRight());
  const second = f.workspace.tabs.get().panes[1]?.id;
  await act(async () => f.router.navigate(tabRoute(folderTab("other"))));
  fail = true;
  await act(async () => f.services.folders.create(ID, first));
  expect(f.services.folders.creation.get().problem).toContain("out of space");
  expect((await loadStory(base))._unsafeUnwrap().folders).toHaveLength(3);
  fail = false;
  hold = true;
  let saving: Promise<void> | undefined;
  await act(async () => {
    saving = f.services.folders.create(ID, first);
  });
  await until(() => f.services.folders.creation.get().pending);
  await act(async () => f.services.folders.create(ID, first));
  await act(async () => f.workspace.commands.focusPane(second ?? ""));
  hold = false;
  await act(async () => {
    release.resolve();
    await saving;
  });
  const saved = (await loadStory(base))
    ._unsafeUnwrap()
    .folders.filter((f) => f.name === "Untitled folder");
  expect(saved).toHaveLength(1);
  expect(saved[0]?.parentId).toBe(ID);
  expect(f.workspace.tabs.get().panes.find((p) => p.id === first)?.active).toBe(
    folderTab(saved[0]?.id ?? ""),
  );
  expect(
    f.workspace.tabs.get().panes.find((p) => p.id === second)?.active,
  ).toBe(folderTab("other"));
  expect(f.services.folders.creation.get().pending).toBe(false);
});

test("invalid folder moves are refused and missing deep links retain a useful return path", async () => {
  const f = await render();
  await act(async () => {
    expect(
      (
        await f.services.bible.execute({
          type: "moveFolder",
          id: ID,
          parentId: "lost:maps",
        })
      ).isErr(),
    ).toBe(true);
    expect(
      (
        await f.services.bible.execute({
          type: "moveFolder",
          id: ID,
          parentId: ID,
        })
      ).isErr(),
    ).toBe(true);
    expect(
      (
        await f.services.bible.execute({
          type: "moveFolder",
          id: ID,
          parentId: "missing",
        })
      ).isErr(),
    ).toBe(true);
  });
  expect(
    (await loadStory(f.storage))
      ._unsafeUnwrap()
      .folders.find((f) => f.id === ID)?.parentId,
  ).toBeNull();
  await act(async () =>
    f.router.navigate(tabRoute(folderTab("does/not:exist"))),
  );
  expect(view.textContent).toContain("This folder is unavailable.");
  expect(
    view.querySelector('.collection-page a[href="/overview"]'),
  ).not.toBeNull();
});

test("an unreadable refresh keeps a saved field pending until the stored value can be read", async () => {
  const base = createMemoryStorage();
  let failReads = false;
  let failAfterWrite = false;
  const storage: StorageAdapter = {
    ...base,
    close() {},
    storyRecords: {
      ...base.storyRecords,
      list: () =>
        failReads
          ? errAsync({
              kind: "failure",
              operation: "list",
              message: "Cannot read folders",
              cause: null,
            })
          : base.storyRecords.list(),
    },
    batch: (writes) =>
      base.batch(writes).map((value) => {
        if (failAfterWrite) failReads = true;
        return value;
      }),
  };
  const f = await render({ storage });
  await type(control(page(), "Description"), "Saved but not read");
  failAfterWrite = true;
  await save("Description");
  expect(f.services.folders.field(ID, "description").state.get()).toMatchObject(
    { text: "Saved but not read", dirty: true, saving: false },
  );
  expect(page().textContent).toContain("The contents can’t be shown");
  expect(page().querySelector(".contents")).toBeNull();
  failAfterWrite = false;
  failReads = false;
  await act(async () => f.services.bible.refresh());
  expect(f.services.folders.hasPending()).toBe(false);
  expect(control<HTMLTextAreaElement>(page(), "Description").value).toBe(
    "Saved but not read",
  );

  failAfterWrite = true;
  await type(control(page(), "Folder name"), "  Old Maps  ");
  await save("Folder name");
  expect(f.services.folders.hasPending()).toBe(true);
  failReads = false;
  await act(async () => button(page(), "Try again").click());
  await until(() => !f.services.folders.hasPending());
  expect(control<HTMLInputElement>(page(), "Folder name").value).toBe(
    "Old Maps",
  );

  await type(control(page(), "Description"), "Saved");
  await save("Description");
  await type(control(page(), "Description"), "Unsent revision");
  failReads = false;
  await act(async () => f.services.bible.refresh());
  expect(control<HTMLTextAreaElement>(page(), "Description").value).toBe(
    "Unsent revision",
  );
  expect(f.services.folders.hasPending()).toBe(true);
});

test("modifier-click opens a complete legacy folder ID beside the current folder", async () => {
  const f = await render({ path: "/folder?id=lost%3Amaps" });
  const ancestor = [
    ...page().querySelectorAll<HTMLAnchorElement>(
      '[aria-label="Folder path"] a',
    ),
  ].find((a) => a.textContent === "Maps");
  if (!ancestor) throw Error("Missing parent link");
  await act(async () => {
    ancestor.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
      }),
    );
  });
  expect(f.workspace.tabs.get().panes.map((p) => p.active)).toEqual([
    folderTab("lost:maps"),
    folderTab(ID),
  ]);
  expect(f.router.state.location.search).toEqual({ id: ID });
  expect(
    view.querySelector(".tab[data-current] > a")?.getAttribute("title"),
  ).toStartWith("World › Maps");
});

test("an unfinished folder stays protected after closing its page until discard", async () => {
  const f = await render();
  expect(pendingPageFields(f.services)).toBeNull();
  await type(control(page(), "Description"), "Keep until saved");
  await act(async () => f.router.navigate({ to: "/overview" }));
  expect(pendingPageFields(f.services)).toBe("folder fields");
  expect(preventSwitch(f.services)).toContain("folder fields");
  await act(async () => {
    (await f.workspace.commands.closeTab(folderTab(ID)))._unsafeUnwrap();
    (
      await f.services.bible.execute({ type: "removeFolder", id: ID })
    )._unsafeUnwrap();
    await f.services.bible.refresh();
  });
  expect(view.querySelector(".collection-page")).toBeNull();
  const recovery = view.querySelector<HTMLAnchorElement>(
    '[aria-label="Unfinished"] a',
  );
  if (!recovery) throw Error("No route back to folder edits");
  await act(async () => recovery.click());
  expect(f.router.state.location.search).toEqual({ id: ID });
  expect(
    view.querySelector<HTMLTextAreaElement>(".collection-page textarea")?.value,
  ).toBe("Keep until saved");
  expect(
    view.querySelector<HTMLTextAreaElement>(".collection-page textarea")
      ?.readOnly,
  ).toBe(true);
  await act(async () => button(view, "Discard folder edits").click());
  expect(pendingPageFields(f.services)).toBeNull();
  expect(preventSwitch(f.services)).toBeNull();
});

test("a modifier-click preserves a folder ID that looks like a JSON value", async () => {
  const f = await render();
  await act(async () => {
    (
      await f.services.bible.execute({
        type: "addFolder",
        id: "true",
        name: "Flags",
        parentId: ID,
      })
    )._unsafeUnwrap();
    await f.services.bible.refresh();
  });
  const link = [...f.view.querySelectorAll<HTMLAnchorElement>(".pane a")].find(
    (a) => a.textContent?.includes("Flags"),
  );
  if (!link) throw Error("Missing Flags link");
  await act(async () => {
    link.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
      }),
    );
  });
  expect(f.workspace.tabs.get().panes.at(-1)?.active).toBe(folderTab("true"));
  expect(f.router.state.location.search).toEqual({ id: "true" });
});

test("deletion waits for the folder's draft, and Cancel gives focus back to its menu", async () => {
  const f = await render();
  await type(control(page(), "Description"), "Keep my draft");
  const askToDelete = async () => {
    await openMenu(page(), "Actions for Maps");
    await chooseMenuItem("Delete folder…");
  };
  await askToDelete();
  expect(document.querySelector("dialog.confirm")).toBeNull();
  expect(document.querySelector(".toast")?.textContent).toContain(
    "unfinished fields of “Maps” before deleting",
  );
  expect(control<HTMLTextAreaElement>(page(), "Description").value).toBe(
    "Keep my draft",
  );
  const kept = async () =>
    (await loadStory(f.storage))
      ._unsafeUnwrap()
      .folders.some((f) => f.id === ID);
  expect(await kept()).toBe(true);
  await act(async () => button(page(), "Discard description").click());
  await askToDelete();
  const dialog = document.querySelector<HTMLElement>("dialog.confirm");
  if (!dialog) throw Error("No question");
  await act(async () => button(dialog, "Cancel").click());
  expect(await kept()).toBe(true);
  expect(document.activeElement?.getAttribute("aria-label")).toBe(
    "Actions for Maps",
  );
});

test("a failed change of the default kind stays on the page until it is saved", async () => {
  const base = createMemoryStorage();
  let fail = false;
  const f = await render({
    storage: {
      ...base,
      close() {},
      batch: (writes) =>
        fail
          ? errAsync({
              kind: "failure",
              operation: "save",
              message: "Disk full",
              cause: null,
            })
          : base.batch(writes),
    },
  });
  fail = true;
  await pick("Actions for Maps", "Default article kind", "Object");
  expect(page().textContent).toContain("out of space");
  expect(preventSwitch(f.services)).toContain("folder fields");
  expect(control<HTMLSelectElement>(page(), "Default article kind").value).toBe(
    "object",
  );
  fail = false;
  await save("Default article kind");
  expect(preventSwitch(f.services)).toBeNull();
  expect(
    (await loadStory(base))._unsafeUnwrap().folders.find((f) => f.id === ID)
      ?.defaultKind,
  ).toBe("object");
});

test("F2 and right-click act on a row: rename in place, and its own menu", async () => {
  const f = await render();
  const row = [...page().querySelectorAll<HTMLElement>(".object-row")].find(
    (r) => r.textContent?.includes("Harbor"),
  );
  if (!row) throw Error("No row");
  await act(async () => {
    row.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
    );
  });
  expect(document.querySelector(".menu")?.textContent).toContain("Rename");
  await choosing("Rename");
  const input = row.querySelector<HTMLInputElement>("input");
  if (!input) throw Error("No rename field");
  await type(input, "Old Harbor");
  await act(async () =>
    input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  await until(() => page().textContent?.includes("Old Harbor") ?? false);
  expect((await loadStory(f.storage))._unsafeUnwrap().entities[0]?.name).toBe(
    "Old Harbor",
  );
  await act(async () => {
    page()
      .querySelector(".object-row a")
      ?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "F2", bubbles: true }),
      );
  });
  expect(page().querySelector(".object-row input")).not.toBeNull();
});
