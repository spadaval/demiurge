/**
 * The sidebar and Home in a fresh world, not the demo (DESIGN.md, Sidebar
 * and Home): Story and World stacked and both shown, each folding from its
 * heading and keeping its fold per world, the quiet foot with its World
 * inbox count only when something waits, `⌘B`, and Home's next step for
 * each state with the other ways in beneath it.
 */
import { afterEach, expect, spyOn, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { IDBFactory } from "fake-indexeddb";
import { FormData as DOMFormData } from "happy-dom";
import { errAsync, okAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { draft } from "~/history/repository";
import type { BackendProfile } from "~/llm/types";
import { openIndexedDbStorage, openRevisionStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import type { StoryCommand } from "~/story/commands";
import { containersInOrder } from "~/story/containers";
import { loadStory } from "~/story/store";
import { createTalk } from "~/talk/talk";
import { brokenLinks, namesOf } from "~/test/change-log";
import {
  chooseMenuItem,
  clickRow,
  dragOnto,
  foldRow,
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
import { openTabs } from "~/workspace/tabs";
import { createWorkspace } from "~/workspace/workspace";
import type { HistorySession } from "./history-session";
import { AppProviders } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const cleanups: (() => void)[] = [];
let root: Root | undefined;
let container: HTMLElement | undefined;
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  viewport(1024);
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

/** Sets happy-dom's window width (1024px unless a test changes it). */
function viewport(width: number) {
  const { happyDOM } = window as unknown as {
    happyDOM: { setViewport(size: { width: number; height: number }): void };
  };
  happyDOM.setViewport({ width, height: 900 });
}

const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 10)));

async function until(done: () => boolean, what = "condition") {
  for (let i = 0; i < 60 && !done(); i++) await settle();
  if (!done()) throw new Error(`Timed out waiting for ${what}`);
}

const memoryKeyValue = () => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
};

const PROFILE: BackendProfile = {
  name: "Stub",
  kind: "generic",
  baseUrl: "http://localhost:1/v1",
  apiKey: "",
  model: "stub-model",
  sampler: { temperature: 0.8 },
};

/** A fresh non-demo world, as `main.tsx` opens one. */
async function renderWorld({
  storage = createMemoryStorage(),
  keyValue = memoryKeyValue(),
  model = false,
  readOnly = false,
  history,
}: {
  storage?: StorageAdapter;
  keyValue?: ReturnType<typeof memoryKeyValue>;
  model?: boolean;
  readOnly?: boolean;
  history?: HistorySession;
} = {}) {
  if (model) {
    keyValue.setItem(
      "worldcrafter:real:backend-profile",
      JSON.stringify(PROFILE),
    );
  }
  const workspace = createWorkspace({
    worldId: "real",
    connection: createStorageConnection(storage, () => okAsync(storage)),
    tabStore: keyValue,
    readOnly,
    saveDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  const services = await createAppServices({
    workspace,
    keyValue,
    ...(history ? { history } : {}),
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
  const view = container;
  return { view, services, router, storage, keyValue, workspace };
}

function unmount() {
  act(() => root?.unmount());
  container?.remove();
  root = undefined;
}

const controls = (view: HTMLElement, scope = "") => [
  ...view.querySelectorAll<HTMLElement>(`${scope} button, ${scope} a`),
];

const control = (view: HTMLElement, text: string, scope = "") => {
  const found = controls(view, scope).find((c) => c.textContent === text);
  if (!found) throw new Error(`No ${text} in ${scope || "the view"}`);
  return found;
};

const click = (element: HTMLElement) => act(async () => element.click());

const heading = (view: HTMLElement, section: "story" | "world") => {
  const found = view.querySelector<HTMLButtonElement>(
    `#sidebar-${section}-heading`,
  );
  if (!found) throw new Error(`No ${section} heading`);
  return found;
};

/** Manuscript's "+", then New scene. */
const newScene = async (view: HTMLElement) => {
  await openMenu(view, "New in Manuscript");
  await chooseMenuItem("New scene");
};
const manuscript = (view: HTMLElement) => railLines(view, "Manuscript");
const scenes = (view: HTMLElement) =>
  railRows(view).filter((row) => row.dataset.row?.startsWith("scene:"));
const placeRow = (view: HTMLElement, label: string) => {
  const found = [...view.querySelectorAll<HTMLElement>(".rail-place")].find(
    (row) => row.querySelector(".rail-title")?.textContent === label,
  );
  if (!found) throw new Error(`No ${label}`);
  return found;
};

const sectionOpen = (view: HTMLElement, section: "story" | "world") =>
  view.querySelector(`#sidebar-${section}`) !== null;

test("a fresh world: its name, Home, Find and Discussions, then four sections, with nothing said about what isn't there", async () => {
  const { view } = await renderWorld();
  await until(() => railLines(view, "World").length > 0, "the tree");
  expect(view.querySelector(".rail-head .rail-title")?.textContent).toBe(
    "Untitled world",
  );
  expect(
    [...view.querySelectorAll(".rail-heading h2")].map((h) => h.textContent),
  ).toEqual(["Manuscript", "World", "Story trees", "Planning"]);
  expect(sectionOpen(view, "story")).toBe(true);
  expect(sectionOpen(view, "world")).toBe(true);
  expect(
    [...view.querySelectorAll(".rail-place > .rail-title")].map(
      (row) => row.textContent,
    ),
  ).toEqual([
    "Home",
    "Find",
    "Discussions",
    "Scene order",
    "Timeline",
    "Cast",
    "Open questions",
    "Contradictions",
    "Scratchpad",
  ]);
  expect(view.querySelector(".rail .rail-count")).toBeNull();
  // No drafts, no scenes: no rows and no sentence about it, but a "+" that
  // doesn't wait to be hovered.
  expect(manuscript(view)).toEqual([]);
  expect(view.querySelector(".rail-note")).toBeNull();
  expect(
    [...view.querySelectorAll(".rail-heading[data-empty] h2")].map(
      (h) => h.textContent,
    ),
  ).toEqual(["Manuscript", "Story trees"]);
  expect(railLines(view, "World")).toEqual([
    "People",
    "Organizations",
    "Places",
    "Cultures",
    "Magic",
    "Objects",
    "History",
  ]);
  await openMenu(view, "New in Manuscript");
  expect(menuLabels()).toEqual(["New scene", "New chapter", "New book"]);
});

test("each section folds from its heading and keeps its fold for the world", async () => {
  const keyValue = memoryKeyValue();
  const { view } = await renderWorld({ keyValue });
  const story = heading(view, "story");
  // A native button: a click, Enter or Space folds it.
  expect(story.tagName).toBe("BUTTON");
  expect(story.type).toBe("button");
  expect(story.getAttribute("aria-expanded")).toBe("true");
  expect(story.getAttribute("aria-controls")).toBe("sidebar-story");

  await click(story);
  expect(story.getAttribute("aria-expanded")).toBe("false");
  expect(sectionOpen(view, "story")).toBe(false);
  // A folded section is its heading row; the other stays open.
  expect(sectionOpen(view, "world")).toBe(true);

  // Home creates directly without unfolding it.
  await click(heading(view, "world"));
  expect(sectionOpen(view, "world")).toBe(false);
  await click(control(view, "New article", ".home"));
  expect(sectionOpen(view, "world")).toBe(false);
  expect(view.querySelector(".article-title")).not.toBeNull();

  // Kept per world, across a reload.
  unmount();
  const again = await renderWorld({ keyValue });
  expect(sectionOpen(again.view, "story")).toBe(false);
  expect(sectionOpen(again.view, "world")).toBe(false);
  expect(
    JSON.parse(keyValue.data.get("worldcrafter:real:sidebar") ?? "{}"),
  ).toEqual({ folded: ["story", "world"], tree: [], collapsed: false });
});

test("Discussions, with no count at zero, and the foot's Trash and Settings", async () => {
  const { view, router } = await renderWorld();
  const foot = findElement(view, ".rail-foot");
  expect(
    [...foot.querySelectorAll("a")].map((a) => a.getAttribute("aria-label")),
  ).toEqual(["Trash", "Settings"]);
  await click(findElement(foot, '[aria-label="Settings"]'));
  await until(() => router.state.location.pathname === "/settings");
  expect(
    findElement(foot, '[aria-label="Settings"]').getAttribute("aria-current"),
  ).toBe("page");
  const worldTalk = placeRow(view, "Discussions");
  expect(worldTalk.querySelector(".rail-count")).toBeNull();
  await click(worldTalk);
  await until(() => router.state.location.pathname === "/talk");
  await until(
    () => worldTalk.getAttribute("aria-current") === "page",
    "Discussions shown as current",
  );
  // A scene's Talk page is not Discussions.
  await act(() =>
    router.navigate({ to: "/talk", search: { about: "scene:any" } }),
  );
  await until(
    () => router.state.location.search.about === "scene:any",
    "a scene's Talk page",
  );
  expect(worldTalk.getAttribute("aria-current")).toBeNull();
  await act(() => router.navigate({ to: "/topics" }));
  await until(() => worldTalk.getAttribute("aria-current") === "page");
});

test("Discussions counts model-raised topics and opens its composer and lists", async () => {
  const storage = createMemoryStorage();
  const talk = createTalk({ storage, model: () => null });
  (
    await talk.raise({
      title: "Who keeps the light?",
      scope: { kind: "world" },
      body: "Two keepers are named.",
      author: {
        kind: "model",
        profile: "Planner",
        model: "reasoner",
        session: null,
        requestId: null,
        trace: [],
      },
    })
  )._unsafeUnwrap();
  const { view, router } = await renderWorld({ storage });
  const links = () =>
    view.querySelectorAll<HTMLAnchorElement>('.rail a[href="/talk"]');
  const current = () =>
    view.querySelectorAll<HTMLAnchorElement>(
      '.rail-place[aria-current="page"]',
    );
  const count = view.querySelector<HTMLElement>(".rail-places .rail-count");
  expect(count?.textContent).toBe("1");
  expect(links()).toHaveLength(1);
  expect(count?.closest("a")).toBe(links()[0]);
  expect(links()[0]?.getAttribute("aria-label")).toBe(
    "Discussions, 1 raised by model",
  );
  for (const about of ["scene:any", "scratchpad"]) {
    await act(() => router.navigate({ to: "/talk", search: { about } }));
    await until(() => router.state.location.search.about === about);
    expect(current()).toHaveLength(0);
    await click(count as HTMLElement);
    await until(() => router.state.location.search.about === undefined);
    expect(router.state.location.pathname).toBe("/talk");
    expect(current()).toHaveLength(1);
    expect(current()[0]).toBe(links()[0]);
  }
});

test("on a wide screen, ⌘B and the toggles collapse the sidebar, and the panes take its width", async () => {
  viewport(1400);
  const { view, services } = await renderWorld();
  const workspace = () => view.querySelector(".workspace");
  const press = (init: KeyboardEventInit) =>
    act(async () => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "b", bubbles: true, ...init }),
      );
    });

  await press({ metaKey: true });
  expect(workspace()?.hasAttribute("data-rail-collapsed")).toBe(true);
  expect(services.sidebar.get().collapsed).toBe(true);
  const toggle = view.querySelector<HTMLButtonElement>(".rail-toggle");
  expect(toggle?.getAttribute("aria-expanded")).toBe("false");

  // Ctrl+B too, on other systems.
  await press({ ctrlKey: true });
  expect(workspace()?.hasAttribute("data-rail-collapsed")).toBe(false);
  // A plain b is typing.
  await press({});
  expect(workspace()?.hasAttribute("data-rail-collapsed")).toBe(false);

  // The toggle at the sidebar's head, then the pane's toggle to bring it back.
  // Each goes with its press, and the other one has the focus.
  findElement(view, '[aria-label="Hide the sidebar"]').focus();
  await click(findElement(view, '[aria-label="Hide the sidebar"]'));
  expect(workspace()?.hasAttribute("data-rail-collapsed")).toBe(true);
  expect(document.activeElement).toBe(view.querySelector(".rail-toggle"));
  await click(toggle as HTMLElement);
  expect(workspace()?.hasAttribute("data-rail-collapsed")).toBe(false);
  expect(document.activeElement).toBe(
    findElement(view, '[aria-label="Hide the sidebar"]'),
  );
});

