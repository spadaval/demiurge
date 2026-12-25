/**
 * Tries the co-author's sidebar in headless Chrome, against the built app and
 * a stub model on this machine. It guards what the tests can't see:
 *
 * - a conversation of 500 messages opens without a wait the writer would
 *   notice, with what its last turns changed;
 * - typing in the page beside it is as quick while the co-author works;
 * - all of it can be done from the keyboard, with the focus in sight;
 * - a screen reader is told what it does, and not every word of the reply.
 *
 * Run `bun run build` first, then `bun run check:co-author`. It prints the
 * times. With a folder as its argument it saves a screenshot of each step.
 */
import { fileURLToPath } from "node:url";
import {
  type Reply,
  reply,
  streamed,
  streamedToolCalls,
} from "../src/agent/stub-llm";
import type { JsonObject } from "../src/llm/types";
import { key, openChrome, saveShot, serveApp, setWidth, sleep } from "./chrome";

const quoted = JSON.stringify;
const built = await Bun.build({
  entrypoints: [
    fileURLToPath(new URL("co-author-trial-page.ts", import.meta.url)),
  ],
  target: "browser",
  format: "iife",
});
const inPage = await built.outputs[0]?.text();

const TURNS = 250;
/**
 * How many of them the app has with the model: enough for all that is drawn.
 * With `--whole` it is every one, which takes two minutes and opens no slower.
 */
const ASKED = process.argv.includes("--whole") ? TURNS : 30;
const folder = process.argv.slice(2).find((each) => !each.startsWith("--"));
/** What a person takes for "at once", and for a key that keeps up. */
const OPENS_MS = 300;
const KEY_MS = 50;
const REPLY =
  "She trims the wick first, because a **low flame** says less from the sea than a dark window does. Then she counts what is left in the barrel, and writes a smaller number in the book than the one she counted. Nobody sees her do it but Ivo, who has rowed over for the lamp and stands in the door with the wet still on him.\n\nHe says nothing about it until the last scene.";

/** Text as a model writes it: a few words at a time, for some seconds. */
const slowly =
  (text: string, every: number): Reply =>
  () => {
    const encoder = new TextEncoder();
    const send = (delta: JsonObject, end: string | null = null) =>
      encoder.encode(
        `data: ${quoted({ choices: [{ index: 0, delta, finish_reason: end }] })}\n\n`,
      );
    return new Response(
      new ReadableStream<Uint8Array>({
        async start(controller) {
          for (const piece of text.match(/\S+\s*/g) ?? []) {
            controller.enqueue(send({ content: piece }));
            await Bun.sleep(every);
          }
          controller.enqueue(send({}, "stop"));
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        },
      }),
      { headers: { "Content-Type": "text/event-stream" } },
    );
  };

const script: Reply[] = [];
let made = 0;
const add = (n: number) => ({
  name: "write",
  args: {
    actors: [{ ref: `actor:hand-${n}`, name: `Deckhand ${n}`, kind: "person" }],
  },
});
const stub = async (request: Request) => {
  if (!new URL(request.url).pathname.startsWith("/v1/")) return null;
  const body = (await request.json()) as JsonObject & {
    messages: { role: string }[];
  };
  // A conversation this long is summed up now and then, in one piece.
  if (body.stream !== true) return reply("They talked of the lamp.")(body);
  const next = script.shift();
  if (next) return next(body);
  // The long conversation: every fifth turn changes something.
  const isAnswered = body.messages.at(-1)?.role === "tool";
  if (!isAnswered && made++ % 5 === 0)
    return streamedToolCalls(add(made))(body);
  return streamed([REPLY])(body);
};

const problems: string[] = [];
const expect = (what: string, passed: boolean, found?: unknown) => {
  if (!passed)
    problems.push(
      `${what}${found === undefined ? "" : `, found ${quoted(found)}`}`,
    );
};
const at = (sorted: readonly number[], share: number) =>
  Math.round(
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0,
  );

const server = serveApp(stub);
const origin = `http://127.0.0.1:${server.port}`;
const chrome = await openChrome(`${origin}/#/trash`, "1400,900");
const { page } = chrome;
const shot = (name: string) => saveShot(page, folder, `co-author-${name}`);

const load = async () => {
  await page.until(
    `!!document.querySelector("#sidebar") && new URLSearchParams(location.search).has("world")`,
    "the app",
  );
  await page.evaluate(`${inPage}; true`);
};
const reload = async () => {
  await page.evaluate("globalThis.trial = undefined; location.reload()");
  await page.until(
    `document.readyState === "complete" && globalThis.trial === undefined`,
    "the reload",
  );
  await load();
};
const PROSE = `document.querySelector(".prose[contenteditable=true]")`;
const BOX = `document.querySelector(".co-author .composer textarea")`;
/** Ctrl and a letter, as the keyboard sends it. */
const ctrl = (letter: string) =>
  key(page, letter, {
    modifiers: 2,
    code: `Key${letter.toUpperCase()}`,
    windowsVirtualKeyCode: letter.toUpperCase().charCodeAt(0),
  });
