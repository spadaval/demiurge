/**
 * What the trials of sync in the built app share: a device to press and type
 * on, the server both devices use, and a stub model that both can reach.
 */
import { type Reply, streamed } from "../src/agent/stub-llm";
import type { JsonObject } from "../src/llm/types";
import { inProcessWorker, memoryBucket } from "../src/worker/testing";
import { type Page, press, serveApp, sleep } from "./chrome";

const quoted = JSON.stringify;

export const PROSE = ".prose[contenteditable=true]";
export const SHOWN = `(document.querySelector(${quoted(PROSE)})?.textContent ?? "")`;
export const BODY = `(document.querySelector(".settings-section[data-section=worlds]")?.textContent ?? "")`;
/**
 * What an open conversation says, message by message. A build from before the
 * co-author's sidebar has it on a page of its own, and sync-builds-trial.ts
 * drives one of those too: hence the second selector here and below.
 */
export const TURNS = `[...document.querySelectorAll(".co-author .turns > li > :is(p:not([class]), .said), .topic-page .turns .turn-body")].map((e) => e.innerText.trim())`;
export const named = (name: string) =>
  `[...document.querySelectorAll("button, a")].find((b) => b.offsetWidth > 0 && (b.textContent.trim() === ${quoted(name)} || (b.getAttribute("aria-label") ?? "").startsWith(${quoted(name)})))`;
/** Where the open world's model settings are in the browser. */
export const MODELS = `"worldcrafter:" + new URLSearchParams(location.search).get("world") + ":backend-profile"`;
export const status = (title: string) =>
  `(document.querySelector("[data-sync]")?.getAttribute("aria-label") ?? "").startsWith(${quoted(`Sync: ${title}`)})`;

/** The Worker over a bucket in memory, which every device's origin reaches. */
export function syncServer() {
  const bucket = memoryBucket();
  const worker = inProcessWorker(undefined, { bucket });
  const answer = async (request: Request) =>
    new URL(request.url).pathname.startsWith("/api/")
      ? worker.fetch(request.url, {
          method: request.method,
          headers: request.headers,
          ...(request.method === "GET"
            ? {}
            : { body: await request.arrayBuffer() }),
        })
      : null;
  return { bucket, answer };
}

/** An answer that waits until `release` is called. `asked` resolves before. */
export function held(reply: Reply) {
  const asked = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  return {
    asked: asked.promise,
    release: () => released.resolve(),
    reply: (async (body) => {
      asked.resolve();
      await released.promise;
      return reply(body);
    }) satisfies Reply,
  };
}

/** What lets a page on another device's origin ask the model. */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "*",
};

/** A model that says what is queued, and keeps what it was asked. */
export function stubModel() {
  const replies: Reply[] = [];
  const asked: string[] = [];
  const answer = async (request: Request) => {
    if (!new URL(request.url).pathname.startsWith("/v1/")) return null;
    if (request.method === "OPTIONS")
      return new Response(null, { status: 204, headers: CORS });
    const body = (await request.json()) as JsonObject;
    asked.push(quoted(body));
    const response =
      (await replies.shift()?.(body)) ??
      new Response("nothing to say", { status: 500 });
    for (const [name, value] of Object.entries(CORS))
      response.headers.set(name, value);
    return response;
  };
  return {
    answer,
    asked,
    next: (...more: (Reply | string)[]) => {
      replies.push(
        ...more.map((each) =>
          typeof each === "string" ? streamed([each]) : each,
        ),
      );
    },
  };
}

/** Serves a build with the server and the model behind it. */
export const serveDevice = (
  answers: readonly ((request: Request) => Promise<Response | null>)[],
  folder?: string,
) =>
  serveApp(async (request) => {
    for (const answer of answers) {
      const response = await answer(request);
      if (response) return response;
    }
    return null;
  }, folder);

export type Device = ReturnType<typeof driver>;

