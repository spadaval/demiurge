/**
 * Discuss where the writer is, in the running app against a stub
 * OpenAI-compatible server: a scene's own, "Discuss" over selected words, a
 * record's and a chapter's. Each opens the sidebar pinned to that thing, and
 * its messages carry that thing's context; and what is open about a thing
 * shows on it, as Talk notes on a scene and as a count and a list elsewhere.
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
  ].find(
    (b) => b.textContent === label || b.getAttribute("aria-label") === label,
  ) ?? null;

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

/** What the message box says the next message is about. */
const subject = () => text(".composer .subject-name");
/** The words of the passage it is about. */
const quoted = () => text(".co-author-foot .quoted blockquote");

/** Names the conversation, says `message`, and waits for the answer. */
async function startTopic(title: string, message: string) {
  await until(() => query(".composer") !== null, "the co-author");
  await type(query<HTMLTextAreaElement>(".composer textarea"), message);
  stub.script(streamed(["Noted."]));
  await click(control("Send", ".composer"));
  await until(
    () =>
      queryAll(".turns > :is(.turn-said, .turn-reply)").length === 2 &&
      !query(".doing"),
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

test("a scene's Discuss pins a conversation to it, which carries the scene's packet", async () => {
  const router = await openScene();
  await click(query(".talk-action"));
  await until(() => query(".composer") !== null, "the co-author");
  // The page stays, and the box says what it is pinned to.
  expect(router.state.location.pathname).toBe("/doc/doc-storm-night");
  expect(subject()).toBe("Pinned to 1.2 The night the light failed");
  expect(document.activeElement).toBe(query(".composer textarea"));

  // Another page leaves it as it is.
  await act(() => router.navigate({ to: "/overview" }));
  expect(subject()).toBe("Pinned to 1.2 The night the light failed");
  await act(() => router.history.back());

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

  // The open conversation is a Talk note on the scene's Notes layer.
  await until(() => query('.gloss-note[data-layer="notes"]') !== null, "note");
  const note = query('.gloss-note[data-layer="notes"]');
  expect(note?.querySelector(".gloss-head")?.textContent).toContain(
    "Conversation",
  );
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
  await act(() => services.coAuthor.setOpen(false));
  await click(control("Open", '.gloss-note[data-layer="notes"]'));
  await until(() => query(".thread-title") !== null, "the conversation");
  expect(services.coAuthor.state.get().showing).toBe(topic?.id ?? "none");
});

test("selected words talk about their passage, quoted, and the note sits on them", async () => {
  await openScene();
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
    () => control("Discuss", ".selection-toolbar") !== null,
    "the passage action",
  );
  await click(control("Discuss", ".selection-toolbar"));
  await until(() => query(".composer") !== null, "the co-author");
  expect(subject()).toBe("Pinned to Passage in 1.2 The night the light failed");
  expect(quoted()).toBe("took the shutters");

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
    () => control("Discuss", ".selection-toolbar") !== null,
    "the passage action",
  );
}

test("repeated words: the topic is about the occurrence selected", async () => {
  await echoScene();
  await openScene();
  await select({ path: [0, 0], offset: 0 }, { path: [0, 0], offset: 4 });
  await click(control("Discuss", ".selection-toolbar"));
  await until(() => quoted() === "Echo", "the first words");
  await select({ path: [0, 0], offset: 6 }, { path: [0, 0], offset: 10 });
  await click(control("Discuss", ".selection-toolbar"));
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
  await click(control("Discuss", ".selection-toolbar"));
  await until(() => query(".composer") !== null, "the co-author");
  expect(quoted()).toBe("Echo.\n\nNext it");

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
  expect(query(".quoted-stale")).toBeNull();
});

test("a record's detail talks about the record, and lists its open topics", async () => {
  await render("/world?at=drive:keep-light");
  await until(() => query(".talk-action") !== null, "the record's Discuss");
  // With nothing open about it, the page's foot says nothing.
  expect(query(".record-talk")).toBeNull();
  await click(query(".talk-action"));
  await until(() => query(".composer") !== null, "the co-author");
  expect(subject()).toBe("Pinned to Keep the lamp lit");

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

  // The record lists it, and pressing it opens it.
  await until(
    () => query(".record-talk .record-list") !== null,
    "the record's conversations",
  );
  // Another conversation about it starts afresh.
  await click(query(".talk-action"));
  expect(query(".thread-title")).toBeNull();
  expect(subject()).toBe("Pinned to Keep the lamp lit");
  const listed = query(".record-talk .record-list button");
  expect(listed?.textContent).toBe("Why keep it?");
  await click(listed);
  expect(query<HTMLTextAreaElement>(".thread-title")?.value).toBe(
    "Why keep it?",
  );
});

test("a scene's record talks about the scene, and lists the topics its prose started", async () => {
  await render("/world?at=scene:storm-night");
  await until(() => query(".talk-action") !== null, "the scene's Discuss");
  await click(query(".talk-action"));
  await until(() => query(".composer") !== null, "the co-author");
  expect(subject()).toBe("Pinned to 1.2 The night the light failed");
});

test("a topic the model raised about a record shows on it and in the list", async () => {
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
  await until(() => query(".conversation-row") !== null, "the list");
  expect(text(".conversation-title")).toBe("Does she still want this?");
  expect(
    [...(query(".conversation-about")?.children ?? [])].map(
      (part) => part.textContent,
    ),
  ).toEqual(["Keep the lamp lit", "raised by Planner", "just now"]);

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
  expect(text(".talk-action")).toBe("Discuss");
  expect(query(".selection-toolbar")).toBeNull();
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

test("Discuss counts what is open about a scene and keeps it in the list", async () => {
  await raised("Too early for the storm?", {
    kind: "scene",
    scene: "storm-night",
  });
  await openScene();
  await until(() => text(".talk-action") === "Discuss1", "the count");
  await click(query(".talk-action"));
  await click(query(".co-author-all"));
  await until(() => query(".conversation-row") !== null, "the list");
  expect(workspace.tabs.get().open).toEqual(["doc-storm-night"]);
  expect(text(".conversations h3")).toBe(
    "About 1.2 The night the light failed",
  );
  expect(text(".conversation-title")).toBe("Too early for the storm?");
  expect(subject()).toBe("Pinned to 1.2 The night the light failed");
});

test("Discuss on a passage opens no tab", async () => {
  await openScene();
  await select({ path: [0, 0], offset: 9 }, { path: [0, 0], offset: 26 });
  await click(control("Discuss", ".selection-toolbar"));
  await until(() => query(".composer") !== null, "the co-author");
  expect(workspace.tabs.get().open).toEqual(["doc-storm-night"]);
  expect(quoted()).toBe("took the shutters");
});

test("a Wiki article's Talk starts its first topic", async () => {
  await render("/world?at=actor:mara");
  await until(() => query(".talk-action") !== null, "the article's Talk");
  expect(text(".talk-action")).toBe("Discuss");
  await click(query(".talk-action"));
  expect(subject()).toBe("Pinned to Mara");
  // A lens that is not an article has no Talk in its head row.
  await act(async () => workspace.commands.showTab("sheet:world/timeline"));
  await settle();
  expect(query(".talk-action")).toBeNull();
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
  await until(() => text(".talk-action") === "Discuss1", "the article's Talk");
  await click(query(".talk-action"));
  await click(query(".co-author-all"));
  await until(() => query(".conversation-row") !== null, "the list");
  expect(text(".conversation-title")).toBe("Whose lamp?");
  expect(subject()).toBe("Pinned to The lamp");
});

test("Discuss follows its block when the sheet resizes", async () => {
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
      () => query<HTMLElement>(".selection-toolbar")?.style.top === "108px",
      "the toolbar below the block",
    );
    // The pane narrows and the paragraph rewraps; the selection stays.
    bottom = 260;
    await act(async () => {
      for (const notify of observers) notify();
    });
    expect(query<HTMLElement>(".selection-toolbar")?.style.top).toBe("268px");
  } finally {
    globalThis.ResizeObserver = Original;
  }
});

test("Discuss on other words keeps what is typed, about the words chosen last", async () => {
  await echoScene();
  await openScene();
  await select({ path: [0, 0], offset: 0 }, { path: [0, 0], offset: 4 });
  await click(control("Discuss", ".selection-toolbar"));
  await until(() => query(".composer textarea") !== null);
  const field = () => query<HTMLTextAreaElement>(".composer textarea");
  await type(field(), "Keep my question");
  await select({ path: [0, 0], offset: 6 }, { path: [1, 0], offset: 4 });
  await click(control("Discuss", ".selection-toolbar"));
  await until(() => quoted() === "Echo.\n\nNext", "the second words");
  expect(field()?.value).toBe("Keep my question");
  expect(query(".co-author-problem")).toBeNull();
  await click(control("Discard"));
  expect(field()?.value).toBe("");
  expect(query(".quoted")).toBeNull();
  expect((await listTopics(storage))._unsafeUnwrap()).toEqual([]);
});

test("a held first save keeps its subject, and takes nothing from the page beside it", async () => {
  await openScene();
  await click(query(".talk-action"));
  await until(() => query(".composer textarea") !== null);
  await type(
    query<HTMLTextAreaElement>(".composer textarea"),
    "Question asked and left",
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
    await act(() => workspace.commands.showTab("sheet:overview"));
    // The writer goes on in the page.
    const elsewhere = query<HTMLElement>(".page button, .page a");
    await act(async () => elsewhere?.focus());
    release();
    await until(() => services.talk.running.get().size === 0);
    // Long enough for a focus that was lost to be put somewhere.
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(workspace.tabs.get().active).toBe("sheet:overview");
    expect(document.activeElement).toBe(elsewhere);
    expect((await listTopics(storage))._unsafeUnwrap()[0]).toMatchObject({
      title: "Question asked and left",
      scope: { kind: "scene", scene: "storm-night" },
    });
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
  await click(control("Discuss", ".selection-toolbar"));
  await until(() => query(".composer textarea") !== null);
  expect(quoted()).toBe("Echo");
  return router;
}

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
  expect(text(".co-author-problem")).toContain("passage changed");
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe(
    "Where did it go?",
  );
  expect(stub.received).toHaveLength(0);
  expect((await listTopics(storage))._unsafeUnwrap()).toEqual([]);
  await click(control("Discard"));
  expect(query(".quoted")).toBeNull();
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe("");
});

test("a reload keeps the sidebar and nothing of an unsent question", async () => {
  const keys = keyValueStore();
  await hostedPassage(keys);
  await type(query<HTMLTextAreaElement>(".composer textarea"), "Unsaved words");
  act(() => root?.unmount());
  container?.remove();
  await render("/doc/doc-storm-night", false, keys);
  await until(() => query(".composer textarea") !== null);
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe("");
  expect(query(".quoted")).toBeNull();
  // It follows the page again.
  expect(subject()).toBe("About 1.2 The night the light failed");
  const saved = keys.getItem("worldcrafter:w1:co-author") ?? "";
  for (const value of ["Unsaved words", "b_echo1", "Echo"])
    expect(saved).not.toContain(value);
  expect((await listTopics(storage))._unsafeUnwrap()).toEqual([]);
});

test("a passage whose scene is removed keeps the unsent question, and Undo brings the words back", async () => {
  await hostedPassage();
  const field = () => query<HTMLTextAreaElement>(".composer textarea");
  await type(field(), "Can I keep this?");
  await act(async () => {
    (
      await services.bible.execute({ type: "removeScene", id: "storm-night" })
    )._unsafeUnwrap();
  });
  expect(field()?.value).toBe("Can I keep this?");
  await click(control("Send", ".composer"));
  await until(() => query(".co-author-problem") !== null, "why it can't go");
  expect(field()?.value).toBe("Can I keep this?");
  await act(async () => {
    (
      await services.bible.execute({ type: "restoreScene", id: "storm-night" })
    )._unsafeUnwrap();
  });
  expect(quoted()).toBe("Echo");
  expect(stub.received).toHaveLength(0);
});

test("a story that can't be read says so in the new conversation, and keeps the question", async () => {
  await hostedPassage();
  const field = () => query<HTMLTextAreaElement>(".composer textarea");
  await type(field(), "Which word?");
  const list = services.bible.storage.storyRecords.list;
  services.bible.storage.storyRecords.list = () =>
    errAsync({
      kind: "failure",
      operation: "load",
      message: "Read refused",
      cause: null,
    });
  await act(() => services.bible.refresh());
  expect(text(".thread-scroll .co-author-problem")).toContain("Read refused");
  expect(field()?.value).toBe("Which word?");
  services.bible.storage.storyRecords.list = list;
  await click(control("Try again", ".thread-scroll"));
  await until(() => query(".thread-scroll .co-author-problem") === null);
  expect(quoted()).toBe("Echo");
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
  test(`a chapter's Discuss keeps complete IDs, focuses its message box and previews its request at ${width}px`, async () => {
    await prepareChapter();
    const { happyDOM } = window as unknown as {
      happyDOM: { setViewport(size: { width: number; height: number }): void };
    };
    // Assigning window.innerWidth would break setViewport for later files.
    happyDOM.setViewport({ width, height: 900 });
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
      expect(router.state.location.pathname).toBe("/chapter");
      expect(subject()).toBe("Pinned to Same title");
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
    } finally {
      happyDOM.setViewport({ width: 1024, height: 900 });
    }
  });

test("a read-only chapter can browse Talk without creating a composer", async () => {
  await prepareChapter();
  await render(`/chapter?id=${encodeURIComponent(discussionChapterId)}`, true);
  await click(query(".talk-action"));
  await until(() => query(".co-author") !== null);
  expect(query(".composer")).toBeNull();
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
      "could not be saved, so this was not sent",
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
