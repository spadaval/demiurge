/**
 * The co-author's sidebar against a stub model: following a page or pinned to
 * it, first questions, the lists, what is sent, recovery, and the addresses
 * and tabs conversations had before it.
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
import {
  listTopics,
  loadTopic,
  saveTalk,
  type Topic,
  topicRecord,
} from "~/talk/records";
import { createTalk } from "~/talk/talk";
import { showHalf } from "~/test/rail";
import { createStorageConnection } from "~/workspace/connection";
import { createStore } from "~/workspace/store";
import type { KeyValueStore } from "~/workspace/tabs";
import { createWorkspace, type Workspace } from "~/workspace/workspace";
import { AppProviders, type AppServices } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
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

/** The messages as they stand: whose, and what they say. */
const turns = () =>
  queryAll(".turns > :is(.turn-said, .turn-reply)")
    .filter((turn) => !turn.querySelector(":scope > .turn-stopped"))
    .map((turn) => ({
      model: turn.matches(".turn-reply"),
      body:
        turn.querySelector(":scope > :is(p:not([class]), .said)")
          ?.textContent ?? "",
    }));

const send = () => control("Send", ".composer") as HTMLButtonElement | null;

/** Chooses `item` in the menu of the control called `label`. */
async function fromMenu(label: string, item: string) {
  await click(control(label));
  await click(
    [...document.querySelectorAll('[role="menuitem"]')].find(
      (each) => each.querySelector(".menu-label")?.textContent === item,
    ) ?? null,
  );
}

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

/** The address of a scene's page. */
const sceneOf = (id: string) =>
  `/doc/${fixture.scenes.find((scene) => scene.id === id)?.documentId}`;

/** Begins a conversation, as the head of the sidebar does. */
async function startWorldTopic() {
  await click(control("New conversation", ".co-author"));
}

test("conversations the model raised are counted at the head of the page and marked in the list", async () => {
  await raise("The log and the storm disagree");
  await render("/overview");
  const open = query(".co-author-show");
  expect(open?.getAttribute("aria-label")).toBe("Co-author, 1 raised");
  // Marked, and not a number: the one beside Discuss counts something else.
  expect(open?.querySelector(".raised-mark")).not.toBeNull();
  expect(open?.textContent).toBe("Co-author");
  // What the world contradicts itself about is counted on its own.
  await showHalf(document, "World");
  expect(
    text('#sidebar-plan a[href="/world?at=contradictions"] .rail-count'),
  ).toBe(String(storyContradictions(fixture).length));
  await click(open);
  await click(query(".co-author-all"));
  expect(queryAll(".conversation-row[data-raised]")).toHaveLength(1);
  expect(text(".conversation-about")).toContain("raised by Planner");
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
  await click(query(".co-author-all"));
  await until(() => query(".conversation-title") !== null, "the discussion");
  expect(queryAll(".conversation-title").map((e) => e.textContent)).toEqual([
    "The log and the storm disagree",
  ]);
});

test("new topic: write first, send, and the model's turn runs with tool calls, signed", async () => {
  const router = await render("/overview");
  await click(query(".co-author-show"));
  expect(query(".thread-title")).toBeNull();
  expect(document.activeElement).toBe(query(".composer textarea"));
  // Nothing to discard, and nothing to send, until something is written.
  expect(control("Discard")).toBeNull();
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
  await until(() => turns().length === 2 && !query(".doing"), "the turn");

  expect(turns()).toEqual([
    { model: false, body: "Who lit the lamp on the storm night?" },
    { model: true, body: "Mara lit it, by the log." },
  ]);
  expect(text(".turn-looked")).toBe("Read 1.2 The night the light failed.");
  expect(text(".turn-foot")).toStartWith("Planner");
  expect(query<HTMLTextAreaElement>(".thread-title")?.value).toBe(
    "Who lit the lamp on the storm night?",
  );
  // The page beside it is the one that was open.
  expect(router.state.location.pathname).toBe("/overview");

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
    () => turns().length === 4 && !query(".doing"),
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

  await click(control("Back to all conversations"));
  expect(text(".conversations")).toContain(
    "Who lit the lamp on the storm night?",
  );
});

test("closing the sidebar keeps what is typed, and saves nothing", async () => {
  await render("/overview");
  await click(query(".co-author-show"));
  const field = () => query<HTMLTextAreaElement>(".composer textarea");
  await type(field(), "Never sent");
  await click(control("Close the co-author"));
  expect(query(".co-author")).toBeNull();
  expect((await listTopics(storage))._unsafeUnwrap()).toEqual([]);
  await click(query(".co-author-show"));
  expect(field()?.value).toBe("Never sent");
  await click(control("Discard"));
  expect(
    [...services.talk.unsent.get().values()].every(
      (value) => value.text === "",
    ),
  ).toBe(true);
});

test("resolve and archive close a conversation to turns; reopen brings the message box back", async () => {
  const { topic } = await raise("The log and the storm disagree");
  await render(`/topic/${topic.id}`);
  await until(() => query(".thread-title") !== null, "the conversation");
  expect(text(".thread-meta")).toContain("Raised by Planner");
  expect(turns()[0]).toMatchObject({ model: true });

  await fromMenu("Conversation actions", "Resolve");
  await until(() => text(".thread-closed") !== "", "resolved");
  expect(query(".composer")).toBeNull();
  expect(text(".thread-closed")).toStartWith("Resolved ");
  expect(control("Reopen", ".thread-closed")).not.toBeNull();
  // It is counted no more, and folded away with the rest that are closed.
  expect(services.talk.topics.get()[0]?.status).toBe("resolved");
  await click(control("Back to all conversations"));
  const closed = query<HTMLDetailsElement>(".closed-conversations");
  expect(closed?.open).toBe(false);
  expect(closed?.querySelector("summary")?.textContent).toBe(
    "Resolved and archived 1",
  );
  expect(closed?.querySelector(".conversation-title")?.textContent).toBe(
    topic.title,
  );
  await click(control("Close the co-author"));
  expect(query(".co-author-show")?.getAttribute("aria-label")).toBe(
    "Co-author",
  );

  // Reopen, then archive.
  await click(query(".co-author-show"));
  await click(query(".co-author-all"));
  await click(query(".conversation-open"));
  await click(control("Reopen", ".thread-closed"));
  await until(() => query(".composer") !== null, "the message box");
  await archive(topic.id);
  await until(() => text(".thread-closed") !== "", "archived");
  expect(text(".thread-closed")).toStartWith("Archived ");
  expect(
    (await loadTopic(storage, topic.id))._unsafeUnwrap().topic.status,
  ).toBe("archived");
});

test("an old Inbox link lists the raised conversations beside the last page", async () => {
  const { topic } = await raise("The log and the storm disagree");
  const router = await render("/overview");
  await act(() => router.navigate({ to: "/inbox" }));
  await until(() => query(".conversation-row") !== null, "the list");
  expect(router.state.location.pathname).toBe("/overview");
  expect(text(".conversation-title")).toBe(topic.title);
  await click(query(".conversation-open"));
  await until(() => turns().length === 1, "the conversation");
  expect(router.state.location.pathname).toBe("/overview");
});

