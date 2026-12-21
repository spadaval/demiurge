/**
 * Talk anchored where the writer is, in the running app against a stub
 * OpenAI-compatible server: "Talk" in a scene's head row and "Talk about
 * selection" in its prose, "Talk about this record" on a record's detail,
 * each opening a topic in that scope whose turns carry the target's context
 * packet; and the open topics shown back on the scene (Talk notes on the
 * Notes layer) and on the record.
 */

import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync, ResultAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { startStubLlm, streamed } from "~/agent/stub-llm";
import type { BackendProfile } from "~/llm/types";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter, StoredDocument } from "~/storage/types";
import documentsFile from "~/story/fixtures/lighthouse.documents.json";
import { saveStory } from "~/story/store";
import { parseStory, type Story } from "~/story/story";
import { listTopics, type TopicScope } from "~/talk/records";
import { createTalk } from "~/talk/talk";
import { createStorageConnection } from "~/workspace/connection";
import type { KeyValueStore } from "~/workspace/tabs";
import { createWorkspace, type Workspace } from "~/workspace/workspace";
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
  sampler: { temperature: 0.3 },
};

let root: Root | undefined;
let container: HTMLElement | undefined;
let storage: StorageAdapter;
let workspace: Workspace;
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

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

const keyValueStore = (): KeyValueStore => {
  const data = new Map([
    ["worldcrafter:w1:backend-profile", JSON.stringify(PROFILE)],
  ]);
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
};

