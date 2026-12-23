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
import { brokenLinks, changesOf } from "~/test/change-log";
import {
  chooseMenuItem,
  menuLabels,
  nameRow,
  openMenu,
  railLines,
  rowMenu,
} from "~/test/rail";
import { pathTo } from "~/trees/path";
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
  // Every link the log records must lead to something stored.
  expect(await brokenLinks(storage)).toEqual([]);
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
/** The open piece; null at a new start. */
const piece = (app: App) => page(app).querySelector<HTMLElement>(".tree-piece");
/** What the open piece reads as: what was asked, and its text. */
const reads = (app: App) => {
  const open = piece(app);
  if (!open) return null;
  const asked = open.querySelector(":scope > .tree-asked")?.textContent ?? "";
  return [
    asked.replace(/^(You asked|Change what you asked): /, ""),
    [...open.querySelectorAll(".tree-text p")]
      .filter((p) => p.closest(".tree-kept") === null)
      .map((p) => p.textContent)
      .join("\n"),
  ];
};
/** What was asked for each piece from the first to the open one. */
const way = (app: App) => {
  const { trees } = app.services;
  const state = trees.state.get();
  const id = app.router.state.location.pathname.split("/")[2];
  const tree =
    state.kind === "ready" && state.trees.trees.find((each) => each.id === id);
  return tree
    ? pathTo(tree, trees.placeIn(tree)).map(({ direction }) => direction)
    : [];
};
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

