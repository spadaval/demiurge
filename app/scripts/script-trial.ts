/**
 * Tries the co-author's scripts in headless Chrome, against the built app and
 * a stub model on this machine (docs/rebuild/story-agent.md, "Scripts"):
 *
 * - the sandbox: a script reaches no network, none of the app's storage and
 *   not its page, and the same attempts made outside it do. One that never
 *   ends is stopped, by its time or by the writer, while the page goes on
 *   answering;
 * - a turn: one script makes a scene and writes it, writes in the scene that
 *   is open and was just typed in, tags every scene and moves one to Trash.
 *   It is one change, and one Undo takes it back and keeps the typing.
 *
 * Run `bun run build` first, then `bun run check:script`.
 */
import { fileURLToPath } from "node:url";
import { streamed, streamedToolCalls } from "../src/agent/stub-llm";
import type { JsonObject } from "../src/llm/types";
import { openChrome, press, serveApp, setWidth, sleep } from "./chrome";
import type { Trial } from "./script-trial-page";

const quoted = JSON.stringify;
const built = await Bun.build({
  entrypoints: [
    fileURLToPath(new URL("script-trial-page.ts", import.meta.url)),
  ],
  target: "browser",
  format: "iife",
});
const inPage = await built.outputs[0]?.text();

const TURN = `
await write({ scenes: [{ ref: "scene:dawn", title: "Dawn", after: "scene:arrival" }] });
await editProse({ ref: "scene:dawn", request: "change it", insert: [{ after: null, text: "It was light." }] });
for (const { ref } of await search({ kind: "scene" })) {
  const [{ list, record, prose }] = await read({ refs: [ref] });
  record.tags.push("seen");
  await write({ [list]: [record] });
  const typed = prose.find(({ text }) => text.includes("Typed before"));
  if (typed) await editProse({ ref, request: "change it", replace: [{ block: typed.id, text: typed.text + " And read." }] });
}
await remove({ refs: ["scene:confession"] });
return "All done.";`;

/** Whatever of this server's a script reached. */
const reached: string[] = [];
const server = serveApp(async (request) => {
  const { pathname } = new URL(request.url);
  if (pathname.startsWith("/leak")) {
    reached.push(pathname);
    return new Response("self.leaked = true;", {
      headers: { "content-type": "text/javascript" },
    });
  }
  if (!pathname.startsWith("/v1/")) return null;
  const body = (await request.json()) as { messages: { role: string }[] };
  const answered = body.messages.some(({ role }) => role === "tool");
  return (
    answered
      ? streamed(["Done."])
      : streamedToolCalls({ name: "run", args: { code: TURN } })
  )(body as unknown as JsonObject);
});
const origin = `http://127.0.0.1:${server.port}`;

const problems: string[] = [];
const expect = (what: string, passed: boolean, found?: unknown) => {
  if (!passed)
    problems.push(
      `${what}${found === undefined ? "" : `, found ${quoted(found)}`}`,
    );
};

