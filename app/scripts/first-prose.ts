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
import { type Chrome, openChrome, serveApp, sleep } from "./chrome";

const FIRST =
  "Saltcombe sits where the river meets the sea, a grey town of slate roofs and narrow stairs. Gulls work the harbour from the water at dawn, and the boats come in heavy with herring and gossip.";
const SECOND =
  "Its people distrust anyone from upriver, and say the tide keeps better time than the abbey bell.";

const WINDOWS = ["1280,900", "1440,900"];

type Devtools = Chrome["page"];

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
  const chrome = await openChrome(`${origin}/#/`, window);
  const { page } = chrome;
  try {
    await page.until(clickButton("New article"), "Home's New article");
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
    await chrome.close();
  }
}

const server = serveApp();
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
