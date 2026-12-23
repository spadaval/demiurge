import { afterEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import type { StoryCommand } from "~/story/commands";
import { executeStoryCommand, loadStory, saveStory } from "~/story/store";
import { createStorageConnection } from "~/workspace/connection";
import { activeTab, type KeyValueStore } from "~/workspace/tabs";
import { createWorkspace } from "~/workspace/workspace";
import { preventSwitch } from "./history-control";
import { AppProviders } from "./hooks";
import { createLayerSource } from "./layers";
import { pendingPageFields } from "./page-field";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
import { containerTab } from "./tab-routes";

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
const ID = "demiurge:legacy-book:west/α %#?+";
const CHAPTER = "demiurge:legacy-chapter:west/α %#?+";
const commands: StoryCommand[] = [
  { type: "addBook", id: ID, title: "Same" },
  { type: "addChapter", id: CHAPTER, title: "Same", bookId: ID },
  { type: "addScene", id: "first", title: "First", summary: "First summary" },
  { type: "moveScene", id: "first", index: 0, bookId: ID, chapterId: CHAPTER },
  {
    type: "addScene",
    id: "direct",
    title: "Direct",
    summary: "Direct summary",
  },
  { type: "moveScene", id: "direct", index: 1, bookId: ID, chapterId: null },
  { type: "addChapter", id: "empty", title: "Empty", bookId: ID },
  { type: "addChapter", id: "last", title: "Same", bookId: ID },
  { type: "addScene", id: "last-scene", title: "Last", summary: "" },
  {
    type: "moveScene",
    id: "last-scene",
    index: 2,
    bookId: ID,
    chapterId: "last",
  },
  { type: "addChapter", id: "removed-only", title: "Removed only", bookId: ID },
  {
    type: "addScene",
    id: "removed",
    title: "SECRET REMOVED TITLE",
    summary: "SECRET SUMMARY",
  },
  {
    type: "moveScene",
    id: "removed",
    index: 3,
    bookId: ID,
    chapterId: "removed-only",
  },
  { type: "removeScene", id: "removed" },
  { type: "addChapter", id: "root", title: "Root", bookId: null },
  { type: "addScene", id: "root-scene", title: "Root scene", summary: "" },
  {
    type: "moveScene",
    id: "root-scene",
    index: 3,
    bookId: null,
    chapterId: "root",
  },
  { type: "addScene", id: "loose", title: "Unassigned", summary: "" },
];
async function render({
  storage = createMemoryStorage(),
  tabs = keyValue(),
  path = `/book?id=${encodeURIComponent(ID)}`,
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
    worldId: "container-test",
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
    (l) => l.textContent === label || l.firstChild?.textContent === label,
  );
  const el =
    document.getElementById(tag?.htmlFor ?? "") ??
    tag?.querySelector("input, select, textarea");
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
async function choose(input: HTMLSelectElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLSelectElement.prototype,
      "value",
    )?.set?.call(input, value);
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
const page = () => view.querySelector<HTMLElement>(".manuscript-page") ?? view;
/** Opens the menu a page's control names, and picks from it. */
async function pick(control: string, item: string) {
  const opener = page().querySelector<HTMLButtonElement>(
    `[aria-label="${control}"]`,
  );
  if (!opener) throw Error(control);
  await act(async () => {
    opener.focus();
    opener.click();
  });
  const found = [
    ...document.querySelectorAll<HTMLElement>('.menu [role^="menuitem"]'),
  ].find((i) => i.querySelector(".menu-label")?.textContent === item);
  if (!found) throw Error(item);
  await act(async () => found.click());
}
async function save(label: string) {
  await act(async () => button(page(), `Save ${label.toLowerCase()}`).click());
}

test("book pages use active manuscript order and numbering, including direct and empty rows", async () => {
  const f = await render();
  const text =
    page().querySelector('[aria-label="book contents"]')?.textContent ?? "";
  for (const value of [
    "1.1First",
    "2.1Direct",
    "Empty",
    "4.1Last",
    "Removed only",
  ])
    expect(text).toContain(value);
  expect(text).not.toContain("SECRET");
  expect(text).not.toContain("Unassigned");
  expect(text.indexOf("Direct")).toBeLessThan(text.indexOf("Empty"));
  expect(view.querySelector(".tab .lucide-book-open")).not.toBeNull();
  const before = f.router.state.location.href;
  const folds = [
    ...view.querySelectorAll<HTMLButtonElement>(
      '[aria-label="Show contents of Same"]',
    ),
  ];
  await act(async () => folds[1]?.click());
  expect(f.router.state.location.href).toBe(before);
  expect(folds.map((b) => b.getAttribute("aria-expanded"))).toEqual([
    "true",
    "false",
    "true",
  ]);
  const repeated = [
    ...view.querySelectorAll<HTMLAnchorElement>(".container-title"),
  ];
  await act(async () => repeated[1]?.click());
  expect(activeTab(f.workspace.tabs.get())).toBe(
    containerTab("chapter", CHAPTER),
  );
  expect(control<HTMLInputElement>(page(), "Chapter title").value).toBe("Same");
  expect(view.querySelector(".tab .lucide-list-ordered")).not.toBeNull();
  expect(f.workspace.tabs.get().panes[0]?.preview).toBe(
    containerTab("chapter", CHAPTER),
  );
  await act(async () => f.router.history.back());
  await settle();
  expect(f.router.state.location.search).toEqual({ id: ID });
  await act(async () =>
    f.router.navigate({ to: "/chapter", search: { id: "removed-only" } }),
  );
  expect(page().textContent).toContain("No scenes yet.");
  expect(page().textContent).not.toContain("SECRET");
  await act(async () =>
    f.router.navigate({ to: "/chapter", search: { id: "root" } }),
  );
  expect(page().textContent).toContain("Root scene");
  expect(page().textContent).not.toContain("Unassigned");
});

test("container fields save and clear independently and survive splits and reload", async () => {
  const f = await render();
  const before = (await loadStory(f.storage))._unsafeUnwrap();
  for (const [label, value] of [
    ["Book title", "Renamed"],
    ["Synopsis", "A short plan"],
    ["Notes", "Notes"],
    ["Status", "Draft"],
    ["Word target", "1200"],
    ["Summary", "Blurb"],
    ["Genre", "Fantasy"],
    ["Style & voice", "Quiet"],
    ["Default tense", "Past"],
    ["Default point of view", "Close"],
    ["Calendar & era", "Winter"],
  ]) {
    await type(control(page(), label ?? ""), value ?? "");
    await save(label ?? "");
  }
  let stored = (await loadStory(f.storage))._unsafeUnwrap();
  expect(stored.books[0]?.wordTarget).toBe(1200);
  expect(stored.books[0]?.pov).toBe("Close");
  expect(stored.scenes).toEqual(before.scenes);
  expect(stored.knowledge).toEqual(before.knowledge);
  await type(control(page(), "Synopsis"), "Shared draft");
  await act(async () => f.workspace.commands.splitRight());
  expect(
    [...view.querySelectorAll<HTMLInputElement>("textarea")].filter(
      (i) => i.value === "Shared draft",
    ),
  ).toHaveLength(2);
  expect(preventSwitch(f.services)).toContain("manuscript fields");
  await save("Synopsis");
  await until(() => pendingPageFields(f.services) === null);
  const restored = await render({
    storage: f.storage,
    tabs: f.tabs,
    path: "/",
    seed: false,
  });
  expect(restored.workspace.tabs.get().panes).toHaveLength(2);
  expect(view.querySelectorAll(".manuscript-page")).toHaveLength(2);
  expect(control<HTMLTextAreaElement>(page(), "Synopsis").value).toBe(
    "Shared draft",
  );
  for (const label of [
    "Book title",
    "Synopsis",
    "Notes",
    "Status",
    "Word target",
    "Summary",
    "Genre",
    "Style & voice",
    "Default tense",
    "Default point of view",
    "Calendar & era",
  ]) {
    await type(control(page(), label), "");
    await save(label);
  }
  stored = (await loadStory(f.storage))._unsafeUnwrap();
  expect(stored.books[0]?.title).toBe("");
  expect(stored.books[0]?.wordTarget).toBeUndefined();
  expect(stored.books[0]?.summary).toBeUndefined();
  expect(stored.scenes).toEqual(before.scenes);
});

test("invalid, failed and pending field saves retain newer input after the last tab closes", async () => {
  const base = createMemoryStorage();
  let fail = false;
  let hold: ReturnType<typeof deferred> | undefined;
  const storage: StorageAdapter = {
    ...base,
    close() {},
    batch: (ops) => {
      if (fail)
        return errAsync({
          kind: "failure",
          operation: "save",
          collection: "storyRecords",
          message: "disk refused",
          cause: null,
        });
      if (hold)
        return ResultAsync.fromSafePromise(hold.promise).andThen(() =>
          base.batch(ops),
        );
      return base.batch(ops);
    },
  };
  const f = await render({ storage });
  for (const value of ["-1", "1.5", "1e3", "Infinity", "9007199254740992"]) {
    await type(control(page(), "Word target"), value);
    await save("Word target");
    expect(page().textContent).toContain("Use a nonnegative whole number");
  }
  await act(async () => button(page(), "Discard word target").click());
  fail = true;
  await type(control(page(), "Notes"), "Recover me");
  await save("Notes");
  expect(page().textContent).toContain("disk refused");
  await act(async () =>
    f.workspace.commands.closeTab(containerTab("book", ID)),
  );
  await act(async () => f.router.navigate({ to: "/overview" }));
  expect(pendingPageFields(f.services)).toBe("manuscript fields");
  const recovery = view.querySelector<HTMLAnchorElement>(
    '[aria-label="Unfinished"] a',
  );
  if (!recovery) throw Error("No recovery link");
  await act(async () => recovery.click());
  expect(control<HTMLTextAreaElement>(page(), "Notes").value).toBe(
    "Recover me",
  );
  fail = false;
  hold = deferred();
  await act(async () => button(page(), "Save notes").click());
  await type(control(page(), "Notes"), "Newer input");
  expect(button(page(), "Saving…").disabled).toBe(true);
  hold.resolve();
  await until(
    () =>
      !f.services.manuscriptPages.field("book", ID, "notes").state.get().saving,
  );
  expect(control<HTMLTextAreaElement>(page(), "Notes").value).toBe(
    "Newer input",
  );
  expect(pendingPageFields(f.services)).toBe("manuscript fields");
  hold = undefined;
  await save("Notes");
  expect((await loadStory(storage))._unsafeUnwrap().books[0]?.notes).toBe(
    "Newer input",
  );
  expect(pendingPageFields(f.services)).toBeNull();
});

test("saving placement keeps a newer page title, and an explicit plan rename still works", async () => {
  const f = await render();
  const edit = async () => {
    await act(async () =>
      f.services.sidebar.requestPlan({ kind: "book", id: ID }),
    );
    const form = view.querySelector<HTMLElement>(".manuscript-plan");
    if (!form) throw Error("Missing placement form");
    return form;
  };
  const name = async () =>
    (await loadStory(f.storage))._unsafeUnwrap().books.find((b) => b.id === ID)
      ?.title;
  const placement = await edit();
  await type(control(page(), "Book title"), "Keeper");
  await save("Book title");
  expect(await name()).toBe("Keeper");
  await act(async () => button(placement, "Save plan").click());
  expect(await name()).toBe("Keeper");

  const rename = await edit();
  await type(control(rename, "Title"), "Harbour");
  await act(async () => button(rename, "Save plan").click());
  expect(await name()).toBe("Harbour");
});

test("a competing rename keeps both versions available until the writer chooses", async () => {
  const f = await render();
  await act(async () =>
    f.services.sidebar.requestPlan({ kind: "book", id: ID }),
  );
  const form = view.querySelector<HTMLElement>(".manuscript-plan");
  if (!form) throw Error("Missing placement form");
  await type(control(form, "Title"), "New plan title");
  await type(control(page(), "Book title"), "New page title");
  await save("Book title");
  await act(async () => button(form, "Save plan").click());
  expect(form.querySelector('[role="alert"]')?.textContent).toContain("title");
  expect(control<HTMLInputElement>(form, "Title").value).toBe("New plan title");
  expect((await loadStory(f.storage))._unsafeUnwrap().books[0]?.title).toBe(
    "New page title",
  );
  await type(control(form, "Title"), "Reconciled title");
  await act(async () => button(form, "Save plan").click());
  expect((await loadStory(f.storage))._unsafeUnwrap().books[0]?.title).toBe(
    "Reconciled title",
  );
});

test("an unfinished placement survives closing its page and blocks checkout until cancellation", async () => {
  const f = await render();
  await act(async () =>
    f.services.sidebar.requestPlan({ kind: "chapter", bookId: ID }),
  );
  const form = view.querySelector<HTMLElement>(".manuscript-plan");
  if (!form) throw Error("Missing plan");
  await type(control(form, "Title"), "Keep this plan");
  await act(async () => f.router.navigate({ to: "/overview" }));
  expect(preventSwitch(f.services)).toContain("manuscript planning edits");
  expect(pendingPageFields(f.services)).toBe("manuscript planning edits");
  await act(async () => button(form, "Cancel").click());
  expect(preventSwitch(f.services)).toBeNull();
  expect(pendingPageFields(f.services)).toBeNull();
});

test("plan three empty chapters from a book, move one and start one existing scene exactly once", async () => {
  const f = await render({ seed: false });
  await act(async () => {
    (
      await f.services.bible.execute({ type: "addBook", id: ID, title: "Book" })
    )._unsafeUnwrap();
    await f.services.bible.refresh();
  });
  for (const title of ["One", "Two", "Three"]) {
    await act(async () =>
      f.services.sidebar.requestPlan({ kind: "chapter", bookId: ID }),
    );
    const form = view.querySelector<HTMLElement>(".manuscript-plan");
    if (!form) throw Error("No plan form");
    expect(control<HTMLSelectElement>(form, "Book").value).toBe(ID);
    await type(control(form, "Title"), title);
    await act(async () => button(form, "Save plan").click());
  }
  let story = (await loadStory(f.storage))._unsafeUnwrap();
  expect(story.chapters).toHaveLength(3);
  expect((await f.storage.documents.list())._unsafeUnwrap()).toHaveLength(0);
  const three = story.chapters.find((c) => c.title === "Three");
  const two = story.chapters.find((c) => c.title === "Two");
  if (!three || !two) throw Error("Missing chapters");
  await act(async () =>
    f.router.navigate({ to: "/chapter", search: { id: three.id } }),
  );
  await act(async () =>
    f.services.sidebar.requestPlan({ kind: "chapter", id: three.id }),
  );
  const form = view.querySelector<HTMLElement>(".manuscript-plan");
  if (!form) throw Error("No move form");
  await choose(control(form, "Place"), `c:${two.id}`);
  await act(async () => button(form, "Save plan").click());
  await act(async () =>
    f.services.sidebar.requestPlan({
      kind: "scene",
      bookId: ID,
      chapterId: three.id,
    }),
  );
  const sceneForm = view.querySelector<HTMLElement>(".manuscript-plan");
  if (!sceneForm) throw Error("No scene form");
  expect(control<HTMLSelectElement>(sceneForm, "Chapter").value).toBe(three.id);
  await type(control(sceneForm, "Title"), "Middle plan");
  await act(async () => button(sceneForm, "Save plan").click());
  story = (await loadStory(f.storage))._unsafeUnwrap();
  const sceneId = story.scenes[0]?.id;
  expect(sceneId).toBeDefined();
  expect(page().textContent).toContain("2.1Middle plan");
  await act(async () => button(page(), "Start writing").click());
  story = (await loadStory(f.storage))._unsafeUnwrap();
  const documentId = story.scenes[0]?.documentId;
  expect(story.scenes[0]?.id).toBe(sceneId);
  expect(documentId).toBeDefined();
  expect((await f.storage.documents.list())._unsafeUnwrap()).toHaveLength(1);
  await act(async () =>
    f.router.navigate({ to: "/chapter", search: { id: three.id } }),
  );
  expect(page().textContent).not.toContain("Planned");
  expect(
    [...page().querySelectorAll("button")].some(
      (b) => b.textContent === "Start writing",
    ),
  ).toBe(false);
  await render({
    storage: f.storage,
    tabs: f.tabs,
    seed: false,
    path: `/chapter?id=${encodeURIComponent(three.id)}`,
  });
  expect(page().textContent).toContain("2.1Middle plan");
  expect(
    (await loadStory(f.storage))._unsafeUnwrap().scenes[0]?.documentId,
  ).toBe(documentId);
});

test("missing containers and missing parents remain useful, and readers cannot write", async () => {
  const f = await render({ readOnly: true });
  expect(control<HTMLInputElement>(page(), "Book title").readOnly).toBe(true);
  expect(page().textContent).not.toContain("Start writing");
  expect(page().querySelector(".section-title button")).toBeNull();
  expect(page().textContent).not.toContain("SECRET");
  await f.services.manuscriptPages.save("book", ID, "title");
  await act(async () =>
    f.router.navigate({ to: "/chapter", search: { id: "missing" } }),
  );
  expect(view.textContent).toContain("This chapter is unavailable");
  expect(view.querySelector(".tab-title")?.textContent).toContain(
    "Missing chapter",
  );
  expect(
    f.workspace.session(containerTab("chapter", "missing")),
  ).toBeUndefined();
  const story = (await loadStory(f.storage))._unsafeUnwrap();
  (
    await saveStory(f.storage, {
      ...story,
      chapters: story.chapters.map((c) =>
        c.id === CHAPTER ? { ...c, bookId: "missing-parent" } : c,
      ),
      scenes: story.scenes.map((s) =>
        s.chapterId === CHAPTER ? { ...s, bookId: "missing-parent" } : s,
      ),
    })
  )._unsafeUnwrap();
  await act(async () => {
    await f.services.bible.refresh();
    await f.router.navigate({ to: "/chapter", search: { id: CHAPTER } });
  });
  expect(page().textContent).toContain("This chapter’s book is missing");
});

test("placement shows a missing parent and allows a direct move to No book", async () => {
  const f = await render({ path: "/chapter?id=empty" });
  const original = (await loadStory(f.storage))._unsafeUnwrap();
  (
    await saveStory(f.storage, {
      ...original,
      chapters: original.chapters.map((c) =>
        c.id === "empty" ? { ...c, bookId: "lost" } : c,
      ),
    })
  )._unsafeUnwrap();
  await act(async () => f.services.bible.refresh());
  await act(async () =>
    f.services.sidebar.requestPlan({ kind: "chapter", id: "empty" }),
  );
  const form = view.querySelector<HTMLElement>(".manuscript-plan");
  if (!form) throw Error("Missing form");
  const book = control<HTMLSelectElement>(form, "Book");
  expect(book.value).toBe("lost");
  expect(book.selectedOptions[0]?.textContent).toBe("Unavailable book");
  await choose(book, "");
  await choose(control(form, "Place"), "end");
  await act(async () => button(form, "Save plan").click());
  expect(view.querySelector(".manuscript-plan")).toBeNull();
  const story = (await loadStory(f.storage))._unsafeUnwrap();
  expect(story.chapters.find((c) => c.id === "empty")?.bookId).toBeUndefined();
  expect(story.scenes).toEqual(original.scenes);
});

test("Try again reads the timeline as well as the story", async () => {
  const base = createMemoryStorage();
  let fail = true;
  const storage: StorageAdapter = {
    ...base,
    close() {},
    timelines: {
      ...base.timelines,
      load: (id) =>
        fail
          ? errAsync({
              kind: "failure",
              operation: "load",
              message: "Timeline offline",
              cause: null,
            })
          : base.timelines.load(id),
    },
  };
  await render({ storage });
  expect(page().textContent).toContain("Timeline offline");
  fail = false;
  await act(async () => button(page(), "Try again").click());
  await until(() => !!page().querySelector('[aria-label="book contents"]'));
  expect(page().textContent).toContain("4.1Last");
});

test("the first failed story read offers a retry on the unavailable sheet", async () => {
  const base = createMemoryStorage();
  await render({ storage: base });
  let fail = true;
  const storage: StorageAdapter = {
    ...base,
    close() {},
    storyRecords: {
      ...base.storyRecords,
      list: () =>
        fail
          ? errAsync({
              kind: "failure",
              operation: "list",
              message: "Cannot read manuscript",
              cause: null,
            })
          : base.storyRecords.list(),
    },
  };
  await render({ storage, seed: false });
  const sheet = view.querySelector<HTMLElement>(
    '[aria-label="book unavailable"]',
  );
  if (!sheet) throw Error("Missing recovery sheet");
  expect(sheet.textContent).toContain("Cannot read manuscript");
  fail = false;
  await act(async () => button(sheet, "Try again").click());
  await until(() => !!page().querySelector('[aria-label="book contents"]'));
});

test("desktop plans return focus to the page and resume the same draft after collapsing", async () => {
  const { happyDOM } = window as unknown as {
    happyDOM: { setViewport(size: { width: number; height: number }): void };
  };
  happyDOM.setViewport({ width: 1400, height: 900 });
  const f = await render();
  const trigger = control<HTMLButtonElement>(page(), "New in Same");
  const plan = () =>
    act(async () => {
      trigger.focus();
      f.services.sidebar.requestPlan({ kind: "chapter", bookId: ID });
    });
  await plan();
  expect(view.querySelector(".workspace")?.hasAttribute("data-rail-open")).toBe(
    false,
  );
  const title = view.querySelector<HTMLInputElement>(".manuscript-plan input");
  if (!title) throw Error("Missing plan");
  await type(title, "Keep me");
  await act(async () => f.services.sidebar.setCollapsed(true));
  await plan();
  expect(f.services.sidebar.get().collapsed).toBe(false);
  expect(document.activeElement).toBe(title);
  expect(title.value).toBe("Keep me");
  await act(async () =>
    title.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  expect(document.activeElement).toBe(trigger);
});

test("conflicting assignments keep manuscript reading order visible on the page", async () => {
  const f = await render();
  const story = (await loadStory(f.storage))._unsafeUnwrap();
  const scenes = story.scenes.map((s) =>
    s.id === "first" ? { ...s, chapterId: "last" } : s,
  );
  (await saveStory(f.storage, { ...story, scenes }))._unsafeUnwrap();
  await act(async () => f.services.bible.refresh());
  expect(page().textContent).toContain("assignments conflict");
  const contents = page().querySelector('[aria-label="book contents"]');
  expect(
    [...(contents?.querySelectorAll(".object-name a") ?? [])].map(
      (a) => a.textContent,
    ),
  ).toEqual(["First", "Direct", "Last"]);
  expect(page().textContent).not.toContain("SECRET");
});

test("a committed target survives an unreadable refresh and later clears its guarded draft", async () => {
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
              message: "Cannot read manuscript",
              cause: null,
            })
          : base.storyRecords.list(),
    },
    batch: (writes) =>
      base.batch(writes).map((saved) => {
        if (failAfterWrite) failReads = true;
        return saved;
      }),
  };
  const f = await render({ storage });
  await type(control(page(), "Word target"), " 001200 ");
  failAfterWrite = true;
  await save("Word target");
  expect(
    f.services.manuscriptPages.field("book", ID, "wordTarget").state.get()
      .dirty,
  ).toBe(true);
  expect(page().textContent).toContain("Cannot read manuscript");
  expect(page().querySelector('[aria-label="book contents"]')).toBeNull();
  failReads = false;
  failAfterWrite = false;
  await act(async () => f.services.bible.refresh());
  expect(control<HTMLTextAreaElement>(page(), "Word target").value).toBe(
    "1200",
  );
  expect(pendingPageFields(f.services)).toBeNull();
});

