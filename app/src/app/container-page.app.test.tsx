import { afterEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import type { StoryCommand } from "~/story/commands";
import { executeStoryCommand, loadStory, saveStory } from "~/story/store";
import {
  chooseMenuItem,
  clickRow,
  menuLabels,
  nameRow,
  openMenu,
  press as pressKey,
  railLines,
  railRow,
  railRows,
  rowMenu,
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
const page = () => view.querySelector<HTMLElement>(".manuscript-page") ?? view;
/** Opens the menu a page's control names, and picks from it. */
/** The one thing a chapter adds is its button's own work, with no menu. */
async function press(control: string) {
  const button = page().querySelector<HTMLButtonElement>(
    `[aria-label="${control}"]`,
  );
  if (!button) throw Error(control);
  await act(async () => button.click());
}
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
/** Types a name on the page and leaves it, which saves it. */
async function rename(label: string, name: string) {
  const field = control<HTMLInputElement>(page(), label);
  await act(async () => field.focus());
  await type(field, name);
  await act(async () => field.blur());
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
    "1Direct",
    "Empty",
    "3.1Last",
    "Removed only",
  ])
    expect(text).toContain(value);
  expect(text).not.toContain("SECRET");
  expect(text).not.toContain("Unassigned");
  expect(text.indexOf("Direct")).toBeLessThan(text.indexOf("Empty"));
  expect(view.querySelector(".tab .lucide-book-open")).not.toBeNull();
  const before = f.router.state.location.href;
  // Three chapters share a name, and fold apart.
  const same = () =>
    railRows(view).filter((row) => row.getAttribute("aria-label") === "Same");
  await act(async () =>
    same()[1]?.querySelector<HTMLElement>(".rail-fold")?.click(),
  );
  expect(f.router.state.location.href).toBe(before);
  expect(same().map((row) => row.getAttribute("aria-expanded"))).toEqual([
    "true",
    "false",
    "true",
  ]);
  await act(async () =>
    railRows(view)
      .find((row) => row.dataset.row === `chapter:${CHAPTER}`)
      ?.querySelector("a")
      ?.click(),
  );
  expect(activeTab(f.workspace.tabs.get())).toBe(
    containerTab("chapter", CHAPTER),
  );
  expect(control<HTMLInputElement>(page(), "Chapter title").value).toBe("Same");
  expect(view.querySelector(".tab .lucide-bookmark")).not.toBeNull();
  expect(f.workspace.tabs.get().preview).toBe(containerTab("chapter", CHAPTER));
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
  await act(async () => f.router.navigate({ to: "/overview" }));
  expect(view.querySelector(".manuscript-page")).toBeNull();
  expect(preventSwitch(f.services)).toContain("manuscript fields");
  await act(async () => f.router.history.back());
  expect(control<HTMLTextAreaElement>(page(), "Synopsis").value).toBe(
    "Shared draft",
  );
  await save("Synopsis");
  await until(() => pendingPageFields(f.services) === null);
  const restored = await render({
    storage: f.storage,
    tabs: f.tabs,
    path: "/",
    seed: false,
  });
  expect(restored.workspace.tabs.get().active).toBe(
    f.workspace.tabs.get().active,
  );
  expect(control<HTMLTextAreaElement>(page(), "Synopsis").value).toBe(
    "Shared draft",
  );
  // A cleared name keeps the old one, as in the sidebar.
  await rename("Book title", "");
  expect(control<HTMLInputElement>(page(), "Book title").value).toBe(
    stored.books[0]?.title ?? "",
  );
  for (const label of [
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
  expect(stored.books[0]?.title).toBe("Renamed");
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

test("moving and renaming from the page's own menu touch nothing else of the book", async () => {
  const f = await render();
  const book = async () =>
    (await loadStory(f.storage))._unsafeUnwrap().books.find((b) => b.id === ID);
  await type(control(page(), "Notes"), "Unfinished notes");
  await type(control(page(), "Book title"), "Keeper");
  await save("Book title");
  expect((await book())?.title).toBe("Keeper");
  await pressKey(railRow(view, "Keeper"), "F2");
  await nameRow(view, "Harbour");
  await until(
    () => control<HTMLInputElement>(page(), "Book title").value === "Harbour",
  );
  expect((await book())?.title).toBe("Harbour");
  expect(control<HTMLTextAreaElement>(page(), "Notes").value).toBe(
    "Unfinished notes",
  );
  // A book with something unfinished on its page isn't deleted under it.
  await openMenu(page(), "Actions for Harbour");
  await chooseMenuItem("Delete book…");
  expect(document.querySelector("dialog.confirm")).toBeNull();
  expect(document.querySelector(".toast")?.textContent).toContain(
    "Save or discard the unfinished fields of “Harbour”",
  );
  expect(await book()).toBeDefined();
});

test("leaving a sidebar name for the page saves it, and the title saved on the page then replaces it", async () => {
  const f = await render();
  const title = async () =>
    (await loadStory(f.storage))._unsafeUnwrap().books[0]?.title;
  await pressKey(railRow(view, "Same"), "F2");
  const field = view.querySelector<HTMLInputElement>(".rail .inline-rename");
  if (!field) throw Error("No field");
  await type(field, "Sidebar title");
  const input = control<HTMLInputElement>(page(), "Book title");
  await act(async () => input.focus());
  await until(() => railLines(view)[0] === "Sidebar title");
  expect(await title()).toBe("Sidebar title");
  await rename("Book title", "Page title");
  expect(await title()).toBe("Page title");
  expect(railLines(view)[0]).toBe("Page title");
});

test("a half-typed sidebar name survives its page closing and blocks checkout until it is let go", async () => {
  const f = await render();
  await pressKey(railRow(view, "Same"), "F2");
  const field = () =>
    view.querySelector<HTMLInputElement>(".rail .inline-rename");
  const input = field();
  if (!input) throw Error("No field");
  // Only open, it holds nothing back.
  expect(preventSwitch(f.services)).toBeNull();
  await type(input, "Keep this name");
  await act(async () => f.router.navigate({ to: "/overview" }));
  expect(field()?.value).toBe("Keep this name");
  expect(preventSwitch(f.services)).toContain("unfinished names");
  expect(pendingPageFields(f.services)).toBe("names");
  await pressKey(field() as HTMLInputElement, "Escape");
  expect(preventSwitch(f.services)).toBeNull();
  expect(pendingPageFields(f.services)).toBeNull();

  // Nor does a name whose book has gone, with no row left to settle it on.
  await pressKey(railRow(view, "Same"), "F2");
  await type(field() as HTMLInputElement, "Too late");
  const story = (await loadStory(f.storage))._unsafeUnwrap();
  await act(async () => {
    (await saveStory(f.storage, { ...story, books: [] }))._unsafeUnwrap();
    await f.services.bible.refresh();
  });
  expect(field()).toBeNull();
  expect(preventSwitch(f.services)).toBeNull();
});

test("a new chapter opens to be named, moves from its page, and a planned scene there starts exactly once", async () => {
  const f = await render({ seed: false });
  const run = async (command: StoryCommand) =>
    act(async () => {
      (await f.services.bible.execute(command))._unsafeUnwrap();
      await f.services.bible.refresh();
    });
  const stored = async () => (await loadStory(f.storage))._unsafeUnwrap();
  await run({ type: "addBook", id: ID, title: "Book" });
  for (const title of ["One", "Two", "Three"]) {
    await act(async () =>
      f.router.navigate({ to: "/book", search: { id: ID } }),
    );
    await openMenu(page(), "New scene or chapter in Book");
    await chooseMenuItem("New chapter");
    await until(() => page().getAttribute("aria-label") === "Chapter page");
    await type(control(page(), "Chapter title"), title);
    await save("Chapter title");
  }
  let story = await stored();
  expect(railLines(view, "Manuscript")).toEqual([
    "Book",
    "  One",
    "  Two",
    "  Three",
  ]);
  expect(story.chapters.map((c) => [c.title, c.bookId]).sort()).toEqual([
    ["One", ID],
    ["Three", ID],
    ["Two", ID],
  ]);
  expect((await f.storage.documents.list())._unsafeUnwrap()).toHaveLength(0);
  const three = story.chapters.find((c) => c.title === "Three");
  if (!three) throw Error("Missing chapter");
  await openMenu(page(), "Actions for Three");
  await chooseMenuItem("Move up");
  await until(() => railLines(view, "Manuscript")[2] === "  Three");
  await run({ type: "addScene", id: "middle", title: "Middle", summary: "" });
  await run({
    type: "moveScene",
    id: "middle",
    index: 0,
    bookId: ID,
    chapterId: three.id,
  });
  expect(page().textContent).toContain("2.1Middle");
  await act(async () => button(page(), "Start writing").click());
  story = await stored();
  const documentId = story.scenes[0]?.documentId;
  expect(story.scenes.map((s) => s.id)).toEqual(["middle"]);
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
  expect(page().textContent).toContain("2.1Middle");
  expect((await stored()).scenes[0]?.documentId).toBe(documentId);
});

test("missing containers and missing parents remain useful, and readers cannot write", async () => {
  const f = await render({ readOnly: true });
  expect(control<HTMLInputElement>(page(), "Book title").readOnly).toBe(true);
  expect(page().textContent).not.toContain("Start writing");
  expect(page().textContent).not.toContain("New scene");
  // All a reader can do with a book is take a copy.
  await openMenu(page(), "Actions for");
  expect(menuLabels()).toEqual(["Download manuscript…"]);
  await pressKey(document.activeElement ?? view, "Escape");
  expect(page().textContent).not.toContain("SECRET");
  await f.services.manuscriptPages.save("book", ID, "title");
  await act(async () =>
    f.router.navigate({ to: "/chapter", search: { id: "missing" } }),
  );
  expect(view.textContent).toContain("This chapter is unavailable");
  expect(
    view.querySelector(".tab[data-active='true'] .tab-title")?.textContent,
  ).toContain("Missing chapter");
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

test("a chapter whose book is gone can be moved out of every book", async () => {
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
  await openMenu(page(), "Actions for Empty");
  await chooseMenuItem("Move to book");
  expect(menuLabels()).toContain("Outside every book");
  await chooseMenuItem("Outside every book");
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
  expect(page().textContent).toContain("3.1Last");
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
  test(`book and chapter links close the drawer while folding and naming keep it open at ${width}px`, async () => {
    const { happyDOM } = window as unknown as {
      happyDOM: { setViewport(size: { width: number; height: number }): void };
    };
    happyDOM.setViewport({ width, height: 900 });
    try {
      const f = await render();
      const open = () =>
        view.querySelector(".workspace")?.hasAttribute("data-rail-open");
      await act(async () =>
        view.querySelector<HTMLButtonElement>(".rail-toggle")?.click(),
      );
      expect(open()).toBe(true);
      // Named where it stands, in the drawer.
      await rowMenu(view, "Same", "New chapter");
      await until(() => view.querySelector(".rail .inline-rename") !== null);
      expect(open()).toBe(true);
      await nameRow(view, "Afterword");
      await until(() => railLines(view, "Manuscript").includes("  Afterword"));
      expect(document.activeElement).toBe(railRow(view, "Afterword"));
      const chapter = () =>
        railRows(view).find((row) => row.dataset.row === `chapter:${CHAPTER}`);
      await act(async () =>
        chapter()?.querySelector<HTMLElement>(".rail-fold")?.click(),
      );
      expect(chapter()?.getAttribute("aria-expanded")).toBe("false");
      // An empty chapter has nothing to fold.
      expect(railRow(view, "Empty").hasAttribute("aria-expanded")).toBe(false);
      expect(f.router.state.location.pathname).toBe("/book");
      expect(open()).toBe(true);
      await clickRow(view, "Empty");
      expect(f.router.state.location.pathname).toBe("/chapter");
      expect(f.router.state.location.search).toEqual({ id: "empty" });
      expect(open()).toBe(false);
    } finally {
      happyDOM.setViewport({ width: 1024, height: 900 });
    }
  });
}

test("chapter creation fills its own empty boundary while book creation stays a direct child", async () => {
  const f = await render({ path: "/chapter?id=empty" });
  await press("New scene in Empty");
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
  expect(view.querySelector(".scene-number")?.textContent).toBe("2.1");
  await act(async () => f.router.navigate({ to: "/book", search: { id: ID } }));
  await pick("New scene or chapter in Same", "New scene");
  await until(
    () =>
      f.services.manuscript.state.get().kind === "ready" &&
      view.querySelector(".scene-number")?.textContent === "2",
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
  expect(page().textContent).toContain("2.1");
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
  await pick("New scene or chapter in Same", "New scene");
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
  await pick("New scene or chapter in Same", "New scene");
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
      for (const expected of ["out of space", "Open saved scene"]) {
        await act(async () => toggle.click());
        await openMenu(view, "New scene or chapter");
        await chooseMenuItem("New scene");
        await until(() => !f.services.manuscript.creation.get().pending);
        expect(view.querySelector("[data-rail-open]")).toBeNull();
        expect(
          view.querySelector(".scene-creation-notice")?.textContent,
        ).toContain(expected);
        failWrite = false;
      }
      expect(view.textContent).not.toContain("out of space");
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
      await openMenu(view, "New scene or chapter");
      await chooseMenuItem("New scene");
      await until(
        () =>
          !!view.querySelector('.document-head textarea[aria-label="Title"]'),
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
  await press("New scene in Empty");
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
  await pick("New scene or chapter in Same", "New scene");
  expect(view.querySelector(".scene-creation-notice")?.textContent).toContain(
    "The chosen book is unavailable",
  );
  expect((await f.storage.documents.list())._unsafeUnwrap()).toHaveLength(1);
});
