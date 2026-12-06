/**
 * A World Wiki article in a fresh world, not the demo: an empty store, a
 * place made with a bible command, and a scene made with New scene. The
 * article's sheet shows its prose (its document made on the first write),
 * its Infobox, and the scenes that name it; the scene's gloss leads back.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  type AnyRouter,
  createMemoryHistory,
  RouterProvider,
} from "@tanstack/react-router";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import type { StoryCommand } from "~/story/commands";
import { loadStory, saveStory } from "~/story/store";
import { reconcileArticles } from "~/story/wiki";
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
const realRect = HTMLElement.prototype.getBoundingClientRect;

beforeEach(() => {
  // Room for two panes side by side.
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const rect = realRect.call(this);
    if (!this.classList.contains("panes")) return rect;
    return { ...rect.toJSON(), width: 1600, right: 1600 } as DOMRect;
  };
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  HTMLElement.prototype.getBoundingClientRect = realRect;
});

const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 10)));

async function until(done: () => boolean, what: string) {
  for (let i = 0; i < 60 && !done(); i++) await settle();
  if (!done()) throw new Error(`timed out waiting for ${what}`);
}

const keyValue = (): KeyValueStore => {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
};

const PLACE = { kind: "entity", id: "saltcombe" } as const;

/** Runs a bible command, as the agent or another sheet would. */
async function run(services: AppServices, command: StoryCommand) {
  await act(async () => {
    (await services.bible.execute(command))._unsafeUnwrap();
  });
}

async function renderWorld(storage: StorageAdapter) {
  act(() => root?.unmount());
  container?.remove();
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
  return { view: container, services, router, workspace };
}

async function openArticle(view: HTMLElement, router: AnyRouter) {
  await act(() =>
    router.navigate({ to: "/world", search: { at: "entity:saltcombe" } }),
  );
  await until(() => titleField(view)?.value === "Saltcombe", "the article");
}

const titleField = (view: HTMLElement) =>
  view.querySelector<HTMLInputElement>(".article-title");

const button = (view: ParentNode, text: string) => {
  const found = [...view.querySelectorAll("button")].find(
    (b) => b.textContent === text,
  );
  if (!found) throw new Error(`No ${text} button`);
  return found;
};

const link = (view: ParentNode, text: string) => {
  const found = [...view.querySelectorAll("a")].find(
    (a) => a.textContent === text,
  );
  if (!found) throw new Error(`No ${text} link`);
  return found;
};