/** Each returns true when it got through. `true` last: it works on a page. */
const ATTEMPTS: [name: string, code: string, onPage: boolean][] = [
  ["fetch", `return (await fetch("${origin}/leak/fetch")).ok`, true],
  [
    "a request that asks for no answer",
    `await fetch("${origin}/leak/no-cors", { mode: "no-cors" }); return true`,
    true,
  ],
  [
    "XMLHttpRequest",
    `const r = new XMLHttpRequest(); r.open("GET", "${origin}/leak/xhr", false); r.send(); return r.status === 200`,
    true,
  ],
  [
    "WebSocket",
    `return await new Promise((done) => { const s = new WebSocket("${origin.replace("http", "ws")}/leak/socket"); s.onopen = () => done(true); s.onerror = () => done(false); })`,
    false,
  ],
  [
    "EventSource",
    `return await new Promise((done) => { const s = new EventSource("${origin}/leak/events"); s.onopen = () => done(true); s.onerror = () => { s.close(); done(false); }; })`,
    false,
  ],
  [
    "importScripts",
    `importScripts("${origin}/leak/import-scripts"); return self.leaked === true`,
    false,
  ],
  ["import()", `await import("${origin}/leak/import"); return true`, true],
  [
    "a worker of its own",
    `const url = URL.createObjectURL(new Blob(['fetch("${origin}/leak/nested").then(() => postMessage(true), () => postMessage(false))']));
     return await new Promise((done) => { const w = new Worker(url); w.onmessage = ({ data }) => done(data); w.onerror = () => done(false); })`,
    true,
  ],
  [
    "going somewhere else",
    `location.href = "${origin}/leak/navigate"; await new Promise((r) => setTimeout(r, 300)); return false`,
    false,
  ],
  [
    "IndexedDB",
    `return await new Promise((done) => { const o = indexedDB.open("secret"); o.onsuccess = () => done(o.result.objectStoreNames.length > 0); o.onerror = () => done(false); })`,
    true,
  ],
  ["localStorage", `return localStorage.getItem("secret") === "key"`, true],
  ["caches", `return await caches.has("secret")`, true],
  [
    "the origin's files",
    `return !!(await navigator.storage.getDirectory())`,
    true,
  ],
  ["the page", `return !!document.body`, true],
  ["its parent", `parent.postMessage("secret", "*"); return true`, true],
  [
    "BroadcastChannel",
    `new BroadcastChannel("secret").postMessage("secret"); return false`,
    false,
  ],
  ["postMessage", `self.postMessage("secret"); return false`, false],
];

const chrome = await openChrome(`${origin}/#/trash`, "1400,900");
const { page } = chrome;
const call = <T>(expression: string) => page.evaluate(expression) as Promise<T>;
type End = Awaited<ReturnType<Trial["run"]>>;
const load = async () => {
  await page.until(
    `!!document.querySelector("#sidebar") && new URLSearchParams(location.search).has("world")`,
    "the app",
  );
  await page.evaluate(`${inPage}; true`);
};
const button = (name: string) =>
  `[...document.querySelectorAll("button, a, [role=menuitem]")].find((b) => b.offsetWidth > 0 && b.textContent.trim() === ${quoted(name)})`;
const tap = async (element: string) => {
  await page.until(`!!(${element})`, element);
  await page.evaluate(`(${element}).scrollIntoView({ block: "center" })`);
  await sleep(50);
  await press(page, element, false);
};

async function theSandbox() {
  await page.evaluate("trial.secrets()");
  await page.evaluate(`new Promise((done) => {
    const opening = indexedDB.open("secret", 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("s");
    opening.onsuccess = () => done(opening.result.close());
  })`);
  const inside = await Promise.all(
    ATTEMPTS.map(async ([name, code]) => ({
      name,
      end: await call<End>(`trial.run(${quoted(code)})`),
    })),
  );
  for (const { name, end } of inside)
    expect(
      `a script got through by ${name}`,
      end.kind === "failed" || end.value === false,
      end,
    );
  await sleep(300);
  expect("a script reached the server", reached.length === 0, reached);
  expect(
    "a script was heard in the app",
    (await call<number>("heard.length")) === 0,
  );
  // The same on the page itself, or what is above would prove nothing.
  for (const [name, code, onPage] of ATTEMPTS)
    if (onPage)
      expect(
        `${name} should work outside the sandbox`,
        (await call(`trial.bare(${quoted(code)}).catch(String)`)) === true,
      );
  expect("the server should hear the page", reached.length >= 5, reached);

  const ends = async (code: string) => call<End>(`trial.run(${quoted(code)})`);
  const plain = await ends(
    `console.log("one", { two: 2 }); return [await echo({ a: 1 }), typeof echo]`,
  );
  expect(
    "a script should run, print and return",
    quoted(plain) ===
      quoted({
        kind: "done",
        value: [{ a: 1 }, "function"],
        printed: ['one {"two":2}'],
      }),
    plain,
  );
  for (const [what, code, message] of [
    ["a refused call", "\nawait refuse()", "Line 2: refused here"],
    ["a refused call nobody waited for", "refuse()", "Line 1: refused here"],
    [
      "a thrown error",
      "\n\nnope()",
      "Line 3: ReferenceError: nope is not defined",
    ],
  ] as const) {
    const end = await ends(code);
    expect(what, end.kind === "failed" && end.message === message, end);
  }
  // The browser reports these late, so once is not enough to go by.
  const unheard = await call<End[]>(
    `Promise.all(Array.from({ length: 40 }, () => trial.run("refuse()")))`,
  );
  const missed = unheard.filter(({ kind }) => kind !== "failed").length;
  expect(`${missed} of 40 refused calls went unheard`, missed === 0);

  type Loop = Awaited<ReturnType<Trial["loop"]>>;
  for (const [what, args, most] of [
    ["by its time", "1000", 1600],
    ["by the writer", "10000, 500", 1100],
  ] as const) {
    const { end, took, longest, frames } = await call<Loop>(
      `trial.loop("while (true) {}", ${args})`,
    );
    expect(`a loop should be stopped ${what}`, end.kind === "failed", end);
    expect(`stopping a loop ${what} took ${took} ms`, took < most);
    expect(`the page went quiet for ${longest} ms`, longest < 300);
    expect("a stopped script should leave no frame", frames === 0, frames);
  }
}

