/**
 * The line under an agent's turn that says what it changed, against a stub
 * model: Show, Undo, Redo, what stayed, a reload and a read-only tab. And the
 * marks on the prose it wrote.
 */
import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { runOrigin } from "~/agent/runner";
import {
  failure,
  type StubCall,
  startStubLlm,
  streamed,
  streamedToolCalls,
} from "~/agent/stub-llm";
import type { BackendProfile } from "~/llm/types";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter, StoredDocument } from "~/storage/types";
import type { StoryCommand } from "~/story/commands";
import documentsFile from "~/story/fixtures/lighthouse.documents.json";
import { loadStory, saveStory } from "~/story/store";
import { parseStory, type Story } from "~/story/story";
import { listTopics } from "~/talk/records";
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

const fixture: Story = parseStory(
  await Bun.file(
    new URL("../story/fixtures/lighthouse.story.json", import.meta.url),
  ).text(),
)._unsafeUnwrap();
const documents: StoredDocument[] = documentsFile;

const stub = startStubLlm();
afterAll(() => stub.stop());
const PROFILE: BackendProfile = {
  name: "stub",
  label: "Planner",
  kind: "generic",
  baseUrl: stub.url,
  model: "reasoner",
  sampler: {},
};

let root: Root | undefined;
let container: HTMLElement;
let storage: StorageAdapter;
let services: AppServices;

beforeEach(async () => {
  stub.reset();
  storage = createMemoryStorage();
  (await saveStory(storage, fixture, 1000))._unsafeUnwrap();
  (
    await storage.batch(
      documents.map((record) => ({ kind: "saveDocument" as const, record })),
    )
  )._unsafeUnwrap();
});
const unmount = () => {
  act(() => root?.unmount());
  root = undefined;
  container?.remove();
};
afterEach(unmount);