test("a failed turn shows its error in the turn, and Try again answers it", async () => {
  const { topic } = await raise("The log and the storm disagree");
  await render(`/topic/${topic.id}`);
  await until(() => query(".composer") !== null, "the composer");
  stub.script(failure(503, "overloaded"));
  await type(query<HTMLTextAreaElement>(".composer textarea"), "Which is it?");
  await click(send());
  await until(() => query(".turn-stopped") !== null, "the failure");
  expect(text(".turn-stopped")).toContain("overloaded");
  expect(turns().map((t) => t.model)).toEqual([true, false]);

  stub.script(streamed(["The scene is right; the log lies."]));
  await click(control("Try again", ".turn-stopped"));
  await until(
    () => query(".turn-stopped") === null && !query(".doing"),
    "the answer",
  );
  expect(turns().at(-1)).toMatchObject({
    model: true,
    body: "The scene is right; the log lies.",
  });
});

test("without a model there is a way to set one up, and no box to write in", async () => {
  const { topic } = await raise("The log and the storm disagree");
  await render("/overview", keyValueStore());
  await click(query(".co-author-show"));
  expect(query(".co-author .composer")).toBeNull();
  expect(query(".co-author .button-primary")).toBeNull();
  // What it says is there once, and doesn't speak of a box that isn't.
  expect(queryAll(".co-author a")).toHaveLength(1);
  expect(text(".co-author")).not.toContain("message box");
  await act(async () => services.coAuthor.show(topic.id));
  await until(() => turns().length === 1, "the conversation");
  expect(query(".co-author .composer")).toBeNull();
  expect(control("Set up a model", ".needs-model")).not.toBeNull();
});

test("with no model and no conversation the head has only its name and Close", async () => {
  await render("/overview", keyValueStore());
  await click(query(".co-author-show"));
  expect(
    queryAll(".co-author-head button").map((b) => b.getAttribute("aria-label")),
  ).toEqual(["Close the co-author"]);
});

test("setting up a model is one press away, and keeps the unsent message", async () => {
  const { topic } = await raise("The log and the storm disagree");
  const router = await render(`/topic/${topic.id}`, keyValueStore());
  await until(() => query(".needs-model") !== null);
  await act(async () =>
    services.talk.setUnsent(topic.id, { text: "Which is it?" }),
  );
  await click(control("Set up a model", ".needs-model"));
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
  expect(control("What is sent", ".composer")).not.toBeNull();
  expect(query(".needs-model")).toBeNull();
});

