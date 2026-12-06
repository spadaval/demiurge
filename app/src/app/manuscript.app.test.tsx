/**
 * A real world, not the demo: an empty store, no layer fixtures. Scenes are
 * made with New scene, read from the story bible, and carry its apparatus.
 */
import { afterEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import type { StoryCommand } from "~/story/commands";
import { loadStory } from "~/story/store";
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
  expect(view.querySelector(".rail")?.textContent).toContain("No scenes yet.");

  await newScene(view);
  const story = (await loadStory(storage))._unsafeUnwrap();
  expect(story.scenes).toHaveLength(1);
  const [scene] = story.scenes;
  const documentId = scene?.documentId ?? "";
  expect((await storage.documents.load(documentId)).isOk()).toBe(true);
  expect(router.state.location.pathname).toBe(`/doc/${documentId}`);
  expect(sceneRows(view)).toEqual(["1 Untitled"]);
  expect(view.querySelector("h2")?.textContent).toBe("Reading order");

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
  const drafts = view.querySelector('[aria-labelledby="rail-drafts"]');
  expect(drafts?.querySelector("h2")?.textContent).toBe(
    "Not in the manuscript",
  );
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
  expect(view.querySelector(".rail-speakers")).toBeNull();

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

test("the demo's rail reads its bible: Book One, chapters numbered", async () => {
  const { seedDemoWorld } = await import("~/demo/ninefold");
  const demo = await seedDemoWorld("w", { allLayers: false });
  const { view } = await renderWorld(demo.storage);
  expect(view.querySelector(".rail h2")?.textContent).toBe(
    "Book One · reading order",
  );
  expect(sceneRows(view)).toEqual([
    "1.1 The Drowned Archive",
    "2.1 Ardelia",
    "3.1 What the Tide Kept",
    "3.2 The Winter Seal",
    "4.1 Night Market",
    "4.2 The Sealed Door",
    "4.3 Aldric's Answer",
    "5.1 Undertow",
  ]);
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

test("removing a scene leaves its prose as a draft", async () => {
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
  expect(
    view.querySelector('[aria-labelledby="rail-drafts"] li')?.textContent,
  ).toBe("Untitled");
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