test("at 1180px and below, ⌘B opens and closes the drawer instead", async () => {
  const { view, services } = await renderWorld();
  const workspace = () => view.querySelector(".workspace");
  const press = () =>
    act(async () => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "b",
          metaKey: true,
          bubbles: true,
        }),
      );
    });
  await press();
  expect(workspace()?.hasAttribute("data-rail-open")).toBe(true);
  expect(services.sidebar.get().collapsed).toBe(false);
  await click(findElement(view, '[aria-label="Hide the sidebar"]'));
  expect(workspace()?.hasAttribute("data-rail-open")).toBe(false);
});

test("⌘B from the prose editor collapses the sidebar and bolds nothing", async () => {
  viewport(1400);
  const { view, services, router } = await renderWorld();
  await newScene(view);
  await until(
    () => view.querySelector("[data-slate-editor]") !== null,
    "prose",
  );
  const documentId = router.state.location.pathname.replace("/doc/", "");
  const editor = services.workspace.session(documentId)?.editor;
  if (!editor) throw new Error("expected the scene's editor");
  await act(async () => {
    editor.tf.insertText("Night fell.");
    editor.tf.select([]);
  });
  const editable = view.querySelector<HTMLElement>("[data-slate-editor]");
  if (!editable) throw new Error("no editable");
  editable.focus();
  for (const init of [{ ctrlKey: true }, { metaKey: true }]) {
    const event = new KeyboardEvent("keydown", {
      key: "b",
      code: "KeyB",
      bubbles: true,
      cancelable: true,
      ...init,
    });
    await act(async () => editable.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
  }
  // Collapsed, then shown again: the chord reached the shell both times.
  expect(services.sidebar.get().collapsed).toBe(false);
  const ctrl = new KeyboardEvent("keydown", {
    key: "b",
    code: "KeyB",
    bubbles: true,
    cancelable: true,
    ctrlKey: true,
  });
  await act(async () => editable.dispatchEvent(ctrl));
  expect(services.sidebar.get().collapsed).toBe(true);
  expect(
    view.querySelector(".workspace")?.hasAttribute("data-rail-collapsed"),
  ).toBe(true);
  expect(JSON.stringify(editor.children)).not.toContain('"bold"');
});

test("a fresh world's Story groups its scenes by book and chapter, each folding", async () => {
  const { view, services, storage } = await renderWorld();
  for (let i = 0; i < 3; i++) {
    await newScene(view);
    await until(() => scenes(view).length === i + 1, "the scene");
  }
  const stored = (await loadStory(storage))._unsafeUnwrap().scenes;
  const placing: [string, string][] = [
    ["Book One", "Arrival"],
    ["Book One", "Harbour"],
    ["Book Two", "Departure"],
  ];
  await act(async () => {
    for (const [i, [book, chapter]] of placing.entries()) {
      (
        await services.bible.execute({
          type: "setSceneChapter",
          id: stored[i]?.id ?? "",
          book,
          chapter,
        })
      )._unsafeUnwrap();
    }
    await services.bible.refresh();
  });
  await until(() => manuscript(view).length === 8, "the tree");
  expect(manuscript(view)).toEqual([
    "Book One",
    "  Arrival",
    "    1.1 Untitled",
    "  Harbour",
    "    2.1 Untitled",
    "Book Two",
    "  Departure",
    "    1.1 Untitled",
  ]);
  await foldRow(view, "Arrival");
  await foldRow(view, "Book Two");
  expect(manuscript(view)).toEqual([
    "Book One",
    "  Arrival +",
    "  Harbour",
    "    2.1 Untitled",
    "Book Two +",
  ]);
  // Kept for the world, like the sections' folds.
  expect([...services.sidebar.get().foldedTree].sort()).toEqual([
    `container:book:${(await loadStory(storage))._unsafeUnwrap().books.find((b) => b.title === "Book Two")?.id}`,
    `container:chapter:${(await loadStory(storage))._unsafeUnwrap().chapters.find((c) => c.title === "Arrival")?.id}`,
  ]);
});

const homeState = (view: HTMLElement) => ({
  title: view.querySelector(".home-title")?.textContent,
  line: view.querySelector(".home-state")?.textContent,
  next: view.querySelector(".home .button-primary")?.textContent,
  ways: [...view.querySelectorAll(".home .button:not(.button-primary)")].map(
    (b) => b.textContent,
  ),
});

test("Home with no model: Set up a model opens Settings at Providers", async () => {
  const { view, router } = await renderWorld();
  expect(homeState(view)).toEqual({
    title: "Untitled world",
    line: undefined,
    next: "New scene",
    ways: ["New article"],
  });
  // Only the one primary button on the sheet.
  expect(view.querySelectorAll(".home .button-primary")).toHaveLength(1);
  await click(control(view, "Set up a model", ".home"));
  await until(() => router.state.location.pathname === "/settings");
  expect(router.state.location.search).toEqual({ section: "models" });
});

test("Home with a model and no scene: New scene, then Continue it", async () => {
  const { view, router, storage, workspace } = await renderWorld({
    model: true,
  });
  expect(homeState(view)).toMatchObject({
    line: undefined,
    next: "New scene",
  });
  await click(control(view, "New scene", ".home"));
  await until(() => router.state.location.pathname.startsWith("/doc/"));
  const [scene] = (await loadStory(storage))._unsafeUnwrap().scenes;
  expect(router.state.location.pathname).toBe(`/doc/${scene?.documentId}`);

  // With every tab closed, Home offers the last scene edited.
  await click(
    view.querySelector<HTMLButtonElement>(".tab-close") as HTMLElement,
  );
  await until(() => openTabs(workspace.tabs.get()).length === 0, "no tabs");
  await until(() => view.querySelector(".home") !== null, "Home");
  expect(homeState(view)).toMatchObject({
    line: "Scene 1 · just now",
    next: "Continue Untitled",
  });
  await click(control(view, "Continue Untitled", ".home"));
  await until(
    () => router.state.location.pathname === `/doc/${scene?.documentId}`,
  );
});

test("Home's text actions work in a fresh world", async () => {
  viewport(1400);
  const { view, router, storage, workspace } = await renderWorld();

  // Creation selects the kept article title even with the rail folded and collapsed.
  await click(heading(view, "world"));
  await act(async () =>
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "b", metaKey: true, bubbles: true }),
    ),
  );
  await click(control(view, "New article", ".home"));
  const name = view.querySelector<HTMLInputElement>(".article-title");
  expect(name).not.toBeNull();
  expect(document.activeElement).toBe(name);
  expect(name?.selectionStart).toBe(0);
  expect(name?.selectionEnd).toBe(name?.value.length);
  await act(() => router.navigate({ to: "/overview" }));

  // New scene: a scene in the bible, open in a tab.
  await click(control(view, "New scene", ".home"));
  await until(() => router.state.location.pathname.startsWith("/doc/"));
  expect((await loadStory(storage))._unsafeUnwrap().scenes).toHaveLength(1);
  expect(openTabs(workspace.tabs.get())).toHaveLength(2);
});

