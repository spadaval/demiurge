/**
 * Tries this build and another one on the same synced world: two headless
 * Chromes over the Worker's real code, one with the app built here, one with
 * a build from another commit. People update their devices one at a time, so
 * each build has to live with what the other sends. It guards that both go on
 * syncing, that a discussion either began is read whole and gone on with on
 * the other, that Request shows what was sent or says why it can't, that a
 * turn left unfinished on one does the other no harm, and that messages which
 * say what they are about stop neither, answered or not.
 *
 * To build the other commit, copy its `app/` somewhere (`git archive <commit>
 * app | tar -x -C <folder>`), and run `bun install` and `bunx vite build`
 * there. Then run `bun run build` here, and
 * `bun scripts/sync-builds-trial.ts <folder>/app/dist [screenshots]`.
 */
import { fileURLToPath } from "node:url";
import { streamed, streamedToolCalls } from "../src/agent/stub-llm";
import { openChrome, press, saveShot, setWidth, sleep } from "./chrome";
import {
  type Device,
  driver,
  held,
  MODELS,
  named,
  SHOWN,
  serveDevice,
  status,
  stubModel,
  syncServer,
} from "./sync-devices";

const quoted = JSON.stringify;
const [folder, shots] = process.argv.slice(2);
if (!folder) throw new Error("name the folder with the other build's dist/");

const built = await Bun.build({
  entrypoints: [
    fileURLToPath(new URL("sync-builds-trial-page.ts", import.meta.url)),
  ],
  target: "browser",
  format: "iife",
});
const inPage = await built.outputs[0]?.text();

const { answer } = syncServer();
const model = stubModel();
const servers = [
  serveDevice([answer, model.answer]),
  serveDevice([answer], folder),
];
const [ours, theirs] = servers.map(({ port }) => `http://127.0.0.1:${port}`);
const chromes: Awaited<ReturnType<typeof openChrome>>[] = [];
const device = async (url: string) => {
  const chrome = await openChrome(url, "1400,900");
  chromes.push(chrome);
  await setWidth(chrome.page, 1400);
  return driver(chrome.page);
};
const shot = ({ page }: Device, name: string) =>
  saveShot(page, shots, `builds-${name}`);
const expect = (passed: boolean, problem: string) => {
  if (!passed) throw new Error(problem);
};
/** What the model was told last includes all of these. */
const told = (words: readonly string[], where: string) => {
  for (const each of words)
    expect(
      model.asked.at(-1)?.includes(each) ?? false,
      `the model wasn't told “${each}” ${where}`,
    );
};
const PAGE = `(document.querySelector(".co-author, .topic-page")?.innerText ?? "")`;

