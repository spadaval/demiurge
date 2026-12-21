/**
 * A real world, not the demo: an empty store, no layer fixtures. Scenes are
 * made with New scene, read from the story bible, and carry its apparatus.
 */
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import type { StoryCommand } from "~/story/commands";
import { executeStoryCommand, loadStory } from "~/story/store";
import { refLabel } from "~/story/touches";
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

const sceneRows = (view: HTMLElement) =>
  [...view.querySelectorAll(".scene-list .scene-row")].map((row) =>
    [
      row.querySelector(".scene-position")?.textContent,
      row.querySelector(".scene-title")?.textContent,
    ].join(" "),
  );

async function newScene(view: HTMLElement) {
  const before = sceneRows(view).length;
  await act(async () => button(view, "New scene").click());
  await until(
    () =>
      sceneRows(view).length > before && view.querySelector(".prose") !== null,
  );
}

test("New scene in a fresh world makes a bible scene with its prose, first in reading order", async () => {
  const { view, services, router, storage } = await renderWorld();
  // An empty manuscript prints no empty sentence in the sidebar.
  expect(view.querySelector(".rail")?.textContent).not.toContain("No scenes");

  await newScene(view);
  const story = (await loadStory(storage))._unsafeUnwrap();
  expect(story.scenes).toHaveLength(1);
  const [scene] = story.scenes;
  const documentId = scene?.documentId ?? "";
  expect((await storage.documents.load(documentId)).isOk()).toBe(true);
  expect(router.state.location.pathname).toBe(`/doc/${documentId}`);
  expect(sceneRows(view)).toEqual(["1 Untitled"]);

  await newScene(view);
  expect(sceneRows(view)).toEqual(["1 Untitled", "2 Untitled"]);
  const state = services.manuscript.state.get();
  expect(state.kind === "ready" && [...state.view.scenes.keys()]).toEqual(
    (await loadStory(storage))
      ._unsafeUnwrap()
      .scenes.flatMap((s) => (s.documentId ? [s.documentId] : [])),
  );
});

