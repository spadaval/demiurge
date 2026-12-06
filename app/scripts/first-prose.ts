/**
 * Checks that a new article's first prose keeps every keystroke
 * (worldcrafter-tgoi). In headless Chrome, against the built app in a fresh
 * real world (not the demo), it makes an article from Home's "New article",
 * clicks into its empty prose and types a paragraph, a paragraph break and a
 * second paragraph as one continuous stream of key events, sent on a clock
 * without waiting for the page, so the first save happens while the writer
 * is still typing. Then it compares what was typed with the editor and with
 * the document stored in IndexedDB, and exits non-zero unless both hold
 * every character, in order.
 *
 * It serves `app/dist/` itself on a free port; run `bun run build` first,
 * then `bun run check:first-prose`. Each window size runs in its own Chrome
 * with a fresh profile, so each starts from an empty world.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));

const FIRST =
  "Saltcombe sits where the river meets the sea, a grey town of slate roofs and narrow stairs. Gulls work the harbour from the water at dawn, and the boats come in heavy with herring and gossip.";
const SECOND =
  "Its people distrust anyone from upriver, and say the tide keeps better time than the abbey bell.";

const WINDOWS = ["1280,900", "1440,900"];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Serves `dist/` on a free port; the app routes by hash, so paths are files. */
function serve() {
  return Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      const path = new URL(request.url).pathname;
      const file = Bun.file(join(dist, path === "/" ? "index.html" : path));
      return (await file.exists())
        ? new Response(file)
        : new Response("Not found", { status: 404 });
    },
  });
}

function debuggingPort(profile: string): number | null {
  try {
    const [line] = readFileSync(join(profile, "DevToolsActivePort"), "utf8")
      .split("\n")
      .filter(Boolean);
    const port = Number(line);
    return Number.isInteger(port) && port > 0 ? port : null;
  } catch {
    return null;
  }
}

async function pageSocket(profile: string): Promise<WebSocket> {
  for (let i = 0; i < 100; i++) {
    const port = debuggingPort(profile);
    if (port !== null) {
      try {
        const targets = (await (
          await fetch(`http://127.0.0.1:${port}/json`)
        ).json()) as { type: string; webSocketDebuggerUrl: string }[];
        const found = targets.find((t) => t.type === "page");
        if (found) {
          const socket = new WebSocket(found.webSocketDebuggerUrl);
          await new Promise((resolve) =>
            socket.addEventListener("open", resolve),
          );
          return socket;
        }
      } catch {
        // Chrome is still starting.
      }
    }
    await sleep(100);
  }
  throw new Error("Chrome did not open the page");
}

/** A DevTools connection: commands, and evaluating in the page. */
function devtools(socket: WebSocket) {
  let next = 1;
  const waiting = new Map<number, (message: unknown) => void>();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data)) as { id?: number };
    if (message.id !== undefined) waiting.get(message.id)?.(message);
  });
  const send = (method: string, params: object): Promise<unknown> => {
    const id = next++;
    const reply = new Promise<unknown>((resolve) => waiting.set(id, resolve));
    socket.send(JSON.stringify({ id, method, params }));
    return reply;
  };
  const evaluate = async (expression: string): Promise<unknown> => {
    const message = (await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })) as {
      result?: { result?: { value?: unknown }; exceptionDetails?: unknown };
    };
    if (message.result?.exceptionDetails) {
      throw new Error(JSON.stringify(message.result.exceptionDetails));
    }
    return message.result?.result?.value;
  };
  const until = async (expression: string, what: string) => {
    for (let i = 0; i < 100; i++) {
      if ((await evaluate(expression)) === true) return;
      await sleep(100);
    }
    throw new Error(`timed out waiting for ${what}`);
  };
  return { send, evaluate, until };
}

type Devtools = ReturnType<typeof devtools>;

/** The key events for one character, as a keyboard sends them. */
function keyEvents(char: string): object[] {
  if (char === "\n") {
    const enter = {
      key: "Enter",
      code: "Enter",
      windowsVirtualKeyCode: 13,
      nativeVirtualKeyCode: 13,
    };
    return [
      { type: "keyDown", ...enter, text: "\r", unmodifiedText: "\r" },
      { type: "keyUp", ...enter },
    ];
  }
  return [
    { type: "keyDown", key: char, text: char, unmodifiedText: char },
    { type: "keyUp", key: char },
  ];
}

/** Time between keystrokes: a fast typist, about 100 words a minute. */
const KEY_INTERVAL_MS = 12;

/**
 * Types `text` as one continuous action: each key is sent on a fixed clock,
 * without waiting for the page to handle the one before, as a keyboard
 * does. Only once every key is sent are the replies awaited.
 */