test("unsent writing survives going to another page and to another conversation", async () => {
  const { topic } = await raise("The log and the storm disagree");
  const router = await render("/overview");
  await click(query(".co-author-show"));
  const field = () => query<HTMLTextAreaElement>(".composer textarea");
  await type(field(), "My unsent message");
  const box = field();
  await act(() => router.navigate({ to: "/trash" }));
  // The same field, with its caret, not one like it.
  expect(field()).toBe(box);
  expect(field()?.value).toBe("My unsent message");
  // Nothing is stored for it meanwhile.
  expect((await listTopics(storage))._unsafeUnwrap()).toHaveLength(1);

  await click(query(".co-author-all"));
  expect(unfinished()[0]?.[0]).toBe("My unsent message");
  const row = () => query(`[data-conversation="${topic.id}"]`);
  await click(row());
  await until(() => turns().length === 1, "the conversation");
  await type(field(), "Half a thought");
  await click(control("Back to all conversations"));
  expect(field()?.value).toBe("My unsent message");
  await click(row());
  expect(field()?.value).toBe("Half a thought");
  stub.script(streamed(["Noted."]));
  await click(send());
  await until(() => turns().length === 3 && !query(".doing"), "the turn");
  expect(field()?.value).toBe("");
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
  await until(() => query(".doing") !== null, "the running turn");
  expect(turns().map((t) => t.body)).toEqual([
    "The log says calm; the scene says gale.",
    "Which is it?",
  ]);
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe("");
  release();
  await until(() => !query(".doing"), "the answer");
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
  await type(
    query<HTMLTextAreaElement>(".composer textarea"),
    "First question",
  );
  const release = heldReply("First answer.");
  await click(send());
  await until(() => query(".doing") !== null, "the running turn");
  await type(
    query<HTMLTextAreaElement>(".composer textarea"),
    "My next thought while I wait",
  );
  release();
  await until(
    () => !query(".doing") && turns().length === 2,
    "the first answer",
  );
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe(
    "My next thought while I wait",
  );
  expect(query<HTMLInputElement>(".thread-title")?.value).toBe(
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
  await until(() => query(".doing") !== null, "the running turn");
  await click(control("Back to all conversations"));
  expect(text(".conversation-about")).toBe("Thinking…");
  await act(() => router.navigate({ to: "/trash" }));
  await click(query(".conversation-open"));
  await until(
    () => query(".doing") !== null && turns().length >= 2,
    "the running conversation",
  );
  // Let the reload of the stored writer message land.
  await settle();
  await settle();
  expect(turns().map((t) => t.body)).toEqual([
    "The log says calm; the scene says gale.",
    "Which is it?",
  ]);
  release();
  await until(() => !query(".doing"), "the answer");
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
  await until(() => !query(".doing") && turns().length === 3, "the turn");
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
    () => turns().length === before + 2 && !query(".doing"),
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
    () => turns().length === before + 2 && !query(".doing"),
    "the turn",
  );
}

const slip = () => query(".co-author-slip");
const slipField = (label: string) =>
  query<HTMLTextAreaElement>(`.co-author-slip textarea[aria-label="${label}"]`);
const sentPart = (label: string) =>
  query(`.co-author-slip [aria-label="${label}"]`)?.textContent ?? "";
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

test("what was sent for a turn opens over the conversation", async () => {
  await render("/inbox");
  stub.script(
    streamedToolCalls({ name: "read", args: { refs: ["scene:storm-night"] } }),
    streamed(["Mara lit it."]),
  );
  await newTopic("Who lit the lamp?", "Who lit the lamp on the storm night?");

  // Only the model's turn has a request to read.
  expect(control("What was sent", ".turn-said")).toBeNull();
  const request = control("What was sent", ".turn-reply");
  await click(request);
  await until(() => slip() !== null, "the slip");
  // Over the conversation, with the message box still in reach.
  expect(slip()?.contains(query(".composer"))).toBe(false);
  expect(request?.getAttribute("aria-expanded")).toBe("true");
  expect(text(".co-author-slip .request-slip-title")).toBe("Turn 1");

  // What the first model call sent: its system prompt, parameters and packet.
  const system = chat(0)[0];
  expect(system?.role).toBe("system");
  expect(sentPart("System prompt")).toBe(system?.content ?? "missing");
  expect(sentPart("System prompt")).toContain(
    'Its topic is "Who lit the lamp on the storm night?"',
  );
  expect(sentPart("Tool schemas")).toBe(
    JSON.stringify(stub.received[0]?.tools),
  );
  const model0 = JSON.parse(sentPart("Model"));
  expect(model0).toMatchObject({
    model: "reasoner",
    temperature: 0.3,
    stream: true,
  });
  const writerMessage = chat(0).at(-1)?.content ?? "";
  expect(writerMessage).toStartWith(sentPart("From your world"));
  expect(sentPart("From your world")).not.toBe("");

  // Its tool calls, as made.
  const calls = queryAll(".co-author-slip .slip-trace > li");
  expect(calls).toHaveLength(1);
  expect(text(".co-author-slip .slip-call-name")).toBe("read");
  expect(text(".co-author-slip .slip-call-args")).toBe(
    "refs: scene:storm-night",
  );

  // A record: no Send, and nothing in vermilion.
  expect(control("Send", ".co-author-slip")).toBeNull();
  expect(query(".co-author-slip .ai-segment")).toBeNull();

  await click(control("Close", ".co-author-slip"));
  expect(slip()).toBeNull();
  expect(request?.getAttribute("aria-expanded")).toBe("false");
});

test("what is sent next opens from the message box, whose Send sends its edits", async () => {
  const keyValue = withProfile();
  await render("/inbox", keyValue);
  stub.script(streamed(["Mara lit it."]));
  await newTopic("Who lit the lamp?", "Who lit the lamp on the storm night?");

  await click(control("What is sent", ".composer"));
  await until(() => slipField("System prompt") !== null, "the next slip");
  expect(text(".co-author-slip .request-slip-title")).toBe("Next turn");
  const tools = JSON.stringify(stub.received[0]?.tools);
  expect(sentPart("Tool schemas")).toBe(tools);
  expect(text('[data-role="tools"] summary')).toContain(
    `${tools.length.toLocaleString("en")} characters`,
  );
  // Its Send is the composer's.
  expect(control("Send", ".co-author-slip")).toBeNull();
  // The same button puts it away and brings it back.
  await click(control("What is sent", ".composer"));
  expect(slip()).toBeNull();
  await click(control("What is sent", ".composer"));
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
  await click(control("What is sent", ".composer"));
  await until(() => slipField("System prompt") !== null, "the next slip");

  // Discard edits drops them.
  const prompt = slipField("System prompt")?.value ?? "";
  expect(prompt).toBe(chat(0)[0]?.content ?? "missing");
  await type(slipField("System prompt"), "Answer in one line.");
  expect(control("What is sent, edited", ".composer")).not.toBeNull();
  await click(control("Discard edits", ".co-author-slip"));
  expect(slipField("System prompt")?.value).toBe(prompt);
  expect(control("What is sent", ".composer")).not.toBeNull();

  // A sampler that isn't a JSON object holds Send.
  const sampler = () =>
    query<HTMLTextAreaElement>('.co-author-slip [data-role="model"] textarea');
  await type(
    query<HTMLTextAreaElement>(".composer textarea"),
    "And the keeper?",
  );
  await type(sampler(), "{");
  expect(send()?.disabled).toBe(true);
  expect(send()?.title).toBe("Fix what is sent first.");

  // A sampler for this session and an edited packet, sent with the message.
  await type(sampler(), '{ "temperature": 0.9 }');
  await type(slipField("From your world"), "Only the storm matters.");
  expect(send()?.disabled).toBe(false);
  stub.script(streamed(["Ivo kept the log."]));
  await click(send());
  await until(
    () => turns().length === 4 && !query(".doing"),
    "the second turn",
  );
  const sent = stub.received[lastRequest()];
  expect(sent?.temperature).toBe(0.9);
  expect(chat(lastRequest()).at(-1)?.content).toBe(
    "Only the storm matters.\n\n# The writer says\n\nAnd the keeper?",
  );

  // The slip starts again from what the session now sends.
  await until(
    () => control("What is sent", ".composer") !== null,
    "the edits to be sent",
  );
  expect(JSON.parse(sampler()?.value ?? "null")).toEqual({ temperature: 0.9 });
  expect(slipField("From your world")?.value).not.toBe(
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

  await click(control("What is sent", ".composer"));
  await until(() => slipField("System prompt") !== null, "the next slip");
  const prompt = slipField("System prompt")?.value ?? "";
  const topicPart = prompt.slice(prompt.indexOf("\n\n# This talk page\n"));
  expect(topicPart).toContain("Who lit the lamp on the storm night?");
  await type(
    slipField("System prompt"),
    `Answer as the lighthouse keeper would.${topicPart}`,
  );
  await click(
    queryAll(".co-author-slip input[type=radio]").find(
      (input) => input.parentElement?.textContent === "Profile default",
    ) ?? null,
  );
  expect(text(".co-author-slip")).toContain(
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
      query(".composer textarea") !== null && query(".thread-title") === null,
    "a new topic",
  );
  await type(
    query<HTMLTextAreaElement>(".composer textarea"),
    "Who keeps the log?",
  );
  // Its next-turn slip shows it before the first Send, title and all.
  await click(control("What is sent", ".composer"));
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
  await until(() => turns().length === 2 && !query(".doing"), "the turn");
  const system = chat(lastRequest())[0]?.content ?? "";
  expect(system).toStartWith(
    "Answer as the lighthouse keeper would.\n\n# This talk page\n",
  );
  expect(system).toContain('Its topic is "Who keeps the log?"');
  expect(system).not.toContain("Who lit the lamp?");
  expect(system.split("# This talk page")).toHaveLength(2);
});

test("following a reference in a turn's slip opens its record, and the slip stays open", async () => {
  const router = await render("/overview");
  await click(query(".co-author-show"));
  stub.script(
    streamedToolCalls({ name: "read", args: { refs: ["actor:mara"] } }),
    streamed(["Mara is the keeper's daughter."]),
  );
  await newTopic("Who is Mara?", "Tell me about Mara.");
  await click(control("What was sent"));
  await until(
    () => query(".co-author-slip .slip-reference") !== null,
    "the slip",
  );

  const reference = query(".co-author-slip .slip-reference");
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

  // The conversation stays, with its slip open on the same turn.
  expect(text(".co-author-slip .request-slip-title")).toBe("Turn 1");
  expect(control("What was sent")?.getAttribute("aria-expanded")).toBe("true");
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
    queryAll(".co-author-slip input[type=radio]").find(
      (input) => input.parentElement?.textContent === "Profile default",
    ) ?? null,
  );
  await type(slipField("From your world"), context);
}

test("an instruction added after the topic's part is kept in the profile default", async () => {
  const keyValue = withProfile();
  await render("/inbox", keyValue);
  stub.script(streamed(["Mara lit it."]));
  await newTopic("Who lit the lamp?", "Who lit the lamp on the storm night?");
  await click(control("What is sent", ".composer"));
  await until(() => slipField("System prompt") !== null, "the next slip");
  const prompt = slipField("System prompt")?.value ?? "";
  const added = "Always answer in exactly one sentence.";
  await type(slipField("System prompt"), `${prompt}\n\n${added}`);
  await click(
    queryAll(".co-author-slip input[type=radio]").find(
      (input) => input.parentElement?.textContent === "Profile default",
    ) ?? null,
  );
  stub.script(streamed(["Mara."]));
  await say("Go on.");
  expect(chat(lastRequest())[0]?.content).toBe(`${prompt}\n\n${added}`);

  // Renamed, the topic's session keeps its part under the old title. A
  // second default edit keeps the instruction the first one added.
  const title = query<HTMLInputElement>(".thread-title");
  await type(title, "Who lit it?");
  await act(async () => {
    title?.focus();
    title?.blur();
  });
  await until(
    () => services.talk.topics.get()[0]?.title === "Who lit it?",
    "the rename",
  );
  await until(
    () => slipField("System prompt")?.value === `${prompt}\n\n${added}`,
    "the next slip",
  );
  await type(slipField("System prompt"), `Be concise.\n${prompt}\n\n${added}`);
  await click(
    queryAll(".co-author-slip input[type=radio]").find(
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
  await click(control("What is sent", ".composer"));
  await until(() => slipField("System prompt") !== null, "the next slip");
  const prompt = slipField("System prompt")?.value ?? "";
  const profilePart = prompt.slice(0, prompt.indexOf("\n\n# This talk page\n"));
  const added = "Always answer in exactly one sentence.";
  const asDefault = () =>
    click(
      queryAll(".co-author-slip input[type=radio]").find(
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
  expect(query(".co-author-problem")).toBeNull();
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
  await click(control("What is sent", ".composer"));
  await until(
    () => slipField("System prompt")?.value.includes("Who lit it?") ?? false,
    "the next slip",
  );
  const prompt = slipField("System prompt")?.value ?? "";
  await editAsDefault(`${prompt}\n\nBe brief.`, "Only the storm matters.");
  await type(query<HTMLTextAreaElement>(".composer textarea"), "Who lit it?");
  await click(send());
  await until(() => query(".co-author-problem") !== null, "the refusal");
  expect(text(".co-author-problem")).toContain("quota exceeded");
  expect(stub.received).toHaveLength(0);
  expect((await listTopics(storage))._unsafeUnwrap()).toEqual([]);
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe(
    "Who lit it?",
  );
  expect(slipField("System prompt")?.value).toBe(`${prompt}\n\nBe brief.`);
  expect(slipField("From your world")?.value).toBe("Only the storm matters.");

  // Sent again once the browser stores it: one message, with the edits.
  refuse.on = false;
  stub.script(streamed(["Mara lit it."]));
  await click(send());
  await until(() => turns().length === 2 && !query(".doing"), "the turn");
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
  await until(() => query(".co-author-problem") !== null, "the refusal");
  expect(stub.received).toHaveLength(1);
  expect(turns()).toHaveLength(2);
  const [topic] = (await listTopics(storage))._unsafeUnwrap();
  expect(topic?.messages).toBe(2);
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe(
    "And Ivo?",
  );
  expect(slipField("System prompt")?.value).toBe(`${next}\n\nName names.`);
  expect(slipField("From your world")?.value).toBe("Only the log matters.");

  refuse.on = false;
  stub.script(streamed(["He kept the log."]));
  await click(send());
  await until(() => turns().length === 4 && !query(".doing"), "the turn");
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
    () => query(".turn-stopped") !== null,
    "reopened recovery control",
  );
  expect(control("Try again", ".turn-stopped")).not.toBeNull();
  expect(stub.received).toHaveLength(0);
  stub.script(streamed(["The answer."]));
  await click(control("Try again", ".turn-stopped"));
  await until(
    () => !query(".turn-stopped") && !query(".doing"),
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
  expect(query(".doing")).not.toBeNull();
  release.resolve();
  await until(() => !query(".doing"), "the answer");
  expect(turns().map(({ body }) => body)).toEqual([
    "The log says calm; the scene says gale.",
    "Who goes?",
    "Not Mara.",
    "Ivo, then.",
  ]);
  expect(stub.received).toHaveLength(2);
  expect(chat(1).at(-1)?.content).toContain("Not Mara.");
});

test("a turn that removes something goes on, and says what is gone", async () => {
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
  await until(() => turns().length === 3 && !query(".doing"), "removal");
  expect(turns()[2]?.body).toBe("She is out.");
  await until(() => query(".changed-things") !== null, "what it changed");
  expect(query('.changed-things [data-did="removed"]')?.textContent).toContain(
    "Mara",
  );
  expect(stub.received).toHaveLength(2);
  expect(query(".turn-stopped")).toBeNull();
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
  const router = await render("/overview");
  await click(query(".co-author-show"));
  await type(
    query<HTMLTextAreaElement>(".composer textarea"),
    "Original question 🧑🏽‍🚀",
  );
  const release = heldReply("Answer.");
  await click(send());
  await until(
    () => query(".doing") !== null && query(".thread-title") !== null,
  );
  const [topic] = (await listTopics(storage))._unsafeUnwrap();
  if (!topic) throw Error("No saved question");
  const rename = async (value: string) => {
    const title = query<HTMLInputElement>(".thread-title");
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
  await until(() => !query(".doing") && turns().length === 2);
  expect(query<HTMLInputElement>(".thread-title")?.value).toBe(
    "Waiting title 🐉",
  );
  expect(chat(0)[0]?.content).toContain(
    'Its topic is "Original question 🧑🏽‍🚀"',
  );
  await rename("Finished title");
  expect(router.state.location.pathname).toBe("/overview");
  await click(control("Back to all conversations"));
  expect(text(".conversation-title")).toBe("Finished title");
  await click(query(".conversation-open"));
  await until(() => query(".thread-title") !== null);
  expect(query<HTMLInputElement>(".thread-title")?.value).toBe(
    "Finished title",
  );
  expect(stub.received).toHaveLength(1);
});

test("whitespace cannot send, and leaving the browser with words unsent asks first", async () => {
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
  expect(preventDeparture(services, "switching worldlines")).toContain(
    "unsent messages",
  );
  remove();
  act(() => root?.unmount());
  container?.remove();
  await render("/talk", savedTabs);
  await until(() => query(".composer textarea") !== null);
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe("");
  expect((await listTopics(storage))._unsafeUnwrap()).toEqual([]);
  expect(stub.received).toHaveLength(0);
});

test("an old missing draft and a failed topic read have different recovery controls", async () => {
  await render("/topic/old-unsent-draft");
  await until(
    () => text(".co-author-empty").includes("no longer here"),
    "that it is gone",
  );
  expect(control("All conversations", ".co-author-empty")).not.toBeNull();
  expect(control("Try again", ".co-author-empty")).toBeNull();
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
  await until(() => turns().length === 2 && !query(".doing"));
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
  expect(field()?.placeholder).toBe("Ask, or say what to change");
  expect(field()?.getAttribute("aria-label")).toBe(
    "Ask, or say what to change",
  );
  expect(control("Discard")).toBeNull();
  await type(field(), "Remember");
  await click(control("Discard"));
  await until(() => field()?.value === "");
  expect(control("Discard")).toBeNull();
});

test("a row opens its menu by ⋯ and right-click, and is renamed where it stands", async () => {
  await raise("The log and the storm disagree");
  await render("/topics");
  await until(() => query(".conversation-row") !== null);
  expect(query(".closed-conversations")).toBeNull();
  const items = () =>
    [...document.querySelectorAll('[role="menuitem"] .menu-label')].map(
      (item) => item.textContent,
    );
  await click(query(".conversation-row [aria-haspopup=menu]"));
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
    query(".conversation-row")?.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
    );
  });
  // Renamed where it stands.
  await click(
    [...document.querySelectorAll('[role="menuitem"]')].find(
      (item) => item.querySelector(".menu-label")?.textContent === "Rename",
    ) ?? null,
  );
  const name = query<HTMLInputElement>(".conversation-row input");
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
  await until(() => text(".conversation-title") === "Calm or gale", "the name");
});

test("a failed rename remains editable when closing the topic", async () => {
  const { topic } = await raise("Old name");
  await render(`/topic/${topic.id}`);
  await until(() => query(".thread-title") !== null);
  const title = query<HTMLInputElement>(".thread-title");
  const { batch } = storage;
  storage.batch = () =>
    errAsync({
      kind: "ownership_conflict",
      message: "Another record holds that name.",
    });
  await act(() => title?.focus());
  await type(title, "Refused name");
  await act(() => title?.blur());
  await until(() =>
    text(".co-author-problem").includes("Another record holds"),
  );
  for (const action of ["Resolve", "Archive"]) {
    if (action === "Resolve") await fromMenu("Conversation actions", action);
    else await archive(topic.id);
    expect(query(".composer")).not.toBeNull();
    expect(query(".thread-title")).toBe(title);
    expect(preventDeparture(services, "leaving this world")).not.toBeNull();
  }
  storage.batch = batch;
  await act(() => title?.focus());
  await type(title, "New name");
  await act(() => title?.blur());
  await until(() => !services.talk.unsent.get().get(topic.id)?.renaming);
  expect(query(".co-author-problem")).toBeNull();
  await archive(topic.id);
  await until(() => text(".thread-closed").startsWith("Archived"));
  expect(text("h3.thread-title")).toBe("New name");
  expect(query(".co-author-problem")).toBeNull();
  expect(preventDeparture(services, "leaving this world")).toBeNull();
});

test("a delayed topic or ledger read cannot replace a committed rename under the next edit", async () => {
  const { topic } = await raise("First question");
  await render(`/topic/${topic.id}`);
  await until(() => query(".thread-title") !== null);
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
  const title = query<HTMLInputElement>(".thread-title");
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
    await until(() => query(".thread-title") !== null);
    const title = query<HTMLInputElement>(".thread-title");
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
        void services.talk.setStatus(
          topic.id,
          action === "Resolve" ? "resolved" : "archived",
        );
      });
      await until(() => entered);
      expect(query(".composer")).not.toBeNull();
      expect(query(".co-author-problem")).toBeNull();
      expect(services.talk.hasPendingEdits()).toBe(true);
      release();
      await until(() => !services.talk.hasPendingEdits());
      const status = action === "Resolve" ? "Resolved" : "Archived";
      expect(text(".thread-closed")).toStartWith(status);
      expect(query(".co-author-problem")).toBeNull();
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
  expect(app.errors.get().get(id)).toContain("Name this conversation");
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
  expect(app.errors.get().get(id)).toContain("could not be read again");
  expect(app.unsent.get().get(id)?.text).toBe("Why?");
  expect(stub.received).toHaveLength(1);
  storage.storyRecords.list = list;
  stub.script(streamed(["Because"]));
  expect(await app.send(id, "Why?")).toBe(true);
  expect(app.errors.get().has(id)).toBe(false);
  expect(stub.received).toHaveLength(2);
});

for (const path of ["/talk", "/topics", "/topics/closed", "/inbox"] as const)
  test(`${path} opens the co-author over a page of the world, and its saved tab goes`, async () => {
    const tab =
      path === "/talk" ? "sheet:talk/world" : `sheet:${path.slice(1)}`;
    const kv = withProfile();
    kv.setItem(
      "worldcrafter:w1:tabs",
      JSON.stringify({ open: ["sheet:overview", tab], active: tab }),
    );
    const router = await render(path, kv);
    await until(() => query(".co-author") !== null, "the co-author");
    expect(router.state.location.pathname).not.toBe(path);
    expect(workspace.tabs.get().open).not.toContain(tab);
    expect(query(".composer textarea")).not.toBeNull();
  });

test("a saved tab and a link of one conversation open that conversation", async () => {
  const { topic } = await raise("The log and the storm disagree");
  const kv = withProfile();
  const tab = `sheet:topic/${topic.id}`;
  kv.setItem(
    "worldcrafter:w1:tabs",
    JSON.stringify({ open: ["sheet:overview", tab], active: tab }),
  );
  await render("/overview", kv);
  await until(() => turns().length === 1, "the conversation of the tab");
  expect(workspace.tabs.get().open).toEqual(["sheet:overview"]);
  act(() => root?.unmount());
  container?.remove();
  const router = await render(`/topic/${topic.id}`);
  await until(() => turns().length === 1, "the conversation of the link");
  expect(router.state.location.pathname).not.toContain("topic");
});

test("the lists are this page's first, then the rest, then what is closed", async () => {
  const { topic: raised } = await raise("Raised about the scene");
  const { topic: resolved } = await raise("Resolved about the scene");
  const { topic: human } = await raise("The writer's own");
  const talk = createTalk({ storage, model: () => null });
  (await talk.setStatus(resolved.id, "resolved"))._unsafeUnwrap();
  (
    await saveTalk(storage, {
      ...human,
      scope: { kind: "world" },
      startedBy: { kind: "human" },
    })
  )._unsafeUnwrap();
  const router = await render(sceneOf("storm-night"));
  await click(query(".co-author-show"));
  expect(services.coAuthor.state.get().showing).toBe(raised.id);
  await click(query(".co-author-all"));
  const lists = () =>
    queryAll(".conversations > section, .closed-conversations").map((list) => [
      list.querySelector("h3, summary")?.textContent,
      ...[...list.querySelectorAll(".conversation-title")].map(
        (title) => title.textContent,
      ),
    ]);
  expect(lists()).toEqual([
    ["About 1.2 The night the light failed", raised.title],
    ["Everything else", human.title],
    ["Resolved and archived 1", resolved.title],
  ]);
  // The mark is for the one the model raised, not the writer's own.
  expect(queryAll(".conversation-row[data-raised]")).toHaveLength(1);
  await act(() => router.navigate({ to: "/overview" }));
  expect(lists()[0]?.[0]).toBe("Conversations");
});

test("a read-only tab lists and shows conversations without a message box", async () => {
  await raise("Read this conversation");
  await render("/inbox", withProfile(), { width: 320, reader: true });
  await until(() => query(".conversation-open") !== null, "the list");
  expect(query(".composer")).toBeNull();
  await click(query(".conversation-open"));
  await until(() => turns().length === 1, "the conversation");
  expect(query(".composer")).toBeNull();
  expect(stub.received).toHaveLength(0);
});

// ------------------------------------------------- What a message is about

const named = () => text(".co-author .subject-name");
const typed = (value: string) =>
  type(query<HTMLTextAreaElement>(".composer textarea"), value);
/** The writer's own words in request `index`, with what they were about. */
const asked = (index: number) =>
  chat(index)
    .filter(({ role }) => role === "user")
    .at(-1)?.content ?? "";
const press = (init: KeyboardEventInit, on: EventTarget = document.body) =>
  act(async () => {
    on.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    );
  });
const page = () => query(".pane") as HTMLElement;

test("a conversation that follows is about the page open when each message is sent", async () => {
  const router = await render(sceneOf("arrival"));
  await click(query(".co-author-show"));
  expect(named()).toBe("About 1.1 Arrival");
  await typed("Is this too quiet?");

  // Another page changes the name, and nothing that is typed.
  await act(() =>
    router.navigate({ to: "/world", search: { at: "actor:ivo" } }),
  );
  expect(named()).toBe("About Ivo");
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe(
    "Is this too quiet?",
  );
  await act(() => router.navigate({ to: sceneOf("arrival") }));
  stub.script(streamed(["No."]));
  await say("Is this too quiet?");
  expect(asked(0)).toContain("One barrel left.");

  await act(() =>
    router.navigate({ to: "/world", search: { at: "actor:ivo" } }),
  );
  expect(named()).toBe("About Ivo");
  // What was said keeps what it was about.
  expect(text(".turn-said")).toContain("1.1 Arrival");
  stub.script(streamed(["Debt."]));
  await say("What does he want?");
  expect(asked(1)).toContain("actor:ivo");

  // Taken off, the message is about the world, on this page only.
  await click(control("Take Ivo off this message"));
  expect(named()).toBe("About The whole world");
  stub.script(streamed(["Three."]));
  await say("How many scenes are there?");
  expect(asked(2)).not.toContain("actor:ivo");
  await click(control("Add Ivo"));
  expect(named()).toBe("About Ivo");
  await click(control("Take Ivo off this message"));
  await act(() => router.navigate({ to: sceneOf("confession") }));
  expect(named()).toBe("About 1.1 Confession");

  const [topic] = (await listTopics(storage))._unsafeUnwrap();
  const stored = (await loadTopic(storage, topic?.id ?? ""))._unsafeUnwrap();
  expect(topic?.scope).toEqual({ kind: "world" });
  expect(
    stored.messages
      .filter(({ author }) => author.kind === "human")
      .map(({ about }) => about ?? null),
  ).toEqual([
    { kind: "scene", scene: "arrival" },
    { kind: "record", ref: "actor:ivo" },
    null,
  ]);
});

test("a pinned conversation stays on its page's subject until it is unpinned", async () => {
  const router = await render(sceneOf("arrival"));
  await click(query(".co-author-show"));
  await click(control("Pin", ".composer"));
  expect(named()).toBe("Pinned to 1.1 Arrival");
  await act(() =>
    router.navigate({ to: "/world", search: { at: "actor:ivo" } }),
  );
  expect(named()).toBe("Pinned to 1.1 Arrival");
  stub.script(streamed(["No."]));
  await say("Is this too quiet?");
  expect(asked(0)).toContain("One barrel left.");
  expect((await listTopics(storage))._unsafeUnwrap()[0]?.scope).toEqual({
    kind: "scene",
    scene: "arrival",
  });

  await click(control("Pinned", ".composer"));
  expect(named()).toBe("About Ivo");
  stub.script(streamed(["Debt."]));
  await say("What does he want?");
  expect(asked(1)).toContain("actor:ivo");
  // And back, now to what the box names.
  await click(control("Pin", ".composer"));
  await act(() => router.navigate({ to: "/overview" }));
  expect(named()).toBe("Pinned to Ivo");
  // Taken off, it is about the whole world, which has nothing to pin.
  await click(control("Take Ivo off this message"));
  expect(named()).toBe("About The whole world");
  expect(control("Pin", ".composer")).toBeNull();
  await act(() => router.navigate({ to: sceneOf("arrival") }));
  expect(named()).toBe("About 1.1 Arrival");
});

test("a new conversation taken off its subject is about the world", async () => {
  await render("/overview");
  await act(async () =>
    services.coAuthor.discuss({ kind: "scene", scene: "arrival" }),
  );
  expect(named()).toBe("Pinned to 1.1 Arrival");
  await click(control("Take 1.1 Arrival off this message"));
  expect(named()).toBe("About The whole world");
  stub.script(streamed(["Three."]));
  await say("How many scenes are there?");
  expect((await listTopics(storage))._unsafeUnwrap()[0]?.scope).toEqual({
    kind: "world",
  });
});

test("each group of conversations has the last one written in first", async () => {
  const topics = [];
  for (const title of ["Old", "Middle", "New"])
    topics.push((await raise(title)).topic);
  const [old, middle, fresh] = topics as [Topic, Topic, Topic];
  // Written in again, the oldest comes first.
  for (const [topic, updatedAt] of [
    [old, 3000],
    [fresh, 2000],
    [middle, 1000],
  ] as const)
    (
      await storage.batch([
        {
          kind: "saveTalkRecord",
          record: topicRecord({ ...topic, updatedAt }),
        },
      ])
    )._unsafeUnwrap();
  await render("/overview");
  await click(query(".co-author-show"));
  await click(query(".co-author-all"));
  expect(queryAll(".conversation-title").map((e) => e.textContent)).toEqual([
    "Old",
    "New",
    "Middle",
  ]);
});

test("the sidebar, its conversation and its pin are the same after a reload", async () => {
  const keyValue = withProfile();
  await render(sceneOf("arrival"), keyValue);
  await click(query(".co-author-show"));
  await click(control("Pin", ".composer"));
  stub.script(streamed(["No."]));
  await say("Is this too quiet?");
  const { showing } = services.coAuthor.state.get();
  act(() => root?.unmount());
  container?.remove();
  await render("/overview", keyValue);
  await until(() => turns().length === 2, "the conversation");
  expect(services.coAuthor.state.get().showing).toBe(showing);
  expect(named()).toBe("Pinned to 1.1 Arrival");
  await click(control("Close the co-author"));
  act(() => root?.unmount());
  container?.remove();
  await render("/overview", keyValue);
  expect(query(".co-author")).toBeNull();
  expect(query(".co-author-show")).not.toBeNull();
});

test("the key opens it with the caret in the box, and closes it from inside", async () => {
  await render(sceneOf("arrival"));
  await press({ key: "j", ctrlKey: true });
  const box = () => query<HTMLTextAreaElement>(".composer textarea");
  await until(() => document.activeElement === box(), "the caret");
  // Escape goes back to the page and leaves it open.
  await press({ key: "Escape" }, box() ?? undefined);
  expect(page().contains(document.activeElement)).toBe(true);
  expect(query(".co-author")).not.toBeNull();
  // From the page the key goes back to the box, and from there it closes.
  await press({ key: "j", metaKey: true });
  await until(() => document.activeElement === box(), "the caret again");
  await press({ key: "j", metaKey: true }, box() ?? undefined);
  expect(query(".co-author")).toBeNull();
  expect(page().contains(document.activeElement)).toBe(true);
});

/** Asks for the co-author from the page, then closes it from inside. */
async function opensAndCloses(lands: () => Element | null) {
  await press({ key: "j", ctrlKey: true });
  await until(
    () => lands() !== null && document.activeElement === lands(),
    "the focus in the co-author",
  );
  // Nothing is left to take the focus once a message box comes.
  expect(services.coAuthor.wantsCaret.get()).toBe(false);
  await press({ key: "j", ctrlKey: true }, lands() ?? undefined);
  expect(query(".co-author")).toBeNull();
  expect(page().contains(document.activeElement)).toBe(true);
}

test("with no model the key goes to the way to set one up, and closes from there", async () => {
  await render(sceneOf("arrival"), keyValueStore());
  await opensAndCloses(() => control("Set up a model", ".needs-model"));
});

test("the key goes to a closed conversation, and reopening it leaves the focus alone", async () => {
  const { topic } = await raise("The log and the storm disagree");
  await render(sceneOf("arrival"));
  await archive(topic.id);
  await act(async () => services.coAuthor.show(topic.id));
  await until(() => query(".thread-closed") !== null, "the conversation");
  await act(async () => services.coAuthor.setOpen(false));
  await opensAndCloses(() => query(".thread-scroll"));
  await act(async () => services.coAuthor.setOpen(true));
  await click(control("Reopen"));
  await until(() => query(".composer") !== null, "the message box");
  expect(document.activeElement).not.toBe(query(".composer textarea"));
});

test("the key opens and closes a list that can only be read, and a conversation that is gone", async () => {
  await raise("Read this conversation");
  await render(sceneOf("arrival"), withProfile(), { reader: true });
  await opensAndCloses(() => query(".conversations"));
  await act(async () => services.coAuthor.show("gone"));
  await until(() => query(".co-author-empty") !== null, "that it is gone");
  await act(async () => services.coAuthor.setOpen(false));
  await opensAndCloses(() => control("All conversations", ".co-author-empty"));
});

// ------------------------------------------------ What holds the writer here

/** The rows under Unfinished: what each is called, and what it says of it. */
const unfinished = () =>
  queryAll(".conversations > section")
    .filter((list) => list.querySelector("h3")?.textContent === "Unfinished")
    .flatMap((list) => [...list.querySelectorAll(".conversation-row")])
    .map((row) =>
      [".conversation-title", ".conversation-about"].map(
        (part) => row.querySelector(part)?.textContent ?? "",
      ),
    );
const held = () => preventDeparture(services, "switching worldlines");

/** Edits what the co-author is told of the world for the next message. */
async function editSent(id: string) {
  await click(control("What is sent", ".composer"));
  const next = () => services.talk.nextTurns.get().get(id);
  await until(() => next()?.kind === "ready", "what is sent");
  await act(async () => {
    const now = next();
    if (now?.kind !== "ready") throw new Error("nothing to edit");
    services.talk.setNextDraft(id, {
      ...now.draft,
      context: `${now.draft.context}\nThe lamp is out.`,
    });
  });
  expect(control("What is sent, edited", ".composer")).not.toBeNull();
}

test("edits to what is sent stay in the list when Discuss begins another conversation", async () => {
  await render(sceneOf("arrival"));
  await click(query(".co-author-show"));
  await editSent(services.coAuthor.state.get().fresh);
  await click(query(".talk-action"));
  // Discuss has a box of its own, and the edits still hold the writer here.
  expect(control("What is sent, edited", ".composer")).toBeNull();
  expect(held()).toContain("edits to what the co-author is sent");
  await click(query(".co-author-all"));
  expect(unfinished()).toEqual([
    ["Nothing written yet", "1.1 Arrival · what is sent was edited"],
  ]);
  await click(query(".conversation-open"));
  expect(control("What is sent, edited", ".composer")).not.toBeNull();
  await click(control("Discard", ".composer"));
  expect(held()).toBeNull();
  expect(unfinished()).toEqual([]);
});

test("a conversation another device closed says it is unfinished, and gives the words back", async () => {
  const { topic } = await raise("The log and the storm disagree");
  await render("/overview");
  await act(async () => services.coAuthor.show(topic.id));
  await until(() => query(".composer") !== null, "the conversation");
  await typed("Which is right?");
  const elsewhere = createTalk({ storage, model: () => null });
  (await elsewhere.setStatus(topic.id, "archived"))._unsafeUnwrap();
  await act(async () => {
    await services.talk.refresh();
    await services.talk.open(topic.id);
  });
  expect(held()).toContain("unsent messages");
  expect(query(".composer")).toBeNull();
  expect(text(".thread-closed")).toContain("You left something unfinished");
  await click(control("Back to all conversations"));
  // It would be in the fold of closed ones, where nobody would look.
  expect(unfinished()).toHaveLength(1);
  expect(unfinished()[0]?.[0]).toBe(topic.title);
  expect(unfinished()[0]?.[1]).toContain("Message not sent");
  expect(query(".closed-conversations")).toBeNull();
  await click(query(".conversation-open"));
  await click(control("Reopen"));
  await until(() => query(".composer") !== null, "the message box");
  expect(query<HTMLTextAreaElement>(".composer textarea")?.value).toBe(
    "Which is right?",
  );
  await typed("");
  expect(held()).toBeNull();
});

test("words typed before the model was removed can still be read and cleared", async () => {
  await render("/overview");
  await click(query(".co-author-show"));
  await typed("Who lit the lamp?");
  await act(async () => {
    const store = services.models.providers;
    const [provider] = store.get().providers;
    if (!provider) throw new Error("no model to remove");
    store.save(updateProvider(store.get(), provider, []))._unsafeUnwrap();
  });
  expect(control("Set up a model", ".needs-model")).not.toBeNull();
  expect(held()).toContain("unsent messages");
  const box = query<HTMLTextAreaElement>(".composer textarea");
  expect(box?.value).toBe("Who lit the lamp?");
  expect(send()?.disabled).toBe(true);
  expect(send()?.title).toBe("Set up a model first.");
  await click(control("Discard", ".composer"));
  expect(query(".composer")).toBeNull();
  expect(held()).toBeNull();
});

test("a refused name is in the list until it is saved or let go", async () => {
  const { topic } = await raise("Old name");
  await render("/overview");
  await act(async () => services.coAuthor.show(topic.id));
  await until(() => query(".thread-title") !== null, "the conversation");
  const { batch } = storage;
  storage.batch = () =>
    errAsync({ kind: "ownership_conflict", message: "Refused." });
  const title = () => query<HTMLTextAreaElement>(".thread-title");
  await act(() => title()?.focus());
  await type(title(), "New name");
  await act(() => title()?.blur());
  await until(() => query(".co-author-problem") !== null, "the refusal");
  storage.batch = batch;
  await click(control("Back to all conversations"));
  expect(held()).not.toBeNull();
  expect(unfinished()[0]?.[1]).toContain("New name not saved");
  await click(query(".conversation-open"));
  await act(() => title()?.focus());
  await act(() => title()?.blur());
  await until(() => held() === null, "the name");
  await click(control("Back to all conversations"));
  expect(unfinished()).toEqual([]);
});

test("the focus stays in the co-author from the list to a conversation and back", async () => {
  await render(sceneOf("arrival"));
  await click(query(".co-author-show"));
  stub.script(streamed(["No."]));
  await say("Is this too quiet?");
  await click(control("Back to all conversations"));
  const row = () => query<HTMLButtonElement>(".conversation-open");
  expect(document.activeElement).toBe(row());
  await click(row());
  const messages = query<HTMLElement>(".thread-scroll");
  expect(document.activeElement).toBe(messages);
  // Escape in a message goes to the messages, and from there to the page.
  const sent = messages?.querySelector<HTMLElement>("button");
  act(() => sent?.focus());
  await press({ key: "Escape" }, sent ?? undefined);
  expect(document.activeElement).toBe(messages);
  await press({ key: "Escape" }, messages ?? undefined);
  expect(page().contains(document.activeElement)).toBe(true);
});

test("a screen reader is told what it does and how it ended, and none of the reply", async () => {
  await render(sceneOf("arrival"));
  await click(query(".co-author-show"));
  const said: string[] = [];
  const status = [...document.querySelectorAll("output[aria-live]")];
  const watch = new MutationObserver(() => {
    for (const each of status)
      if (each.textContent) said.push(each.textContent);
  });
  for (const each of status)
    watch.observe(each, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  stub.script(
    streamedToolCalls({ name: "read", args: { refs: ["actor:ivo"] } }),
    streamed(["He owes ", "the guild ", "a ship."]),
  );
  await say("What does he want?");
  await until(() => said.at(-1) === "The co-author is done.", "the end");
  expect(said.join()).not.toContain("ship");
  expect(query('.turns [aria-live], [role="log"]')).toBeNull();

  stub.script(failure(400, "bad request"));
  await typed("And Mara?");
  await click(send());
  await until(
    () => said.at(-1) === "The co-author stopped before it was done.",
    "the failure",
  );
  watch.disconnect();
});

test("a message is sent while the writer goes on typing in the page", async () => {
  await render(sceneOf("arrival"));
  await click(query(".co-author-show"));
  await until(() => workspace.session("doc-arrival") !== undefined, "the page");
  const { editor } = workspace.session("doc-arrival") ?? {};
  if (!editor) throw new Error("no scene");
  const write = (text: string) =>
    act(async () =>
      editor.tf.insertText(text, { at: editor.api.end([1]) as never }),
    );
  await write(" Before it.");
  // Every save takes a moment, in which another word is typed.
  const { batch } = storage;
  const save = storage.documents.save;
  const another = () =>
    editor.tf.insertText(" On.", { at: editor.api.end([1]) as never });
  storage.batch = (writes, origin) => {
    if (writes.some((each) => each.kind === "saveDocument")) another();
    return batch(writes, origin);
  };
  storage.documents.save = (record, origin) => {
    another();
    return save(record, origin);
  };
  stub.script(streamed(["No."]));
  await say("Is this too quiet?");
  storage.batch = batch;
  storage.documents.save = save;
  expect(asked(0)).toContain("Before it.");
  expect(query(".co-author-problem")).toBeNull();
  expect(text(".prose")).toContain("Before it. On.");
});

test("opening goes to the latest open conversation on this page and the list toggles back", async () => {
  const old = (await raise("Earlier")).topic;
  const newest = (await raise("Latest")).topic;
  (
    await saveTalk(storage, { ...old, updatedAt: newest.updatedAt - 1 })
  )._unsafeUnwrap();
  await render(sceneOf("storm-night"));
  await click(query(".co-author-show"));
  await until(() => turns().length === 1);
  expect(services.coAuthor.state.get().showing).toBe(newest.id);
  expect(query(".conversations")).toBeNull();
  expect(query(".co-author > :last-child .composer")).not.toBeNull();
  await click(query(".co-author-all"));
  expect(queryAll(".conversation-title")).toHaveLength(2);
  expect(query(".co-author > :last-child .composer")).not.toBeNull();
  await click(query(".co-author-all"));
  expect(services.coAuthor.state.get().showing).toBe(newest.id);
  expect(query(".conversations")).toBeNull();
});

test("the composer changes the session model on Send and both pickers reflect the slip", async () => {
  await render(sceneOf("arrival"));
  const providers = services.models.providers;
  const catalog = providers.get();
  await act(async () => {
    providers
      .save({
        ...catalog,
        providers: catalog.providers.map((p) => ({
          ...p,
          extraModels: ["swift"],
        })),
      })
      ._unsafeUnwrap();
  });
  await click(query(".co-author-show"));
  expect(text(".composer-model")).toBe("reasoner");
  await click(query(".composer-model"));
  const choice = (name: string) =>
    [...document.querySelectorAll('[role="menuitemradio"]')].find(
      (item) => item.textContent === name,
    ) ?? null;
  await until(() => !!choice("swift"));
  await click(choice("swift"));
  expect(text(".composer-model")).toBe("swift");
  expect(held()).toContain("edits to what the co-author is sent");
  stub.script(streamed(["Hello"]));
  await say("Hello?");
  expect(stub.received[0]?.model).toBe("swift");
  expect(text(".composer-model")).toBe("swift");
  await click(query(".composer-actions"));
  await until(() => !!choice("swift"));
  expect(choice("swift")?.getAttribute("aria-checked")).toBe("true");
  await click(choice("reasoner"));
  await click(control("What is sent, edited", ".composer"));
  await until(() => !!slip());
  expect(query<HTMLInputElement>('[data-role="model"] input')?.value).toBe("");
  expect(text(".composer-model")).toBe("reasoner");
});

test("the list stays accessible over a fresh request and keeps its edits", async () => {
  await render(sceneOf("arrival"));
  await click(query(".co-author-show"));
  await editSent(services.coAuthor.state.get().fresh);
  await click(query(".co-author-all"));
  expect(slip()).toBeNull();
  expect(unfinished()[0]?.[1]).toContain("what is sent was edited");
  await click(query(".co-author-all"));
  expect(control("What is sent, edited", ".composer")).not.toBeNull();
});
