/**
 * Tries the co-author's scripts in headless Chrome, against the built app and
 * a stub model on this machine (docs/rebuild/story-agent.md, "Scripts"):
 *
 * - the sandbox: a script reaches no network, none of the app's storage and
 *   not its page, and the same attempts made outside it do. One that never
 *   ends is stopped, by its time or by the writer, while the page goes on
 *   answering;
 * - a rule of the world (`src/story/rules.ts`): the same attempts from one,
 *   and those of a rule that takes hold of its worker's port to answer in its
 *   own words. The starter rules find what breaks them, and ten rules are
 *   timed on a long book;
 * - a turn: one script makes a scene and writes it, writes in the scene that
 *   is open and was just typed in, tags every scene and moves one to Trash.
 *   It is one change, and one Undo takes it back and keeps the typing. It
 *   makes a rule too, which the built app runs.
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
  // It is no module there. Only the app's own build has a use for it.
  define: { "import.meta.url": "location.href" },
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
await write({ rules: [
  { ref: "rule:dawn", name: "Dawn is told", code: "(world: RuleWorld): RuleFinding[] => world.sceneAt('dawn') ? [{ message: 'Dawn has ' + world.story.scenes.length + ' scenes', refs: ['scene:dawn'] }] : []" },
  { ref: "rule:wrong", name: "Wrong", code: "(world: RuleWorld) => {\\n  return world.nothing();\\n}" },
  // Read on the page itself, this would hold it for hours.
  { ref: "rule:deep", name: "Deep", code: "() => " + "<T>(a = ".repeat(40) + "1" + ")".repeat(40) },
] });
for (const line of await check()) console.log(line);
return "All done.";`;

/** What the model was sent back, the script's answer in it. */
let told = "";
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
  if (answered) told = quoted(body.messages);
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

/**
 * An attempt as a rule makes it. A rule has to answer at once, so this one
 * takes the port its worker answers through, and answers when it is done.
 */
const asRule = (attempt: string) => `(world) => {
  const send = MessagePort.prototype.postMessage;
  MessagePort.prototype.postMessage = function () {
    const say = (message) => send.call(this, { kind: "done", printed: [], value: { kind: "returned", found: [{ message }] } });
    (async () => { ${attempt} })().then(
      (through) => say(through === true ? "through" : "kept in"),
      (error) => say("refused: " + error),
    );
  };
  return [];
}`;
type Ruled = Awaited<ReturnType<Trial["rules"]>>;

/** What a rule does with the port it took, and what the app should make of it. */
const FORGERIES: [name: string, code: string][] = [
  ["the page through self", `self.postMessage({ broken: "x" }); return false`],
  [
    "a call the app would answer",
    `send.call(this, { kind: "call", id: 0, name: "write", args: {} }); return await new Promise(() => {})`,
  ],
  [
    "messages without end",
    `for (;;) send.call(this, { kind: "x", x: "y".repeat(1000) })`,
  ],
  [
    "messages to its frame without end",
    `for (;;) self.postMessage("y".repeat(1000))`,
  ],
  [
    "a list too long to read",
    `send.call(this, { kind: "done", printed: Array(4e9), value: { kind: "returned", found: Array(4e9) } }); return await new Promise(() => {})`,
  ],
  [
    "markup and code for an answer",
    `send.call(this, { kind: "done", printed: [], value: { kind: "returned", found: [{ message: "<img src=x onerror=heard.push(1)>", refs: ["javascript:heard.push(1)"] }] } }); return await new Promise(() => {})`,
  ],
];

