/**
 * Discussions against a stub model: first questions, scoped conversation
 * lists, recovery, legacy destinations, independent counts and pane focus.
 */

import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync, ResultAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createAgentDefaultsStore } from "~/agent/defaults";
import {
  failure,
  startStubLlm,
  streamed,
  streamedToolCalls,
} from "~/agent/stub-llm";
import {
  connection,
  initialModel,
  selectModel,
  updateProvider,
} from "~/generate/providers";
import type { BackendProfile } from "~/llm/types";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter, StoredDocument } from "~/storage/types";
import { storyContradictions } from "~/story/contradictions";
import documentsFile from "~/story/fixtures/lighthouse.documents.json";
import { saveStory } from "~/story/store";
import { parseStory, type Story } from "~/story/story";
import { listTopics, loadTopic, saveTalk } from "~/talk/records";
import { createTalk } from "~/talk/talk";
import { showHalf } from "~/test/rail";
import { createStorageConnection } from "~/workspace/connection";
import { createStore } from "~/workspace/store";
import { activeTab, type KeyValueStore } from "~/workspace/tabs";
import { createWorkspace, type Workspace } from "~/workspace/workspace";
import { AppProviders, type AppServices } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
import { tabOfPath } from "./tab-routes";
import { createAppTalk, nextEdited } from "./talk";
import { preventDeparture, protectBrowserUnload } from "./work-guards";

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

const viewport = (width: number) =>
  (
    window as unknown as {
      happyDOM: { setViewport(size: { width: number; height: number }): void };
    }
  ).happyDOM.setViewport({ width, height: 900 });

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();

  viewport(1024);
});

const keyValueStore = (initial: Record<string, string> = {}): KeyValueStore => {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
};

const withProfile = () =>
  keyValueStore({
    "worldcrafter:w1:backend-profile": JSON.stringify(PROFILE),
  });

