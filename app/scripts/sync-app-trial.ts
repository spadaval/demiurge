/**
 * Tries sync in the built app with two devices: two headless Chromes, each
 * with a profile of its own, at 1,400 pixels, over the Worker's real code and
 * SQL (`src/worker/testing.ts`), which this script starts and stops. It
 * guards what the tests can't see without real pages: a world made and turned
 * on in one browser is opened from the chooser of the other, one that isn't
 * open is turned on from its row, the models set up on one are there on the
 * other, writing goes both ways under open editors, a clash is listed and
 * settled, and a request sent to a model on one can be opened on the other.
 *
 * Run `bun run build` first, then `bun run check:sync`. With a folder as its
 * argument it saves screenshots there.
 */
import { fileURLToPath } from "node:url";
import { inProcessWorker, memoryBucket } from "../src/worker/testing";
import {
  openChrome,
  type Page,
  press,
  saveShot,
  serveApp,
  setWidth,
  sleep,
} from "./chrome";

const quoted = JSON.stringify;
const built = await Bun.build({
  entrypoints: [
    fileURLToPath(new URL("sync-app-trial-page.ts", import.meta.url)),
  ],
  target: "browser",
  format: "iife",
});
const inPage = await built.outputs[0]?.text();

const WORLD = "Lighthouse";
/** Never open while it is turned on. */
const CLOSED = "Harbor";
const PROSE = ".prose[contenteditable=true]";
const SHOWN = `(document.querySelector(${quoted(PROSE)})?.textContent ?? "")`;
const BODY = `(document.querySelector(".settings-section[data-section=worlds]")?.textContent ?? "")`;
const named = (name: string) =>
  `[...document.querySelectorAll("button, a")].find((b) => b.offsetWidth > 0 && (b.textContent.trim() === ${quoted(name)} || (b.getAttribute("aria-label") ?? "").startsWith(${quoted(name)})))`;
/** Where the open world's model settings are in the browser. */
const MODELS = `"worldcrafter:" + new URLSearchParams(location.search).get("world") + ":backend-profile"`;
const status = (title: string) =>
  `(document.querySelector("[data-sync]")?.getAttribute("aria-label") ?? "").startsWith(${quoted(`Sync: ${title}`)})`;

const bucket = memoryBucket();
const worker = inProcessWorker(undefined, { bucket });
let signedOut = false;
const server = serveApp(async (request) => {
  if (!new URL(request.url).pathname.startsWith("/api/")) return null;
  if (signedOut) return new Response("", { status: 401 });
  return worker.fetch(request.url, {
    method: request.method,
    headers: request.headers,
    ...(request.method === "GET" ? {} : { body: await request.arrayBuffer() }),
  });
});
const origin = `http://127.0.0.1:${server.port}`;

function driver(page: Page) {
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
  return { page, tap, go, type, caret, app, settings, scene };
}

const chromes: Awaited<ReturnType<typeof openChrome>>[] = [];
const device = async (url: string) => {
  const chrome = await openChrome(url, "1400,900");
  chromes.push(chrome);
  await setWidth(chrome.page, 1400);
  return driver(chrome.page);
};
/** Cuts both browsers off, or lets them back on, which tells the pages. */
const network = async (offline: boolean) => {
  for (const { page } of chromes) {
    await page.send("Network.enable", {});
    await page.send("Network.emulateNetworkConditions", {
      offline,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
  }
};
/** With the pointer off the controls, which it would show as pressed on. */
const shot = async (page: Page, name: string) => {
  await page.send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: 1,
    y: 1,
  });
  await sleep(200);
  await saveShot(page, process.argv[2], `sync-${name}`);
};