/** Opens the world at `path`, as a page load does. */
async function open(path: string, reader = false) {
  if (root) unmount();
  const data = new Map([
    ["worldcrafter:w1:backend-profile", JSON.stringify(PROFILE)],
  ]);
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
  const router = createAppRouter(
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
const texts = (selector: string) =>
  [...container.querySelectorAll(selector)].map((e) => e.textContent ?? "");
/** What it says it changed: read out only, while the list shows as much. */
const line = () => texts(".run-change-head > [id]")[0] ?? "";
/** What it says of that at a glance. */
const count = () => texts(".run-change-count")[0] ?? "";
/** The things it touched, by name, and what became of each. */
const things = () =>
  [...container.querySelectorAll(".changed-things li")].map((row) =>
    [".changed-name", ".changed-did"].map(
      (part) => row.querySelector(part)?.textContent ?? "",
    ),
  );
const button = (label: string) =>
  [
    ...container.querySelectorAll<HTMLButtonElement>(
      ".run-change .text-action",
    ),
  ].find((b) => b.textContent === label);
const buttons = () => texts(".run-change .text-action");
async function press(label: string) {
  const found = button(label);
  if (!found) throw new Error(`no ${label} in ${buttons().join()}`);
  await act(async () => found.click());
}
const story = async () => (await loadStory(storage))._unsafeUnwrap();
const mara = async () => (await story()).actors.find((a) => a.id === "mara");
const edit = async (command: StoryCommand) => {
  await act(async () => {
    (await services.bible.execute(command))._unsafeUnwrap();
  });
};

/** Starts a topic whose turn makes `calls`; resolves with its path. */
async function ask(...calls: StubCall[]) {
  if (!root) await open("/");
  if (calls.length > 0) stub.script(streamedToolCalls(...calls));
  stub.script(streamed(["Done."]));
  await act(async () => {
    const id = services.talk.draft({ kind: "world" });
    await services.talk.start(id, "Changes", "Please change it.");
  });
  const [topic] = (await listTopics(storage))._unsafeUnwrap();
  const path = `/topic/${topic?.id}`;
  await open(path);
  await until(() => texts(".turn-reply").length > 0, "the turn");
  return { path, session: topic?.session as string };
}

const RENAME = {
  name: "write",
  args: {
    actors: [{ ref: "actor:mara", name: "Marah", notes: "Keeper now." }],
  },
};
const RETITLE = {
  name: "write",
  args: { scenes: [{ ref: "scene:arrival", title: "Landfall" }] },
};

test("a turn that changed something says what, shows it, and takes it back", async () => {
  const before = await story();
  const { path } = await ask(RENAME, RETITLE);
  await until(() => line() !== "", "the line");
  expect(line()).toBe("Changed 1 article and 1 scene.");
  expect(things()).toEqual([
    ["1.1 Landfall", "Changed"],
    ["Marah", "Changed"],
  ]);
  expect(buttons()).toEqual(["See changes", "Undo"]);

  expect(count()).toBe("2 changes");

  await press("See changes");
  // Each with what it said, in place of the names alone.
  expect(things()).toEqual([]);
  const records = texts(".run-change-records > li");
  expect(records).toHaveLength(2);
  const article = records.find((r) => r.startsWith("Marah"));
  expect(article).toContain("Person");
  expect(article).toMatch(/Name.*Before.*Mara.*After.*Marah/);
  expect(article).toMatch(/Notes.*After.*Keeper now\./);
  expect(records.find((r) => r.startsWith("1.1 Landfall"))).toMatch(
    /Title.*Before.*Arrival.*After.*Landfall/,
  );
  await press("Hide changes");
  expect(texts(".run-change-records")).toEqual([]);
  expect(things()).toHaveLength(2);

  await press("Undo");
  await until(() => buttons().includes("Redo"), "the undo");
  expect(line()).toBe("Undid the changes to 1 article and 1 scene.");
  expect(count()).toBe("2 changes, undone");
  expect(await story()).toEqual(before);
  // What the app shows is read again.
  const { bible } = services;
  await until(() => {
    const state = bible.state.get();
    return (
      state.kind === "ready" &&
      state.story.actors.some(({ name }) => name === "Mara")
    );
  }, "the bible");

  // It is all there after a reload.
  await open(path);
  await until(() => buttons().includes("Redo"), "the undone line");
  await press("Redo");
  await until(() => buttons().includes("Undo"), "the redo");
  expect((await mara())?.name).toBe("Marah");
  await press("Undo");
  await until(() => buttons().includes("Redo"), "a second undo");
  expect(await story()).toEqual(before);
});

test("a turn that changed nothing says nothing", async () => {
  await ask({ name: "read", args: { refs: ["actor:mara"] } });
  await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
  expect(texts(".run-change")).toEqual([]);
});

test("says what stayed and why, and gives each older text back", async () => {
  const { path } = await ask(RENAME, RETITLE);
  await until(() => line() !== "", "the line");
  await edit({ type: "updateActor", id: "mara", notes: "Keeper, says Ivo." });
  await press("Undo");
  await until(() => buttons().includes("Redo"), "the undo");
  expect((await mara())?.name).toBe("Mara");
  expect((await mara())?.notes).toBe("Keeper, says Ivo.");
  expect(line()).toBe(
    "Undid the changes to 1 article and 1 scene. One part stayed as it is.",
  );
  const older = fixture.actors.find((a) => a.id === "mara")?.notes as string;
  const stays = () => texts(".run-change-stays > li");
  expect(stays()).toHaveLength(1);
  expect(stays()[0]).toContain("Mara, notes: changed since.");
  expect(stays()[0]).toContain(older);

  let copied = "";
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: async (text: string) => {
        copied = text;
      },
    },
  });
  await press("Copy");
  expect(copied).toBe(older);

  // The offer outlives a reload, and goes once it is taken.
  await open(path);
  await until(() => stays().length === 1, "what stayed");
  await press("Put back");
  await until(() => stays().length === 0, "the older text");
  expect((await mara())?.notes).toBe(older);
  expect(texts(".run-change-note")).toEqual(["The older text is back."]);
  expect(line()).toBe("Undid the changes to 1 article and 1 scene.");
});