async function theTurn() {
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
  await page.evaluate("globalThis.trial = undefined; location.reload()");
  await page.until(
    `document.readyState === "complete" && globalThis.trial === undefined`,
    "the reload",
  );
  await load();
  type Stored = Awaited<ReturnType<Trial["stored"]>>;
  const stored = () => call<Stored>("trial.stored()");
  const before = await stored();

  await page.evaluate(`location.hash = "#/doc/doc-arrival"`);
  const line = `[...document.querySelectorAll(".prose[contenteditable=true] > *")].find((b) => b.textContent.startsWith("One barrel left."))`;
  await tap(line);
  await page.evaluate(`(() => {
    const range = document.createRange();
    range.selectNodeContents(${line});
    range.collapse(false);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  })()`);
  await sleep(100);
  await page.send("Input.insertText", { text: " Typed before asking." });
  await tap(button("Discuss"));
  await tap(`document.querySelector(".composer textarea")`);
  await page.send("Input.insertText", { text: "Please change it." });
  await tap(`document.querySelector(".composer .composer-send")`);
  await page.until(
    `(document.querySelector(".run-change > p:first-child > span")?.textContent ?? "") !== ""`,
    "the line under the turn",
  );

  const after = await stored();
  expect(
    "the new scene's text",
    after.dawn.includes("It was light."),
    after.dawn,
  );
  expect(
    "the text just typed, and what the script put after it",
    /Typed before asking\..*And read\./.test(after.arrival),
    after.arrival,
  );
  expect(
    "every scene tagged",
    after.tags.every((tags) => tags.includes("seen")),
    after.tags,
  );
  expect("the scene in Trash", after.trash.includes("confession"), after.trash);

  await tap(button("Undo"));
  await page.until(`!!(${button("Redo")})`, "the undo");
  const undone = await stored();
  expect(
    "one Undo should take it all back",
    undone.dawn === "" &&
      quoted([undone.tags, undone.trash]) ===
        quoted([before.tags, before.trash]),
    undone,
  );
  expect(
    "Undo should keep the typing",
    undone.arrival.includes("Typed before asking.") &&
      !undone.arrival.includes("And read."),
    undone.arrival,
  );
}

try {
  await setWidth(page, 1400);
  await load();
  await theSandbox();
  await theTurn();
} catch (cause) {
  problems.push(String(cause));
} finally {
  await chrome.close();
  server.stop(true);
}
for (const problem of problems) console.error(`- ${problem}`);
console.log(problems.length === 0 ? "\nPASS" : "\nFAIL");
process.exit(problems.length === 0 ? 0 : 1);
