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
  expect(app.view.querySelector(".tree-rows")?.textContent).toContain(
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
  await press(page(app), "New beginning");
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
  await press(page(app), "Request for A city.");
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
  await press(page(app), "Next request");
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
  await press(nodes(app).at(-1) as HTMLElement, "Request for Go on.");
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

// ------------------------------------------------------------------ by hand

test("text edited or written by hand is what later requests use", async () => {
  await given(node("a", null));
  const app = await open("/tree/t");
  await press(page(app), "Edit Ask a");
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
    ".tree-composer .tree-field-text",
  );
  expect(document.activeElement).toBe(own);
  await type(own, "And this.");
  await press(page(app), "Add");
  await until(() => nodes(app).length === 2, "the node");
  expect(reads(app)[1]).toEqual(["", "And this."]);
  expect(received).toHaveLength(0);
  await press(nodes(app)[1] as HTMLElement, "Request for And this.");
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
  await press(rail, "Edit story tree Salt");
  await type(rail.querySelector("input"), "Bells");
  await press(rail, "Save title");
  await until(() => row()?.textContent === "Bells", "the name");
  expect(page(app).querySelector("h1")?.textContent).toBe("Bells");

  await press(rail, "Edit story tree Bells");
  await press(rail, "Remove tree");
  await until(() => row() === null, "the removal");
  expect(document.activeElement?.getAttribute("aria-label")).toBe(
    "Restore story tree Bells",
  );
  // Its page still reads, and only offers to bring it back.
  expect(reads(app)).toEqual([["Ask a", "Text a."]]);
  expect(box(app)).toBeNull();
  await press(rail, "Restore story tree Bells");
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
    ...app.view.querySelectorAll(".story-tree button, #sidebar-trees button"),
  ].map((b) => b.getAttribute("aria-label") ?? b.textContent);
  expect(names).toEqual([
    "Go to Ask b",
    "Previous beginning",
    "Next beginning",
    "Request for Ask a",
  ]);
  expect(page(app).querySelector("textarea")).toBeNull();
  await app.services.trees.send("t");
  await app.services.trees.retry("t", "a");
  expect(received).toHaveLength(0);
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