export function driver(page: Page) {
  const tap = async (name: string) => {
    await page.until(`!!(${named(name)})`, `the button “${name}”`);
    await page.evaluate(
      `(${named(name)}).scrollIntoView({ block: "center" }); true`,
    );
    await press(page, named(name), false);
  };
  const go = (hash: string) =>
    page.evaluate(`location.hash = ${quoted(hash)}; true`);
  const type = (text: string) => page.send("Input.insertText", { text });
  /** The caret at the end of a paragraph of the open scene. */
  const caret = async (paragraph: number) => {
    await page.evaluate(`(() => {
      const prose = document.querySelector(${quoted(PROSE)});
      prose.focus();
      const walk = document.createTreeWalker(prose.children[${paragraph}], NodeFilter.SHOW_TEXT);
      let last = null;
      while (walk.nextNode()) last = walk.currentNode;
      getSelection().collapse(last, last.length);
      return true;
    })()`);
    await sleep(100);
  };
  const app = () =>
    page.until(
      `!!document.querySelector("#sidebar") && new URLSearchParams(location.search).has("world")`,
      "the app",
    );
  const settings = async () => {
    await go("#/settings?section=worlds");
    await page.until(`${BODY} !== ""`, "Settings, Worlds");
  };
  const scene = async () => {
    await go("#/doc/doc-arrival");
    await page.until(`${SHOWN}.length > 0`, "the scene");
  };
  /** Makes a world in the chooser and opens it. */
  const create = async (origin: string, name: string) => {
    await page.evaluate(
      `if (new URLSearchParams(location.search).has("world")) location.href = ${quoted(`${origin}/?worlds`)}; true`,
    );
    await page.until(
      `!!document.querySelector(".world-create input")`,
      "the world chooser",
    );
    await page.evaluate(
      `document.querySelector(".world-create input").focus(); true`,
    );
    await type(name);
    await tap("Create");
    await app();
  };
  const reload = async () => {
    await page.evaluate("location.reload(); true");
    await sleep(500);
    await app();
  };
  /** Syncs now: the minute between syncs is too long to wait for here. */
  const nudge = () =>
    page.evaluate(`window.dispatchEvent(new Event("online")); true`);
  /** Writes in the composer of the page that is open, and sends it. */
  const say = async (text: string, button = "Send") => {
    const field = `document.querySelector(".composer-text")`;
    await page.until(`!!${field} && !${field}.readOnly`, "the composer");
    await page.evaluate(`${field}.focus(); true`);
    await type(text);
    await tap(button);
  };
  /** Opens a discussion from the list, once a sync has brought it. */
  const openDiscussion = async (title: string) => {
    await go("#/topics");
    const row = `[...document.querySelectorAll(".conversation-title, .topic-row-title")].find((e) => e.textContent.trim() === ${quoted(title)})`;
    for (let i = 0; !(await page.evaluate(`!!(${row})`)); i++) {
      if (i > 40) throw new Error(`“${title}” isn't listed`);
      if (i % 4 === 0) await nudge();
      await sleep(250);
    }
    // The open conversation may be another one.
    await page.evaluate(`${row}.scrollIntoView({ block: "center" }); true`);
    await press(page, row, false);
  };
  /** Waits until the open discussion shows these messages, syncing meanwhile. */
  const reads = async (expected: readonly string[], what: string) => {
    let found: unknown;
    for (let i = 0; i < 40; i++) {
      found = await page.evaluate(TURNS);
      if (quoted(found) === quoted(expected)) return;
      await sleep(250);
      if (i % 4 === 3) await nudge();
    }
    throw new Error(`${what}: the discussion shows ${quoted(found)}`);
  };
  /** What the last answer's Request says, once it is there. */
  const request = async (what: string): Promise<string> => {
    const buttons = `[...document.querySelectorAll(".turn-foot .text-action, .turn-model .turn-action")].filter((b) => ["What was sent", "Request"].includes(b.textContent.trim()))`;
    await page.until(`${buttons}.length > 0`, `${what}: Request`);
    await press(page, `${buttons}.at(-1)`, false);
    const slip = `(document.querySelector(".co-author-slip, .topic-slip")?.textContent ?? "")`;
    await page.until(
      `${slip} !== "" && !${slip}.includes("Fetching")`,
      `${what}: the request`,
    );
    const said = String(await page.evaluate(slip));
    await press(page, `document.querySelector(".request-slip-close")`, false);
    return said;
  };
  return {
    page,
    tap,
    go,
    type,
    caret,
    app,
    settings,
    scene,
    create,
    reload,
    nudge,
    say,
    openDiscussion,
    reads,
    request,
  };
}