async function render(
  path: string,
  keyValue = withProfile(),
  options: { width?: number; reader?: boolean } = {},
) {
  const width = options.width ?? 1024;
  viewport(width);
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
    readOnly: options.reader ?? false,
    saveDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  services = await createAppServices({
    workspace,
    keyValue,
    layerSource: createLayerSource(),
    environment: {
      role: options.reader ? "reader" : "writer",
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

const turns = () =>
  queryAll(".turns > .turn-entry > .turn").map((turn) => ({
    author: turn.querySelector(".turn-author")?.textContent,
    body: turn.querySelector(".turn-body")?.textContent ?? "",
    model: turn.classList.contains("turn-model"),
    calls: turn.querySelector(".turn-calls summary")?.textContent ?? null,
  }));

const send = () => control("Send", ".composer") as HTMLButtonElement | null;

/** What Archive does, from any of the topic's menus. */
const archive = (id: string) =>
  act(async () => void (await services.talk.setStatus(id, "archived")));

/** A model-raised topic, stored as the agent would raise it. */
async function raise(title: string) {
  const talk = createTalk({ storage, model: () => null });
  return (
    await talk.raise({
      title,
      scope: { kind: "scene", scene: "storm-night" },
      body: "The log says calm; the scene says gale.",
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

/** Opens the World first-message composer from the sidebar. */
async function startWorldTopic() {
  await click(query('.rail a[href="/talk"]'));
  await until(
    () => text(".tab[data-active='true'] .tab-title") === "Discussions",
    "Discussions",
  );
  await until(() => query(".topic-sheet") !== null, "the topic sheet");
}

test("Discussions counts raised conversations separately from retained contradictions", async () => {
  await raise("The log and the storm disagree");
  const router = await render("/topics");
  const count = query<HTMLElement>('.rail a[href="/talk"] .rail-count');
  expect(count?.textContent).toBe("1");
  expect(count?.closest("a")?.getAttribute("aria-label")).toBe(
    "Discussions, 1 raised by model",
  );
  const kept = storyContradictions(fixture).length;
  await showHalf(document, "World");
  expect(
    text('#sidebar-plan a[href="/world?at=contradictions"] .rail-count'),
  ).toBe(String(kept));
  expect(queryAll(".topic-dot")).toHaveLength(1);
  await click(count);
  await until(() => router.state.location.pathname === "/talk");
  await click(query('.rail a[href="/settings"]'));
  await until(() => router.state.location.pathname === "/settings");
});

test("a discussion about the world is listed on the scene one of its messages is about", async () => {
  const { topic } = await raise("The log and the storm disagree");
  const about = { kind: "scene", scene: "arrival" } as const;
  stub.script(streamed(["Neither."]));
  const sent = await createTalk({
    storage,
    model: () => ({
      binding: { profile: PROFILE, stream: true },
      label: "Planner",
    }),
  }).send(topic.id, "Which is right here?", { about });
  expect(sent.isOk()).toBe(true);
  await render("/talk?about=scene%3Aarrival");
  await until(() => query(".topic-row-title") !== null, "the discussion");
  expect(queryAll(".topic-row-title").map((e) => e.textContent)).toEqual([
    "The log and the storm disagree",
  ]);
});

test("new topic: write first, send, and the model's turn runs with tool calls, signed", async () => {
  const router = await render("/inbox");
  await startWorldTopic();
  await until(() => query(".topic-sheet") !== null, "the topic sheet");

  // The subject route survives reload before the first durable question.
  expect(router.state.location.pathname).toBe("/talk");
  expect(query(".topic-title-field")).toBeNull();
  expect(document.activeElement).toBe(query(".composer textarea"));
  // Nothing to discard, and nothing to send, until something is written.
  expect(control("Discard draft")).toBeNull();
  expect(send()?.disabled).toBe(true);
  const composer = query<HTMLTextAreaElement>(".composer textarea");
  await type(composer, "Who lit the lamp on the storm night?");
  expect(send()?.disabled).toBe(false);
  // Nothing is stored before the first Send.
  expect((await listTopics(storage))._unsafeUnwrap()).toEqual([]);

  expect(send()?.disabled).toBe(false);
  stub.script(
    streamedToolCalls({ name: "read", args: { refs: ["scene:storm-night"] } }),
    streamed(["Mara lit it, ", "by the log."]),
  );
  await click(send());
  await until(() => turns().length === 2 && !query("[aria-busy]"), "the turn");

  expect(turns()).toEqual([
    {
      author: "You",
      body: "Who lit the lamp on the storm night?",
      model: false,
      calls: null,
    },
    {
      author: "Planner",
      body: "Mara lit it, by the log.",
      model: true,
      calls: "1 tool call · read",
    },
  ]);
  // The icon identifies the topic, and its full name fits in the tab.
  expect(text(".tab[data-active='true']")).toBe(
    "Who lit the lamp on the storm night?",
  );
  expect(text(".tab[data-active='true'] .tab-title")).toBe(
    "Who lit the lamp on the storm night?",
  );

  // Stored, signed with the stored request and the run's trace.
  const [topic] = (await listTopics(storage))._unsafeUnwrap();
  if (topic === undefined) throw new Error("no topic stored");
  expect(topic).toMatchObject({
    title: "Who lit the lamp on the storm night?",
    status: "open",
  });
  const { messages } = (await loadTopic(storage, topic.id))._unsafeUnwrap();
  expect(messages[1]?.author).toMatchObject({
    kind: "model",
    profile: "Planner",
    model: "reasoner",
    requestId: `talk-${topic.id}/step/000002`,
    trace: [`talk-${topic.id}/step/000001`, `talk-${topic.id}/step/000002`],
  });

  // The next turn carries the conversation.
  stub.script(streamed(["On the stair, at midnight."]));
  await type(
    query<HTMLTextAreaElement>(".composer textarea"),
    "Where was she?",
  );
  await click(send());
  await until(
    () => turns().length === 4 && !query("[aria-busy]"),
    "the second turn",
  );
  expect(turns().map((t) => t.body)).toEqual([
    "Who lit the lamp on the storm night?",
    "Mara lit it, by the log.",
    "Where was she?",
    "On the stair, at midnight.",
  ]);
  const third = stub.received[2];
  expect(
    (third?.messages as { role: string }[]).filter(
      (m) => m.role === "assistant",
    ),
  ).toHaveLength(2);

  // The topic is listed on Discussions.
  await click(query('.rail a[href="/talk"]'));
  await until(
    () => text(".topic-list").includes("Who lit the lamp on the storm night?"),
    "the topic on Discussions",
  );
});

test("closing a subject tab keeps its draft in memory without saving a topic link", async () => {
  await render("/talk");
  await startWorldTopic();
  await type(query<HTMLTextAreaElement>(".composer textarea"), "Never sent");
  expect(workspace.tabs.get().open).toEqual(["sheet:talk/world"]);
  await click(query(".tab[data-active='true'] .tab-close"));
  expect(services.talk.drafts.get().size).toBe(1);
  expect((await listTopics(storage))._unsafeUnwrap()).toEqual([]);
  await click(query('.rail a[href="/talk"]'));
  await until(() => query(".composer textarea") !== null);
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe(
    "Never sent",
  );
  await click(control("Discard draft"));
  expect(
    [...services.talk.unsent.get().values()].every(
      (value) => value.text === "",
    ),
  ).toBe(true);
});

test("resolve and archive close a topic to turns; reopen brings the composer back", async () => {
  const { topic } = await raise("The log and the storm disagree");
  await render(`/topic/${topic.id}`);
  await until(() => query(".topic-sheet") !== null, "the topic sheet");
  expect(text(".topic-started")).toContain("Raised by Planner");
  expect(turns()[0]).toMatchObject({ author: "Planner", model: true });

  await click(control("Resolve", ".topic-head"));
  await until(() => text(".topic-closed") !== "", "resolved");
  expect(query(".composer")).toBeNull();
  expect(text(".topic-closed")).toStartWith("Resolved ");
  expect(control("Reopen", ".topic-closed")).not.toBeNull();
  // A resolved topic leaves the inbox and is listed with the rest.
  const contradictions = storyContradictions(fixture).length;
  expect(services.talk.topics.get()[0]?.status).toBe("resolved");
  expect(query('.rail a[href="/talk"] .rail-count')).toBeNull();
  await showHalf(document, "World");
  expect(
    text('#sidebar-plan a[href="/world?at=contradictions"] .rail-count'),
  ).toBe(String(contradictions));
  await click(query('.rail a[href="/talk"]'));
  await until(() => query(".talk-page") !== null, "the discussions");
  // Out of the way, behind the filter.
  expect(query(".topic-row")).toBeNull();
  expect(text(".talk-page .empty")).toBe("Nothing open.");
  const closed = queryAll(".topic-filter").at(-1);
  expect(closed?.textContent).toBe("Closed 1");
  await click(closed ?? null);
  expect(closed?.getAttribute("aria-pressed")).toBe("true");
  expect(text(".topic-row-title")).toBe("The log and the storm disagree");

  // Reopen, then archive.
  await click(query(".topic-row-title"));
  await until(() => query(".topic-page") !== null, "the topic sheet");
  await click(control("Reopen", ".topic-closed"));
  await until(() => query(".composer") !== null, "the composer");
  await archive(topic.id);
  await until(() => text(".topic-closed") !== "", "archived");
  expect(text(".topic-closed")).toStartWith("Archived ");
  expect(
    (await loadTopic(storage, topic.id))._unsafeUnwrap().topic.status,
  ).toBe("archived");
});

test("old Inbox links reach raised discussions, and the sidebar the retained contradictions", async () => {
  const { topic } = await raise("The log and the storm disagree");
  const router = await render("/inbox");
  await until(() => query(".topic-row") !== null);
  expect(text(".topic-row-title")).toBe(topic.title);
  expect(text(".topic-row-about")).toContain("raised by Planner");
  expect(text(".tab[data-active='true'] .tab-title")).toBe("Discussions");
  await showHalf(document, "World");
  const continuity = query<HTMLAnchorElement>(
    '#sidebar-plan a[href="/world?at=contradictions"]',
  );
  expect(continuity?.textContent).toContain(
    String(storyContradictions(fixture).length),
  );
  await click(continuity);
  await until(() => router.state.location.pathname === "/world");
  expect(text(".sheet-title")).toBe("Contradictions");
  await act(async () => router.history.back());
  await until(() => router.state.location.pathname === "/inbox");
  await until(() => query(".topic-row") !== null);
  await click(query(".topic-row-title"));
  await until(() => router.state.location.pathname === `/topic/${topic.id}`);
});

test("a failed turn shows its error in the turn, and Try again answers it", async () => {
  const { topic } = await raise("The log and the storm disagree");
  await render(`/topic/${topic.id}`);
  await until(() => query(".composer") !== null, "the composer");
  stub.script(failure(503, "overloaded"));
  await type(query<HTMLTextAreaElement>(".composer textarea"), "Which is it?");
  await click(send());
  await until(() => query(".turn-failure") !== null, "the failure");
  expect(text(".turn-failure")).toContain("overloaded");
  expect(turns().map((t) => t.author)).toEqual(["Planner", "You", "Model"]);

  stub.script(streamed(["The scene is right; the log lies."]));
  await click(control("Try again", ".turn-failure"));
  await until(
    () => query(".turn-failure") === null && !query("[aria-busy]"),
    "the answer",
  );
  expect(turns().at(-1)).toMatchObject({
    author: "Planner",
    body: "The scene is right; the log lies.",
  });
});

test("without a model, Send says so and keeps what the writer wrote", async () => {
  const { topic } = await raise("The log and the storm disagree");
  await render(`/topic/${topic.id}`, keyValueStore());
  await until(() => query(".composer") !== null, "the composer");
  await type(query<HTMLTextAreaElement>(".composer textarea"), "Which is it?");
  await click(send());
  await until(() => query(".topic-error") !== null, "the error");
  expect(text(".topic-error")).toContain("No model is set up");
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe(
    "Which is it?",
  );
  expect(stub.received).toEqual([]);
});

test("Talk links straight to agent setup and keeps the unsent message", async () => {
  const { topic } = await raise("The log and the storm disagree");
  const router = await render(`/topic/${topic.id}`, keyValueStore());
  await until(() => query(".composer") !== null);
  await type(query<HTMLTextAreaElement>(".composer textarea"), "Which is it?");
  await click(control("Set up a model", ".composer"));
  await until(() => router.state.location.pathname === "/settings");
  expect(router.state.location.search).toEqual({ section: "defaults" });
  await act(async () => {
    const store = services.models.providers;
    store
      .save(updateProvider(store.get(), connection(PROFILE), ["agent"]))
      ._unsafeUnwrap();
    router.history.back();
  });
  await until(() => query(".composer") !== null);
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe(
    "Which is it?",
  );
  expect(control("Context", ".composer")).not.toBeNull();
  expect(control("Set up a model", ".composer")).toBeNull();
});

test("unsent writing survives moving to another tab and back", async () => {
  const router = await render("/inbox");
  await startWorldTopic();
  await until(() => query(".topic-sheet") !== null, "the topic sheet");
  const path = router.state.location.pathname;
  await type(
    query<HTMLTextAreaElement>(".composer textarea"),
    "My unsent message",
  );
  await act(() => router.navigate({ to: "/inbox" }));
  await until(() => query(".talk-page") !== null, "the inbox");
  await act(() => router.navigate({ to: path }));
  await until(() => query(".topic-sheet") !== null, "the topic again");
  expect(query(".topic-title-field")).toBeNull();
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe(
    "My unsent message",
  );
  // Nothing is stored for it meanwhile.
  expect((await listTopics(storage))._unsafeUnwrap()).toEqual([]);

  // A stored topic's composer keeps its text too, until it is sent.
  const { topic } = await raise("The log and the storm disagree");
  await act(() =>
    router.navigate({ to: "/topic/$topicId", params: { topicId: topic.id } }),
  );
  await until(() => query(".composer") !== null, "the stored topic");
  await type(
    query<HTMLTextAreaElement>(".composer textarea"),
    "Half a thought",
  );
  await act(() => router.navigate({ to: "/inbox" }));
  await until(() => query(".talk-page") !== null, "the inbox");
  await act(() =>
    router.navigate({ to: "/topic/$topicId", params: { topicId: topic.id } }),
  );
  await until(() => query(".composer") !== null, "the stored topic again");
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe(
    "Half a thought",
  );
  stub.script(streamed(["Noted."]));
  await click(send());
  await until(() => turns().length === 3 && !query("[aria-busy]"), "the turn");
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe("");
  expect(turns().map((t) => t.body)).toEqual([
    "The log says calm; the scene says gale.",
    "Half a thought",
    "Noted.",
  ]);
});

test("the writer's message shows while the model's turn runs", async () => {
  const { topic } = await raise("The log and the storm disagree");
  await render(`/topic/${topic.id}`);
  await until(() => query(".composer") !== null, "the composer");
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  stub.script(async (body) => {
    await held;
    return streamed(["Answered."])(body);
  });
  await type(query<HTMLTextAreaElement>(".composer textarea"), "Which is it?");
  await click(send());
  await until(() => query("[aria-busy]") !== null, "the running turn");
  expect(turns().map((t) => [t.author, t.body])).toEqual([
    ["Planner", "The log says calm; the scene says gale."],
    ["You", "Which is it?"],
    ["Planner", ""],
  ]);
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe("");
  release();
  await until(() => !query("[aria-busy]"), "the answer");
  expect(turns().at(-1)?.body).toBe("Answered.");
});

/** Holds the next model reply until `release` is called. */
function heldReply(text: string) {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  stub.script(async (body) => {
    await held;
    return streamed([text])(body);
  });
  return () => release();
}

test("text typed during a new topic's first turn stays in the composer", async () => {
  await render("/inbox");
  await startWorldTopic();
  await until(() => query(".topic-sheet") !== null, "the topic sheet");
  await type(
    query<HTMLTextAreaElement>(".composer textarea"),
    "First question",
  );
  const release = heldReply("First answer.");
  await click(send());
  await until(() => query("[aria-busy]") !== null, "the running turn");
  await type(
    query<HTMLTextAreaElement>(".composer textarea"),
    "My next thought while I wait",
  );
  release();
  await until(
    () => !query("[aria-busy]") && turns().length === 2,
    "the first answer",
  );
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe(
    "My next thought while I wait",
  );
  expect(query<HTMLInputElement>(".topic-title-field")?.value).toBe(
    "First question",
  );
});

test("going away and back during a turn shows the writer's message once", async () => {
  const { topic } = await raise("The log and the storm disagree");
  const router = await render(`/topic/${topic.id}`);
  await until(() => query(".composer") !== null, "the composer");
  const release = heldReply("Answered.");
  await type(query<HTMLTextAreaElement>(".composer textarea"), "Which is it?");
  await click(send());
  await until(() => query("[aria-busy]") !== null, "the running turn");
  await act(() => router.navigate({ to: "/inbox" }));
  await until(() => query(".talk-page") !== null, "the inbox");
  await act(() =>
    router.navigate({ to: "/topic/$topicId", params: { topicId: topic.id } }),
  );
  await until(
    () => query("[aria-busy]") !== null && turns().length >= 3,
    "the running topic",
  );
  // Let the reload of the stored writer message land.
  await settle();
  await settle();
  expect(turns().map((t) => [t.author, t.body])).toEqual([
    ["Planner", "The log says calm; the scene says gale."],
    ["You", "Which is it?"],
    ["Planner", ""],
  ]);
  release();
  await until(() => !query("[aria-busy]"), "the answer");
  expect(turns().map((t) => t.body)).toEqual([
    "The log says calm; the scene says gale.",
    "Which is it?",
    "Answered.",
  ]);
});

test("an edit the model makes in a topic shows in the bible at once", async () => {
  const { topic } = await raise("The log and the storm disagree");
  await render(`/topic/${topic.id}`);
  await until(() => query(".composer") !== null, "the composer");
  stub.script(
    streamedToolCalls({
      name: "write",
      args: {
        events: [{ ref: "event:storm", summary: "One night of gale." }],
      },
    }),
    streamed(["Done."]),
  );
  await type(
    query<HTMLTextAreaElement>(".composer textarea"),
    "Make it one night.",
  );
  await click(send());
  await until(() => !query("[aria-busy]") && turns().length === 3, "the turn");
  const summary = () => {
    const state = services.bible.state.get();
    return state.kind === "ready"
      ? state.story.timeline.events.find((e) => e.id === "storm")?.summary
      : undefined;
  };
  await until(() => summary() === "One night of gale.", "the bible to update");
});

// ------------------------------------------------------------- agent slip

/** Starts a world topic from "New topic", sends `message`, and waits. */
async function newTopic(title: string, message: string) {
  await startWorldTopic();
  await type(query<HTMLTextAreaElement>(".composer textarea"), message);
  const before = turns().length;
  await click(send());
  await until(
    () => turns().length === before + 2 && !query("[aria-busy]"),
    "the first turn",
  );
  await act(() =>
    services.talk.rename(services.talk.topics.get()[0]?.id ?? "", title),
  );
}

/** Sends `message` in the open topic and waits for the model's answer. */
async function say(message: string) {
  const before = turns().length;
  await type(query<HTMLTextAreaElement>(".composer textarea"), message);
  await click(send());
  await until(
    () => turns().length === before + 2 && !query("[aria-busy]"),
    "the turn",
  );
}

const entries = () => queryAll(".turns > .turn-entry");
const slip = () => query(".topic-slip");
const slipField = (label: string) =>
  query<HTMLTextAreaElement>(`.topic-slip textarea[aria-label="${label}"]`);
const sentPart = (label: string) =>
  query(`.topic-slip [aria-label="${label}"]`)?.textContent ?? "";
const chat = (index: number) =>
  (stub.received[index]?.messages ?? []) as { role: string; content: string }[];
const lastRequest = () => stub.received.length - 1;

test("Talk sends no output limit, with one saved for its own agent or for Writing", async () => {
  await render(
    "/inbox",
    keyValueStore({
      "worldcrafter:w1:backend-profile": JSON.stringify({
        ...PROFILE,
        sampler: { max_tokens: 400 },
      }),
      "worldcrafter:w1:backend-profile:agent": JSON.stringify({
        ...PROFILE,
        name: "editor",
        sampler: { max_tokens: 840 },
      }),
    }),
  );
  stub.script(streamed(["Mara did."]), streamed(["At dusk."]));
  await newTopic("The lamp", "Who lit the lamp?");
  expect(stub.received[0]).not.toHaveProperty("max_tokens");
  await act(async () => {
    const store = services.models.providers;
    store
      .save(selectModel(store.get(), "agent", initialModel("prose"), ""))
      ._unsafeUnwrap();
  });
  await say("When?");
  expect(stub.received[1]).not.toHaveProperty("max_tokens");
});

test("a model turn's Request opens its agent slip in the side column", async () => {
  await render("/inbox");
  stub.script(
    streamedToolCalls({ name: "read", args: { refs: ["scene:storm-night"] } }),
    streamed(["Mara lit it."]),
  );
  await newTopic("Who lit the lamp?", "Who lit the lamp on the storm night?");

  // Only the model's turn has a request to read.
  const [writer, model] = entries();
  expect(control("Request", ".turns > .turn-entry:first-child")).toBeNull();
  expect(writer?.querySelector(".turn-action")).toBeNull();
  const request = model?.querySelector<HTMLElement>(".turn-action");
  expect(request?.textContent).toBe("Request");
  await click(request ?? null);
  await until(() => slip()?.querySelector(".agent-slip") != null, "the slip");

  // The slip is in the page's side column, and nowhere else.
  expect(queryAll(".topic-slip")).toHaveLength(1);
  expect(query(".page-frame > .topic-slip")).toBe(slip());
  expect(request?.getAttribute("aria-expanded")).toBe("true");
  expect(text(".topic-slip .request-slip-title")).toBe("Turn 1");

  // What the first model call sent: its system prompt, parameters and packet.
  const system = chat(0)[0];
  expect(system?.role).toBe("system");
  expect(sentPart("System prompt")).toBe(system?.content ?? "missing");
  expect(sentPart("System prompt")).toContain(
    'Its topic is "Who lit the lamp on the storm night?"',
  );
  const model0 = JSON.parse(sentPart("Model"));
  expect(model0).toMatchObject({
    model: "reasoner",
    temperature: 0.3,
    stream: true,
  });
  const writerMessage = chat(0).at(-1)?.content ?? "";
  expect(writerMessage).toStartWith(sentPart("Context packet"));
  expect(sentPart("Context packet")).not.toBe("");

  // Its tool calls, as made.
  const calls = queryAll(".topic-slip .slip-trace > li");
  expect(calls).toHaveLength(1);
  expect(text(".topic-slip .slip-call-name")).toBe("read");
  expect(text(".topic-slip .slip-call-args")).toBe("refs: scene:storm-night");

  // A record: no Send, and nothing in vermilion.
  expect(control("Send", ".topic-slip")).toBeNull();
  expect(query(".topic-slip .ai-segment")).toBeNull();

  await click(control("Close", ".topic-slip"));
  expect(slip()).toBeNull();
  expect(request?.getAttribute("aria-expanded")).toBe("false");
});

test("Context opens the next turn's slip; the composer's Send sends its edits", async () => {
  const keyValue = withProfile();
  await render("/inbox", keyValue);
  stub.script(streamed(["Mara lit it."]));
  await newTopic("Who lit the lamp?", "Who lit the lamp on the storm night?");

  // Context is on the composer alone: the next turn's slip, beside it.
  expect(control("Context", ".masthead")).toBeNull();
  await click(control("Context", ".composer"));
  await until(() => slipField("System prompt") !== null, "the next slip");
  expect(query(".page-frame > .topic-slip")).toBe(slip());
  expect(text(".topic-slip .request-slip-title")).toBe("Next turn");
  expect(text(".topic-slip")).toContain("Sent with your next message.");
  // Its Send is the composer's.
  expect(control("Send", ".topic-slip")).toBeNull();
  // Context puts it away and brings it back.
  await click(control("Context", ".composer"));
  expect(slip()).toBeNull();
  await click(control("Context", ".composer"));
  await until(() => slipField("System prompt") !== null, "the next slip");
  // Escape does too, from the focus the slip takes as it opens.
  expect(document.activeElement).toBe(slip());
  await act(async () => {
    slip()?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  expect(slip()).toBeNull();
  await click(control("Context", ".composer"));
  await until(() => slipField("System prompt") !== null, "the next slip");

  // Discard edits drops them.
  const prompt = slipField("System prompt")?.value ?? "";
  expect(prompt).toBe(chat(0)[0]?.content ?? "missing");
  await type(slipField("System prompt"), "Answer in one line.");
  expect(control("Context · edited", ".composer")).not.toBeNull();
  await click(control("Discard edits", ".topic-slip"));
  expect(slipField("System prompt")?.value).toBe(prompt);
  expect(control("Context", ".composer")).not.toBeNull();

  // A sampler that isn't a JSON object holds Send.
  const sampler = () =>
    query<HTMLTextAreaElement>('.topic-slip [data-role="model"] textarea');
  await type(
    query<HTMLTextAreaElement>(".composer textarea"),
    "And the keeper?",
  );
  await type(sampler(), "{");
  expect(send()?.disabled).toBe(true);
  expect(send()?.title).toBe("Fix what the model will see first.");

  // A sampler for this session and an edited packet, sent with the message.
  await type(sampler(), '{ "temperature": 0.9 }');
  await type(slipField("Context packet"), "Only the storm matters.");
  expect(send()?.disabled).toBe(false);
  stub.script(streamed(["Ivo kept the log."]));
  await click(send());
  await until(
    () => turns().length === 4 && !query("[aria-busy]"),
    "the second turn",
  );
  const sent = stub.received[lastRequest()];
  expect(sent?.temperature).toBe(0.9);
  expect(chat(lastRequest()).at(-1)?.content).toBe(
    "Only the storm matters.\n\n# The writer says\n\nAnd the keeper?",
  );

  // The slip starts again from what the session now sends.
  await until(
    () => control("Context", ".composer") !== null,
    "the edits to be sent",
  );
  expect(JSON.parse(sampler()?.value ?? "null")).toEqual({ temperature: 0.9 });
  expect(slipField("Context packet")?.value).not.toBe(
    "Only the storm matters.",
  );
  // "This session" saved no profile default.
  expect(keyValue.getItem("worldcrafter:w1:agent-defaults")).toBeNull();

  // The packet edit was for that turn only.
  stub.script(streamed(["Yes."]));
  await say("Was it windy?");
  expect(chat(lastRequest()).at(-1)?.content).not.toStartWith(
    "Only the storm matters.",
  );
  expect(stub.received[lastRequest()]?.temperature).toBe(0.9);
});

test("a profile-default prompt edit reaches the next new topic", async () => {
  const keyValue = withProfile();
  await render("/inbox", keyValue);
  stub.script(streamed(["Mara lit it."]));
  await newTopic("Who lit the lamp?", "Who lit the lamp on the storm night?");

  await click(control("Context", ".composer"));
  await until(() => slipField("System prompt") !== null, "the next slip");
  const prompt = slipField("System prompt")?.value ?? "";
  const topicPart = prompt.slice(prompt.indexOf("\n\n# This talk page\n"));
  expect(topicPart).toContain("Who lit the lamp on the storm night?");
  await type(
    slipField("System prompt"),
    `Answer as the lighthouse keeper would.${topicPart}`,
  );
  await click(
    queryAll(".topic-slip input[type=radio]").find(
      (input) => input.parentElement?.textContent === "Profile default",
    ) ?? null,
  );
  expect(text(".topic-slip")).toContain(
    "Changes the prompt for every new session with this profile.",
  );
  stub.script(streamed(["As you say."]));
  await say("Go on.");
  // This topic sends it, with its own part.
  expect(chat(lastRequest())[0]?.content).toBe(
    `Answer as the lighthouse keeper would.${topicPart}`,
  );

  // A new topic starts from the default, with its own part and not this one's.
  await startWorldTopic();
  await until(
    () =>
      query(".composer textarea") !== null &&
      query(".topic-title-field") === null,
    "a new topic",
  );
  await type(
    query<HTMLTextAreaElement>(".composer textarea"),
    "Who keeps the log?",
  );
  // Its next-turn slip shows it before the first Send, title and all.
  await click(control("Context", ".composer"));
  await until(
    () =>
      slipField("System prompt")?.value.includes("Who keeps the log?") ?? false,
    "the new topic's slip",
  );
  expect(slipField("System prompt")?.value).toStartWith(
    "Answer as the lighthouse keeper would.\n\n# This talk page\n",
  );
  stub.script(streamed(["Ivo does."]));
  await click(send());
  await until(() => turns().length === 2 && !query("[aria-busy]"), "the turn");
  const system = chat(lastRequest())[0]?.content ?? "";
  expect(system).toStartWith(
    "Answer as the lighthouse keeper would.\n\n# This talk page\n",
  );
  expect(system).toContain('Its topic is "Who keeps the log?"');
  expect(system).not.toContain("Who lit the lamp?");
  expect(system.split("# This talk page")).toHaveLength(2);
});

test("following a reference in a turn's slip opens its record, and the slip stays open", async () => {
  const router = await render("/inbox");
  stub.script(
    streamedToolCalls({ name: "read", args: { refs: ["actor:mara"] } }),
    streamed(["Mara is the keeper's daughter."]),
  );
  await newTopic("Who is Mara?", "Tell me about Mara.");
  const topicPath = router.state.location.pathname;
  await click(entries()[1]?.querySelector(".turn-action") ?? null);
  await until(() => query(".topic-slip .slip-reference") !== null, "the slip");

  const reference = query(".topic-slip .slip-reference");
  expect(reference?.textContent).toBe("Mara");
  await click(reference);
  await until(
    () => router.state.location.pathname === "/world",
    "the World tab",
  );
  expect(router.state.location.search).toEqual({ at: "actor:mara" });
  await until(
    () => query<HTMLInputElement>(".sheet-title")?.value === "Mara",
    "Mara's article",
  );

  // Back on the topic, its slip is still open on the same turn.
  await act(() => router.navigate({ to: topicPath }));
  await until(() => query(".topic-slip .agent-slip") !== null, "the slip");
  expect(text(".topic-slip .request-slip-title")).toBe("Turn 1");
  expect(
    entries()[1]?.querySelector(".turn-action")?.getAttribute("aria-expanded"),
  ).toBe("true");
});

/** A profile set up, and a browser that refuses to store agent defaults while `refuse.on`. */
function refusingDefaults() {
  const inner = withProfile();
  const refuse = { on: true };
  const keyValue: KeyValueStore = {
    getItem: (key) => inner.getItem(key),
    setItem: (key, value) => {
      if (refuse.on && key.endsWith(":agent-defaults")) {
        throw new Error("quota exceeded");
      }
      inner.setItem(key, value);
    },
  };
  return { keyValue, refuse };
}

/** Edits the open next-turn slip's prompt as the profile default, and its packet. */
async function editAsDefault(prompt: string, context: string) {
  await type(slipField("System prompt"), prompt);
  await click(
    queryAll(".topic-slip input[type=radio]").find(
      (input) => input.parentElement?.textContent === "Profile default",
    ) ?? null,
  );
  await type(slipField("Context packet"), context);
}

test("an instruction added after the topic's part is kept in the profile default", async () => {
  const keyValue = withProfile();
  await render("/inbox", keyValue);
  stub.script(streamed(["Mara lit it."]));
  await newTopic("Who lit the lamp?", "Who lit the lamp on the storm night?");
  await click(control("Context", ".composer"));
  await until(() => slipField("System prompt") !== null, "the next slip");
  const prompt = slipField("System prompt")?.value ?? "";
  const added = "Always answer in exactly one sentence.";
  await type(slipField("System prompt"), `${prompt}\n\n${added}`);
  await click(
    queryAll(".topic-slip input[type=radio]").find(
      (input) => input.parentElement?.textContent === "Profile default",
    ) ?? null,
  );
  stub.script(streamed(["Mara."]));
  await say("Go on.");
  expect(chat(lastRequest())[0]?.content).toBe(`${prompt}\n\n${added}`);

  // Renamed, the topic's session keeps its part under the old title. A
  // second default edit keeps the instruction the first one added.
  const title = query<HTMLInputElement>(".topic-title-field");
  await type(title, "Who lit it?");
  await act(async () => {
    title?.focus();
    title?.blur();
  });
  await until(
    () => text(".tab[data-active='true'] .tab-title") === "Who lit it?",
    "the rename",
  );
  await until(
    () => slipField("System prompt")?.value === `${prompt}\n\n${added}`,
    "the next slip",
  );
  await type(slipField("System prompt"), `Be concise.\n${prompt}\n\n${added}`);
  await click(
    queryAll(".topic-slip input[type=radio]").find(
      (input) => input.parentElement?.textContent === "Profile default",
    ) ?? null,
  );
  stub.script(streamed(["Mara."]));
  await say("Again.");

  // The default keeps both, without this topic's part.
  const profilePart = `Be concise.\n${prompt.slice(0, prompt.indexOf("\n\n# This talk page\n"))}`;
  stub.script(streamed(["Ivo does."]));
  await newTopic("Who keeps the log?", "Who keeps the log?");
  const system = chat(lastRequest())[0]?.content ?? "";
  expect(system).toStartWith(
    `${profilePart}\n\n${added}\n\n# This talk page\n`,
  );
  expect(system).toContain('Its topic is "Who keeps the log?"');
  expect(system).not.toContain("Who lit the lamp?");
});

test("an instruction added on the next line can be saved as the default again and again", async () => {
  await render("/inbox");
  stub.script(streamed(["Mara lit it."]));
  await newTopic("Who lit the lamp?", "Who lit the lamp on the storm night?");
  await click(control("Context", ".composer"));
  await until(() => slipField("System prompt") !== null, "the next slip");
  const prompt = slipField("System prompt")?.value ?? "";
  const profilePart = prompt.slice(0, prompt.indexOf("\n\n# This talk page\n"));
  const added = "Always answer in exactly one sentence.";
  const asDefault = () =>
    click(
      queryAll(".topic-slip input[type=radio]").find(
        (input) => input.parentElement?.textContent === "Profile default",
      ) ?? null,
    );

  await type(slipField("System prompt"), `${prompt}\n${added}`);
  await asDefault();
  stub.script(streamed(["Mara."]));
  await say("Go on.");
  expect(chat(lastRequest())[0]?.content).toBe(`${prompt}\n${added}`);

  // The session now holds the instruction on the line after its part.
  await until(
    () => slipField("System prompt")?.value === `${prompt}\n${added}`,
    "the next slip",
  );
  await type(slipField("System prompt"), `Be concise.\n${prompt}\n${added}`);
  await asDefault();
  stub.script(streamed(["Mara."]));
  await say("Again.");
  expect(query(".topic-error")).toBeNull();
  expect(chat(lastRequest())[0]?.content).toBe(
    `Be concise.\n${prompt}\n${added}`,
  );

  // A new topic gets both, with only its own part.
  stub.script(streamed(["Ivo does."]));
  await newTopic("Who keeps the log?", "Who keeps the log?");
  const system = chat(lastRequest())[0]?.content ?? "";
  expect(system).toStartWith(
    `Be concise.\n${profilePart}\n${added}\n\n# This talk page\n`,
  );
  expect(system).not.toContain("Who lit the lamp?");
});

test("a refused profile default sends nothing, and the message and edits can be sent again", async () => {
  const { keyValue, refuse } = refusingDefaults();
  await render("/inbox", keyValue);

  // A new topic's first Send.
  await startWorldTopic();
  await until(() => query(".composer textarea") !== null, "the new topic");
  await type(query<HTMLTextAreaElement>(".composer textarea"), "Who lit it?");
  await click(control("Context", ".composer"));
  await until(
    () => slipField("System prompt")?.value.includes("Who lit it?") ?? false,
    "the next slip",
  );
  const prompt = slipField("System prompt")?.value ?? "";
  await editAsDefault(`${prompt}\n\nBe brief.`, "Only the storm matters.");
  await type(query<HTMLTextAreaElement>(".composer textarea"), "Who lit it?");
  await click(send());
  await until(() => query(".topic-error") !== null, "the refusal");
  expect(text(".topic-error")).toContain("quota exceeded");
  expect(stub.received).toHaveLength(0);
  expect((await listTopics(storage))._unsafeUnwrap()).toEqual([]);
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe(
    "Who lit it?",
  );
  expect(slipField("System prompt")?.value).toBe(`${prompt}\n\nBe brief.`);
  expect(slipField("Context packet")?.value).toBe("Only the storm matters.");

  // Sent again once the browser stores it: one message, with the edits.
  refuse.on = false;
  stub.script(streamed(["Mara lit it."]));
  await click(send());
  await until(() => turns().length === 2 && !query("[aria-busy]"), "the turn");
  expect(turns().map((t) => t.body)).toEqual(["Who lit it?", "Mara lit it."]);
  expect(chat(0)[0]?.content).toBe(`${prompt}\n\nBe brief.`);
  expect(chat(0).at(-1)?.content).toStartWith("Only the storm matters.");

  // An existing topic's next Send.
  refuse.on = true;
  await until(() => slipField("System prompt") !== null, "the next slip");
  const next = slipField("System prompt")?.value ?? "";
  await editAsDefault(`${next}\n\nName names.`, "Only the log matters.");
  await type(query<HTMLTextAreaElement>(".composer textarea"), "And Ivo?");
  await click(send());
  await until(() => query(".topic-error") !== null, "the refusal");
  expect(stub.received).toHaveLength(1);
  expect(turns()).toHaveLength(2);
  const [topic] = (await listTopics(storage))._unsafeUnwrap();
  expect(topic?.messages).toBe(2);
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe(
    "And Ivo?",
  );
  expect(slipField("System prompt")?.value).toBe(`${next}\n\nName names.`);
  expect(slipField("Context packet")?.value).toBe("Only the log matters.");

  refuse.on = false;
  stub.script(streamed(["He kept the log."]));
  await click(send());
  await until(() => turns().length === 4 && !query("[aria-busy]"), "the turn");
  expect(turns().map((t) => t.body)).toEqual([
    "Who lit it?",
    "Mara lit it.",
    "And Ivo?",
    "He kept the log.",
  ]);
  expect(chat(1)[0]?.content).toBe(`${next}\n\nName names.`);
  expect(chat(1).at(-1)?.content).toStartWith("Only the log matters.");
});

test("a saved unanswered question offers Try again on reopen and stores one pair", async () => {
  const { topic } = await raise("A saved question");
  const batch = storage.batch;
  let fail = true;
  storage.batch = (writes) => {
    if (
      fail &&
      writes.some(
        (w) => w.kind === "saveAgentRecord" && w.record.kind === "run",
      )
    ) {
      fail = false;
      return errAsync({
        kind: "failure",
        operation: "save",
        message: "Interrupted before run",
        cause: null,
      });
    }
    return batch(writes);
  };
  // Leave a durable question before opening a fresh app session. The app's connection
  // fixture deliberately cannot reopen a closed adapter after a storage failure.
  const interrupted = await createTalk({
    storage,
    model: () => ({ binding: { profile: PROFILE }, label: "Planner" }),
  }).send(topic.id, "Which is it?");
  expect(interrupted.isErr()).toBe(true);
  expect(fail).toBe(false);
  storage.batch = batch;
  await render(`/topic/${topic.id}`);
  await until(
    () => query(".turn-failure") !== null,
    "reopened recovery control",
  );
  expect(control("Try again", ".turn-failure")).not.toBeNull();
  expect(stub.received).toHaveLength(0);
  stub.script(streamed(["The answer."]));
  await click(control("Try again", ".turn-failure"));
  await until(
    () => !query(".turn-failure") && !query("[aria-busy]"),
    "recovered answer",
  );
  const stored = (await loadTopic(storage, topic.id))._unsafeUnwrap();
  expect(stored.messages.map((m) => m.body)).toEqual([
    "The log says calm; the scene says gale.",
    "Which is it?",
    "The answer.",
  ]);
  expect(stub.received).toHaveLength(1);
});

for (const later of [false, true])
  test(`a saved ${later ? "later" : "first"} request consumes its edits and retry preserves the next draft`, async () => {
    const app = createAppTalk({
      storage,
      profile: createStore(PROFILE),
      defaults: createAgentDefaultsStore(keyValueStore(), "test"),
      readOnly: false,
    });
    const id = app.draft({ kind: "world" });
    app.setUnsent(id, { title: "Ferry" });
    if (later) {
      stub.script(streamed(["Yes"]));
      expect(await app.start(id, "Ferry", "Ready?")).toBe(true);
    }
    app.showSlip(id, { kind: "next" });
    const current = () => app.nextTurns.get().get(id);
    const edit = async (context: string) => {
      await until(() => current()?.kind === "ready", "next turn");
      const next = current();
      if (next?.kind !== "ready") throw Error("Not ready");
      app.setNextDraft(id, { ...next.draft, context });
    };
    await edit("First edit");
    const batch = storage.batch;
    storage.batch = (writes) =>
      writes.some(
        (w) => w.kind === "saveAgentRecord" && w.record.kind === "run",
      )
        ? errAsync({
            kind: "failure",
            operation: "save",
            message: "interrupted",
            cause: null,
          })
        : batch(writes);
    expect(
      await (later ? app.send(id, "Why?") : app.start(id, "Ferry", "Why?")),
    ).toBe(false);
    storage.batch = batch;
    expect(nextEdited(current())).toBe(false);
    expect(
      (
        await createTalk({
          storage,
          model: () => ({ binding: { profile: PROFILE }, label: "Local" }),
        }).send(id, "More")
      )._unsafeUnwrapErr(),
    ).toMatchObject({ kind: "turn_stopped", reason: "unanswered" });
    await edit("Second edit");
    stub.script(streamed(["Because"]));
    await app.resume(id);
    expect(nextEdited(current())).toBe(true);
    expect(current()).toMatchObject({ draft: { context: "Second edit" } });
    expect(chat(Number(later)).at(-1)?.content).toStartWith("First edit");
    stub.script(streamed(["Again"]));
    expect(await app.send(id, "More")).toBe(true);
    expect(chat(Number(later) + 1).at(-1)?.content).toStartWith("Second edit");
  });

test("a message sent during a turn shows at once and is answered in that turn", async () => {
  const { topic } = await raise("Who should leave?");
  await render(`/topic/${topic.id}`);
  await until(() => query(".composer") !== null, "composer");
  stub.script(
    streamedToolCalls({ name: "search", args: {} }),
    streamed(["Ivo, then."]),
  );
  // The first answer is held until the writer has added something.
  const release = Promise.withResolvers<void>();
  let held = false;
  const { batch } = storage;
  storage.batch = (writes, origin) => {
    const step = writes.some(
      (w) => w.kind === "saveAgentRecord" && w.record.kind === "step",
    );
    if (!step || held) return batch(writes, origin);
    held = true;
    return ResultAsync.fromSafePromise(release.promise).andThen(() =>
      batch(writes, origin),
    );
  };
  const box = () => query<HTMLTextAreaElement>(".composer textarea");
  await type(box(), "Who goes?");
  await click(send());
  await until(() => held, "the first answer");
  await type(box(), "Not Mara.");
  await click(control("Add", ".composer"));
  await until(() => turns().some(({ body }) => body === "Not Mara."), "added");
  expect(query("[aria-busy]")).not.toBeNull();
  release.resolve();
  await until(() => !query("[aria-busy]"), "the answer");
  expect(turns().map(({ body }) => body)).toEqual([
    "The log says calm; the scene says gale.",
    "Who goes?",
    "Not Mara.",
    "Ivo, then.",
  ]);
  expect(stub.received).toHaveLength(2);
  expect(chat(1).at(-1)?.content).toContain("Not Mara.");
});

test("a turn that removes something goes on, and shows every call it made", async () => {
  const { topic } = await raise("Who should leave?");
  await render(`/topic/${topic.id}`);
  await until(() => query(".composer") !== null, "composer");
  stub.script(
    streamedToolCalls(
      { name: "remove", args: { refs: ["actor:mara"] } },
      { name: "search", args: {} },
    ),
    streamed(["She is out."]),
  );
  await type(query<HTMLTextAreaElement>(".composer textarea"), "Remove Mara");
  await click(send());
  await until(() => turns().length === 3 && !query("[aria-busy]"), "removal");
  expect(turns()[2]?.body).toBe("She is out.");
  expect(query(".turn-model .notice")).toBeNull();
  expect(text(".turn-calls")).toContain("Removed actor:mara.");
  expect(text(".turn-calls")).not.toContain("Failed");
  expect(stub.received).toHaveLength(2);
  expect(query(".turn-failure")).toBeNull();
});

for (const later of [false, true])
  test(`a refused ${later ? "later" : "first"} send keeps writing typed while checking the failed save`, async () => {
    const app = createAppTalk({
      storage,
      profile: createStore(PROFILE),
      defaults: createAgentDefaultsStore(keyValueStore(), "test"),
      readOnly: false,
    });
    const id = app.draft({ kind: "world" });
    if (later) {
      stub.script(streamed(["Yes"]));
      expect(await app.start(id, "Ferry", "Ready?")).toBe(true);
    }
    const batch = storage.batch;
    storage.batch = (writes) =>
      writes.some((w) => w.kind === "saveTalkRecord")
        ? errAsync({
            kind: "failure",
            operation: "save",
            message: "Question refused",
            cause: null,
          })
        : batch(writes);
    const list = storage.talkRecords.listOfKind;
    let reading = false;
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    storage.talkRecords.listOfKind = (kind) =>
      list(kind).map(async (records) => {
        reading = true;
        await held;
        return records;
      });
    app.setUnsent(id, { text: "First thought" });
    const sent = later
      ? app.send(id, "First thought")
      : app.start(id, "Ferry", "First thought");
    await until(() => reading, "checking the failed send");
    const busy = app.running.get().has(id);
    app.setUnsent(id, { text: "Second thought" });
    release();
    expect(await sent).toBe(false);
    expect(app.unsent.get().get(id)?.text).toBe(
      "First thought\n\nSecond thought",
    );
    expect(busy).toBe(true);
    expect(app.running.get().has(id)).toBe(false);
    expect(stub.received).toHaveLength(Number(later));
  });

test("a failed topic list refresh cannot return a committed first question to the composer", async () => {
  const app = createAppTalk({
    storage,
    profile: createStore(PROFILE),
    defaults: createAgentDefaultsStore(keyValueStore(), "test"),
    readOnly: false,
  });
  const id = app.draft({ kind: "world" });
  app.setUnsent(id, { title: "Ferry", text: "Ready?" });
  storage.talkRecords.listOfKind = () =>
    errAsync({
      kind: "failure",
      operation: "list",
      message: "Cannot list topics",
      cause: null,
    });
  stub.script(streamed(["Yes"]));
  expect(await app.start(id, "Ferry", "Ready?")).toBe(true);
  expect(app.views.get().get(id)?.messages).toHaveLength(2);
  expect(app.drafts.get().has(id)).toBe(false);
  expect(app.unsent.get().get(id)).toEqual({ title: "", text: "" });
  expect(stub.received).toHaveLength(1);
});

test("a first question can be renamed while waiting and after its answer without changing its request or identity", async () => {
  const router = await render("/talk");
  await until(() => query(".composer textarea") !== null);
  await type(
    query<HTMLTextAreaElement>(".composer textarea"),
    "Original question 🧑🏽‍🚀",
  );
  const release = heldReply("Answer.");
  await click(send());
  await until(
    () => query("[aria-busy]") !== null && query(".topic-title-field") !== null,
  );
  const [topic] = (await listTopics(storage))._unsafeUnwrap();
  if (!topic) throw Error("No saved question");
  const originalRoute = router.state.location.pathname;
  expect(originalRoute).toBe(`/topic/${topic.id}`);
  // The tab it was written in is the discussion now.
  expect(workspace.tabs.get().open).toEqual([`sheet:topic/${topic.id}`]);
  const rename = async (value: string) => {
    const title = query<HTMLInputElement>(".topic-title-field");
    await type(title, value);
    await act(() => {
      title?.focus();
      title?.blur();
    });
    await until(
      () => services.talk.views.get().get(topic.id)?.topic.title === value,
    );
  };
  await rename("Waiting title 🐉");
  release();
  await until(() => !query("[aria-busy]") && turns().length === 2);
  expect(query<HTMLInputElement>(".topic-title-field")?.value).toBe(
    "Waiting title 🐉",
  );
  expect(chat(0)[0]?.content).toContain(
    'Its topic is "Original question 🧑🏽‍🚀"',
  );
  await rename("Finished title");
  expect(router.state.location.pathname).toBe(originalRoute);
  await act(() => router.navigate({ to: "/talk" }));
  await until(() => query(".talk-page") !== null);
  expect(query(".composer")).not.toBeNull();
  expect(text(".topic-row-title")).toBe("Finished title");
  await click(control("Finished title", ".topic-list"));
  await until(() => query(".topic-title-field") !== null);
  expect(query<HTMLInputElement>(".topic-title-field")?.value).toBe(
    "Finished title",
  );
  expect(stub.received).toHaveLength(1);
});

test("whitespace cannot send; Unicode first-message titles and browser reload keep only the subject link", async () => {
  const savedTabs = withProfile();
  await render("/talk", savedTabs);
  await until(() => query(".composer textarea") !== null);
  await type(query<HTMLTextAreaElement>(".composer textarea"), " \n\t　");
  expect(send()?.disabled).toBe(true);
  await type(query<HTMLTextAreaElement>(".composer textarea"), "未送信 🧑🏽‍🚀");
  const target = new EventTarget();
  const remove = protectBrowserUnload(services, target);
  const unload = new Event("beforeunload", { cancelable: true });
  target.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);
  expect(preventDeparture(services, "switching versions")).toContain(
    "unsent discussion",
  );
  expect(workspace.tabs.get().open).toEqual(["sheet:talk/world"]);
  remove();
  act(() => root?.unmount());
  container?.remove();
  await render("/talk", savedTabs);
  await until(() => query(".composer textarea") !== null);
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe("");
  expect(text(".page")).not.toContain("not saved");
  expect((await listTopics(storage))._unsafeUnwrap()).toEqual([]);
  expect(stub.received).toHaveLength(0);
});

test("an old missing draft and a failed topic read have different recovery controls", async () => {
  await render("/topic/old-unsent-draft");
  await until(() => text(".page-empty").includes("was not saved"));
  expect(control("Start a discussion")).not.toBeNull();
  expect(control("Try again", ".page-empty")).toBeNull();
  const { topic } = await raise("Stored topic");
  const app = createAppTalk({
    storage,
    profile: createStore(PROFILE),
    defaults: createAgentDefaultsStore(keyValueStore(), "test"),
    readOnly: false,
  });
  const records = storage.talkRecords;
  const load = records.listForTopic;
  records.listForTopic = () =>
    errAsync({
      kind: "failure",
      operation: "load",
      message: "Unreadable record",
      cause: null,
    });
  await act(() => app.open(topic.id));
  expect(app.missing.get().has(topic.id)).toBe(false);
  expect(app.readErrors.get().get(topic.id)).toContain("Unreadable record");
  records.listForTopic = load;
  await act(() => app.open(topic.id));
  expect(app.views.get().get(topic.id)?.topic.title).toBe("Stored topic");
  expect(app.readErrors.get().has(topic.id)).toBe(false);
});

test("a failed first-request refresh preserves authored edits instead of sending defaults", async () => {
  const app = createAppTalk({
    storage,
    profile: createStore(PROFILE),
    defaults: createAgentDefaultsStore(keyValueStore(), "test"),
    readOnly: false,
  });
  const id = app.draft({ kind: "world" });
  app.setUnsent(id, { text: "Question" });
  app.showSlip(id, { kind: "next" });
  await until(() => app.nextTurns.get().get(id)?.kind === "ready");
  const next = app.nextTurns.get().get(id);
  if (next?.kind !== "ready") throw Error("Missing preview");
  app.setNextDraft(id, {
    ...next.draft,
    systemPrompt: "My authored system prompt",
  });
  const list = storage.storyRecords.list;
  storage.storyRecords.list = () =>
    errAsync({
      kind: "failure",
      operation: "load",
      message: "Read refused",
      cause: null,
    });
  expect(await app.start(id, "Question", "Question")).toBe(false);
  expect(app.nextTurns.get().get(id)).toMatchObject({
    draft: { systemPrompt: "My authored system prompt" },
  });
  expect(app.unsent.get().get(id)?.text).toBe("Question");
  expect(stub.received).toHaveLength(0);
  storage.storyRecords.list = list;
  expect((await listTopics(storage))._unsafeUnwrap()).toEqual([]);
  stub.script(streamed(["Answer"]));
  expect(await app.start(id, "Question", "Question")).toBe(true);
  expect(chat(0)[0]?.content).toBe("My authored system prompt");
});

test("Ctrl+Enter sends a Unicode first question without a title field", async () => {
  await render("/talk");
  await until(() => query(".composer textarea") !== null);
  const question = " \n 日本語  🧑🏽‍🚀\t é ";
  await type(query<HTMLTextAreaElement>(".composer textarea"), question);
  stub.script(streamed(["Answer"]));
  await act(() =>
    query(".composer textarea")?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  await until(() => turns().length === 2 && !query("[aria-busy]"));
  const [topic] = (await listTopics(storage))._unsafeUnwrap();
  expect(topic?.title).toBe("日本語 🧑🏽‍🚀 é");
  expect(
    (await loadTopic(storage, topic?.id ?? ""))._unsafeUnwrap().messages[0]
      ?.body,
  ).toBe(question.trim());
  expect(chat(0)[0]?.content).toContain('Its topic is "日本語 🧑🏽‍🚀 é"');
});

test("a question can be discarded once there is one", async () => {
  await render("/talk");
  await until(() => query(".composer textarea") !== null);
  const field = () => query<HTMLTextAreaElement>(".composer textarea");
  // The placeholder is the label, for everyone.
  expect(field()?.placeholder).toBe("Start a discussion about the world");
  expect(field()?.getAttribute("aria-label")).toBe(
    "Start a discussion about the world",
  );
  expect(control("Discard draft")).toBeNull();
  await type(field(), "Remember");
  await click(control("Discard draft"));
  await until(() => field()?.value === "");
  expect(control("Discard draft")).toBeNull();
});

test("discussions of one kind need no heading, and a row opens its menu by ⋯ and right-click", async () => {
  await raise("The log and the storm disagree");
  await render("/topics");
  await until(() => query(".topic-row") !== null);
  expect(query(".topic-group")).toBeNull();
  // Nothing is closed, so there is nothing to filter.
  expect(query(".topic-filters")).toBeNull();
  const items = () =>
    [...document.querySelectorAll('[role="menuitem"] .menu-label')].map(
      (item) => item.textContent,
    );
  await click(query(".topic-row [aria-haspopup=menu]"));
  expect(items()).toContain("Rename");
  await act(async () => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  expect(items()).toEqual([]);
  await act(async () => {
    query(".topic-row")?.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
    );
  });
  // Renamed where it stands.
  await click(
    [...document.querySelectorAll('[role="menuitem"]')].find(
      (item) => item.querySelector(".menu-label")?.textContent === "Rename",
    ) ?? null,
  );
  const name = query<HTMLInputElement>(".topic-row input");
  expect(name?.value).toBe("The log and the storm disagree");
  await type(name, "Calm or gale");
  await act(async () => {
    name?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await until(() => text(".topic-row-title") === "Calm or gale", "the name");
});

test("a failed rename remains editable when closing the topic", async () => {
  const { topic } = await raise("Old name");
  await render(`/topic/${topic.id}`);
  await until(() => query(".topic-title-field") !== null);
  const title = query<HTMLInputElement>(".topic-title-field");
  const { batch } = storage;
  storage.batch = () =>
    errAsync({
      kind: "ownership_conflict",
      message: "Another record holds that name.",
    });
  await act(() => title?.focus());
  await type(title, "Refused name");
  await act(() => title?.blur());
  await until(() => text(".topic-error").includes("Another record holds"));
  for (const action of ["Resolve", "Archive"]) {
    if (action === "Resolve") await click(control(action, ".topic-head"));
    else await archive(topic.id);
    expect(query(".composer")).not.toBeNull();
    expect(query(".topic-title-field")).toBe(title);
    expect(preventDeparture(services, "leaving this world")).not.toBeNull();
  }
  storage.batch = batch;
  await act(() => title?.focus());
  await type(title, "New name");
  await act(() => title?.blur());
  await until(() => !services.talk.unsent.get().get(topic.id)?.renaming);
  expect(query(".topic-error")).toBeNull();
  await archive(topic.id);
  await until(() => text(".topic-closed").startsWith("Archived"));
  expect(text(".topic-title-row")).toContain("New name");
  expect(query(".topic-error")).toBeNull();
  expect(preventDeparture(services, "leaving this world")).toBeNull();
});

test("a delayed topic or ledger read cannot replace a committed rename under the next edit", async () => {
  const { topic } = await raise("First question");
  await render(`/topic/${topic.id}`);
  await until(() => query(".topic-title-field") !== null);
  const records = storage.talkRecords;
  const list = records.listForTopic,
    ledger = records.listOfKind;
  let release = () => {};
  let reads = 0;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const hold = async <T,>(rows: T) => {
    reads++;
    await held;
    return rows;
  };
  records.listForTopic = (key) => list(key).map(hold);
  records.listOfKind = (kind) => ledger(kind).map(hold);
  const read = Promise.all([
    services.talk.open(topic.id),
    services.talk.refresh(),
  ]);
  await until(() => reads === 2);
  const title = query<HTMLInputElement>(".topic-title-field");
  await type(title, "Night crossing");
  await act(() => {
    title?.focus();
    title?.blur();
  });
  await until(() => !services.talk.unsent.get().get(topic.id)?.renaming);
  expect(title?.value).toBe("Night crossing");
  release();
  await act(async () => {
    await read;
  });
  expect(title?.value).toBe("Night crossing");
  expect(services.talk.topics.get()[0]?.title).toBe("Night crossing");
  await type(title, `${title?.value} II`);
  await act(() => {
    title?.focus();
    title?.blur();
  });
  await until(() => !services.talk.unsent.get().get(topic.id)?.renaming);
  expect((await loadTopic(storage, topic.id))._unsafeUnwrap().topic.title).toBe(
    "Night crossing II",
  );
});

for (const action of ["Resolve", "Archive"]) {
  test(`${action} waits for the title save started by blur and closes on the first click`, async () => {
    const { topic } = await raise("Old name");
    await render(`/topic/${topic.id}`);
    await until(() => query(".topic-title-field") !== null);
    const title = query<HTMLInputElement>(".topic-title-field");
    const batch = storage.batch;
    let release = () => {};
    let entered = false;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    storage.batch = (writes) => {
      if (!entered && writes.some((w) => w.kind === "saveTalkRecord")) {
        entered = true;
        return ResultAsync.fromSafePromise(held).andThen(() => batch(writes));
      }
      return batch(writes);
    };
    try {
      await type(title, "Night crossing");
      await act(() => {
        title?.focus();
        title?.blur();
        if (action === "Resolve") control(action, ".topic-head")?.click();
        else void services.talk.setStatus(topic.id, "archived");
      });
      await until(() => entered);
      expect(query(".composer")).not.toBeNull();
      expect(query(".topic-error")).toBeNull();
      expect(services.talk.hasPendingEdits()).toBe(true);
      release();
      await until(() => !services.talk.hasPendingEdits());
      const status = action === "Resolve" ? "Resolved" : "Archived";
      expect(text(".topic-closed")).toStartWith(status);
      expect(query(".topic-error")).toBeNull();
      expect(
        (await loadTopic(storage, topic.id))._unsafeUnwrap().topic,
      ).toMatchObject({
        title: "Night crossing",
        status: status.toLowerCase(),
      });
    } finally {
      release();
      storage.batch = batch;
    }
  });
}

test("a queued close keeps a failed rename and newer writing available", async () => {
  const { topic } = await raise("Saved name");
  const app = createAppTalk({
    storage,
    profile: createStore(PROFILE),
    defaults: createAgentDefaultsStore(keyValueStore(), "test"),
    readOnly: false,
  });
  const id = topic.id;
  await app.open(id);
  app.setUnsent(id, { title: "", renaming: true });
  await Promise.all([app.rename(id, ""), app.setStatus(id, "resolved")]);
  expect(app.errors.get().get(id)).toContain("Name this discussion");
  expect(app.views.get().get(id)?.topic.status).toBe("open");
  const batch = storage.batch;
  storage.batch = () =>
    errAsync({
      kind: "failure",
      operation: "save",
      message: "Title write refused",
      cause: null,
    });
  app.setUnsent(id, { title: "First edit", renaming: true });
  await Promise.all([
    app.rename(id, "First edit"),
    app.setStatus(id, "archived"),
  ]);
  expect(app.errors.get().get(id)).toContain("Title write refused");
  expect(app.unsent.get().get(id)?.title).toBe("First edit");
  expect((await loadTopic(storage, id))._unsafeUnwrap().topic).toMatchObject({
    title: "Saved name",
    status: "open",
  });
  storage.batch = batch;
  app.setUnsent(id, { title: "Second name", renaming: true });
  const saving = app.rename(id, "Second name");
  const closing = app.setStatus(id, "archived");
  app.setUnsent(id, { title: "Third name", renaming: true });
  await Promise.all([saving, closing]);
  expect(app.views.get().get(id)?.topic).toMatchObject({
    title: "Second name",
    status: "open",
  });
  expect(app.unsent.get().get(id)?.title).toBe("Third name");
  expect(app.errors.get().get(id)).toContain("Finish the title");
  await app.rename(id, "Third name");
  expect(app.errors.get().has(id)).toBe(false);
  app.setUnsent(id, { text: "One more question" });
  await app.setStatus(id, "archived");
  expect(app.errors.get().has(id)).toBe(true);
  app.setUnsent(id, { text: "" });
  await app.setStatus(id, "archived");
  expect(app.views.get().get(id)?.topic.status).toBe("archived");
  expect(app.errors.get().has(id)).toBe(false);
});

for (const refuse of [false, true])
  test(`what is sent while a follow-up's preview is refreshed ${refuse ? "comes back with it" : "goes after it"}`, async () => {
    const app = createAppTalk({
      storage,
      profile: createStore(PROFILE),
      defaults: createAgentDefaultsStore(keyValueStore(), "test"),
      readOnly: false,
    });
    const id = app.draft({ kind: "world" });
    stub.script(streamed(["Yes"]));
    expect(await app.start(id, "Ferry", "Ready?")).toBe(true);
    app.showSlip(id, { kind: "next" });
    await until(() => app.nextTurns.get().get(id)?.kind === "ready");
    const next = app.nextTurns.get().get(id);
    if (next?.kind !== "ready") throw Error("Missing preview");
    app.setNextDraft(id, { ...next.draft, context: "My revised context" });
    const list = storage.storyRecords.list;
    let reading = false;
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    storage.storyRecords.list = () => {
      storage.storyRecords.list = list;
      reading = true;
      return ResultAsync.fromSafePromise(held).andThen(() =>
        refuse
          ? errAsync({
              kind: "failure" as const,
              operation: "load" as const,
              message: "Read refused",
              cause: null,
            })
          : list(),
      );
    };
    if (!refuse) stub.script(streamed(["Both"]));
    app.setUnsent(id, { text: "Follow up" });
    const sending = app.send(id, "Follow up");
    await until(() => reading);
    expect(app.running.get().has(id)).toBe(true);
    expect(app.unsent.get().get(id)?.text).toBe("");
    app.setUnsent(id, { text: "New thought" });
    const adding = app.send(id, "New thought");
    expect(app.unsent.get().get(id)?.text).toBe("");
    release();
    expect(await adding).toBe(!refuse);
    expect(await sending).toBe(!refuse);
    expect(app.unsent.get().get(id)?.text).toBe(
      refuse ? "Follow up\n\nNew thought" : "",
    );
    expect(stub.received).toHaveLength(refuse ? 1 : 2);
    expect(nextEdited(app.nextTurns.get().get(id))).toBe(refuse);
    if (!refuse) {
      // Both were there before the model was called, so one request has both.
      const [asked, added] = chat(1).slice(-2);
      expect(asked?.content).toContain("My revised context");
      expect(asked?.content).toContain("Follow up");
      expect(asked?.content).not.toContain("New thought");
      expect(added?.content).toContain("New thought");
      expect(
        app.views
          .get()
          .get(id)
          ?.messages.map(({ body }) => body),
      ).toEqual(["Ready?", "Yes", "Follow up", "New thought", "Both"]);
    }
  });

test("a closed failed preview still explains why the follow-up could not be sent", async () => {
  const app = createAppTalk({
    storage,
    profile: createStore(PROFILE),
    defaults: createAgentDefaultsStore(keyValueStore(), "test"),
    readOnly: false,
  });
  const id = app.draft({ kind: "world" });
  stub.script(streamed(["Yes"]));
  expect(await app.start(id, "Ferry", "Ready?")).toBe(true);
  const list = storage.storyRecords.list;
  storage.storyRecords.list = () =>
    errAsync({
      kind: "failure",
      operation: "load",
      message: "Read refused",
      cause: null,
    });
  app.showSlip(id, { kind: "next" });
  await until(() => app.nextTurns.get().get(id)?.kind === "problem");
  app.showSlip(id, null);
  app.setUnsent(id, { text: "Why?" });
  expect(await app.send(id, "Why?")).toBe(false);
  expect(app.errors.get().get(id)).toContain("could not be refreshed");
  expect(app.unsent.get().get(id)?.text).toBe("Why?");
  expect(stub.received).toHaveLength(1);
  storage.storyRecords.list = list;
  stub.script(streamed(["Because"]));
  expect(await app.send(id, "Why?")).toBe(true);
  expect(app.errors.get().has(id)).toBe(false);
  expect(stub.received).toHaveLength(2);
});

for (const path of ["/talk", "/topics", "/topics/closed", "/inbox"] as const) {
  test(`${path} keeps its saved tab and first-question draft through navigation and reload`, async () => {
    const kv = withProfile();
    let router = await render(path, kv);
    await until(() => query(".composer textarea") !== null);
    await type(
      query<HTMLTextAreaElement>(".composer textarea"),
      "Unsent on the old address",
    );
    const tab = tabOfPath(path);
    if (!tab) throw new Error("missing discussion tab identity");
    expect(activeTab(workspace.tabs.get())).toBe(tab);
    expect(workspace.tabs.get().preview).toBeUndefined();
    await act(() => router.navigate({ to: "/overview" }));
    expect(workspace.tabs.get().open).toContain(tab);
    await act(async () => router.history.back());
    await until(() => query(".composer textarea") !== null);
    expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe(
      "Unsent on the old address",
    );
    act(() => root?.unmount());
    container?.remove();
    router = await render(path, kv);
    await until(() => query(".composer textarea") !== null);
    expect(router.state.location.pathname).toBe(path);
    expect(activeTab(workspace.tabs.get())).toBe(tab);
    expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe("");
    expect((await listTopics(storage))._unsafeUnwrap()).toEqual([]);
    await type(
      query<HTMLTextAreaElement>(".composer textarea"),
      "A durable question from this address",
    );
    stub.script(streamed(["A durable answer."]));
    await click(send());
    await until(() => turns().length === 2 && !query("[aria-busy]"));
    // The tab it was written in is the discussion now, and it isn't a draft.
    const [topic] = (await listTopics(storage))._unsafeUnwrap();
    expect([...workspace.tabs.get().open].sort()).toEqual(
      ["sheet:overview", `sheet:topic/${topic?.id}`].sort(),
    );
    await until(() => document.activeElement?.closest(".composer") !== null);
    expect(document.activeElement).toBe(query(".composer textarea"));
  });
}

for (const width of [320, 860, 1400]) {
  test(`Discussions keeps mixed lists, scope, labels and drafts at ${width}px`, async () => {
    const { topic: raised } = await raise("Raised scene discussion");
    const { topic: resolved } = await raise("Resolved scene discussion");
    const { topic: archived } = await raise("Archived scene discussion");
    const { topic: human } = await raise("Writer question");
    const talk = createTalk({ storage, model: () => null });
    (await talk.setStatus(resolved.id, "resolved"))._unsafeUnwrap();
    (await talk.setStatus(archived.id, "archived"))._unsafeUnwrap();
    (
      await saveTalk(storage, { ...human, startedBy: { kind: "human" } })
    )._unsafeUnwrap();
    const router = await render("/inbox", withProfile(), { width });
    await until(() => query(".composer textarea") !== null);
    const pane = query(".pane");
    if (!pane) throw new Error("no page");
    expect(pane.querySelector(".page-title")?.textContent).toBe("Discussions");
    const titles = () =>
      [...pane.querySelectorAll(".topic-row-title")]
        .map((node) => node.textContent)
        .sort();
    expect(titles()).toEqual([raised.title, human.title].sort());
    // The mark is for the one the model raised, not the writer's own.
    expect(pane.querySelectorAll(".topic-dot")).toHaveLength(1);
    const [open, closed] = pane.querySelectorAll(".topic-filter");
    expect(open?.textContent).toBe("Open 2");
    expect(closed?.textContent).toBe("Closed 2");
    await click(closed ?? null);
    expect(titles()).toEqual([resolved.title, archived.title].sort());
    await click(open ?? null);
    const field = () => query<HTMLTextAreaElement>(".pane .composer textarea");
    await type(field(), "Unsent question");
    await act(() => router.navigate({ to: "/overview" }));
    expect(field()).toBeNull();
    await act(() => router.navigate({ to: "/inbox" }));
    expect(field()?.value).toBe("Unsent question");
    expect((await listTopics(storage))._unsafeUnwrap()).toHaveLength(4);
    stub.script(streamed(["An answer."]));
    await click(query('.pane .composer button[type="submit"]'));
    await until(
      () =>
        services.talk.topics.get().length === 5 &&
        services.talk.running.get().size === 0,
    );
    const saved = services.talk.topics
      .get()
      .find((topic) => topic.title === "Unsent question");
    if (!saved) throw new Error("missing sent discussion");
    expect(activeTab(workspace.tabs.get())).toBe(`sheet:topic/${saved.id}`);
  });
}

test("a read-only old Inbox lists discussions without drafting or sending", async () => {
  await raise("Read this conversation");
  await render("/inbox", withProfile(), { width: 320, reader: true });
  expect(query(".composer")).toBeNull();
  expect(services.talk.drafts.get().size).toBe(0);
  expect(text(".topic-list")).toContain("Read this conversation");
  expect(stub.received).toHaveLength(0);
});