try {
  const now = await device(`${ours}/?worlds`);
  await now.create(ours ?? "", "Lighthouse");
  await now.page.evaluate(`${inPage}; trial.seed()`);
  await now.page.evaluate(
    `localStorage.setItem(${MODELS}, ${quoted(
      quoted({
        name: "trial",
        label: "Trial models",
        kind: "generic",
        baseUrl: `${ours}/v1`,
        model: "fake",
        sampler: {},
      }),
    )}); true`,
  );
  await now.reload();
  await now.settings();
  await now.tap("Turn on sync");
  await now.page.until(status("Synced"), "the first upload");

  const other = await device(`${theirs}/?worlds`);
  const row = `document.querySelector(".world-open")`;
  await other.page.until(`!!${row}`, "the world in the other build");
  await press(other.page, row, false);
  await other.app();
  await other.page.until(status("Synced"), "the other build's sync");
  const names = new Map<Device, string>([
    [now, "this build"],
    [other, "the other build"],
  ]);
  /** Asks in the open discussion, and reads the whole of it on both. */
  const exchange = async (
    on: Device,
    against: Device,
    said: string[],
    question: string,
    reply: string,
  ) => {
    model.next(reply);
    await on.say(question);
    const before = [...said];
    said.push(question, reply);
    await on.reads(said, `“${question}” in ${names.get(on)}`);
    told(before, `in ${names.get(on)}`);
    await on.nudge();
    await against.reads(said, `“${question}” in ${names.get(against)}`);
  };

  // Begun by the other build, with a session kept its way.
  model.next(
    streamedToolCalls({ name: "search", args: { query: "lamp" } }),
    "Mara keeps the lamp.",
  );
  await other.go("#/talk?about=world");
  await other.say("Who keeps the lamp?");
  const first = ["Who keeps the lamp?", "Mara keeps the lamp."];
  await other.reads(first, "the other build's question");
  await other.nudge();
  await now.openDiscussion("Who keeps the lamp?");
  await now.reads(first, "the other build's discussion");
  const old = await now.request("the other build's request here");
  expect(
    /Tool calls 1.*search/s.test(old),
    `this build shows of the other's request: ${old}`,
  );
  await exchange(now, other, first, "Why?", "Nobody else would.");
  const unseen = await other.request("this build's request there");
  console.log(`The other build says of this build's request: “${unseen}”`);
  expect(
    /newer Demiurge|System prompt/.test(unseen),
    "the other build doesn't say why it can't show the request",
  );
  await shot(other, "request");
  await exchange(other, now, first, "For how long?", "Thirty years.");
  await exchange(now, other, first, "And after?", "Ivo puts it out.");

  // Begun by this build.
  model.next(
    streamedToolCalls({ name: "search", args: { query: "guild" } }),
    "The guild wants it dark.",
  );
  await now.go("#/talk?about=world");
  await now.say("Who wants it dark?");
  const second = ["Who wants it dark?", "The guild wants it dark."];
  await now.reads(second, "this build's question");
  await now.nudge();
  await other.openDiscussion("Who wants it dark?");
  await other.reads(second, "this build's discussion in the other");
  await exchange(other, now, second, "What for?", "For the wrecks.");

  /** Writes in the other build's scene, and waits for it here. */
  const writes = async (text: string, when: string) => {
    await other.scene();
    await other.caret(0);
    await other.type(` ${text}`);
    await sleep(1500);
    await now.scene();
    const arrived = `${SHOWN}.includes(${quoted(text)})`;
    for (let i = 0; ; i++) {
      await Promise.all([other.nudge(), now.nudge()]);
      await sleep(500);
      if (
        (await other.page.evaluate(status("Synced"))) &&
        (await now.page.evaluate(arrived))
      )
        return;
      expect(i < 20, `what the other build wrote ${when} didn't arrive`);
    }
  };

  // One discussion about the world, with messages about a chapter and about
  // words from the Scratchpad.
  const PAGES = "What is the story about?";
  const third: string[] = [];
  const kinds: (string | null)[] = [];
  /** What the model has to be told of each subject. */
  const CHAPTER = ["# Context: chapter:", "Ivo rows in at dusk."];
  const say = async (
    text: string,
    reply: string | null,
    about?: "chapter" | "scratchpad",
    excerpt?: string,
  ) => {
    if (reply !== null) model.next(reply);
    const message = { topic: "pages", text, about, excerpt };
    const ended = await now.page.evaluate(
      `${inPage}; trial.say(${quoted(`${ours}/v1`)}, ${quoted(message)})`,
    );
    expect(
      ended === (reply === null ? "stopped" : "done"),
      `“${text}” in this build ended with: ${ended}`,
    );
    third.push(text, ...(reply === null ? [] : [reply]));
    kinds.push(about ?? null, ...(reply === null ? [] : [null]));
    if (about === "chapter") told(CHAPTER, `about “${text}” here`);
    if (excerpt) told([excerpt], `about “${text}” here`);
    // The page hasn't seen it, and syncs what is stored.
    await now.reload();
    await now.nudge();
  };
  await say(PAGES, "A lamp.");
  await say("And this chapter?", "An arrival.", "chapter");
  await say("Does this idea fit?", "Barely.", "scratchpad", "The lamp lies.");
  await other.openDiscussion(PAGES);
  await other.reads(third, "messages about pages in the other build");
  await shot(other, "pages");
  await writes("Written after those.", "after messages about pages");
  for (const each of [other, now]) await each.openDiscussion(PAGES);
  await exchange(other, now, third, "Which idea?", "The lying lamp.");
  kinds.push(null, null);

  // The same with the last turn stopped: the other build shows it, goes on
  // syncing, and gives the model that page when it tries again.
  const stops = [
    ["Is it too short?", "chapter", undefined, CHAPTER],
    ["And this one?", "scratchpad", "The light lies.", ["The light lies."]],
  ] as const;
  for (const [text, about, excerpt, words] of stops) {
    const where = `a stopped message about the ${about}`;
    await say(text, null, about, excerpt);
    await other.openDiscussion(PAGES);
    await other.reads(third, where);
    await writes(`Written during ${third.length}.`, `during ${where}`);
    for (const each of [other, now]) await each.openDiscussion(PAGES);
    await shot(other, `pages-stopped-${about}`);
    model.next("It is fine.");
    await other.tap("Try again");
    third.push("It is fine.");
    kinds.push(null);
    await other.reads(third, `${where}, answered in the other build`);
    told([...words, text], `of ${where} in the other build`);
    await other.nudge();
    await now.reads(third, `${where}, answered by the other build`);
  }
  // This build's box names the page that is open, which is the scene.
  await exchange(now, other, third, "So it stays?", "It stays.");
  kinds.push("scene", null);
  const kept = await now.page.evaluate(`${inPage}; trial.abouts("pages")`);
  expect(
    quoted(kept) === quoted(kinds),
    `the messages are about ${quoted(kept)}, not ${quoted(kinds)}`,
  );

  // While a turn is unfinished here, added to, the other build syncs.
  for (const each of [other, now])
    await each.openDiscussion("Who wants it dark?");
  const waits = held(
    streamedToolCalls({ name: "search", args: { query: "Ivo" } }),
  );
  const more = held(streamed(["Ivo, and the harbour master."]));
  model.next(waits.reply, more.reply);
  await now.say("Who is paid?");
  await waits.asked;
  await now.say("Name the officials too.", "Add");
  second.push("Who is paid?", "Name the officials too.");
  await now.nudge();
  await other.reads(second, "the unfinished turn in the other build");
  await other.page.until(status("Synced"), "the other build to stay synced");
  console.log(
    `The other build shows of the unfinished turn: ${quoted(
      await other.page.evaluate(`${PAGE}.split("\\n").slice(-12)`),
    )}`,
  );
  await shot(other, "unfinished");
  waits.release();
  await more.asked;
  told(["Name the officials too."], "during its turn");
  await now.nudge();
  // Writing in the other build goes both ways meanwhile.
  await other.scene();
  await other.caret(0);
  await other.type(" Written during a turn.");
  await sleep(1500);
  for (let i = 0; ; i++) {
    await Promise.all([other.nudge(), now.nudge()]);
    await sleep(500);
    if (await other.page.evaluate(status("Synced"))) break;
    expect(i < 20, "the other build stopped syncing during a turn");
  }
  more.release();
  second.push("Ivo, and the harbour master.");
  await now.reads(second, "the answer to both messages");
  await now.scene();
  const written = `${SHOWN}.includes("Written during a turn.")`;
  for (let i = 0; !(await now.page.evaluate(written)); i++) {
    expect(i < 20, "what the other build wrote during a turn didn't arrive");
    await Promise.all([other.nudge(), now.nudge()]);
    await sleep(500);
  }
  await now.nudge();
  await other.openDiscussion("Who wants it dark?");
  await other.reads(second, "the finished turn in the other build");
  await now.openDiscussion("Who wants it dark?");
  await exchange(other, now, second, "Is that all?", "And the pilot.");

  // The other build's own unfinished turn, whose page is closed on it.
  const lost = held(streamed(["Never said."]));
  model.next(lost.reply);
  await other.say("Does Mara know?");
  await lost.asked;
  await other.nudge();
  second.push("Does Mara know?");
  await now.reads(second, "the other build's unfinished turn");
  await shot(now, "theirs-unfinished");
  await chromes[1]?.close();
  lost.release();
  model.next("She guesses.");
  await now.tap("Try again");
  second.push("She guesses.");
  await now.reads(second, "the other build's turn, finished here");
  expect(
    (await now.page.evaluate(`!(${named("Try again")})`)) === true,
    "the finished turn still offers to try again",
  );
  console.log(
    "Both builds kept one world the same: discussions begun on each were read and gone on with on the other, also while a turn was unfinished, and with messages about a chapter and the Scratchpad.",
  );
} catch (cause) {
  for (const [index, { page }] of chromes.entries())
    await Promise.race([
      saveShot(page, shots, `builds-failed-${index}`),
      sleep(3000),
    ]);
  throw cause;
} finally {
  await Promise.all(chromes.map(({ close }) => close()));
  await Promise.all(servers.map((server) => server.stop(true)));
}