/** Presses a piece's row in the outline. */
const openRow = (app: App, id: string) => click(rowOf(app, id));
const rows = (app: App) => [
  ...page(app).querySelectorAll<HTMLElement>('[role="treeitem"]'),
];
const rowOf = (app: App, id: string) => {
  const found = rows(app).find(({ dataset }) => dataset.id === id);
  if (!found) throw new Error(`no row ${id}`);
  return found;
};
/** The rows shown, and the one the outline says is open. */
const outlined = (app: App) => ({
  shown: rows(app).map(({ dataset }) => dataset.id),
  current: rows(app).find((b) => b.getAttribute("aria-selected") === "true")
    ?.dataset.id,
});
async function key(name: string, more: KeyboardEventInit = {}) {
  await act(async () => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: name,
        bubbles: true,
        cancelable: true,
        ...more,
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
const toast = (app: App) => page(app).querySelector(".tree-toast");
const dialog = (app: App) =>
  app.view.querySelector<HTMLDialogElement>(".story-tree-sheet dialog");
/** Turns the dialog to another of its views. */
const show = (app: App, view: string) =>
  act(async () =>
    [...(dialog(app)?.querySelectorAll<HTMLElement>("label") ?? [])]
      .find((label) => label.textContent === view)
      ?.querySelector("input")
      ?.click(),
  );
/** The open piece's request, by its menu. */
async function whatWasSent(app: App) {
  await openMenu(page(app), "Actions for this piece");
  await chooseMenuItem("What was sent");
}
const editor = (app: App) =>
  page(app).querySelector<HTMLTextAreaElement>(".tree-editor textarea");
/** Whatever changed, everything the writer made is stored. */
const texts = async () => (await stored("t")).nodes.map(({ text }) => text);

// ----------------------------------------------------------------- the loop

test("a new tree is a focused box; a prompt streams into a piece and the box is ready again", async () => {
  const app = await open();
  const tree = await newTree(app);
  expect(document.activeElement).toBe(box(app));
  expect(piece(app)).toBeNull();
  expect(page(app).textContent).toContain("Start with an idea");
  expect(find(page(app), "Write")?.disabled).toBe(true);

  const release = says("The bells ring **under** the water.\n\nStill.", {
    hold: true,
  });
  await ask(app, "A drowned city.");
  await until(() => reads(app)?.[1]?.includes("Still.") ?? false, "text");
  // While it is written: readable, stoppable, and the next can be typed.
  expect(piece(app)?.getAttribute("aria-busy")).toBe("true");
  expect(find(page(app), "Stop")).toBeDefined();
  expect(box(app)?.value).toBe("");
  await type(box(app), "Who rings them?");
  release();
  await idle(app);
  expect(reads(app)).toEqual([
    "A drowned city.",
    "The bells ring under the water.\nStill.",
  ]);
  expect(find(page(app), "Stop")).toBeUndefined();
  expect(box(app)?.value).toBe("Who rings them?");
  expect((await stored(tree)).nodes).toMatchObject([
    {
      direction: "A drowned city.",
      text: "The bells ring **under** the water.\n\nStill.",
    },
  ]);

  // Enter sends; Shift+Enter is a new line.
  says("Nobody living.");
  await act(async () => box(app)?.focus());
  await key("Enter", { shiftKey: true });
  expect(received).toHaveLength(1);
  await key("Enter");
  await idle(app);
  // Only the new piece shows, with the way back to the one before.
  expect(reads(app)).toEqual(["Who rings them?", "Nobody living."]);
  expect(piece(app)?.querySelector(".tree-from")?.textContent).toBe(
    "Follows A drowned city.",
  );
  expect(lastSent()).toEqual([
    ["user", "A drowned city."],
    ["assistant", "The bells ring **under** the water.\n\nStill."],
    ["user", "Who rings them?"],
  ]);
  // The log has the model's text as the model's, linked to its request.
  const written = (await changesOf(storage)).filter(
    ({ who }) => who === "generation",
  );
  expect(written).toHaveLength(2);
  for (const { why } of written)
    expect((await storage.requests.load(why.request ?? "")).isOk()).toBe(true);
  // An untitled tree goes by what it was first asked for.
  expect(app.view.querySelector("#sidebar-trees")?.textContent).toContain(
    "A drowned city.",
  );
});

test("with nothing typed, one press goes on, and the piece goes by its text", async () => {
  await given(node("a", null));
  const app = await open("/tree/t");
  says("The tide turned.");
  await press(page(app), "Continue");
  await idle(app);
  expect(lastSent()?.at(-1)).toEqual(["user", "Continue."]);
  expect(reads(app)?.[1]).toBe("The tide turned.");
  expect(rows(app).at(-1)?.textContent).toBe("The tide turned.");
  // Enter alone in an empty box is not a press.
  await act(async () => box(app)?.focus());
  await key("Enter");
  expect(received).toHaveLength(1);
});

test("the box's button says when it adds beside what follows, and waits while the request is changed", async () => {
  await given(node("a", null), node("b", "a"));
  const app = await open("/tree/t");
  await act(async () => app.services.trees.go("t", "a"));
  await until(() => find(page(app), "Another way") !== undefined, "the fork");
  await press(page(app), "Change what you asked: Ask a");
  const send = find(page(app), "Another way") as HTMLButtonElement;
  expect(send.disabled).toBe(true);
  await press(page(app), "Cancel");
  expect(send.disabled).toBe(false);
});

test("a double-click opens the text at the word it picked", async () => {
  await given({
    type: "addNode",
    tree: "t",
    node: "a",
    parent: null,
    direction: "Bells",
    text: "The **bell** rang.\n\nThe bell stopped.",
  });
  const app = await open("/tree/t");
  const second = piece(app)?.querySelectorAll(".tree-text p")[1] as Element;
  const words = document.createTreeWalker(second, 4).nextNode() as Text;
  window.getSelection()?.setBaseAndExtent(words, 4, words, 8);
  await act(async () => {
    second.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  });
  const field = piece(app)?.querySelector("textarea") as HTMLTextAreaElement;
  expect(field.value.slice(field.selectionStart)).toBe("bell stopped.");
});

test("a starter fills the box to be finished, and never replaces the writer's words", async () => {
  const app = await open();
  await newTree(app);
  await press(page(app), "A place");
  expect(box(app)?.value).toBe("A place where ");
  expect(document.activeElement).toBe(box(app));
  await press(page(app), "Ten premises");
  expect(box(app)?.value).toBe("Ten story premises about ");
  await type(box(app), "Ten story premises about salt");
  expect(find(page(app), "A place")?.disabled).toBe(true);
  expect(received).toHaveLength(0);
  await type(box(app), "");
});

test("going on from an earlier piece sends its ancestors and nothing from other branches", async () => {
  const app = await open();
  await newTree(app);
  await write(app, "A city.", "Drowned.");
  await write(app, "A queen.", "She sank it.");
  await write(app, "Her end.", "By salt.");

  await press(page(app), "Follows A queen.");
  await press(page(app), "Follows A city.");
  expect(reads(app)).toEqual(["A city.", "Drowned."]);
  // What already goes on from here is one press away.
  expect(page(app).querySelector(".tree-next")?.textContent).toBe("A queen.");
  await write(app, "A thief.", "He sold it.");
  expect(lastSent()).toEqual([
    ["user", "A city."],
    ["assistant", "Drowned."],
    ["user", "A thief."],
  ]);
  expect(way(app)).toEqual(["A city.", "A thief."]);

  // Moving between the versions shows each, keeping the focus.
  const count = () => page(app).querySelector(".tree-switch")?.textContent;
  expect(count()).toBe("Version 2 of 2");
  await press(page(app), "Previous version");
  expect(reads(app)?.[0]).toBe("A queen.");
  expect(document.activeElement?.getAttribute("aria-label")).toBe(
    "Previous version",
  );
  expect(document.activeElement?.getAttribute("aria-disabled")).toBe("true");
  await press(page(app), "Previous version");
  expect(reads(app)?.[0]).toBe("A queen.");
  await press(page(app), "Next version");
  expect(reads(app)?.[0]).toBe("A thief.");

  // Another first piece starts from nothing.
  await press(page(app), "New start");
  expect(piece(app)).toBeNull();
  await write(app, "A desert.", "Dry.");
  expect(lastSent()).toEqual([["user", "A desert."]]);
  expect(count()).toBe("Start 2 of 2");
});

// ------------------------------------------------------ what the model is told

test("one dialog has the instructions, the next request and the one that was sent", async () => {
  const app = await open();
  await newTree(app);
  await press(page(app), "Instructions");
  const prompt = dialog(app)?.querySelector("textarea") ?? null;
  expect(prompt?.value).toContain("Write the thing it asks for");
  await type(prompt, "Only haiku.");
  await press(dialog(app) as Element, "Close");
  expect(dialog(app)).toBeNull();
  await write(app, "A city.", "Drowned.");
  expect(received[0]?.messages?.[0]).toEqual({
    role: "system",
    content: "Only haiku.",
  });

  await press(page(app), "Instructions");
  await press(dialog(app) as Element, "Restore the original");
  expect(app.services.trees.prompt.get()).toContain(
    "Write the thing it asks for",
  );
  await press(dialog(app) as Element, "Close");

  // The next one, before it goes.
  await type(box(app), "A queen.");
  await press(page(app), "Instructions");
  await show(app, "Next request");
  expect(dialog(app)?.textContent).toContain("Drowned.");
  expect(dialog(app)?.textContent).toContain("A queen.");
  await press(dialog(app) as Element, "Close");
  await type(box(app), "");

  // And the open piece's own, as it was sent then.
  await whatWasSent(app);
  const parts = () => dialog(app)?.querySelector(".context-viewer");
  await until(() => Boolean(parts()), "the request");
  for (const part of ["Only haiku.", "A city.", "stub-model"])
    expect(parts()?.textContent).toContain(part);
  // Keys pressed in it are not the page's.
  await key("z", { ctrlKey: true });
  expect(rows(app)).toHaveLength(1);
});

test("a story too long for the model says what is left out before and after it is sent", async () => {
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
  await until(
    () => page(app).querySelector(".tree-composer [data-left-out]") !== null,
    "the warning",
  );
  await press(page(app), "See what is left out");
  await until(() => dialog(app) !== null, "the next request");
  expect(dialog(app)?.textContent).toContain("Left out: “Ask b”, “Ask c”");
  await press(dialog(app) as Element, "Close");
  await press(page(app), "Write");
  await idle(app);
  await whatWasSent(app);
  const sent = () => dialog(app)?.querySelector("[data-left-out]")?.textContent;
  await until(() => sent() !== undefined, "the stored request");
  expect(sent()).toContain("“Ask b”");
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
  await until(() => reads(app)?.[1] === "The bells ring", "the text");
  await press(page(app), "Stop");
  await idle(app);
  says("Nobody", { hold: true });
  await ask(app, "Who rings them?");
  await until(() => reads(app)?.[1] === "Nobody", "the text");
  await act(async () => box(app)?.focus());
  await key("Escape");
  await idle(app);
  expect(reads(app)).toEqual(["Who rings them?", "Nobody"]);
  expect(page(app).querySelector('[role="alert"]')).toBeNull();

  // Going back a step is remembered; the text is all still there.
  await press(page(app), "Follows A drowned city.");
  await app.close();
  const again = await open(`/tree/${tree}`);
  expect(reads(again)).toEqual(["A drowned city.", "The bells ring"]);
  await press(page(again), "Who rings them?");
  expect(reads(again)).toEqual(["Who rings them?", "Nobody"]);
});

test("a failure keeps the prompt and Try again writes it in place", async () => {
  const app = await open();
  const tree = await newTree(app);
  fails("The model is asleep");
  await ask(app, "A drowned city.");
  await idle(app);
  const alert = () => piece(app)?.querySelector('[role="alert"]');
  expect(alert()?.textContent).toContain("Nothing was written");
  expect(alert()?.textContent).toContain("The model is asleep");
  expect(reads(app)).toEqual(["A drowned city.", ""]);
  expect(rows(app)[0]?.getAttribute("aria-label")).toContain(
    "The writing failed",
  );

  // Even after a reload.
  await app.close();
  const again = await open(`/tree/${tree}`);
  expect(page(again).textContent).toContain("Nothing was written for this yet");
  // Changing the prompt has nothing to keep either.
  await press(page(again), "Change what you asked: A drowned city.");
  await type(page(again).querySelector(".tree-asking textarea"), "A city.");
  says("The bells.");
  await key("Enter");
  await idle(again);
  expect(reads(again)).toEqual(["A city.", "The bells."]);
  expect((await stored(tree)).nodes).toHaveLength(1);
});

test("text that broke off is kept, and trying again writes a version beside it", async () => {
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
  expect(reads(app)).toEqual(["A drowned city.", "The bells"]);
  expect(page(app).textContent).toContain("It stopped part-way");
  says("The bells ring.");
  await press(page(app), "Try again");
  await idle(app);
  expect(reads(app)).toEqual(["A drowned city.", "The bells ring."]);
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
  await until(() => reads(app)?.[1] === "The bells.", "the text");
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
  expect(reads(app)).toEqual(["A drowned city.", "The bells."]);
  expect(preventDeparture(app.services, "leaving this world")).toContain(
    "Save the text that arrived",
  );
  await press(page(app), "Save again");
  await until(
    () => piece(app)?.querySelector('[role="alert"]') === null,
    "the save",
  );
  expect(preventDeparture(app.services, "leaving this world")).toBeNull();
});

test("without a Writing model the words stay and the page says what to do", async () => {
  settings.clear();
  const app = await open();
  const tree = await newTree(app);
  await ask(app, "A drowned city.");
  expect(box(app)?.value).toBe("A drowned city.");
  expect(toast(app)?.textContent).toContain("Choose a Writing model first");
  expect(
    toast(app)?.querySelector('a[href="/settings?section=writing"]'),
  ).not.toBeNull();
  expect((await stored(tree)).nodes).toEqual([]);
});

test("a piece above being written again is stopped with Escape, and said aloud", async () => {
  await given({ ...node("a", null), text: "" } as TreeCommand, node("b", "a"));
  const app = await open("/tree/t");
  await openRow(app, "a");
  says("The bells", { hold: true });
  await press(page(app), "Try again");
  await until(() => reads(app)?.[1] === "The bells", "the text");
  await openRow(app, "b");
  const said = () =>
    app.view.querySelector("[data-writing-status]")?.textContent;
  expect(said()).toBe("Writing.");
  await act(async () => box(app)?.focus());
  await key("Escape");
  await idle(app);
  expect(said()).toBe("The writing has stopped.");
  expect(await texts()).toEqual(["The bells", "Text b."]);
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
  await whatWasSent(app);
  await until(
    () => dialog(app)?.textContent?.includes("No model wrote this") ?? false,
    "the answer",
  );
  expect(loads).toBe(1);
  says("The bells ring under the water, and go on ringing. ".repeat(20));
  await act(async () => app.services.trees.regenerate("t", "a"));
  await idle(app);
  await until(
    () => dialog(app)?.querySelector(".context-viewer") !== null,
    "the new request",
  );
  // Once when it is stored, and at most once more when the writing ends.
  expect(loads).toBeLessThanOrEqual(3);
});

// ------------------------------------------------------------------ by hand

test("an edit is saved by leaving it, is what later requests use, and can be undone", async () => {
  await given(node("a", null));
  const app = await open("/tree/t");
  await press(page(app), "Edit");
  expect(document.activeElement).toBe(editor(app));
  await type(editor(app), "Mine now.");
  await press(page(app), "Done");
  await until(() => editor(app) === null, "the save");
  expect(reads(app)).toEqual(["Ask a", "Mine now."]);

  // Opened and left as it was, it changes nothing.
  await act(async () => {
    piece(app)
      ?.querySelector(".tree-text p")
      ?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  });
  await key("Escape");
  expect(editor(app)).toBeNull();
  await press(page(app), "Undo edit");
  await until(() => reads(app)?.[1] === "Text a.", "the undo");
  expect(find(page(app), "Nothing to undo")).toBeDefined();

  // Sending from an open edit sends what it says.
  await press(page(app), "Edit");
  await type(editor(app), "Mine again.");
  await act(async () =>
    app.services.trees.setDraft("t", { text: "Go on.", own: false }),
  );
  says("Done.");
  await act(async () => app.services.trees.send("t"));
  await idle(app);
  expect(lastSent()).toEqual([
    ["user", "Ask a"],
    ["assistant", "Mine again."],
    ["user", "Go on."],
  ]);
});

test("a piece written by hand needs no model, and Enter is a new line in it", async () => {
  await given(node("a", null));
  const app = await open("/tree/t");
  await type(box(app), "And this.");
  await press(page(app), "Write it myself");
  // What was typed comes along.
  expect(box(app)?.value).toBe("And this.");
  await act(async () => box(app)?.focus());
  await key("Enter");
  expect(await texts()).toHaveLength(1);
  await key("Enter", { ctrlKey: true });
  await until(() => rows(app).length === 2, "the piece");
  expect(reads(app)).toEqual(["", "And this."]);
  expect(received).toHaveLength(0);
  // Nothing was asked, so there is nothing to ask again.
  expect(find(page(app), "Regenerate")).toBeUndefined();
  await write(app, "Go on.", "Done.");
  expect(lastSent()).toEqual([
    ["user", "Ask a"],
    ["assistant", "Text a.\n\nAnd this."],
    ["user", "Go on."],
  ]);
});

test("an edit that can't be saved stays open, and holds back what would use it", async () => {
  await given(node("a", null));
  const app = await open("/tree/t");
  await press(page(app), "Edit");
  await type(editor(app), "Mine now.");
  const { batch } = storage;
  const whole = storage as { batch: StorageAdapter["batch"] };
  whole.batch = () =>
    errAsync({
      kind: "failure",
      operation: "save",
      message: "disk",
      cause: null,
    });
  await press(page(app), "Done");
  await until(
    () => page(app).querySelector(".tree-editor [role=alert]") !== null,
    "the problem",
  );
  expect(editor(app)?.value).toBe("Mine now.");
  await press(page(app), "Continue");
  await until(() => toast(app) !== null, "why not");
  expect(toast(app)?.textContent).toContain("Your edit isn't saved yet");
  expect(received).toHaveLength(0);
  expect(preventDeparture(app.services, "leaving this world")).toContain(
    "Save or discard the edited piece",
  );
  whole.batch = batch;
  await press(page(app), "Save again");
  await until(() => editor(app) === null, "the save");
  expect(await texts()).toEqual(["Mine now."]);
});

// -------------------------------------------------------------- two devices

test("a piece edited on two devices shows both; either can be kept", async () => {
  await given(node("a", null), node("b", "a"));
  await lostEdit(nodeRecordId("t", "a"), { text: "From the phone." });
  await lostEdit(nodeRecordId("t", "b"), { text: "Also phone." }, "t/copy/2");
  const app = await open("/tree/t");
  const kept = () => piece(app)?.querySelector(".tree-kept") ?? null;
  expect(rowOf(app, "a").getAttribute("aria-label")).toContain(
    "Edited on two devices",
  );
  await openRow(app, "a");
  expect(reads(app)?.[1]).toBe("Text a.");
  expect(kept()?.textContent).toContain("From the phone.");
  await press(kept() as Element, "Use this one");
  await until(() => kept() === null, "the first choice");
  await openRow(app, "b");
  await press(kept() as Element, "Keep the one above");
  await until(() => kept() === null, "the second choice");
  expect((await stored("t")).problems).toEqual([]);
  expect(await texts()).toEqual(["From the phone.", "Text b."]);
});

test("copies the path doesn't show are named at the top: another branch, a title, a deleted node", async () => {
  await given(node("a", null), node("z", null), node("b", "a"));
  await lostEdit(nodeRecordId("t", "z"), { text: "Phone z." });
  await lostEdit(treeRecordId("t"), { title: "Bells" }, "t/copy/2");
  await lostEdit(nodeRecordId("t", "b"), { text: "Phone b." }, "t/copy/3");
  (await storage.treeRecords.delete(nodeRecordId("t", "b")))._unsafeUnwrap();
  settings.set("worldcrafter:w:tree-places", JSON.stringify([["t", "a"]]));
  const app = await open("/tree/t");
  const head = () => page(app).querySelector(".tree-notes") as Element;
  await press(head(), "Use “Bells”");
  await until(
    () => page(app).querySelector("h1")?.textContent === "Bells",
    "it",
  );
  expect(head().textContent).toContain("Phone b.");
  await press(head(), "Put it back");
  await until(() => !head()?.textContent?.includes("Phone b."), "the node");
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
  expect(reads(app)).toEqual(["Ask c", "Text c."]);
  expect(page(app).querySelector(".tree-switch")?.textContent).toBe(
    "Start 2 of 2",
  );
  expect(piece(app)?.textContent).toContain(
    "The part it continued from hasn’t reached this device",
  );
  await write(app, "Go on.", "Further.");
  expect(lastSent()).toEqual([
    ["user", "Ask c"],
    ["assistant", "Text c."],
    ["user", "Go on."],
  ]);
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
  expect(rowOf(app, "b").textContent).toContain("Quay");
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
  expect(reads(app)).toEqual(["Ask a", "Text a."]);
  expect(box(app)).toBeNull();
  await press(document.body, "Undo");
  await until(() => row() !== null && box(app) !== null, "the restore");
  expect((await stored("t")).removed).toBe(false);
});

test("adding or asking leaves the caret in the box, not on a button that changed under it", async () => {
  const app = await open();
  await newTree(app);
  await press(page(app), "Write it myself");
  await type(box(app), "The bells rang.");
  await press(page(app), "Add");
  await until(
    () => reads(app)?.includes("The bells rang.") === true,
    "the piece",
  );
  expect(document.activeElement === box(app)).toBe(true);
});

test("a tree the app made, which has no name yet, is named from the sidebar", async () => {
  const app = await open();
  const id = await newTree(app);
  await write(app, "A drowned bell tower", "The bells rang.");
  const row = () =>
    app.view.querySelector<HTMLAnchorElement>(
      `#sidebar-trees a[href="/tree/${id}"]`,
    );
  await until(() => row() !== null, "its row");
  await rowMenu(app.view, row()?.textContent ?? "", "Rename");
  await nameRow(app.view, "Bells");
  await until(() => row()?.textContent === "Bells", "the name");
  expect((await stored(id)).title).toBe("Bells");
});

test("a read-only tab reads a tree and offers no change", async () => {
  await given(node("a", null), node("b", null));
  await lostEdit(nodeRecordId("t", "b"), { text: "Phone." });
  const app = await open("/tree/t", true);
  expect(reads(app)?.[0]).toBe("Ask b");
  await press(page(app), "Previous start");
  expect(reads(app)).toEqual(["Ask a", "Text a."]);
  const names = [
    ...app.view.querySelectorAll(".story-tree button, #sidebar-trees button"),
  ].map((b) => b.getAttribute("aria-label") ?? b.textContent);
  expect(names).toEqual([
    // Its row's menu, which only opens it to the side.
    "Actions for Salt",
    // Each piece's, which copies it or shows its request.
    "Actions for Ask a",
    "Actions for Ask b",
    "Pieces",
    "Previous start",
    "Next start",
    "Copy",
    "Actions for this piece",
    "Go to Ask b",
  ]);
  await openMenu(page(app), "Actions for this piece");
  expect(menuLabels()).toEqual(["Copy text", "What was sent"]);
  await key("Escape");
  await openMenu(app.view, "Actions for Salt");
  expect(menuLabels()).toEqual(["Open to the side"]);
  await key("Escape");
  expect(page(app).querySelector("textarea")).toBeNull();
  await act(async () => rowOf(app, "a").focus());
  await key("Delete");
  await key("F2");
  await app.services.trees.send("t");
  await app.services.trees.regenerate("t", "a");
  await app.services.trees.undo("t");
  expect(received).toHaveLength(0);
  expect(await texts()).toHaveLength(2);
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
  expect(reads(app)).toEqual(["A drowned city.", "The bells."]);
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

// --------------------------------------------------------------- the outline

test("the outline and the page agree on the open piece, by pointer and by keyboard", async () => {
  await given(...FORKED);
  const app = await open("/tree/t");
  expect(outlined(app)).toEqual({
    shown: ["a", "b", "d", "c", "e"],
    current: "e",
  });
  await openRow(app, "d");
  expect(reads(app)).toEqual(["Ask d", "Text d."]);
  const b = rowOf(app, "b");
  expect(
    ["label", "level", "posinset", "setsize", "expanded"].map((name) =>
      b.getAttribute(`aria-${name}`),
    ),
  ).toEqual(["Ask b", "2", "1", "2", "true"]);

  // Up and down walk the rows; left and right go out and in.
  await act(async () => rowOf(app, "d").focus());
  for (const [name, now] of [
    ["ArrowUp", "b"],
    ["ArrowDown", "d"],
    ["ArrowDown", "c"],
    ["ArrowLeft", "a"],
    ["ArrowRight", "b"],
    ["End", "e"],
    ["Home", "a"],
  ] as const) {
    await key(name);
    expect(outlined(app).current).toBe(now);
    expect(document.activeElement).toBe(rowOf(app, now));
    expect(reads(app)?.[0]).toBe(`Ask ${now}`);
  }

  // In a narrow pane the two take turns: a press on a row reads it.
  await press(page(app), "Pieces");
  expect(page(app).dataset.view).toBe("outline");
  await act(async () => rowOf(app, "a").focus());
  await key("ArrowDown");
  expect(page(app).dataset.view).toBe("outline");
  await key("Enter");
  expect(page(app).dataset.view).toBe("piece");
});

test("a fold says what it hides, is remembered, and opens for a piece inside it", async () => {
  await given(...FORKED);
  const app = await open("/tree/t");
  await openRow(app, "d");
  await click(rowOf(app, "b").querySelector(".tree-row-fold"));
  // Folding hides where the writer is without moving them.
  expect(outlined(app)).toEqual({
    shown: ["a", "b", "c", "e"],
    current: undefined,
  });
  expect(reads(app)?.[0]).toBe("Ask d");
  expect(rowOf(app, "b").getAttribute("aria-label")).toBe(
    "Ask b. 1 piece folded away",
  );
  expect(rowOf(app, "b").tabIndex).toBe(0);
  await app.close();

  const again = await open("/tree/t");
  expect(outlined(again).shown).toEqual(["a", "b", "c", "e"]);
  await act(async () => rowOf(again, "b").focus());
  await key("ArrowRight");
  expect(outlined(again).shown).toContain("d");
  await key("ArrowLeft");
  expect(outlined(again).shown).not.toContain("d");
  await act(async () => again.services.trees.go("t", "d"));
  expect(outlined(again)).toEqual({
    shown: ["a", "b", "d", "c", "e"],
    current: "d",
  });
});

test("deleting is one press, says what went, and is undone by button, by key, or after a reload", async () => {
  await given(...FORKED);
  const before = (await stored("t")).nodes;
  const app = await open("/tree/t");
  await openRow(app, "b");
  await press(page(app), "Delete");
  await until(() => toast(app) !== null, "the delete");
  expect(toast(app)?.textContent).toContain(
    "Deleted “Ask b” and 1 piece after it.",
  );
  // The writer goes to the version beside it.
  expect(outlined(app)).toEqual({ shown: ["a", "c", "e"], current: "c" });
  await press(toast(app) as Element, "Undo");
  await until(() => toast(app) === null, "the undo");
  expect(outlined(app)).toEqual({
    shown: ["a", "b", "d", "c", "e"],
    current: "b",
  });

  // By keyboard, twice over: each undo takes back the last one.
  await act(async () => rowOf(app, "b").focus());
  await key("Delete");
  await until(() => document.activeElement === rowOf(app, "c"), "the focus");
  await key("Delete");
  await until(() => outlined(app).current === "a", "the piece above");
  await until(() => document.activeElement === rowOf(app, "a"), "the focus");
  expect(outlined(app).shown).toEqual(["a", "e"]);
  await key("z", { ctrlKey: true });
  await until(() => outlined(app).current === "c", "the last one");
  // Undo still offers the one before, without the toast.
  expect(toast(app)).toBeNull();
  await press(page(app), "Undo delete");
  await until(() => outlined(app).current === "b", "the first one");
  expect((await stored("t")).nodes).toEqual(before);

  // Ctrl+Z in a field is that field's own.
  await press(page(app), "Delete");
  await until(() => toast(app) !== null, "the delete");
  await act(async () => box(app)?.focus());
  await key("z", { ctrlKey: true });
  expect(outlined(app).shown).not.toContain("b");
  await app.close();

  const again = await open("/tree/t");
  expect(toast(again)).toBeNull();
  expect(page(again).querySelector(".tree-deleted summary")?.textContent).toBe(
    "Deleted 1",
  );
  await press(page(again), "Restore Ask b, 2 pieces");
  await until(() => outlined(again).current === "b", "the restore");
  expect(page(again).querySelector(".tree-deleted")).toBeNull();
  expect((await stored("t")).nodes).toEqual(before);
});

test("restoring a branch by hand leaves Undo nothing stale to do", async () => {
  await given(...FORKED);
  const app = await open("/tree/t");
  await openRow(app, "b");
  await press(page(app), "Delete");
  await until(() => toast(app) !== null, "the delete");
  await press(page(app), "Restore Ask b, 2 pieces");
  await until(() => toast(app) === null, "the restore");
  expect(find(page(app), "Nothing to undo")).toBeDefined();
});

test("a failed undo is kept to try again, and one that can't work is dropped", async () => {
  await given(...FORKED);
  const app = await open("/tree/t");
  const { trees } = app.services;
  await openRow(app, "c");
  await press(page(app), "Edit");
  await type(editor(app), "Mine.");
  await press(page(app), "Done");
  await until(() => find(page(app), "Undo edit") !== undefined, "the save");
  const { batch } = storage;
  const whole = storage as { batch: StorageAdapter["batch"] };
  whole.batch = () =>
    errAsync({
      kind: "failure",
      operation: "save",
      message: "disk",
      cause: null,
    });
  await press(page(app), "Undo edit");
  await until(() => toast(app) !== null, "why not");
  whole.batch = batch;
  expect(toast(app)?.textContent).toContain("Not undone.");
  expect(find(toast(app) as Element, "Undo")).toBeDefined();
  // Another tab changes the piece, so putting the old text back would lose that.
  await runTreeCommand(storage, {
    type: "editNode",
    tree: "t",
    node: "c",
    expected: { direction: "Ask c", text: "Mine." },
    text: "Theirs.",
  });
  await act(async () => trees.undo("t"));
  expect(toast(app)?.textContent).toContain("It changed since");
  expect(find(page(app), "Nothing to undo")).toBeDefined();
  expect(await texts()).toContain("Theirs.");
});

test("undo's key works after the control that was pressed is gone", async () => {
  await given(...FORKED);
  const app = await open("/tree/t");
  await openRow(app, "c");
  const was = reads(app);
  await press(page(app), "Edit");
  await act(async () => editor(app)?.focus());
  await type(editor(app), "Mine.");
  await key("Escape");
  await until(() => editor(app) === null, "the save");
  await act(async () => (document.activeElement as HTMLElement)?.blur());
  expect(document.activeElement).toBe(document.body);
  await key("z", { ctrlKey: true });
  await until(() => reads(app)?.[1] === was?.[1], "the undo");

  // Deleting the only start lands where undo's key is still the page's.
  await openRow(app, "a");
  await press(page(app), "Delete");
  await until(() => toast(app) !== null, "the delete");
  await until(
    () => document.activeElement !== document.body,
    "somewhere to land",
  );
  expect(document.activeElement).not.toBe(box(app));
  await key("z", { ctrlKey: true });
  await until(() => outlined(app).current === "a", "the undo");
  await app.close();
});

test("undo takes back a new title, and an edit that is still open", async () => {
  await given(...FORKED);
  const app = await open("/tree/t");
  const { trees } = app.services;
  const title = (await stored("t")).title;
  await act(async () => void (await trees.rename("t", "Bells")));
  await press(page(app), "Undo rename");
  await until(() => find(page(app), "Nothing to undo") !== undefined, "it");
  expect((await stored("t")).title).toBe(title);

  // The edit is the last change, so it goes and the delete before it stays.
  await act(async () => void (await trees.prune("t", "e")));
  await openRow(app, "c");
  const was = reads(app);
  await press(page(app), "Edit");
  await type(editor(app), "Mine.");
  await act(async () => trees.undo("t"));
  expect(reads(app)).toEqual(was as string[]);
  expect(outlined(app).shown).not.toContain("e");
  expect(toast(app)?.textContent ?? "").not.toContain("Not undone");
  await press(page(app), "Undo delete");
  await until(() => outlined(app).shown.includes("e"), "the delete");
});

test("an edit that couldn't be saved is said on every piece, with the way back", async () => {
  await given(...FORKED, { ...node("f", "c"), text: "" } as TreeCommand);
  const app = await open("/tree/t");
  const { trees } = app.services;
  await openRow(app, "f");
  await press(page(app), "Edit");
  await type(editor(app), "Mine.");
  const { batch } = storage;
  const whole = storage as { batch: StorageAdapter["batch"] };
  whole.batch = () =>
    errAsync({
      kind: "failure",
      operation: "save",
      message: "disk",
      cause: null,
    });
  await act(async () => trees.saveEdit("f"));
  await act(async () => trees.startAgain("t", "f"));
  // Asking again would write over the text that isn't saved.
  await act(async () => trees.sendAgain("f"));
  expect(received).toHaveLength(0);
  expect(toast(app)?.textContent).toContain("isn't saved yet");
  await openRow(app, "a");
  expect(rowOf(app, "f").dataset.state).toBe("unsaved");
  whole.batch = batch;
  await press(page(app), "Go to the unsaved edit of Ask f");
  expect(editor(app)?.value).toBe("Mine.");
  await press(page(app), "Save again");
  await until(() => editor(app) === null, "the save");
  expect(await texts()).toContain("Mine.");
});

test("a deleted branch says a second text is waiting in it", async () => {
  await given(...FORKED, {
    ...node("f", "c"),
    direction: "Resent",
    text: "",
  } as TreeCommand);
  await lostEdit(nodeRecordId("t", "d"), { text: "From the phone." });
  const app = await open("/tree/t");
  await act(async () => void (await app.services.trees.prune("t", "b")));
  await act(async () => void (await app.services.trees.prune("t", "f")));
  const list = page(app).querySelector(".tree-deleted");
  expect(list?.querySelector("summary")?.textContent).toBe("Deleted 2");
  expect(list?.textContent).toContain(
    "Part of it was edited on two devices. Both texts are kept",
  );
  await press(page(app), "Restore Ask b, 2 pieces");
  await until(() => outlined(app).shown.includes("d"), "the restore");
  await openRow(app, "d");
  expect(page(app).querySelector(".tree-kept")?.textContent).toContain(
    "From the phone.",
  );
  expect(outlined(app).shown).not.toContain("f");
});

test("deleting stops what is being written there and saves an open edit first", async () => {
  await given(...FORKED);
  const app = await open("/tree/t");
  await openRow(app, "c");
  await press(page(app), "Edit");
  await type(editor(app), "Mine.");
  await act(async () => void (await app.services.trees.prune("t", "c")));
  expect((await stored("t")).nodes.find(({ id }) => id === "c")).toMatchObject({
    text: "Mine.",
    prunedBy: "c",
  });
  await act(async () => app.services.trees.undo("t"));

  says("The bells", { hold: true });
  await ask(app, "Go on.");
  await until(() => reads(app)?.[1] === "The bells", "the text");
  await act(async () => void (await app.services.trees.prune("t", "c")));
  await idle(app);
  expect(outlined(app)).toEqual({ shown: ["a", "b", "d", "e"], current: "b" });
  const kept = (await stored("t")).nodes.find((n) => n.direction === "Go on.");
  expect(kept).toMatchObject({ text: "The bells", prunedBy: "c" });
});

test("Regenerate is one press, and writes a version beside the old one", async () => {
  await given(...FORKED);
  const app = await open("/tree/t");
  await openRow(app, "b");
  says("Another b.");
  await press(page(app), "Regenerate");
  await idle(app);
  expect(lastSent()).toEqual([
    ["user", "Ask a"],
    ["assistant", "Text a."],
    ["user", "Ask b"],
  ]);
  expect(reads(app)).toEqual(["Ask b", "Another b."]);
  // Two answers to one prompt are told apart by how they start.
  expect(rowOf(app, "b").getAttribute("aria-label")).toBe("Text b.");

  // Pressing the prompt changes it first.
  const field = () =>
    page(app).querySelector<HTMLTextAreaElement>(".tree-asking textarea");
  await press(page(app), "Change what you asked: Ask b");
  expect(document.activeElement).toBe(field());
  await type(field(), "Ask b, colder");
  expect(preventDeparture(app.services, "leaving this world")).toContain(
    "Send or cancel the prompt you changed",
  );
  says("Cold b.");
  await key("Enter");
  await idle(app);
  expect(field()).toBeNull();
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
});

test("a piece is renamed in its row, and goes back to its own name when emptied", async () => {
  await given(...FORKED);
  const app = await open("/tree/t");
  const field = () =>
    page(app).querySelector<HTMLInputElement>(".inline-rename");
  const name = () =>
    rowOf(app, "b").querySelector(".tree-row-name")?.textContent;
  await openRow(app, "b");
  await act(async () => rowOf(app, "b").focus());
  await key("F2");
  expect(document.activeElement).toBe(field());
  await type(field(), " The bells ");
  await key("Enter");
  await until(() => name() === "The bells", "the name");
  await until(() => document.activeElement === rowOf(app, "b"), "the focus");
  expect(reads(app)?.[0]).toBe("Ask b");
  // Escape leaves it as it was.
  await key("F2");
  await type(field(), "Nope");
  await key("Escape");
  expect(name()).toBe("The bells");
  await key("F2");
  await type(field(), "");
  await key("Enter");
  await until(() => name() === "Ask b", "its own name");
  await press(page(app), "Undo rename");
  await until(() => name() === "The bells", "the undo");
});

test("the tree is renamed from its own heading", async () => {
  await given(node("a", null));
  const app = await open("/tree/t");
  await press(page(app), "Rename story tree Salt");
  await type(
    page(app).querySelector<HTMLInputElement>(".inline-rename"),
    "Bells",
  );
  await key("Enter");
  await until(
    () => page(app).querySelector("h1")?.textContent === "Bells",
    "the title",
  );
  expect((await stored("t")).title).toBe("Bells");
});

/** A right-click on `target`; whether the browser's own menu was kept. */
async function rightClick(target: Element | null): Promise<boolean> {
  if (!target) throw new Error("nothing to click");
  const event = new MouseEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
  });
  await act(async () => void target.dispatchEvent(event));
  return !event.defaultPrevented;
}

test("a piece has one menu, from its row and from its text", async () => {
  await given(...FORKED);
  const app = await open("/tree/t");
  await openRow(app, "e");
  const all = ["Regenerate", "Edit", "Rename", "Copy text", "What was sent"];
  // A row that isn't open: the menu acts on that one, with what is after it.
  await rightClick(rowOf(app, "b"));
  expect(menuLabels()).toEqual(["Fold", ...all, "Delete 2 pieces"]);
  await chooseMenuItem("Fold");
  expect(outlined(app)).toEqual({ shown: ["a", "b", "c", "e"], current: "e" });
  await openMenu(rowOf(app, "b"), "Actions for");
  await chooseMenuItem("Unfold");
  expect(outlined(app).shown).toContain("d");
  await rightClick(rowOf(app, "b"));
  await chooseMenuItem("Delete 2 pieces");
  await until(() => !outlined(app).shown.includes("b"), "the delete");
  expect(outlined(app).shown).toEqual(["a", "c", "e"]);
  await press(toast(app) as Element, "Undo");
  await until(() => outlined(app).shown.includes("d"), "the undo");

  // The open piece's text has the same one, unless words are picked out.
  await openRow(app, "d");
  const words = piece(app)?.querySelector(".tree-text p") as Element;
  window.getSelection()?.selectAllChildren(words);
  expect(await rightClick(words)).toBe(true);
  expect(menuLabels()).toEqual([]);
  window.getSelection()?.removeAllRanges();
  expect(await rightClick(words)).toBe(false);
  expect(menuLabels()).toEqual([...all, "Delete"]);
  await chooseMenuItem("Rename");
  const field = page(app).querySelector<HTMLInputElement>(".inline-rename");
  expect(rowOf(app, "d").contains(field)).toBe(true);
  expect(document.activeElement).toBe(field);
});
