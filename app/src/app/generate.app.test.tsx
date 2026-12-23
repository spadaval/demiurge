/**
 * The core loop in the workspace (worldcrafter-2tz9), against a stub
 * OpenAI-compatible server: Generate next at the caret sends at once, and
 * Prompt shows the request first, where an edit is what gets sent; streamed text appears in the plate; Accept leaves plain
 * content and the plate disappears; Regenerate replaces it; Stop keeps the
 * partial text. Plus the model settings, and the key staying out of
 * everything stored.
 */
import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync, ResultAsync } from "neverthrow";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { canonicalize } from "~/content/canonicalize";
import { RETARGETED } from "~/generate/describe";
import {
  assignment,
  connection,
  createProviderStore,
  selectModel,
  updateProvider,
} from "~/generate/providers";
import type { BackendProfile } from "~/llm/types";
import { createMemoryStorage } from "~/storage/memory";
import type { JsonValue, StorageAdapter } from "~/storage/types";
import { saveStory } from "~/story/store";
import { parseStory } from "~/story/story";
import { pickMenu } from "~/test/menu";
import { createStorageConnection } from "~/workspace/connection";
import type { KeyValueStore } from "~/workspace/tabs";
import { createWorkspace, type Workspace } from "~/workspace/workspace";
import { AppProviders, type AppServices } from "./hooks";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
import { briefOf } from "./writing-tools";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// ---------------------------------------------------------------------------
// The stub server. Each request takes the next scripted response.

type Script = (signal: AbortSignal) => Response;
const scripts: Script[] = [];
const received: { path: string; body: unknown; auth: string | null }[] = [];

const server = Bun.serve({
  port: 0,
  async fetch(req) {
    received.push({
      path: new URL(req.url).pathname,
      body: await req.json(),
      auth: req.headers.get("authorization"),
    });
    const script = scripts.shift();
    return script
      ? script(req.signal)
      : new Response("no script", { status: 500 });
  },
});
afterAll(() => server.stop(true));

const encoder = new TextEncoder();
const chunk = (content: string) =>
  `data: ${JSON.stringify({
    model: "stub-model",
    choices: [{ index: 0, delta: { content } }],
  })}\n\n`;
const finish = `data: ${JSON.stringify({
  model: "stub-model",
  choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
})}\n\ndata: [DONE]\n\n`;

/** Streams `text` a few characters at a time; with `hold`, never finishes. */
function stream(text: string, { pauseMs = 4, hold = false } = {}): Script {
  const pieces = text.match(/[\s\S]{1,4}/g) ?? [];
  return (signal) =>
    new Response(
      new ReadableStream<Uint8Array>({
        async start(controller) {
          for (const piece of pieces) {
            if (signal.aborted) break;
            controller.enqueue(encoder.encode(chunk(piece)));
            await Bun.sleep(pauseMs);
          }
          if (hold && !signal.aborted) {
            await new Promise((resolve) =>
              signal.addEventListener("abort", resolve),
            );
          } else if (!signal.aborted) {
            controller.enqueue(encoder.encode(finish));
          }
          try {
            controller.close();
          } catch {
            // Already cancelled by the client.
          }
        },
      }),
      { headers: { "Content-Type": "text/event-stream" } },
    );
}

// ---------------------------------------------------------------------------
// The app.

const KEY = "sk-secret-123";
const PROFILE: BackendProfile = {
  name: "Stub",
  kind: "generic",
  baseUrl: `http://localhost:${server.port}/v1`,
  apiKey: KEY,
  model: "stub-model",
  sampler: { temperature: 0.8 },
};

const CONTENT: JsonValue = [
  { type: "h1", id: "h", children: [{ text: "The Salt Road" }] },
  { type: "p", id: "p1", children: [{ text: "Mara crossed the flats." }] },
  { type: "p", id: "p2", children: [{ text: "Night fell." }] },
];

const keyValueStore = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  const store: KeyValueStore & { data: Map<string, string> } = {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
  return store;
};

let root: Root | undefined;
let container: HTMLElement | undefined;
let storage: StorageAdapter;
let workspace: Workspace;
let services: AppServices;