test("unavailable containers keep closed-tab drafts recoverable until explicit discard", async () => {
  const f = await render();
  await type(control(page(), "Synopsis"), "Copy this plan");
  const story = (await loadStory(f.storage))._unsafeUnwrap();
  await act(async () => {
    (await saveStory(f.storage, { ...story, books: [] }))._unsafeUnwrap();
    await f.services.bible.refresh();
    await f.workspace.commands.closeTab(containerTab("book", ID));
    await f.router.navigate({ to: "/overview" });
  });
  const link = view.querySelector<HTMLAnchorElement>(
    '[aria-label="Unfinished"] a',
  );
  if (!link) throw Error("Missing recovery link");
  await act(async () => link.click());
  expect(view.textContent).toContain("This book is unavailable");
  expect(
    view.querySelector<HTMLTextAreaElement>(".collection-page textarea")?.value,
  ).toBe("Copy this plan");
  expect(
    view.querySelector<HTMLTextAreaElement>(".collection-page textarea")
      ?.readOnly,
  ).toBe(true);
  await act(async () => button(view, "Discard book edits").click());
  expect(preventSwitch(f.services)).toBeNull();
});

for (const width of [320, 860]) {
  test(`book and chapter links close the drawer while disclosure and planning retain it at ${width}px`, async () => {
    const { happyDOM } = window as unknown as {
      happyDOM: { setViewport(size: { width: number; height: number }): void };
    };
    happyDOM.setViewport({ width, height: 900 });
    try {
      const f = await render();
      const plan = (kind: "chapter" | "scene") =>
        act(async () => {
          control(page(), "New in Same").focus();
          f.services.sidebar.requestPlan({ kind, bookId: ID });
        });
      await plan("chapter");
      const form = view.querySelector<HTMLElement>(".manuscript-plan");
      if (!form) throw Error("Missing form");
      expect(
        view.querySelector(".workspace")?.hasAttribute("data-rail-open"),
      ).toBe(true);
      await type(control(form, "Title"), "Keep this pending plan");
      expect(document.activeElement).toBe(control(form, "Title"));
      const close = view.querySelector<HTMLButtonElement>(".drawer-shade");
      if (!close) throw Error("Missing drawer");
      await act(async () => close.click());
      expect(
        view.querySelector(".workspace")?.hasAttribute("data-rail-open"),
      ).toBe(false);
      await plan("scene");
      expect(
        view.querySelector(".workspace")?.hasAttribute("data-rail-open"),
      ).toBe(true);
      expect(document.activeElement).toBe(control(form, "Title"));
      expect(control<HTMLSelectElement>(form, "Kind").value).toBe("chapter");
      await plan("scene");
      expect(control<HTMLInputElement>(form, "Title").value).toBe(
        "Keep this pending plan",
      );
      const titleInput = control<HTMLInputElement>(form, "Title");
      await act(async () =>
        titleInput.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Escape",
            bubbles: true,
            cancelable: true,
          }),
        ),
      );
      expect(view.querySelector(".manuscript-plan")).toBeNull();
      expect(document.activeElement?.getAttribute("data-container-tab")).toBe(
        containerTab("book", ID),
      );
      const fold = view.querySelector<HTMLButtonElement>(
        '[aria-label="Show contents of Empty"]',
      );
      if (!fold) throw Error("No disclosure");
      await act(async () => fold.click());
      expect(fold.getAttribute("aria-expanded")).toBe("false");
      expect(f.router.state.location.pathname).toBe("/book");
      const link = [
        ...view.querySelectorAll<HTMLAnchorElement>(".container-title"),
      ].find((a) => a.textContent === "Empty");
      if (!link) throw Error("No title link");
      await act(async () => link.click());
      expect(f.router.state.location.pathname).toBe("/chapter");
      expect(f.router.state.location.search).toEqual({ id: "empty" });
      expect(
        view.querySelector(".workspace")?.hasAttribute("data-rail-open"),
      ).toBe(false);
    } finally {
      happyDOM.setViewport({ width: 1024, height: 900 });
    }
  });
}

