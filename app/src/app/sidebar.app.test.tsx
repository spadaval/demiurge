/**
 * The sidebar and Home in a fresh world, not the demo (DESIGN.md, Sidebar
 * and Home): Story and World stacked and both shown, each folding from its
 * heading and keeping its fold per world, the quiet foot with its World
 * inbox count only when something waits, `⌘B`, and Home's next step for
 * each state with the other ways in beneath it.
 */
import { afterEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { okAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { BackendProfile } from "~/llm/types";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { loadStory } from "~/story/store";
import { createTalk } from "~/talk/talk";
import { createStorageConnection } from "~/workspace/connection";
import { openTabs } from "~/workspace/tabs";
import { createWorkspace } from "~/workspace/workspace";
import { AppProviders } from "./hooks";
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
  viewport(1024);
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
}: {
  storage?: StorageAdapter;
  keyValue?: ReturnType<typeof memoryKeyValue>;
  model?: boolean;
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
    readOnly: false,
    saveDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  const services = await createAppServices({
    workspace,
    keyValue,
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

const sectionOpen = (view: HTMLElement, section: "story" | "world") =>
  view.querySelector(`#sidebar-${section}`) !== null;

test("a fresh world shows Story and World together, with no view switch", async () => {
  const { view } = await renderWorld();
  await until(() => view.querySelector(".wiki-tree") !== null, "the tree");
  expect(view.querySelector(".rail-views")).toBeNull();
  expect(view.querySelector(".rail [role=tablist]")).toBeNull();
  expect(heading(view, "story").textContent).toBe("Manuscript");
  expect(heading(view, "world").textContent).toBe("World Wiki");
  expect(sectionOpen(view, "story")).toBe(true);
  expect(sectionOpen(view, "world")).toBe(true);

  expect(view.querySelector("#sidebar-story .inspect-row")).toBeNull();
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
  expect(world.querySelector(".inspect-row")).toBeNull();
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
  ).toEqual(["New article", "New folder"]);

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

  // A folded Wiki hides its actions. Overview can still reveal the form.
  await click(heading(view, "world"));
  expect(sectionOpen(view, "world")).toBe(false);
  expect(
    view.querySelector(
      ".sidebar-section:has(#sidebar-world-heading) .sidebar-actions",
    ),
  ).toBeNull();
  await click(control(view, "New article", ".home"));
  expect(sectionOpen(view, "world")).toBe(true);
  expect(view.querySelector(".wiki-form")).not.toBeNull();

  // Kept per world, across a reload.
  unmount();
  const again = await renderWorld({ keyValue });
  expect(sectionOpen(again.view, "story")).toBe(false);
  expect(sectionOpen(again.view, "world")).toBe(true);
  expect(
    JSON.parse(keyValue.data.get("worldcrafter:real:sidebar") ?? "{}"),
  ).toEqual({ folded: ["story"], tree: [], collapsed: false });
});

test("the foot: Settings, World Talk and Open topics, with no count at zero", async () => {
  const { view, router } = await renderWorld();
  const foot = view.querySelector(".rail-foot") as HTMLElement;
  expect(
    [...foot.querySelectorAll(".foot-row")].map((row) => row.textContent),
  ).toEqual(["World Talk", "Open topics", "Settings"]);
  expect(foot.querySelector(".foot-count")).toBeNull();
  expect(foot.textContent).not.toContain("Nothing");
  expect(foot.textContent).not.toContain("Model");
  expect(foot.textContent).not.toContain("No model");

  await click(control(view, "Settings", ".rail-foot"));
  await until(() => router.state.location.pathname === "/settings");
  await click(control(view, "World Talk", ".rail-foot"));
  await until(() => router.state.location.pathname === "/talk");
  const worldTalk = control(view, "World Talk", ".rail-foot");
  await until(
    () => worldTalk.getAttribute("aria-current") === "page",
    "World Talk shown as current",
  );
  // A scene's Talk page is not World Talk.
  await act(() =>
    router.navigate({ to: "/talk", search: { about: "scene:any" } }),
  );
  await until(
    () => router.state.location.search.about === "scene:any",
    "a scene's Talk page",
  );
  expect(worldTalk.getAttribute("aria-current")).toBeNull();
  await click(control(view, "Open topics", ".rail-foot"));
  await until(() => router.state.location.pathname === "/topics");
});

test("World Talk carries a count while a model-raised topic waits, opening the World inbox", async () => {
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
  const count = view.querySelector<HTMLAnchorElement>(".rail-foot .foot-count");
  expect(count?.textContent).toBe("· 1");
  expect(count?.getAttribute("aria-label")).toBe("World inbox, 1 waiting");
  await click(count as HTMLElement);
  await until(() => router.state.location.pathname === "/inbox", "the inbox");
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
    [...view.querySelectorAll<HTMLElement>(".scene-list > li > *")].map(
      (row) =>
        `${"  ".repeat((Number.parseInt(row.style.paddingLeft, 10) - 20) / 14)}${
          row.classList.contains("tree-fold")
            ? `${row.textContent}${row.getAttribute("aria-expanded") === "false" ? " +" : ""}`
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
    ].find((b) => b.textContent === title);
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
    "book:Book Two",
    "chapter:Book One:1:Arrival",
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
    ways: ["Start World Talk", "Set up a model"],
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
    line: "1 scene in the manuscript.",
    next: "Continue 1 Untitled",
  });
  await click(control(view, "Continue 1 Untitled", ".home"));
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

  // New article: the World section's form, open and in focus, even folded
  // and collapsed.
  await click(heading(view, "world"));
  await act(async () =>
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "b", metaKey: true, bubbles: true }),
    ),
  );
  await click(control(view, "New article", ".home"));
  expect(
    view.querySelector(".workspace")?.hasAttribute("data-rail-collapsed"),
  ).toBe(false);
  expect(sectionOpen(view, "world")).toBe(true);
  const name = view.querySelector<HTMLInputElement>(".wiki-form input");
  expect(name).not.toBeNull();
  expect(document.activeElement).toBe(name);

  // Start World Talk: a new world topic in its own tab.
  await click(control(view, "Start World Talk", ".home"));
  await until(() => view.querySelector(".topic-sheet") !== null, "the topic");
  expect(router.state.location.pathname).toStartWith("/topic/");
  expect(view.querySelector(".topic-scope")?.textContent).toBe("World");
  expect(openTabs(workspace.tabs.get())).toHaveLength(1);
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
  const { view, storage } = await renderWorld();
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
  await write(".report-start input", "Tove");
  await click(control(view, "Add character", ".report-start"));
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

test("Overview replaces the report preview and history returns to it", async () => {
  const { view, router } = await renderWorld();
  await click(control(view, "Scene order", ".rail"));
  await until(() => view.querySelector(".report-head") !== null);
  await click(control(view, "Overview", ".rail"));
  await until(() => view.querySelector(".home") !== null);
  expect(
    [...view.querySelectorAll(".tab-title")].map((t) => t.textContent),
  ).toEqual(["Overview"]);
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
