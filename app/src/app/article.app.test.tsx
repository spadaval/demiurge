/**
 * A World Wiki article in a fresh world, not the demo: an empty store, a
 * place made with a bible command, and a scene made with New scene. The
 * article's sheet shows its prose (its document made on the first write),
 * its facts, and the scenes that name it; the scene's gloss leads back.
 */
import { afterEach, expect, test } from "bun:test";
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
import { ARTICLE_KINDS } from "~/story/metadata";
import { formatRef } from "~/story/refs";
import { executeStoryCommand, loadStory, saveStory } from "~/story/store";
import { newStory } from "~/story/story";
import { defaultFolder, reconcileArticles, wikiTree } from "~/story/wiki";
import { pickMenu } from "~/test/menu";
import { undoInWorkspace } from "~/undo/workspace";
import { createStorageConnection } from "~/workspace/connection";
import { type KeyValueStore, worldTab } from "~/workspace/tabs";
import { createWorkspace } from "~/workspace/workspace";
import { articleRecord } from "./articles";
import { articleDraftKey, documentDraftKey } from "./draft-key";
import { preventSwitch } from "./history-control";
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

async function renderWorld(storage: StorageAdapter, readOnly = false) {
  act(() => root?.unmount());
  container?.remove();
  const workspace = createWorkspace({
    worldId: "real",
    connection: createStorageConnection(storage, () => okAsync(storage)),
    tabStore: keyValue(),
    readOnly,
    saveDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  const services: AppServices = await createAppServices({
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

async function type(
  field: HTMLInputElement | HTMLTextAreaElement | null,
  value: string,
) {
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
      first.view.querySelector(".document-toolbar button:not([disabled])") !==
        null,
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

  // Edit the fact under it.
  const facts = () => part(again.view, "Facts") as HTMLElement;
  await act(async () =>
    facts()
      .querySelector<HTMLButtonElement>(
        '[aria-label="More actions for Saltcombe has one harbour."]',
      )
      ?.click(),
  );
  await act(async () => button(document.body, "Edit").click());
  const field = facts().querySelector<HTMLInputElement>(".edit-form input");
  expect(field?.value).toBe("Saltcombe has one harbour.");
  await type(field, "Saltcombe has two harbours.");
  await act(async () => button(facts(), "Save").click());
  await until(
    () => facts().textContent?.includes("two harbours") ?? false,
    "the rewritten fact",
  );
  expect(
    (await loadStory(storage))._unsafeUnwrap().facts.map((f) => f.text),
  ).toEqual(["Saltcombe has two harbours."]);

  // In the Manuscript: the scene, with how it names the place; it opens
  // the scene's prose.
  const backlinks = again.view.querySelector(".article-backlinks");
  expect(backlinks?.querySelector(".article-scenes li")?.textContent).toBe(
    "1Untitledplanted here",
  );
  await act(async () => link(backlinks as HTMLElement, "Untitled").click());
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

/**
 * Storage whose first document write (the article's first save) and whose
 * loads of documents wait until the test lets them through, so a test can
 * type at each step of the first save.
 */
function slowStorage(memory: StorageAdapter) {
  let landWrite = () => {};
  let wrote = false;
  let loads: Promise<void> | null = null;
  let finishLoads = () => {};
  const storage: StorageAdapter = {
    ...memory,
    documents: {
      ...memory.documents,
      load: (id) =>
        loads === null
          ? memory.documents.load(id)
          : ResultAsync.fromSafePromise(loads).andThen(() =>
              memory.documents.load(id),
            ),
    },
    batch: (writes) => {
      if (wrote || !writes.some((w) => w.kind === "saveDocument")) {
        return memory.batch(writes);
      }
      wrote = true;
      const landed = new Promise<void>((resolve) => {
        landWrite = resolve;
      });
      return ResultAsync.fromSafePromise(landed).andThen(() =>
        memory.batch(writes),
      );
    },
  };
  return {
    storage,
    /** Lets the first document write through. */
    landWrite: () => landWrite(),
    /** Holds every document load until `finishLoads`. */
    holdLoads() {
      loads = new Promise<void>((resolve) => {
        finishLoads = resolve;
      });
    },
    finishLoads() {
      loads = null;
      finishLoads();
    },
  };
}

test("typing at every step of an article's first save keeps every key in one focused editor", async () => {
  const memory = createMemoryStorage();
  const slow = slowStorage(memory);
  const { view, services, router, workspace } = await renderWorld(slow.storage);
  await run(services, {
    type: "addEntity",
    id: "saltcombe",
    name: "Saltcombe",
    kind: "place",
    notes: "",
  });
  await openArticle(view, router);
  const toolbar = view.querySelector(".document-toolbar");
  // An article has no beats, count or scene to check, and its links and
  // citations are on its page.
  expect(toolbar?.querySelectorAll("button")).toHaveLength(0);
  expect(view.querySelector(".beats")).toBeNull();
  expect(toolbar?.querySelectorAll("button[aria-controls]")).toHaveLength(0);
  const field = view.querySelector<HTMLElement>(".article-prose .prose");
  if (!field) throw new Error("no prose to write in");
  await act(async () => field.focus());
  const editor = services.articleDrafts.editor(PLACE);
  await act(async () => editor.tf.select({ path: [0, 0], offset: 0 }));
  /** Types at the caret, as the writer does. */
  const typeHere = (text: string) =>
    act(async () => {
      for (const char of text) {
        if (char === "\n") editor.tf.insertBreak();
        else editor.tf.insertText(char);
      }
    });
  /** One writable editor, the same element, with the writer's focus. */
  const oneFocusedEditor = (step: string) => {
    const fields = view.querySelectorAll(".article-prose .prose");
    expect(fields, step).toHaveLength(1);
    expect(fields[0], step).toBe(field);
    expect(view.querySelector(".document-toolbar"), step).toBe(toolbar);
    expect(field.getAttribute("contenteditable"), step).toBe("true");
    expect(document.activeElement, step).toBe(field);
  };
  const documentOf = () => {
    const state = services.bible.state.get();
    return state.kind === "ready"
      ? state.story.entities.find((e) => e.id === "saltcombe")?.documentId
      : undefined;
  };

  // Before the write: the first key starts it.
  await typeHere("Grey");
  oneFocusedEditor("before the write");
  // During the write.
  await typeHere(" stone");
  oneFocusedEditor("during the write");
  expect(documentOf()).toBeUndefined();

  // The write lands and the bible shows the document; its session waits.
  slow.holdLoads();
  await act(async () => slow.landWrite());
  await until(() => documentOf() !== undefined, "the bible's document");
  await typeHere(".");
  oneFocusedEditor("after the bible shows the document");
  // While the session loads.
  await settle();
  expect(workspace.loaded.get().size).toBe(0);
  await typeHere("\nGulls");
  oneFocusedEditor("while the session loads");

  // The session loads, taking the editor the writer is typing in.
  await act(async () => slow.finishLoads());
  await until(() => workspace.loaded.get().size === 1, "the session");
  await typeHere(" wheel.");
  oneFocusedEditor("once the session is open");
  expect(toolbar?.querySelectorAll("button:disabled")).toHaveLength(0);
  const session = workspace.session(documentOf() ?? "");
  expect(session?.editor).toBe(editor);
  expect(editor.selection?.focus).toEqual({ path: [1, 0], offset: 12 });
  expect(services.articleDrafts.problem(PLACE).get()).toBeNull();

  await act(() => workspace.flushAll());
  expect(workspace.hasUnsavedChanges()).toBe(false);
  const stored = (
    await memory.documents.load(documentOf() ?? "")
  )._unsafeUnwrap();
  expect(
    (stored.content as { children: { text: string }[] }[]).map((block) =>
      block.children.map((leaf) => leaf.text).join(""),
    ),
  ).toEqual(["Grey stone.", "Gulls wheel."]);
});

test("first-write failure and retry keep the article controls, editor and every word", async () => {
  const memory = createMemoryStorage();
  let failures = 2;
  const storage: StorageAdapter = {
    ...memory,
    // The connection reopens this fault-injection adapter after an abort.
    close: () => {},
    batch: (writes) => {
      if (failures > 0 && writes.some((w) => w.kind === "saveDocument")) {
        failures--;
        return errAsync({
          kind: "failure",
          operation: "save",
          message: "Aborted first write",
          cause: null,
        });
      }
      return memory.batch(writes);
    },
  };
  const { view, services, router, workspace } = await renderWorld(storage);
  await run(services, {
    type: "addEntity",
    id: "saltcombe",
    name: "Saltcombe",
    kind: "place",
    notes: "",
  });
  await openArticle(view, router);
  await run(services, {
    type: "updateEntity",
    id: "saltcombe",
    name: "Saltcombe and the very long coast beyond the northern storm front",
  });
  const toolbar = view.querySelector(".document-toolbar");
  const field = view.querySelector<HTMLElement>(".article-prose .prose");
  const editor = services.articleDrafts.editor(PLACE);
  await act(async () => {
    field?.focus();
    editor.tf.select({ path: [0, 0], offset: 0 });
    editor.tf.insertText("S");
  });
  await until(
    () => view.textContent?.includes("Aborted first write") ?? false,
    "first-write refusal",
  );
  expect((await memory.documents.list())._unsafeUnwrap()).toHaveLength(0);
  expect(view.querySelector(".document-toolbar")).toBe(toolbar);
  expect(document.activeElement).toBe(field);
  await act(async () => editor.tf.insertText("torm front."));
  await act(() => workspace.flushAll());
  await until(
    () => workspace.loaded.get().size === 1,
    "the retried article session",
  );
  expect(view.querySelector(".article-prose .prose")).toBe(field);
  expect(view.querySelector(".document-toolbar")).toBe(toolbar);
  expect(document.activeElement).toBe(field);
  expect(editor.selection?.focus).toEqual({ path: [0, 0], offset: 12 });
  const documents = (await memory.documents.list())._unsafeUnwrap();
  expect(documents).toHaveLength(1);
  expect(
    JSON.stringify(
      (await memory.documents.load(documents[0]?.id ?? ""))._unsafeUnwrap()
        .content,
    ),
  ).toContain("Storm front.");
  expect(services.articleDrafts.problem(PLACE).get()).toBeNull();
  expect(button(toolbar as HTMLElement, "History").disabled).toBe(false);
});

test("leaving an article during its first save and coming back loses nothing", async () => {
  const memory = createMemoryStorage();
  const slow = slowStorage(memory);
  const { view, services, router, workspace } = await renderWorld(slow.storage);
  await run(services, {
    type: "addEntity",
    id: "saltcombe",
    name: "Saltcombe",
    kind: "place",
    notes: "",
  });
  await openArticle(view, router);
  const draft = services.articleDrafts.editor(PLACE);
  await act(async () =>
    draft.tf.insertText("Grey stone.", { at: { path: [0, 0], offset: 0 } }),
  );
  // Away and back while the first write is held.
  await act(() => router.navigate({ to: "/overview" }));
  expect(view.querySelector(".article-prose")).toBeNull();
  await openArticle(view, router);
  await until(
    () => view.querySelector(".article-prose .prose") !== null,
    "the prose again",
  );
  await act(async () =>
    draft.tf.insertText(" Gulls.", {
      at: { path: [0, 0], offset: "Grey stone.".length },
    }),
  );
  expect(view.querySelector(".article-prose .prose")?.textContent).toBe(
    "Grey stone. Gulls.",
  );
  await act(async () => {
    slow.landWrite();
    await workspace.flushAll();
  });
  expect(workspace.hasUnsavedChanges()).toBe(false);
  expect(view.querySelectorAll(".article-prose .prose")).toHaveLength(1);
  expect(view.querySelector(".article-prose .prose")?.textContent).toBe(
    "Grey stone. Gulls.",
  );

  const again = await renderWorld(memory);
  await openArticle(again.view, again.router);
  await until(
    () => prose(again.view) === "Grey stone. Gulls.",
    "every word typed",
  );
});

test("an article sheet left open while its first document can't load keeps writing, and saves it once storage recovers", async () => {
  const memory = createMemoryStorage();
  let failing = false;
  const storage: StorageAdapter = {
    ...memory,
    close: () => {},
    documents: {
      ...memory.documents,
      load: (id) =>
        failing
          ? errAsync({
              kind: "failure" as const,
              operation: "load" as const,
              message: "disk busy",
              cause: null,
            })
          : memory.documents.load(id),
    },
  };
  const { view, services, router, workspace } = await renderWorld(storage);
  await run(services, {
    type: "addEntity",
    id: "saltcombe",
    name: "Saltcombe",
    kind: "place",
    notes: "",
  });
  await openArticle(view, router);
  const field = view.querySelector<HTMLElement>(".article-prose .prose");
  const draft = services.articleDrafts.editor(PLACE);
  failing = true;
  await act(async () =>
    draft.tf.insertText("Grey stone.", { at: { path: [0, 0], offset: 0 } }),
  );
  await until(
    () => services.articleDrafts.problem(PLACE).get() !== null,
    "the hand-off to fail",
  );
  // The sheet keeps the writer's editor, still writable.
  expect(view.querySelector(".article-prose .prose")).toBe(field);
  expect(field?.getAttribute("contenteditable")).toBe("true");
  await act(async () =>
    draft.tf.insertText(" Gulls.", {
      at: { path: [0, 0], offset: "Grey stone.".length },
    }),
  );
  expect(workspace.hasUnsavedChanges()).toBe(true);

  // Storage recovers: the flush's session takes the editor the sheet shows,
  // and stays open while the sheet shows it, so later keys are saved too.
  failing = false;
  await act(() => workspace.flushAll());
  expect(services.articleDrafts.problem(PLACE).get()).toBeNull();
  await settle();
  await act(async () =>
    draft.tf.insertText(" Rain.", {
      at: { path: [0, 0], offset: "Grey stone. Gulls.".length },
    }),
  );
  expect(workspace.hasUnsavedChanges()).toBe(true);
  await act(() => workspace.flushAll());
  expect(workspace.hasUnsavedChanges()).toBe(false);

  const again = await renderWorld(memory);
  await openArticle(again.view, again.router);
  await until(
    () => prose(again.view) === "Grey stone. Gulls. Rain.",
    "every word typed",
  );
});

/** The document the bible links to Saltcombe. */
const linkedDocument = (services: AppServices) => {
  const state = services.bible.state.get();
  return state.kind === "ready"
    ? state.story.entities.find((e) => e.id === "saltcombe")?.documentId
    : undefined;
};

/** Each block of a stored document, as text. */
async function storedBlocks(storage: StorageAdapter, id: string) {
  const stored = (await storage.documents.load(id))._unsafeUnwrap();
  return (stored.content as { children: { text: string }[] }[]).map((block) =>
    block.children.map((leaf) => leaf.text).join(""),
  );
}

/**
 * Unlinks Saltcombe's document with the sheet open, then writes in the
 * editor the sheet shows: a new document, leaving the old one alone.
 */
async function unlinkAndWrite(
  storage: StorageAdapter,
  { view, services, workspace }: Awaited<ReturnType<typeof renderWorld>>,
  old: string,
  oldBlocks: readonly string[],
) {
  await run(services, {
    type: "setArticleDocument",
    ref: PLACE,
    documentId: null,
  });
  await until(
    () => view.querySelector(".article-prose .prose") !== null,
    "an editor for the unlinked article",
  );
  await settle();
  expect(view.querySelectorAll(".article-prose .prose")).toHaveLength(1);
  expect(prose(view)).toContain("Write the article");
  const field = view.querySelector(".article-prose .prose");
  expect(field?.getAttribute("contenteditable")).toBe("true");
  // What the sheet shows is the article's new draft.
  const fresh = services.articleDrafts.editor(PLACE);
  await act(async () =>
    fresh.tf.insertText("New writing.", { at: { path: [0, 0], offset: 0 } }),
  );
  await until(() => prose(view) === "New writing.", "the new draft shown");
  await act(() => workspace.flushAll());
  expect(workspace.hasUnsavedChanges()).toBe(false);
  const linked = linkedDocument(services);
  expect(linked).toBeDefined();
  expect(linked).not.toBe(old);
  expect(await storedBlocks(storage, linked ?? "")).toEqual(["New writing."]);
  expect(await storedBlocks(storage, old)).toEqual([...oldBlocks]);
}

test("unlinking the document of an article opened on it shows a new, writable draft", async () => {
  const storage = createMemoryStorage();
  const world = await renderWorld(storage);
  await run(world.services, {
    type: "addEntity",
    id: "saltcombe",
    name: "Saltcombe",
    kind: "place",
    notes: "",
  });
  (
    await storage.documents.save({
      id: "old",
      title: "Saltcombe",
      content: [{ type: "p", id: "p1", children: [{ text: "Old writing." }] }],
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  await run(world.services, {
    type: "setArticleDocument",
    ref: PLACE,
    documentId: "old",
  });
  await openArticle(world.view, world.router);
  await until(() => prose(world.view) === "Old writing.", "the old prose");
  await unlinkAndWrite(storage, world, "old", ["Old writing."]);
});

test("unlinking an article's document after its first save shows a new draft, not the old editor", async () => {
  const storage = createMemoryStorage();
  const world = await renderWorld(storage);
  const { view, services, router, workspace } = world;
  await run(services, {
    type: "addEntity",
    id: "saltcombe",
    name: "Saltcombe",
    kind: "place",
    notes: "",
  });
  await openArticle(view, router);
  const first = services.articleDrafts.editor(PLACE);
  await act(async () =>
    first.tf.insertText("Old writing.", { at: { path: [0, 0], offset: 0 } }),
  );
  await until(() => workspace.loaded.get().size === 1, "the first save");
  await act(() => workspace.flushAll());
  const old = linkedDocument(services) ?? "";
  expect(workspace.session(old)?.editor).toBe(first);
  await unlinkAndWrite(storage, world, old, ["Old writing."]);
  // The old editor is let go with its document.
  for (let i = 0; i < 5; i++) await settle();
  expect(workspace.session(old)).toBeUndefined();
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
  await act(() =>
    router.navigate({ to: "/doc/$documentId", params: { documentId } }),
  );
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

test("writing during the first save survives a hand-off whose load fails, once storage recovers", async () => {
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
      load: (id) => (failing ? broken() : memory.documents.load(id)),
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

/** A storage barrier with an explicit arrival signal, independent of timers. */
function barrier() {
  let enter = () => {};
  let release = () => {};
  const started = new Promise<void>((resolve) => {
    enter = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    started,
    release,
    wait: () => {
      enter();
      return gate;
    },
  };
}

/** Holds or fails real reads after the first atomic document/link write. */
function firstLinkRefresh(mode: "held" | "failed" = "held") {
  const memory = createMemoryStorage();
  const refresh = barrier();
  let paused = false;
  let wrote = false;
  const storage: StorageAdapter = {
    ...memory,
    // A failed read reconnects to this same durable in-memory store.
    close: () => {},
    storyRecords: {
      ...memory.storyRecords,
      list: () => {
        if (!paused) return memory.storyRecords.list();
        const waiting = refresh.wait();
        return mode === "held"
          ? ResultAsync.fromSafePromise(waiting).andThen(() =>
              memory.storyRecords.list(),
            )
          : errAsync({
              kind: "failure",
              operation: "list",
              collection: "storyRecords",
              message: "link refresh unavailable",
              cause: null,
            });
      },
    },
    batch: (writes) =>
      memory.batch(writes).map((result) => {
        if (!wrote && writes.some((w) => w.kind === "saveDocument")) {
          wrote = true;
          paused = true;
        }
        return result;
      }),
  };
  return {
    memory,
    storage,
    started: refresh.started,
    release() {
      paused = false;
      refresh.release();
    },
  };
}

async function createPlace(services: AppServices) {
  await run(services, {
    type: "addEntity",
    id: "saltcombe",
    name: "Saltcombe",
    kind: "place",
    notes: "",
  });
}

async function expectOneStoredArticle(
  storage: StorageAdapter,
  id: string,
  text: string,
) {
  expect(
    (await storage.documents.list())._unsafeUnwrap().map((d) => d.id),
  ).toEqual([id]);
  expect(
    (await loadStory(storage))
      ._unsafeUnwrap()
      .entities.find((e) => e.id === PLACE.id)?.documentId,
  ).toBe(id);
  expect(await storedBlocks(storage, id)).toEqual([text]);
}

test("a read already queued on the bible finishes before the article's first write", async () => {
  const memory = createMemoryStorage();
  const read = barrier();
  let hold = false;
  const order: string[] = [];
  const storage: StorageAdapter = {
    ...memory,
    storyRecords: {
      ...memory.storyRecords,
      list: () => {
        if (!hold) return memory.storyRecords.list();
        hold = false;
        return ResultAsync.fromSafePromise(read.wait())
          .andThen(() => memory.storyRecords.list())
          .map((records) => {
            order.push("earlier read");
            return records;
          });
      },
    },
    batch: (writes) =>
      memory.batch(writes).map((result) => {
        if (writes.some((w) => w.kind === "saveDocument"))
          order.push("document write");
        return result;
      }),
  };
  const { view, services, router, workspace } = await renderWorld(storage);
  await createPlace(services);
  await openArticle(view, router);
  hold = true;
  const reading = services.bible.refresh();
  await act(() => read.started);
  try {
    await act(async () =>
      services.articleDrafts
        .editor(PLACE)
        .tf.insertText("After the read.", { at: { path: [0, 0], offset: 0 } }),
    );
    expect(workspace.hasUnsavedChanges()).toBe(true);
    expect(order).toEqual([]);
    expect((await memory.documents.list())._unsafeUnwrap()).toEqual([]);
  } finally {
    read.release();
  }
  await act(async () => {
    await reading;
    await workspace.flushAll();
  });
  expect(order.slice(0, 2)).toEqual(["earlier read", "document write"]);
  expect(workspace.hasUnsavedChanges()).toBe(false);
  expect(services.articleDrafts.problem(PLACE).get()).toBeNull();
  await expectOneStoredArticle(
    memory,
    linkedDocument(services) ?? "",
    "After the read.",
  );
});

for (const mode of ["held", "failed"] as const) {
  test(`reopening while the first link refresh is ${mode} keeps writing in one document after reload`, async () => {
    const slow = firstLinkRefresh(mode);
    const { view, services, router, workspace } = await renderWorld(
      slow.storage,
    );
    await createPlace(services);
    await openArticle(view, router);
    const draft = services.articleDrafts.editor(PLACE);
    await act(async () =>
      draft.tf.insertText("Original.", { at: { path: [0, 0], offset: 0 } }),
    );
    await act(() => slow.started);
    await until(
      () => workspace.loaded.get().size === 1,
      "the first document session",
    );
    const id = [...workspace.loaded.get().keys()][0] ?? "";
    try {
      expect(linkedDocument(services)).toBeUndefined();
      if (mode === "failed")
        await until(
          () => services.bible.error.get() !== null,
          "the failed refresh",
        );
      await act(() =>
        router.navigate({ to: "/world", search: { at: "timeline" } }),
      );
      await openArticle(view, router);
      await until(
        () => prose(view) === "Original.",
        "original writing before the bible refreshes",
      );
      const session = workspace.session(id);
      expect(session?.documentId).toBe(id);
      await act(async () =>
        session?.editor.tf.insertText(" Second.", {
          at: { path: [0, 0], offset: 9 },
        }),
      );
      expect(workspace.hasUnsavedChanges()).toBe(true);
      expect(services.articleDrafts.problem(PLACE).get()).toBeNull();
    } finally {
      slow.release();
    }
    await act(async () => {
      await services.bible.refresh();
      await workspace.flushAll();
    });
    expect(workspace.hasUnsavedChanges()).toBe(false);
    expect(services.articleDrafts.problem(PLACE).get()).toBeNull();
    await expectOneStoredArticle(slow.memory, id, "Original. Second.");
    const again = await renderWorld(slow.memory);
    await openArticle(again.view, again.router);
    await until(
      () => prose(again.view) === "Original. Second.",
      "every word after reload",
    );
  });
}

test("the first article document stays out of Drafts while its link refresh is held", async () => {
  const slow = firstLinkRefresh();
  const { view, services, router, workspace } = await renderWorld(slow.storage);
  await createPlace(services);
  await openArticle(view, router);
  await act(async () =>
    services.articleDrafts
      .editor(PLACE)
      .tf.insertText("Owned prose.", { at: { path: [0, 0], offset: 0 } }),
  );
  await act(() => slow.started);
  try {
    await until(
      () => workspace.documents.get().length === 1,
      "the stored document in the workspace",
    );
    expect(linkedDocument(services)).toBeUndefined();
    expect(view.querySelectorAll(".document-list a")).toHaveLength(0);
  } finally {
    slow.release();
  }
  await act(async () => {
    await services.bible.refresh();
    await workspace.flushAll();
  });
  expect(view.querySelectorAll(".document-list a")).toHaveLength(0);
  expect(workspace.hasUnsavedChanges()).toBe(false);
});

test("a pending article and its document tab share one editor through every switch and refresh", async () => {
  const slow = firstLinkRefresh();
  const { view, services, router, workspace } = await renderWorld(slow.storage);
  await createPlace(services);
  await openArticle(view, router);
  await act(async () =>
    workspace.commands.keepTab(worldTab("entity:saltcombe")),
  );
  const draft = services.articleDrafts.editor(PLACE);
  await act(async () =>
    draft.tf.insertText("Original.", { at: { path: [0, 0], offset: 0 } }),
  );
  await act(() => slow.started);
  await until(
    () => workspace.loaded.get().size === 1,
    "the first document session",
  );
  const id = [...workspace.loaded.get().keys()][0] ?? "";
  let expected = "Original.";
  const field = () =>
    view.querySelector<HTMLElement>('.prose[contenteditable="true"]');
  const showAndType = async (tab: string, text: string) => {
    await act(async () => workspace.commands.showTab(tab));
    await until(() => field()?.textContent === expected, "the shared prose");
    expect(view.querySelectorAll(".prose")).toHaveLength(1);
    const shown = field();
    await act(async () => {
      shown?.focus();
      draft.tf.select({ path: [0, 0], offset: expected.length });
      for (const char of text) draft.tf.insertText(char);
    });
    expected += text;
    expect(document.activeElement).toBe(shown);
    expect(shown?.textContent).toBe(expected);
    expect(workspace.session(id)?.editor).toBe(draft);
    expect(workspace.hasUnsavedChanges()).toBe(true);
    expect(
      [...view.querySelectorAll<HTMLAnchorElement>(".document-list a")].some(
        (a) => a.getAttribute("href")?.endsWith(`/doc/${id}`),
      ),
    ).toBe(false);
  };
  const article = worldTab("entity:saltcombe");
  try {
    await showAndType(article, " Article.");
    // Deep links and restored document tabs still share the Article sheet's identity.
    await showAndType(id, " Document.");
    await showAndType(article, " Again.");
  } finally {
    slow.release();
  }
  await act(() => services.bible.refresh());
  await showAndType(id, " Refreshed document.");
  await showAndType(article, " Refreshed article.");
  await act(() => workspace.flushAll());
  expect(workspace.hasUnsavedChanges()).toBe(false);
  expect(services.articleDrafts.problem(PLACE).get()).toBeNull();
  await expectOneStoredArticle(slow.memory, id, expected);
  const again = await renderWorld(slow.memory);
  await openArticle(again.view, again.router);
  await until(
    () => prose(again.view) === expected,
    "all the writing after reload",
  );
});

test("the pending document title shares the article draft and renames its owner", async () => {
  const slow = firstLinkRefresh();
  const { view, services, router, workspace } = await renderWorld(slow.storage);
  await createPlace(services);
  await openArticle(view, router);
  await act(async () =>
    services.articleDrafts
      .editor(PLACE)
      .tf.insertText("Original.", { at: { path: [0, 0], offset: 0 } }),
  );
  await act(() => slow.started);
  await until(
    () => workspace.loaded.get().size === 1,
    "the first document session",
  );
  const id = [...workspace.loaded.get().keys()][0] ?? "";
  try {
    await type(titleField(view), "Article-side draft");
    await act(() =>
      router.navigate({ to: "/doc/$documentId", params: { documentId: id } }),
    );
    await until(
      () =>
        view.querySelector(".document-head textarea[aria-label=Title]") !==
        null,
      "the document title",
    );
    const field = view.querySelector<HTMLTextAreaElement>(
      ".document-head textarea[aria-label=Title]",
    );
    expect(field?.value).toBe("Article-side draft");
    await act(async () => field?.focus());
    await type(field, "Saltcombe renamed");
    await act(async () =>
      field?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      ),
    );
    expect(services.titleDrafts.hasPending()).toBe(true);
  } finally {
    slow.release();
  }
  await until(() => !services.titleDrafts.hasPending(), "the owner rename");
  const stored = (await loadStory(slow.memory))._unsafeUnwrap();
  expect(stored.entities.find((e) => e.id === PLACE.id)?.name).toBe(
    "Saltcombe renamed",
  );
  expect(stored.entities.find((e) => e.id === PLACE.id)?.documentId).toBe(id);
  await act(() => workspace.flushAll());
  await expectOneStoredArticle(slow.memory, id, "Original.");
  const again = await renderWorld(slow.memory);
  await act(() =>
    again.router.navigate({ to: "/world", search: { at: "entity:saltcombe" } }),
  );
  await until(
    () => titleField(again.view)?.value === "Saltcombe renamed",
    "the renamed article after reload",
  );
  await act(() =>
    again.router.navigate({
      to: "/doc/$documentId",
      params: { documentId: id },
    }),
  );
  await until(
    () =>
      again.view.querySelector<HTMLTextAreaElement>(
        ".document-head textarea[aria-label=Title]",
      )?.value === "Saltcombe renamed",
    "the renamed document after reload",
  );
});

for (const mode of ["held", "failed"] as const) {
  test(`World home respects the first article link while its refresh is ${mode}`, async () => {
    const slow = firstLinkRefresh(mode);
    const { view, services, router, workspace } = await renderWorld(
      slow.storage,
    );
    await createPlace(services);
    await openArticle(view, router);
    await act(async () =>
      services.articleDrafts
        .editor(PLACE)
        .tf.insertText("Private article prose.", {
          at: { path: [0, 0], offset: 0 },
        }),
    );
    await act(() => slow.started);
    try {
      if (mode === "failed")
        await until(
          () => services.bible.error.get() !== null,
          "the refresh failure",
        );
      await until(
        () => workspace.documents.get().length === 1,
        "the stored document",
      );
      expect(linkedDocument(services)).toBeUndefined();
      await act(() => router.navigate({ to: "/overview" }));
      await until(() => view.querySelector(".home") !== null, "World home");
      const rows = view.querySelector('[aria-label="Recent writing"]');
      if (mode === "held") {
        expect(rows?.querySelector("a")?.textContent).toBe("Saltcombe");
        expect(rows?.querySelector("a")?.getAttribute("href")).toBe(
          "/world?at=entity%3Asaltcombe",
        );
        expect(rows?.textContent).not.toContain("Draft");
      } else {
        expect(rows).toBeNull();
        expect(view.querySelector(".home [role=alert]")?.textContent).toContain(
          "Recent writing is hidden",
        );
      }
      expect(view.querySelector(".home")?.textContent).not.toContain(
        "Private article prose.",
      );
    } finally {
      slow.release();
    }
    await act(async () => {
      await services.bible.refresh();
      await workspace.flushAll();
    });
    expect(
      view.querySelector('[aria-label="Recent writing"] a')?.textContent,
    ).toBe("Saltcombe");
    expect(workspace.hasUnsavedChanges()).toBe(false);
  });
}

const summaryField = (view: ParentNode) => {
  const label = [...view.querySelectorAll<HTMLLabelElement>("label")].find(
    (l) => l.textContent === "Summary",
  );
  const field = document.getElementById(label?.htmlFor ?? "");
  if (!(field instanceof HTMLTextAreaElement)) throw Error("No summary");
  return field;
};
const enterTitle = async (view: HTMLElement, value: string) => {
  const title = titleField(view);
  await type(title, value);
  await act(async () =>
    title?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  await settle();
};

test("every article kind creates directly, keeps explicit root distinct from defaults, and repeated titles survive reload without prose", async () => {
  const storage = createMemoryStorage();
  const { view, services, router, workspace } = await renderWorld(storage);
  const expected: { id: string; kind: string; folderId: string | undefined }[] =
    [];
  for (const [index, kind] of ARTICLE_KINDS.entries()) {
    await act(() => router.navigate({ to: "/overview" }));
    await act(() =>
      services.articles.create({
        kind,
        ...(index % 2 === 0 ? { destination: null } : {}),
      }),
    );
    const title = titleField(view);
    expect(document.activeElement).toBe(title);
    expect(title?.selectionStart).toBe(0);
    expect(title?.selectionEnd).toBe(title?.value.length);
    expect(view.querySelector('[aria-label="Article name"]')).toBeNull();
    await enterTitle(view, "Same name");
    const story = (await loadStory(storage))._unsafeUnwrap();
    const record = [...story.actors, ...story.objects, ...story.entities].find(
      (r) => !expected.some((e) => e.id === r.id),
    );
    if (!record) throw Error("No new record");
    expect(record.name).toBe("Same name");
    expect(record.folderId).toBe(
      index % 2 === 0 ? undefined : (defaultFolder(story, kind) ?? undefined),
    );
    expect(workspace.tabs.get().preview).not.toBe(
      worldTab(String(router.state.location.search.at)),
    );
    expected.push({ id: record.id, kind, folderId: record.folderId });
  }
  expect((await storage.documents.list())._unsafeUnwrap()).toHaveLength(0);
  const again = await renderWorld(storage);
  const state = again.services.bible.state.get();
  expect(state.kind).toBe("ready");
  if (state.kind !== "ready") throw Error("No bible");
  const records = [
    ...state.story.actors,
    ...state.story.objects,
    ...state.story.entities,
  ];
  expect(records).toHaveLength(ARTICLE_KINDS.length);
  expect(records.every((r) => r.name === "Same name")).toBe(true);
  expect(services.titleDrafts.hasPending()).toBe(false);
});

test("new article titles focus once, and keep an untitled record on departure", async () => {
  const { view, router, workspace, services } = await renderWorld(
    createMemoryStorage(),
  );
  await act(async () => {
    await services.articles.create({ kind: "place" });
  });
  const at = String(router.state.location.search.at);
  const first = titleField(view);
  expect(document.activeElement).toBe(first);
  await act(() => router.navigate({ to: "/overview" }));
  await act(() => router.navigate({ to: "/world", search: { at } }));
  expect(document.activeElement).not.toBe(titleField(view));
  expect(titleField(view)?.value).toBe("Untitled place");
  await act(async () => {
    await services.articles.create({ kind: "object" });
  });
  expect(workspace.tabs.get().open).toContain(worldTab(at));
  const focused = view.querySelector<HTMLInputElement>(".article-title");
  expect(focused?.value).toBe("Untitled object");
  expect(document.activeElement).toBe(focused);
  await type(focused, "First keys");
  await act(() => router.navigate({ to: "/world", search: { at } }));
  expect(titleField(view)?.value).toBe("Untitled place");
  await act(async () => focused?.blur());
});

test("summary failure survives tab changes, saves and clears folder cards without rewriting authored data", async () => {
  const memory = createMemoryStorage();
  memory.close = () => {};
  const { view, services, router } = await renderWorld(memory);
  await createPlace(services);
  await run(services, {
    type: "updateEntity",
    id: PLACE.id,
    notes: "Author notes",
  });
  await run(services, {
    type: "setArticleMetadata",
    ref: PLACE,
    aliases: ["Quay"],
    tags: ["coast"],
    status: "draft",
    summary: "Earlier",
  });
  // Canonical links hidden from the active view and merge redirects must survive a summary patch.
  (
    await memory.documents.save({
      id: "kept-prose",
      title: "Kept prose",
      content: [{ type: "p", children: [{ text: "Kept prose" }] }],
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  await run(services, {
    type: "setArticleDocument",
    ref: PLACE,
    documentId: "kept-prose",
  });
  await run(services, {
    type: "addActor",
    id: "hidden-keeper",
    name: "Keeper",
    kind: "person",
    notes: "",
  });
  await run(services, {
    type: "addFact",
    id: "hidden-link",
    text: "The Keeper knows this place.",
    about: [PLACE, { kind: "actor", id: "hidden-keeper" }],
  });
  await run(services, { type: "removeActor", id: "hidden-keeper" });
  const canonical = (await loadStory(memory))._unsafeUnwrap();
  (
    await saveStory(memory, {
      ...canonical,
      aliases: [{ kind: "entity", from: "old-quay", to: PLACE.id }],
    })
  )._unsafeUnwrap();
  await act(() => services.bible.refresh());
  const before = (await loadStory(memory))._unsafeUnwrap();
  await openArticle(view, router);
  await type(summaryField(view), "Keep this summary");
  const batch = memory.batch;
  memory.batch = () =>
    errAsync({
      kind: "failure",
      operation: "save",
      message: "summary rejected",
      cause: null,
    });
  await act(async () => button(view, "Save summary").click());
  await until(
    () => services.articles.summary(PLACE).state.get().problem !== null,
    "summary refusal",
  );
  expect(await preventSwitch(services)).toContain("article fields");
  await act(() => router.navigate({ to: "/overview" }));
  expect(
    view.querySelector('[aria-label="Unfinished"]')?.textContent,
  ).toContain("SaltcombeUnsaved edits");
  await openArticle(view, router);
  expect(summaryField(view).value).toBe("Keep this summary");
  memory.batch = batch;
  await act(async () => button(view, "Save summary").click());
  await until(() => !services.articles.hasPending(), "summary retry");
  const after = (await loadStory(memory))._unsafeUnwrap();
  const record = after.entities.find((r) => r.id === PLACE.id);
  expect(record).toMatchObject({
    notes: "Author notes",
    aliases: ["Quay"],
    tags: ["coast"],
    status: "draft",
    summary: "Keep this summary",
  });
  expect(after.aliases).toEqual(before.aliases);
  expect(record?.documentId).toBe("kept-prose");
  expect(after.trash).toEqual(before.trash);
  expect(after.facts).toEqual(before.facts);
  expect(
    wikiTree(after)
      .folders.flatMap((f) => f.articles)
      .find((a) => a.record.id === PLACE.id)?.record.summary,
  ).toBe("Keep this summary");
  await type(summaryField(view), "");
  await act(async () => button(view, "Save summary").click());
  await until(() => !services.articles.hasPending(), "cleared summary");
  expect(
    (await loadStory(memory))._unsafeUnwrap().entities[0]?.summary,
  ).toBeUndefined();
});

test("summary patches refuse a record hidden since the last read and keep recoverable input", async () => {
  const memory = createMemoryStorage();
  const { view, services, router } = await renderWorld(memory);
  await createPlace(services);
  await openArticle(view, router);
  await type(summaryField(view), "Do not write into Trash");
  (
    await executeStoryCommand(memory, { type: "removeEntity", id: PLACE.id })
  )._unsafeUnwrap();
  await act(async () => button(view, "Save summary").click());
  expect(services.articles.summary(PLACE).state.get().problem).toContain(
    "does not exist",
  );
  expect(
    (await loadStory(memory))._unsafeUnwrap().entities[0]?.summary,
  ).toBeUndefined();
  await act(() => services.bible.refresh());
  expect(summaryField(view).readOnly).toBe(true);
  expect(summaryField(view).value).toBe("Do not write into Trash");
  await act(async () => button(view, "Discard summary").click());
  expect(services.articles.hasPending()).toBe(false);
});

for (const mode of ["held", "failed"] as const)
  test(`a directly created article keeps immediate prose through a ${mode} first-link refresh and reload`, async () => {
    const slow = firstLinkRefresh(mode);
    const { view, services, router, workspace } = await renderWorld(
      slow.storage,
    );
    await act(() => services.articles.create({ kind: "place" }));
    const state = services.bible.state.get();
    if (state.kind !== "ready" || !state.story.entities[0])
      throw Error("No article");
    const subject = { kind: "entity", id: state.story.entities[0].id } as const;
    const at = formatRef(subject);
    const draft = services.articleDrafts.editor(subject);
    await act(async () =>
      draft.tf.insertText("First.", { at: { path: [0, 0], offset: 0 } }),
    );
    await act(() => slow.started);
    await until(
      () => workspace.loaded.get().size === 1,
      "first document session",
    );
    try {
      await act(() => router.navigate({ to: "/overview" }));
      await act(() => router.navigate({ to: "/world", search: { at } }));
      await until(() => prose(view) === "First.", "reopened first writing");
      const session = workspace.session(
        [...workspace.loaded.get().keys()][0] ?? "",
      );
      await act(async () =>
        session?.editor.tf.insertText(" More.", {
          at: { path: [0, 0], offset: 6 },
        }),
      );
    } finally {
      slow.release();
    }
    await act(async () => {
      await services.bible.refresh();
      await workspace.flushAll();
    });
    const stored = (await loadStory(slow.memory))._unsafeUnwrap();
    const doc = articleRecord(stored, subject)?.documentId ?? "";
    expect(stored.entities).toHaveLength(1);
    expect((await slow.memory.documents.list())._unsafeUnwrap()).toHaveLength(
      1,
    );
    expect(await storedBlocks(slow.memory, doc)).toEqual(["First. More."]);
    expect(workspace.hasUnsavedChanges()).toBe(false);
    const again = await renderWorld(slow.memory);
    await act(() => again.router.navigate({ to: "/world", search: { at } }));
    await until(
      () => prose(again.view) === "First. More.",
      "reloaded direct article",
    );
  });

test("creation locks double activation, refuses storage failure, and retries once without documents", async () => {
  const memory = createMemoryStorage();
  memory.close = () => {};
  const { services } = await renderWorld(memory);
  const batch = memory.batch;
  let fail = true;
  memory.batch = (writes) =>
    fail
      ? errAsync({
          kind: "failure",
          operation: "save",
          message: "article rejected",
          cause: null,
        })
      : batch(writes);
  await act(async () =>
    Promise.all([services.articles.create(), services.articles.create()]),
  );
  expect(services.articles.creation.get().problem).toContain(
    "article rejected",
  );
  expect((await loadStory(memory))._unsafeUnwrap().actors).toHaveLength(0);
  fail = false;
  await act(async () =>
    Promise.all([services.articles.create(), services.articles.create()]),
  );
  expect((await loadStory(memory))._unsafeUnwrap().actors).toHaveLength(1);
  expect((await memory.documents.list())._unsafeUnwrap()).toHaveLength(0);
});

test("a held creation never navigates or focuses after departure and offers its saved identity", async () => {
  const memory = createMemoryStorage();
  const { view, services, router, workspace } = await renderWorld(memory);
  const batch = memory.batch;
  const write = barrier();
  memory.batch = (writes) =>
    ResultAsync.fromSafePromise(write.wait()).andThen(() => batch(writes));
  let creating: Promise<void> | undefined;
  await act(async () => {
    creating = services.articles.create({ kind: "person" });
    await write.started;
  });
  await act(() =>
    router.navigate({ to: "/world", search: { at: "timeline" } }),
  );
  const other = button(view, "Add event");
  other.focus();
  write.release();
  await act(async () => {
    await creating;
  });
  memory.batch = batch;
  expect(router.state.location.search.at).toBe("timeline");
  expect(document.activeElement).toBe(other);
  const saved = services.articles.creation.get().saved;
  expect(saved).not.toBeNull();
  expect(services.articles.titleFocus.get()).toBeNull();
  await act(() => services.articles.reopen());
  expect(document.activeElement).toBe(titleField(view));
  expect((await loadStory(memory))._unsafeUnwrap().actors).toHaveLength(1);
  expect(workspace.tabs.get().preview).toBeUndefined();
});

async function failedCreationRefresh() {
  const memory = createMemoryStorage();
  memory.close = () => {};
  const { services, view, router } = await renderWorld(memory);
  const list = memory.storyRecords.list;
  const batch = memory.batch;
  memory.batch = (writes) =>
    batch(writes).map((result) => {
      memory.storyRecords.list = () =>
        errAsync({
          kind: "failure",
          operation: "list",
          message: "new record refresh failed",
          cause: null,
        });
      return result;
    });
  await act(() => services.articles.create());
  expect(services.articles.creation.get().saved).not.toBeNull();
  expect(services.articles.creation.get().problem).toContain(
    "new record refresh failed",
  );
  memory.storyRecords.list = list;
  memory.batch = batch;
  const saved = services.articles.creation.get().saved;
  if (!saved) throw Error("Missing saved article");
  return { saved, services, memory, view, router };
}

test("retrying after a failed creation refresh opens the original article", async () => {
  const { services, view, memory } = await failedCreationRefresh();
  await act(() => services.articles.create());
  expect(document.activeElement).toBe(titleField(view));
  expect((await loadStory(memory))._unsafeUnwrap().actors).toHaveLength(1);
});

test("a normal visit clears the saved article offer without selecting the title", async () => {
  const { services, saved, view, router } = await failedCreationRefresh();
  await act(() => services.bible.refresh());
  await act(() =>
    router.navigate({ to: "/world", search: { at: formatRef(saved) } }),
  );
  expect(services.articles.creation.get().saved).toBeNull();
  expect(titleField(view)?.value).toBe("Untitled person");
  expect(document.activeElement).not.toBe(titleField(view));
});

for (const next of [
  "new request",
  "removed before refresh",
  "removed before reopen",
] as const) {
  test(`a different kind and folder still work after failed refresh: ${next}`, async () => {
    const { services, saved, memory, view } = await failedCreationRefresh();
    if (next !== "new request") {
      (
        await executeStoryCommand(memory, { type: "removeActor", id: saved.id })
      )._unsafeUnwrap();
      if (next === "removed before refresh")
        await act(() => services.bible.refresh());
      else await act(() => services.articles.reopen());
      expect(services.articles.creation.get().saved).toBeNull();
    }
    await act(() =>
      services.articles.create({ kind: "place", inside: "starter-places" }),
    );
    const story = (await loadStory(memory))._unsafeUnwrap();
    expect(
      story.entities.some(
        (r) => r.kind === "place" && r.folderId === "starter-places",
      ),
    ).toBe(true);
    expect(titleField(view)?.value).toBe("Untitled place");
  });
}

test("creation derives inherited defaults from the stored folder after a move", async () => {
  const memory = createMemoryStorage();
  const { services } = await renderWorld(memory);
  await run(services, {
    type: "addFolder",
    id: "keepers",
    name: "Keepers",
    parentId: "starter-people",
  });
  // A move outside the cached view must affect the inherited suggestion.
  (
    await executeStoryCommand(memory, {
      type: "moveFolder",
      id: "keepers",
      parentId: "starter-organizations",
    })
  )._unsafeUnwrap();
  await act(() => services.articles.create({ inside: "keepers" }));
  const story = (await loadStory(memory))._unsafeUnwrap();
  expect(story.actors[0]).toMatchObject({
    kind: "organization",
    folderId: "keepers",
  });
});

test("readers can browse an article but cannot create identities or save summaries", async () => {
  const memory = createMemoryStorage();
  const first = await renderWorld(memory);
  await createPlace(first.services);
  const { view, services, router } = await renderWorld(memory, true);
  await openArticle(view, router);
  expect(titleField(view)?.readOnly).toBe(true);
  expect(summaryField(view).readOnly).toBe(true);
  expect(view.querySelector(".article-create")).toBeNull();
  await act(() => services.articles.create());
  await act(async () => services.articles.summary(PLACE).type("reader draft"));
  await act(() => services.articles.saveSummary(PLACE));
  expect(services.articles.summary(PLACE).state.get().problem).toContain(
    "read-only",
  );
  expect((await loadStory(memory))._unsafeUnwrap().actors).toHaveLength(0);
  expect(
    (await loadStory(memory))._unsafeUnwrap().entities[0]?.summary,
  ).toBeUndefined();
});

test("an older held summary save cannot replace newer typing in another tab", async () => {
  const memory = createMemoryStorage();
  const { view, services, router } = await renderWorld(memory);
  await createPlace(services);
  await openArticle(view, router);
  await type(summaryField(view), "First save");
  const write = barrier();
  const batch = memory.batch;
  memory.batch = (writes) =>
    ResultAsync.fromSafePromise(write.wait()).andThen(() => batch(writes));
  let saving: Promise<void> | undefined;
  await act(async () => {
    saving = services.articles.saveSummary(PLACE);
    await write.started;
  });
  await act(() => router.navigate({ to: "/overview" }));
  await openArticle(view, router);
  await type(summaryField(view), "Newer typing");
  write.release();
  await act(async () => {
    await saving;
  });
  memory.batch = batch;
  expect(summaryField(view).value).toBe("Newer typing");
  expect(services.articles.summary(PLACE).state.get().dirty).toBe(true);
  expect((await loadStory(memory))._unsafeUnwrap().entities[0]?.summary).toBe(
    "First save",
  );
  await act(async () => button(view, "Save summary").click());
  expect((await loadStory(memory))._unsafeUnwrap().entities[0]?.summary).toBe(
    "Newer typing",
  );
  expect(services.articles.hasPending()).toBe(false);
});

test("reopening a saved article respects navigation during its retry read", async () => {
  const memory = createMemoryStorage();
  const { services, router, view } = await renderWorld(memory);
  const batch = memory.batch;
  const write = barrier();
  memory.batch = (writes) =>
    ResultAsync.fromSafePromise(write.wait()).andThen(() => batch(writes));
  let creating: Promise<void> | undefined;
  await act(async () => {
    creating = services.articles.create();
    await write.started;
  });
  await act(() =>
    router.navigate({ to: "/world", search: { at: "timeline" } }),
  );
  write.release();
  await act(async () => {
    await creating;
  });
  memory.batch = batch;
  const list = memory.storyRecords.list;
  const read = barrier();
  memory.storyRecords.list = () =>
    ResultAsync.fromSafePromise(read.wait()).andThen(list);
  let reopening: Promise<void> | undefined;
  await act(async () => {
    reopening = services.articles.reopen();
    await read.started;
  });
  await act(() =>
    router.navigate({ to: "/world", search: { at: "questions" } }),
  );
  const trigger = button(view, "Add question");
  trigger.focus();
  read.release();
  await act(async () => {
    await reopening;
  });
  memory.storyRecords.list = list;
  expect(router.state.location.search.at).toBe("questions");
  expect(document.activeElement).toBe(trigger);
  expect(services.articles.creation.get().saved).not.toBeNull();
  expect(services.articles.creation.get().problem).toBeNull();
});

test("a merge redirect still opens its heir and leaves the former article summary recoverable", async () => {
  const memory = createMemoryStorage();
  const { services, router, view } = await renderWorld(memory);
  await createPlace(services);
  await run(services, {
    type: "addEntity",
    id: "heir",
    kind: "place",
    name: "The current quay",
    notes: "",
  });
  await openArticle(view, router);
  await type(summaryField(view), "A summary begun before the merge");
  const story = (await loadStory(memory))._unsafeUnwrap();
  (
    await saveStory(memory, {
      ...story,
      entities: story.entities.filter((r) => r.id !== PLACE.id),
      aliases: [{ kind: "entity", from: PLACE.id, to: "heir" }],
    })
  )._unsafeUnwrap();
  await act(() => services.bible.refresh());
  await act(() => router.navigate({ to: "/overview" }));
  await act(async () => link(view, "Summary for Saltcombe").click());
  expect(titleField(view)?.value).toBe("The current quay");
  const recovery = view.querySelector(
    '[aria-label="Unfinished former article summary"]',
  );
  if (!recovery) throw Error("No former summary recovery");
  expect(summaryField(recovery).value).toBe("A summary begun before the merge");
  expect(summaryField(recovery).readOnly).toBe(true);
  await act(async () => button(recovery, "Discard summary").click());
  expect(services.articles.hasPending()).toBe(false);
  expect(titleField(view)?.value).toBe("The current quay");
  expect((await loadStory(memory))._unsafeUnwrap().aliases).toEqual([
    { kind: "entity", from: PLACE.id, to: "heir" },
  ]);
});
test("Add person after leaving a pending organization creates a new person", async () => {
  const memory = createMemoryStorage();
  const { view, services, router } = await renderWorld(memory);
  const batch = memory.batch;
  const write = barrier();
  memory.batch = (writes) =>
    ResultAsync.fromSafePromise(write.wait()).andThen(() => batch(writes));
  let creating: Promise<void> | undefined;
  await act(async () => {
    creating = services.articles.create({
      kind: "organization",
      destination: null,
    });
    await write.started;
  });
  await act(() =>
    router.navigate({ to: "/world", search: { at: "timeline" } }),
  );
  write.release();
  await act(async () => {
    await creating;
  });
  memory.batch = batch;
  const organization = services.articles.creation.get().saved;
  expect(organization).not.toBeNull();
  await act(() =>
    router.navigate({ to: "/folder", search: { id: "starter-people" } }),
  );
  await pickMenu(
    view.querySelector(".collection-page") as HTMLElement,
    "New article or folder in People",
    "New person",
  );
  const story = (await loadStory(memory))._unsafeUnwrap();
  expect(story.actors).toHaveLength(2);
  expect(story.actors.find((a) => a.id === organization?.id)?.kind).toBe(
    "organization",
  );
  const person = story.actors.find((a) => a.kind === "person");
  expect(person).toBeDefined();
  expect(person?.folderId).toBe(defaultFolder(story, "person") ?? undefined);
  expect(router.state.location.search.at).toBe(`actor:${person?.id}`);
  expect(document.activeElement).toBe(titleField(view));
  expect(services.articles.creation.get().saved).toBeNull();
  expect((await memory.documents.list())._unsafeUnwrap()).toHaveLength(0);
});

for (const looseId of [
  "article:entity:saltcombe",
  articleDraftKey(PLACE),
  documentDraftKey(articleDraftKey(PLACE)),
]) {
  test(`an imported loose ID ${looseId} cannot share the article title in either edit direction`, async () => {
    const storage = createMemoryStorage();
    (
      await storage.documents.save({
        id: looseId,
        title: "Loose original",
        updatedAt: 1,
        content: [{ type: "p", id: "p1", children: [{ text: "Loose prose" }] }],
      })
    )._unsafeUnwrap();
    const { view, services, router, workspace } = await renderWorld(storage);
    await createPlace(services);
    await openArticle(view, router);
    await act(async () =>
      workspace.commands.keepTab(worldTab("entity:saltcombe")),
    );
    await act(() =>
      router.navigate({
        to: "/doc/$documentId",
        params: { documentId: looseId },
      }),
    );
    const looseField = () =>
      view.querySelector<HTMLTextAreaElement>(
        '.document-head textarea[aria-label="Title"]',
      );
    await until(
      () => looseField()?.value === "Loose original",
      "the loose title",
    );
    await act(async () => workspace.commands.keepTab(looseId));
    const showArticle = async () => {
      await act(async () =>
        workspace.commands.showTab(worldTab("entity:saltcombe")),
      );
      await until(() => titleField(view) !== null, "the article");
    };
    const showLoose = async () => {
      await act(async () => workspace.commands.showTab(looseId));
      await until(() => looseField() !== null, "the loose document");
    };
    const names = async () => [
      (await loadStory(storage))._unsafeUnwrap().entities[0]?.name,
      (await storage.documents.load(looseId))._unsafeUnwrap().title,
    ];
    const settled = () =>
      until(() => !services.titleDrafts.hasPending(), "the rename");
    // Typed in one, then left for the other, which saves only the first.
    await showArticle();
    await type(titleField(view), "Article renamed");
    expect(
      services.titleDrafts.of(documentDraftKey(looseId)).hasPending(),
    ).toBe(false);
    expect(services.find.search("Article renamed")).toMatchObject({
      kind: "ready",
      total: 1,
      hits: [{ target: PLACE }],
    });
    await showLoose();
    await settled();
    expect(looseField()?.value).toBe("Loose original");
    expect(await names()).toEqual(["Article renamed", "Loose original"]);

    await type(looseField(), "Loose renamed");
    expect(services.titleDrafts.of(articleDraftKey(PLACE)).hasPending()).toBe(
      false,
    );
    expect(services.find.search("Loose renamed")).toMatchObject({
      kind: "ready",
      total: 1,
      hits: [{ target: { kind: "draft", id: looseId } }],
    });
    await showArticle();
    await settled();
    expect(titleField(view)?.value).toBe("Article renamed");
    expect(await names()).toEqual(["Article renamed", "Loose renamed"]);

    // Discarding one leaves what is typed in the other.
    await type(titleField(view), "Article kept");
    await act(async () =>
      services.titleDrafts.of(documentDraftKey(looseId)).discard(),
    );
    expect(titleField(view)?.value).toBe("Article kept");
    await showLoose();
    await settled();
    await type(looseField(), "Not wanted");
    await act(async () =>
      services.titleDrafts.of(articleDraftKey(PLACE)).discard(),
    );
    expect(looseField()?.value).toBe("Not wanted");
    await act(async () =>
      services.titleDrafts.of(documentDraftKey(looseId)).discard(),
    );
    expect(looseField()?.value).toBe("Loose renamed");
    expect(await names()).toEqual(["Article kept", "Loose renamed"]);
  });
}

/** An article with a line of its own, a scene and another article. */
async function openWritten(readOnly = false) {
  const storage = createMemoryStorage();
  const first = await renderWorld(storage);
  await run(first.services, {
    type: "addEntity",
    id: "saltcombe",
    name: "Saltcombe",
    kind: "place",
    notes: "",
  });
  await run(first.services, {
    type: "addActor",
    id: "ardelia",
    name: "Ardelia Voss",
    kind: "person",
    notes: "Aliases: the Red Queen",
  });
  for (const [id, title] of [
    ["ferry", "The Ferry"],
    ["quay", "The Quay"],
  ] as const)
    await run(first.services, { type: "addScene", id, title, summary: "" });
  await openArticle(first.view, first.router);
  const draft = first.services.articleDrafts.editor(PLACE);
  await act(async () =>
    draft.tf.insertText("The Red Queen built its harbour.", {
      at: { path: [0, 0], offset: 0 },
    }),
  );
  await until(() => first.workspace.loaded.get().size === 1, "its document");
  await act(() => first.workspace.flushAll());
  if (!readOnly) return { ...first, storage };
  const again = await renderWorld(storage, true);
  await openArticle(again.view, again.router);
  await until(() => again.workspace.loaded.get().size === 1, "its document");
  await settle();
  return { ...again, storage };
}

const part = (view: HTMLElement, title: string) =>
  [...view.querySelectorAll<HTMLElement>(".dossier-part")].find(
    (p) => p.querySelector("h2")?.textContent === title,
  ) ?? null;

test("an article says what its text names and cites, and Cite on its words opens the citation there", async () => {
  const { view, workspace } = await openWritten();
  const [id = ""] = workspace.loaded.get();
  const session = workspace.session(id);
  if (!session) throw new Error("no session");
  await until(() => part(view, "Mentioned in the text") !== null, "mentions");
  const mentions = part(view, "Mentioned in the text");
  expect(link(mentions as HTMLElement, "Ardelia Voss")).toBeDefined();
  expect(mentions?.textContent).toContain("as “the Red Queen”");
  // Its own name is no mention.
  expect(mentions?.textContent).not.toContain("Saltcombe");

  await act(async () =>
    session.editor.tf.select({
      anchor: { path: [0, 0], offset: 4 },
      focus: { path: [0, 0], offset: 13 },
    }),
  );
  const over = view.querySelector<HTMLElement>(".selection-toolbar");
  expect([...(over?.children ?? [])].map((b) => b.textContent)).toEqual([
    "Rewrite",
    "Cite",
  ]);
  await act(async () => button(over as HTMLElement, "Cite").click());
  const title = () =>
    part(view, "Citations")?.querySelector<HTMLInputElement>(
      'input[name="title"]',
    ) ?? null;
  await until(() => document.activeElement === title(), "the caret in it");
  expect(view.querySelector(".document-tools")?.hasAttribute("data-open")).toBe(
    false,
  );
  await type(title(), "Harbour rolls");
  // It isn't a tool here, so the bar has nothing to say of it.
  expect(view.querySelector(".document-toolbar")?.textContent).not.toContain(
    "Details",
  );
  await type(
    view.querySelector('.dossier-part input[name="url"]'),
    "https://rolls.test",
  );
  await act(async () => button(view, "Save citation").click());
  await until(() => title() === null, "the save");
  const cited = part(view, "Citations");
  expect(link(cited as HTMLElement, "Harbour rolls").href).toBe(
    "https://rolls.test/",
  );
  expect(cited?.textContent).toContain("Red Queen");
});

test("a scene is linked and unlinked where the article lists its scenes", async () => {
  const { view, storage } = await openWritten();
  const section = () =>
    view.querySelector<HTMLElement>(".article-backlinks") as HTMLElement;
  // With none there is no list of them, only a way to add the first.
  expect(section()).toBeNull();
  await pickMenu(view, "Add to the story in Saltcombe", "Scene it is in");
  const [scene, kind] = section().querySelectorAll("select");
  if (!scene || !kind) throw new Error("no form");
  await act(async () => {
    scene.value = "quay";
    scene.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(async () => {
    kind.value = "plants";
    kind.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(async () => button(section(), "Link").click());
  await until(
    () => section().querySelector(".article-scenes li") !== null,
    "the scene",
  );
  expect(section().textContent).toContain("The Quay");
  expect(section().textContent).toContain("planted here");
  expect(section().querySelector("form")).toBeNull();
  const quay = async () =>
    (await loadStory(storage))
      ._unsafeUnwrap()
      .scenes.find((s) => s.id === "quay");
  expect((await quay())?.plants).toEqual([PLACE]);

  await pickMenu(section(), "More actions for The Quay", "Unlink");
  await until(() => section() === null, "it to go");
  expect((await quay())?.plants).toEqual([]);
});

test("a read-only tab shows an article's mentions, and offers no link or citation", async () => {
  const { view } = await openWritten(true);
  await until(() => part(view, "Mentioned in the text") !== null, "mentions");
  expect(part(view, "Citations")).toBeNull();
  expect(view.querySelector('[aria-label="Link a scene"]')).toBeNull();
  expect(view.querySelector(".article-backlinks")).toBeNull();
});

/** A person with notes and no text, whose story is in two eras and undated. */
async function openLived() {
  const storage = createMemoryStorage();
  const who = { kind: "actor", id: "ardelia" } as const;
  const at = (event: string, start: number) => ({
    event,
    frame: "world",
    start,
    end: start + 1,
    precision: null,
    authority: { level: "asserted" as const },
  });
  const empty = newStory("");
  (
    await saveStory(
      storage,
      {
        ...empty,
        actors: [
          {
            id: "ardelia",
            kind: "person",
            name: "Ardelia Voss",
            notes: "She counts the bells.",
          },
        ],
        eraConfig: {
          eras: [
            {
              id: "old",
              label: "OT",
              name: "Old Tides",
              direction: "backward",
              epoch: 0,
            },
            {
              id: "new",
              label: "NT",
              name: "New Tides",
              direction: "forward",
              epoch: 0,
            },
          ],
        },
        participants: [
          { event: "oath", who, role: "" },
          { event: "breach", who, role: "holds the gate" },
          { event: "siege", who, role: "" },
          { event: "dream", who, role: "" },
        ],
        timeline: {
          ...empty.timeline,
          worldUnit: "year",
          events: [
            { id: "oath", label: "The oath", summary: "" },
            { id: "siege", label: "The siege", summary: "" },
            {
              id: "breach",
              label: "The breach",
              summary: "",
              parentEventId: "siege",
            },
            { id: "dream", label: "The dream", summary: "" },
          ],
          positions: [at("oath", -3), at("siege", 4), at("breach", 4)],
        },
      },
      1,
    )
  )._unsafeUnwrap();
  const batch = storage.batch;
  const writes: unknown[] = [];
  storage.batch = (list) => {
    writes.push(...list);
    return batch(list);
  };
  const world = await renderWorld(storage);
  writes.length = 0;
  await act(() =>
    world.router.navigate({ to: "/world", search: { at: "actor:ardelia" } }),
  );
  await until(
    () => world.view.querySelector(".dossier") !== null,
    "the dossier",
  );
  await settle();
  return { ...world, storage, writes };
}

const texts = (scope: ParentNode, selector: string) =>
  [...scope.querySelectorAll(selector)].map((each) => each.textContent);

test("an article's story is told era by era, with an event's own events in it", async () => {
  const { view } = await openLived();
  expect(texts(view, ".era-title")).toEqual([
    "Old Tides",
    "New Tides",
    "Unplaced",
  ]);
  const siege = view.querySelector<HTMLElement>('[data-event="siege"]');
  if (!siege) throw new Error("no siege");
  // What it holds names Ardelia, so it is open, and isn't told twice.
  expect(siege.querySelector("details")?.open).toBe(true);
  expect(texts(siege, ".fractal-children .row-link")).toEqual(["The breach"]);
  expect(siege.querySelector(".fractal-children")?.textContent).toContain(
    "Holds the gate",
  );
  expect(view.querySelectorAll('[data-event="breach"]')).toHaveLength(1);
});

test("the Horizon Bar gives the article's dates and goes to each part of it", async () => {
  const { view } = await openLived();
  const bar = view.querySelector<HTMLElement>(".horizon-bar");
  if (!bar) throw new Error("no bar");
  expect(bar.querySelector(".horizon-name")?.textContent).toBe("Ardelia Voss");
  const stops = texts(bar, ".horizon-stops button");
  expect(stops.slice(1, 4)).toEqual(["Old Tides", "New Tides", "Unplaced"]);
  await act(async () => button(bar, "New Tides").click());
  expect(texts(bar, "[aria-current]")).toEqual(["New Tides"]);
  expect(bar.querySelector(".time")?.textContent).toBe("4 NT");
  // The keyboard goes on from there.
  expect(document.activeElement?.querySelector("h2")?.textContent).toBe(
    "New Tides",
  );
});

const ARDELIA = { kind: "actor", id: "ardelia" } as const;
const ARDELIAS = "doc:article:actor:ardelia";

test("an article's notes are its text, and reading them writes nothing", async () => {
  const { view, services, storage, workspace, writes } = await openLived();
  expect(prose(view)).toBe("She counts the bells.");
  expect(view.querySelector(".dossier-notes")).toBeNull();
  expect(part(view, "Notes")).toBeNull();
  // Neither does putting the caret in them.
  const editor = services.articleDrafts.editor(ARDELIA);
  await act(async () => editor.tf.select({ path: [0, 0], offset: 3 }));
  await act(() => workspace.flushAll());
  expect(services.articleDrafts.unsaved(ARDELIA)).toBe(false);
  expect(writes).toEqual([]);
  expect((await storage.documents.list())._unsafeUnwrap()).toEqual([]);

  // Notes the co-author rewrites are the text the page shows.
  await run(services, {
    type: "updateActor",
    id: "ardelia",
    notes: "She counts the bells.\n\nShe was *never* wrong.",
  });
  await until(
    () => prose(view).includes("She was *never* wrong."),
    "the new notes",
  );
  expect(view.querySelectorAll(".article-prose .prose > *")).toHaveLength(2);
  expect((await storage.documents.list())._unsafeUnwrap()).toEqual([]);
});

test("a tab that can't write shows the notes in the text's place", async () => {
  const { storage } = await openLived();
  const reader = await renderWorld(storage, true);
  await act(() =>
    reader.router.navigate({ to: "/world", search: { at: "actor:ardelia" } }),
  );
  await until(
    () => reader.view.querySelector(".dossier-notes") !== null,
    "the notes",
  );
  expect(
    reader.view.querySelector(".dossier-core .dossier-notes")?.textContent,
  ).toContain("She counts the bells.");
  expect(reader.view.querySelector(".article-prose")).toBeNull();
});

test("the first edit of the notes makes them a document in one write, and undoing it brings them back", async () => {
  const { view, services, storage, workspace, writes } = await openLived();
  const stored = async () =>
    (await loadStory(storage))._unsafeUnwrap().actors[0];
  const add = async (text: string) => {
    const editor = services.articleDrafts.editor(ARDELIA);
    await act(async () =>
      editor.tf.insertText(text, {
        at: { path: [0, 0], offset: "She counts the bells.".length },
      }),
    );
    await until(
      () => workspace.loaded.get().has(ARDELIAS),
      "the document's session",
    );
    await act(() => workspace.flushAll());
  };
  await add(" All nine.");
  const kinds = writes.map((write) => (write as { kind: string }).kind);
  // The document, the link to it and the cleared notes are one batch.
  expect(kinds.slice(0, 2).sort()).toEqual(["saveDocument", "saveStoryRecord"]);
  expect(await stored()).toMatchObject({ documentId: ARDELIAS, notes: "" });
  expect(
    (await storage.documents.load(ARDELIAS))._unsafeUnwrap().content,
  ).toEqual([
    {
      type: "p",
      id: "blk-doc_3a_article_3a_actor_3a_ardelia-0",
      children: [{ text: "She counts the bells. All nine." }],
    },
  ]);
  expect(part(view, "Notes")).toBeNull();
  expect(view.querySelectorAll(".article-prose .prose")).toHaveLength(1);

  const change = (await storage.history.log())
    ._unsafeUnwrap()
    .find(({ records }) => JSON.stringify(records).includes(ARDELIAS))?.change;
  if (change === undefined) throw new Error("no change");
  await act(async () => {
    (await undoInWorkspace(workspace, storage, change))._unsafeUnwrap();
    await services.bible.refresh();
  });
  await until(() => prose(view) === "She counts the bells.", "the notes again");
  expect((await stored())?.notes).toBe("She counts the bells.");
  expect((await stored())?.documentId).toBeUndefined();

  // And they can be edited again, in the same document as before.
  await add(" All ten.");
  expect(await stored()).toMatchObject({ documentId: ARDELIAS, notes: "" });
  expect(await storedBlocks(storage, ARDELIAS)).toEqual([
    "She counts the bells. All ten.",
  ]);
});

test("taking all the notes out of the text clears them", async () => {
  const { services, storage, workspace } = await openLived();
  const editor = services.articleDrafts.editor(ARDELIA);
  await act(async () => {
    editor.tf.select([]);
    editor.tf.deleteFragment();
  });
  await act(() => workspace.flushAll());
  const story = (await loadStory(storage))._unsafeUnwrap();
  expect(story.actors[0]).toMatchObject({ documentId: ARDELIAS, notes: "" });
  expect(await storedBlocks(storage, ARDELIAS)).toEqual([""]);
});

test("a dossier says what each event changed about its article, from its own side", async () => {
  const { view, services, storage } = await openLived();
  const story = (await loadStory(storage))._unsafeUnwrap();
  (
    await saveStory(
      storage,
      {
        ...story,
        actors: [
          ...story.actors,
          { id: "corin", kind: "person", name: "Corin", notes: "" },
          { id: "watch", kind: "organization", name: "The Watch", notes: "" },
        ],
        objects: [{ id: "horn", name: "Brass horn", notes: "" }],
        relationships: [
          {
            id: "taught",
            from: { kind: "actor", id: "corin" },
            to: ARDELIA,
            kind: "mentors",
            inverseKind: "mentored by",
            note: "",
            since: "oath",
            until: "siege",
          },
          {
            id: "kin",
            from: { kind: "actor", id: "corin" },
            to: ARDELIA,
            kind: "sibling of",
            note: "",
          },
        ],
        memberships: [
          { id: "sworn", member: "ardelia", group: "watch", since: "siege" },
        ],
        entityStates: [
          {
            id: "hurt",
            subject: ARDELIA,
            attribute: "status",
            event: "breach",
            value: "wounded",
          },
          {
            id: "horn-held",
            subject: { kind: "object", id: "horn" },
            attribute: "heldBy",
            event: "oath",
            value: ARDELIA,
          },
        ],
      },
      2,
    )
  )._unsafeUnwrap();
  await act(() => services.bible.refresh());
  const said = (event: string) =>
    [
      ...(view
        .querySelector(`[data-event="${event}"]`)
        ?.querySelectorAll(".predicates li") ?? []),
    ].map((each) => each.textContent);
  await until(() => said("oath").length > 0, "what the oath changed");
  // The tie is told from Ardelia's end of it, not Corin's.
  expect(said("oath").sort()).toEqual([
    "mentored by Corin",
    "obtained Brass horn",
  ]);
  expect(said("siege").sort()).toEqual([
    "joined The Watch",
    "no longer mentored by Corin",
    "wounded",
  ]);
  // One with no ends is nothing's change, and reads the same from both.
  expect(part(view, "Relationships")?.textContent).toContain(
    "sibling of Corin",
  );
  for (const event of ["oath", "siege"])
    for (const line of said(event))
      expect(line).not.toMatch(/:|always|until|from /);
});
