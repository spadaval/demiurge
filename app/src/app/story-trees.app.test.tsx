/**
 * Writing a story tree in the workspace (worldcrafter-6ntl), against a stub
 * OpenAI-compatible server: ask, read, branch, stop, fail, retry, reload,
 * edit by hand, and settle what two devices wrote.
 */
import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { errAsync, okAsync } from "neverthrow";
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { BackendProfile } from "~/llm/types";
import { createMemoryStorage } from "~/storage/memory";
import type { JsonValue, StorageAdapter } from "~/storage/types";
import { menuLabels, nameRow, openMenu, railLines, rowMenu } from "~/test/rail";
import { nodeRecordId, type StoryTree, treeRecordId } from "~/trees/records";
import { loadTree, runTreeCommand, type TreeCommand } from "~/trees/store";
import { createStorageConnection } from "~/workspace/connection";
import { createWorkspace } from "~/workspace/workspace";
import { AppProviders } from "./hooks";
import { createLayerSource } from "./layers";
import { createAppRouter } from "./router";
import { createAppServices } from "./services";
import { preventDeparture, protectBrowserUnload } from "./work-guards";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// ---------------------------------------------------------------- the model

type Turn = { role: string; content: string };
type Body = { messages?: Turn[]; prompt?: string };
type Script = (signal: AbortSignal) => Response;
const scripts: Script[] = [];
const received: Body[] = [];
const server = Bun.serve({
  port: 0,
  async fetch(request) {
    received.push((await request.json()) as Body);
    return (
      scripts.shift()?.(request.signal) ??
      new Response("nothing scripted", { status: 500 })
    );
  },
});
afterAll(() => server.stop(true));

const encoder = new TextEncoder();
const event = (delta: object, finish: string | null = null) =>
  encoder.encode(
    `data: ${JSON.stringify({
      choices: [{ index: 0, delta, text: "", finish_reason: finish }],
    })}\n\n`,
  );