test("chapter creation fills its own empty boundary while book creation stays a direct child", async () => {
  const f = await render({ path: "/chapter?id=empty" });
  await pick("New in Empty", "New scene");
  await until(() => !!view.querySelector(".prose"));
  const first = (await loadStory(f.storage))._unsafeUnwrap();
  const scene = first.scenes.find((s) => s.documentId);
  expect(scene?.chapterId).toBe("empty");
  expect(scene?.bookId).toBe(ID);
  expect(first.scenes.map((s) => s.id)).toEqual([
    "first",
    "direct",
    scene?.id ?? "",
    "last-scene",
    "removed",
    "root-scene",
    "loose",
  ]);
  expect(view.querySelector(".scene-number")?.textContent).toBe("3.1");
  await act(async () => f.router.navigate({ to: "/book", search: { id: ID } }));
  await pick("New in Same", "New scene");
  await until(
    () =>
      f.services.manuscript.state.get().kind === "ready" &&
      view.querySelector(".scene-number")?.textContent === "6.1",
  );
  const second = (await loadStory(f.storage))._unsafeUnwrap();
  const direct = second.scenes.find((s) => s.documentId && s.id !== scene?.id);
  expect(direct?.bookId).toBe(ID);
  expect(direct?.chapterId).toBeUndefined();
  expect(second.scenes.map((s) => s.id)).toEqual([
    "first",
    "direct",
    scene?.id ?? "",
    "last-scene",
    "removed",
    direct?.id ?? "",
    "root-scene",
    "loose",
  ]);
  await render({
    storage: f.storage,
    tabs: f.tabs,
    seed: false,
    path: "/chapter?id=empty",
  });
  expect(page().textContent).toContain("3.1");
  expect(page().textContent).not.toContain("SECRET");
});

