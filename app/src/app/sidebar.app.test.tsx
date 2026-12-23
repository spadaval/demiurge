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
import { okAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { draft } from "~/history/repository";
import type { BackendProfile } from "~/llm/types";
import { openIndexedDbStorage, openRevisionStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import type { StoryCommand } from "~/story/commands";
import { loadStory } from "~/story/store";
import { createTalk } from "~/talk/talk";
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
    section === "world"
      ? '[aria-label="Fold World"]'
      : `#sidebar-${section}-heading`,
  );
  if (!found) throw new Error(`No ${section} heading`);
  return found;
};

const sectionOpen = (view: HTMLElement, section: "story" | "world") =>
  view.querySelector(`#sidebar-${section}`) !== null;

test("a fresh world shows Manuscript, Story trees and World together, with no view switch", async () => {
  const { view } = await renderWorld();
  await until(() => view.querySelector(".wiki-tree") !== null, "the tree");
  expect(view.querySelector(".rail-views")).toBeNull();
  expect(view.querySelector(".rail [role=tablist]")).toBeNull();
  expect(heading(view, "story").textContent).toBe("Manuscript");
  expect(view.querySelector("#sidebar-world-heading")?.textContent).toBe(
    "World",
  );
  expect(sectionOpen(view, "story")).toBe(true);
  expect(sectionOpen(view, "world")).toBe(true);

  expect(view.querySelectorAll(".rail h2").length).toBe(3);
  const tools = (section: string) =>
    [...view.querySelectorAll(`#sidebar-${section} .inspect-row`)].map(
      (row) => row.textContent,
    );
  expect(tools("plan")).toEqual([
    "Scene order",
    "Timeline",
    "Cast & motivations",
  ]);
  expect(tools("check")).toEqual(["Open questions", "Contradictions"]);
  expect(control(view, "New scene", ".rail")).toBeDefined();
  // No drafts yet, so no Drafts heading; no empty sentence anywhere.
  expect(view.querySelector("#sidebar-drafts")).toBeNull();
  expect(view.querySelector(".rail-empty")).toBeNull();

  const world = view.querySelector("#sidebar-world") as HTMLElement;
  expect(world.querySelectorAll(".inspect-row")).toHaveLength(2);
  expect(
    [...world.querySelectorAll(".wiki-tree > li .wiki-name")].map(
      (name) => name.textContent,
    ),
  ).toEqual([
    "People",
    "Organizations",
    "Places",
    "Cultures",
    "Magic",
    "Objects",
    "History",
  ]);
  expect(view.querySelector(".sidebar-heading .sidebar-actions")).toBeNull();
  const worldHead = heading(view, "world").closest(".sidebar-section");
  expect(
    [...(worldHead?.querySelectorAll(".sidebar-actions button") ?? [])].map(
      (b) => b.textContent,
    ),
  ).toEqual(["New article", "Choose article kind", "New folder"]);

  // The speakers panel is gone.
  expect(view.textContent).not.toContain("Speaking in this scene");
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

  // A folded Wiki hides its actions. Home creates directly without unfolding it.
  await click(heading(view, "world"));
  expect(sectionOpen(view, "world")).toBe(false);
  expect(
    view.querySelector(
      ".sidebar-section:has(#sidebar-world-heading) .sidebar-actions",
    ),
  ).toBeNull();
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

test("the foot: Discussions, Trash and Settings, with no count at zero", async () => {
  const { view, router } = await renderWorld();
  const foot = view.querySelector(".rail-foot") as HTMLElement;
  expect(
    [...foot.querySelectorAll(".foot-row")].map((row) => row.textContent),
  ).toEqual(["Discussions", "Trash", "Settings"]);
  expect(foot.querySelector(".foot-count")).toBeNull();
  expect(foot.textContent).not.toContain("Nothing");
  expect(foot.textContent).not.toContain("Model");
  expect(foot.textContent).not.toContain("No model");

  await click(control(view, "Settings", ".rail-foot"));
  await until(() => router.state.location.pathname === "/settings");
  await click(control(view, "Discussions", ".rail-foot"));
  await until(() => router.state.location.pathname === "/talk");
  const worldTalk = control(view, "Discussions", ".rail-foot");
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
    view.querySelectorAll<HTMLAnchorElement>('.rail-foot a[href="/talk"]');
  const current = () =>
    view.querySelectorAll<HTMLAnchorElement>(
      '.rail-foot a[aria-current="page"]',
    );
  const count = view.querySelector<HTMLElement>(".rail-foot .foot-count");
  expect(count?.textContent).toBe("· 1");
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
  await click(
    view.querySelector<HTMLButtonElement>(".sidebar-collapse") as HTMLElement,
  );
  expect(workspace()?.hasAttribute("data-rail-collapsed")).toBe(true);
  await click(toggle as HTMLElement);
  expect(workspace()?.hasAttribute("data-rail-collapsed")).toBe(false);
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
  await click(
    view.querySelector<HTMLButtonElement>(".sidebar-collapse") as HTMLElement,
  );
  expect(workspace()?.hasAttribute("data-rail-open")).toBe(false);
});

test("⌘B from the prose editor collapses the sidebar and bolds nothing", async () => {
  viewport(1400);
  const { view, services, router } = await renderWorld();
  await click(control(view, "New scene", ".rail"));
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
    await click(control(view, "New scene", ".rail"));
    await until(
      () => view.querySelectorAll(".scene-row").length === i + 1,
      "the scene",
    );
  }
  const scenes = (await loadStory(storage))._unsafeUnwrap().scenes;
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
          id: scenes[i]?.id ?? "",
          book,
          chapter,
        })
      )._unsafeUnwrap();
    }
    await services.bible.refresh();
  });
  const tree = () =>
    [
      ...view.querySelectorAll<HTMLElement>(
        ".scene-list > li > .container-row, .scene-list > li > .scene-row",
      ),
    ].map(
      (row) =>
        `${"  ".repeat(Number(row.style.getPropertyValue("--depth")))}${
          row.classList.contains("container-row")
            ? `${row.textContent}${row.querySelector(".tree-fold")?.getAttribute("aria-expanded") === "false" ? " +" : ""}`
            : row.querySelector(".scene-position")?.textContent
        }`,
    );
  await until(() => tree().length === 8, "the tree");
  expect(tree()).toEqual([
    "Book One",
    "  Arrival",
    "    1.1",
    "  Harbour",
    "    2.1",
    "Book Two",
    "  Departure",
    "    1.1",
  ]);
  const row = (title: string) => {
    const found = [
      ...view.querySelectorAll<HTMLButtonElement>(".tree-fold"),
    ].find((b) => b.getAttribute("aria-label") === `Show contents of ${title}`);
    if (!found) throw new Error(`No ${title} row`);
    return found;
  };
  await click(row("Arrival"));
  await click(row("Book Two"));
  expect(tree()).toEqual([
    "Book One",
    "  Arrival +",
    "  Harbour",
    "    2.1",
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
  ways: [...view.querySelectorAll(".home-ways button")].map(
    (b) => b.textContent,
  ),
});