/** Streams `text`; with `hold`, stays open after it until `release` or abort. */
function says(text: string, { hold = false, finish = "stop" } = {}) {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  scripts.push(
    (signal) =>
      new Response(
        new ReadableStream<Uint8Array>({
          async start(controller) {
            for (const piece of text.match(/[\s\S]{1,9}/g) ?? [])
              controller.enqueue(event({ content: piece }));
            if (hold)
              await Promise.race([
                held,
                new Promise((resolve) =>
                  signal.addEventListener("abort", resolve),
                ),
              ]);
            if (signal.aborted) return;
            controller.enqueue(event({}, finish));
            controller.enqueue(encoder.encode("data: [DONE]\n\n"));
            controller.close();
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      ),
  );
  return () => release();
}
const fails = (message: string) =>
  scripts.push(() => Response.json({ error: { message } }, { status: 503 }));

const PROFILE: BackendProfile = {
  name: "Stub",
  kind: "generic",
  baseUrl: `http://localhost:${server.port}/v1`,
  model: "stub-model",
  sampler: {},
};

// ------------------------------------------------------------------ the app

let storage: StorageAdapter;
let settings: Map<string, string>;
const cleanups: (() => Promise<void>)[] = [];

beforeEach(() => {
  scripts.length = 0;
  received.length = 0;
  // Reconnecting closes the old adapter, which here is the same one.
  storage = { ...createMemoryStorage(), close() {} };
  settings = new Map([
    ["worldcrafter:w:backend-profile", JSON.stringify(PROFILE)],
  ]);
});
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function open(path = "/overview", readOnly = false) {
  const keyValue = {
    getItem: (key: string) => settings.get(key) ?? null,
    setItem: (key: string, value: string) => void settings.set(key, value),
  };
  const workspace = createWorkspace({
    worldId: "w",
    connection: createStorageConnection(storage, () => okAsync(storage)),
    tabStore: keyValue,
    readOnly,
    saveDelayMs: 60_000,
  });
  (await workspace.refreshDocuments())._unsafeUnwrap();
  const services = await createAppServices({
    workspace,
    keyValue,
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
    createMemoryHistory({ initialEntries: [path] }),
  );
  const view = document.createElement("div");
  document.body.append(view);
  const root = createRoot(view);
  await act(async () =>
    root.render(
      <AppProviders services={services}>
        <RouterProvider router={router} />
      </AppProviders>,
    ),
  );
  const close = async () => {
    await act(async () => root.unmount());
    view.remove();
  };
  cleanups.push(close);
  await until(() => view.querySelector("#sidebar-trees") !== null, "the app");
  return { view, services, router, close };
}
type App = Awaited<ReturnType<typeof open>>;

async function until(condition: () => boolean, what: string) {
  for (let i = 0; i < 400 && !condition(); i++)
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  if (!condition()) throw new Error(`timed out waiting for ${what}`);
}

/** A button by its label or words, in `scope`. */
function find(scope: Element, name: string): HTMLButtonElement | undefined {
  return [...scope.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) =>
      (button.getAttribute("aria-label") ?? button.textContent)?.trim() ===
      name,
  );
}
async function press(scope: Element, name: string) {
  const button = find(scope, name);
  if (!button) throw new Error(`no button ${name}`);
  await act(async () => {
    button.focus();
    button.click();
  });
}
const offered = () =>
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map(
    (item) => item.querySelector(".menu-label")?.textContent,
  );
async function take(item: string) {
  const found = [
    ...document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
  ].find((el) => el.querySelector(".menu-label")?.textContent === item);
  if (!found) throw new Error(`no ${item} in the menu, only ${offered()}`);
  await act(async () => found.click());
}
/** Opens the menu called `menu` and takes `item` from it. */
async function choose(scope: Element, menu: string, item: string) {
  await press(scope, menu);
  await take(item);
}
async function rightClick(target: Element) {
  await act(async () => {
    target.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
    );
  });
}
async function type(
  field: HTMLTextAreaElement | HTMLInputElement | null,
  text: string,
) {
  if (!field) throw new Error("no field");
  await act(async () => {
    const prototype = Object.getPrototypeOf(field) as object;
    Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const page = (app: App) => {
  const found = app.view.querySelector<HTMLElement>(".story-tree");
  if (!found) throw new Error("no story tree page");
  return found;
};
const box = (app: App) =>
  page(app).querySelector<HTMLTextAreaElement>(".tree-composer textarea");
const nodes = (app: App) => [
  ...page(app).querySelectorAll<HTMLElement>(".tree-node"),
];
/** What the page reads as: each node's direction and text. */
const reads = (app: App) =>
  nodes(app).map((node) => [
    node
      .querySelector(".tree-direction")
      ?.textContent?.replace("You asked: ", "") ?? "",
    [...node.querySelectorAll(".tree-text p")]
      .map((p) => p.textContent)
      .join("\n"),
  ]);
const idle = (app: App) =>
  until(() => !app.services.trees.isBusy(), "the writing to end");

async function ask(app: App, direction: string) {
  await type(box(app), direction);
  await press(page(app), "Write");
}
/** Asks and waits for the whole answer. */
async function write(app: App, direction: string, answer: string) {
  says(answer);
  await ask(app, direction);
  await idle(app);
}
async function newTree(app: App): Promise<string> {
  await press(app.view, "New story tree");
  await until(() => app.view.querySelector(".story-tree") !== null, "a tree");
  return app.router.state.location.pathname.split("/")[2] as string;
}
const stored = async (tree: string): Promise<StoryTree> =>
  (await loadTree(storage, tree))._unsafeUnwrap();
const lastSent = () => {
  const { messages } = received.at(-1) ?? {};
  return messages?.slice(1).map(({ role, content }) => [role, content]);
};

/** Stores a tree without the app, as sync or another tab would. */
async function given(...commands: TreeCommand[]) {
  let now = 1;
  for (const command of [
    { type: "createTree", tree: "t", title: "Salt" } as const,
    ...commands,
  ])
    (await runTreeCommand(storage, command, now++))._unsafeUnwrap();
}
const node = (id: string, parent: string | null): TreeCommand => ({
  type: "addNode",
  tree: "t",
  node: id,
  parent,
  direction: `Ask ${id}`,
  text: `Text ${id}.`,
});
/** Keeps an edit to `of` that lost to this device's, as sync does. */
async function lostEdit(
  of: string,
  change: { [key: string]: JsonValue },
  id = "t/copy/1",
) {
  const record = (await storage.treeRecords.load(of))._unsafeUnwrap();
  (
    await storage.treeRecords.save({
      id,
      treeId: "t",
      kind: "copy",
      data: {
        version: 1,
        of,
        kind: record.kind,
        data: { ...(record.data as object), ...change },
      },
      updatedAt: 9,
    })
  )._unsafeUnwrap();
}

// ----------------------------------------------------------------- the loop

test("a new tree is a focused box; a direction streams into a node and the box is ready again", async () => {
  const app = await open();
  const tree = await newTree(app);
  expect(document.activeElement).toBe(box(app));
  expect(nodes(app)).toHaveLength(0);

  const release = says("The bells ring **under** the water.\n\nStill.", {
    hold: true,
  });
  await ask(app, "A drowned city.");
  await until(() => reads(app)[0]?.[1]?.includes("Still.") ?? false, "text");
  // While it is written: readable, stoppable, and the next can be typed.
  expect(nodes(app)[0]?.getAttribute("aria-busy")).toBe("true");
  expect(find(page(app), "Stop")).toBeDefined();
  expect(box(app)?.value).toBe("");
  await type(box(app), "Who rings them?");
  release();
  await idle(app);
  expect(reads(app)).toEqual([
    ["A drowned city.", "The bells ring under the water.\nStill."],
  ]);
  expect(page(app).querySelector(".tree-text")?.innerHTML).toContain("under");
  expect(find(page(app), "Stop")).toBeUndefined();
  expect(box(app)?.value).toBe("Who rings them?");
  expect((await stored(tree)).nodes).toMatchObject([
    {
      direction: "A drowned city.",
      text: "The bells ring **under** the water.\n\nStill.",
    },
  ]);

  says("Nobody living.");
  await press(page(app), "Write");
  await idle(app);
  expect(reads(app)[1]).toEqual(["Who rings them?", "Nobody living."]);
  expect(lastSent()).toEqual([
    ["user", "A drowned city."],
    ["assistant", "The bells ring **under** the water.\n\nStill."],
    ["user", "Who rings them?"],
  ]);
  // An untitled tree goes by what it was first asked for.
  expect(app.view.querySelector("#sidebar-trees")?.textContent).toContain(
    "A drowned city.",
  );
});

test("branching from a node sends its ancestors and nothing from other branches", async () => {
  const app = await open();
  await newTree(app);
  await write(app, "A city.", "Drowned.");
  await write(app, "A queen.", "She sank it.");
  await write(app, "Her end.", "By salt.");

  await press(page(app), "Branch from here: A city.");
  expect(document.activeElement).toBe(box(app));
  expect(reads(app)).toEqual([["A city.", "Drowned."]]);
  // What already goes on from here is one press away.
  expect(page(app).querySelector(".tree-onward-list")?.textContent).toBe(
    "A queen.",
  );
  await write(app, "A thief.", "He sold it.");
  expect(lastSent()).toEqual([
    ["user", "A city."],
    ["assistant", "Drowned."],
    ["user", "A thief."],
  ]);
  expect(reads(app).at(-1)).toEqual(["A thief.", "He sold it."]);

  // Moving between the branches lands at the end of each, keeping focus.
  const second = nodes(app)[1] as HTMLElement;
  expect(second.querySelector(".tree-switch")?.textContent).toBe(
    "Branch 2 of 2",
  );
  await press(second, "Previous branch");
  expect(reads(app).map(([direction]) => direction)).toEqual([
    "A city.",
    "A queen.",
    "Her end.",
  ]);
  expect(document.activeElement?.getAttribute("aria-label")).toBe(
    "Previous branch",
  );
  expect(document.activeElement?.getAttribute("aria-disabled")).toBe("true");
  await press(page(app), "Previous branch");
  expect(nodes(app)).toHaveLength(3);
  await press(page(app), "Next branch");
  expect(reads(app).at(-1)?.[0]).toBe("A thief.");

  // Another first node starts from nothing.
  await choose(page(app), "Actions for A city.", "New beginning");
  expect(nodes(app)).toHaveLength(0);
  await write(app, "A desert.", "Dry.");
  expect(lastSent()).toEqual([["user", "A desert."]]);
  expect(page(app).querySelector(".tree-switch")?.textContent).toBe(
    "Beginning 2 of 2",
  );
});

test("the request for any node can be read, and the instructions changed", async () => {
  const app = await open();
  await newTree(app);
  await press(page(app), "Instructions");
  const prompt = page(app).querySelector<HTMLTextAreaElement>(
    ".tree-panel textarea",
  );
  expect(prompt?.value).toContain("Write the thing it asks for");
  await type(prompt, "Only haiku.");
  await write(app, "A city.", "Drowned.");
  expect(received[0]?.messages?.[0]).toEqual({
    role: "system",
    content: "Only haiku.",
  });
  await press(page(app), "Go back to the original");
  expect(app.services.trees.prompt.get()).toContain(
    "Write the thing it asks for",
  );

  // The node's own request, as it was sent then.
  await choose(page(app), "Actions for A city.", "Show request");
  await until(
    () => page(app).querySelector(".context-viewer") !== null,
    "the request",
  );
  const shown = page(app).querySelector(".tree-node .context-viewer");
  expect(shown?.textContent).toContain("Only haiku.");
  expect(shown?.textContent).toContain("A city.");
  expect(shown?.textContent).toContain("stub-model");

  // And the next one, before it goes.
  await type(box(app), "A queen.");
  await press(page(app), "Request");
  const next = page(app).querySelector(".tree-composer .context-viewer");
  expect(next?.textContent).toContain("Drowned.");
  expect(next?.textContent).toContain("A queen.");
  await type(box(app), "");
});

test("a path too long for the model says what is left out before and after it is sent", async () => {
  await given(
    node("a", null),
    ...["b", "c", "d", "e"].map(
      (id, i): TreeCommand => ({
        ...(node(id, ["a", "b", "c", "d"][i] as string) as Extract<
          TreeCommand,
          { type: "addNode" }
        >),
        text: `${id} `.repeat(3500),
      }),
    ),
  );
  const app = await open("/tree/t");
  await type(box(app), "Go on.");
  const said = () =>
    page(app).querySelector(".tree-composer [data-left-out]")?.textContent;
  await until(() => said() !== undefined, "the warning");
  expect(said()).toContain("Left out: “Ask b”, “Ask c”");
  await press(page(app), "Write");
  await idle(app);
  await choose(page(app), "Actions for Go on.", "Show request");
  await until(
    () => page(app).querySelector(".tree-node [data-left-out]") !== null,
    "the stored request",
  );
  expect(
    page(app).querySelector(".tree-node [data-left-out]")?.textContent,
  ).toContain("“Ask b”");
});

test("a Writing model set to raw completion is sent the path as a document", async () => {
  settings.set(
    "worldcrafter:w:backend-profile",
    JSON.stringify({ ...PROFILE, layout: "completion" }),
  );
  await given(node("a", null));
  const app = await open("/tree/t");
  fails("no matter");
  await ask(app, "Go on.");
  await idle(app);
  expect(received[0]?.messages).toBeUndefined();
  expect(received[0]?.prompt).toEndWith(
    "### Direction\nAsk a\n\n### Text\nText a.\n\n### Direction\nGo on.\n\n### Text\n",
  );
});

// ---------------------------------------------------- stop, failure, reload

test("Stop and Escape keep what arrived, here and after a reload", async () => {
  const app = await open();
  const tree = await newTree(app);
  says("The bells ring", { hold: true });
  await ask(app, "A drowned city.");
  await until(() => reads(app)[0]?.[1] === "The bells ring", "the text");
  await press(page(app), "Stop");
  await idle(app);
  says("Nobody", { hold: true });
  await ask(app, "Who rings them?");
  await until(() => reads(app)[1]?.[1] === "Nobody", "the text");
  await act(async () => {
    box(app)?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });
  await idle(app);
  const kept = [
    ["A drowned city.", "The bells ring"],
    ["Who rings them?", "Nobody"],
  ];
  expect(reads(app)).toEqual(kept);
  expect(page(app).querySelector('[role="alert"]')).toBeNull();

  // Going back a step is remembered; the text is all still there.
  await press(page(app), "Branch from here: A drowned city.");
  await app.close();
  const again = await open(`/tree/${tree}`);
  expect(reads(again)).toEqual([kept[0]] as string[][]);
  await press(page(again), "Who rings them?");
  expect(reads(again)).toEqual(kept);
});

test("a failure keeps the direction and Try again writes it in place", async () => {
  const app = await open();
  const tree = await newTree(app);
  fails("The model is asleep");
  await ask(app, "A drowned city.");
  await idle(app);
  const alert = () => page(app).querySelector('.tree-node [role="alert"]');
  expect(alert()?.textContent).toContain("Nothing was written");
  expect(alert()?.textContent).toContain("The model is asleep");
  expect(reads(app)).toEqual([["A drowned city.", ""]]);

  // Even after a reload.
  await app.close();
  const again = await open(`/tree/${tree}`);
  expect(page(again).textContent).toContain("Nothing was written for this yet");
  says("The bells.");
  await press(page(again), "Try again");
  await idle(again);
  expect(reads(again)).toEqual([["A drowned city.", "The bells."]]);
  expect((await stored(tree)).nodes).toHaveLength(1);
});

test("text that broke off is kept, and trying again writes a branch beside it", async () => {
  const app = await open();
  const tree = await newTree(app);
  scripts.push(
    () =>
      new Response(
        new ReadableStream<Uint8Array>({
          async start(controller) {
            controller.enqueue(event({ content: "The bells" }));
            await Bun.sleep(5);
            controller.enqueue(
              encoder.encode('data: {"error":{"message":"out of memory"}}\n\n'),
            );
            controller.close();
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      ),
  );
  await ask(app, "A drowned city.");
  await idle(app);
  expect(reads(app)).toEqual([["A drowned city.", "The bells"]]);
  expect(page(app).textContent).toContain("It stopped part-way");
  says("The bells ring.");
  await press(page(app), "Try again");
  await idle(app);
  expect(reads(app)).toEqual([["A drowned city.", "The bells ring."]]);
  expect(page(app).querySelector(".tree-switch")?.textContent).toBe(
    "Beginning 2 of 2",
  );
  expect((await stored(tree)).nodes.map(({ text }) => text)).toEqual([
    "The bells",
    "The bells ring.",
  ]);
});

test("text that can't be saved stays on the page until it is", async () => {
  const app = await open();
  await newTree(app);
  const { batch } = storage;
  const release = says("The bells.", { hold: true });
  await ask(app, "A drowned city.");
  await until(() => reads(app)[0]?.[1] === "The bells.", "the text");
  const whole = storage as { batch: StorageAdapter["batch"] };
  whole.batch = () =>
    errAsync({
      kind: "failure",
      operation: "save",
      message: "disk",
      cause: null,
    });
  release();
  await idle(app);
  whole.batch = batch;
  expect(reads(app)).toEqual([["A drowned city.", "The bells."]]);
  expect(preventDeparture(app.services, "leaving this world")).toContain(
    "Save the text that arrived",
  );
  await press(page(app), "Save again");
  await until(
    () => page(app).querySelector('.tree-node [role="alert"]') === null,
    "the save",
  );
  expect(preventDeparture(app.services, "leaving this world")).toBeNull();
});

test("without a Writing model the direction stays and the page says what to do", async () => {
  settings.clear();
  const app = await open();
  const tree = await newTree(app);
  await ask(app, "A drowned city.");
  expect(box(app)?.value).toBe("A drowned city.");
  expect(page(app).textContent).toContain("Choose a Writing model first");
  expect(
    page(app).querySelector('a[href="/settings?section=writing"]'),
  ).not.toBeNull();
  expect((await stored(tree)).nodes).toEqual([]);
});

test("an ancestor tried again in place can be stopped with Escape, and not behind an open edit", async () => {
  await given({ ...node("a", null), text: "" } as TreeCommand, node("b", "a"));
  const app = await open("/tree/t");
  await choose(page(app), "Actions for Ask a", "Edit");
  await act(async () => app.services.trees.retry("t", "a"));
  expect(received).toHaveLength(0);
  expect(page(app).textContent).toContain(
    "Save or discard your edit to this node first.",
  );
  await press(page(app), "Discard edit");

  says("The bells", { hold: true });
  await press(page(app), "Try again");
  await until(() => reads(app)[0]?.[1] === "The bells", "the text");
  const said = () =>
    page(app).querySelector(".story-tree-path > output")?.textContent;
  expect(said()).toBe("Writing.");
  await act(async () => {
    box(app)?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });
  await idle(app);
  expect(said()).toBe("The writing has stopped.");
  expect(reads(app)).toEqual([
    ["Ask a", "The bells"],
    ["Ask b", "Text b."],
  ]);
});

test("an open request is read again when a retry stores a new one, not for every word", async () => {
  await given({ ...node("a", null), text: "" } as TreeCommand);
  const app = await open("/tree/t");
  let loads = 0;
  const { requests } = storage;
  const { load } = requests;
  (requests as { load: typeof load }).load = (id) => {
    loads++;
    return load(id);
  };
  await choose(page(app), "Actions for Ask a", "Show request");
  await until(
    () => page(app).textContent?.includes("No model wrote this") ?? false,
    "the answer",
  );
  expect(loads).toBe(1);
  says("The bells ring under the water, and go on ringing. ".repeat(20));
  await press(page(app), "Try again");
  await idle(app);
  await until(
    () => page(app).querySelector(".tree-node .context-viewer") !== null,
    "the new request",
  );
  // Once when it is stored, and at most once more when the writing ends.
  expect(loads).toBeLessThanOrEqual(3);
});

// ------------------------------------------------------------------ by hand

test("text edited or written by hand is what later requests use", async () => {
  await given(node("a", null));
  const app = await open("/tree/t");
  await choose(page(app), "Actions for Ask a", "Edit");
  const fields = () => [
    ...page(app).querySelectorAll<HTMLTextAreaElement>(".tree-node textarea"),
  ];
  expect(document.activeElement).toBe(fields()[1] as HTMLElement);
  await type(fields()[1] ?? null, "Mine now.");
  // Sending from an unsaved edit would send the old text.
  await ask(app, "Go on.");
  expect(page(app).textContent).toContain("Save or discard your edit");
  expect(received).toHaveLength(0);
  await press(page(app), "Save");
  await until(() => fields().length === 0, "the save");
  expect(reads(app)).toEqual([["Ask a", "Mine now."]]);

  await type(box(app), "");
  await press(page(app), "Write it yourself");
  const own = page(app).querySelector<HTMLTextAreaElement>(
    '.tree-composer [aria-label="Your text"]',
  );
  expect(document.activeElement).toBe(own);
  await type(own, "And this.");
  await press(page(app), "Add");
  await until(() => nodes(app).length === 2, "the node");
  expect(reads(app)[1]).toEqual(["", "And this."]);
  expect(received).toHaveLength(0);
  await choose(page(app), "Actions for And this.", "Show request");
  await until(
    () => page(app).textContent?.includes("No model wrote this") ?? false,
    "the answer",
  );

  await write(app, "Go on.", "Done.");
  expect(lastSent()).toEqual([
    ["user", "Ask a"],
    ["assistant", "Mine now.\n\nAnd this."],
    ["user", "Go on."],
  ]);
});

// -------------------------------------------------------------- two devices

test("a node edited on two devices shows both; either can be kept", async () => {
  await given(node("a", null), node("b", "a"));
  await lostEdit(nodeRecordId("t", "a"), { text: "From the phone." });
  await lostEdit(nodeRecordId("t", "b"), { text: "Also phone." }, "t/copy/2");
  const app = await open("/tree/t");
  const kept = () => page(app).querySelectorAll(".tree-node .tree-kept");
  expect(kept()).toHaveLength(2);
  expect(nodes(app)[0]?.textContent).toContain("Text a.");
  expect(kept()[0]?.textContent).toContain("From the phone.");
  await press(kept()[0] as Element, "Use this one");
  await until(() => kept().length === 1, "the first choice");
  await press(kept()[0] as Element, "Keep the one above");
  await until(() => kept().length === 0, "the second choice");
  const tree = await stored("t");
  expect(tree.problems).toEqual([]);
  expect(tree.nodes.map(({ text }) => text)).toEqual([
    "From the phone.",
    "Text b.",
  ]);
});

test("copies the path doesn't show are named at the top: another branch, a title, a deleted node", async () => {
  await given(node("a", null), node("z", null), node("b", "a"));
  await lostEdit(nodeRecordId("t", "z"), { text: "Phone z." });
  await lostEdit(treeRecordId("t"), { title: "Bells" }, "t/copy/2");
  await lostEdit(nodeRecordId("t", "b"), { text: "Phone b." }, "t/copy/3");
  (await storage.treeRecords.delete(nodeRecordId("t", "b")))._unsafeUnwrap();
  settings.set("worldcrafter:w:tree-places", JSON.stringify([["t", "a"]]));
  const app = await open("/tree/t");
  const head = () => page(app).querySelector(".story-tree-head") as Element;
  await press(head(), "Use “Bells”");
  await until(() => head().querySelector("h1")?.textContent === "Bells", "it");
  expect(head().textContent).toContain("Phone b.");
  await press(head(), "Put it back");
  await until(() => !head().textContent?.includes("Phone b."), "the node");
  expect((await stored("t")).nodes.map(({ id }) => id)).toContain("b");
  await press(head(), "Go to Ask z");
  expect(page(app).querySelector(".tree-kept")?.textContent).toContain(
    "Phone z.",
  );
});

test("a recovered branch opens like any first node and says why", async () => {
  await given(node("a", null), node("b", "a"), node("c", "b"));
  (await storage.treeRecords.delete(nodeRecordId("t", "b")))._unsafeUnwrap();
  const app = await open("/tree/t");
  expect(reads(app)).toEqual([["Ask c", "Text c."]]);
  expect(page(app).querySelector(".tree-switch")?.textContent).toBe(
    "Beginning 2 of 2",
  );
  expect(nodes(app)[0]?.textContent).toContain(
    "The part it continued from hasn’t reached this device",
  );
  await write(app, "Go on.", "Further.");
  expect(lastSent()).toEqual([
    ["user", "Ask c"],
    ["assistant", "Text c."],
    ["user", "Go on."],
  ]);
});

// ------------------------------------------------------ sidebar and guards

test("a tree is renamed, removed and restored from the sidebar", async () => {
  await given(node("a", null));
  const app = await open("/tree/t");
  const rail = app.view.querySelector("#sidebar-trees") as Element;
  const row = () => rail.querySelector<HTMLAnchorElement>('a[href="/tree/t"]');
  expect(row()?.getAttribute("aria-current")).toBe("page");
  await rowMenu(app.view, "Salt", "Rename");
  await nameRow(app.view, "Bells");
  await until(() => row()?.textContent === "Bells", "the name");
  expect(page(app).querySelector("h1")?.textContent).toBe("Bells");

  await rowMenu(app.view, "Bells", "Move to Trash");
  await until(() => row() === null, "the removal");
  // Its page still reads, and only offers to bring it back.
  expect(reads(app)).toEqual([["Ask a", "Text a."]]);
  expect(box(app)).toBeNull();
  await press(document.body, "Undo");
  await until(() => row() !== null && box(app) !== null, "the restore");
  expect((await stored("t")).removed).toBe(false);
});

test("a read-only tab reads a tree and offers no change", async () => {
  await given(node("a", null), node("b", null));
  await lostEdit(nodeRecordId("t", "b"), { text: "Phone." });
  const app = await open("/tree/t", true);
  expect(reads(app)[0]?.[0]).toBe("Ask b");
  await press(page(app), "Previous beginning");
  expect(reads(app)).toEqual([["Ask a", "Text a."]]);
  const names = [
    ...app.view.querySelectorAll(
      ".story-tree-text button, .tree-overview-foot button, #sidebar-trees button",
    ),
  ].map((b) => b.getAttribute("aria-label") ?? b.textContent);
  expect(names).toEqual([
    // Its row's menu, which only opens it to the side.
    "Actions for Salt",
    "Go to Ask b",
    "Previous beginning",
    "Next beginning",
    "Actions for Ask a",
    "Read and write",
  ]);
  await press(page(app), "Actions for Ask a");
  expect(offered()).toEqual(["Show request"]);
  await take("Show request");

  await openMenu(app.view, "Actions for Salt");
  expect(menuLabels()).toEqual(["Open to the side"]);
  expect(page(app).querySelector("textarea")).toBeNull();
  await app.services.trees.send("t");
  await app.services.trees.retry("t", "a");
  expect(received).toHaveLength(0);
});

test("removed trees wait in Trash, each restored on its own", async () => {
  await given(node("a", null));
  (
    await runTreeCommand(storage, {
      type: "createTree",
      tree: "u",
      title: "Bells",
    })
  )._unsafeUnwrap();
  const app = await open("/tree/t");
  for (const name of ["Salt", "Bells"]) {
    await rowMenu(app.view, name, "Move to Trash");
    await until(
      () => !railLines(app.view, "Story trees").includes(name),
      "the removal",
    );
  }
  await act(async () =>
    app.view.querySelector<HTMLElement>('.rail a[href="/trash"]')?.click(),
  );
  const removed = () =>
    [...app.view.querySelectorAll(".trash-row .trash-title")].map(
      (title) => title.textContent,
    );
  await until(() => removed().length === 2, "the Trash page");
  await press(app.view, "Restore Salt");
  await until(() => removed().length === 1, "the restore");
  expect(removed()).toEqual(["Bells"]);
  expect(railLines(app.view, "Story trees")).toEqual(["Salt"]);
  expect((await stored("t")).removed).toBe(false);
  expect((await stored("u")).removed).toBe(true);
});

test("leaving waits for writing and for words not sent, and closing the tab stops nothing", async () => {
  const app = await open();
  await newTree(app);
  const blocked = () => preventDeparture(app.services, "leaving this world");
  const target = new EventTarget();
  const unprotect = protectBrowserUnload(app.services, target);
  const unload = () => {
    const leaving = new Event("beforeunload", { cancelable: true });
    target.dispatchEvent(leaving);
    return leaving.defaultPrevented;
  };
  expect(blocked()).toBeNull();
  expect(unload()).toBe(false);

  await type(box(app), "A drowned city.");
  expect(blocked()).toContain("Send or clear what you typed");
  const release = says("The bells.", { hold: true });
  await press(page(app), "Write");
  await until(() => received.length === 1, "the request");
  expect(blocked()).toBe(
    "Finish or stop generation before leaving this world.",
  );
  expect(unload()).toBe(true);

  // Another page in between: the node goes on being written.
  const tree = app.router.state.location.pathname;
  await act(async () => app.router.navigate({ to: "/trash" }));
  release();
  await idle(app);
  expect(blocked()).toBeNull();
  await act(async () => app.router.navigate({ to: tree }));
  expect(reads(app)).toEqual([["A drowned city.", "The bells."]]);
  unprotect();
});

test("two presses of Write send once", async () => {
  const app = await open();
  const tree = await newTree(app);
  says("Once.");
  await type(box(app), "A city.");
  const { trees } = app.services;
  await act(async () => {
    await Promise.all([trees.send(tree), trees.send(tree)]);
  });
  await idle(app);
  expect(received).toHaveLength(1);
  expect((await stored(tree)).nodes).toHaveLength(1);
});

// ---------------------------------------------------------- the whole tree

const boxes = (app: App) => [
  ...page(app).querySelectorAll<HTMLElement>('[role="treeitem"]'),
];
const boxOf = (app: App, id: string) => {
  const found = boxes(app).find(({ dataset }) => dataset.id === id);
  if (!found) throw new Error(`no box ${id}`);
  return found;
};
/** The boxes shown, and the one the map says is current. */
const mapped = (app: App) => ({
  shown: boxes(app).map(({ dataset }) => dataset.id),
  current: boxes(app).find((b) => b.getAttribute("aria-selected") === "true")
    ?.dataset.id,
});
const directions = (app: App) => reads(app).map(([direction]) => direction);
async function key(name: string) {
  await act(async () => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: name,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
}
async function click(target: Element | null) {
  if (!target) throw new Error("nothing to click");
  await act(async () => {
    target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}
/** a (b (d), c) and e. */
const FORKED = [
  node("a", null),
  node("b", "a"),
  node("c", "a"),
  node("d", "b"),
  node("e", null),
];

test("the map and the path agree on the current node, by pointer and by keyboard", async () => {
  await given(...FORKED);
  const app = await open("/tree/t");
  expect(mapped(app)).toEqual({
    shown: ["a", "b", "d", "c", "e"],
    current: "e",
  });
  await click(boxOf(app, "d"));
  expect(mapped(app).current).toBe("d");
  expect(directions(app)).toEqual(["Ask a", "Ask b", "Ask d"]);
  // What the current path is, and where each box is, without seeing it.
  const b = boxOf(app, "b");
  expect(b.getAttribute("aria-label")).toBe("Ask b. Text b. On your path");
  expect(
    ["level", "posinset", "setsize", "expanded"].map((name) =>
      b.getAttribute(`aria-${name}`),
    ),
  ).toEqual(["2", "1", "2", "true"]);

  // Down and up go in and out, left and right along the row.
  expect(document.activeElement).toBe(boxOf(app, "d"));
  for (const [name, now, path] of [
    ["ArrowUp", "b", ["Ask a", "Ask b"]],
    ["ArrowRight", "c", ["Ask a", "Ask c"]],
    ["ArrowLeft", "b", ["Ask a", "Ask b"]],
    ["ArrowUp", "a", ["Ask a"]],
    ["ArrowDown", "b", ["Ask a", "Ask b"]],
    ["End", "e", ["Ask e"]],
    ["Home", "a", ["Ask a"]],
  ] as const) {
    await key(name);
    expect(mapped(app).current).toBe(now);
    expect(document.activeElement).toBe(boxOf(app, now));
    expect(directions(app)).toEqual([...path]);
  }

  // Moving in the path moves the map.
  await press(page(app), "Next beginning");
  expect(mapped(app).current).toBe("e");
  // Enter reads the node: in a narrow pane that is the other view.
  await press(page(app), "Tree");
  expect(page(app).dataset.view).toBe("map");
  await act(async () => boxOf(app, "e").focus());
  await key("Enter");
  expect(page(app).dataset.view).toBe("text");
  expect(document.activeElement).toBe(nodes(app)[0] as HTMLElement);
});

test("a fold says what it hides, is remembered, and opens for a node inside it", async () => {
  await given(...FORKED);
  const app = await open("/tree/t");
  await click(boxOf(app, "d"));
  await click(boxOf(app, "b").querySelector("[data-fold]"));
  // Folding hides where the writer is without moving them.
  expect(mapped(app)).toEqual({
    shown: ["a", "b", "c", "e"],
    current: undefined,
  });
  expect(directions(app)).toEqual(["Ask a", "Ask b", "Ask d"]);
  expect(boxOf(app, "b").getAttribute("aria-label")).toContain(
    "You are inside this fold. 1 folded away",
  );
  expect(boxOf(app, "b").tabIndex).toBe(0);
  await app.close();

  const again = await open("/tree/t");
  expect(mapped(again).shown).toEqual(["a", "b", "c", "e"]);
  await act(async () => boxOf(again, "b").focus());
  await key(" ");
  expect(mapped(again).shown).toContain("d");
  await key(" ");
  expect(mapped(again).shown).not.toContain("d");
  await act(async () => again.services.trees.go("t", "d"));
  expect(mapped(again)).toEqual({
    shown: ["a", "b", "d", "c", "e"],
    current: "d",
  });
});

test("pruning says how many nodes it hides, and is undone at once or after a reload", async () => {
  await given(...FORKED);
  const before = (await stored("t")).nodes;
  const app = await open("/tree/t");
  await click(boxOf(app, "d"));
  await choose(page(app), "Actions for Ask b", "Prune 2 nodes");
  const notice = () => page(app).querySelector(".tree-notice");
  await until(() => notice() !== null, "the prune");
  expect(notice()?.textContent).toContain(
    "Pruned 2 nodes: “Ask b” and everything below it.",
  );
  // The writer goes to what is left above it.
  expect(mapped(app)).toEqual({ shown: ["a", "c", "e"], current: "a" });
  expect(directions(app)).toEqual(["Ask a"]);
  await press(page(app), "Undo");
  await until(() => notice() === null, "the undo");
  expect(mapped(app).current).toBe("d");

  // By keyboard, from the map: the focus stays in it.
  await act(async () => boxOf(app, "d").focus());
  await key("ArrowUp");
  await key("Delete");
  await until(() => notice() !== null, "the prune");
  await until(() => document.activeElement === boxOf(app, "a"), "the focus");
  await app.close();

  const again = await open("/tree/t");
  expect(page(again).querySelector(".tree-notice")).toBeNull();
  expect(page(again).querySelector(".tree-pruned summary")?.textContent).toBe(
    "1 pruned branch",
  );
  await press(page(again), "Restore Ask b, 2 nodes");
  await until(() => mapped(again).current === "b", "the restore");
  expect(page(again).querySelector(".tree-pruned")).toBeNull();
  expect((await stored("t")).nodes).toEqual(before);
});

test("a pruned branch says a second text is waiting in it, and an empty node prunes like any other", async () => {
  await given(...FORKED, {
    ...node("f", "c"),
    direction: "Resent",
    text: "",
  } as TreeCommand);
  await lostEdit(nodeRecordId("t", "d"), { text: "From the phone." });
  const app = await open("/tree/t");
  await act(async () => void (await app.services.trees.prune("t", "b")));
  await act(async () => void (await app.services.trees.prune("t", "f")));
  const list = page(app).querySelector(".tree-pruned");
  expect(list?.querySelector("summary")?.textContent).toBe("2 pruned branches");
  expect(list?.textContent).toContain(
    "A node in it was edited on two devices. The second text is kept",
  );
  await press(page(app), "Restore Ask b, 2 nodes");
  await until(() => mapped(app).shown.includes("d"), "the restore");
  await click(boxOf(app, "d"));
  expect(page(app).querySelector(".tree-kept")?.textContent).toContain(
    "From the phone.",
  );
  expect(mapped(app).shown).not.toContain("f");
});

test("pruning stops what is being written there, and waits for an edit that isn't saved", async () => {
  await given(...FORKED);
  const app = await open("/tree/t");
  await click(boxOf(app, "c"));
  await choose(page(app), "Actions for Ask c", "Edit");
  await type(page(app).querySelectorAll("textarea")[1] ?? null, "Mine.");
  await act(async () => void (await app.services.trees.prune("t", "a")));
  expect(page(app).querySelector(".tree-notice")?.textContent).toContain(
    "Save or discard the edited node in this branch before pruning it.",
  );
  expect(mapped(app).shown).toContain("a");
  await press(page(app), "Discard edit");

  says("The bells", { hold: true });
  await ask(app, "Go on.");
  await until(() => reads(app)[2]?.[1] === "The bells", "the text");
  await act(async () => void (await app.services.trees.prune("t", "c")));
  await idle(app);
  expect(mapped(app)).toEqual({ shown: ["a", "b", "d", "e"], current: "a" });
  const kept = (await stored("t")).nodes.find((n) => n.direction === "Go on.");
  expect(kept).toMatchObject({ text: "The bells", prunedBy: "c" });
});

test("regenerating writes beside the old result, with the direction as it was or changed", async () => {
  await given(...FORKED);
  const app = await open("/tree/t");
  await click(boxOf(app, "b"));
  await press(page(app), "Regenerate Ask b");
  const field = () =>
    page(app).querySelector<HTMLTextAreaElement>(".tree-again textarea");
  expect(document.activeElement).toBe(field());
  expect(field()?.value).toBe("Ask b");
  says("Another b.");
  await press(page(app), "Write another");
  await idle(app);
  expect(field()).toBeNull();
  expect(lastSent()).toEqual([
    ["user", "Ask a"],
    ["assistant", "Text a."],
    ["user", "Ask b"],
  ]);
  expect(reads(app).at(-1)).toEqual(["Ask b", "Another b."]);

  // Changed first: words not sent hold the writer back from leaving.
  await press(page(app), "Regenerate Ask b");
  await type(field(), "Ask b, colder");
  expect(preventDeparture(app.services, "leaving this world")).toContain(
    "Send or cancel the direction you changed",
  );
  says("Cold b.");
  await press(page(app), "Write another");
  await idle(app);
  expect(preventDeparture(app.services, "leaving this world")).toBeNull();
  expect(lastSent()?.at(-1)).toEqual(["user", "Ask b, colder"]);

  const { nodes: all } = await stored("t");
  expect(
    all.filter((n) => n.parent === "a").map((n) => [n.direction, n.text]),
  ).toEqual([
    ["Ask b", "Text b."],
    ["Ask c", "Text c."],
    ["Ask b", "Another b."],
    ["Ask b, colder", "Cold b."],
  ]);
  expect(all.find((n) => n.id === "d")?.parent).toBe("b");
  // Going back up, the two results of one direction are told apart.
  await click(boxOf(app, "a"));
  expect(page(app).querySelector(".tree-onward-list")?.textContent).toBe(
    "Ask b (Text b.)Ask cAsk b (Another b.)Ask b, colder",
  );
});

test("a node's menu opens by right-click too, from its text and from its box", async () => {
  await given(...FORKED);
  const app = await open("/tree/t");
  await click(boxOf(app, "d"));
  const all = () => page(app).querySelectorAll(".tree-node");
  // The first node is where another beginning can start.
  await rightClick(all()[0]?.querySelector(".tree-text") as Element);
  expect(offered()).toEqual([
    "Edit",
    "Show request",
    "New beginning",
    "Prune 4 nodes",
  ]);
  await key("Escape");
  await rightClick(all()[2]?.querySelector(".tree-text") as Element);
  expect(offered()).toEqual(["Edit", "Show request", "Prune"]);
  await key("Escape");

  await rightClick(boxOf(app, "b"));
  expect(offered()).toEqual(["Rename", "Fold", "Prune 2 nodes"]);
  await take("Fold");
  expect(mapped(app).shown).not.toContain("d");
  await rightClick(boxOf(app, "b"));
  expect(offered()).toEqual(["Rename", "Unfold 1 below", "Prune 2 nodes"]);
  await take("Prune 2 nodes");
  await until(() => !mapped(app).shown.includes("b"), "the prune");
});

test("a node is renamed in the map and goes back to its own name when emptied", async () => {
  await given(...FORKED);
  const app = await open("/tree/t");
  await click(boxOf(app, "b"));
  await key("F2");
  const field = () =>
    page(app).querySelector<HTMLInputElement>(".tree-overview-rename input");
  expect(document.activeElement).toBe(field());
  await type(field(), " The bells ");
  await press(page(app), "Save name");
  const name = () =>
    boxOf(app, "b").querySelector(".tree-map-name")?.textContent;
  await until(() => name() === "The bells", "the name");
  await until(() => document.activeElement === boxOf(app, "b"), "the focus");
  expect(received).toHaveLength(0);
  expect(directions(app)).toEqual(["Ask a", "Ask b"]);
  await choose(page(app), "Actions for this node", "Rename");
  await type(field(), "");
  await press(page(app), "Save name");
  await until(() => name() === "Ask b", "its own name");
});

test("leaving a node with Rename open closes it, so coming back keeps the focus in the tree", async () => {
  await given(...FORKED);
  const app = await open("/tree/t");
  const field = () => page(app).querySelector(".tree-overview-rename input");
  const reopen = async () => {
    await click(boxOf(app, "b"));
    await key("F2");
    expect(document.activeElement).toBe(field());
  };
  // Away by pointer, and back by keyboard.
  await reopen();
  await click(boxOf(app, "a"));
  await key("ArrowDown");
  expect(mapped(app).current).toBe("b");
  expect(field()).toBeNull();
  expect(document.activeElement).toBe(boxOf(app, "b"));

  // Away and back through the path.
  await reopen();
  await press(page(app), "Next branch");
  expect(mapped(app).current).toBe("c");
  await press(page(app), "Previous branch");
  await click(boxOf(app, "b"));
  expect(field()).toBeNull();
  expect(document.activeElement).toBe(boxOf(app, "b"));
});

test("a node named on two devices offers either name", async () => {
  await given(...FORKED, {
    type: "labelNode",
    tree: "t",
    node: "b",
    label: "Harbour",
    expected: "",
  });
  await lostEdit("t/label/b", { label: "Quay" });
  const app = await open("/tree/t");
  expect(page(app).textContent).toContain(
    "Two devices named “Ask b” at the same time: here “Harbour”, there “Quay”.",
  );
  await press(page(app), "Use “Quay”");
  await until(
    () => page(app).querySelector(".tree-kept") === null,
    "the choice",
  );
  expect(boxOf(app, "b").textContent).toContain("Quay");
});