async function typeBurst({ send }: Devtools, text: string) {
  const sent: Promise<unknown>[] = [];
  for (const char of text) {
    for (const event of keyEvents(char)) {
      sent.push(send("Input.dispatchKeyEvent", event));
    }
    await sleep(KEY_INTERVAL_MS);
  }
  await Promise.all(sent);
}

/** Clicks the middle of an element with the mouse, as the writer would. */
async function clickAt(page: Devtools, selector: string) {
  const { x, y } = (await page.evaluate(`(() => {
    const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  })()`)) as { x: number; y: number };
  for (const type of ["mousePressed", "mouseReleased"]) {
    await page.send("Input.dispatchMouseEvent", {
      type,
      x,
      y,
      button: "left",
      clickCount: 1,
    });
  }
}

const clickButton = (text: string) =>
  `(() => { const b = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === ${JSON.stringify(text)}); if (!b) return false; b.click(); return true; })()`;

/** Each paragraph of the article's prose as the editor shows it. */
const EDITOR_TEXT = `[...document.querySelectorAll(".article-prose .prose > *")].map((block) => block.textContent)`;

/** Each block of every stored document, as text, read from IndexedDB. */
const STORED_TEXT = `(async () => {
  const text = (node) => typeof node.text === "string" ? node.text : (node.children ?? []).map(text).join("");
  const found = [];
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open(name);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    if (db.objectStoreNames.contains("documents")) {
      const all = await new Promise((resolve, reject) => {
        const get = db.transaction("documents").objectStore("documents").getAll();
        get.onsuccess = () => resolve(get.result);
        get.onerror = () => reject(get.error);
      });
      for (const doc of all) found.push(doc.content.map(text));
    }
    db.close();
  }
  return found;
})()`;

const same = (a: unknown, b: readonly string[]) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Runs one window size in its own Chrome; true if every character is kept. */
async function check(origin: string, window: string): Promise<boolean> {
  const profile = mkdtempSync(join(tmpdir(), "demiurge-first-prose-"));
  const chrome = spawn(
    "google-chrome",
    [
      "--headless=new",
      "--disable-gpu",
      `--window-size=${window}`,
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      `${origin}/#/`,
    ],
    { stdio: "ignore" },
  );
  try {
    const socket = await pageSocket(profile);
    const page = devtools(socket);
    await page.until(clickButton("New article"), "Home's New article");
    await page.until(
      `!!document.querySelector('input[aria-label="Article name"]')`,
      "the new article form",
    );
    await page.evaluate(`(() => {
      const input = document.querySelector('input[aria-label="Article name"]');
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      set.call(input, "Saltcombe");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await page.until(clickButton("Add article"), "Add article");
    await page.until(
      `!!document.querySelector(".article-prose .prose")`,
      "the new article's empty prose",
    );
    await clickAt(page, ".article-prose .prose");
    await page.until(
      `document.activeElement?.matches(".article-prose .prose") === true`,
      "the caret in the prose",
    );
    const typed = `${FIRST}\n${SECOND}`;
    await typeBurst(page, typed);
    // Past the session's save delay, and its save.
    await sleep(2500);
    const expected = [FIRST, SECOND];
    const shown = await page.evaluate(EDITOR_TEXT);
    const stored = (await page.evaluate(STORED_TEXT)) as unknown[];
    socket.close();
    const kept = (blocks: unknown) =>
      Array.isArray(blocks) ? blocks.join("\n").length : 0;
    const storedBlocks = stored.find((doc) => kept(doc) > 0) ?? [];
    console.log(`\nwindow ${window}: typed ${typed.length} characters`);
    console.log(`  editor: ${kept(shown)} kept, ${JSON.stringify(shown)}`);
    console.log(
      `  stored: ${kept(storedBlocks)} kept in ${stored.length} document(s), ${JSON.stringify(storedBlocks)}`,
    );
    const problems = [
      same(shown, expected) ? null : "the editor lost or reordered writing",
      stored.length === 1 && same(storedBlocks, expected)
        ? null
        : "the stored document lost or reordered writing",
    ].filter((problem) => problem !== null);
    for (const problem of problems) console.log(`  FAIL: ${problem}`);
    return problems.length === 0;
  } finally {
    if (chrome.exitCode === null && chrome.signalCode === null) {
      const exited = new Promise((resolve) => chrome.once("exit", resolve));
      chrome.kill();
      await exited;
    }
    rmSync(profile, { recursive: true, force: true });
  }
}

const server = serve();
let passed = true;
try {
  for (const window of WINDOWS) {
    if (!(await check(`http://127.0.0.1:${server.port}`, window))) {
      passed = false;
    }
  }
} finally {
  server.stop(true);
}
console.log(passed ? "\nPASS" : "\nFAIL");
process.exit(passed ? 0 : 1);