try {
  const laptop = await device(`${origin}/?worlds`);
  for (const name of [CLOSED, WORLD]) {
    await laptop.page.evaluate(
      `if (new URLSearchParams(location.search).has("world")) location.href = ${quoted(`${origin}/?worlds`)}; true`,
    );
    await laptop.page.until(
      `!!document.querySelector(".world-create input")`,
      "the world chooser",
    );
    await laptop.page.evaluate(
      `document.querySelector(".world-create input").focus(); true`,
    );
    await laptop.type(name);
    await laptop.tap("Create");
    await laptop.app();
  }
  await laptop.page.evaluate(`${inPage}; trial.seed().then(trial.ask)`);
  await laptop.page.evaluate(
    `localStorage.setItem(${MODELS}, ${quoted(
      quoted({
        name: "trial",
        label: "Trial models",
        kind: "generic",
        baseUrl: "http://127.0.0.1:9/v1",
        apiKey: "sk-test-123",
        model: "fake",
        sampler: {},
      }),
    )}); true`,
  );
  await laptop.page.evaluate("location.reload(); true");
  await sleep(500);
  await laptop.app();
  if (await laptop.page.evaluate(`!!document.querySelector("[data-sync]")`))
    throw new Error("a world that doesn't sync shows a status");

  const notice = `!!document.querySelector(".storage-notice")`;
  const warned = await laptop.page.evaluate(notice);

  signedOut = true;
  await laptop.settings();
  await laptop.page.until(`!!(${named("Sign in")})`, "the way in");
  await shot(laptop.page, "signed-out");
  signedOut = false;
  await laptop.page.evaluate("location.reload(); true");
  await sleep(500);
  await laptop.app();
  await laptop.settings();
  await laptop.page.until(`!!(${named("Turn on sync")})`, "the offer");
  await shot(laptop.page, "offer");
  await laptop.tap("Turn on sync");
  await laptop.page.until(status("Synced"), "the first upload");
  if (await laptop.page.evaluate(notice))
    throw new Error("a world on the server still warns about storage");
  await shot(laptop.page, "on");
  await laptop.tap(`Turn on sync: ${CLOSED}`);
  await laptop.page.until(
    `!!(${named(`Turn off sync: ${CLOSED}`)})`,
    "the closed world's upload",
  );
  await shot(laptop.page, "both-on");

  const phone = await device(`${origin}/?worlds`);
  await phone.page.until(
    `document.querySelectorAll(".world-open").length === 2`,
    "both worlds in one list",
  );
  const offered = `[...document.querySelectorAll(".world-open")].find((b) => b.textContent.startsWith(${quoted(WORLD)}))`;
  await phone.page.until(`!!(${offered})`, "the world in the chooser");
  await shot(phone.page, "chooser");
  await press(phone.page, offered, false);
  await phone.app();
  await phone.page.until(status("Synced"), "the phone's sync");
  await phone.page.until(
    `(localStorage.getItem(${MODELS}) ?? "").includes("sk-test-123")`,
    "the laptop's API key on the phone",
  );
  await phone.go("#/settings?section=models");
  await phone.page.until(
    `document.body.textContent.includes("Trial models")`,
    "the laptop's models in the phone's Settings",
  );
  await shot(phone.page, "models");
  await Promise.all([laptop.scene(), phone.scene()]);
  const same = async (what: string) => {
    for (let i = 0; i < 100; i++) {
      const [a, b] = [
        await laptop.page.evaluate(SHOWN),
        await phone.page.evaluate(SHOWN),
      ];
      if (a === b && a !== "") return;
      await sleep(100);
    }
    throw new Error(`the scenes differ after ${what}`);
  };
  await same("opening");
  for (let i = 0; bucket.held.size === 0; i++) {
    if (i > 50) throw new Error("the request didn't reach the bucket");
    await sleep(100);
  }
  if (!(await phone.page.evaluate(`${inPage}; trial.shown()`)))
    throw new Error("the phone can't show the laptop's request");

  // One way, then the other, while both have the scene open.
  await phone.caret(0);
  await phone.type(" Written on the phone.");
  await phone.page.until(
    `${SHOWN}.includes("Written on the phone.")`,
    "typing",
  );
  await sleep(1500);
  await laptop.caret(1);
  await laptop.type(" Typed on the laptop.");
  await phone.page.until(status("Synced"), "the phone's own sync");
  // The minute between syncs is too long to wait for here.
  const nudge = () =>
    Promise.all(
      [laptop, phone].map(({ page }) =>
        page.evaluate(`window.dispatchEvent(new Event("online")); true`),
      ),
    );
  const both = [" Written on the phone.", " Typed on the laptop."];
  for (let i = 0; ; i++) {
    await sleep(1000);
    await nudge();
    const shown = `${quoted(both)}.every((t) => ${SHOWN}.includes(t))`;
    if (
      (await laptop.page.evaluate(shown)) &&
      (await phone.page.evaluate(shown))
    )
      break;
    if (i > 15) throw new Error("writing did not go both ways");
  }
  await same("writing on both");

  // The same paragraph on both, while the server can't be reached.
  await network(true);
  for (const [each, words] of [
    [laptop, " The laptop's ending."],
    [phone, " The phone's ending."],
  ] as const) {
    await each.caret(0);
    await each.type(words);
  }
  await laptop.page.until(status("Offline"), "it to say it is offline");
  await shot(laptop.page, "offline");
  await network(false);
  await nudge();
  const listed = `/written in two places/.test(document.querySelector("[data-sync]")?.getAttribute("aria-label") ?? "")`;
  for (let i = 0; ; i++) {
    await sleep(700);
    await nudge();
    if (
      (await laptop.page.evaluate(listed)) &&
      (await phone.page.evaluate(listed))
    )
      break;
    if (i > 20) throw new Error("the clash was not listed on both");
  }
  await same("the clash");
  await laptop.settings();
  const endings = ["The laptop's ending.", "The phone's ending."];
  await laptop.page.until(
    `${quoted(endings)}.every((t) => ${BODY}.includes(t))`,
    "both texts",
  );
  await shot(laptop.page, "conflict");
  const before = await laptop.page.evaluate(SHOWN);
  await laptop.tap("Use this one");
  await laptop.page.until(`!!(${named("Undo")})`, "the settled conflict");
  await shot(laptop.page, "settled");
  if ((await laptop.page.evaluate(SHOWN)) === before)
    throw new Error("the other text did not go in");
  await laptop.tap("Undo");
  await laptop.page.until(`!!(${named("Use this one")})`, "the undone choice");
  if ((await laptop.page.evaluate(SHOWN)) !== before)
    throw new Error("undoing did not put the first text back");
  await laptop.tap("Use this one");
  await laptop.page.until(`!(${named("Use this one")})`, "it to be settled");
  for (let i = 0; await phone.page.evaluate(listed); i++) {
    if (i > 20) throw new Error("settling did not reach the phone");
    await sleep(700);
    await nudge();
  }
  await same("settling");

  await laptop.tap("Turn off sync");
  await laptop.page.until(`!!(${named("Turn on sync")})`, "it to be off");
  await shot(laptop.page, "off");
  await phone.settings();
  await phone.page.until(`!!(${named(`Open ${CLOSED}`)})`, "the other world");
  await shot(phone.page, "one-here");
  await phone.page.send("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
  });
  await sleep(300);
  if (
    await phone.page.evaluate(
      `document.documentElement.scrollWidth > innerWidth || [...document.querySelectorAll(".settings-section")].some((s) => s.scrollWidth > s.clientWidth)`,
    )
  )
    throw new Error("Settings scrolls sideways at 390 pixels");
  await shot(phone.page, "narrow");
  // Chosen from the list of worlds, one that isn't here opens in one step.
  await phone.tap(`Open ${CLOSED}`);
  await phone.page.until(
    `document.querySelector(".rail-world")?.textContent === ${quoted(CLOSED)}`,
    "the other world to open",
  );
  if (!warned)
    console.log(
      "This Chrome keeps storage, so the storage notice wasn't seen.",
    );
  console.log(
    "Two browsers kept one world the same: opened, written on both, a request sent on one shown on the other, a clash settled, undone and settled, and turned off.",
  );
} catch (cause) {
  for (const [index, { page }] of chromes.entries())
    await shot(page, `failed-${index}`);
  throw cause;
} finally {
  await Promise.all(chromes.map(({ close }) => close()));
  await server.stop(true);
}