function findElement(parent: HTMLElement, selector: string) {
  const element = parent.querySelector<HTMLElement>(selector);
  if (!element) throw Error(`Missing ${selector}`);
  return element;
}

test("a scene drop changes reading order while a tab drop only changes the strip", async () => {
  const { view, storage, workspace } = await renderWorld();
  for (const count of [1, 2]) {
    if (count === 2) await click(findElement(view, ".page .prose"));
    await newScene(view);
    await until(
      () =>
        scenes(view).length === count &&
        view.querySelectorAll(".tab").length === count,
    );
  }
  const ids = async () =>
    (await loadStory(storage))._unsafeUnwrap().scenes.map((s) => {
      if (!s.documentId) throw Error("Missing scene document");
      return s.documentId;
    });
  const original = await ids();
  const active = workspace.tabs.get().panes[0]?.active;
  await dragOnto(required(scenes(view).at(-1)), required(scenes(view)[0]), 0.1);
  await settle();
  expect(await ids()).toEqual([...original].reverse());
  expect(workspace.tabs.get().panes[0]?.open).toEqual(original);
  await dragOnto(
    findElement(view, ".tab:last-child a"),
    findElement(view, ".tab:first-child"),
  );
  expect(workspace.tabs.get().panes[0]?.open).toEqual([...original].reverse());
  expect(workspace.tabs.get().panes[0]?.active).toBe(active ?? null);
  const tab = findElement(view, ".tab:first-child a");
  await act(async () => {
    tab.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        key: "ArrowRight",
        altKey: true,
      }),
    );
  });
  expect(workspace.tabs.get().panes[0]?.open).toEqual(original);
  expect(await ids()).toEqual([...original].reverse());
});

test("create a character and a motivation from planning, then file the Wiki entry by dragging", async () => {
  const { view, storage, router } = await renderWorld();
  await click(placeRow(view, "Cast"));
  await until(() => view.querySelector(".report-start") !== null);
  await click(control(view, "Add person", ".report-start"));
  const write = async (selector: string, text: string) => {
    const field = findElement(view, selector);
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(field, text);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  await write(".article-title", "Tove");
  await act(async () =>
    view
      .querySelector(".article-title")
      ?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      ),
  );
  await act(() => router.navigate({ to: "/world", search: { at: "cast" } }));
  await until(() => railLines(view, "World").includes("  Tove"));
  await click(findElement(view, '[aria-label="Add motivation for Tove"]'));
  await write(".motivation-row input", "Find a way home");
  await click(control(view, "Save", ".motivation-row"));
  await until(() => view.querySelector(".motivation-row") === null);
  const story = async () => (await loadStory(storage))._unsafeUnwrap();
  const before = await story();
  expect(before.drives[0]?.actorId).toBe(before.actors[0]?.id);
  expect(before.drives[0]?.want).toBe("Find a way home");
  await dragOnto(railRow(view, "Tove"), railRow(view, "Places"));
  await until(() => railLines(view, "World")[3] === "  Tove");
  const after = await story();
  expect(after.actors[0]?.folderId).toBe(
    after.folders.find((f) => f.name === "Places")?.id,
  );
  expect(after.drives).toEqual(before.drives);
});

test("World home replaces the report preview and Back returns to it", async () => {
  const { view, router } = await renderWorld();
  await click(placeRow(view, "Scene order"));
  await until(() => view.querySelector(".report-head") !== null);
  await click(placeRow(view, "Home"));
  await until(() => view.querySelector(".home") !== null);
  expect(
    [...view.querySelectorAll(".tab-title")].map((t) => t.textContent),
  ).toEqual(["World home"]);
  await act(async () => router.history.back());
  await until(() => view.querySelector(".report-head") !== null);
  expect(router.state.location.search.at).toBe("reader-order");
});

test("a scene dragged into another chapter joins it, even one of the same name, and the chapter it left stays", async () => {
  const { view, storage, services } = await renderWorld();
  for (const command of [
    { type: "addBook", id: "b", title: "Journey" },
    { type: "addChapter", id: "one", title: "Interlude", bookId: "b" },
    { type: "addChapter", id: "two", title: "Voyage", bookId: "b" },
    { type: "addChapter", id: "three", title: "Interlude", bookId: "b" },
    ...(
      [
        ["s1", "one"],
        ["s2", "one"],
        ["s3", "two"],
        ["s4", "three"],
      ] as const
    ).flatMap(([id, chapterId], index): StoryCommand[] => [
      { type: "addScene", id, title: id, summary: "" },
      { type: "moveScene", id, index, bookId: "b", chapterId },
    ]),
  ] satisfies StoryCommand[])
    await act(async () => {
      (await services.bible.execute(command))._unsafeUnwrap();
    });
  const placed = async () =>
    (await loadStory(storage))
      ._unsafeUnwrap()
      .scenes.map((s) => `${s.id}:${s.chapterId}`);
  const row = (name: string) =>
    required(
      scenes(view).find((r) => r.getAttribute("aria-label")?.includes(name)),
    );
  await until(() => scenes(view).length === 4);
  expect(await dragOnto(row("s4"), row("s2"), 0.1)).toBe(true);
  await until(() => manuscript(view)[3]?.includes("s4") === true);
  expect(await placed()).toEqual(["s1:one", "s4:one", "s2:one", "s3:two"]);
  expect(manuscript(view).at(-1)).toBe("  Interlude");
  expect(row("s4").getAttribute("aria-label")).toBe("1.2 s4, planned");

  // Onto the emptied chapter's own row goes inside it.
  expect(await dragOnto(row("s1"), required(railRows(view)[7]))).toBe(true);
  await until(() => manuscript(view).at(-1)?.includes("s1") === true);
  expect(await placed()).toEqual(["s4:one", "s2:one", "s3:two", "s1:three"]);

  // Beside where it already is there is nowhere to go.
  expect(await dragOnto(row("s4"), row("s2"), 0.1)).toBe(false);
});

test("a chapter's only scene moves on its own, and Alt+↑/↓ carries it through the chapters", async () => {
  const { view, storage, services } = await renderWorld();
  for (const command of [
    { type: "addBook", id: "b", title: "Book" },
    { type: "addChapter", id: "one", title: "I", bookId: "b" },
    { type: "addChapter", id: "two", title: "II", bookId: "b" },
    { type: "addScene", id: "s", title: "Storm", summary: "" },
    { type: "moveScene", id: "s", index: 0, bookId: "b", chapterId: "one" },
    { type: "addScene", id: "t", title: "Calm", summary: "" },
    { type: "moveScene", id: "t", index: 1, bookId: "b", chapterId: "two" },
  ] satisfies StoryCommand[])
    await act(async () => {
      (await services.bible.execute(command))._unsafeUnwrap();
    });
  await until(() => scenes(view).length === 2);
  const row = (name: string) =>
    required(
      scenes(view).find((r) => r.getAttribute("aria-label")?.includes(name)),
    );
  row("Storm").focus();
  await pressKey(row("Storm"), "ArrowDown", { altKey: true });
  await until(() => manuscript(view)[2] === "  II");
  expect(manuscript(view)).toEqual([
    "Book",
    "  I",
    "  II",
    "    2.1 Storm, planned",
    "    2.2 Calm, planned",
  ]);
  // It is still the row in hand, so the key can be pressed again.
  expect(document.activeElement).toBe(row("Storm"));
  await pressKey(row("Storm"), "ArrowDown", { altKey: true });
  await until(() => manuscript(view)[4]?.includes("Storm") === true);
  // A chapter moves with what is in it.
  await pressKey(railRow(view, "II"), "ArrowUp", { altKey: true });
  await until(() => manuscript(view)[1] === "  II");
  expect(manuscript(view)).toEqual([
    "Book",
    "  II",
    "    1.1 Calm, planned",
    "    1.2 Storm, planned",
    "  I",
  ]);
  expect((await loadStory(storage))._unsafeUnwrap().chapters).toHaveLength(2);
});