test("editing a synopsis during a held committed creation keeps the book and offers its saved scene", async () => {
  const base = createMemoryStorage();
  const gate = deferred();
  let held = false;
  const storage: StorageAdapter = {
    ...base,
    close() {},
    batch: (writes) =>
      base.batch(writes).andThen((result) => {
        if (!writes.some((w) => w.kind === "saveDocument"))
          return okAsync(result);
        held = true;
        return ResultAsync.fromSafePromise(gate.promise).map(() => result);
      }),
  };
  const f = await render({ storage });
  await pick("New in Same", "New scene");
  await until(() => held);
  const synopsis = control<HTMLTextAreaElement>(page(), "Synopsis");
  await act(async () => synopsis.focus());
  await type(synopsis, "Keep editing here");
  await act(async () => gate.resolve());
  await until(() => !f.services.manuscript.creation.get().pending);
  expect(f.router.state.location.pathname).toBe("/book");
  expect(document.activeElement).toBe(synopsis);
  expect(synopsis.value).toBe("Keep editing here");
  const saved = f.services.manuscript.creation.get().saved;
  expect(saved).not.toBeNull();
  expect(button(view, "Open saved scene")).toBeDefined();
  // A normally completed departure is an independent new request, not retry.
  await pick("New in Same", "New scene");
  await until(() => !f.services.manuscript.creation.get().pending);
  expect((await base.documents.list())._unsafeUnwrap()).toHaveLength(2);
  expect(f.router.state.location.pathname).not.toBe(`/doc/${saved}`);
});