test("says so when all of it has changed since", async () => {
  await ask({
    name: "write",
    args: { actors: [{ ref: "actor:mara", name: "Marah" }] },
  });
  await until(() => line() !== "", "the line");
  await edit({ type: "updateActor", id: "mara", name: "Maren" });
  await press("Undo");
  await until(() => texts(".run-change-note")[0] !== "", "the note");
  await until(() => texts(".run-change-stays > li").length === 1, "the stay");
  expect(texts(".run-change-note")).toEqual([
    "Nothing was undone: all of it has changed since.",
  ]);
  expect((await mara())?.name).toBe("Maren");
  expect(buttons()).toEqual(["See changes", "Undo", "Copy", "Put back"]);
});

test("gives the agent's text back when a redo can bring nothing back", async () => {
  await ask({
    name: "write",
    args: { actors: [{ ref: "actor:mara", name: "Marah" }] },
  });
  await until(() => line() !== "", "the line");
  await press("Undo");
  await until(() => buttons().includes("Redo"), "the undo");
  await edit({ type: "updateActor", id: "mara", name: "Maren" });
  await press("Redo");
  await until(
    () => (texts(".run-change-note")[0] ?? "").startsWith("Nothing"),
    "the note",
  );
  expect(texts(".run-change-note")).toEqual([
    "Nothing could be brought back: all of it has changed since.",
  ]);
  const stays = () => texts(".run-change-stays > li");
  expect(stays()).toHaveLength(1);
  expect(stays()[0]).toContain("Maren, name: changed since.");
  expect(texts(".run-change-older")).toEqual(["Marah"]);
  expect(buttons()).toEqual(["See changes", "Redo", "Copy", "Put back"]);
  await press("Put back");
  await until(() => stays().length === 0, "the agent's text");
  expect((await mara())?.name).toBe("Marah");
});

test("gives the first text back when an undo after a redo can undo nothing", async () => {
  await ask({
    name: "write",
    args: { actors: [{ ref: "actor:mara", name: "Marah" }] },
  });
  await until(() => line() !== "", "the line");
  await press("Undo");
  await until(() => buttons().includes("Redo"), "the undo");
  await press("Redo");
  await until(() => buttons().includes("Undo"), "the redo");
  await edit({ type: "updateActor", id: "mara", name: "Maren" });
  await press("Undo");
  await until(
    () => (texts(".run-change-note")[0] ?? "").startsWith("Nothing"),
    "the note",
  );
  expect(texts(".run-change-older")).toEqual(["Mara"]);
  await press("Put back");
  await until(() => texts(".run-change-stays > li").length === 0, "the text");
  expect((await mara())?.name).toBe("Mara");
});

test("puts an older order back without losing what was added", async () => {
  await ask({
    name: "write",
    args: { scenes: [{ ref: "scene:storm-night", after: "start" }] },
  });
  await until(() => line() !== "", "the line");
  const lamp = (await story()).scenes.find(({ id }) => id === "arrival");
  await edit({
    type: "moveScene",
    id: "confession",
    index: 0,
    bookId: lamp?.bookId ?? null,
    chapterId: lamp?.chapterId ?? null,
  });
  await edit({ type: "addScene", id: "new", title: "New", summary: "" });
  await press("Undo");
  const stays = () => texts(".run-change-stays > li");
  await until(() => stays().length === 1, "what stayed");
  expect(stays()[0]).toContain("The story, scene order: changed since.");
  await press("Put back");
  await until(() => stays().length === 0, "the older order");
  expect(texts(".run-change-note")).toEqual(["The older order is back."]);
  expect((await story()).scenes.map(({ id }) => id)).toEqual([
    "arrival",
    "storm-night",
    "confession",
    "new",
  ]);
});