test("stepping a scene keeps one toast, whose Undo takes all the steps back and leaves its row in hand", async () => {
  const { view, services } = await renderWorld();
  for (const [index, id] of ["Alpha", "Beta", "Gamma"].entries())
    for (const command of [
      { type: "addScene", id, title: id, summary: "" },
      { type: "moveScene", id, index },
    ] satisfies StoryCommand[])
      await act(async () => {
        (await services.bible.execute(command))._unsafeUnwrap();
      });
  await until(() => scenes(view).length === 3);
  const order = () =>
    scenes(view).map((r) => r.querySelector(".rail-title")?.textContent);
  const gamma = () =>
    required(scenes(view).find((r) => r.textContent?.includes("Gamma")));
  const toasts = () => [...document.querySelectorAll<HTMLElement>(".toast")];
  gamma().focus();
  await pressKey(gamma(), "ArrowUp", { altKey: true });
  await until(() => order()[1] === "Gamma");
  await pressKey(gamma(), "ArrowUp", { altKey: true });
  await until(() => order()[0] === "Gamma");
  expect(toasts()).toHaveLength(1);
  expect(services.objects.undos.get()).toHaveLength(1);
  await click(control(required(toasts()[0]), "Undo"));
  await until(() => toasts().length === 0, "the toast to go");
  expect(order()).toEqual(["Alpha", "Beta", "Gamma"]);
  expect(document.activeElement).toBe(gamma());

  // Put away, a move is still the keyboard's to undo.
  await pressKey(gamma(), "ArrowUp", { altKey: true });
  await until(() => toasts().length === 1);
  await act(async () =>
    required(
      toasts()[0]?.querySelector<HTMLElement>('[aria-label="Dismiss"]') ??
        undefined,
    ).click(),
  );
  expect(toasts()).toEqual([]);
  await pressKey(gamma(), "z", { ctrlKey: true });
  await until(() => order()[2] === "Gamma");

  // Stepped back to where it began by hand, there is nothing to undo.
  await pressKey(gamma(), "ArrowUp", { altKey: true });
  await until(() => order()[1] === "Gamma");
  await pressKey(gamma(), "ArrowDown", { altKey: true });
  await until(() => order()[2] === "Gamma");
  expect(toasts()).toEqual([]);
  expect(services.objects.undos.get()).toEqual([]);
});

test("a move's toast leaves after eight seconds, unless someone is on it; a deletion's stays", async () => {
  const { view, services } = await renderWorld();
  for (const id of ["Alpha", "Beta"])
    await act(async () => {
      (
        await services.bible.execute({
          type: "addScene",
          id,
          title: id,
          summary: "",
        })
      )._unsafeUnwrap();
    });
  await until(() => scenes(view).length === 2);
  const real = globalThis.setTimeout;
  const waits: (() => void)[] = [];
  // The one long wait is held; everything else runs as it does.
  globalThis.setTimeout = Object.assign(
    (run: () => void, ms?: number) => {
      if (ms !== 8000) return real(run, ms);
      waits.push(run);
      return real(() => {}, 0);
    },
    { __promisify__: real.__promisify__ },
  ) as typeof setTimeout;
  try {
    const last = required(scenes(view).at(-1));
    last.focus();
    await pressKey(last, "ArrowUp", { altKey: true });
    await until(() => document.querySelector(".toast") !== null);
    expect(waits).toHaveLength(1);
    const undo = control(
      required(document.querySelector<HTMLElement>(".toast") ?? undefined),
      "Undo",
    );
    // Focus on it holds it, and leaving starts the time again.
    await act(async () => undo.focus());
    expect(waits).toHaveLength(1);
    await act(async () => required(scenes(view)[0]).focus());
    expect(waits).toHaveLength(2);
    await act(async () => waits[1]?.());
    expect(document.querySelector(".toast")).toBeNull();
    expect(services.objects.undos.get()).toHaveLength(1);

    await act(async () => {
      await services.trash.remove({ kind: "scene", id: "Alpha" }, "Alpha");
    });
    await until(() => document.querySelector(".toast") !== null);
    expect(waits).toHaveLength(2);
  } finally {
    globalThis.setTimeout = real;
  }
});

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("Missing test value");
  return value;
}

for (const width of [375, 600, 860, 1400])
  test(`a book with three chapters, named as they are made, and a scene written in the second, at ${width}px`, async () => {
    viewport(width);
    const { view, services, storage, router } = await renderWorld();
    const drawer = width <= 1180;
    if (drawer) await click(findElement(view, ".rail-toggle"));
    await openMenu(view, "New in Manuscript");
    await chooseMenuItem("New book");
    await until(() => view.querySelector(".rail .inline-rename") !== null);
    const field = findElement(view, ".rail .inline-rename");
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute("placeholder")).toBe("Untitled book");
    await nameRow(view, "One");
    await until(() => manuscript(view)[0] === "One");
    for (const title of ["I", "II", "III"]) {
      await rowMenu(view, "One", "New chapter");
      await until(() => view.querySelector(".rail .inline-rename") !== null);
      await nameRow(view, title);
      await until(() => manuscript(view).at(-1) === `  ${title}`);
    }
    const story = (await loadStory(storage))._unsafeUnwrap();
    expect(story.scenes).toHaveLength(0);
    expect(story.chapters).toHaveLength(3);
    expect((await storage.documents.list())._unsafeUnwrap()).toHaveLength(0);
    expect(manuscript(view)).toEqual(["One", "  I", "  II", "  III"]);

    // The scene goes in the chapter whose menu made it, open to write.
    await rowMenu(view, "II", "New scene");
    await until(() => router.state.location.pathname.startsWith("/doc/"));
    expect(
      view.querySelector(".workspace")?.hasAttribute("data-rail-open"),
    ).toBe(false);
    expect(manuscript(view)[3]).toBe("    2.1 Untitled");
    const scene = required(
      (await loadStory(storage))._unsafeUnwrap().scenes[0],
    );
    expect(scene.chapterId).toBe(
      story.chapters.find((c) => c.title === "II")?.id,
    );
    await act(async () => {
      const editor = required(
        services.workspace.session(required(scene.documentId)),
      ).editor;
      editor.tf.select(required(editor.api.end([])));
      editor.tf.insertText("First prose.");
    });
    await act(async () => services.workspace.flushAll());
    expect(
      JSON.stringify(
        (
          await storage.documents.load(required(scene.documentId))
        )._unsafeUnwrap().content,
      ),
    ).toContain("First prose.");

    // Escape leaves a name as it was, and focus on the row.
    if (drawer) await click(findElement(view, ".rail-toggle"));
    await pressKey(railRow(view, "One"), "F2");
    await pressKey(findElement(view, ".rail .inline-rename"), "Escape");
    expect(view.querySelector(".inline-rename")).toBeNull();
    expect((await loadStory(storage))._unsafeUnwrap().books[0]?.title).toBe(
      "One",
    );
  });

test("a scene that was planned but never written stays openable, and is marked so", async () => {
  const { view, services, storage, router } = await renderWorld();
  await act(async () => {
    (
      await services.bible.execute({
        type: "addScene",
        id: "quiet",
        title: "Quiet",
        summary: "",
      })
    )._unsafeUnwrap();
  });
  await until(() => scenes(view).length === 1);
  const row = required(scenes(view)[0]);
  expect(row.hasAttribute("data-planned")).toBe(true);
  await clickRow(view, "1 Quiet, planned");
  await until(() =>
    controls(view).some((b) => b.textContent === "Start writing"),
  );
  expect((await storage.documents.list())._unsafeUnwrap()).toHaveLength(0);
  await click(control(view, "Start writing"));
  await until(() => router.state.location.pathname.startsWith("/doc/"));
  await until(() => !required(scenes(view)[0]).hasAttribute("data-planned"));
  expect((await loadStory(storage))._unsafeUnwrap().scenes).toHaveLength(1);
});