/** Types in what has the focus, a key at a time, about as fast as people do. */
async function typeKeys(text: string, every = 60) {
  for (const letter of text) {
    const from = performance.now();
    await page.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: letter,
      text: letter,
    });
    await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: letter });
    await sleep(Math.max(0, every - (performance.now() - from)));
  }
}
const toProse = () =>
  page.evaluate(`(() => {
    const prose = ${PROSE};
    prose.focus();
    const walk = document.createTreeWalker(prose.lastElementChild, NodeFilter.SHOW_TEXT);
    let last = null;
    while (walk.nextNode()) last = walk.currentNode;
    getSelection().collapse(last, last.length);
    return true;
  })()`);
/** What has the focus, and whether a person can see that it has. */
const FOCUSED = `(() => {
  const it = document.activeElement;
  if (!it || !it.closest(".co-author")) return null;
  const style = getComputedStyle(it);
  const box = it.getBoundingClientRect();
  const view = (it.parentElement.closest(".co-author-scroll") ?? document.documentElement).getBoundingClientRect();
  return {
    name: (it.getAttribute("aria-label") ?? it.textContent ?? "").trim().slice(0, 40),
    seen: style.outlineStyle !== "none" || getComputedStyle(it, "::after").outlineStyle !== "none" || it.matches("textarea"),
    inWindow: box.bottom > view.top && box.top < view.bottom,
  };
})()`;
/** Tab until what is named has the focus, checking each stop on the way. */
async function tabTo(name: string, modifiers = 0) {
  for (let i = 0; i < 60; i++) {
    await key(page, "Tab", { modifiers, windowsVirtualKeyCode: 9 });
    const now = (await page.evaluate(FOCUSED)) as {
      name: string;
      seen: boolean;
      inWindow: boolean;
    } | null;
    if (!now) continue;
    expect(`the focus should show on “${now.name}”`, now.seen);
    expect(`“${now.name}” should be in sight`, now.inWindow);
    if (now.name.startsWith(name)) return;
  }
  throw new Error(`Tab never reaches “${name}”`);
}
const enter = () => key(page, "Enter", { type: "keyDown", text: "\r" });

