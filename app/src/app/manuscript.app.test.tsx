/**
 * A real world, not the demo: an empty store, no layer fixtures. Scenes are
 * made with New scene, read from the story bible, and carry its apparatus.
 */
import { afterEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync, okAsync } from "neverthrow";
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
  const toggle = (layer: string) =>
    view.querySelector(`.layer-toggles [data-layer="${layer}"]`);
  expect(toggle("speakers")?.getAttribute("aria-pressed")).toBe("false");
  expect(
    [...view.querySelectorAll(".layer-toggles [aria-pressed=true]")].length,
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

test("naming a scene in its title field names its bible scene; renaming the scene names its document", async () => {
  const { view, services, storage } = await renderWorld();
  await newScene(view);
  const field = view.querySelector<HTMLInputElement>(".title-field");
  if (!field) throw new Error("No title field");
  await act(async () => field.focus());
  await act(async () => {
    const setValue = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setValue?.call(field, "The storm");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => field.blur());
  const named = async () => (await loadStory(storage))._unsafeUnwrap().scenes;
  for (let i = 0; i < 40 && (await named())[0]?.title !== "The storm"; i++) {
    await settle();
  }
  const [scene] = await named();
  expect(scene?.title).toBe("The storm");
  const id = scene?.id ?? "";
  const documentId = scene?.documentId ?? "";
  expect(refLabel(await story(storage), { kind: "scene", id })).toBe(
    "The storm",
  );
  expect((await storage.documents.load(documentId))._unsafeUnwrap().title).toBe(
    "The storm",
  );

  // The inspector or the agent renames the scene: the manuscript follows.
  await act(async () => {
    (
      await services.bible.execute({
        type: "updateScene",
        id,
        title: "Landfall",
      })
    )._unsafeUnwrap();
    await services.bible.refresh();
  });
  await until(() => sceneRows(view).includes("1 Landfall"));
  expect(sceneRows(view)).toEqual(["1 Landfall"]);
  expect((await storage.documents.load(documentId))._unsafeUnwrap().title).toBe(
    "Landfall",
  );
});

const story = async (storage: StorageAdapter) =>
  (await loadStory(storage))._unsafeUnwrap();

/** `storage`, refusing document writes or story writes while told to. */
function faulty(storage: StorageAdapter) {
  const refuse = { documents: false, story: false };
  const fail = (message: string) =>
    errAsync({
      kind: "failure" as const,
      operation: "save" as const,
      message,
      cause: null,
    });
  const adapter: StorageAdapter = {
    ...storage,
    documents: {
      ...storage.documents,
      save: (record) =>
        refuse.documents
          ? fail("Documents can't be saved")
          : storage.documents.save(record),
    },
    batch: (writes) =>
      refuse.documents && writes.some((w) => w.kind === "saveDocument")
        ? fail("Documents can't be saved")
        : refuse.story && writes.some((w) => w.kind === "saveStoryRecord")
          ? fail("The bible can't be saved")
          : storage.batch(writes),
    close: () => {},
  };
  return { adapter, refuse };
}

async function namedScene(storage: StorageAdapter) {
  const [scene] = (await loadStory(storage))._unsafeUnwrap().scenes;
  const document = (
    await storage.documents.load(scene?.documentId ?? "")
  )._unsafeUnwrap();
  return { scene: scene?.title, document: document.title };
}

test("a title whose save fails names the scene once the save succeeds", async () => {
  const storage = createMemoryStorage();
  const { adapter, refuse } = faulty(storage);
  const { view, services, workspace } = await renderWorld(adapter);
  await newScene(view);
  const documentId = sceneIds(services)[0] ?? "";

  refuse.documents = true;
  let failed = false;
  await act(async () => {
    const renamed = await services.manuscript.renameDocument(
      documentId,
      "The storm",
    );
    failed = renamed.isErr();
  });
  expect(failed).toBe(true);
  expect(await namedScene(storage)).toEqual({
    scene: "Untitled",
    document: "Untitled",
  });

  // Storage comes back; the session's own retry saves the title.
  refuse.documents = false;
  await act(async () => {
    await workspace.flushAll();
    await services.manuscript.refresh();
  });
  expect(await namedScene(storage)).toEqual({
    scene: "The storm",
    document: "The storm",
  });
  expect(services.manuscript.nameProblems.get().size).toBe(0);
  expect(workspace.session(documentId)?.status.get().kind).toBe("saved");
});

test("a scene name the bible can't save is shown and owed until it can", async () => {
  const storage = createMemoryStorage();
  const { adapter, refuse } = faulty(storage);
  const { view, services } = await renderWorld(adapter);
  await newScene(view);
  const documentId = sceneIds(services)[0] ?? "";

  refuse.story = true;
  await act(async () => {
    await services.manuscript.renameDocument(documentId, "The storm");
  });
  expect(await namedScene(storage)).toEqual({
    scene: "Untitled",
    document: "The storm",
  });
  await until(() => view.querySelector(".save-problem") !== null);
  expect(view.querySelector(".save-problem")?.textContent).toContain(
    "The bible can't be saved",
  );

  // No second rename: the next read of the bible pays the name.
  refuse.story = false;
  await act(async () => {
    await services.bible.refresh();
  });
  await until(() => view.querySelector(".save-problem") === null);
  expect(await namedScene(storage)).toEqual({
    scene: "The storm",
    document: "The storm",
  });
  expect(view.querySelector(".save-problem")).toBeNull();
});

test("on opening, a scene whose name lags its document's title takes it", async () => {
  const storage = createMemoryStorage();
  const first = await renderWorld(storage);
  await newScene(first.view);
  const documentId = sceneIds(first.services)[0] ?? "";
  act(() => root?.unmount());
  container?.remove();
  // As if the tab closed between the two writes.
  const document = (await storage.documents.load(documentId))._unsafeUnwrap();
  (
    await storage.documents.save({ ...document, title: "The storm" })
  )._unsafeUnwrap();

  await renderWorld(storage);
  expect(await namedScene(storage)).toEqual({
    scene: "The storm",
    document: "The storm",
  });
});

const sceneIds = (services: AppServices) => {
  const state = services.manuscript.state.get();
  return state.kind === "ready" ? [...state.view.scenes.keys()] : [];
};