test("deleting a chapter keeps its scenes, and Undo brings back its place, its scenes and its notes", async () => {
  viewport(1400);
  const { view, services, storage } = await renderWorld();
  for (const command of [
    { type: "addBook", id: "b", title: "Book" },
    { type: "addChapter", id: "one", title: "I", bookId: "b" },
    { type: "addChapter", id: "two", title: "II", bookId: "b" },
    {
      type: "updateChapter",
      id: "one",
      synopsis: "They meet.",
      notes: "Rain.",
    },
    { type: "addScene", id: "s", title: "Storm", summary: "" },
    { type: "moveScene", id: "s", index: 0, bookId: "b", chapterId: "one" },
  ] satisfies StoryCommand[])
    await act(async () => {
      (await services.bible.execute(command))._unsafeUnwrap();
    });
  await until(() => scenes(view).length === 1);
  const before = manuscript(view);
  const chapter = async () =>
    (await loadStory(storage))
      ._unsafeUnwrap()
      .chapters.find((c) => c.id === "one");
  const was = await chapter();
  const dialog = () => document.querySelector<HTMLElement>("dialog.confirm");

  // Cancel leaves it, and the focus where it was.
  railRow(view, "I").focus();
  await pressKey(railRow(view, "I"), "Delete");
  expect(dialog()?.textContent).toContain("Its 1 scene stays in Book.");
  expect(dialog()?.textContent).toContain(
    "Its synopsis and notes are deleted.",
  );
  await click(control(required(dialog() ?? undefined), "Cancel"));
  expect(dialog()).toBeNull();
  expect(document.activeElement).toBe(railRow(view, "I"));

  await clickRow(view, "I");
  await rowMenu(view, "I", "Delete chapter…");
  await click(control(required(dialog() ?? undefined), "Delete chapter"));
  await until(() => !manuscript(view).includes("  I"));
  expect(manuscript(view)).toEqual(["Book", "  1 Storm, planned", "  II"]);
  // Its page is gone from the tabs too.
  expect(openTabs(services.workspace.tabs.get()).join()).not.toContain("one");
  const toast = required(
    document.querySelector<HTMLElement>(".toast") ?? undefined,
  );
  expect(toast.textContent).toContain("Deleted “I”.");
  await click(control(toast, "Undo"));
  await until(() => manuscript(view).includes("  I"));
  expect(manuscript(view)).toEqual(before);
  expect(await chapter()).toEqual(was);
  expect(document.querySelector(".toast")).toBeNull();
});

test("an Undo the storage refuses stays, says why and works the next time", async () => {
  const real = createMemoryStorage();
  let refuse = false;
  const storage: StorageAdapter = {
    ...real,
    // The connection closes and opens again after a failure.
    close: () => {},
    batch: (writes, origin) => {
      if (!refuse) return real.batch(writes, origin);
      return errAsync({
        kind: "failure",
        operation: "save",
        message: "disk",
        cause: null,
      });
    },
  };
  const { services } = await renderWorld({ storage });
  const { objects, bible } = services;
  const run = (command: StoryCommand) =>
    act(async () => void (await bible.execute(command))._unsafeUnwrap());
  await run({ type: "addBook", id: "b", title: "One" });
  await run({ type: "addChapter", id: "c", title: "Storm", bookId: "b" });
  await run({ type: "updateChapter", id: "c", notes: "Only here" });
  for (const id of ["Alpha", "Beta"])
    await run({ type: "addScene", id, title: id, summary: "" });

  await act(async () => {
    await objects.remove({ kind: "chapter", id: "c" });
    const asked = objects.question.get();
    objects.question.set(null);
    if (asked?.kind === "delete") asked.confirm();
  });
  await until(() => objects.undos.get().length === 1, "the deletion");
  await act(
    async () => void (await objects.step({ kind: "scene", id: "Beta" }, "up")),
  );
  await act(() => objects.undo());
  refuse = true;
  await act(() => objects.undo());
  expect(document.querySelector(".toast")?.textContent).toContain("Not undone");
  refuse = false;
  await act(() => objects.undo());
  const story = (await loadStory(storage))._unsafeUnwrap();
  expect(story.chapters[0]?.notes).toBe("Only here");
  expect(objects.undos.get()).toEqual([]);

  // Two at once: the second waits for the first to be saved.
  await act(async () => {
    await services.trash.remove({ kind: "scene", id: "Alpha" }, "Alpha");
  });
  await run({ type: "addScene", id: "Gamma", title: "Gamma", summary: "" });
  await act(
    async () => void (await objects.step({ kind: "scene", id: "Gamma" }, "up")),
  );
  await act(() => Promise.all([objects.undo(), objects.undo()]));
  expect(objects.undos.get()).toEqual([]);
  expect(document.querySelector(".toast")).toBeNull();
});

test("a second Undo waits, and stops when the first is refused", async () => {
  const real = createMemoryStorage();
  let refuse = false;
  const storage: StorageAdapter = {
    ...real,
    close: () => {},
    batch: (writes, origin) =>
      refuse
        ? errAsync({
            kind: "failure",
            operation: "save",
            message: "disk",
            cause: null,
          })
        : real.batch(writes, origin),
  };
  const { services } = await renderWorld({ storage });
  const { objects, bible } = services;
  for (const id of ["Alpha", "Beta", "Gamma"])
    await act(
      async () =>
        void (
          await bible.execute({ type: "addScene", id, title: id, summary: "" })
        )._unsafeUnwrap(),
    );
  const order = async () =>
    (await loadStory(storage))
      ._unsafeUnwrap()
      .scenes.map(({ id }) => id)
      .join();
  await act(() => objects.remove({ kind: "scene", id: "Beta" }));
  await act(() => objects.remove({ kind: "scene", id: "Gamma" }));
  await until(() => objects.undos.get().length === 2, "both removals");
  refuse = true;
  await act(() => Promise.all([objects.undo(), objects.undo()]));
  expect(objects.undos.get()).toHaveLength(2);
  expect(objects.undos.get().filter((u) => u.problem !== null)).toHaveLength(1);
  refuse = false;
  await act(() => Promise.all([objects.undo(), objects.undo()]));
  expect(objects.undos.get()).toEqual([]);
  expect(await order()).toBe("Alpha,Beta,Gamma");
});

test("undoing a folder's move puts it back in its place, one move at a time", async () => {
  const { services, storage } = await renderWorld();
  const { objects, bible } = services;
  for (const id of ["X", "Y", "Z"])
    await act(async () => {
      (
        await bible.execute({ type: "addFolder", id, name: id, parentId: null })
      )._unsafeUnwrap();
    });
  const folders = async () =>
    (await loadStory(storage))
      ._unsafeUnwrap()
      .folders.filter(({ id }) => id.length === 1)
      .map(({ id, parentId, order }) => ({ id, parentId, order }))
      .sort((a, b) => a.id.localeCompare(b.id));
  const before = await folders();
  const x = { kind: "folder", id: "X" } as const;
  await act(() => objects.file(x, "Z"));
  await act(() => objects.undo());
  expect(await folders()).toEqual(before);

  await act(() => Promise.all([objects.file(x, "Y"), objects.file(x, "Z")]));
  await act(() => objects.undo());
  expect((await folders())[0]?.parentId).toBe("Y");
  await act(() => objects.undo());
  expect(await folders()).toEqual(before);
});

test("the change log says the writer made, moved, named and deleted each thing, and undid it", async () => {
  viewport(1400);
  const { services, storage } = await renderWorld();
  const { objects } = services;
  const story = async () => (await loadStory(storage))._unsafeUnwrap();
  let told = 0;
  /** What the log gained from `work`. */
  const logged = async (work: () => unknown) => {
    await act(async () => void (await work()));
    const names = await namesOf(storage);
    const added = names.slice(told);
    told = names.length;
    return added;
  };
  /** Deletes one thing, answering the question if it asks one. */
  const removed = (target: Parameters<typeof objects.remove>[0]) =>
    logged(async () => {
      const count = objects.undos.get().length;
      await objects.remove(target);
      const asked = objects.question.get();
      objects.question.set(null);
      if (asked?.kind === "delete") asked.confirm();
      for (let i = 0; i < 60 && objects.undos.get().length === count; i++)
        await new Promise((resolve) => setTimeout(resolve, 5));
    });
  const undone = () => logged(() => objects.undo());
  await logged(() => undefined);

  expect(await logged(() => objects.addContainer("book"))).toEqual([
    "writer addBook",
  ]);
  const book = required((await story()).books[0]).id;
  for (let i = 0; i < 2; i++)
    expect(
      await logged(() => objects.addContainer("chapter", { bookId: book })),
    ).toEqual(["writer addChapter"]);
  const [one, two] = containersInOrder(await story(), "chapter", book).map(
    ({ id }) => id,
  );
  if (!one || !two) throw new Error("missing chapters");
  expect(
    await logged(() => objects.addScene({ kind: "chapter", id: one })),
  ).toEqual(["writer addScene"]);
  const first = required((await story()).scenes[0]).id;
  expect(
    await logged(() => objects.addScene({ kind: "after", id: first })),
  ).toEqual(["writer addScene"]);

  for (const [target, label] of [
    [{ kind: "book", id: book }, "updateBook"],
    [{ kind: "chapter", id: one }, "updateChapter"],
    [{ kind: "scene", id: first }, "updateScene"],
  ] as const)
    expect(await logged(() => objects.rename(target, "Storm"))).toEqual([
      `writer ${label}`,
    ]);

  expect(
    await logged(() => objects.step({ kind: "scene", id: first }, "down")),
  ).toEqual(["writer moveScene"]);
  expect(
    await logged(() => objects.step({ kind: "chapter", id: one }, "down")),
  ).toEqual(["writer moveChapter"]);
  expect(
    await logged(() =>
      objects.placeScene(first, {
        home: { bookId: book, chapterId: two },
        drop: "end",
      }),
    ),
  ).toEqual(["writer moveScene"]);

  expect(await removed({ kind: "chapter", id: two })).toEqual([
    "writer removeChapter",
  ]);
  expect(await undone()).toEqual(["writer restoreChapter"]);
  expect(await removed({ kind: "book", id: book })).toEqual([
    "writer removeBook",
  ]);
  expect(await undone()).toEqual(["writer restoreBook"]);

  expect(await logged(() => objects.addFolder(null))).toEqual([
    "writer addFolder",
  ]);
  const folder = required(
    (await story()).folders.find(({ name }) => name === "Untitled folder"),
  ).id;
  expect(
    await logged(() => objects.rename({ kind: "folder", id: folder }, "Port")),
  ).toEqual(["writer renameFolder"]);
  expect(await removed({ kind: "folder", id: folder })).toEqual([
    "writer removeFolder",
  ]);
  expect(await undone()).toEqual(["writer restoreFolder"]);
  expect((await story()).folders.map(({ name }) => name)).toContain("Port");
  expect(await brokenLinks(storage)).toEqual([]);
});