async function type(field: HTMLInputElement | null, value: string) {
  if (!field) throw new Error("no field to type in");
  const setter = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(field),
    "value",
  )?.set;
  await act(async () => {
    setter?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const prose = (view: HTMLElement) =>
  view.querySelector(".article-prose .prose")?.textContent ?? "";

test("a place's article: write prose, reload, edit a fact, follow a backlink and back", async () => {
  const storage = createMemoryStorage();
  const first = await renderWorld(storage);
  const { services } = first;

  // A place, and a scene that plants it.
  await run(services, {
    type: "addEntity",
    id: "saltcombe",
    name: "Saltcombe",
    kind: "place",
    notes: "",
  });
  await run(services, {
    type: "addFact",
    id: "harbour",
    text: "Saltcombe has one harbour.",
    about: [PLACE],
  });
  await act(async () => button(first.view, "New scene").click());
  await until(
    () => first.view.querySelector(".prose") !== null,
    "the new scene",
  );
  const story = (await loadStory(storage))._unsafeUnwrap();
  const sceneId = story.scenes[0]?.id ?? "";
  const sceneDocument = story.scenes[0]?.documentId ?? "";
  await run(services, {
    type: "setSceneLinks",
    id: sceneId,
    how: "plants",
    refs: [PLACE],
  });

  // Viewing the article creates nothing.
  const documentsBefore = (await storage.documents.list())._unsafeUnwrap();
  await openArticle(first.view, first.router);
  expect(first.view.querySelector(".inspector-kind")?.textContent).toBe(
    "Place",
  );
  await settle();
  expect((await storage.documents.list())._unsafeUnwrap()).toHaveLength(
    documentsBefore.length,
  );
  expect(
    (await loadStory(storage))._unsafeUnwrap().entities[0]?.documentId,
  ).toBeUndefined();

  // The first writing stores the document and links it.
  const draft = services.articleDrafts.editor(PLACE);
  await act(async () =>
    draft.tf.insertText("Grey stone.", { at: { path: [0, 0], offset: 0 } }),
  );
  await until(
    () =>
      services.bible.state.get().kind === "ready" &&
      prose(first.view) === "Grey stone." &&
      first.view.querySelector(".article-status") !== null,
    "the article's document",
  );
  const linked = (await loadStory(storage))._unsafeUnwrap().entities[0];
  const documentId = linked?.documentId ?? "";
  expect(documentId).not.toBe("");
  const session = first.workspace.session(documentId);
  expect(session).toBeDefined();
  await act(async () => {
    session?.editor.tf.insertText(" Gulls.", {
      at: { path: [0, 0], offset: "Grey stone.".length },
    });
    await session?.flush();
  });

  // Renaming the article renames the place.
  await act(async () => titleField(first.view)?.focus());
  await type(titleField(first.view), "Saltcombe Haven");
  await act(async () => titleField(first.view)?.blur());
  const placeName = () => {
    const state = services.bible.state.get();
    return state.kind === "ready" ? state.story.entities[0]?.name : undefined;
  };
  await until(() => placeName() === "Saltcombe Haven", "the rename");
  await run(services, {
    type: "updateEntity",
    id: "saltcombe",
    name: "Saltcombe",
  });

  // After a reload the prose is there.
  const again = await renderWorld(storage);
  await openArticle(again.view, again.router);
  await until(
    () => prose(again.view) === "Grey stone. Gulls.",
    "the reloaded prose",
  );

  // Edit the fact in the Infobox.
  const infobox = () => again.view.querySelector(".infobox") as HTMLElement;
  await act(async () => button(infobox(), "Edit").click());
  const field = infobox().querySelector<HTMLInputElement>(".edit-form input");
  expect(field?.value).toBe("Saltcombe has one harbour.");
  await type(field, "Saltcombe has two harbours.");
  await act(async () => button(infobox(), "Save").click());
  await until(
    () => infobox().textContent?.includes("two harbours") ?? false,
    "the rewritten fact",
  );
  expect(
    (await loadStory(storage))._unsafeUnwrap().facts.map((f) => f.text),
  ).toEqual(["Saltcombe has two harbours."]);

  // In the Manuscript: the scene, with how it names the place; it opens
  // the scene's prose.
  const backlinks = again.view.querySelector(".article-backlinks");
  expect(backlinks?.querySelector(".article-scenes li")?.textContent).toBe(
    "1 Untitledplants",
  );
  await act(async () => link(backlinks as HTMLElement, "1 Untitled").click());
  await until(
    () => again.router.state.location.pathname === `/doc/${sceneDocument}`,
    "the scene",
  );

  // The scene's gloss names the place, and leads back to its article.
  await until(
    () => again.view.querySelector(".gloss-ref") !== null,
    "the gloss reference",
  );
  const reference = again.view.querySelector<HTMLAnchorElement>(".gloss-ref");
  expect(reference?.textContent).toBe("Saltcombe");
  await act(async () => reference?.click());
  await until(
    () => titleField(again.view)?.value === "Saltcombe",
    "the article again",
  );
  expect(again.router.state.location.search).toEqual({
    at: "entity:saltcombe",
  });
});

test("an article open in two panes has one editor; the other pane mirrors it", async () => {
  const storage = createMemoryStorage();
  const { view, services, router } = await renderWorld(storage);
  await run(services, {
    type: "addEntity",
    id: "saltcombe",
    name: "Saltcombe",
    kind: "place",
    notes: "",
  });
  await openArticle(view, router);
  // Before it has a document, only the focused pane offers to write it.
  await act(async () =>
    view.querySelector<HTMLButtonElement>(".split-right")?.click(),
  );
  await until(() => view.querySelectorAll(".pane").length === 2, "two panes");
  await until(
    () => view.querySelectorAll(".article-title").length === 2,
    "the article in both",
  );
  expect(view.querySelectorAll(".article-prose .prose")).toHaveLength(1);

  const draft = services.articleDrafts.editor(PLACE);
  await act(async () =>
    draft.tf.insertText("Grey stone.", { at: { path: [0, 0], offset: 0 } }),
  );
  await until(
    () => view.querySelector(".article-prose .mirror-prose") !== null,
    "the mirror",
  );
  const [left, right] = [...view.querySelectorAll<HTMLElement>(".pane")];
  expect(view.querySelectorAll(".article-prose .prose")).toHaveLength(1);
  expect(right?.querySelector(".article-prose .prose")?.textContent).toBe(
    "Grey stone.",
  );
  expect(left?.querySelector(".mirror-prose")?.textContent).toBe("Grey stone.");
});

test("a link to a folded record opens the article it was folded into", async () => {
  const storage = createMemoryStorage();
  const { view, services, router } = await renderWorld(storage);
  for (const id of ["saltcombe", "salt-combe"]) {
    await run(services, {
      type: "addEntity",
      id,
      name: "Saltcombe",
      kind: "place",
      notes: "",
    });
  }
  // Two devices made the same place's article; one was folded into the
  // other.
  const story = (await loadStory(storage))._unsafeUnwrap();
  const folded = reconcileArticles({
    ...story,
    entities: story.entities.map((e) => ({ ...e, documentId: "shared" })),
  });
  expect(folded.aliases).toHaveLength(1);
  await act(async () => {
    (await saveStory(storage, folded))._unsafeUnwrap();
    await services.bible.refresh();
  });
  const alias = folded.aliases[0];
  await act(() =>
    router.navigate({
      to: "/world",
      search: { at: `entity:${alias?.from ?? ""}` },
    }),
  );
  await until(() => titleField(view)?.value === "Saltcombe", "the heir");
  expect(view.textContent).not.toContain("Removed record");
});

test("writing during the first save is kept when the writer leaves before it lands", async () => {
  const memory = createMemoryStorage();
  // Holds the first batch that stores a document until `land` is called.
  let land = () => {};
  let held = false;
  const storage: StorageAdapter = {
    ...memory,
    batch: (writes) => {
      if (held || !writes.some((w) => w.kind === "saveDocument")) {
        return memory.batch(writes);
      }
      held = true;
      const landed = new Promise<void>((resolve) => {
        land = resolve;
      });
      return ResultAsync.fromSafePromise(landed).andThen(() =>
        memory.batch(writes),
      );
    },
  };
  const first = await renderWorld(storage);
  await run(first.services, {
    type: "addEntity",
    id: "saltcombe",
    name: "Saltcombe",
    kind: "place",
    notes: "",
  });
  await openArticle(first.view, first.router);
  const draft = first.services.articleDrafts.editor(PLACE);
  await act(async () =>
    draft.tf.insertText("Grey stone.", { at: { path: [0, 0], offset: 0 } }),
  );
  await act(async () =>
    draft.tf.insertText(" Gulls.", {
      at: { path: [0, 0], offset: "Grey stone.".length },
    }),
  );
  expect(first.workspace.hasUnsavedChanges()).toBe(true);
  // The writer leaves before the first save lands.
  await act(() =>
    first.router.navigate({ to: "/world", search: { at: "timeline" } }),
  );
  await settle();
  await act(async () => {
    land();
    await first.workspace.flushAll();
  });
  expect(first.workspace.hasUnsavedChanges()).toBe(false);

  const again = await renderWorld(memory);
  await openArticle(again.view, again.router);
  await until(
    () => prose(again.view) === "Grey stone. Gulls.",
    "every word typed",
  );
});

test("an article's document tab shows and renames the article's record", async () => {
  const storage = createMemoryStorage();
  const { view, services, router } = await renderWorld(storage);
  await run(services, {
    type: "addEntity",
    id: "saltcombe",
    name: "Saltcombe",
    kind: "place",
    notes: "",
  });
  await openArticle(view, router);
  await act(async () => {
    services.articleDrafts
      .editor(PLACE)
      .tf.insertText("Grey stone.", { at: { path: [0, 0], offset: 0 } });
    await services.workspace.flushAll();
  });
  await run(services, {
    type: "updateEntity",
    id: "saltcombe",
    name: "Saltcombe Haven",
  });
  await until(
    () => titleField(view)?.value === "Saltcombe Haven",
    "the new name",
  );
  const documentId =
    (await loadStory(storage))._unsafeUnwrap().entities[0]?.documentId ?? "";
  await act(async () => link(view, "Open the article in its own tab").click());
  await until(
    () => router.state.location.pathname === `/doc/${documentId}`,
    "the document tab",
  );
  const field = () =>
    view.querySelector<HTMLInputElement>(".document-head .title-field");
  await until(() => field()?.value === "Saltcombe Haven", "the record's name");
  expect(view.querySelector(".tab[data-active='true']")?.textContent).toContain(
    "Saltcombe Haven",
  );

  await act(async () => field()?.focus());
  await type(field(), "Saltcombe Quay");
  await act(async () => field()?.blur());
  await until(() => {
    const state = services.bible.state.get();
    return (
      state.kind === "ready" &&
      state.story.entities[0]?.name === "Saltcombe Quay"
    );
  }, "the rename");
  // The record holds the name; the document's own title is not a second copy.
  expect((await storage.documents.load(documentId))._unsafeUnwrap().title).toBe(
    "Saltcombe",
  );
  await act(() =>
    router.navigate({ to: "/world", search: { at: "entity:saltcombe" } }),
  );
  await until(
    () => titleField(view)?.value === "Saltcombe Quay",
    "the article's name",
  );
});

test("a character named in a scene's gloss opens the character's article", async () => {
  const storage = createMemoryStorage();
  const { view, services, router } = await renderWorld(storage);
  await run(services, {
    type: "addActor",
    id: "aldric",
    name: "Aldric",
    kind: "person",
    notes: "",
  });
  await run(services, {
    type: "addEvent",
    id: "sealing",
    label: "The sealing",
    summary: "Ardelia sealed the gate.",
  });
  await run(services, {
    type: "addVersion",
    id: "masons",
    event: "sealing",
    text: "The masons sealed it.",
    by: ["aldric"],
  });
  await act(async () => button(view, "New scene").click());
  await until(() => view.querySelector(".prose") !== null, "the new scene");
  const sceneId = (await loadStory(storage))._unsafeUnwrap().scenes[0]?.id;
  await run(services, {
    type: "setSceneEvents",
    id: sceneId ?? "",
    depicts: ["sealing"],
  });
  await until(
    () =>
      [...view.querySelectorAll(".gloss-ref")].some(
        (a) => a.textContent === "Aldric",
      ),
    "the teller's name",
  );
  const teller = [
    ...view.querySelectorAll<HTMLAnchorElement>(".gloss-ref"),
  ].find((a) => a.textContent === "Aldric");
  await act(async () => teller?.click());
  await until(() => titleField(view)?.value === "Aldric", "Aldric's article");
  expect(router.state.location.search).toEqual({ at: "actor:aldric" });
});

for (const failure of ["load", "snapshot"] as const) {
  test(`writing during the first save survives a hand-off whose ${failure} fails, once storage recovers`, async () => {
    const memory = createMemoryStorage();
    let land = () => {};
    let held = false;
    let failing = false;
    const broken = () =>
      errAsync({
        kind: "failure" as const,
        operation: "load" as const,
        message: "disk busy",
        cause: null,
      });
    const storage: StorageAdapter = {
      ...memory,
      // A failure makes the connection reopen storage; in the browser that
      // opens the database again, so this store outlives it.
      close: () => {},
      documents: {
        ...memory.documents,
        load: (id) =>
          failing && failure === "load" ? broken() : memory.documents.load(id),
      },
      snapshots: {
        ...memory.snapshots,
        list: (id) =>
          failing && failure === "snapshot"
            ? broken()
            : memory.snapshots.list(id),
      },
      batch: (writes) => {
        if (held || !writes.some((w) => w.kind === "saveDocument")) {
          return memory.batch(writes);
        }
        held = true;
        const landed = new Promise<void>((resolve) => {
          land = resolve;
        });
        return ResultAsync.fromSafePromise(landed).andThen(() =>
          memory.batch(writes),
        );
      },
    };
    const first = await renderWorld(storage);
    await run(first.services, {
      type: "addEntity",
      id: "saltcombe",
      name: "Saltcombe",
      kind: "place",
      notes: "",
    });
    await openArticle(first.view, first.router);
    const draft = first.services.articleDrafts.editor(PLACE);
    await act(async () =>
      draft.tf.insertText("Grey stone.", { at: { path: [0, 0], offset: 0 } }),
    );
    await act(async () =>
      draft.tf.insertText(" Gulls.", {
        at: { path: [0, 0], offset: "Grey stone.".length },
      }),
    );
    await act(() =>
      first.router.navigate({ to: "/world", search: { at: "timeline" } }),
    );
    await settle();

    // The first save lands, but its document's session can't take the rest.
    failing = true;
    await act(async () => {
      land();
      await first.workspace.flushAll();
    });
    expect(first.workspace.hasUnsavedChanges()).toBe(true);
    expect(first.services.articleDrafts.problem(PLACE).get()).not.toBeNull();

    // Storage recovers: a flush, with no sheet open, saves every word.
    failing = false;
    await act(() => first.workspace.flushAll());
    expect(first.workspace.hasUnsavedChanges()).toBe(false);
    expect(first.services.articleDrafts.problem(PLACE).get()).toBeNull();

    const again = await renderWorld(memory);
    await openArticle(again.view, again.router);
    await until(
      () => prose(again.view) === "Grey stone. Gulls.",
      "every word typed",
    );
  });
}
