/**
 * The History of a document and of a paragraph: what it lists, the text at a
 * moment, putting it back with the document open beside it, and Trash.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { ChangeOrigin } from "~/storage/change-log";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter, StoredDocument } from "~/storage/types";
import documentsFile from "~/story/fixtures/lighthouse.documents.json";
import { SCRATCHPAD_ID } from "~/story/scratchpad-id";
import { saveStory } from "~/story/store";
import { parseStory } from "~/story/story";
import { chooseMenuItem } from "~/test/rail";
import { createStorageConnection } from "~/workspace/connection";
import type { KeyValueStore } from "~/workspace/tabs";
import { createWorkspace } from "~/workspace/workspace";
import { blockText } from "./document-history";
import { AppProviders, type AppServices } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const story = parseStory(
  await Bun.file(
    new URL("../story/fixtures/lighthouse.story.json", import.meta.url),
  ).text(),
)._unsafeUnwrap();
const SCENE = "doc-arrival";
const WRITER: ChangeOrigin = { who: "writer" };
const AGENT: ChangeOrigin = { who: "agent", change: "agent-run:x/1" };
const p = (id: string, text: string) => ({
  type: "p",
  id,
  children: [{ text }],
});

let root: Root | undefined;
let container: HTMLElement;
let storage: StorageAdapter;
let services: AppServices;
let router: ReturnType<typeof createAppRouter>;

const save = async (
  content: StoredDocument["content"],
  origin: ChangeOrigin,
  id = SCENE,
) =>
  (
    await storage.documents.save(
      { id, title: id, content, updatedAt: Date.now() },
      origin,
    )
  )._unsafeUnwrap();

beforeEach(async () => {
  storage = createMemoryStorage();
  (await saveStory(storage, story, 1000))._unsafeUnwrap();
  (
    await storage.batch(
      (documentsFile as StoredDocument[]).map((record) => ({
        kind: "saveDocument" as const,
        record,
      })),
    )
  )._unsafeUnwrap();
  await save([p("a", "The sea was calm."), p("b", "Mara waited.")], WRITER);
  await save([p("a", "The sea was wild."), p("c", "A boat came.")], AGENT);
});
const unmount = () => {
  act(() => root?.unmount());
  root = undefined;
  container?.remove();
};
afterEach(unmount);

async function open(path: string, reader = false) {
  if (root) unmount();
  const data = new Map<string, string>();
  const keyValue: KeyValueStore = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
  const workspace = createWorkspace({
    worldId: "w1",
    connection: createStorageConnection(storage, () =>
      errAsync({
        kind: "failure",
        operation: "open",
        message: "no reopen",
        cause: null,
      }),
    ),
    tabStore: keyValue,
    readOnly: reader,
    saveDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  services = await createAppServices({
    workspace,
    keyValue,
    layerSource: createLayerSource(),
    environment: {
      role: reader ? "reader" : "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: null,
    },
  });
  router = createAppRouter(
    workspace,
    createMemoryHistory({ initialEntries: [path] }),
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
}
async function until(condition: () => boolean, what: string) {
  for (let i = 0; i < 400 && !condition(); i++)
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  if (!condition())
    throw new Error(`timed out waiting for ${what}: ${container.textContent}`);
}
const all = (selector: string) => [
  ...container.querySelectorAll<HTMLElement>(selector),
];
const texts = (selector: string) =>
  all(selector).map((e) => e.textContent ?? "");
const button = (name: string, within = "") =>
  all(`${within} button, ${within} a`).find(
    (b) => b.textContent === name || b.getAttribute("aria-label") === name,
  );
async function press(name: string, within?: string) {
  await until(() => button(name, within) !== undefined, name);
  await act(async () => button(name, within)?.click());
}
const rows = () => texts(".history-row-title");
async function choose(at: number) {
  await until(() => rows().length > at, `row ${at}`);
  await act(async () => all(".history-row")[at]?.click());
  await until(() => all(".history-text").length > 0, "the text");
}
const stored = async (id = SCENE) =>
  (
    (await storage.documents.load(id))._unsafeUnwrap()
      .content as StoredDocument["content"][]
  ).map(blockText);

test("lists who did what, and shows the text of a change with it marked", async () => {
  await open(`/history/${SCENE}`);
  await until(() => rows().length > 0, "the list");
  expect(texts(".history-sheet h1")).toEqual([
    `History of ${story.scenes.find((s) => s.documentId === SCENE)?.title}`,
  ]);
  expect(texts(".history-row-who")[0]).toStartWith("Story agent · ");
  expect(texts(".history-row-who")[1]).toStartWith("You · ");
  const log = (await storage.history.log())._unsafeUnwrap().length;
  await choose(0);
  expect(texts(".history-block > .history-label")).toEqual([
    "Changed",
    "Removed",
    "Added",
  ]);
  expect(texts(".history-block del")).toEqual(["calm", "Mara waited."]);
  expect(texts(".history-block ins")).toEqual(["wild", "A boat came."]);
  // It is what the document says now, so there is nothing to restore.
  expect(button("Restore this text")).toBeUndefined();
  expect(texts(".history-moment")[0]).toContain("The document says this now.");
  expect((await storage.history.log())._unsafeUnwrap()).toHaveLength(log);
});

test("restores the text with the document open beside it, and takes that back", async () => {
  await open(`/doc/${SCENE}`);
  await until(() => services.workspace.session(SCENE) !== undefined, "it");
  const editor = services.workspace.session(SCENE)?.editor;
  const shown = () => editor?.children.map((b) => blockText(b as never));
  await act(async () => {
    editor?.tf.select({ path: [1, 0], offset: 12 });
    editor?.tf.insertText(" Unsaved.");
  });
  await press("History", ".document-toolbar");
  await chooseMenuItem("The whole text");
  await until(() => rows()[0] === "Typing", "the unsaved words in the list");
  await choose(2);
  await press("Restore this text");
  await until(() => rows()[0] === "Restored an earlier text", "the restore");
  expect(await stored()).toEqual(["The sea was calm.", "Mara waited."]);
  expect(shown()).toEqual(["The sea was calm.", "Mara waited."]);
  await until(
    () => texts(".history-moment-title")[0] === "Restored an earlier text",
    "the restore to be the one shown",
  );
  await press("Undo", ".history-moment");
  await until(() => rows()[0] === "Undid a change", "the undo");
  expect(await stored()).toEqual([
    "The sea was wild.",
    "A boat came. Unsaved.",
  ]);
  expect(shown()).toEqual(await stored());
  await press("Redo", ".history-moment");
  await until(() => rows()[0] === "Brought back an undone change", "the redo");
  expect(shown()).toEqual(["The sea was calm.", "Mara waited."]);
});

test("puts one removed paragraph back and leaves the rest", async () => {
  await open(`/history/${SCENE}`);
  await choose(0);
  await press("More for the paragraph “Mara waited.”");
  await press("Put back this removed paragraph");
  await until(() => rows().length === 4, "the change");
  expect(await stored()).toEqual([
    "The sea was wild.",
    "Mara waited.",
    "A boat came.",
  ]);
  expect(rows()[0]).toBe("Put back an older text");
});

test("a paragraph shows its earlier wordings, from the caret", async () => {
  await open(`/doc/${SCENE}`);
  await until(() => services.workspace.session(SCENE) !== undefined, "it");
  // With no caret there is no paragraph to show.
  await press("History", ".document-toolbar");
  expect(
    [...document.querySelectorAll<HTMLButtonElement>(".menu button")].map(
      (item) => [
        item.textContent,
        item.getAttribute("aria-disabled") === "true",
      ],
    ),
  ).toEqual([
    ["The whole text", false],
    ["The paragraph at the caret", true],
  ]);
  await chooseMenuItem("The whole text");
  await until(() => rows().length > 0, "the whole text's history");
  await act(() => router.navigate({ to: `/doc/${SCENE}` }));
  const editor = services.workspace.session(SCENE)?.editor;
  await act(async () => editor?.tf.select({ path: [0, 0], offset: 3 }));
  await press("History", ".document-toolbar");
  await chooseMenuItem("The paragraph at the caret");
  await until(() => all(".history-wordings li").length === 2, "the wordings");
  expect(router.state.location.search).toEqual({ block: "a" });
  expect(texts(".history-wordings .history-prose")).toEqual([
    "The sea was calmwild.",
    "The sea was calm.",
  ]);
  await press("Put back", ".history-wordings li:last-child");
  const last = all(".history-wordings li:last-child button")[0];
  await act(async () => last?.click());
  await until(() => all(".history-wordings li").length === 3, "the change");
  expect((await stored())[0]).toBe("The sea was calm.");
  expect(blockText(editor?.children[0] as never)).toBe("The sea was calm.");
  await press("Undo", ".history-wordings");
  await until(() => all(".history-wordings li").length === 4, "the undo");
  expect((await stored())[0]).toBe("The sea was wild.");
});

test("a renamed scene's history never shows the title its document was made with", async () => {
  const scene = story.scenes.find((s) => s.documentId === SCENE);
  const rename = async (title: string) =>
    (
      await saveStory(
        storage,
        {
          ...story,
          scenes: story.scenes.map((s) =>
            s.id === scene?.id ? { ...s, title } : s,
          ),
        },
        2000,
      )
    )._unsafeUnwrap();
  await rename("The Landing");
  // `beforeEach` changed the document's own title from "Arrival" to `SCENE`.
  await open(`/history/${SCENE}`);
  await until(() => rows().length === 3, "the list");
  const leftover = () =>
    [SCENE, "title now"].filter((title) =>
      container.querySelector(".history-sheet")?.textContent?.includes(title),
    );
  expect(leftover()).toEqual([]);
  for (const at of [0, 1, 2]) {
    await choose(at);
    expect(texts(".history-text-title")).toEqual([]);
    expect(leftover()).toEqual([]);
  }
  // In Trash the scene still has its name, and its document that title.
  await act(async () => {
    await services.trash.remove({ kind: "scene", id: scene?.id ?? "" }, "it");
  });
  await until(
    () => texts(".history-lede")[0]?.includes("in Trash") === true,
    "Trash",
  );
  expect(texts(".history-sheet h1")).toEqual(["History of The Landing"]);
  expect(texts(".history-text-title")).toEqual([]);
  expect(leftover()).toEqual([]);
});

test("a draft's own title is part of its older texts", async () => {
  await save([p("x", "Words.")], WRITER, "loose");
  (
    await storage.documents.save(
      {
        id: "loose",
        title: "Renamed",
        content: [p("x", "Words.")],
        updatedAt: 1,
      },
      WRITER,
    )
  )._unsafeUnwrap();
  await open("/history/loose");
  await until(() => rows().length === 2, "the list");
  expect(texts(".history-row-detail").join()).toContain("title now “Renamed”");
  await choose(1);
  expect(texts(".history-text-title")).toEqual(["loose"]);
});

test("Trash leads to the history of what is in it, and of what is deleted", async () => {
  await save([p("x", "Lost words.")], WRITER, "loose");
  (await storage.documents.delete("loose", { who: "app" }))._unsafeUnwrap();
  await open("/trash");
  await act(async () => {
    const scene = story.scenes.find((s) => s.documentId === SCENE);
    await services.trash.remove({ kind: "scene", id: scene?.id ?? "" }, "it");
  });
  await until(() => all(".trash-history a").length === 2, "both");
  await act(async () => all(".trash-history a")[0]?.click());
  await choose(1);
  expect(texts(".history-lede")[0]).toContain("This is in Trash.");
  expect(button("Restore this text")).toBeUndefined();
  expect(button("Copy this text")).toBeDefined();

  await act(async () => router.navigate({ to: "/trash" }));
  await until(() => all(".trash-deleted a").length === 1, "the deleted one");
  await act(async () => all(".trash-deleted a")[0]?.click());
  await until(() => rows()[0] === "Deleted", "its history");
  await choose(0);
  expect(texts(".history-text .history-prose")).toEqual(["Lost words."]);
  expect(texts(".history-lede")[0]).toContain("This was deleted.");
});

test("a read-only tab shows history and offers no change", async () => {
  await open(`/doc/${SCENE}`, true);
  await press("History", ".document-toolbar");
  await chooseMenuItem("The whole text");
  await choose(1);
  expect(button("Restore this text")).toBeUndefined();
  await press("More for the paragraph “The sea was calm.”");
  expect(button("Earlier wordings")).toBeDefined();
  expect(button("Put back this paragraph as it was")).toBeUndefined();
});

test("the Scratchpad has a history too", async () => {
  await open("/scratchpad");
  const { scratchpad } = services;
  await until(() => scratchpad.state.get().editor !== null, "the editor");
  const { editor } = scratchpad.state.get();
  const type = (text: string) => act(async () => editor?.tf.insertText(text));
  await act(async () => editor?.tf.select({ path: [0, 0], offset: 0 }));
  await type("An idea");
  await until(() => scratchpad.state.get().session !== null, "its document");
  await type(", and a worse one");
  await press("History", ".scratchpad .page-head");
  await chooseMenuItem("The whole text");
  await until(() => rows().length === 2, "its history");
  expect(texts(".history-sheet h1")).toEqual(["History of World Scratchpad"]);
  expect(rows()).toEqual(["Typing", "Created"]);
  await choose(1);
  await press("Restore this text");
  await until(() => rows().length === 3, "the restore");
  expect(await stored(SCRATCHPAD_ID)).toEqual(["An idea"]);
  expect(editor?.children.map((b) => blockText(b as never))).toEqual([
    "An idea",
  ]);
});