test("⌘-click and Open to the side show a row beside what is open", async () => {
  viewport(1400);
  const { view, services, workspace } = await renderWorld();
  await act(async () => {
    (
      await services.bible.execute({ type: "addBook", id: "b", title: "Book" })
    )._unsafeUnwrap();
  });
  await until(() => manuscript(view).length === 1);
  await clickRow(view, "Book");
  const before = workspace.tabs.get().panes[0]?.active;
  await act(async () =>
    railRow(view, "Places")
      .querySelector("a")
      ?.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          metaKey: true,
        }),
      ),
  );
  expect(openTabs(workspace.tabs.get()).join()).toContain("starter-places");
  // happy-dom gives the panes no width, so there is no room for a second.
  expect(workspace.tabs.get().panes[0]?.open).toContain(before ?? "");
});

test("same-titled books and chapters fold independently after old keys, rename, insertion and reload", async () => {
  const { view, services, storage, keyValue } = await renderWorld();
  const command = async (c: Parameters<typeof services.bible.execute>[0]) =>
    act(async () => {
      (await services.bible.execute(c))._unsafeUnwrap();
      await services.bible.refresh();
    });
  for (const [i, title] of ["One", "Two", "One"].entries()) {
    await command({ type: "addBook", id: `b${i}`, title });
    await command({
      type: "addChapter",
      id: `c${i}`,
      title: "Same",
      bookId: `b${i}`,
    });
    await command({
      type: "addScene",
      id: `s${i}`,
      title: `Scene ${i}`,
      summary: "",
    });
    await command({
      type: "moveScene",
      id: `s${i}`,
      index: i,
      bookId: `b${i}`,
      chapterId: `c${i}`,
    });
  }
  // Exercise the original persisted key name and ambiguous title-based values.
  keyValue.setItem(
    "worldcrafter:real:sidebar",
    JSON.stringify({
      folded: ["check", "plan"],
      tree: ["book:One", "chapter:One:1:Same"],
      collapsed: false,
    }),
  );
  const { loadSidebarState } = await import("./sidebar");
  expect(loadSidebarState(keyValue, "real").foldedTree.size).toBe(0);
  expect(loadSidebarState(keyValue, "real").folded).toEqual(new Set(["plan"]));
  const books = (scope = view) =>
    railRows(scope)
      .filter((row) => row.dataset.row?.startsWith("book:"))
      .map((row) => [
        row.getAttribute("aria-label"),
        row.getAttribute("aria-expanded"),
      ]);
  await foldRow(view, "One");
  expect(books()).toEqual([
    ["One", "false"],
    ["Two", "true"],
    ["One", "true"],
  ]);
  const lastChapter = required(
    railRows(view).find((row) => row.dataset.row === "chapter:c2"),
  );
  await click(findElement(lastChapter, ".rail-fold"));
  await command({ type: "updateBook", id: "b0", title: "Renamed" });
  await command({ type: "addBook", id: "inserted", title: "One" });
  await command({ type: "moveBook", id: "inserted", index: 0, order: -1 });
  // The new book is empty, so it has nothing to fold.
  expect(books()).toEqual([
    ["One", null],
    ["Renamed", "false"],
    ["Two", "true"],
    ["One", "true"],
  ]);
  const expected = new Set(["container:book:b0", "container:chapter:c2"]);
  expect(loadSidebarState(keyValue, "real").foldedTree).toEqual(expected);
  unmount();
  const again = await renderWorld({ storage, keyValue });
  expect(again.services.sidebar.get().foldedTree).toEqual(expected);
  expect(
    railRows(again.view)
      .filter((row) => row.getAttribute("aria-expanded") === "false")
      .map((row) => row.getAttribute("aria-label")),
  ).toEqual(["Renamed", "Same"]);
});

test("rename and move empty and populated containers; backlinks use manuscript numbers", async () => {
  const { view, services, router, storage } = await renderWorld();
  const command = async (c: Parameters<typeof services.bible.execute>[0]) =>
    act(async () => {
      (await services.bible.execute(c))._unsafeUnwrap();
      await services.bible.refresh();
    });
  const commands: Parameters<typeof services.bible.execute>[0][] = [
    { type: "addBook", id: "one", title: "One" },
    { type: "addBook", id: "two", title: "Two" },
    { type: "addChapter", id: "first", title: "First", bookId: "one" },
    { type: "addChapter", id: "second", title: "Second", bookId: "one" },
    { type: "addChapter", id: "empty", title: "Empty", bookId: "two" },
    { type: "addScene", id: "a", title: "Arrival", summary: "" },
    { type: "moveScene", id: "a", index: 0, bookId: "one", chapterId: "first" },
    { type: "addScene", id: "b", title: "Bridge", summary: "" },
    {
      type: "moveScene",
      id: "b",
      index: 1,
      bookId: "one",
      chapterId: "second",
    },
    {
      type: "addEntity",
      id: "place",
      name: "Harbour",
      kind: "place",
      notes: "",
    },
    {
      type: "setSceneLinks",
      id: "b",
      how: "plants",
      refs: [{ kind: "entity", id: "place" }],
    },
  ];
  for (const c of commands) await command(c);
  expect(scenes(view)[1]?.getAttribute("aria-label")).toBe(
    "2.1 Bridge, planned",
  );
  await act(async () =>
    router.navigate({ to: "/world", search: { at: "entity:place" } }),
  );
  await until(() => view.querySelector(".article-backlinks") !== null);
  expect(view.querySelector(".article-scenes .num")?.textContent).toBe("2.1");
  const stored = async () => (await loadStory(storage))._unsafeUnwrap();
  await pressKey(railRow(view, "Second"), "F2");
  await nameRow(view, "Crossing");
  await until(() => manuscript(view).includes("  Crossing"));
  await rowMenu(view, "Crossing", "Move to book", "Two");
  await until(() => manuscript(view).at(-1)?.includes("Bridge") === true);
  expect((await stored()).scenes.find((s) => s.id === "b")?.bookId).toBe("two");
  await rowMenu(view, "Two", "Move up");
  await until(() => manuscript(view)[0] === "Two");
  expect((await stored()).scenes.map((s) => s.id)).toEqual(["b", "a"]);
  await rowMenu(view, "Empty", "Move to book", "One");
  await until(() => manuscript(view).at(-1) === "  Empty");
  expect((await stored()).chapters.find((c) => c.id === "empty")?.bookId).toBe(
    "one",
  );
  await rowMenu(view, "Empty", "Move up");
  await until(() => manuscript(view).at(-1)?.includes("Arrival") === true);
  await command({ type: "addBook", id: "empty-book", title: "Empty book" });
  await rowMenu(view, "Empty book", "Move up");
  await rowMenu(view, "Empty book", "Move up");
  await until(() => manuscript(view)[0] === "Empty book");
  await command({ type: "addBook", id: "tail", title: "Tail" });
  // Dropped on the last row of a book, a book goes after all of it.
  await dragOnto(railRow(view, "Empty book"), railRow(view, "Tail"), 0.9);
  await until(() => manuscript(view).at(-1) === "Empty book");
  expect(manuscript(view)).toEqual([
    "Two",
    "  Crossing",
    "    1.1 Bridge, planned",
    "One",
    "  Empty",
    "  First",
    "    2.1 Arrival, planned",
    "Tail",
    "Empty book",
  ]);
  // The list of places reads in the manuscript's order, not the records'.
  await openMenu(railRow(view, "2.1 Arrival, planned"), "Actions for");
  await chooseMenuItem("Move to chapter");
  expect(menuLabels().slice(1)).toEqual([
    "Crossing",
    "No chapter",
    "Empty",
    "First",
    "No chapter",
    "No chapter",
    "No chapter",
    "Outside every book",
  ]);
  await chooseMenuItem("Crossing");
  await until(() => manuscript(view)[3]?.includes("Arrival") === true);
  expect((await stored()).scenes.map((s) => s.chapterId)).toEqual([
    "second",
    "second",
  ]);
  const before = view.querySelector(".article-scenes .num")?.textContent;
  await act(async () => {
    (await services.manuscript.startProse("b"))._unsafeUnwrap();
    await services.bible.refresh();
  });
  await act(async () =>
    router.navigate({ to: "/world", search: { at: "entity:place" } }),
  );
  expect(view.querySelector(".article-scenes .num")?.textContent).toBe(before);
});