test("a read-only tab shows what changed and offers no Undo", async () => {
  const { path } = await ask(RENAME);
  await until(() => line() !== "", "the line");
  await edit({ type: "updateActor", id: "mara", notes: "Mine." });
  await press("Undo");
  await until(() => buttons().includes("Redo"), "the undo");
  await open(path, true);
  await until(() => line() !== "", "the line");
  expect(buttons()).toEqual(["See changes", "Copy"]);
  await press("See changes");
  expect(texts(".run-change-records > li")).toHaveLength(1);
});

test("what a stopped turn did can be undone", async () => {
  await open("/");
  stub.script(streamedToolCalls(RENAME), failure(400, "bad request"));
  await act(async () => {
    const id = services.talk.draft({ kind: "world" });
    await services.talk.start(id, "Changes", "Please change it.");
  });
  const [topic] = (await listTopics(storage))._unsafeUnwrap();
  await open(`/topic/${topic?.id}`);
  await until(() => line() !== "", "the line");
  expect(texts(".turn-stopped")).toHaveLength(1);
  await press("Undo");
  await until(() => buttons().includes("Redo"), "the undo");
  expect((await mara())?.name).toBe("Mara");
});

test("a turn that stops again for the same reason shows what the second try did", async () => {
  await open("/");
  stub.script(failure(503, "overloaded"));
  let id = "";
  await act(async () => {
    id = services.talk.draft({ kind: "world" });
    await services.talk.start(id, "Changes", "Please change it.");
    services.coAuthor.show(id);
  });
  await until(() => texts(".turn-stopped").length > 0, "the stop");
  expect(line()).toBe("");
  stub.script(streamedToolCalls(RENAME), failure(503, "overloaded"));
  await act(() => services.talk.resume(id));
  await until(() => line() !== "", "the line");
  expect(things()).toEqual([["Marah", "Changed"]]);
});

test("undoes prose in an open scene, or says why it can't", async () => {
  const { path, session } = await ask(RENAME);
  const scene = documents.find((d) => d.id === "doc-arrival") as StoredDocument;
  const [first, ...rest] = scene.content as { id: string }[];
  const content = [
    { ...first, children: [{ text: "The agent's first line." }] },
    ...rest,
  ];
  (
    await storage.documents.save(
      // A scene is named by its record, whatever its document was called.
      { ...scene, title: "Leftover", content, updatedAt: 2 },
      runOrigin(session, 1),
    )
  )._unsafeUnwrap();
  await open(path);
  await until(() => line() !== "", "the line");
  expect(line()).toBe("Changed 1 article and 1 scene.");
  const held = services.workspace.hold(scene.id);
  const opened = (await held.session)._unsafeUnwrap();
  const shown = () => JSON.stringify(opened.editor.children);

  const ended = opened.generating({
    segmentId: "s",
    replaces: null,
    origin: { who: "generation" },
  });
  await press("Undo");
  await until(() => texts(".run-change-problem").length > 0, "the refusal");
  expect(texts(".run-change-problem")[0]).toBe(
    "Text is being written in “Arrival”. Stop it or let it finish, then try again.",
  );
  expect((await mara())?.name).toBe("Marah");
  expect(shown()).toContain("The agent's first line.");
  ended();

  await press("Undo");
  await until(() => buttons().includes("Redo"), "the undo");
  expect(shown()).not.toContain("The agent's first line.");
  expect((await mara())?.name).toBe("Mara");
  await held.release();
});