for (const width of [320, 860]) {
  test(`failed rail creation reveals the error and recovery outside the drawer at ${width}px`, async () => {
    const { happyDOM } = window as unknown as {
      happyDOM: { setViewport(size: { width: number; height: number }): void };
    };
    happyDOM.setViewport({ width, height: 900 });
    try {
      const base = createMemoryStorage();
      let failWrite = true;
      let failRead = false;
      const f = await render({
        storage: {
          ...base,
          close() {},
          batch: (writes) => {
            if (!writes.some((w) => w.kind === "saveDocument"))
              return base.batch(writes);
            if (failWrite)
              return errAsync({
                kind: "failure",
                operation: "save",
                message: "Disk full",
                cause: null,
              });
            return base.batch(writes).map((value) => {
              failRead = true;
              return value;
            });
          },
          documents: {
            ...base.documents,
            list: () =>
              failRead
                ? errAsync({
                    kind: "failure",
                    operation: "list",
                    message: "Read failed",
                    cause: null,
                  })
                : base.documents.list(),
          },
        },
      });
      const toggle = view.querySelector<HTMLButtonElement>(".rail-toggle");
      if (!toggle) throw Error("Missing drawer toggle");
      for (const expected of ["Disk full", "Open saved scene"]) {
        await act(async () => toggle.click());
        const trigger = button(
          view.querySelector(".rail") ?? view,
          "New scene",
        );
        await act(async () => {
          trigger.focus();
          trigger.click();
        });
        await until(() => !f.services.manuscript.creation.get().pending);
        expect(view.querySelector("[data-rail-open]")).toBeNull();
        expect(
          view.querySelector(".scene-creation-notice")?.textContent,
        ).toContain(expected);
        failWrite = false;
      }
      expect(view.textContent).not.toContain("Disk full");
      expect((await base.documents.list())._unsafeUnwrap()).toHaveLength(1);
    } finally {
      happyDOM.setViewport({ width: 1024, height: 900 });
    }
  });

  test(`New scene closes the phone drawer and selects its title at ${width}px`, async () => {
    const { happyDOM } = window as unknown as {
      happyDOM: { setViewport(size: { width: number; height: number }): void };
    };
    happyDOM.setViewport({ width, height: 900 });
    try {
      const f = await render();
      const toggle = view.querySelector<HTMLButtonElement>(".rail-toggle");
      if (!toggle) throw Error("Missing drawer toggle");
      await act(async () => toggle.click());
      expect(
        view.querySelector(".workspace")?.hasAttribute("data-rail-open"),
      ).toBe(true);
      await act(async () =>
        button(view.querySelector(".rail") ?? view, "New scene").click(),
      );
      await until(
        () => !!view.querySelector('.document-head input[aria-label="Title"]'),
      );
      expect(
        view.querySelector(".workspace")?.hasAttribute("data-rail-open"),
      ).toBe(false);
      const title = control<HTMLInputElement>(view, "Title");
      expect(document.activeElement).toBe(title);
      expect([title.selectionStart, title.selectionEnd]).toEqual([
        0,
        title.value.length,
      ]);
      expect((await f.storage.documents.list())._unsafeUnwrap()).toHaveLength(
        1,
      );
    } finally {
      happyDOM.setViewport({ width: 1024, height: 900 });
    }
  });
}