test("Home with no model: Set up a model opens Settings at Providers", async () => {
  const { view, router } = await renderWorld();
  expect(homeState(view)).toEqual({
    title: "Untitled world",
    line: "Begin with a scene or build the world around it.",
    next: "New scene",
    ways: ["Discussions", "Set up a model"],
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
    line: "Begin with a scene or build the world around it.",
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
    line: "Scene 1",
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

  // New scene: a scene in the bible, open in a tab.
  await click(control(view, "New scene", ".home"));
  await until(() => router.state.location.pathname.startsWith("/doc/"));
  expect((await loadStory(storage))._unsafeUnwrap().scenes).toHaveLength(1);
  await click(
    view.querySelector<HTMLButtonElement>(".tab-close") as HTMLElement,
  );
  await until(() => view.querySelector(".home") !== null, "Home");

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

  // Discussions: ask on the durable subject sheet.
  await click(control(view, "Discussions", ".home"));
  await until(() => view.querySelector(".topic-sheet") !== null, "the topic");
  expect(router.state.location.pathname).toBe("/talk");
  expect(
    view.querySelector<HTMLTextAreaElement>(".composer textarea")?.placeholder,
  ).toBe("Start a discussion about the world");
  expect(openTabs(workspace.tabs.get())).toHaveLength(2);
});

function findElement(parent: HTMLElement, selector: string) {
  const element = parent.querySelector<HTMLElement>(selector);
  if (!element) throw Error(`Missing ${selector}`);
  return element;
}

async function dragOnto(source: HTMLElement, target: HTMLElement) {
  const dataTransfer = new DataTransfer();
  for (const type of ["dragstart", "dragover", "drop", "dragend"]) {
    const node = type === "dragstart" || type === "dragend" ? source : target;
    const event = new MouseEvent(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
    await act(async () => {
      node.dispatchEvent(event);
    });
  }
}

test("a scene drop changes reading order while a tab drop only changes the strip", async () => {
  const { view, storage, workspace } = await renderWorld();
  for (const count of [1, 2]) {
    if (count === 2) await click(findElement(view, ".page .prose"));
    await click(control(view, "New scene", ".rail"));
    await until(
      () =>
        view.querySelectorAll(".scene-row").length === count &&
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
  await dragOnto(
    findElement(view, ".scene-list li:last-child a"),
    findElement(view, ".scene-list li:first-child a"),
  );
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
  await click(control(view, "Cast & motivations", ".rail"));
  await until(() => view.querySelector(".report-start") !== null);
  await click(control(view, "Add character", ".report-start"));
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
  await until(() => view.querySelector(".wiki-article") !== null);
  await click(findElement(view, '[aria-label="Add motivation for Tove"]'));
  await write(".motivation-row input", "Find a way home");
  await click(control(view, "Save", ".motivation-row"));
  await until(() => view.querySelector(".motivation-row") === null);
  const story = async () => (await loadStory(storage))._unsafeUnwrap();
  const before = await story();
  expect(before.drives[0]?.actorId).toBe(before.actors[0]?.id);
  expect(before.drives[0]?.want).toBe("Find a way home");
  const folder = control(view, "Places", ".wiki-tree").closest<HTMLElement>(
    ".wiki-row",
  );
  if (!folder) throw Error("No folder");
  await dragOnto(findElement(view, ".wiki-article a"), folder);
  const after = await story();
  expect(after.actors[0]?.folderId).toBe(
    after.folders.find((f) => f.name === "Places")?.id,
  );
  expect(after.drives).toEqual(before.drives);
});

test("World home replaces the report preview and Back returns to it", async () => {
  const { view, router } = await renderWorld();
  await click(control(view, "Scene order", ".rail"));
  await until(() => view.querySelector(".report-head") !== null);
  await click(control(view, "World", ".rail"));
  await until(() => view.querySelector(".home") !== null);
  expect(
    [...view.querySelectorAll(".tab-title")].map((t) => t.textContent),
  ).toEqual(["World home"]);
  await act(async () => router.history.back());
  await until(() => view.querySelector(".report-head") !== null);
  expect(router.state.location.search.at).toBe("reader-order");
});

test("a scene cannot cross a chapter boundary even when the titles match", async () => {
  const { view, storage, services } = await renderWorld();
  const chapters = ["Interlude", "Interlude", "Voyage", "Interlude"];
  for (const i of chapters.keys()) {
    await click(control(view, "New scene", ".rail"));
    await until(() => view.querySelectorAll(".scene-row").length === i + 1);
  }
  const ids = async () =>
    (await loadStory(storage))._unsafeUnwrap().scenes.map((s) => s.id);
  const original = await ids();
  await act(async () => {
    for (const [i, chapter] of chapters.entries()) {
      (
        await services.bible.execute({
          type: "setSceneChapter",
          id: original[i] ?? "",
          book: "Journey",
          chapter,
        })
      )._unsafeUnwrap();
    }
    await services.bible.refresh();
  });
  const positions = () =>
    [...view.querySelectorAll(".scene-position")].map((el) => el.textContent);
  await until(() => positions().includes("3.1"));
  const row = (position: string) => {
    const hit = [...view.querySelectorAll<HTMLElement>(".scene-row")].find(
      (el) => el.querySelector(".scene-position")?.textContent === position,
    );
    if (!hit) throw Error(`Missing scene ${position}`);
    return hit;
  };
  await dragOnto(row("3.1"), row("1.2"));
  expect(await ids()).toEqual(original);
  expect(positions()).toEqual(["1.1", "1.2", "2.1", "3.1"]);
  expect(
    view.querySelector(".sidebar-group [role=alert]")?.textContent,
  ).toContain("within their chapter");
  await dragOnto(row("1.2"), row("1.1"));
  expect(await ids()).toEqual([
    ...original.slice(0, 2).reverse(),
    ...original.slice(2),
  ]);
  expect(view.querySelector(".sidebar-group [role=alert]")).toBeNull();
});

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("Missing test value");
  return value;
}

async function planField(view: HTMLElement, label: string, value: string) {
  const field = [
    ...view.querySelectorAll<HTMLLabelElement>(".manuscript-plan label"),
  ]
    .find((l) => l.firstChild?.textContent === label)
    ?.querySelector<HTMLInputElement | HTMLSelectElement>("input,select");
  if (!field) throw Error(`No plan field ${label}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      field.tagName === "INPUT"
        ? HTMLInputElement.prototype
        : HTMLSelectElement.prototype,
      "value",
    )?.set?.call(field, value);
    field.dispatchEvent(
      new Event(field.tagName === "INPUT" ? "input" : "change", {
        bubbles: true,
      }),
    );
  });
}
async function savePlan(view: HTMLElement) {
  await act(async () => {
    view
      .querySelector(".manuscript-plan")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await until(() => !view.querySelector(".manuscript-plan"), "saved plan");
}

for (const width of [375, 600, 860])
  test(`plan three empty chapters, place scenes and start prose with keyboard controls at ${width}px`, async () => {
    viewport(width);
    const { view, services, storage, router } = await renderWorld();
    await click(control(view, "Plan", ".rail"));
    expect(document.activeElement).toBe(
      view.querySelector(".manuscript-plan input"),
    );
    await planField(view, "Title", "One");
    await savePlan(view);
    const book = required(
      (await loadStory(storage))._unsafeUnwrap().books[0],
    ).id;
    for (const title of ["I", "II", "III"]) {
      await click(control(view, "Plan", ".rail"));
      await planField(view, "Kind", "chapter");
      await planField(view, "Title", title);
      await planField(view, "Book", book);
      await savePlan(view);
    }
    const story = (await loadStory(storage))._unsafeUnwrap();
    expect(story.scenes).toHaveLength(0);
    expect(story.chapters).toHaveLength(3);
    expect((await storage.documents.list())._unsafeUnwrap()).toHaveLength(0);
    expect(
      [...view.querySelectorAll(".container-row")].map((b) => b.textContent),
    ).toEqual(["One", "I", "II", "III"]);
    await click(control(view, "Plan", ".rail"));
    await planField(view, "Kind", "scene");
    await planField(view, "Title", "Quiet");
    await planField(view, "Book", book);
    await planField(
      view,
      "Chapter",
      required(story.chapters.find((c) => c.title === "II")).id,
    );
    await savePlan(view);
    expect(view.querySelector(".scene-position")?.textContent).toBe("2.1");
    await click(findElement(view, ".scene-row"));
    await until(() =>
      controls(view).some((b) => b.textContent === "Start writing"),
    );
    expect((await storage.documents.list())._unsafeUnwrap()).toHaveLength(0);
    await click(control(view, "Start writing"));
    await until(() => router.state.location.pathname.startsWith("/doc/"));
    const scene = required(
      (await loadStory(storage))._unsafeUnwrap().scenes[0],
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
    expect((await loadStory(storage))._unsafeUnwrap().scenes).toHaveLength(1);
    // Escape cancels a plan without creating another container.
    const planButton = control(view, "Plan", ".rail");
    planButton.focus();
    await click(planButton);
    await act(async () =>
      view
        .querySelector(".manuscript-plan input")
        ?.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
        ),
    );
    expect(view.querySelector(".manuscript-plan")).toBeNull();
    expect(document.activeElement).toBe(planButton);
    expect((await loadStory(storage))._unsafeUnwrap().books).toHaveLength(1);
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
      folded: ["check"],
      tree: ["book:One", "chapter:One:1:Same"],
      collapsed: false,
    }),
  );
  const { loadSidebarState } = await import("./sidebar");
  expect(loadSidebarState(keyValue, "real").foldedTree.size).toBe(0);
  expect(loadSidebarState(keyValue, "real").folded.has("check")).toBe(true);
  const books = () =>
    [...view.querySelectorAll<HTMLButtonElement>(".tree-fold")].filter(
      (b) =>
        (b.closest<HTMLElement>(".container-row") ?? b).style.getPropertyValue(
          "--depth",
        ) === "0",
    );
  await click(required(books()[0]));
  expect(books().map((b) => b.getAttribute("aria-expanded"))).toEqual([
    "false",
    "true",
    "true",
  ]);
  const lastChapter = required(
    [...view.querySelectorAll<HTMLButtonElement>(".tree-fold")]
      .filter((b) => b.getAttribute("aria-label") === "Show contents of Same")
      .at(-1),
  );
  await click(lastChapter);
  await command({ type: "updateBook", id: "b0", title: "Renamed" });
  await command({ type: "addBook", id: "inserted", title: "One" });
  await command({ type: "moveBook", id: "inserted", index: 0, order: -1 });
  expect(
    books().map((b) => [
      b.closest(".container-row")?.textContent,
      b.getAttribute("aria-expanded"),
    ]),
  ).toEqual([
    ["One", "true"],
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
    [...again.view.querySelectorAll(".tree-fold")]
      .filter((b) => b.getAttribute("aria-expanded") === "false")
      .map((b) => b.closest(".container-row")?.textContent),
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
  expect(view.querySelectorAll(".scene-position")[1]?.textContent).toBe("2.1");
  await act(async () =>
    router.navigate({ to: "/world", search: { at: "entity:place" } }),
  );
  await until(() => view.querySelector(".article-backlinks") !== null);
  expect(view.querySelector(".article-scenes .num")?.textContent).toBe("2.1");
  const edit = async (label: string) =>
    click(findElement(view, `[aria-label="${label}"]`));
  await edit("Edit chapter Second");
  await planField(view, "Title", "Crossing");
  await planField(view, "Book", "two");
  await savePlan(view);
  expect(
    (await loadStory(storage))._unsafeUnwrap().scenes.find((s) => s.id === "b")
      ?.bookId,
  ).toBe("two");
  await edit("Edit book Two");
  await planField(view, "Title", "Renamed");
  await planField(view, "Place", "s:a");
  await savePlan(view);
  expect(
    (await loadStory(storage))._unsafeUnwrap().scenes.map((s) => s.id),
  ).toEqual(["b", "a"]);
  await edit("Edit chapter Empty");
  await planField(view, "Book", "one");
  await planField(view, "Place", "s:a");
  await savePlan(view);
  expect(
    (await loadStory(storage))
      ._unsafeUnwrap()
      .chapters.find((c) => c.id === "empty")?.bookId,
  ).toBe("one");
  await command({ type: "addBook", id: "empty-book", title: "Empty book" });
  await edit("Edit book Empty book");
  await planField(view, "Place", "s:b");
  await savePlan(view);
  expect([...view.querySelectorAll(".container-row")][0]?.textContent).toBe(
    "Empty book",
  );
  await command({ type: "addBook", id: "tail", title: "Tail" });
  await edit("Edit book Empty book");
  await planField(view, "Place", "end");
  await savePlan(view);
  expect(
    [...view.querySelectorAll<HTMLElement>(".container-row")]
      .filter(
        (b) =>
          (
            b.closest<HTMLElement>(".container-row") ?? b
          ).style.getPropertyValue("--depth") === "0",
      )
      .map((b) => b.textContent)
      .slice(-2),
  ).toEqual(["Tail", "Empty book"]);
  // IDs sort differently from the outline after moves. A repeated title
  // must be distinguishable by its position in the visible manuscript.
  await click(control(view, "Plan", ".rail"));
  await planField(view, "Kind", "scene");
  await planField(view, "Book", "one");
  const destinations = [
    ...view.querySelectorAll<HTMLSelectElement>(".manuscript-plan select"),
  ].map((s) => [...s.options].map((o) => o.value));
  expect(destinations[1]).toEqual(["", "two", "one", "tail", "empty-book"]);
  expect(destinations[2]).toEqual(["", "empty", "first"]);
  await click(control(view, "Cancel", ".manuscript-plan"));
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

test("read-only manuscript shows plans and folds without creation, move or first-prose actions", async () => {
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
  expect(view.querySelectorAll(".tree-fold")).toHaveLength(2);
  expect(view.querySelector(".manuscript-edit")).toBeNull();
  expect(controls(view, ".rail").some((b) => b.textContent === "Plan")).toBe(
    false,
  );
  expect(view.querySelector(".scene-row")?.getAttribute("draggable")).toBe(
    "false",
  );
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
  test(`three primary places and current-page navigation at ${width}px`, async () => {
    viewport(width);
    const { view, router, services } = await renderWorld();
    expect(
      [...view.querySelectorAll(".rail h2")].map((h) => h.textContent),
    ).toEqual(["Manuscript", "Story trees", "World"]);
    expect(heading(view, "world").closest("h2")).toBeNull();
    // Settings and Trash; Versions joins them with a history session.
    expect(view.querySelectorAll(".workspace-controls li")).toHaveLength(2);
    expect(
      view.querySelector(
        "#sidebar-story .sidebar-actions + .sidebar-section #sidebar-plan",
      ),
    ).not.toBeNull();
    expect(view.querySelector("#sidebar-world #sidebar-check")).not.toBeNull();
    expect(
      view.querySelector("#sidebar-world .scratchpad-link"),
    ).not.toBeNull();
    expect(view.querySelectorAll('.rail a[href="/overview"]')).toHaveLength(1);
    const home = findElement(view, ".sidebar-home");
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
      const trash = findElement(view, '.workspace-controls a[href="/trash"]');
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
  await click(control(dialog, "Activity"));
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

for (const [width, coarse] of [
  [320, false],
  [860, false],
  [1400, false],
  [1400, true],
] as const)
  test(`chronology points keep their row centres across container folds at ${width}px${coarse ? " with a coarse pointer" : ""}`, async () => {
    viewport(width);
    if (coarse) {
      const match = window.matchMedia.bind(window);
      const pointer = spyOn(window, "matchMedia").mockImplementation(
        (query) => {
          const media = match(query);
          if (query === "(any-pointer: coarse)")
            Object.defineProperty(media, "matches", { value: true });
          return media;
        },
      );
      cleanups.push(() => pointer.mockRestore());
    }
    const { view, services } = await renderWorld();
    await act(async () => {
      for (const command of [
        { type: "addBook", id: "b", title: "Book" },
        { type: "addChapter", id: "c", title: "Chapter", bookId: "b" },
        { type: "addScene", id: "s", title: "Scene", summary: "" },
        { type: "moveScene", id: "s", index: 0, bookId: "b", chapterId: "c" },
        { type: "addEvent", id: "e", label: "Event", summary: "" },
        {
          type: "setPosition",
          event: "e",
          frame: "world",
          position: { start: 10, end: 11 },
        },
        { type: "setSceneEvents", id: "s", depicts: ["e"] },
      ] satisfies StoryCommand[])
        (await services.bible.execute(command))._unsafeUnwrap();
      await services.bible.refresh();
    });
    const items = [
      ...view.querySelectorAll(".reading-order:has(.spark) .manuscript-item"),
    ];
    expect(
      items.map((item) => [
        item.querySelector(".scene-title")?.textContent,
        item
          .querySelector<HTMLElement>(".container-row, .scene-row")
          ?.style.getPropertyValue("--depth"),
        !!item.querySelector(":scope > .manuscript-edit"),
      ]),
    ).toEqual([
      ["Book", "0", true],
      ["Chapter", "1", true],
      ["Scene", "2", true],
    ]);
    const row = width <= 860 || coarse ? 44 : 32;
    expect(view.querySelector(".spark")?.getAttribute("height")).toBe(
      String(3 * row),
    );
    expect(view.querySelector(".spark-point")?.getAttribute("cy")).toBe(
      String(2.5 * row),
    );
    await click(
      required(
        view.querySelector<HTMLButtonElement>(
          '[aria-label="Show contents of Chapter"]',
        ) ?? undefined,
      ),
    );
    expect(view.querySelector(".spark")).toBeNull();
    await click(
      required(
        view.querySelector<HTMLButtonElement>(
          '[aria-label="Show contents of Chapter"]',
        ) ?? undefined,
      ),
    );
    expect(view.querySelector(".spark-point")?.getAttribute("cy")).toBe(
      String(2.5 * row),
    );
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
  test(`direct article creation closes the drawer and choice cancellation keeps focus inside it at ${width}px`, async () => {
    viewport(width);
    const { view, router, services } = await renderWorld();
    await click(findElement(view, ".rail-toggle"));
    expect(
      view.querySelector(".workspace")?.hasAttribute("data-rail-open"),
    ).toBe(true);
    await click(control(view, "New article", ".wiki"));
    const title = view.querySelector<HTMLInputElement>(".article-title");
    expect(title).not.toBeNull();
    expect(
      view.querySelector(".workspace")?.hasAttribute("data-rail-open"),
    ).toBe(false);
    expect(document.activeElement).toBe(title);
    expect(title?.selectionEnd).toBe(title?.value.length);
    await act(() => router.navigate({ to: "/overview" }));
    await click(findElement(view, ".rail-toggle"));
    const trigger = control(view, "Choose article kind", ".wiki");
    await click(trigger);
    const destination = view.querySelector<HTMLSelectElement>(
      '.wiki [aria-label="New article in"]',
    );
    if (!destination) throw Error("No destination");
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLSelectElement.prototype,
        "value",
      )?.set?.call(destination, "top");
      destination.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () =>
      destination.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    expect(document.activeElement).toBe(trigger);
    expect(
      view.querySelector(".workspace")?.hasAttribute("data-rail-open"),
    ).toBe(true);
    await click(trigger);
    await click(control(view, "Cancel", ".article-choices"));
    expect(document.activeElement).toBe(trigger);
    expect(
      view.querySelector(".workspace")?.hasAttribute("data-rail-open"),
    ).toBe(true);
    expect(services.articles.creation.get().pending).toBe(false);
  });