test("won't take away an article with unsaved words about it", async () => {
  await ask({
    name: "write",
    args: { actors: [{ ref: "actor:tam", name: "Tam", kind: "person" }] },
  });
  await until(() => line() !== "", "the line");
  expect(line()).toBe("Changed 1 article.");
  const subject = { kind: "actor", id: "tam" } as const;
  await act(async () => {
    services.articles.summary(subject).type("A sailor.");
  });
  await press("Undo");
  await until(() => texts(".run-change-problem").length > 0, "the refusal");
  expect(texts(".run-change-problem")[0]).toBe(
    "“Tam” has unsaved changes. Save or discard them first.",
  );
  // A name typed over in the sidebar is as unsaved.
  const rename = services.objects.renames.of("actor:tam");
  await act(async () => {
    services.articles.summary(subject).discard();
    rename.type("Tamsin");
  });
  await press("Undo");
  await until(() => line() !== "", "the line");
  expect(texts(".run-change-problem")[0]).toContain("“Tam” has unsaved");
  expect((await story()).actors.some(({ id }) => id === "tam")).toBe(true);
});

const PROSE_ASKED = "Please make the arrival colder.";
const COLDER = "Ivo rowed in at dusk, past the ice.";
const LAST = "Nobody spoke.";
const readScene = { name: "read", args: { refs: ["scene:arrival"] } };
const editScene = {
  name: "editProse",
  args: {
    ref: "scene:arrival",
    request: "make the arrival colder",
    replace: [{ block: "b_arr1", text: COLDER }],
    insert: [{ after: "b_arr2", text: LAST }],
  },
};
const marks = () => [
  ...container.querySelectorAll<HTMLButtonElement>(".agent-mark-button"),
];
const markNames = () => marks().map((mark) => mark.getAttribute("aria-label"));
const inCard = (label: string) =>
  [
    ...container.querySelectorAll<HTMLButtonElement>(".agent-mark-card button"),
  ].find((b) => b.textContent === label);
const click = (element: HTMLElement | undefined) =>
  act(async () => {
    if (!element) throw new Error(`nothing to press: ${container.innerHTML}`);
    element.click();
  });

/** Has the agent edit the arrival scene while it is open. */
async function askForProse() {
  await open("/doc/doc-arrival");
  await until(() => texts(".prose").join().includes("barrel"), "the scene");
  stub.script(streamedToolCalls(readScene));
  stub.script(streamedToolCalls(editScene));
  stub.script(streamed(["Done."]));
  await act(async () => {
    const id = services.talk.draft({ kind: "world" });
    await services.talk.start(id, "Colder", PROSE_ASKED);
  });
  await until(() => marks().length === 2, "the marks");
  const [topic] = (await listTopics(storage))._unsafeUnwrap();
  return `/topic/${topic?.id}`;
}
const prose = () => texts(".prose").join("\n");

test("prose a turn wrote shows in the open scene, marked, and Undo takes both back", async () => {
  const before = (await storage.documents.load("doc-arrival"))._unsafeUnwrap()
    .content;
  const topic = await askForProse();
  expect(prose()).toContain(COLDER);
  expect(prose()).toContain(LAST);
  expect(container.querySelector("[data-ai-segment]")).toBeNull();
  expect(markNames()).toEqual([
    "Agent’s edit: Ivo rowed in at dusk, past…",
    "Agent’s edit: Nobody spoke.",
  ]);

  await open(topic);
  await until(() => line() !== "", "the line");
  expect(line()).toBe("Changed 1 scene.");
  await press("See changes");
  expect(texts(".run-change-records").join()).toContain(LAST);
  await press("Undo");
  await until(() => buttons().includes("Redo"), "the undo");
  expect(
    (await storage.documents.load("doc-arrival"))._unsafeUnwrap().content,
  ).toEqual(before);

  await open("/doc/doc-arrival");
  await until(() => prose().includes("barrel"), "the scene");
  await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
  expect(marks()).toEqual([]);
});