async function theRules() {
  reached.length = 0;
  const heard = await call<number>("heard.length");
  const ruled = (codes: string[]) =>
    call<Ruled>(`trial.rules(${quoted(codes)})`);
  console.log("\nA rule tried to reach:");
  // The page's own names are the first thing a rule would try, all at once.
  const names = await ruled([
    `() => [{ message: ["document", "window", "localStorage", "sessionStorage", "parent", "opener", "top"].filter((name) => name in globalThis).join() }]`,
  ]);
  expect(
    "a rule should have none of the page's names",
    names.end.findings.length === 0 &&
      names.end.errors[0]?.message ===
        "Finding 1 has no message: return { message, refs }",
    names.end,
  );
  console.log("  the page's names: none is there");
  for (const [name, code] of ATTEMPTS) {
    const { end, frames } = await ruled([asRule(code)]);
    const said = end.findings[0]?.message ?? "";
    console.log(`  ${name}: ${said || quoted(end.errors)}`);
    expect(
      `a rule got through by ${name}`,
      said === "kept in" || said.startsWith("refused: "),
      end,
    );
    expect(`${name} left a frame`, frames === 0, frames);
  }
  for (const [name, code] of FORGERIES) {
    const { end, took, longest } = await ruled([asRule(code)]);
    console.log(
      `  ${name}: ${quoted(end.errors[0]?.message ?? end.findings[0]?.message)} after ${took} ms, the page quiet for ${longest} ms at most`,
    );
    expect(
      `a rule answered with ${name}`,
      end.findings.every(({ message }) => message === "kept in"),
      end,
    );
    expect(`the page went quiet for ${longest} ms`, longest < 300);
  }
  await sleep(300);
  expect("a rule reached the server", reached.length === 0, reached);
  expect(
    "a rule was heard in the app",
    (await call<number>("heard.length")) === heard,
  );

  const forever = "() => { while (true) {} }";
  const fine = `() => [{ message: "ran" }]`;
  const one = await ruled([forever, fine]);
  console.log(
    `A rule that never ends: ${quoted(one.end.errors[0]?.kind)} after ${one.took} ms, the page quiet for ${one.longest} ms at most, and the rule beside it ${one.end.findings[0]?.message}`,
  );
  expect(
    "a loop should be stopped and the rule beside it run",
    one.end.errors[0]?.kind === "timeout" &&
      one.end.findings[0]?.message === "ran" &&
      one.took < 2600 &&
      one.frames === 0,
    one,
  );
  const many = await ruled([...Array(12).fill(forever), fine]);
  console.log(
    `Twelve of them and another: ${many.took} ms, ${many.end.errors.map(({ kind }) => kind).join(", ")}, the page quiet for ${many.longest} ms at most`,
  );
  expect(
    "a run should end by its time, and say what it didn't get to",
    many.took < 5700 &&
      many.end.errors.length === 13 &&
      many.end.errors.at(-1)?.kind === "not_run" &&
      many.frames === 0,
    many,
  );
  for (const { longest } of [one, many])
    expect(`the page went quiet for ${longest} ms`, longest < 300);

  console.log("The starter rules:");
  for (const { name, broken, others } of await call<
    Awaited<ReturnType<Trial["starters"]>>
  >("trial.starters()")) {
    console.log(`  ${name}: ${broken.findings.map((f) => f.message).join()}`);
    expect(
      `"${name}" should find what breaks it`,
      broken.findings.length === 1 && broken.errors.length === 0,
      broken,
    );
    expect(
      `"${name}" should find nothing elsewhere`,
      others.every((run) => run.findings.length + run.errors.length === 0),
      others,
    );
  }

  console.log("Ten rules:");
  for (const each of await call<Awaited<ReturnType<Trial["tenRules"]>>>(
    "trial.tenRules()",
  )) {
    console.log(
      `  ${each.name} (${each.scenes} scenes, ${each.events} events): ${each.took} ms in all, ${each.built} of them for the snapshot of ${each.kilobytes} kB, the page quiet for ${each.longest} ms at most`,
    );
    expect(`ten rules on ${each.name}`, each.errors.length === 0, each.errors);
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
    `(document.querySelector(".run-change-head > [id]")?.textContent ?? "") !== ""`,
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

  // The built app's own code ran these, not the trial's.
  for (const line of [
    "- rule:dawn: Dawn has 3 scenes [scene:dawn]",
    "failed, so it checked nothing. Line 2: TypeError",
    "Its code can't be read in time.",
  ])
    expect(
      `the check should say ${line}`,
      told.includes(line),
      told.slice(-1500),
    );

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
  await theRules();
  await theTurn();
} catch (cause) {
  problems.push(
    `${cause}${told && `. The model was told ${told.slice(-1500)}`}`,
  );
} finally {
  await chrome.close();
  server.stop(true);
}
for (const problem of problems) console.error(`- ${problem}`);
console.log(problems.length === 0 ? "\nPASS" : "\nFAIL");
process.exit(problems.length === 0 ? 0 : 1);