try {
  await setWidth(page, 1400);
  await load();
  await page.evaluate("trial.seed()");
  await page.evaluate(
    `localStorage.setItem("worldcrafter:" + new URLSearchParams(location.search).get("world") + ":backend-profile", ${quoted(
      quoted({
        name: "Stub",
        kind: "generic",
        baseUrl: `${origin}/v1`,
        model: "stub",
        sampler: {},
      }),
    )})`,
  );
  const from = performance.now();
  const messages = await page.evaluate(
    `trial.converse(${quoted(`${origin}/v1`)}, ${TURNS}, ${ASKED})`,
  );
  expect("the long conversation", messages === TURNS * 2, messages);
  console.log(
    `(${messages} messages made in ${Math.round((performance.now() - from) / 1000)} s)`,
  );

  // Opening it, first from the list and then with a world that opens on it.
  await page.evaluate(`location.hash = "#/doc/doc-arrival"`);
  await reload();
  await page.until(`!!${PROSE}`, "the scene");
  await ctrl("j");
  await page.until(
    `!!document.querySelector(".conversation-open")`,
    "the list",
  );
  const SHOWN = `document.querySelectorAll(".co-author .turn-reply .said").length > 5 && [...document.querySelectorAll(".turn-said")].at(-1).textContent.includes("Question ${TURNS}:")`;
  const opens = await page.evaluate(
    `trial.timed(() => document.querySelector(".conversation-open").click(), () => ${SHOWN})`,
  );
  const changes = `document.querySelectorAll(".co-author .changed-things").length > 0`;
  await page.until(changes, "what the turns changed");
  await shot("long");
  expect(
    `opening should take under ${OPENS_MS} ms`,
    (opens as number) < OPENS_MS,
    opens,
  );
  const drawn = await page.evaluate(
    `document.querySelectorAll(".co-author .turns > li").length`,
  );

  // Typing beside it, first alone and then while it works.
  await page.evaluate("trial.watchKeys()");
  const LINE = " She counted the steps again and got the same number.";
  await toProse();
  await typeKeys(LINE);
  const alone = (await page.evaluate("trial.takeKeys()")) as number[];

  await page.evaluate("trial.listen()");
  script.push(
    streamedToolCalls(
      { name: "search", args: { query: "lamp" } },
      { name: "read", args: { refs: ["actor:mara", "scene:storm-night"] } },
    ),
    streamedToolCalls(add(1001), {
      name: "write",
      args: { actors: [{ ref: "actor:mara", notes: "She counts." }] },
    }),
    // Some six seconds, in which all of the line is typed.
    slowly(`${REPLY}\n\n${REPLY}`, 45),
  );
  await ctrl("j");
  await page.until(`document.activeElement === ${BOX}`, "the caret in the box");
  await typeKeys("Who counts the steps?", 10);
  await key(page, "Enter", { modifiers: 2 });
  await page.until(`!!document.querySelector(".doing")`, "it to work");
  await key(page, "Escape");
  expect(
    "Escape should go back to the page",
    (await page.evaluate(`!!document.activeElement.closest(".pane")`)) === true,
  );
  await toProse();
  await page.evaluate("trial.takeKeys()");
  await typeKeys(LINE);
  const worked = await page.evaluate(`!!document.querySelector(".doing")`);
  const beside = (await page.evaluate("trial.takeKeys()")) as number[];
  await shot("typing");
  expect("it should still work when the typing ends", worked === true);
  expect(
    "both lines should be in the page",
    (await page.evaluate(
      `${PROSE}.textContent.split(${quoted(LINE.trim())}).length`,
    )) === 3,
  );
  expect(
    `a key should show within ${KEY_MS} ms while it works`,
    at(beside, 0.95) < KEY_MS,
    beside.map(Math.round),
  );
  const times = (sorted: readonly number[]) =>
    `${at(sorted, 0.5)} ms (95% within ${at(sorted, 0.95)} ms, worst ${at(sorted, 1)} ms)`;
  console.log(
    `A conversation of ${messages} messages opens in ${opens} ms, with its last ${drawn} drawn.\nA key pressed in the page shows in ${times(alone)} alone, and in ${times(beside)} while the co-author works beside it.`,
  );

  // From the keyboard: what it changed, the record beside it, and Undo.
  await page.until(`!document.querySelector(".doing")`, "the end of the turn");
  await page.until(
    `[...document.querySelectorAll(".turn-reply")].at(-1).querySelector(".changed-things") !== null`,
    "what it changed",
  );
  await sleep(1500);
  const said = (await page.evaluate("trial.said")) as string[];
  expect(
    "the end should be said",
    said.at(-1) === "The co-author is done.",
    said,
  );
  expect("what it does should be said", said.length > 1, said);
  expect(
    "none of the reply should be said",
    !said.join().includes("wick") && said.length < 12,
    said,
  );
  console.log(
    `A screen reader hears: ${said.map((line) => quoted(line)).join(", ")}`,
  );

  await ctrl("j");
  await page.until(`document.activeElement === ${BOX}`, "the caret again");
  const SHIFT = 8;
  await tabTo("Undo", SHIFT);
  await tabTo("Mara", SHIFT);
  await enter();
  await page.until(`location.hash.includes("actor")`, "the record");
  expect(
    "the conversation should still be there",
    (await page.evaluate(SHOWN.replace(`Question ${TURNS}:`, "Who counts"))) ===
      true,
  );
  await shot("record");
  await tabTo("Undo");
  await enter();
  await page.until(
    `[...document.querySelectorAll(".turn-reply")].at(-1).textContent.includes("Redo")`,
    "the undo",
  );
  await tabTo("Pin");
  await enter();
  await page.until(
    `document.querySelector(".subject").dataset.pinned !== undefined`,
    "the pin",
  );
  // Up among the messages, far enough for older ones to be drawn.
  const turns = `document.querySelectorAll(".turns > li").length`;
  const before = (await page.evaluate(turns)) as number;
  for (let i = 0; i < 80 && (await page.evaluate(turns)) === before; i++) {
    await tabTo("", SHIFT);
    await sleep(30);
  }
  expect("older messages should come", (await page.evaluate(turns)) !== before);
  await tabTo("What was sent", SHIFT);
  await key(page, "Escape");
  await tabTo("Back to all conversations", SHIFT);
  await enter();
  await page.until(`!!document.querySelector(".conversations")`, "the list");
  await tabTo("A long winter");
  await enter();
  await page.until(`!!document.querySelector(".thread-head")`, "it again");
  expect(
    "the focus should stay in the co-author",
    (await page.evaluate(`!!document.activeElement.closest(".co-author")`)) ===
      true,
  );
  await page.evaluate(`${BOX}.focus()`);
  await ctrl("j");
  expect(
    "the key should close it from inside",
    (await page.evaluate(`document.querySelector(".co-author") === null`)) ===
      true,
  );
} catch (cause) {
  await shot("failed");
  problems.push(String(cause));
} finally {
  await chrome.close();
  server.stop(true);
}
for (const problem of problems) console.log(`FAIL: ${problem}`);
console.log(problems.length === 0 ? "\nPASS" : "\nFAIL");
process.exit(problems.length === 0 ? 0 : 1);