test("a mark says what was asked and opens it, and stays dismissed", async () => {
  await askForProse();
  await click(marks()[0]);
  await until(() => texts(".agent-mark-said").length === 1, "the request");
  expect(texts(".agent-mark-said")).toEqual([PROSE_ASKED]);
  expect(texts(".agent-mark-card")[0]).toContain("“Colder”");
  await click(inCard("Dismiss"));
  await until(() => marks().length === 1, "the first to go");
  expect(texts(".agent-mark-card")).toEqual([]);
  expect(document.activeElement).toBe(marks()[0] as Element);

  await open("/doc/doc-arrival");
  await until(() => marks().length > 0, "the other");
  expect(markNames()).toEqual(["Agent’s edit: Nobody spoke."]);

  // A reader sees why, and can't dismiss it.
  await open("/doc/doc-arrival", true);
  await until(() => marks().length > 0, "the reader's");
  await click(marks()[0]);
  await until(() => inCard("Open the request") !== undefined, "the card");
  expect(inCard("Dismiss")).toBeUndefined();
  await click(inCard("Open the request"));
  await until(() => texts(".turn-reply").length > 0, "the turn");
  expect(container.textContent).toContain(PROSE_ASKED);
});

test("the marks of one request can go together", async () => {
  await askForProse();
  await click(marks()[1]);
  await until(() => inCard("Dismiss all 2 here") !== undefined, "the card");
  await click(inCard("Dismiss all 2 here"));
  await until(() => marks().length === 0, "both to go");
  expect(prose()).toContain(COLDER);
});

test("History leads from an agent's wording to its turn and conversation", async () => {
  const { path, session } = await ask(RENAME);
  const scene = (await storage.documents.load("doc-arrival"))._unsafeUnwrap();
  (
    await storage.documents.save(
      {
        ...scene,
        content: [{ type: "p", id: "new", children: [{ text: "Its words." }] }],
      },
      runOrigin(session, 1),
    )
  )._unsafeUnwrap();
  await open("/history/doc-arrival?block=new");
  const inPage = (name: string) =>
    [
      ...container.querySelectorAll<HTMLElement>(
        ".history-sheet button, .history-sheet a",
      ),
    ].find((b) => b.textContent === name);
  await until(() => inPage("Request") !== undefined, "the wording");
  await act(async () => inPage("Request")?.click());
  await until(
    () => texts(".history-request")[0]?.includes("Changed actor:mara") === true,
    "the turn",
  );
  // Escape puts it away from anywhere in it, back to what opened it.
  await act(async () => {
    container
      .querySelector(".history-request .request-slip-close")
      ?.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
  });
  expect(texts(".history-request")).toEqual([]);
  expect(document.activeElement).toBe(inPage("Request") as Element);
  await open("/history/doc-arrival");
  await until(() => texts(".history-row").length > 0, "the list");
  await act(async () =>
    container.querySelector<HTMLElement>(".history-row")?.click(),
  );
  await until(() => inPage("Conversation") !== undefined, "the conversation");
  await act(async () => inPage("Conversation")?.click());
  expect(`/topic/${services.coAuthor.state.get().showing}`).toBe(path);
});