test("documents that are no scene's prose are listed apart from the reading order", async () => {
  const storage = createMemoryStorage();
  (
    await storage.documents.save({
      id: "draft",
      title: "Loose draft",
      content: [{ type: "p", id: "p", children: [{ text: "" }] }],
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  const { view } = await renderWorld(storage);
  await newScene(view);
  const drafts = view.querySelector("#sidebar-drafts")?.parentElement;
  expect(drafts?.querySelector("h3")?.textContent).toBe("Drafts");
  expect(drafts?.textContent).toContain("Loose draft");
  expect(sceneRows(view)).toEqual(["1 Untitled"]);
});

test("a New scene that can't be stored leaves neither a document nor a scene", async () => {
  const storage = createMemoryStorage();
  const failing: StorageAdapter = {
    ...storage,
    batch: () =>
      errAsync({
        kind: "failure",
        operation: "save",
        message: "The disk is full",
        cause: null,
      }),
    // The connection closes a store that failed before reopening it; keep
    // this one readable for the checks below.
    close: () => {},
  };
  const { view } = await renderWorld(failing);
  await act(async () => button(view, "New scene").click());
  await until(() => view.querySelector(".notice-error") !== null);
  expect(view.querySelector(".notice-error")?.textContent).toContain(
    "The disk is full",
  );
  expect((await storage.documents.list())._unsafeUnwrap()).toEqual([]);
  expect((await loadStory(storage))._unsafeUnwrap().scenes).toEqual([]);
  expect(sceneRows(view)).toEqual([]);
});

test("a scene with no speakers starts with no layer on; the bible's apparatus is live", async () => {
  const { view, services, storage } = await renderWorld();
  await newScene(view);
  expect(view.querySelector(".layers-button")?.textContent).toBe("Layers▾");
  await act(async () =>
    view.querySelector<HTMLButtonElement>(".layers-button")?.click(),
  );
  const toggle = (layer: string) =>
    view.querySelector(`.layers-popover [data-layer="${layer}"]`);
  expect(toggle("speakers")?.getAttribute("aria-pressed")).toBe("false");
  expect(
    [...view.querySelectorAll(".layers-popover [aria-pressed=true]")].length,
  ).toBe(0);
  expect(
    view.querySelector(".sheet")?.hasAttribute("data-layer-speakers"),
  ).toBe(false);

  // Placing the scene in time through the bible reaches the stamp, the
  // chronology spark and the Time layer's notes.
  const id = (await loadStory(storage))._unsafeUnwrap().scenes[0]?.id ?? "";
  const commands: StoryCommand[] = [
    { type: "addEvent", id: "storm", label: "The storm", summary: "" },
    {
      type: "setPosition",
      event: "storm",
      frame: "world",
      position: { start: 1203, end: 1204 },
    },
    { type: "setSceneEvents", id, depicts: ["storm"] },
  ];
  for (const command of commands) {
    await act(async () => {
      (await services.bible.execute(command))._unsafeUnwrap();
      await services.bible.refresh();
    });
  }
  await until(() => view.querySelector(".spark-point") !== null);
  expect(view.querySelector(".stamp")?.textContent).toContain("1203");
  expect(view.querySelectorAll(".spark-point")).toHaveLength(1);
  expect(
    view.querySelectorAll('.gloss-note[data-layer="time"]').length,
  ).toBeGreaterThan(0);

  await act(async () => (toggle("time") as HTMLButtonElement).click());
  expect(toggle("time")?.getAttribute("aria-pressed")).toBe("true");
  expect(toggle("speakers")?.getAttribute("aria-pressed")).toBe("false");
});

const DEMO_TREE = [
  "Book One",
  "  Chapter I",
  "    1.1 The Drowned Archive",
  "  Chapter II",
  "    2.1 Ardelia",
  "  Chapter III",
  "    3.1 What the Tide Kept",
  "    3.2 The Winter Seal",
  "  Chapter IV",
  "    4.1 Night Market",
  "    4.2 The Sealed Door",
  "    4.3 Aldric's Answer",
  "  Chapter V",
  "    5.1 Undertow",
];
const DEMO_CHAPTER = "Chapter III";
const DEMO_FOLDED = [
  ...DEMO_TREE.slice(0, 5),
  "  Chapter III +",
  ...DEMO_TREE.slice(8),
];
const DEMO_AFTER_FOLD = "Night Market";

/** The Story's tree as lines, two spaces a level; a folded row ends in "+". */
const storyTree = (view: HTMLElement) =>
  [
    ...view.querySelectorAll<HTMLElement>(
      ".scene-list > li > .container-row, .scene-list > li > .scene-row",
    ),
  ].map((row) => {
    const level = Number.parseInt(row.style.getPropertyValue("--depth"), 10);
    const text = row.classList.contains("container-row")
      ? `${row.textContent}${row.querySelector(".tree-fold")?.getAttribute("aria-expanded") === "false" ? " +" : ""}`
      : `${row.querySelector(".scene-position")?.textContent} ${row.querySelector(".scene-title")?.textContent}`;
    return `${"  ".repeat(level)}${text}`;
  });

const fold = (view: HTMLElement, title: string) => {
  const row = [...view.querySelectorAll<HTMLButtonElement>(".tree-fold")].find(
    (b) => b.getAttribute("aria-label") === `Show contents of ${title}`,
  );
  if (!row) throw new Error(`No ${title} row`);
  return row;
};

test("the demo's Story reads its bible as Book › Chapter › Scene, and books and chapters fold", async () => {
  const { seedDemoWorld } = await import("~/demo/ninefold");
  const demo = await seedDemoWorld("w", { allLayers: false });
  const { view, services } = await renderWorld(demo.storage);
  expect(storyTree(view)).toEqual(DEMO_TREE);
  const points = () => view.querySelectorAll(".spark-point").length;
  const before = points();

  // A chapter folds from its row, a native button (so Enter and Space too).
  const chapter = fold(view, DEMO_CHAPTER);
  expect(chapter.tagName).toBe("BUTTON");
  await act(async () => chapter.click());
  expect(storyTree(view)).toEqual(DEMO_FOLDED);
  // Its scenes leave the spark too, and the rest stay on their rows.
  expect(points()).toBeLessThan(before);
  const rows = [...view.querySelectorAll(".scene-list > li")];
  const after = rows.findIndex((li) =>
    li.textContent?.includes(DEMO_AFTER_FOLD),
  );
  const point = [...view.querySelectorAll(".spark-point")].find(
    (circle) => Number(circle.getAttribute("cy")) === after * 32 + 16,
  );
  expect(point).toBeDefined();
  expect([...services.sidebar.get().foldedTree]).toHaveLength(1);

  // The book folds to its one row.
  await act(async () => fold(view, "Book One").click());
  expect(storyTree(view)).toEqual(["Book One +"]);
  expect(view.querySelector(".spark")).toBeNull();
  await act(async () => fold(view, "Book One").click());
  await act(async () => fold(view, DEMO_CHAPTER).click());
  expect(storyTree(view)).toEqual(DEMO_TREE);
});

const story = async (storage: StorageAdapter) =>
  (await loadStory(storage))._unsafeUnwrap();

const sceneIds = (services: AppServices) => {
  const state = services.manuscript.state.get();
  return state.kind === "ready" ? [...state.view.scenes.keys()] : [];
};

/** `storage`, holding or refusing writes to the story bible while told to. */
function faulty(storage: StorageAdapter) {
  const story = {
    refuse: false,
    hold: null as Promise<void> | null,
    held: false,
  };
  const adapter: StorageAdapter = {
    ...storage,
    batch: (writes) => {
      if (!writes.some((w) => w.kind === "saveStoryRecord")) {
        return storage.batch(writes);
      }
      if (story.refuse) {
        return errAsync({
          kind: "failure",
          operation: "save",
          message: "The bible can't be saved",
          cause: null,
        });
      }
      const hold = story.hold;
      if (hold === null) return storage.batch(writes);
      story.hold = null;
      story.held = true;
      return ResultAsync.fromSafePromise(hold).andThen(() =>
        storage.batch(writes),
      );
    },
    close: () => {},
  };
  return { adapter, story };
}

/** Types `title` into the title field and leaves it, as the writer does. */
async function typeTitle(
  view: HTMLElement,
  title: string,
  { leave = true }: { leave?: boolean } = {},
) {
  const field = view.querySelector<HTMLInputElement>(".title-field");
  if (!field) throw new Error("No title field");
  await act(async () => field.focus());
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(field, title);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  if (leave) await act(async () => field.blur());
}

/** The names the scene shows by: rail, tab, title field, bible label. */
async function shownNames(view: HTMLElement, storage: StorageAdapter) {
  const [scene] = (await story(storage)).scenes;
  return {
    rail: sceneRows(view),
    tab: view.querySelector(".tab[data-active=true] .tab-title")?.textContent,
    field: view.querySelector<HTMLInputElement>(".title-field")?.value,
    bible: refLabel(await story(storage), {
      kind: "scene",
      id: scene?.id ?? "",
    }),
  };
}

test("naming a scene in its title field renames the scene, and it reloads by that name", async () => {
  const storage = createMemoryStorage();
  const { view, workspace } = await renderWorld(storage);
  await newScene(view);
  await typeTitle(view, "The storm");
  await until(() => sceneRows(view).includes("1 The storm"));
  expect(await shownNames(view, storage)).toEqual({
    rail: ["1 The storm"],
    tab: "1 The storm",
    field: "The storm",
    bible: "The storm",
  });
  await act(async () => workspace.flushAll());
  act(() => root?.unmount());
  container?.remove();

  // Reloaded, with the scene's tab open again.
  const again = await renderWorld(storage);
  const [scene] = (await story(storage)).scenes;
  await act(async () => {
    await again.router.navigate({
      to: "/doc/$documentId",
      params: { documentId: scene?.documentId ?? "" },
    });
  });
  await until(() => again.view.querySelector(".title-field") !== null);
  expect(await shownNames(again.view, storage)).toEqual({
    rail: ["1 The storm"],
    tab: "1 The storm",
    field: "The storm",
    bible: "The storm",
  });
});

test("a scene renamed in the bible shows by its new name everywhere", async () => {
  const storage = createMemoryStorage();
  const { view, services } = await renderWorld(storage);
  await newScene(view);
  const [scene] = (await story(storage)).scenes;
  await act(async () => {
    (
      await services.bible.execute({
        type: "updateScene",
        id: scene?.id ?? "",
        title: "Landfall",
      })
    )._unsafeUnwrap();
    await services.bible.refresh();
  });
  await until(() => sceneRows(view).includes("1 Landfall"));
  expect(await shownNames(view, storage)).toEqual({
    rail: ["1 Landfall"],
    tab: "1 Landfall",
    field: "Landfall",
    bible: "Landfall",
  });
});

test("two overlapping renames end on the newer name", async () => {
  const storage = createMemoryStorage();
  const { adapter, story: bibleWrites } = faulty(storage);
  const { view, services } = await renderWorld(adapter);
  await newScene(view);
  const documentId = sceneIds(services)[0] ?? "";
  let release = () => {};
  bibleWrites.hold = new Promise((resolve) => {
    release = () => resolve();
  });
  let first: PromiseLike<unknown> = Promise.resolve();
  await act(async () => {
    first = services.manuscript
      .rename(documentId, "First title")
      .then((r) => r);
  });
  await until(() => bibleWrites.held);
  let second: PromiseLike<unknown> = Promise.resolve();
  await act(async () => {
    second = services.manuscript
      .rename(documentId, "Second title")
      .then((r) => r);
  });
  await act(async () => {
    release();
    await Promise.all([first, second]);
    await services.bible.refresh();
  });
  await until(() => sceneRows(view).includes("1 Second title"));
  expect(await shownNames(view, adapter)).toEqual({
    rail: ["1 Second title"],
    tab: "1 Second title",
    field: "Second title",
    bible: "Second title",
  });
});

test("a rename the bible can't save is shown, and no view takes the name", async () => {
  const storage = createMemoryStorage();
  const { adapter, story: bibleWrites } = faulty(storage);
  const { view } = await renderWorld(adapter);
  await newScene(view);
  bibleWrites.refuse = true;
  await typeTitle(view, "The storm");
  await until(() => view.querySelector(".save-problem") !== null);
  expect(view.querySelector(".save-problem")?.textContent).toContain(
    "The name was not saved. The bible can't be saved",
  );
  // The field keeps what was typed, beside the alert; nothing else takes it.
  const { field: _, ...shown } = await shownNames(view, adapter);
  expect(shown).toEqual({
    rail: ["1 Untitled"],
    tab: "1 Untitled",
    bible: "Untitled",
  });

  // Saved on a later try, and the problem goes.
  bibleWrites.refuse = false;
  await typeTitle(view, "The storm.");
  await until(() => view.querySelector(".save-problem") === null);
  expect((await shownNames(view, adapter)).bible).toBe("The storm.");
});

test("removing a scene keeps its prose out of Drafts", async () => {
  const storage = createMemoryStorage();
  const { view, services } = await renderWorld(storage);
  await newScene(view);
  const [scene] = (await story(storage)).scenes;
  await act(async () => {
    (
      await services.bible.execute({ type: "removeScene", id: scene?.id ?? "" })
    )._unsafeUnwrap();
    await services.bible.refresh();
  });
  await until(() => sceneRows(view).length === 0);
  expect(view.querySelector("#sidebar-drafts")).toBeNull();
  expect((await storage.documents.load(scene?.documentId ?? "")).isOk()).toBe(
    true,
  );
});

test("a finished rename leaves newer typing in the title field alone", async () => {
  const storage = createMemoryStorage();
  const { adapter, story: bibleWrites } = faulty(storage);
  const { view, workspace } = await renderWorld(adapter);
  await newScene(view);
  let release = () => {};
  bibleWrites.hold = new Promise((resolve) => {
    release = () => resolve();
  });
  await typeTitle(view, "First title");
  await until(() => bibleWrites.held);
  await typeTitle(view, "Second title in progress", { leave: false });
  await act(async () => release());
  await until(() => sceneRows(view).includes("1 First title"));
  await settle();
  expect(view.querySelector<HTMLInputElement>(".title-field")?.value).toBe(
    "Second title in progress",
  );
  await act(async () =>
    view.querySelector<HTMLInputElement>(".title-field")?.blur(),
  );
  await until(() => sceneRows(view).includes("1 Second title in progress"));
  await act(async () => workspace.flushAll());
  expect((await story(storage)).scenes[0]?.title).toBe(
    "Second title in progress",
  );
});

test("renaming back to the shown name while a rename is held is kept", async () => {
  const storage = createMemoryStorage();
  const { adapter, story: bibleWrites } = faulty(storage);
  const { view, services } = await renderWorld(adapter);
  await newScene(view);
  const documentId = sceneIds(services)[0] ?? "";

  // Through the service.
  let release = () => {};
  bibleWrites.hold = new Promise((resolve) => {
    release = () => resolve();
  });
  let first: PromiseLike<unknown> = Promise.resolve();
  await act(async () => {
    first = services.manuscript
      .rename(documentId, "First title")
      .then((r) => r);
  });
  await until(() => bibleWrites.held);
  let back: PromiseLike<unknown> = Promise.resolve();
  await act(async () => {
    back = services.manuscript.rename(documentId, "Untitled").then((r) => r);
  });
  await act(async () => {
    release();
    await Promise.all([first, back]);
    await services.bible.refresh();
  });
  expect((await story(storage)).scenes[0]?.title).toBe("Untitled");

  // Through the field.
  bibleWrites.held = false;
  bibleWrites.hold = new Promise((resolve) => {
    release = () => resolve();
  });
  await typeTitle(view, "First title");
  await until(() => bibleWrites.held);
  await typeTitle(view, "Untitled");
  await act(async () => release());
  await until(() => sceneRows(view).includes("1 Untitled"));
  await settle();
  expect((await story(storage)).scenes[0]?.title).toBe("Untitled");
  expect(sceneRows(view)).toEqual(["1 Untitled"]);
  expect(view.querySelector<HTMLInputElement>(".title-field")?.value).toBe(
    "Untitled",
  );
});

test("a failed title can be retried unchanged", async () => {
  for (const retry of ["Enter", "blur"] as const) {
    const storage = createMemoryStorage();
    const { adapter, story: bibleWrites } = faulty(storage);
    const { view } = await renderWorld(adapter);
    await newScene(view);
    bibleWrites.refuse = true;
    await typeTitle(view, "The storm");
    await until(() => view.querySelector(".save-problem") !== null);
    expect((await story(storage)).scenes[0]?.title).toBe("Untitled");

    // Writes work again; the same text is committed again.
    bibleWrites.refuse = false;
    const field = view.querySelector<HTMLInputElement>(".title-field");
    if (!field) throw new Error("No title field");
    await act(async () => field.focus());
    if (retry === "Enter") {
      await act(async () =>
        field.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
        ),
      );
    } else {
      await act(async () => field.blur());
    }
    await until(
      () =>
        sceneRows(view).includes("1 The storm") &&
        view.querySelector(".save-problem") === null,
    );
    expect(await shownNames(view, storage)).toEqual({
      rail: ["1 The storm"],
      tab: "1 The storm",
      field: "The storm",
      bible: "The storm",
    });
    expect(view.querySelector(".save-problem")).toBeNull();

    // Reloaded.
    const [scene] = (await story(storage)).scenes;
    act(() => root?.unmount());
    container?.remove();
    const again = await renderWorld(storage);
    await act(async () => {
      await again.router.navigate({
        to: "/doc/$documentId",
        params: { documentId: scene?.documentId ?? "" },
      });
    });
    await until(() => again.view.querySelector(".title-field") !== null);
    expect(await shownNames(again.view, storage)).toEqual({
      rail: ["1 The storm"],
      tab: "1 The storm",
      field: "The storm",
      bible: "The storm",
    });
    act(() => root?.unmount());
    container?.remove();
  }
});

// Two panes, as `panes.app.test.tsx` lays them out: the main area is wide
// enough to split.
const realRect = HTMLElement.prototype.getBoundingClientRect;
beforeEach(() => {
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const rect = realRect.call(this);
    if (!this.classList.contains("panes")) return rect;
    return { ...rect.toJSON(), width: 1600, right: 1600 } as DOMRect;
  };
});
afterEach(() => {
  HTMLElement.prototype.getBoundingClientRect = realRect;
});

const panes = (view: HTMLElement) => [
  ...view.querySelectorAll<HTMLElement>(".panes > .pane"),
];
const titleIn = (pane: HTMLElement) =>
  pane.querySelector<HTMLInputElement>("input.title-field");

/** Splits the open scene: the right pane edits it, the left mirrors it. */
async function splitScene(view: HTMLElement) {
  await act(async () => button(view, "Split right").click());
  await until(() => {
    const right = panes(view)[1];
    return right !== undefined && titleIn(right) !== null;
  });
  const [left, right] = panes(view);
  if (!left || !right || !titleIn(right)) throw new Error("No split");
  return { left, right };
}

/** Clicks `pane`, which moves the editor there without blurring the field. */
async function moveTo(pane: HTMLElement) {
  await act(async () =>
    pane.dispatchEvent(new Event("pointerdown", { bubbles: true })),
  );
  await until(() => titleIn(pane) !== null);
  if (!titleIn(pane)) throw new Error("The editor did not move");
}

test("the mirror of a scene shows the scene's name, and a loose document's its own", async () => {
  const storage = createMemoryStorage();
  const { view } = await renderWorld(storage);
  await newScene(view);
  const { left, right } = await splitScene(view);
  await typeTitle(right, "The storm");
  await until(() => sceneRows(view).includes("1 The storm"));
  expect(
    [...view.querySelectorAll(".tab-title")].map((t) => t.textContent),
  ).toEqual(["1 The storm", "1 The storm"]);
  expect(left.querySelector(".mirror-title")?.textContent).toBe("The storm");
  expect(
    left.querySelector(".document-mirror")?.getAttribute("aria-label"),
  ).toBe("The storm, mirror");
  act(() => root?.unmount());
  container?.remove();

  const loose = createMemoryStorage();
  (
    await loose.documents.save({
      id: "loose",
      title: "Loose draft",
      content: [{ type: "p", id: "p1", children: [{ text: "" }] }],
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  const again = await renderWorld(loose);
  await act(async () => {
    await again.router.navigate({
      to: "/doc/$documentId",
      params: { documentId: "loose" },
    });
  });
  await until(() => again.view.querySelector(".prose") !== null);
  const split = await splitScene(again.view);
  expect(split.left.querySelector(".mirror-title")?.textContent).toBe(
    "Loose draft",
  );
});

test("a title typed but not left, whose rename fails, survives moving the editor, and Enter retries it", async () => {
  const storage = createMemoryStorage();
  const { adapter, story: bibleWrites } = faulty(storage);
  const { view } = await renderWorld(adapter);
  await newScene(view);
  const { left, right } = await splitScene(view);
  bibleWrites.refuse = true;
  await typeTitle(right, "Lost on moving", { leave: false });
  await moveTo(left);
  await until(() => left.querySelector(".save-problem") !== null);
  const field = titleIn(left);
  expect(field?.value).toBe("Lost on moving");
  expect(left.querySelector(".save-problem")?.textContent).toContain(
    "The name was not saved. The bible can't be saved",
  );
  expect((await story(storage)).scenes[0]?.title).toBe("Untitled");

  bibleWrites.refuse = false;
  await act(async () => field?.focus());
  await act(async () =>
    field?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    ),
  );
  await until(() => sceneRows(view).includes("1 Lost on moving"));
  await settle();
  expect((await story(storage)).scenes[0]?.title).toBe("Lost on moving");
  expect(titleIn(left)?.value).toBe("Lost on moving");
  expect(view.querySelector(".save-problem")).toBeNull();
});

test("a refused title already shown survives moving the editor, with its problem", async () => {
  const storage = createMemoryStorage();
  const { adapter, story: bibleWrites } = faulty(storage);
  const { view } = await renderWorld(adapter);
  await newScene(view);
  const { left, right } = await splitScene(view);
  bibleWrites.refuse = true;
  await typeTitle(right, "Rejected title");
  await until(() => right.querySelector(".save-problem") !== null);
  await moveTo(left);
  await settle();
  expect(titleIn(left)?.value).toBe("Rejected title");
  expect(left.querySelector(".save-problem")?.textContent).toContain(
    "The name was not saved.",
  );

  // Leaving the field sends it again, unchanged.
  bibleWrites.refuse = false;
  await act(async () => titleIn(left)?.focus());
  await act(async () => titleIn(left)?.blur());
  await until(() => sceneRows(view).includes("1 Rejected title"));
  expect((await story(storage)).scenes[0]?.title).toBe("Rejected title");
});

test("a title whose rename is still queued shows in the moved field until it lands", async () => {
  const storage = createMemoryStorage();
  const { adapter, story: bibleWrites } = faulty(storage);
  const { view } = await renderWorld(adapter);
  await newScene(view);
  const { left, right } = await splitScene(view);
  let release = () => {};
  bibleWrites.hold = new Promise((resolve) => {
    release = () => resolve();
  });
  try {
    await typeTitle(right, "Queued title", { leave: false });
    await moveTo(left);
    await until(() => bibleWrites.held);
    expect(titleIn(left)?.value).toBe("Queued title");
    expect(sceneRows(view)).toEqual(["1 Untitled"]);
  } finally {
    await act(async () => release());
  }
  await until(() => sceneRows(view).includes("1 Queued title"));
  expect(titleIn(left)?.value).toBe("Queued title");
});

test("leaving the field and then moving the editor renames once", async () => {
  const storage = createMemoryStorage();
  const { view, services } = await renderWorld(storage);
  await newScene(view);
  const { left, right } = await splitScene(view);
  const rename = spyOn(services.manuscript, "rename");
  try {
    await typeTitle(right, "One submission");
    await moveTo(left);
    await settle();
    expect(rename).toHaveBeenCalledTimes(1);
    expect((await story(storage)).scenes[0]?.title).toBe("One submission");
  } finally {
    rename.mockRestore();
  }
});

test("newer typing in the moved field survives an earlier rename landing", async () => {
  const storage = createMemoryStorage();
  const { adapter, story: bibleWrites } = faulty(storage);
  const { view } = await renderWorld(adapter);
  await newScene(view);
  const { left, right } = await splitScene(view);
  let release = () => {};
  bibleWrites.hold = new Promise((resolve) => {
    release = () => resolve();
  });
  try {
    await typeTitle(right, "First title");
    await until(() => bibleWrites.held);
    await moveTo(left);
    await typeTitle(left, "Second title", { leave: false });
  } finally {
    await act(async () => release());
  }
  await until(() => sceneRows(view).includes("1 First title"));
  await settle();
  expect(titleIn(left)?.value).toBe("Second title");
  await act(async () => titleIn(left)?.blur());
  await until(() => sceneRows(view).includes("1 Second title"));
  expect((await story(storage)).scenes[0]?.title).toBe("Second title");
});

/** `storage`, whose story reads fail from the first story write once armed. */
function readsFailAfterSave(storage: StorageAdapter) {
  const reads = { armed: false, refuse: false };
  const adapter: StorageAdapter = {
    ...storage,
    storyRecords: {
      ...storage.storyRecords,
      list: () =>
        reads.refuse
          ? errAsync({
              kind: "failure",
              operation: "list",
              collection: "storyRecords",
              message: "Reads unavailable after save",
              cause: null,
            })
          : storage.storyRecords.list(),
    },
    batch: (writes) =>
      storage.batch(writes).map((saved) => {
        if (reads.armed && writes.some((w) => w.kind === "saveStoryRecord")) {
          reads.refuse = true;
        }
        return saved;
      }),
    close: () => {},
  };
  return { adapter, reads };
}

test("a saved title stays in the field while the bible can't be read back, and the bible's name follows once it can", async () => {
  for (const move of [false, true]) {
    const storage = createMemoryStorage();
    const { adapter, reads } = readsFailAfterSave(storage);
    const { view, services } = await renderWorld(adapter);
    await newScene(view);
    const { left, right } = await splitScene(view);
    reads.armed = true;
    await typeTitle(right, "Saved title", { leave: !move });
    if (move) await moveTo(left);
    const pane = move ? left : right;
    await until(() => reads.refuse);
    await settle();
    expect((await story(storage)).scenes[0]?.title).toBe("Saved title");
    // The bible still shows the old name; the field keeps the saved one.
    expect(sceneRows(view)).toEqual(["1 Untitled"]);
    expect(titleIn(pane)?.value).toBe("Saved title");
    expect(view.querySelector(".save-problem")).toBeNull();

    // A later read shows the bible's name, and the field follows it.
    reads.armed = false;
    reads.refuse = false;
    await act(async () => services.bible.refresh());
    await until(() => sceneRows(view).includes("1 Saved title"));
    (
      await services.bible.execute({
        type: "updateScene",
        id: (await story(storage)).scenes[0]?.id ?? "",
        title: "Landfall",
      })
    )._unsafeUnwrap();
    await act(async () => services.bible.refresh());
    await until(() => titleIn(pane)?.value === "Landfall");
    expect(titleIn(pane)?.value).toBe("Landfall");
    act(() => root?.unmount());
    container?.remove();
  }
});

test("a rename that lands after a queued rename back to the old name leaves the field on the stored name", async () => {
  for (const move of [false, true]) {
    const storage = createMemoryStorage();
    const { adapter, story: bibleWrites } = faulty(storage);
    const { view, services } = await renderWorld(adapter);
    await newScene(view);
    const { left, right } = await splitScene(view);
    const scene = (await story(storage)).scenes[0];
    let release = () => {};
    bibleWrites.hold = new Promise((resolve) => {
      release = () => resolve();
    });
    let back: PromiseLike<unknown> = Promise.resolve();
    try {
      await typeTitle(right, "First title");
      await until(() => bibleWrites.held);
      // Another writer, such as the story agent, queues the old name.
      await act(async () => {
        back = services.bible
          .execute({
            type: "updateScene",
            id: scene?.id ?? "",
            title: "Untitled",
          })
          .then((r) => r);
      });
    } finally {
      await act(async () => {
        release();
        await back;
      });
    }
    if (move) await moveTo(left);
    const pane = move ? left : right;
    await until(() => titleIn(pane)?.value === "Untitled");
    expect((await story(storage)).scenes[0]?.title).toBe("Untitled");
    expect(sceneRows(view)).toEqual(["1 Untitled"]);
    expect(titleIn(pane)?.value).toBe("Untitled");
    act(() => root?.unmount());
    container?.remove();
  }
});

test("a saved title kept through a failed read gives way when reads recover to the earlier name", async () => {
  const storage = createMemoryStorage();
  const { adapter, reads } = readsFailAfterSave(storage);
  const { view, services } = await renderWorld(adapter);
  await newScene(view);
  const { right } = await splitScene(view);
  reads.armed = true;
  await typeTitle(right, "Saved title");
  await until(() => reads.refuse);
  await settle();
  expect(titleIn(right)?.value).toBe("Saved title");

  // Reads recover, after another writer has restored the old name.
  reads.armed = false;
  const id = (await story(storage)).scenes[0]?.id ?? "";
  reads.refuse = false;
  (
    await services.bible.execute({ type: "updateScene", id, title: "Untitled" })
  )._unsafeUnwrap();
  await act(async () => services.bible.refresh());
  await until(() => titleIn(right)?.value === "Untitled");
  expect(sceneRows(view)).toEqual(["1 Untitled"]);
  expect(titleIn(right)?.value).toBe("Untitled");
});

for (const focus of [true, false]) {
  test(`a second pointer press on the scene icon keeps the opening request (button focus: ${focus})`, async () => {
    const f = await renderWorld();
    const trigger = button(
      f.view.querySelector<HTMLElement>(".home") ?? f.view,
      "New scene",
    );
    const icon = trigger.querySelector("svg path");
    if (!icon) throw Error("Missing New scene icon");
    await act(async () => {
      if (focus) trigger.focus();
      else expect(document.activeElement).not.toBe(trigger);
      trigger.click();
      (focus ? icon : trigger).dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true }),
      );
      trigger.click();
    });
    await until(() => !f.services.manuscript.creation.get().pending);
    expect((await story(f.storage)).scenes).toHaveLength(1);
    expect(f.services.manuscript.creation.get().saved).toBeNull();
    expect(document.activeElement?.matches(".title-field")).toBe(true);
  });
}