test("read-only manuscript shows its rows without creation, move or first-prose actions", async () => {
  const { executeStoryCommands } = await import("~/story/store");
  const storage = createMemoryStorage();
  (
    await executeStoryCommands(storage, [
      { type: "addBook", id: "book", title: "Book" },
      { type: "addChapter", id: "chapter", title: "Chapter", bookId: "book" },
      { type: "addScene", id: "scene", title: "Plan", summary: "" },
      {
        type: "moveScene",
        id: "scene",
        index: 0,
        bookId: "book",
        chapterId: "chapter",
      },
    ])
  )._unsafeUnwrap();
  const { view, router } = await renderWorld({ storage, readOnly: true });
  expect(manuscript(view)).toEqual([
    "Book",
    "  Chapter",
    "    1.1 Plan, planned",
  ]);
  expect(view.querySelector('.rail [aria-label^="New"]')).toBeNull();
  expect(view.querySelector('.rail [draggable="true"]')).toBeNull();
  await pressKey(railRow(view, "Chapter"), "Delete");
  await pressKey(railRow(view, "1.1 Plan, planned"), "ArrowUp", {
    altKey: true,
  });
  expect(document.querySelector("dialog.confirm")).toBeNull();
  expect((await loadStory(storage))._unsafeUnwrap().chapters).toHaveLength(1);
  await act(async () =>
    router.navigate({ to: "/world", search: { at: "scene:scene" } }),
  );
  expect(controls(view).some((b) => b.textContent === "Start writing")).toBe(
    false,
  );
  expect((await storage.documents.list())._unsafeUnwrap()).toHaveLength(0);
});

/** Advance only checkpoint intervals; DOM and router tasks retain their clock. */
function checkpointClock() {
  const schedule = globalThis.setInterval;
  const cancel = globalThis.clearInterval;
  const timers = new Map<ReturnType<typeof setInterval>, () => void>();
  let starts = 0;
  const scheduled = spyOn(globalThis, "setInterval").mockImplementation(((
    handler: TimerHandler,
    delay?: number,
    ...args: unknown[]
  ) => {
    if (delay !== 60000 || typeof handler !== "function")
      return schedule(handler, delay, ...args);
    const id = schedule(() => {}, delay);
    timers.set(id, () => handler(...args));
    starts++;
    return id;
  }) as typeof setInterval);
  const cancelled = spyOn(globalThis, "clearInterval").mockImplementation(
    (id) => {
      timers.delete(id as ReturnType<typeof setInterval>);
      cancel(id as ReturnType<typeof setInterval> | undefined);
    },
  );
  cleanups.push(() => {
    for (const id of timers.keys()) cancel(id);
    scheduled.mockRestore();
    cancelled.mockRestore();
  });
  return {
    timers,
    starts: () => starts,
    tick: () =>
      act(async () => {
        for (const tick of timers.values()) tick();
      }),
  };
}

async function versionStorage() {
  const factory = new IDBFactory();
  const name = crypto.randomUUID();
  const storage = (
    await openIndexedDbStorage({ name, factory })
  )._unsafeUnwrap();
  const store = (await openRevisionStorage({ name, factory }))._unsafeUnwrap();
  cleanups.push(() => {
    store.close();
    storage.close();
  });
  return {
    storage,
    store,
    history: {
      store,
      active: "main",
      name: "Main",
      warning: "Checkout stopped. Review your saved work.",
    },
  };
}

const pressEscape = () =>
  act(async () => {
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
const versionsDialog = () =>
  required(document.querySelector<HTMLElement>(".history-dialog") ?? undefined);
async function openVersions(view: HTMLElement) {
  await click(findElement(view, ".history-open"));
  await until(
    () =>
      !!document.querySelector(".history-body") &&
      !document.querySelector(".history-dialog progress"),
    "idle Versions dialog",
  );
  return versionsDialog();
}

for (const width of [320, 860, 1180, 1400])
  test(`one list of places and current-page navigation at ${width}px`, async () => {
    viewport(width);
    const { view, router, services } = await renderWorld();
    expect(view.querySelectorAll('.rail a[href="/overview"]')).toHaveLength(1);
    const home = placeRow(view, "Home");
    expect(home.getAttribute("aria-current")).toBe("page");
    await act(async () => router.navigate({ to: "/overview" }));
    if (width <= 1180) {
      await click(findElement(view, ".rail-toggle"));
      expect(
        view.querySelector(".workspace")?.hasAttribute("data-rail-open"),
      ).toBe(true);
      home.focus();
      // Native Enter on an anchor dispatches click, even for the current URL.
      await click(home);
      expect(
        view.querySelector(".workspace")?.hasAttribute("data-rail-open"),
      ).toBe(false);
      expect(document.activeElement).toBe(
        view.querySelector('.pane[data-focused="true"]'),
      );
      // Trash, empty, is in the drawer too, and following it closes the drawer.
      await click(findElement(view, ".rail-toggle"));
      const trash = findElement(view, '.rail-foot a[href="/trash"]');
      trash.focus();
      await click(trash);
      expect(router.state.location.pathname).toBe("/trash");
      expect(
        view.querySelector(".workspace")?.hasAttribute("data-rail-open"),
      ).toBe(false);
      expect(view.querySelector(".trash-sheet")?.textContent).toContain(
        "Trash",
      );
      await act(async () => router.navigate({ to: "/overview" }));
    }
    await click(heading(view, "world"));
    expect(sectionOpen(view, "world")).toBe(false);
    await click(home);
    expect(sectionOpen(view, "world")).toBe(false);
    expect(services.sidebar.get().folded.has("world")).toBe(true);
  });

test("Versions and the drawer return focus to a visible control across a resize", async () => {
  viewport(1400);
  const { view } = await renderWorld(await versionStorage());
  const toggle = findElement(view, ".rail-toggle");
  await openVersions(view);
  await act(async () => viewport(320));
  await pressEscape();
  expect(document.activeElement).toBe(toggle);
  await click(toggle);
  await openVersions(view);
  await pressEscape();
  expect(document.activeElement).toBe(view.querySelector(".history-open"));
  await pressEscape();
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(toggle);
});

test("one writer checkpoint clock survives dialog, drawer, collapse and split changes; none after unmount", async () => {
  viewport(1400);
  const clock = checkpointClock();
  const fixture = await versionStorage();
  const { view, workspace, services } = await renderWorld(fixture);
  const publish = spyOn(fixture.store, "publish");
  cleanups.push(() => publish.mockRestore());
  expect(clock.timers.size).toBe(1);
  await clock.tick();
  await until(() => publish.mock.calls.length === 1, "automatic checkpoint");
  await until(
    () =>
      !view.querySelector(".history-alert")?.textContent?.includes("Cannot"),
  );
  expect(view.querySelector(".history-alert")?.textContent).toContain(
    "Checkout stopped",
  );
  await clock.tick();
  await settle();
  expect(publish.mock.calls).toHaveLength(1);
  for (const width of [320, 860, 1400, 320]) {
    await act(async () => viewport(width));
    const toggle = findElement(view, ".rail-toggle");
    if (toggle.getAttribute("aria-expanded") === "false") await click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    await openVersions(view);
    // Loading disables the initially focused control in Chromium; reproduce BODY focus.
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);
    await pressEscape();
    expect(document.querySelector(".history-dialog")).toBeNull();
    expect(document.activeElement).toBe(view.querySelector(".history-open"));
    if (width <= 1180)
      expect(
        view.querySelector(".workspace")?.hasAttribute("data-rail-open"),
      ).toBe(true);
    await act(async () => {
      services.sidebar.setCollapsed(true);
      workspace.commands.splitRight(workspace.tabs.get().activePaneId);
    });
    expect(clock.timers.size).toBe(1);
    expect(clock.starts()).toBe(1);
  }
  await act(async () => {
    (
      await fixture.storage.documents.save({
        id: "saved",
        title: "Saved",
        content: [],
        updatedAt: 2,
      })
    )._unsafeUnwrap();
  });
  const before = publish.mock.calls.length;
  await clock.tick();
  await until(
    () => publish.mock.calls.length === before + 1,
    "split writer checkpoint",
  );
  unmount();
  expect(clock.timers.size).toBe(0);
});

test("readers have a Versions warning and zero checkpoint clocks", async () => {
  const clock = checkpointClock();
  const fixture = await versionStorage();
  const { view } = await renderWorld({ ...fixture, readOnly: true });
  expect(clock.timers.size).toBe(0);
  expect(view.querySelector(".history-open")).toBeNull();
  expect(view.querySelector(".history-muted")?.textContent).toContain(
    "Versions",
  );
  expect(view.querySelectorAll(".history-muted")).toHaveLength(1);
});

test("Versions pins its checkpoint, names milestones, guards checkout, and retries a failed flush", async () => {
  const fixture = await versionStorage();
  const { view, services, workspace } = await renderWorld(fixture);
  let dialog = await openVersions(view);
  const state = async () => (await fixture.store.state())._unsafeUnwrap();
  const initial = await state();
  await click(control(dialog, "Name checkpoint"));
  const input = required(
    dialog.querySelector<HTMLInputElement>('input[name="name"]') ?? undefined,
  );
  input.value = "Milestone";
  const nativeFormData = globalThis.FormData;
  // happy-dom form elements require its FormData implementation.
  Object.assign(globalThis, { FormData: DOMFormData });
  try {
    await act(async () =>
      input.form?.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      ),
    );
  } finally {
    Object.assign(globalThis, { FormData: nativeFormData });
  }
  await until(() => !document.querySelector(".history-dialog progress"));
  const named = await state();
  // The form it was named in is gone; the dialog's own actions have focus.
  await until(
    () => document.activeElement?.closest(".history-summary") != null,
    "the focus",
  );
  expect(draft(named.catalog).head).not.toBe(draft(initial.catalog).head);
  expect(dialog.textContent).toContain("Milestone");
  await click(control(dialog, "New version"));
  await until(
    () => !!dialog.querySelector('input[name="name"]'),
    "new version form",
  );
  const fork = required(
    dialog.querySelector<HTMLInputElement>('input[name="name"]') ?? undefined,
  );
  fork.value = "Existing named draft";
  Object.assign(globalThis, { FormData: DOMFormData });
  try {
    await act(async () =>
      fork.form?.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      ),
    );
  } finally {
    Object.assign(globalThis, { FormData: nativeFormData });
  }
  await until(() => !document.querySelector(".history-dialog progress"));
  expect((await state()).catalog.drafts[1]?.name).toBe("Existing named draft");
  await click(control(dialog, "Switch version"));
  await act(async () =>
    services.home.field("summary").type("Unfinished World home"),
  );
  await click(control(dialog, "Continue"));
  await until(() => !document.querySelector(".history-dialog progress"));
  expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
    "World home",
  );
  expect((await state()).catalog.active).toBe("main");
  await act(async () => services.home.field("summary").discard());
  await act(async () =>
    services.talk.setUnsent("topic", {
      title: "Unsent",
      text: "Keep this message",
    }),
  );
  await click(control(dialog, "Continue"));
  await until(() => !document.querySelector(".history-dialog progress"));
  expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
    "unsent discussion drafts",
  );
  expect(services.talk.unsent.get().get("topic")?.text).toBe(
    "Keep this message",
  );
  await act(async () =>
    services.talk.setUnsent("topic", { title: "", text: "" }),
  );
  const flush = spyOn(workspace, "flushAll").mockRejectedValue(
    new Error("Test save failed"),
  );
  await click(control(dialog, "Continue"));
  await until(() => !document.querySelector(".history-dialog progress"));
  expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
    "Test save failed",
  );
  expect((await state()).catalog.active).toBe("main");
  flush.mockRestore();
  const afterSave = spyOn(workspace, "flushAll").mockImplementationOnce(
    async () => {
      services.home.field("summary").type("Typed during checkpoint");
    },
  );
  await click(control(dialog, "Continue"));
  await until(() => !document.querySelector(".history-dialog progress"));
  expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
    "World home",
  );
  afterSave.mockRestore();
  await act(async () => services.home.field("summary").discard());
  await click(control(dialog, "Refresh"));
  await until(() => !document.querySelector(".history-dialog progress"));
  expect(dialog.querySelector('[role="alert"]')).toBeNull();
  await pressEscape();
  dialog = await openVersions(view);
  expect(dialog.textContent).toContain("Existing named draft");
  await click(findElement(dialog, '[aria-label="More about versions"]'));
  await click(findElement(dialog, ".menu .menu-item"));
  expect(dialog.querySelector(".history-main h2")?.textContent).toBe(
    "Activity",
  );
  await click(control(dialog, "Restore"));
  expect(dialog.textContent).toContain("Restore these versions and proposals");
  const replace = spyOn(location, "replace").mockImplementation(() => {});
  try {
    await click(control(dialog, "Continue"));
    await until(() => replace.mock.calls.length === 1, "recovery handoff");
    const url = new URL(String(replace.mock.calls[0]?.[0]));
    expect(url.hash).toBe("#/overview");
    expect(url.searchParams.get("world")).toBe("real");
    const nonce = url.searchParams.get("checkout");
    const handoff = JSON.parse(
      sessionStorage.getItem(`worldcrafter:checkout:${nonce}`) ?? "null",
    );
    expect(handoff.ticket.action.kind).toBe("operation");
    sessionStorage.removeItem(`worldcrafter:checkout:${nonce}`);
  } finally {
    replace.mockRestore();
  }
  await pressEscape();
});