test("a stale page refuses a removed parent and follows a chapter's current stored book", async () => {
  const f = await render({ path: "/chapter?id=empty" });
  const initial = (await loadStory(f.storage))._unsafeUnwrap();
  (
    await saveStory(f.storage, {
      ...initial,
      chapters: initial.chapters.map((c) => {
        if (c.id !== "empty") return c;
        const { bookId: _parent, ...root } = c;
        return root;
      }),
    })
  )._unsafeUnwrap();
  // The page still has the old book. The serialized creation checks the current chapter.
  await pick("New in Empty", "New scene");
  await until(() => !!view.querySelector(".prose"));
  const created = (await loadStory(f.storage))
    ._unsafeUnwrap()
    .scenes.find((s) => s.documentId);
  expect(created?.chapterId).toBe("empty");
  expect(created?.bookId).toBeUndefined();
  await act(async () => f.router.navigate({ to: "/book", search: { id: ID } }));
  const current = (await loadStory(f.storage))._unsafeUnwrap();
  (
    await saveStory(f.storage, {
      ...current,
      books: current.books.filter((b) => b.id !== ID),
    })
  )._unsafeUnwrap();
  await pick("New in Same", "New scene");
  expect(view.querySelector(".scene-creation-notice")?.textContent).toContain(
    "The chosen book is unavailable",
  );
  expect((await f.storage.documents.list())._unsafeUnwrap()).toHaveLength(1);
});