beforeEach(async () => {
  scripts.length = 0;
  received.length = 0;
  storage = createMemoryStorage();
  (
    await storage.documents.save({
      id: "doc1",
      title: "The Mill",
      content: CONTENT,
      updatedAt: 1,
    })
  )._unsafeUnwrap();
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

async function render(keyValue: KeyValueStore, path = "/doc/doc1") {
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
    readOnly: false,
    saveDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  services = await createAppServices({
    workspace,
    keyValue,
    layerSource: (await import("./layers")).createLayerSource(),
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
  await until(() => path !== "/doc/doc1" || query(".prose") !== null);
  return container;
}

const query = <E extends Element = HTMLElement>(selector: string) =>
  container?.querySelector<E>(selector) ?? null;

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

/** The button whose text is `label`, inside `scope`. */
const button = (label: string, scope = ""): HTMLButtonElement | null =>
  [
    ...(container?.querySelectorAll<HTMLButtonElement>(`${scope} button`) ??
      []),
  ].find((b) => b.textContent === label) ?? null;

/** Sets a field's value the way React notices. */
async function type(
  field: HTMLTextAreaElement | HTMLInputElement,
  value: string,
) {
  const setter = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(field),
    "value",
  )?.set;
  await act(async () => {
    setter?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const plates = () => [
  ...(container?.querySelectorAll<HTMLElement>("section[data-ai-segment]") ??
    []),
];
const plateText = (plate: HTMLElement | undefined) =>
  [...(plate?.querySelectorAll("p") ?? [])]
    .map((p) => p.textContent)
    .join("\n");

const withProfile = () =>
  keyValueStore({
    "worldcrafter:w1:backend-profile": JSON.stringify(PROFILE),
  });

/** Puts the caret at the end of `p2`. */
async function caretInP2() {
  const editor = workspace.session("doc1")?.editor;
  if (!editor) throw new Error("expected the session");
  await act(async () =>
    editor.tf.select({ path: [2, 0], offset: "Night fell.".length }),
  );
  await until(() => query(".inline-generate") !== null, "the inline actions");
  return editor;
}

/** Puts the caret at the end of `p2` and presses Prompt beside it. */
async function generateNext() {
  await caretInP2();
  await click(query(".inline-generate-prompt"));
  await until(() => query(".request-slip") !== null, "the request slip");
}

const storedContent = async () => {
  await act(async () => {
    await workspace.session("doc1")?.flush();
  });
  return (await storage.documents.load("doc1"))._unsafeUnwrap().content;
};

test("generate next: see and edit the request, stream, accept", async () => {
  await render(withProfile());
  await generateNext();

  // The slip shows the exact request: where it goes, and the story so far.
  const slip = query(".request-slip");
  expect(slip?.querySelector(".context-viewer-target")?.textContent).toContain(
    `${PROFILE.baseUrl}/chat/completions`,
  );
  const areas = [...(slip?.querySelectorAll("textarea") ?? [])];
  const user = areas[1] as HTMLTextAreaElement;
  expect(user.value).toContain("Night fell.");
  // The key is a credential, not part of the request shown.
  expect(slip?.textContent).not.toContain(KEY);

  // The writer's edit is what gets sent.
  await type(user, `${user.value}\n\nKeep it short.`);
  const send = button("Send edited request", ".request-slip");
  expect(send).not.toBeNull();
  scripts.push(
    stream("The wind rose.\n\nIt carried salt from the flats.", { pauseMs: 8 }),
  );
  await click(send);

  // Streamed text appears in the plate while it generates.
  await until(
    () =>
      plates()[0]?.dataset.status === "generating" &&
      plateText(plates()[0]).length > 0,
    "streamed text",
  );
  expect(query(".request-slip")).toBeNull();
  expect(button("Stop", "section[data-ai-segment]")).not.toBeNull();
  expect(received).toHaveLength(1);
  expect(received[0]?.path).toBe("/v1/chat/completions");
  expect(received[0]?.auth).toBe(`Bearer ${KEY}`);
  const sent = received[0]?.body as { messages: { content: string }[] };
  expect(sent.messages[1]?.content).toBe(user.value);
  expect(sent.messages[1]?.content.endsWith("Keep it short.")).toBe(true);

  await until(() => plates()[0]?.dataset.status === "ready", "the end");
  const plate = plates()[0];
  expect(plateText(plate)).toBe(
    "The wind rose.\nIt carried salt from the flats.",
  );
  // The output follows the block the caret was in.
  const prose = [...(query(".prose")?.children ?? [])];
  expect(prose.indexOf(plate as HTMLElement)).toBe(3);

  // Accept: plain paragraphs, no plate.
  button("Accept", "section[data-ai-segment]")?.focus();
  await click(button("Accept", "section[data-ai-segment]"));
  await until(() => plates().length === 0, "the plate to go");
  // Writing goes on from its last word.
  expect(document.activeElement).toBe(query(".prose"));
  const caret = services.workspace.session("doc1")?.editor.selection;
  expect(caret?.anchor).toEqual({ path: [4, 0], offset: 31 });
  expect(caret?.focus).toEqual(caret?.anchor);
  const paragraphs = [...(query(".prose")?.querySelectorAll("p") ?? [])].map(
    (p) => p.textContent,
  );
  expect(paragraphs.slice(-2)).toEqual([
    "The wind rose.",
    "It carried salt from the flats.",
  ]);
  const stored = canonicalize(await storedContent()) as { type: string }[];
  expect(stored.map((block) => block.type)).toEqual(["h1", "p", "p", "p", "p"]);

  // Nothing stored carries the key.
  const everything = JSON.stringify([
    (await storage.requests.list())._unsafeUnwrap(),
    (await storage.annotations.list())._unsafeUnwrap(),
    (await storage.documents.list())._unsafeUnwrap(),
  ]);
  expect(everything).not.toContain(KEY);
});

test("regenerate replaces the segment; its request can be seen again", async () => {
  await render(withProfile());
  await generateNext();
  // Writing on with the slip open: the slip says the request is out of
  // date, and can put it together again from the same place.
  expect(query(".request-slip-stale")).toBeNull();
  const editor = workspace.session("doc1")?.editor;
  await act(async () =>
    editor?.tf.insertText(" Wind.", { at: { path: [2, 0], offset: 11 } }),
  );
  await until(() => query(".request-slip-stale") !== null, "the stale note");
  await click(button("Put it together again", ".request-slip"));
  await until(
    () =>
      query(".request-slip-stale") === null &&
      (query<HTMLTextAreaElement>(
        ".request-slip [data-role=user] textarea",
      )?.value.includes("Night fell. Wind.") ??
        false),
    "the request put together again",
  );
  expect(query(".request-slip")?.textContent).toContain(
    "Continues after “Night fell. Wind.”",
  );
  scripts.push(stream("First try."));
  await click(button("Send", ".request-slip"));
  await until(
    () =>
      plates()[0]?.dataset.status === "ready" &&
      plateText(plates()[0]) === "First try.",
    "the first output",
  );
  const firstId = plates()[0]?.dataset.aiSegment;

  scripts.push(stream("Second try."));
  await click(button("Regenerate", "section[data-ai-segment]"));
  await until(
    () =>
      plateText(plates()[0]) === "Second try." &&
      plates()[0]?.dataset.status === "ready",
    "the second output",
  );
  expect(plates()).toHaveLength(1);
  expect(plates()[0]?.dataset.aiSegment).not.toBe(firstId);
  // Regenerate resends the request that made the segment, unchanged.
  expect(received).toHaveLength(2);
  expect(received[1]?.body).toEqual(received[0]?.body);

  // Request shows that request, and sending it from there regenerates.
  await click(button("Request", "section[data-ai-segment]"));
  await until(() => query(".request-slip") !== null, "the segment's request");
  expect(query(".request-slip")?.textContent).toContain(
    "Sending it again writes another version in its place",
  );
  scripts.push(stream("Third try."));
  await click(button("Send", ".request-slip"));
  await until(
    () =>
      plateText(plates()[0]) === "Third try." &&
      plates()[0]?.dataset.status === "ready",
    "the third output",
  );
  expect(plates()).toHaveLength(1);
});

test("each result stays one step away, by a switch in the caption that keeps focus", async () => {
  await render(withProfile());
  await caretInP2();
  const caption = "section[data-ai-segment]";
  const ready = (text: string) =>
    until(
      () =>
        plateText(plates()[0]) === text &&
        plates()[0]?.dataset.status === "ready",
      text,
    );
  const named = (label: string) =>
    query<HTMLButtonElement>(`${caption} button[aria-label="${label}"]`);
  const shown = () => query(".ai-segment-versions")?.textContent;
  const press = async (target: HTMLButtonElement | null) => {
    target?.focus();
    await click(target);
  };
  const focused = () =>
    document.activeElement?.closest("section[data-ai-segment]") === plates()[0]
      ? (document.activeElement?.getAttribute("aria-label") ??
        document.activeElement?.textContent)
      : null;

  scripts.push(stream("First try."));
  await click(query(".inline-generate button"));
  await ready("First try.");
  // With nothing to go back to, there is no switch.
  expect(query(".ai-segment-versions")).toBeNull();

  scripts.push(stream("Second try.", { pauseMs: 15 }));
  await press(button("Regenerate", caption));
  await until(() => button("Stop", caption) !== null, "Stop");
  // Not on Stop: the next space would cancel the draft.
  await until(() => focused() === "AI text", "focus on the caption");
  await ready("Second try.");
  expect(shown()).toBe("Version 2 of 2");
  await until(() => focused() === "Regenerate", "focus on Regenerate");

  await press(named("Previous version"));
  await ready("First try.");
  expect(shown()).toBe("Version 1 of 2");
  await until(() => focused() === "Previous version", "focus on Previous");
  // At the end it stays focused, says so and does nothing.
  expect(named("Previous version")?.getAttribute("aria-disabled")).toBe("true");
  await press(named("Previous version"));
  expect(shown()).toBe("Version 1 of 2");

  // Its undo and redo are the page's own.
  const editor = workspace.session("doc1")?.editor;
  await act(async () => editor?.undo());
  await ready("Second try.");
  expect(shown()).toBe("Version 2 of 2");
  await press(named("Previous version"));
  await ready("First try.");

  scripts.push(stream("Third try."));
  await click(button("Regenerate", caption));
  await ready("Third try.");
  expect(shown()).toBe("Version 3 of 3");

  // Only what is on the page is stored as the document's text.
  const text = JSON.stringify(await storedContent());
  expect(text).toContain("Third try.");
  expect(text).not.toMatch(/First|Second/);

  // Accepted, it is ordinary text, and the notice says where the others are.
  await click(button("Accept", caption));
  await until(() => plates().length === 0, "the plate to go");
  expect(container?.textContent).toContain(
    "Accepted. The other 2 versions are under Earlier versions.",
  );
  await click(button("Earlier versions", ".document-toolbar"));
  const branch = ".earlier-passage";
  await until(() => query(branch) !== null, "the versions");
  const versions = [
    ...(container?.querySelectorAll<HTMLElement>("[data-version-id]") ?? []),
  ];
  // No version is the writer's original, so none is offered as one.
  expect(
    versions.map((v) => v.querySelector(".tool-row-main")?.textContent),
  ).toEqual(["Version 1", "Version 2", "Version 3In the text"]);
  await click(button("Put back", ".earlier-list [data-active=false]"));
  await ready("First try.");
  expect(shown()).toBe("Version 1 of 3");
  await pickMenu(
    container as HTMLElement,
    "Actions for One paragraph",
    "Keep the current version only",
  );
  await click(button("Let them go", branch));
  await until(() => query(".ai-segment-versions") === null, "one version");
  expect(plateText(plates()[0])).toBe("First try.");
});

test("removing one of two versions ends the choice, and Undo brings it back", async () => {
  await render(withProfile());
  await caretInP2();
  const caption = "section[data-ai-segment]";
  const ready = (text: string) =>
    until(
      () =>
        plateText(plates()[0]) === text &&
        plates()[0]?.dataset.status === "ready",
      text,
    );
  scripts.push(stream("First try."));
  await click(query(".inline-generate button"));
  await ready("First try.");
  scripts.push(stream("Second try."));
  await click(button("Regenerate", caption));
  await ready("Second try.");
  const shown = () => query(".ai-segment-versions")?.textContent;
  await click(button("Earlier versions", ".document-toolbar"));

  // The one off the page, then the one on it, which the other replaces.
  for (const [name, left] of [
    ["Version 1", "Second try."],
    ["Version 2", "First try."],
  ] as const) {
    await until(() => shown() === "Version 2 of 2", "both versions");
    await pickMenu(container as HTMLElement, `Actions for ${name}`, "Remove");
    await until(() => query(".earlier-passage") === null, "one version");
    await ready(left);
    await click(button("Undo", ".tool-undo"));
    await until(() => query(".earlier-passage") !== null, "the choice");
  }
  // Undo gives the version back without putting it in the text.
  expect(plateText(plates()[0])).toBe("First try.");
  expect(shown()).toBe("Version 1 of 2");
});

test("when the text a request continues from is gone, the slip offers to put it together at the caret", async () => {
  await render(withProfile());
  await generateNext();
  expect(query(".request-slip")?.textContent).toContain(
    "Continues after “Night fell.”",
  );
  const editor = workspace.session("doc1")?.editor;
  if (!editor) throw new Error("expected the session");
  // The writer deletes that paragraph and puts the caret in the one before.
  await act(async () => {
    editor.tf.removeNodes({ at: [2] });
    editor.tf.select({ path: [1, 0], offset: 4 });
  });
  await until(
    () =>
      query(".request-slip")?.textContent?.includes(
        "The text this request continues from is no longer in the document.",
      ) ?? false,
    "the note that the place is gone",
  );
  // Not "at the end", and it can't be sent to nowhere.
  expect(query(".request-slip")?.textContent).not.toContain("at the end");
  expect(button("Send", ".request-slip")?.disabled).toBe(true);
  expect(button("Put it together again", ".request-slip")).toBeNull();

  await click(button("Put it together at the caret", ".request-slip"));
  await until(
    () =>
      query(".request-slip")?.textContent?.includes(
        "Continues after “Mara crossed the flats.”",
      ) ?? false,
    "the request put together at the caret",
  );
  expect(button("Send", ".request-slip")?.disabled).toBe(false);
  scripts.push(stream("Here."));
  await click(button("Send", ".request-slip"));
  await until(() => plates()[0]?.dataset.status === "ready", "the output");
  const prose = [...(query(".prose")?.children ?? [])];
  expect(prose.indexOf(plates()[0] as HTMLElement)).toBe(2);
});

/** Presses a key in the document text, as the writer would. */
const pressKey = async (
  key: string,
  mods: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean } = {},
  target: Element | null = query(".prose"),
) => {
  if (!target) throw new Error("nothing to press keys in");
  await act(async () => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        ...mods,
      }),
    );
  });
};

test("Generate next at the caret sends at once, placing the AI text after the caret's block", async () => {
  await render(withProfile());
  const editor = await caretInP2();
  await act(async () => editor.tf.select({ path: [1, 0], offset: 4 }));
  scripts.push(stream("The flats went on."));
  await click(query(".inline-generate-next"));
  await until(() => plates()[0]?.dataset.status === "ready", "the output");
  // No slip in between: the request went as assembled.
  expect(query(".request-slip")).toBeNull();
  expect(received).toHaveLength(1);
  expect(
    (received[0]?.body as { messages: { content: string }[] }).messages[1]
      ?.content,
  ).toContain("Mara crossed the flats.");
  const prose = [...(query(".prose")?.children ?? [])];
  expect(prose.indexOf(plates()[0] as HTMLElement)).toBe(2);
  expect(plateText(plates()[0])).toBe("The flats went on.");
});

/**
 * Holds the story bible's read, which assembling a request makes, until
 * the returned release is called.
 */
function holdBibleRead() {
  const records = storage.storyRecords;
  const list = records.list.bind(records);
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started = false;
  records.list = () => {
    started = true;
    return ResultAsync.fromSafePromise(released).andThen(() => list());
  };
  return {
    started: () => started,
    release: async () => {
      records.list = list;
      release();
      await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
    },
  };
}

test("Stop while Generate next is assembling sends nothing", async () => {
  await render(withProfile());
  await caretInP2();
  const held = holdBibleRead();
  scripts.push(stream("Late output."));
  await click(query(".inline-generate-next"));
  await until(held.started, "the bible read");
  await act(() => services.generation.stop("doc1"));
  await held.release();
  expect(received).toHaveLength(0);
  expect(plates()).toHaveLength(0);
});

test("closing the tab while Generate next is assembling sends nothing and changes nothing", async () => {
  await render(withProfile());
  const editor = await caretInP2();
  const held = holdBibleRead();
  scripts.push(stream("Late output."));
  await click(query(".inline-generate-next"));
  await until(held.started, "the bible read");
  await click(query('[aria-label="Close The Mill"]'));
  await until(() => workspace.session("doc1") === undefined, "the close");
  await held.release();
  expect(received).toHaveLength(0);
  expect(JSON.stringify(editor.children)).not.toContain("Late output.");
  expect(query(".notices")?.textContent ?? "").not.toContain("AI text");
  expect(JSON.stringify(await storedContent())).not.toContain("Late output.");
});

test("the inline actions show once the caret rests in the focused text, and hide while it generates", async () => {
  await render(withProfile());
  const editor = await caretInP2();
  const bar = () => query(".inline-generate");
  // The editor doesn't have focus yet.
  expect(bar()?.dataset.visible).toBe("false");
  await act(async () => editor.tf.focus());
  expect(bar()?.dataset.visible).toBe("false");
  await until(() => bar()?.dataset.visible === "true", "the caret to rest");
  expect(
    query(".inline-generate-next")?.getAttribute("aria-keyshortcuts"),
  ).toBe("Control+Enter Meta+Enter");
  // Typing hides them until the caret rests again.
  await act(async () => editor.tf.insertText(" Late."));
  expect(bar()?.dataset.visible).toBe("false");
  await until(() => bar()?.dataset.visible === "true", "the caret to rest");
  // Hidden while a generation runs.
  scripts.push(stream("Half of a sentence that never ends", { hold: true }));
  await pressKey("Enter", { ctrlKey: true });
  // Wait for the text, not just the plate: a generation stopped before any
  // text arrives discards its empty plate, and no plate ever reads "ready".
  await until(
    () => plateText(plates()[0]) === "Half of a sentence that never ends",
    "the streamed text",
  );
  expect(bar()?.dataset.visible).toBe("false");
  await pressKey("Escape");
  await until(() => plates()[0]?.dataset.status === "ready", "the stop");
});

test("shortcuts: Mod+Enter generates at once, Escape stops, Mod+Shift+Enter accepts at the caret", async () => {
  await render(withProfile());
  const editor = await caretInP2();

  // Mod+Enter in the text sends the request as assembled.
  scripts.push(stream("Half of a sentence that never ends", { hold: true }));
  await pressKey("Enter", { ctrlKey: true });
  await until(
    () => plateText(plates()[0]) === "Half of a sentence that never ends",
    "the streamed text",
  );
  expect(query(".request-slip")).toBeNull();
  expect(received).toHaveLength(1);

  // Escape stops it, keeping the text.
  await pressKey("Escape");
  await until(() => plates()[0]?.dataset.status === "ready", "the stop");
  expect(plateText(plates()[0])).toBe("Half of a sentence that never ends");

  // Accept wants the caret in the AI text.
  await pressKey("Enter", { ctrlKey: true, shiftKey: true });
  expect(query(".notices")?.textContent).toContain(
    "Put the caret in the AI text to accept it.",
  );
  expect(plates()).toHaveLength(1);
  await act(async () => editor.tf.select({ path: [3, 0, 0], offset: 2 }));
  await pressKey("Enter", { ctrlKey: true, shiftKey: true });
  await until(() => plates().length === 0, "the plate to go");
  const paragraphs = [...(query(".prose")?.querySelectorAll("p") ?? [])].map(
    (p) => p.textContent,
  );
  expect(paragraphs.at(-1)).toBe("Half of a sentence that never ends");
});

test("with a slip open, Mod+Enter from the text sends it, edits included", async () => {
  await render(withProfile());
  await generateNext();
  const user = query<HTMLTextAreaElement>(
    ".request-slip [data-role=user] textarea",
  ) as HTMLTextAreaElement;
  await type(user, `${user.value}\n\nKeep it short.`);
  scripts.push(stream("Short."));
  await pressKey("Enter", { ctrlKey: true });
  await until(() => plates()[0]?.dataset.status === "ready", "the output");
  expect(
    (received[0]?.body as { messages: { content: string }[] }).messages[1]
      ?.content,
  ).toEndWith("Keep it short.");
});

test("Escape in the slip closes it and stops nothing", async () => {
  await render(withProfile());
  await generateNext();
  await pressKey("Escape", {}, query(".request-slip"));
  await until(() => query(".request-slip") === null, "the slip to close");
  expect(query(".notices")?.textContent ?? "").not.toContain("Stopped");
});

test("stop keeps the partial text", async () => {
  await render(withProfile());
  await generateNext();
  scripts.push(stream("Half of a sentence that never ends", { hold: true }));
  await click(button("Send", ".request-slip"));
  await until(
    () => plateText(plates()[0]) === "Half of a sentence that never ends",
    "the partial text",
  );
  await click(button("Stop", "section[data-ai-segment]"));
  await until(() => plates()[0]?.dataset.status === "ready", "the stop");
  expect(plateText(plates()[0])).toBe("Half of a sentence that never ends");
  expect(query(".notices")?.textContent).toContain(
    "Stopped. The text so far is kept.",
  );
  const stored = JSON.stringify(await storedContent());
  expect(stored).toContain("Half of a sentence that never ends");
  // Ready again: Accept and Regenerate are back.
  expect(button("Accept", "section[data-ai-segment]")?.disabled).toBe(false);
});

test("with no model set up, Generate next leads to the model settings, which store it per world", async () => {
  const keyValue = keyValueStore();
  await render(keyValue);
  await caretInP2();
  await click(query(".inline-generate-next"));
  await until(() => query(".settings-sheet") !== null, "the model settings");
  expect(query(".notices")?.textContent).toContain(
    "Set up the model this world generates with first.",
  );

  const field = (label: string) =>
    [
      ...(container?.querySelectorAll<HTMLElement>(".provider-dialog .field") ??
        []),
    ]
      .find((f) => f.querySelector("label")?.textContent === label)
      ?.querySelector<HTMLInputElement | HTMLTextAreaElement>(
        "input, textarea",
      );
  await click(button("Add provider", ".settings-section"));
  const key = field("API key") as HTMLInputElement;
  expect(key.type).toBe("password");
  await type(field("Base URL") as HTMLInputElement, "not a url");
  await click(button("Save", ".provider-dialog"));
  expect(query(".provider-dialog [role=alert]")?.textContent).toContain(
    "isn't a URL",
  );

  await type(field("Name") as HTMLInputElement, "Stub");
  await type(field("Base URL") as HTMLInputElement, `${PROFILE.baseUrl}/`);
  await type(key, KEY);
  await type(field("Default model") as HTMLInputElement, "stub-model");
  await click(button("Save", ".provider-dialog"));
  expect(query(".settings-outcome")?.textContent).toBe("Saved for this world.");
  const saved = createProviderStore(keyValue, "w1").profiles.prose.get();
  expect(saved).toEqual({
    name: expect.stringMatching(/^profile-/),
    label: "Stub",
    kind: "llamacpp",
    baseUrl: PROFILE.baseUrl,
    apiKey: KEY,
    model: "stub-model",
    sampler: { temperature: 0.8 },
  });
  expect(services.generation.profile.get()?.label).toBe("Stub");

  await click(query(".provider-list button"));
  await type(field("Name") as HTMLInputElement, "Renamed");
  await click(button("Save", ".provider-dialog"));
  expect(services.generation.profile.get()?.label).toBe("Renamed");
  expect(
    createProviderStore(keyValue, "w1").profiles.prose.get(),
  ).toMatchObject({ name: saved?.name, label: "Renamed" });
  // Nothing about the model went into the world's storage.
  expect(
    JSON.stringify((await storage.documents.list())._unsafeUnwrap()),
  ).not.toContain(KEY);

  // Through the app's server, the key is the server's: none is kept here.
  await click(query(".provider-list button"));
  const through = [
    ...(container?.querySelectorAll<HTMLLabelElement>(".segmented label") ??
      []),
  ].find((label) => label.textContent === "Through this app's server");
  await click(through?.querySelector("input") ?? null);
  expect((field("API key") as HTMLInputElement).disabled).toBe(true);
  await click(button("Save", ".provider-dialog"));
  expect(query(".provider-dialog [role=alert]")?.textContent).toContain(
    "https://",
  );
  await type(field("Base URL") as HTMLInputElement, "https://llm.example/v1");
  await click(button("Save", ".provider-dialog"));
  expect(query(".settings-outcome")?.textContent).toBe("Saved for this world.");
  const proxied = keyValue.data.get("worldcrafter:w1:backend-profile") ?? "";
  expect(
    createProviderStore(keyValue, "w1").profiles.prose.get(),
  ).toMatchObject({
    name: saved?.name,
    baseUrl: "https://llm.example/v1",
    proxied: true,
  });
  expect(proxied).not.toContain(KEY);
});

test("a request that fails with nothing received brings its slip back, edits included", async () => {
  await render(withProfile());
  await generateNext();
  const user = query<HTMLTextAreaElement>(
    ".request-slip [data-role=user] textarea",
  ) as HTMLTextAreaElement;
  await type(user, `${user.value}\n\nMy edit.`);
  scripts.push(() => new Response("busy", { status: 503 }));
  await click(button("Send edited request", ".request-slip"));
  await until(
    () => (query(".notices")?.textContent ?? "").includes("Generation failed"),
    "the failure",
  );
  expect(plates()).toHaveLength(0);
  await until(() => query(".request-slip") !== null, "the slip to come back");
  // It shows the stored edit, ready to send again.
  expect(
    query<HTMLTextAreaElement>(".request-slip [data-role=user] textarea")
      ?.value,
  ).toBe(user.value);
  expect(button("Send", ".request-slip")).not.toBeNull();
  expect(
    (received[0]?.body as { messages: { content: string }[] }).messages[1]
      ?.content,
  ).toBe(user.value);
});

test("accepting a segment puts away the slip showing its request", async () => {
  await render(withProfile());
  await generateNext();
  scripts.push(stream("Made."));
  await click(button("Send", ".request-slip"));
  await until(() => plates()[0]?.dataset.status === "ready", "the output");
  await click(button("Request", "section[data-ai-segment]"));
  await until(() => query(".request-slip") !== null, "the segment's request");
  await click(button("Accept", "section[data-ai-segment]"));
  await until(() => plates().length === 0, "the plate to go");
  expect(query(".request-slip")).toBeNull();
});

test("after the model is renamed and moved, earlier AI text still regenerates there", async () => {
  await render(withProfile());
  await generateNext();
  scripts.push(stream("First."));
  await click(button("Send", ".request-slip"));
  await until(() => plates()[0]?.dataset.status === "ready", "the output");

  // Rename it and move it: the same stub under another address.
  // Settings opens from the sidebar foot.
  await click(
    [
      ...(container?.querySelectorAll<HTMLAnchorElement>(".rail-foot a") ?? []),
    ].find((link) => link.getAttribute("aria-label") === "Settings") ?? null,
  );
  await until(() => query(".settings-sheet") !== null, "the model settings");
  await click(query(".provider-list button"));
  // Each Settings sheet prefixes its own IDs.
  const input = (id: string) =>
    query<HTMLInputElement>(`[id$="-${id}"]`) as HTMLInputElement;
  await type(input("model-name"), "Moved");
  const moved = `http://127.0.0.1:${server.port}/v1`;
  await type(input("model-base-url"), moved);
  // The new host must only see credentials supplied for it.
  expect(input("model-api-key").value).toBe("");
  await type(input("model-api-key"), "moved-key");
  await click(button("Save", ".provider-dialog"));
  expect(query(".settings-outcome")?.textContent).toBe("Saved for this world.");
  await click(query(".tab a"));
  await until(() => plates().length === 1, "the document again");

  const storedRequests = async () =>
    (await storage.requests.list())._unsafeUnwrap().length;
  const before = await storedRequests();
  await click(button("Request", "section[data-ai-segment]"));
  await until(() => query(".request-slip") !== null, "the segment's request");
  const slip = query(".request-slip")?.textContent ?? "";
  expect(slip).toContain("The model settings have changed");
  expect(slip).toContain(`Moved · chat · ${moved}/chat/completions`);
  await click(button("Close", ".request-slip"));
  // Looking at it stores nothing.
  expect(await storedRequests()).toBe(before);

  scripts.push(stream("Second."));
  await click(button("Regenerate", "section[data-ai-segment]"));
  await until(
    () =>
      plateText(plates()[0]) === "Second." &&
      plates()[0]?.dataset.status === "ready",
    "the regenerated output",
  );
  expect(received).toHaveLength(2);
  expect(received[1]?.auth).toBe("Bearer moved-key");
  // Regenerate from the caption says where it went.
  expect(query(".notices")?.textContent).toContain(RETARGETED);
  expect(await storedRequests()).toBe(before + 1);
  // The stored request that was sent goes to the profile's own URL.
  const urls = (await storage.requests.list())
    ._unsafeUnwrap()
    .map((r) => (r.request as { request: { url: string } }).request.url);
  expect(urls).toContain(`${moved}/chat/completions`);
});

test("a model the writer chose in the slip stays through Request and Regenerate", async () => {
  await render(withProfile());
  await generateNext();
  const parameters = query<HTMLTextAreaElement>(
    ".request-slip [data-role=parameters] textarea",
  ) as HTMLTextAreaElement;
  await type(
    parameters,
    parameters.value.replace('"stub-model"', '"writer-chosen-model"'),
  );
  scripts.push(stream("First."));
  await click(button("Send edited request", ".request-slip"));
  await until(() => plates()[0]?.dataset.status === "ready", "the output");
  expect((received[0]?.body as { model: string }).model).toBe(
    "writer-chosen-model",
  );

  await click(button("Request", "section[data-ai-segment]"));
  await until(() => query(".request-slip") !== null, "the segment's request");
  expect(query(".request-slip")?.textContent).not.toContain(
    "The model settings have changed",
  );
  expect(
    query<HTMLTextAreaElement>(".request-slip [data-role=parameters] textarea")
      ?.value,
  ).toContain('"writer-chosen-model"');
  await click(button("Close", ".request-slip"));

  scripts.push(stream("Second."));
  await click(button("Regenerate", "section[data-ai-segment]"));
  await until(
    () =>
      plateText(plates()[0]) === "Second." &&
      plates()[0]?.dataset.status === "ready",
    "the regenerated output",
  );
  expect((received[1]?.body as { model: string }).model).toBe(
    "writer-chosen-model",
  );
});

function changeWriting(profile: BackendProfile) {
  const store = services.models.providers;
  const catalog = store.get();
  const provider = connection({ ...profile, name: "prose" });
  const next = updateProvider(catalog, provider, ["prose", "agent", "ideas"]);
  store
    .save(
      selectModel(
        next,
        "prose",
        assignment(provider.name, profile),
        profile.guidance ?? "",
      ),
    )
    ._unsafeUnwrap();
}

test("a request shown retargeted in the slip is stored once, when sent", async () => {
  await render(withProfile());
  await generateNext();
  scripts.push(stream("First."));
  await click(button("Send", ".request-slip"));
  await until(() => plates()[0]?.dataset.status === "ready", "the output");

  // Another model at the same server.
  changeWriting({ ...PROFILE, model: "other-model" });
  const storedRequests = async () =>
    (await storage.requests.list())._unsafeUnwrap().length;
  const before = await storedRequests();
  await click(button("Request", "section[data-ai-segment]"));
  await until(() => query(".request-slip") !== null, "the segment's request");
  expect(query(".request-slip")?.textContent).toContain(
    "The model settings have changed",
  );
  expect(
    query<HTMLTextAreaElement>(".request-slip [data-role=parameters] textarea")
      ?.value,
  ).toContain('"other-model"');
  expect(await storedRequests()).toBe(before);

  scripts.push(stream("Second."));
  await click(button("Send", ".request-slip"));
  await until(
    () =>
      plateText(plates()[0]) === "Second." &&
      plates()[0]?.dataset.status === "ready",
    "the regenerated output",
  );
  expect((received[1]?.body as { model: string }).model).toBe("other-model");
  expect(await storedRequests()).toBe(before + 1);
});

/** Generates once, then changes the profile to `next`. */
async function generateThenChange(next: BackendProfile) {
  await render(withProfile());
  await generateNext();
  scripts.push(stream("First."));
  await click(button("Send", ".request-slip"));
  await until(() => plates()[0]?.dataset.status === "ready", "the output");
  changeWriting(next);
  await click(button("Request", "section[data-ai-segment]"));
  await until(() => query(".request-slip") !== null, "the segment's request");
  expect(query(".request-slip")?.textContent).toContain(
    "The model settings have changed",
  );
}

/** Regenerates from the caption and returns the model it sent. */
async function regenerateModel(text: string) {
  scripts.push(stream(text));
  await click(button("Regenerate", "section[data-ai-segment]"));
  await until(
    () =>
      plateText(plates()[0]) === text &&
      plates()[0]?.dataset.status === "ready",
    `the output ${text}`,
  );
  return (received.at(-1)?.body as { model: string }).model;
}

test("a model edited in a retargeted slip stays, as the profile hasn't changed again", async () => {
  await generateThenChange({
    ...PROFILE,
    baseUrl: `http://127.0.0.1:${server.port}/v1`,
    model: "model-b",
  });
  const parameters = query<HTMLTextAreaElement>(
    ".request-slip [data-role=parameters] textarea",
  ) as HTMLTextAreaElement;
  await type(parameters, parameters.value.replace('"model-b"', '"mine"'));
  scripts.push(stream("Second."));
  await click(button("Send edited request", ".request-slip"));
  await until(
    () =>
      plateText(plates()[0]) === "Second." &&
      plates()[0]?.dataset.status === "ready",
    "the second output",
  );
  expect((received[1]?.body as { model: string }).model).toBe("mine");

  await click(button("Request", "section[data-ai-segment]"));
  await until(() => query(".request-slip") !== null, "the segment's request");
  expect(query(".request-slip")?.textContent).not.toContain(
    "The model settings have changed",
  );
  await click(button("Close", ".request-slip"));
  expect(await regenerateModel("Third.")).toBe("mine");
});

test("after sending a retargeted slip, a later model change still applies", async () => {
  await generateThenChange({ ...PROFILE, model: "model-b" });
  scripts.push(stream("Second."));
  await click(button("Send", ".request-slip"));
  await until(
    () =>
      plateText(plates()[0]) === "Second." &&
      plates()[0]?.dataset.status === "ready",
    "the second output",
  );
  expect((received[1]?.body as { model: string }).model).toBe("model-b");
  changeWriting({ ...PROFILE, model: "model-c" });
  expect(await regenerateModel("Third.")).toBe("model-c");
});

/** Saves the lighthouse bible with its arrival scene's prose held in doc1. */
async function linkArrivalToDoc1() {
  const story = parseStory(
    await Bun.file(
      new URL("../story/fixtures/lighthouse.story.json", import.meta.url),
    ).text(),
  )._unsafeUnwrap();
  (
    await saveStory(
      storage,
      {
        ...story,
        scenes: story.scenes.map((scene) =>
          scene.id === "arrival" ? { ...scene, documentId: "doc1" } : scene,
        ),
      },
      1000,
    )
  )._unsafeUnwrap();
}

test("Writing and Brainstorm keep the scene prefix across a saved continuation", async () => {
  await linkArrivalToDoc1();
  await render(withProfile());
  const session = workspace.session("doc1");
  if (!session) throw new Error("missing session");
  const brainstorm = async (direction: string) => {
    const result = await services.generation.tryText(
      session,
      briefOf("Brainstorm", "", direction),
      true,
      new AbortController().signal,
      () => {},
    );
    expect(result.ok).toBe(true);
  };
  scripts.push(
    stream("A bell."),
    stream("Ivo lit the lamp."),
    stream("A gull."),
    stream("He waited."),
  );
  await act(async () => {
    await brainstorm("What could Mara hear?");
    await services.generation.generateNext("doc1");
    await brainstorm("What could Ivo hear?");
    await services.generation.generateNext("doc1");
  });
  expect(received).toHaveLength(4);
  const inputs = received.map(
    (r) =>
      (r.body as { messages: { role: string; content: string }[] }).messages,
  );
  for (const index of [0, 1]) {
    const before = inputs[index];
    const after = inputs[index + 2];
    expect(before?.[0]?.content).toContain("## People in it");
    expect(after?.[0]).toEqual(before?.[0]);
    const story = before?.[1]?.content.split("Night fell.")[0];
    expect(before?.[1]?.content).toContain("Night fell.");
    expect(after?.[1]?.content).toStartWith(`${story}Night fell.`);
    expect(after?.[1]?.content).toContain("Ivo lit the lamp.");
  }
  expect(inputs[2]?.[1]?.content).toEndWith("What could Ivo hear?");
});

test("the slip shows the scene's story bible sections, to pin or leave out", async () => {
  await linkArrivalToDoc1();
  await render(withProfile());
  await generateNext();

  const sectionList = () =>
    [
      ...(query(".request-slip")?.querySelectorAll(
        "[aria-label='Story bible sections'] li",
      ) ?? []),
    ].map((li) => [
      li.querySelector("summary")?.textContent ?? "",
      li.getAttribute("data-included"),
    ]);
  const system = () =>
    (
      query(".request-slip")?.querySelectorAll("textarea")[0] as
        | HTMLTextAreaElement
        | undefined
    )?.value ?? "";
  expect(query(".request-slip")?.textContent).toContain("Story bible");
  expect(sectionList().map(([text]) => (text ?? "").split(" · ")[0])).toEqual([
    "The scene",
    "What the reader has been told before it",
    "Events it depicts",
    "People in it",
  ]);
  expect(system()).toContain("## People in it");

  // Leave out: the request is put together again without it.
  await click(
    query("button[aria-label='Leave out People in it']") as Element | null,
  );
  await until(() => !system().includes("## People in it"), "the reassembly");
  expect(sectionList()[3]?.[1]).toBe("false");
  expect(sectionList()[3]?.[0]).toContain("Left out");
  expect(services.generation.sections("doc1")).toEqual({
    pinned: [],
    excluded: ["People in it"],
  });

  // Pin one, then the scene stops holding doc1: the next request has no
  // bible, and the pins and exclusions are cleared, with a notice.
  await click(query("button[aria-label='Pin The scene']") as Element | null);
  await until(
    () => services.generation.sections("doc1").pinned.length === 1,
    "the pin",
  );
  expect(query("button[aria-label='Unpin The scene']")).not.toBeNull();
  (
    await services.bible.execute({
      type: "setSceneDocument",
      id: "arrival",
      documentId: null,
    })
  )._unsafeUnwrap();
  await act(() => services.generation.openRequest("doc1"));
  await until(
    () => query("[aria-label='Story bible sections']") === null,
    "a slip without the bible",
  );
  expect(services.generation.sections("doc1")).toEqual({
    pinned: [],
    excluded: [],
  });
  expect(query(".notices")?.textContent).toContain(
    "pinned and left-out bible sections were cleared",
  );
  expect(system()).not.toContain("## The scene");
});

test("Prompt keeps unsent message and parameter edits until explicit discard", async () => {
  await linkArrivalToDoc1();
  await render(withProfile());
  await generateNext();
  const before = services.generation.slip.get()?.record.id;
  for (const role of ["user", "parameters"]) {
    const field = query<HTMLTextAreaElement>(
      `.request-slip [data-role="${role}"] textarea`,
    );
    if (!field) throw new Error("Missing prompt field");
    const original = field.value;
    const change = role === "parameters" ? "{" : "Only the last paragraph.";
    await type(field, change);
    const pin = query<HTMLButtonElement>("button[aria-label='Pin The scene']");
    expect(pin?.disabled).toBe(true);
    expect(query(".request-slip")?.textContent).toContain("Discard edits");
    await click(pin);
    await act(async () => {
      await services.generation.selectSections({
        pinned: ["The scene"],
        excluded: [],
      });
      await services.generation.openRequest("doc1");
    });
    expect(services.generation.slip.get()?.record.id).toBe(before);
    expect(services.generation.sections("doc1").pinned).toEqual([]);
    expect(field.value).toBe(change);
    await click(button("Discard edits", ".request-slip"));
    expect(field.value).toBe(original);
    expect(pin?.disabled).toBe(false);
  }
  expect(received).toHaveLength(0);
});

test("rebuilding a section keeps keyboard focus off Send", async () => {
  await linkArrivalToDoc1();
  await render(withProfile());
  await generateNext();
  const pin = query<HTMLButtonElement>("button[aria-label='Pin The scene']");
  if (!pin) throw new Error("Missing section pin");
  pin.focus();
  await click(pin);
  await until(
    () => pin.getAttribute("aria-pressed") === "true",
    "section to be pinned",
  );
  await act(
    async () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  );
  expect(document.activeElement === pin).toBe(true);
  expect(received).toHaveLength(0);
});

test("while a section change is put together, the old request can't be sent, and closing the slip drops it", async () => {
  await linkArrivalToDoc1();
  await render(withProfile());
  await generateNext();
  const first = services.generation.slip.get()?.record.id;

  // Hold the next read of the bible.
  const list = storage.storyRecords.list.bind(storage.storyRecords);
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  storage.storyRecords.list = (...args) =>
    ResultAsync.fromSafePromise(held).andThen(() => list(...args));

  await click(
    query("button[aria-label='Leave out People in it']") as Element | null,
  );
  await until(
    () => services.generation.slip.get()?.assembling === true,
    "the rebuild to start",
  );
  expect(query(".request-slip")?.textContent).toContain(
    "Putting the request together again",
  );
  expect(button("Send", ".request-slip")?.disabled).toBe(true);
  expect(query<HTMLFieldSetElement>(".context-viewer-fields")?.disabled).toBe(
    true,
  );
  const pin = query<HTMLButtonElement>("button[aria-label='Pin The scene']");
  expect(pin?.getAttribute("aria-disabled")).toBe("true");
  await click(pin);
  expect(services.generation.sections("doc1").pinned).toEqual([]);

  // Neither Send nor a second change goes through meanwhile.
  await act(() => services.generation.sendSlip(null));
  await act(() =>
    services.generation.selectSections({ pinned: ["The scene"], excluded: [] }),
  );
  expect(received).toHaveLength(0);
  expect(services.generation.slip.get()?.record.id).toBe(first);

  // Closed before it is done, the slip stays closed.
  await click(button("Close", ".request-slip"));
  expect(query(".request-slip")).toBeNull();
  release();
  storage.storyRecords.list = list;
  await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
  expect(services.generation.slip.get()).toBeNull();
  expect(query(".request-slip")).toBeNull();
  expect(received).toHaveLength(0);

  // Reopened, the request has the change, and the rebuild is finished.
  await generateNext();
  expect(services.generation.slip.get()?.assembling).toBe(false);
  expect(
    (
      query(".request-slip")?.querySelectorAll("textarea")[0] as
        | HTMLTextAreaElement
        | undefined
    )?.value,
  ).not.toContain("## People in it");
});

test("a request put together at the caret during a section change is the one shown", async () => {
  await linkArrivalToDoc1();
  await render(withProfile());
  await generateNext();
  expect(services.generation.slip.get()?.record.after).toBe("p2");

  const list = storage.storyRecords.list.bind(storage.storyRecords);
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  storage.storyRecords.list = (...args) =>
    ResultAsync.fromSafePromise(held).andThen(() => list(...args));

  const changed = services.generation.selectSections({
    pinned: [],
    excluded: ["People in it"],
  });
  const atCaret = services.generation.openRequest("doc1", "p1");
  release();
  storage.storyRecords.list = list;
  await act(async () => {
    await Promise.all([changed, atCaret]);
  });

  const shown = services.generation.slip.get();
  expect(shown?.record.after).toBe("p1");
  expect(shown?.assembling).toBe(false);
  // The newer request was assembled with the change.
  expect(JSON.stringify(shown?.record.request.body)).not.toContain(
    "## People in it",
  );
});

test("Writing tools put a generated rewrite over the words and keep the old ones, and save inserted prose with provenance", async () => {
  await render(withProfile());
  const editor = await caretInP2();
  await act(async () =>
    editor.tf.select({
      anchor: { path: [2, 0], offset: 0 },
      focus: { path: [2, 0], offset: 5 },
    }),
  );
  await click(button("Rewrite", ".selection-toolbar"));
  scripts.push(stream("Dusk"));
  await click(button("Rewrite", ".writing-actions"));
  await until(() => !!button("Replace passage"), "a generated version");
  expect(JSON.stringify(received[0]?.body)).toContain("Rewrite the excerpt");
  await click(button("Replace passage"));
  await until(() => !!query(".writing-body output"));
  // It is the app's own change, not one to the words it is about.
  expect(query(".writing-body .tool-problem")).toBeNull();
  expect(JSON.stringify(editor.children[2])).toContain("Dusk fell.");
  const records = (
    await storage.annotations.listForDocument("doc1")
  )._unsafeUnwrap();
  expect(
    JSON.stringify(records.find((r) => r.kind === "passage_branches")),
  ).toContain("Night");
  // What is in the text can't go in again beside itself.
  expect(button("Insert after passage")?.disabled).toBe(true);

  await click(button("Discard writing work"));
  await act(async () =>
    editor.tf.select({
      path: [1, 0],
      offset: "Mara crossed the flats.".length,
    }),
  );
  scripts.push(stream("The tide turned."));
  await act(async () => {
    const field = query<HTMLTextAreaElement>(".writing-body textarea");
    if (field) await type(field, "What the water does");
  });
  await click(button("Draft beat", ".writing-actions"));
  await until(() => !!button("Insert after passage"), "new material");
  expect(button("Replace passage")).toBeNull();
  await click(button("Insert after passage"));
  await until(() => plates().length === 1, "the new passage");
  expect(plateText(plates()[0])).toBe("The tide turned.");
  expect(
    (await storage.annotations.listForDocument("doc1"))
      ._unsafeUnwrap()
      .some((a) => a.kind === "ai_provenance"),
  ).toBe(true);
});

test("Brainstorm uses its own raw completion model and guidance without calling the agent", async () => {
  await render(withProfile());
  const session = workspace.session("doc1");
  if (!session) throw new Error("missing session");
  const creative: BackendProfile = {
    ...PROFILE,
    name: "ideas",
    model: "creative",
    layout: "completion",
    guidance: "Be concrete.",
    contextTokens: 2048,
  };
  const store = services.models.providers;
  const next = updateProvider(store.get(), connection(creative), ["ideas"]);
  store
    .save(
      selectModel(
        next,
        "ideas",
        assignment(creative.name, creative),
        creative.guidance ?? "",
      ),
    )
    ._unsafeUnwrap();
  scripts.push(
    () =>
      new Response(
        'data: {"choices":[{"text":"Kestrel","finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
      ),
  );
  const result = await services.generation.tryText(
    session,
    "Suggest a name",
    true,
    new AbortController().signal,
    () => {},
  );
  expect(result.ok && result.text).toBe("Kestrel");
  expect(received[0]?.path).toBe("/v1/completions");
  expect(received[0]?.body).toMatchObject({ model: "creative" });
  expect(JSON.stringify(received[0]?.body)).toContain("Be concrete.");
  expect(JSON.stringify(received[0]?.body)).not.toContain(KEY);
});