test("one Undo takes back a turn of many records and prose, and keeps what the writer wrote since", async () => {
  const before = await story();
  const proseOf = async (id: string) =>
    (await storage.documents.load(id))._unsafeUnwrap().content;
  const oldArrival = JSON.stringify(await proseOf("doc-arrival"));
  await open("/doc/doc-arrival");
  await until(() => texts(".prose").join().includes("barrel"), "the scene");
  const crew = Array.from({ length: 30 }, (_, i) => ({
    ref: `actor:crew-${i}`,
    name: `Deckhand ${i}`,
    kind: "person",
  }));
  stub.script(
    streamedToolCalls(readScene, {
      name: "read",
      args: { refs: ["scene:confession"] },
    }),
    streamedToolCalls(
      { name: "write", args: { actors: crew } },
      {
        name: "write",
        args: {
          actors: [
            { ref: "actor:mara", name: "Marah", notes: "Keeper now." },
            { ref: "actor:ivo", name: "Ivor" },
          ],
          scenes: [
            { ref: "scene:arrival", title: "Landfall" },
            { ref: "scene:storm-night", title: "Dark water" },
          ],
        },
      },
      editScene,
      {
        name: "editProse",
        args: {
          ref: "scene:confession",
          request: "make it colder",
          replace: [{ block: "b_conf1", text: "Ivo said nothing at all." }],
        },
      },
      { name: "remove", args: { refs: ["object:lamp"] } },
    ),
    streamed(["Done."]),
  );
  await act(async () => {
    services.coAuthor.begin();
    await services.coAuthor.say(
      services.coAuthor.state.get().fresh,
      "Crew the ship and make the arrival colder. In Confession, make it colder.",
    );
  });
  await until(() => buttons().includes("Undo"), "the turn");
  expect((await story()).actors).toHaveLength(before.actors.length + 30);
  expect((await story()).trash).toHaveLength(1);
  expect(things().slice(0, 3)).toEqual([
    ["1.1 Landfall", "Changed"],
    ["1.2 Dark water", "Changed"],
    ["1.1 Confession", "Changed"],
  ]);

  // The writer goes on: names, an article of the turn's, and prose, in its
  // words and in their own.
  await edit({ type: "updateActor", id: "mara", notes: "Mine now." });
  await edit({ type: "updateScene", id: "storm-night", title: "My storm" });
  await edit({ type: "updateActor", id: "crew-7", notes: "Ivo's cousin." });
  const held = services.workspace.hold("doc-arrival");
  const { editor } = (await held.session)._unsafeUnwrap();
  await act(async () => {
    const at = editor.children.findIndex((block) => block.id === "b_arr3");
    editor.tf.insertText(" She had my face.", {
      at: editor.api.end([at]) as never,
    });
    const its = editor.children.findIndex((block) => block.id === "b_arr1");
    editor.tf.insertText(" I counted the oars.", {
      at: editor.api.end([its]) as never,
    });
    await services.workspace.flushAll();
  });

  await press("Undo");
  await until(() => buttons().includes("Redo"), "the undo");
  const after = await story();
  const named = new Map(after.actors.map((a) => [a.id, a]));
  expect(named.get("mara")).toMatchObject({ name: "Mara", notes: "Mine now." });
  expect(named.get("ivo")?.name).toBe("Ivo");
  expect(after.objects).toEqual(before.objects);
  expect(after.trash ?? []).toEqual([]);
  expect(after.scenes.map(({ id, title }) => [id, title])).toEqual([
    ["arrival", "Arrival"],
    ["storm-night", "My storm"],
    ["confession", "Confession"],
  ]);
  // Of the thirty, only the one the writer wrote about is still there.
  expect(
    after.actors.filter(({ id }) => id.startsWith("crew-")).map((a) => a.id),
  ).toEqual(["crew-7"]);
  expect(named.get("crew-7")?.notes).toBe("Ivo's cousin.");
  const page = texts(".prose").join("\n");
  expect(page).toContain("She had my face.");
  expect(page).toContain("I counted the oars.");
  expect(page).not.toContain(LAST);
  expect(page).toContain("One barrel left.");
  expect(oldArrival).not.toContain("my face");
  expect(JSON.stringify(await proseOf("doc-confession"))).toContain(
    "I owe them a ship",
  );
  // And it says what it left.
  expect(line()).toContain("stayed");
  await held.release();
});

test("a thing a turn changed opens beside the conversation, which stays", async () => {
  const { path } = await ask(RENAME, RETITLE);
  await until(() => things().length === 2, "what it changed");
  const { coAuthor, workspace } = services;
  const showing = coAuthor.state.get();
  const thing = (name: string) =>
    [...container.querySelectorAll<HTMLElement>(".changed-things button")].find(
      (a) => a.querySelector(".changed-name")?.textContent === name,
    );
  await click(thing("Marah"));
  expect(workspace.tabs.get().active).toBe("sheet:world/actor:mara");
  await click(thing("1.1 Landfall"));
  expect(workspace.tabs.get().active).toBe("doc-arrival");
  expect(coAuthor.state.get()).toEqual(showing);
  expect(`/topic/${showing.showing}`).toBe(path);
  expect(things()).toHaveLength(2);
});