test("same-turn activations share one kept scene and title selection is consumed once", async () => {
  const f = await renderWorld();
  await act(async () => {
    const trigger = button(f.view, "New scene");
    trigger.focus();
    trigger.click();
    trigger.click();
  });
  await until(() => !!f.view.querySelector(".prose"));
  const scene = (await story(f.storage)).scenes[0];
  if (!scene?.documentId) throw Error("Missing created scene");
  expect((await story(f.storage)).scenes).toHaveLength(1);
  expect((await f.storage.documents.list())._unsafeUnwrap()).toHaveLength(1);
  const title = f.view.querySelector<HTMLInputElement>(
    '.document-head input[aria-label="Title"]',
  );
  if (!title) throw Error("Missing title");
  expect(document.activeElement).toBe(title);
  expect([title.selectionStart, title.selectionEnd]).toEqual([
    0,
    title.value.length,
  ]);
  expect(f.workspace.tabs.get().panes[0]?.preview).not.toBe(scene.documentId);
  await typeTitle(f.view, "First input", { leave: false });
  title.setSelectionRange(2, 2);
  await act(async () => f.services.bible.refresh());
  expect(title.value).toBe("First input");
  expect([title.selectionStart, title.selectionEnd]).toEqual([2, 2]);
  await act(async () =>
    title.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    ),
  );
  const session = f.workspace.session(scene.documentId);
  if (!session) throw Error("Missing session");
  await act(async () => {
    session.editor.tf.select(session.editor.api.end([]));
    session.editor.tf.insertText("First prose.");
  });
  await act(async () => f.workspace.flushAll());
  await act(async () => f.router.navigate({ to: "/overview" }));
  await act(async () =>
    f.router.navigate({
      to: "/doc/$documentId",
      params: { documentId: scene.documentId ?? "" },
    }),
  );
  expect(document.activeElement).not.toBe(
    f.view.querySelector('.document-head input[aria-label="Title"]'),
  );
  expect(f.view.querySelector(".drafts")).toBeNull();
  expect((await story(f.storage)).scenes[0]?.title).toBe("First input");
  expect(
    JSON.stringify(
      (await f.storage.documents.load(scene.documentId))._unsafeUnwrap()
        .content,
    ),
  ).toContain("First prose.");
});