test("the checkpoint clock skips unsaved work, generation and an open dialog, and recovers after failure", async () => {
  const clock = checkpointClock();
  const fixture = await versionStorage();
  // No checkout warning, so this test can observe the automatic failure itself.
  fixture.history.warning = "";
  const { view, workspace, services } = await renderWorld(fixture);
  const publish = spyOn(fixture.store, "publish");
  const dirty = spyOn(workspace, "hasUnsavedChanges").mockReturnValue(true);
  const flush = spyOn(workspace, "flushAll");
  cleanups.push(() => {
    publish.mockRestore();
    dirty.mockRestore();
    flush.mockRestore();
  });
  await clock.tick();
  await settle();
  expect(publish.mock.calls).toHaveLength(0);
  dirty.mockReturnValue(false);
  const running = spyOn(services.talk.running, "get").mockReturnValue(
    new Map([
      [
        "running",
        { message: null, after: 0, status: "Running", text: "", calls: [] },
      ],
    ]),
  );
  cleanups.push(() => running.mockRestore());
  await clock.tick();
  await settle();
  expect(publish.mock.calls).toHaveLength(0);
  running.mockReturnValue(new Map());
  flush.mockRejectedValueOnce(new Error("Automatic save failed"));
  await clock.tick();
  await until(() => !!view.querySelector(".history-alert"));
  expect(view.querySelector(".history-alert")?.textContent).toContain(
    "Automatic save failed",
  );
  expect(publish.mock.calls).toHaveLength(0);
  await clock.tick();
  await until(() => publish.mock.calls.length === 1);
  await until(() => !view.querySelector(".history-alert"));
  await openVersions(view);
  await act(async () => {
    (
      await fixture.storage.documents.save({
        id: "later",
        title: "Later",
        content: [],
        updatedAt: 3,
      })
    )._unsafeUnwrap();
  });
  const before = publish.mock.calls.length;
  await clock.tick();
  await settle();
  expect(publish.mock.calls).toHaveLength(before);
  await pressEscape();
  await clock.tick();
  await until(() => publish.mock.calls.length === before + 1);
});

test("busy Versions consumes BODY Escape and workspace shortcuts until its checkpoint finishes", async () => {
  viewport(320);
  const fixture = await versionStorage();
  const { view, workspace, services } = await renderWorld(fixture);
  let release = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const flush = spyOn(workspace, "flushAll").mockImplementationOnce(
    () => pending,
  );
  try {
    await click(findElement(view, ".rail-toggle"));
    await click(findElement(view, ".history-open"));
    await until(() => !!document.querySelector(".history-dialog progress"));
    (document.activeElement as HTMLElement | null)?.blur();
    await pressEscape();
    expect(document.querySelector(".history-dialog")).not.toBeNull();
    await act(async () =>
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "b",
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    expect(services.sidebar.get().collapsed).toBe(false);
    expect(
      view.querySelector(".workspace")?.hasAttribute("data-rail-open"),
    ).toBe(true);
    await act(async () => release());
    await until(() => !document.querySelector(".history-dialog progress"));
    await pressEscape();
    expect(document.querySelector(".history-dialog")).toBeNull();
    expect(document.activeElement).toBe(view.querySelector(".history-open"));
    expect(
      view.querySelector(".workspace")?.hasAttribute("data-rail-open"),
    ).toBe(true);
  } finally {
    release();
    flush.mockRestore();
  }
});

for (const width of [320, 860])
  test(`a new article closes the drawer, and leaving the menu keeps focus inside it at ${width}px`, async () => {
    viewport(width);
    const { view, router, services } = await renderWorld();
    await click(findElement(view, ".rail-toggle"));
    expect(
      view.querySelector(".workspace")?.hasAttribute("data-rail-open"),
    ).toBe(true);
    await openMenu(view, "New in World");
    await chooseMenuItem("New person");
    const title = view.querySelector<HTMLInputElement>(".article-title");
    expect(title).not.toBeNull();
    expect(
      view.querySelector(".workspace")?.hasAttribute("data-rail-open"),
    ).toBe(false);
    expect(document.activeElement).toBe(title);
    expect(title?.selectionEnd).toBe(title?.value.length);
    await act(() => router.navigate({ to: "/overview" }));
    await click(findElement(view, ".rail-toggle"));
    // Closing the menu gives focus back, and the drawer stays open.
    const trigger = findElement(view, '[aria-label="New in World"]');
    await act(async () => trigger.focus());
    await click(trigger);
    await pressKey(required(document.activeElement ?? undefined), "Escape");
    expect(document.querySelector(".menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(
      view.querySelector(".workspace")?.hasAttribute("data-rail-open"),
    ).toBe(true);
    expect(services.articles.creation.get().pending).toBe(false);
  });