async function render(
  path: string,
  readOnly = false,
  keyValue = keyValueStore(),
) {
  workspace = createWorkspace({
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
    readOnly,
    saveDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  services = await createAppServices({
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
  await settle();
  return router;
}

const query = <E extends Element = HTMLElement>(selector: string) =>
  container?.querySelector<E>(selector) ?? null;
const queryAll = (selector: string) => [
  ...(container?.querySelectorAll<HTMLElement>(selector) ?? []),
];
const text = (selector: string) => query(selector)?.textContent ?? "";

async function settle() {
  await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
}

async function until(condition: () => boolean, what = "condition") {
  for (let i = 0; i < 400 && !condition(); i++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  }
  if (!condition()) throw new Error(`timed out waiting for ${what}`);
}

const click = async (element: Element | null) => {
  if (!element) throw new Error("nothing to click");
  await act(async () => (element as HTMLElement).click());
};

/** The button or link whose text is `label`, inside `scope`. */
const control = (label: string, scope = ""): HTMLElement | null =>
  [
    ...(container?.querySelectorAll<HTMLElement>(
      `${scope} button, ${scope} a`,
    ) ?? []),
  ].find((b) => b.textContent === label) ?? null;

async function type(
  field: HTMLTextAreaElement | HTMLInputElement | null,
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

/** Names the open topic sheet, says `message`, and waits for the answer. */
async function startTopic(title: string, message: string) {
  await until(() => query(".topic-sheet") !== null, "the topic sheet");
  await type(query<HTMLTextAreaElement>(".composer textarea"), message);
  stub.script(streamed(["Noted."]));
  await click(control("Send", ".composer"));
  await until(
    () =>
      queryAll(".turns > .turn-entry > .turn").length === 2 &&
      !query(".turn[aria-busy]"),
    "the model's turn",
  );
  await act(() =>
    services.talk.rename(services.talk.topics.get()[0]?.id ?? "", title),
  );
}

type Message = { role: string; content: string };

/** The system prompt and the writer's message (with its packet) last sent. */
function lastRequest() {
  const messages = stub.received.at(-1)?.messages as Message[] | undefined;
  return {
    system: messages?.find((m) => m.role === "system")?.content ?? "",
    user: messages?.filter((m) => m.role === "user").at(-1)?.content ?? "",
  };
}

async function storedScopes(): Promise<TopicScope[]> {
  return (await listTopics(storage))._unsafeUnwrap().map((t) => t.scope);
}

/** Opens the scene's prose and waits for its talk action. */
async function openScene(documentId = "doc-storm-night") {
  const router = await render(`/doc/${documentId}`);
  await until(() => query(".talk-action") !== null, "the scene's Talk action");
  return router;
}

test("a scene sheet talks about its scene, and its topic carries the scene's packet", async () => {
  const router = await openScene();
  await click(query(".talk-action"));
  await until(() => query(".topic-sheet") !== null, "the topic sheet");
  expect(router.state.location.pathname).toBe("/talk");
  expect(text(".topic-scope")).toBe("Scene · 2 The night the light failed");
  expect(text(".composer-sees")).toContain("what it touches");
  const drafted = router.state.location.pathname;

  // The same action again, before anything is sent, comes back to that draft.
  await act(() =>
    router.navigate({
      to: "/doc/$documentId",
      params: { documentId: "doc-storm-night" },
    }),
  );
  await until(() => query(".talk-action") !== null, "the scene again");
  await click(query(".talk-action"));
  await until(() => query(".topic-sheet") !== null, "the topic sheet again");
  expect(router.state.location.pathname).toBe(drafted);
  expect(services.talk.drafts.get().size).toBe(1);

  await startTopic("Is the storm too early?", "Does this land too soon?");
  expect(await storedScopes()).toEqual([
    { kind: "scene", scene: "storm-night" },
  ]);
  const { system, user } = lastRequest();
  expect(system).toContain(
    "You are a participant on a talk page about Scene 2 The night the light failed",
  );
  // The scene's packet: the record, reader-order --before, and its touches.
  expect(user).toStartWith("# Context: scene:storm-night");
  expect(user).toContain("## What the reader has been told before it");
  expect(user).toContain("## What it touches\n\nscene:storm-night");
  expect(user).toEndWith("# The writer says\n\nDoes this land too soon?");

  // Back on the scene, the open topic is a Talk note on the Notes layer.
  await act(() =>
    router.navigate({
      to: "/doc/$documentId",
      params: { documentId: "doc-storm-night" },
    }),
  );
  await until(() => query('.gloss-note[data-layer="notes"]') !== null, "note");
  const note = query('.gloss-note[data-layer="notes"]');
  expect(note?.querySelector(".gloss-head")?.textContent).toContain("Talk");
  expect(note?.querySelector(".gloss-authority")?.textContent).toBe("yours");
  expect(note?.querySelector(".gloss-body")?.textContent).toBe(
    "Is the storm too early?",
  );
  // Paint only: it shows when Notes is on.
  expect(note?.getAttribute("data-visible")).toBe("false");
  await click(query(".layers-button"));
  await click(query('.layers-popover [data-layer="notes"]'));
  await until(
    () => note?.getAttribute("data-visible") === "true",
    "the note to show",
  );
  const [topic] = (await listTopics(storage))._unsafeUnwrap();
  await click(control("Open", '.gloss-note[data-layer="notes"]'));
  await until(
    () => router.state.location.pathname === `/topic/${topic?.id}`,
    "the topic to open",
  );
});

test("selected words talk about their passage, quoted, and the note sits on them", async () => {
  const router = await openScene();
  const session = workspace.session("doc-storm-night");
  if (!session) throw new Error("no session");
  // "took the shutters", in the scene's first paragraph.
  await act(async () => {
    session.editor.tf.select({
      anchor: { path: [0, 0], offset: 9 },
      focus: { path: [0, 0], offset: 26 },
    });
  });
  await until(
    () => control("Talk about selection", ".talk-selection") !== null,
    "the passage action",
  );
  await click(control("Talk about selection", ".talk-selection"));
  await until(() => query(".topic-sheet") !== null, "the topic sheet");
  expect(text(".topic-scope")).toBe("Passage · 2 The night the light failed");
  expect(text(".topic-head .excerpt")).toBe("took the shutters");

  await startTopic("Which shutters?", "Name them.");
  expect(await storedScopes()).toEqual([
    {
      kind: "passage",
      scene: "storm-night",
      documentId: "doc-storm-night",
      blockId: "b_storm1",
      quote: "took the shutters",
    },
  ]);
  const { system, user } = lastRequest();
  expect(system).toContain("> took the shutters");
  expect(user).toStartWith("# Context: scene:storm-night");
  expect(user).toContain("## What it touches");

  // On the scene, the note is keyed to the quoted words.
  await act(() =>
    router.navigate({
      to: "/doc/$documentId",
      params: { documentId: "doc-storm-night" },
    }),
  );
  await until(() => query(".lm-talk") !== null, "the passage's mark");
  expect(
    queryAll(".lm-talk")
      .map((mark) => mark.textContent)
      .join(""),
  ).toBe("took the shutters");
  const key = query(".lm-key[data-key-layer='notes']");
  expect(key?.textContent?.endsWith("s")).toBe(true);
  expect(
    query('.gloss-note[data-layer="notes"] .gloss-body')?.textContent,
  ).toBe("Which shutters?");
});

/** The storm scene's prose as two paragraphs, the first repeating a word. */
async function echoScene() {
  const storm = documents.find((d) => d.id === "doc-storm-night");
  if (!storm) throw new Error("no storm document");
  (
    await storage.documents.save({
      ...storm,
      content: [
        { type: "p", id: "b_echo1", children: [{ text: "Echo. Echo." }] },
        { type: "p", id: "b_echo2", children: [{ text: "Next it broke." }] },
      ],
    })
  )._unsafeUnwrap();
}

/** Selects from `anchor` to `focus` in the storm scene's editor. */
async function select(
  anchor: { path: number[]; offset: number },
  focus: { path: number[]; offset: number },
) {
  const session = workspace.session("doc-storm-night");
  if (!session) throw new Error("no session");
  await act(async () => {
    session.editor.tf.select({ anchor, focus });
  });
  await until(
    () => control("Talk about selection", ".talk-selection") !== null,
    "the passage action",
  );
}

test("repeated words: the topic is about the occurrence selected", async () => {
  await echoScene();
  const router = await openScene();
  await select({ path: [0, 0], offset: 0 }, { path: [0, 0], offset: 4 });
  await click(control("Talk about selection", ".talk-selection"));
  await until(() => query(".topic-sheet") !== null, "the first topic");
  const first = [...services.talk.drafts.get().keys()][0];

  await act(() =>
    router.navigate({
      to: "/doc/$documentId",
      params: { documentId: "doc-storm-night" },
    }),
  );
  await until(() => query(".talk-action") !== null, "the scene again");
  await select({ path: [0, 0], offset: 6 }, { path: [0, 0], offset: 10 });
  await click(control("Talk about selection", ".talk-selection"));
  await until(
    () => !services.talk.drafts.get().has(first ?? ""),
    "the untouched draft can adopt the second selection",
  );
  expect(services.talk.drafts.get().size).toBe(1);

  await startTopic("The second echo", "Why twice?");
  expect(await storedScopes()).toEqual([
    {
      kind: "passage",
      scene: "storm-night",
      documentId: "doc-storm-night",
      blockId: "b_echo1",
      quote: "Echo",
      occurrence: 1,
    },
  ]);

  // Its note is keyed to the second "Echo", not the first.
  await act(() =>
    router.navigate({
      to: "/doc/$documentId",
      params: { documentId: "doc-storm-night" },
    }),
  );
  await until(() => query(".lm-talk") !== null, "the passage's mark");
  // The paragraph's text with the marked words bracketed.
  const paragraph = query(".prose p")?.cloneNode(true) as HTMLElement | null;
  for (const leaf of paragraph?.querySelectorAll(".lm-talk") ?? []) {
    leaf.textContent = `[${leaf.textContent}]`;
  }
  expect(paragraph?.textContent?.replaceAll("][", "")).toBe("Echo. [Echo].");
});

test("words selected over paragraphs are one passage, quoted whole", async () => {
  await echoScene();
  await openScene();
  await select({ path: [0, 0], offset: 6 }, { path: [1, 0], offset: 7 });
  await click(control("Talk about selection", ".talk-selection"));
  await until(() => query(".topic-sheet") !== null, "the topic sheet");
  expect(text(".topic-head .excerpt")).toBe("Echo.\n\nNext it");

  await startTopic("Over the break", "Does this run on?");
  expect(await storedScopes()).toEqual([
    {
      kind: "passage",
      scene: "storm-night",
      documentId: "doc-storm-night",
      blockId: "b_echo1",
      quote: "Echo.\n\nNext it",
      occurrence: 1,
      through: "b_echo2",
    },
  ]);
  expect(lastRequest().system).toContain("> Echo.\n>\n> Next it");
  expect(query(".topic-stale")).toBeNull();
});

test("a record's detail talks about the record, and lists its open topics", async () => {
  const router = await render("/world?at=drive:keep-light");
  await until(() => query(".record-talk") !== null, "the record's talk");
  expect(query(".record-talk .record-list")).toBeNull();
  await click(control("Talk about this record", ".record-talk"));
  await until(() => query(".topic-sheet") !== null, "the topic sheet");
  expect(text(".topic-scope")).toBe("Drive · Keep the lamp lit");
  expect(text(".composer-sees")).toContain("what it touches");

  await startTopic("Why keep it?", "What does the lamp cost her?");
  expect(await storedScopes()).toEqual([
    { kind: "record", ref: "drive:keep-light" },
  ]);
  // The record's packet: the record, what it touches, the scenes that do.
  const { user } = lastRequest();
  expect(user).toStartWith(
    "# Context: drive:keep-light\n\n## drive:keep-light",
  );
  expect(user).toContain("## What it touches\n\ndrive:keep-light");
  expect(user).toContain("## Scenes that touch it");

  // The record lists it, a reference to its sheet.
  await act(() =>
    router.navigate({ to: "/world", search: { at: "drive:keep-light" } }),
  );
  await until(
    () => query(".record-talk .record-list") !== null,
    "the record's topics",
  );
  const [topic] = (await listTopics(storage))._unsafeUnwrap();
  const link = query(".record-talk .record-list a");
  expect(link?.textContent).toBe("Why keep it?");
  expect(link?.getAttribute("href")).toBe(`/topic/${topic?.id}`);
  // Another topic about it starts afresh.
  await click(control("Talk about this record", ".record-talk"));
  await until(() => query(".composer textarea") !== null, "a new topic");
  expect(router.state.location.pathname).not.toBe(`/topic/${topic?.id}`);
  expect(query(".topic-title-field")).toBeNull();
});

test("a scene's record talks about the scene, and lists the topics its prose started", async () => {
  await render("/world?at=scene:storm-night");
  await until(() => query(".record-talk") !== null, "the scene's talk");
  expect(control("Talk about this scene", ".record-talk")).not.toBeNull();
  await click(control("Talk about this scene", ".record-talk"));
  await until(() => query(".topic-sheet") !== null, "the topic sheet");
  expect(text(".topic-scope")).toBe("Scene · 2 The night the light failed");
});

test("a topic the model raised about a record shows on it and in the World inbox", async () => {
  const talk = createTalk({ storage, model: () => null });
  (
    await talk.raise({
      title: "Does she still want this?",
      scope: { kind: "record", ref: "drive:keep-light" },
      body: "Scene 3 reads as if she has given up on the lamp.",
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
  await render("/inbox");
  await until(() => query(".ledger-sheet") !== null, "the inbox");
  const row = queryAll(".ledger-row")[0];
  expect(row?.querySelector(".ledger-lead")?.textContent).toBe(
    "Does she still want this?",
  );
  expect(row?.querySelector(".ledger-line")?.textContent).toBe(
    "Drive · Keep the lamp lit",
  );

  act(() => root?.unmount());
  container?.remove();
  await render("/world?at=drive:keep-light");
  await until(() => query(".record-talk .record-list") !== null, "the topic");
  expect(text(".record-talk .record-list li")).toBe(
    "Does she still want this?raised by model",
  );
});

test("a read-only tab offers no talk actions", async () => {
  await render("/doc/doc-storm-night", true);
  await until(() => query(".sheet") !== null, "the scene");
  // Talk still opens the page, to read; nothing starts a topic.
  expect(text(".talk-action")).toBe("Talk");
  expect(query(".talk-selection")).toBeNull();
  act(() => root?.unmount());
  container?.remove();
  await render("/world?at=drive:keep-light", true);
  await until(() => query(".record-fields") !== null, "the record");
  expect(query(".record-talk")).toBeNull();
});

/** A topic the model raised about `scope`, stored before the app opens. */
async function raised(title: string, scope: TopicScope) {
  const talk = createTalk({ storage, model: () => null });
  (
    await talk.raise({
      title,
      scope,
      body: "Worth a look.",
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
}

/** Each pane's open tabs and active tab, left to right, and the focused pane. */
const panes = () => {
  const state = workspace.tabs.get();
  return {
    panes: state.panes.map((pane) => [pane.open, pane.active]),
    focused: state.panes.findIndex((pane) => pane.id === state.activePaneId),
  };
};

test("Talk (N) on a scene opens its Talk page beside it, listing its topics", async () => {
  await raised("Too early for the storm?", {
    kind: "scene",
    scene: "storm-night",
  });
  const router = await openScene();
  await until(() => text(".talk-action") === "Talk (1)", "the count");
  await click(query(".talk-action"));
  await until(() => query(".talk-page") !== null, "the Talk page");
  // Beside the scene: one pane split in two, the Talk page focused.
  expect(panes()).toEqual({
    panes: [
      [["doc-storm-night"], "doc-storm-night"],
      [["sheet:talk/scene:storm-night"], "sheet:talk/scene:storm-night"],
    ],
    focused: 1,
  });
  expect(router.state.location.pathname).toBe("/talk");
  expect(router.state.location.search).toEqual({ about: "scene:storm-night" });
  expect(text(".talk-page .sheet-title")).toBe(
    "Talk · Scene 2 The night the light failed",
  );
  expect(text(".talk-page .ledger-lead")).toBe("Too early for the storm?");
  expect(text(".talk-page .ledger-line")).toBe(
    "Scene · 2 The night the light failed · raised by model",
  );
  expect(text(".tab[data-current] .tab-title")).toBe(
    "Talk: 2 The night the light failed",
  );

  // From the rightmost pane, Talk opens in the pane to its left; a pane
  // already showing the page brings it forward.
  await click(query(".talk-action"));
  expect(panes().panes).toHaveLength(2);
  expect(panes().focused).toBe(1);

  // "New topic" starts one about the scene, in the Talk page's pane.
  await click(control("New topic", ".talk-page"));
  await until(() => query(".topic-sheet") !== null, "the new topic");
  expect(text(".topic-scope")).toBe("Scene · 2 The night the light failed");
  expect(panes().focused).toBe(1);
});

test("⌘-click on Talk opens the Talk page in the same pane", async () => {
  await raised("Too early for the storm?", {
    kind: "scene",
    scene: "storm-night",
  });
  await openScene();
  await until(() => text(".talk-action") === "Talk (1)", "the count");
  const talk = query(".talk-action");
  await act(async () =>
    talk?.dispatchEvent(
      new MouseEvent("click", { bubbles: true, metaKey: true }),
    ),
  );
  await until(() => query(".talk-page") !== null, "the Talk page");
  expect(panes()).toEqual({
    panes: [
      [
        ["doc-storm-night", "sheet:talk/scene:storm-night"],
        "sheet:talk/scene:storm-night",
      ],
    ],
    focused: 0,
  });
});

test("Talk about selection opens its passage topic beside the scene", async () => {
  await openScene();
  await select({ path: [0, 0], offset: 9 }, { path: [0, 0], offset: 26 });
  await click(control("Talk about selection", ".talk-selection"));
  await until(() => query(".topic-sheet") !== null, "the topic sheet");
  const { panes: shown, focused } = panes();
  expect(shown).toHaveLength(2);
  expect(shown[0]).toEqual([["doc-storm-night"], "doc-storm-night"]);
  expect(focused).toBe(1);
  expect(text(".topic-head .excerpt")).toBe("took the shutters");
});

test("a Wiki article's Talk starts its first topic beside it", async () => {
  await render("/world?at=actor:mara");
  await until(() => query(".talk-action") !== null, "the article's Talk");
  expect(text(".talk-action")).toBe("Talk");
  await click(query(".talk-action"));
  await until(() => query(".topic-sheet") !== null, "a new topic");
  expect(text(".topic-scope")).toStartWith("Actor · ");
  expect(panes().panes).toHaveLength(2);
  expect(panes().focused).toBe(1);
  // A lens that is not an article has no Talk in its head row.
  await act(async () => workspace.commands.focusPane("p1"));
  await act(async () => workspace.commands.showTab("sheet:world/cast"));
  await settle();
  expect(query('.pane[data-pane-id="p1"] .talk-action')).toBeNull();
});

test("an article's prose in a document tab has the article's Talk", async () => {
  await raised("Whose lamp?", { kind: "record", ref: "object:lamp" });
  (
    await storage.documents.save({
      id: "doc-lamp",
      title: "The lamp",
      content: [{ type: "p", id: "b_lamp", children: [{ text: "Brass." }] }],
      updatedAt: 1000,
    })
  )._unsafeUnwrap();
  await render("/doc/doc-lamp");
  await until(() => text(".talk-action") === "Talk (1)", "the article's Talk");
  await click(query(".talk-action"));
  await until(() => query(".talk-page") !== null, "the article's Talk page");
  expect(text(".talk-page .ledger-lead")).toBe("Whose lamp?");
});

test("⌘-click on a reference opens it beside", async () => {
  await raised("Too early for the storm?", {
    kind: "scene",
    scene: "storm-night",
  });
  await render("/topics");
  await until(() => query(".ledger-lead a") !== null, "the index");
  const link = query(".ledger-lead a");
  await act(async () =>
    link?.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
      }),
    ),
  );
  await settle();
  const { panes: shown, focused } = panes();
  expect(shown).toHaveLength(2);
  expect(shown[0]).toEqual([["sheet:topics"], "sheet:topics"]);
  expect(shown[1]?.[1]).toStartWith("sheet:topic/");
  expect(focused).toBe(1);
});

test("World Talk and the open-topics index say when they are empty", async () => {
  const router = await render("/talk");
  await until(() => query(".talk-page") !== null, "World Talk");
  expect(text(".talk-page .sheet-title")).toBe("World Talk");
  expect(text(".ledger-empty")).toBe("No one has started a world topic yet.");
  expect(text(".tab[data-current] .tab-title")).toBe("World Talk");
  // "New topic" starts a world topic.
  await click(control("New topic", ".talk-page"));
  await until(() => query(".topic-sheet") !== null, "a world topic");
  expect(text(".topic-scope")).toBe("World");

  await act(() => router.navigate({ to: "/topics" }));
  await until(() => text(".sheet-title") === "Open topics", "the index");
  expect(text(".ledger-empty")).toBe("No topic is open.");

  await act(() => router.navigate({ to: "/topics/closed" }));
  await until(
    () => text(".sheet-title") === "Resolved and archived",
    "the closed topics",
  );
  expect(text(".ledger-empty")).toBe("No topics are resolved or archived yet.");
});

test("the open-topics index groups open topics by what they are about", async () => {
  await raised("Who is Mara?", { kind: "record", ref: "actor:mara" });
  await raised("Why keep it?", { kind: "record", ref: "drive:keep-light" });
  await raised("The pump", { kind: "world" });
  await render("/topics");
  await until(() => query(".ledger-group") !== null, "the index");
  const groups = queryAll(".ledger-group").map((group) => [
    group.querySelector("h2")?.textContent,
    [...group.querySelectorAll(".ledger-lead")].map((lead) => lead.textContent),
  ]);
  expect(groups).toEqual([
    ["World", ["The pump"]],
    ["Articles", ["Who is Mara?"]],
    ["Records", ["Why keep it?"]],
  ]);
  // The World inbox is reached from the head while anything waits there.
  expect(control("World inbox", ".ledger-sheet")).not.toBeNull();
  expect(control("Resolved and archived", ".ledger-sheet")).not.toBeNull();
});

test("Talk about selection follows its block when the sheet resizes", async () => {
  // Records each observer, so the test can say the sheet resized.
  const observers: (() => void)[] = [];
  const Original = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe() {
      observers.push(() => this.callback([], this as never));
    }
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  try {
    await openScene();
    const block = query(".prose p");
    if (!block) throw new Error("no paragraph");
    let bottom = 100;
    block.getBoundingClientRect = () =>
      ({
        top: 0,
        bottom,
        left: 0,
        right: 0,
        width: 0,
        height: bottom,
      }) as DOMRect;
    await select({ path: [0, 0], offset: 9 }, { path: [0, 0], offset: 26 });
    await until(
      () => query<HTMLElement>(".talk-selection")?.style.top === "100px",
      "the action below the block",
    );
    // The pane narrows and the paragraph rewraps; the selection stays.
    bottom = 260;
    await act(async () => {
      for (const notify of observers) notify();
    });
    expect(query<HTMLElement>(".talk-selection")?.style.top).toBe("260px");
  } finally {
    globalThis.ResizeObserver = Original;
  }
});

test("a second passage choice preserves the first draft and explains explicit discard", async () => {
  await echoScene();
  const router = await openScene();
  await select({ path: [0, 0], offset: 0 }, { path: [0, 0], offset: 4 });
  await click(control("Talk about selection", ".talk-selection"));
  await until(() => query(".composer textarea") !== null);
  const [id] = services.talk.drafts.get().keys();
  if (!id) throw Error("No first draft");
  const first = services.talk.drafts.get().get(id);
  await type(
    query<HTMLTextAreaElement>(".composer textarea"),
    "Keep my first question",
  );
  expect(router.state.location.pathname).toBe("/talk");
  expect(router.state.location.search).toMatchObject({
    about: "scene:storm-night",
  });
  const state = workspace.tabs.get();
  expect(
    state.panes.find((pane) => pane.id === state.activePaneId)?.preview,
  ).toBeUndefined();
  await act(() =>
    router.navigate({
      to: "/doc/$documentId",
      params: { documentId: "doc-storm-night" },
    }),
  );
  await until(() => query(".talk-action") !== null);
  await select({ path: [0, 0], offset: 6 }, { path: [0, 0], offset: 10 });
  await click(control("Talk about selection", ".talk-selection"));
  await until(() => query(".composer textarea") !== null);
  expect(services.talk.drafts.get().size).toBe(1);
  expect(services.talk.drafts.get().get(id)).toEqual(first);
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe(
    "Keep my first question",
  );
  expect(text(".topic-error")).toContain("still uses the first selection");
  expect(text(".topic-error")).toContain("Discard discussion draft");
  expect(JSON.stringify(workspace.tabs.get())).not.toContain(id);
  expect(JSON.stringify(workspace.tabs.get())).not.toContain(
    "Keep my first question",
  );
  await click(control("Discard discussion draft"));
  expect(services.talk.drafts.get().has(id)).toBe(false);
  expect((await listTopics(storage))._unsafeUnwrap()).toEqual([]);
});

test("a read-only subject page never creates a draft composer", async () => {
  await render("/talk?about=scene:storm-night", true);
  await until(() => query(".talk-page") !== null);
  expect(query(".composer")).toBeNull();
  expect(control("New topic")).toBeNull();
  expect(services.talk.drafts.get().size).toBe(0);
  expect((await listTopics(storage))._unsafeUnwrap()).toEqual([]);
});

test("a held first save keeps the sending subject and never pulls focus back from another pane", async () => {
  await openScene();
  await click(query(".talk-action"));
  await until(() => query(".composer textarea") !== null);
  const left = workspace.tabs.get().panes[0];
  const right = workspace.tabs.get().panes[1];
  if (!left || !right) throw Error("Expected split discussion panes");
  await type(
    query<HTMLTextAreaElement>(".composer textarea"),
    "Question from the right pane",
  );
  const batch = storage.batch;
  let entered = false;
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  storage.batch = (writes) => {
    if (!entered && writes.some((write) => write.kind === "saveTalkRecord")) {
      entered = true;
      return ResultAsync.fromSafePromise(held).andThen(() => batch(writes));
    }
    return batch(writes);
  };
  stub.script(streamed(["Saved answer."]));
  try {
    await click(control("Send", ".composer"));
    await until(() => entered);
    expect(workspace.tabs.get().panes[1]?.active).toBe(
      "sheet:talk/scene:storm-night",
    );
    expect(JSON.stringify(workspace.tabs.get())).not.toContain("sheet:topic/");
    await act(() => workspace.commands.focusPane(left.id));
    release();
    await until(() => services.talk.running.get().size === 0);
    expect(workspace.tabs.get().activePaneId).toBe(left.id);
    expect(workspace.tabs.get().panes[0]?.active).toBe("doc-storm-night");
    expect(workspace.tabs.get().panes[1]?.active).toBe(
      "sheet:talk/scene:storm-night",
    );
    expect((await listTopics(storage))._unsafeUnwrap()[0]?.title).toBe(
      "Question from the right pane",
    );
  } finally {
    release();
    storage.batch = batch;
  }
});

async function hostedPassage(keyValue = keyValueStore()) {
  await echoScene();
  const router = await render("/doc/doc-storm-night", false, keyValue);
  await until(() => query(".talk-action") !== null);
  await select({ path: [0, 0], offset: 0 }, { path: [0, 0], offset: 4 });
  await click(control("Talk about selection", ".talk-selection"));
  await until(() => query(".composer textarea") !== null);
  expect(text(".topic-head .excerpt")).toBe("Echo");
  return router;
}

test("scene Talk returns to an untouched or typed passage without changing its subject", async () => {
  const router = await hostedPassage();
  const [id] = services.talk.drafts.get().keys();
  if (!id) throw Error("No passage");
  for (const message of ["", "Which echo?"]) {
    if (message)
      await type(query<HTMLTextAreaElement>(".composer textarea"), message);
    await act(() =>
      router.navigate({
        to: "/doc/$documentId",
        params: { documentId: "doc-storm-night" },
      }),
    );
    await until(() => query(".talk-action") !== null);
    await click(query(".talk-action"));
    await until(() => query(".composer textarea") !== null);
    expect([...services.talk.drafts.get().keys()]).toEqual([id]);
    expect(text(".topic-head .excerpt")).toBe("Echo");
    expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe(
      message,
    );
    expect(query(".topic-error")).toBeNull();
  }
});

test("a changed passage refuses the first question and keeps it available for discard", async () => {
  await hostedPassage();
  const storm = documents.find((d) => d.id === "doc-storm-night");
  if (!storm) throw Error("Missing scene prose");
  (await storage.documents.save(storm))._unsafeUnwrap();
  await type(
    query<HTMLTextAreaElement>(".composer textarea"),
    "Where did it go?",
  );
  await click(control("Send", ".composer"));
  await until(() => services.talk.running.get().size === 0);
  expect(text(".topic-error")).toContain("passage changed");
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe(
    "Where did it go?",
  );
  expect(stub.received).toHaveLength(0);
  expect((await listTopics(storage))._unsafeUnwrap()).toEqual([]);
  await click(control("Discard discussion draft"));
  expect(query(".excerpt")).toBeNull();
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe("");
});

test("reload restores the scene route without an unsent quote, message or passage id", async () => {
  const keys = keyValueStore();
  const router = await hostedPassage(keys);
  await type(query<HTMLTextAreaElement>(".composer textarea"), "Unsaved words");
  const [id] = services.talk.drafts.get().keys();
  if (!id) throw Error("No passage");
  const path = router.state.location.href;
  expect(router.state.location.search).toMatchObject({
    about: "scene:storm-night",
  });
  act(() => root?.unmount());
  container?.remove();
  await render(path, false, keys);
  await until(() => query(".composer textarea") !== null);
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe("");
  expect(query(".excerpt")).toBeNull();
  expect([...services.talk.drafts.get().values()]).toEqual([
    { kind: "scene", scene: "storm-night" },
  ]);
  const saved = JSON.stringify(workspace.tabs.get());
  expect(saved).toContain("sheet:talk/scene:storm-night");
  for (const value of [id, "Unsaved words", "b_echo1", "Echo", "sheet:topic/"])
    expect(saved).not.toContain(value);
  expect((await listTopics(storage))._unsafeUnwrap()).toEqual([]);
});

test("removing a passage's subject hides the quote but keeps the unsent question recoverable", async () => {
  await hostedPassage();
  await type(
    query<HTMLTextAreaElement>(".composer textarea"),
    "Can I keep this?",
  );
  await act(async () => {
    (
      await services.bible.execute({ type: "removeScene", id: "storm-night" })
    )._unsafeUnwrap();
  });
  expect(query(".excerpt")).toBeNull();
  expect(query(".composer")).toBeNull();
  expect(text(".topic-sheet")).toContain("Can I keep this?");
  expect(control("Discard discussion draft")).not.toBeNull();
  await act(async () => {
    (
      await services.bible.execute({ type: "restoreScene", id: "storm-night" })
    )._unsafeUnwrap();
  });
  expect(text(".topic-head .excerpt")).toBe("Echo");
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe(
    "Can I keep this?",
  );
  expect(stub.received).toHaveLength(0);
});

test("a failed subject refresh keeps the question and retry restores its passage", async () => {
  await hostedPassage();
  await type(query<HTMLTextAreaElement>(".composer textarea"), "Which word?");
  const list = services.bible.storage.storyRecords.list;
  services.bible.storage.storyRecords.list = () =>
    errAsync({
      kind: "failure",
      operation: "load",
      message: "Read refused",
      cause: null,
    });
  await act(() => services.bible.refresh());
  expect(query(".excerpt")).toBeNull();
  expect(text(".topic-sheet")).toContain("Which word?");
  services.bible.storage.storyRecords.list = list;
  await click(control("Try again", ".talk-page"));
  await until(() => query(".composer textarea") !== null);
  expect(text(".topic-head .excerpt")).toBe("Echo");
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe(
    "Which word?",
  );
  expect(stub.received).toHaveLength(0);
});

const discussionChapterId = "legacy:chapter/west/α %#?+";
async function prepareChapter() {
  const story = structuredClone(fixture);
  story.chapters.push(
    ...[discussionChapterId, "same-title"].map((id) => ({
      id,
      title: "Same title",
      synopsis: "",
      notes: "",
      order: 0,
    })),
  );
  (await saveStory(storage, story, 1001))._unsafeUnwrap();
}

for (const width of [320, 860, 1400])
  test(`chapter Talk keeps complete IDs, focuses its composer and previews its request at ${width}px`, async () => {
    await prepareChapter();
    const before = window.innerWidth;
    window.innerWidth = width;
    try {
      const router = await render(
        `/chapter?id=${encodeURIComponent(discussionChapterId)}`,
      );
      await until(() => query(".talk-action") !== null);
      await click(query(".talk-action"));
      await until(
        () => query(".composer textarea") === document.activeElement,
        "focused question",
      );
      expect(router.state.location.search).toMatchObject({
        about: `chapter:${discussionChapterId}`,
      });
      expect(text(".topic-scope")).toBe("Chapter · Same title");
      expect(text(".composer-sees")).toContain("planned and written scenes");
      const id = [...services.talk.drafts.get().keys()][0];
      if (!id) throw Error("No draft");
      await act(async () => services.talk.showSlip(id, { kind: "next" }));
      await until(
        () => services.talk.nextTurns.get().get(id)?.kind === "ready",
      );
      const next = services.talk.nextTurns.get().get(id);
      expect(next?.kind === "ready" && next.base.packet.scope).toEqual({
        kind: "chapter",
        chapter: discussionChapterId,
      });
      await act(async () => services.talk.showSlip(id, null));
      await startTopic("Chapter question", "What belongs here?");
      const topic = services.talk.topics.get()[0];
      expect(topic?.scope).toEqual({
        kind: "chapter",
        chapter: discussionChapterId,
      });
      expect(lastRequest().user).toContain(discussionChapterId);
      const scopeLink = query<HTMLAnchorElement>(".topic-scope a");
      expect(scopeLink?.getAttribute("href")).toContain("/chapter?");
      await click(scopeLink);
      await until(() => router.state.location.pathname === "/chapter");
      expect(router.state.location.search).toMatchObject({
        id: discussionChapterId,
      });
      expect(query(".collection-page")).not.toBeNull();
    } finally {
      window.innerWidth = before;
    }
  });

test("a read-only chapter can browse Talk without creating a composer", async () => {
  await prepareChapter();
  await render(`/chapter?id=${encodeURIComponent(discussionChapterId)}`, true);
  await click(query(".talk-action"));
  await until(() => query(".talk-page") !== null);
  expect(query(".composer")).toBeNull();
  expect(services.talk.drafts.get().size).toBe(0);
});

test("an article discussion reads edits before autosave, for preview and Send", async () => {
  (
    await storage.documents.save({
      id: "doc-lamp",
      title: "Lamp",
      content: [
        { type: "p", id: "lamp-p", children: [{ text: "OLD STORED ARTICLE" }] },
      ],
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  await render("/doc/doc-lamp");
  await until(() => workspace.session("doc-lamp") !== undefined);
  const session = workspace.session("doc-lamp");
  if (!session) throw Error("No article session");
  await act(async () => {
    session.editor.tf.select({ path: [0, 0], offset: 0 });
    session.editor.tf.insertText("BEFORE AUTOSAVE ");
  });
  expect(
    JSON.stringify(
      (await storage.documents.load("doc-lamp"))._unsafeUnwrap().content,
    ),
  ).not.toContain("BEFORE AUTOSAVE");
  await click(query(".talk-action"));
  await until(() => query(".composer textarea") !== null);
  const id = [...services.talk.drafts.get().keys()][0];
  if (!id) throw Error("No article draft");
  await act(async () => services.talk.showSlip(id, { kind: "next" }));
  await until(() => services.talk.nextTurns.get().get(id)?.kind === "ready");
  const preview = services.talk.nextTurns.get().get(id);
  expect(
    preview?.kind === "ready" && JSON.stringify(preview.base.packet),
  ).toContain("BEFORE AUTOSAVE");
  await act(async () => {
    session.editor.tf.select({ path: [0, 0], offset: 0 });
    session.editor.tf.insertText("NEWER UNSAVED WORDS ");
    services.talk.showSlip(id, null);
  });
  await startTopic("Current article", "Read the current draft");
  expect(lastRequest().user).toContain("NEWER UNSAVED WORDS BEFORE AUTOSAVE");
  expect(lastRequest().user).toContain("OLD STORED ARTICLE");
});

test("a failed current prose save keeps the question and sends no stale article", async () => {
  (
    await storage.documents.save({
      id: "doc-lamp",
      title: "Lamp",
      content: [
        { type: "p", id: "lamp-p", children: [{ text: "Stored article" }] },
      ],
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  await render("/doc/doc-lamp");
  await until(() => workspace.session("doc-lamp") !== undefined);
  const session = workspace.session("doc-lamp");
  if (!session) throw Error("No article session");
  await click(query(".talk-action"));
  await until(() => services.talk.drafts.get().size === 1);
  const id = [...services.talk.drafts.get().keys()][0];
  if (!id) throw Error("No draft");
  await act(async () => {
    session.editor.tf.select({ path: [0, 0], offset: 0 });
    session.editor.tf.insertText("Unsaved current prose ");
  });
  const batch = storage.batch;
  const saveDocument = storage.documents.save;
  const refuse = () =>
    errAsync({
      kind: "ownership_conflict" as const,
      message: "Simulated refused prose save",
    });
  storage.documents.save = (record) =>
    record.id === "doc-lamp" ? refuse() : saveDocument(record);
  storage.batch = (writes) =>
    writes.some((w) => w.kind === "saveDocument" && w.record.id === "doc-lamp")
      ? refuse()
      : batch(writes);
  try {
    let sent = true;
    await act(async () => {
      sent = await services.talk.start(id, "Question", "Keep my question");
    });
    expect(sent).toBe(false);
    expect(stub.received).toHaveLength(0);
    expect(services.talk.unsent.get().get(id)?.text).toBe("Keep my question");
    expect(services.talk.errors.get().get(id)).toContain(
      "Save the current writing",
    );
    expect((await storage.talkRecords.list())._unsafeUnwrap()).toEqual([]);
  } finally {
    storage.batch = batch;
    storage.documents.save = saveDocument;
    await act(async () => {
      await session.flush();
    });
  }
});