test("a committed scene survives failed document reads and the reachable retry never creates another pair", async () => {
  const base = createMemoryStorage();
  let fail = false;
  const storage: StorageAdapter = {
    ...base,
    close() {},
    batch: (writes) =>
      base.batch(writes).map((result) => {
        if (writes.some((w) => w.kind === "saveDocument")) fail = true;
        return result;
      }),
    documents: {
      ...base.documents,
      list: () =>
        fail
          ? errAsync({
              kind: "failure",
              operation: "list",
              message: "Document reads offline",
              cause: null,
            })
          : base.documents.list(),
    },
  };
  const f = await renderWorld(storage);
  await act(async () => button(f.view, "New scene").click());
  await until(() => !!f.services.manuscript.creation.get().saved);
  const id = f.services.manuscript.creation.get().saved;
  const reopen = button(f.view, "Open saved scene");
  reopen.focus();
  await act(async () => reopen.click());
  expect(document.activeElement).toBe(reopen);
  expect(button(f.view, "Open saved scene")).toBe(reopen);
  await act(async () => button(f.view, "New scene").click());
  expect((await loadStory(base))._unsafeUnwrap().scenes).toHaveLength(1);
  expect((await base.documents.list())._unsafeUnwrap()).toHaveLength(1);
  fail = false;
  await act(async () => button(f.view, "Open saved scene").click());
  await until(() => f.router.state.location.pathname === `/doc/${id}`);
  expect((await base.documents.list())._unsafeUnwrap()).toHaveLength(1);
  expect(f.services.manuscript.creation.get().saved).toBeNull();
  await act(async () => f.router.navigate({ to: "/overview" }));
  await act(async () => button(f.view, "New scene").click());
  expect((await loadStory(base))._unsafeUnwrap().scenes).toHaveLength(2);
});

