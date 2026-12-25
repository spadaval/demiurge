/**
 * Tries sync in the built app with two devices: two headless Chromes, each
 * with a profile of its own, at 1,400 pixels, over the Worker's real code and
 * SQL (`src/worker/testing.ts`), which this script starts and stops. It
 * guards what the tests can't see without real pages: a world made and turned
 * on in one browser is opened from the chooser of the other, one that isn't
 * open is turned on from its row, the models set up on one are there on the
 * other, writing goes both ways under open editors, a clash is listed and
 * settled, a request sent to a model on one can be opened on the other, and a
 * discussion begun on one is read whole on the other and goes on there.
 *
 * Run `bun run build` first, then `bun run check:sync`. With a folder as its
 * argument it saves screenshots there.
 */
import { fileURLToPath } from "node:url";
import { streamedToolCalls } from "../src/agent/stub-llm";
import {
  openChrome,
  type Page,
  press,
  saveShot,
  setWidth,
  sleep,
} from "./chrome";
import {
  BODY,
  driver,
  MODELS,
  named,
  SHOWN,
  serveDevice,
  status,
  stubModel,
  syncServer,
} from "./sync-devices";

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
const { bucket, answer } = syncServer();
const model = stubModel();
let signedOut = false;
const server = serveDevice([
  async (request) =>
    signedOut && new URL(request.url).pathname.startsWith("/api/")
      ? new Response("", { status: 401 })
      : null,
  answer,
  model.answer,
]);
const origin = `http://127.0.0.1:${server.port}`;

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
  for (const name of [CLOSED, WORLD]) await laptop.create(origin, name);
  await laptop.page.evaluate(`${inPage}; trial.seed().then(trial.ask)`);
  await laptop.page.evaluate(
    `localStorage.setItem(${MODELS}, ${quoted(
      quoted({
        name: "trial",
        label: "Trial models",
        kind: "generic",
        baseUrl: `${origin}/v1`,
        apiKey: "sk-test-123",
        model: "fake",
        sampler: {},
      }),
    )}); true`,
  );
  await laptop.reload();
  if (await laptop.page.evaluate(`!!document.querySelector("[data-sync]")`))
    throw new Error("a world that doesn't sync shows a status");

  const notice = `!!document.querySelector(".storage-notice")`;
  const warned = await laptop.page.evaluate(notice);

  signedOut = true;
  await laptop.settings();
  await laptop.page.until(`!!(${named("Sign in")})`, "the way in");
  await shot(laptop.page, "signed-out");
  signedOut = false;
  await laptop.reload();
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
  const nudge = () => Promise.all([laptop.nudge(), phone.nudge()]);

  // A conversation begun on one is read whole on the other, and goes on there.
  model.next(
    streamedToolCalls({ name: "search", args: { query: "lamp" } }),
    "Mara keeps the lamp. Ivo wants it dark.",
  );
  await laptop.go("#/talk?about=world");
  await laptop.say("Who keeps the lamp?");
  const said = [
    "Who keeps the lamp?",
    "Mara keeps the lamp. Ivo wants it dark.",
  ];
  await laptop.reads(said, "the laptop's question");
  await laptop.nudge();
  await phone.openDiscussion("Who keeps the lamp?");
  await phone.reads(said, "the laptop's discussion on the phone");
  const sent = await phone.request("the laptop's discussion on the phone");
  // The page shows the messages; Request has the prompt, context and calls.
  if (!sent.includes("System prompt") || !/Tool calls 1.*search/s.test(sent))
    throw new Error(`the phone shows this of the laptop's request: ${sent}`);
  await shot(phone.page, "discussion");
  model.next("Because the guild pays him to.");
  await phone.say("Why does Ivo?");
  said.push("Why does Ivo?", "Because the guild pays him to.");
  await phone.reads(said, "the phone's question");
  for (const words of said.slice(0, 3))
    if (!model.asked.at(-1)?.includes(words))
      throw new Error(`the model wasn't told “${words}” on the phone`);
  await phone.nudge();
  await laptop.reads(said, "the phone's answer on the laptop");
  const theirs = await laptop.request("the phone's answer on the laptop");
  if (!theirs.includes("System prompt") || !theirs.includes("Tool calls 0"))
    throw new Error(`the laptop shows this of the phone's request: ${theirs}`);
  model.next("Mara would be the first to know.");
  await laptop.say("Who finds out?");
  said.push("Who finds out?", "Mara would be the first to know.");
  await laptop.reads(said, "the laptop's second question");
  for (const words of said.slice(0, 5))
    if (!model.asked.at(-1)?.includes(words))
      throw new Error(`the model wasn't told “${words}” on the laptop`);
  await laptop.nudge();
  await phone.reads(said, "the laptop's second answer on the phone");
  await shot(phone.page, "discussion-whole");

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
    "Two browsers kept one world the same: opened, written on both, a request sent on one shown on the other, a discussion gone on with on each, a clash settled, undone and settled, and turned off.",
  );
} catch (cause) {
  for (const [index, { page }] of chromes.entries())
    await shot(page, `failed-${index}`);
  throw cause;
} finally {
  await Promise.all(chromes.map(({ close }) => close()));
  await server.stop(true);
}