test("Scene order creates directly and splits keep a single title draft without a new selection", async () => {
  const f = await renderWorld();
  await act(async () =>
    f.router.navigate({ to: "/world", search: { at: "reader-order" } }),
  );
  const report = f.view.querySelector<HTMLElement>(".report-start");
  if (!report) throw Error("Missing scene-order start");
  await act(async () => button(report, "New scene").click());
  await until(() => !!f.view.querySelector(".prose"));
  await typeTitle(f.view, "Split first input", { leave: false });
  const { left, right } = await splitScene(f.view);
  expect(titleIn(right)?.value).toBe("Split first input");
  expect(document.activeElement).not.toBe(titleIn(right));
  await moveTo(left);
  expect(titleIn(left)?.value).toBe("Split first input");
  expect(f.services.manuscript.titleFocus.get()).toBeNull();
  expect((await story(f.storage)).scenes).toHaveLength(1);
  expect((await f.storage.documents.list())._unsafeUnwrap()).toHaveLength(1);
});

test("retry explains when the saved scene was removed before reopening", async () => {
  const f = await renderWorld();
  await act(async () => {
    const pending = f.services.manuscript.createScene();
    f.view.dispatchEvent(new Event("input", { bubbles: true }));
    await pending;
  });
  const id = f.services.manuscript.creation.get().saved;
  if (!id) throw Error("Missing saved scene");
  (
    await executeStoryCommand(f.storage, { type: "removeScene", id })
  )._unsafeUnwrap();
  await act(async () => button(f.view, "Open saved scene").click());
  expect(f.view.querySelector(".scene-creation-notice")?.textContent).toContain(
    "The saved scene is unavailable.",
  );
  expect(f.view.textContent).not.toContain("Open saved scene");
});
