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
 * It ends where the two builds have to part. Builds up to 405ec020 cannot
 * read nested events, eras, count subjects or world state records. The
 * other build then has to ask for a reload and take nothing in, the server
 * has to keep what it holds, and the reload that brings this build has to
 * open the same world with everything in it. `--boundary` runs only that.
 *
 * To build the other commit, copy its `app/` somewhere (`git archive <commit>
 * app | tar -x -C <folder>`), and run `bun install` and `bunx vite build`
 * there. Then run `bun run build` here, and
 * `bun scripts/sync-builds-trial.ts <folder>/app/dist [screenshots]`.
 */
import { fileURLToPath } from "node:url";
import { streamed, streamedToolCalls } from "../src/agent/stub-llm";
import type { StoryCommand } from "../src/story/commands";
import { openChrome, press, saveShot, setWidth, sleep } from "./chrome";
import {
  BODY,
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
const args = process.argv.slice(2);
const boundaryOnly = args.includes("--boundary");
const [folder, shots] = args.filter((arg) => arg !== "--boundary");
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
/** Whether the other build's address serves this build, as after a release. */
let released = false;
const release = async (request: Request): Promise<Response | null> =>
  released ? fetch(`${ours}${new URL(request.url).pathname}`) : null;
const servers = [
  serveDevice([answer, model.answer]),
  serveDevice([answer, release], folder),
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

/** Makes the world in this build and turns sync on. */
async function begin() {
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
  return now;
}

/** Opens the server's world in a new browser at `url`. */
async function join(url = "", what = "") {
  const joined = await device(`${url}/?worlds`);
  const row = `document.querySelector(".world-open")`;
  await joined.page.until(`!!${row}`, `the world in ${what}`);
  await press(joined.page, row, false);
  await joined.app();
  await joined.page.until(status("Synced"), `the sync of ${what}`);
  return joined;
}

/** Everything both builds understand, both ways. */
async function interop(now: Device) {
  const other = await join(theirs, "the other build");
  const theirChrome = chromes.at(-1);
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
  // From the co-author's sidebar on, a message names the page that is open.
  const namesPage = await other.page.evaluate(
    `!!document.querySelector(".co-author")`,
  );
  kinds.push(namesPage === true ? "scene" : null, null);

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
  await theirChrome?.close();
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
}

/** The records and documents a device holds. This build's code reads both. */
const stored = async ({ page }: Device) =>
  String(await page.evaluate(`${inPage}; trial.stored()`));
/** What the server holds, as a new browser with this build takes it in. */
async function onServer() {
  const fresh = await join(ours, "a new browser");
  const held = await stored(fresh);
  await chromes.pop()?.close();
  return held;
}
/** Two devices, or a device and the server, hold the same. */
function same(one: string, other: string, problem: string) {
  if (one === other) return;
  const at = [...one].findIndex((letter, index) => letter !== other[index]);
  const near = (text: string) => text.slice(Math.max(at - 150, 0), at + 150);
  throw new Error(`${problem}:\n…${near(one)}…\nand\n…${near(other)}…`);
}
// Other kinds already have an "about" field. Check it only on counts.
function incompatibleRows(stored: string) {
  const [rows]: [{ kind: string; data: unknown }[]] = JSON.parse(stored);
  return rows.filter(
    ({ kind, data }) =>
      [
        "eraConfig",
        "relationship",
        "entityState",
        "etude",
        "etudeLink",
      ].includes(kind) ||
      (typeof data === "object" &&
        data !== null &&
        ((kind === "count" && "about" in data) ||
          (kind === "event" && "parentEventId" in data))),
  );
}
const untouched = (stored: string) => incompatibleRows(stored).length === 0;

/** Nudges `devices` until `done`. */
async function syncUntil(
  devices: readonly Device[],
  done: () => Promise<unknown>,
  what: string,
) {
  for (let i = 0; (await done()) !== true; i++) {
    expect(i < 30, `timed out waiting for ${what}`);
    for (const each of devices) await each.nudge();
    await sleep(500);
  }
}

const NEST: StoryCommand = {
  type: "setEventParent",
  event: "wreck",
  parentEventId: "storm",
};
const ERAS: StoryCommand = {
  type: "setEraConfig",
  eras: [
    {
      id: "before",
      label: "BL",
      name: "Before the light",
      direction: "backward",
      epoch: 0,
    },
    {
      id: "after",
      label: "AL",
      name: "After the light",
      direction: "forward",
      epoch: 0,
    },
  ],
};

/**
 * One feature is written while the other build is open on the same
 * world. All its markers must survive the update.
 */
async function boundary(
  now: Device,
  name: string,
  commands: readonly StoryCommand[],
  markers: string[],
) {
  released = false;
  const old = await join(theirs, `the other build, before ${name}`);
  const before = await stored(old);
  expect(untouched(before), `another new feature was present before ${name}`);
  const written = (text: string) =>
    markers.every((marker) => text.includes(marker));

  const refused = await now.page.evaluate(
    `${inPage}; trial.run(${quoted(commands)})`,
  );
  expect(refused === null, `${name} was refused here: ${refused}`);
  await now.reload();
  const sent = await stored(now);
  expect(written(sent), `${name} isn't stored here`);
  await syncUntil([now], () => now.page.evaluate(status("Synced")), name);
  same(await onServer(), sent, `the server doesn't hold ${name}`);

  // The other build is asked for it, says so, and takes nothing in.
  await old.settings();
  const asks = `/newer Demiurge|newer app/.test(${BODY})`;
  await syncUntil(
    [old],
    () => old.page.evaluate(asks),
    `the other build to ask for a reload after ${name}`,
  );
  const said = await old.page.evaluate(
    `${BODY}.match(/Another device uses.*?changed\\.|This app can't read.*?read it\\./)?.[0] ?? ${BODY}`,
  );
  console.log(`After ${name} the other build says: “${said}”`);
  await shot(old, `boundary-${name.replaceAll(" ", "-")}`);
  same(await stored(old), before, `the other build changed at ${name}`);

  // What is written there stays there, and the server keeps what it has.
  const text = `Written after ${name}.`;
  await old.scene();
  await old.caret(0);
  await old.type(` ${text}`);
  await sleep(1500);
  for (let i = 0; i < 4; i++) {
    await old.nudge();
    await sleep(500);
  }
  expect(
    (await old.page.evaluate(status("Synced"))) === false,
    `the other build says it is synced after ${name}`,
  );
  const kept = await stored(old);
  expect(kept.includes(text), "the other build lost what was written in it");
  expect(untouched(kept), `the other build took in ${name}`);
  same(await onServer(), sent, `the server changed after ${name}`);

  // A reload that brings no newer build leaves the world open and as it was.
  await old.reload();
  await old.scene();
  expect(
    (await old.page.evaluate(`${SHOWN}.includes(${quoted(text)})`)) === true,
    "the other build doesn't open its own world again",
  );

  // The reload that brings this build takes it all in and sends its own.
  released = true;
  await old.reload();
  await old.scene();
  const arrived = `${SHOWN}.includes(${quoted(text)})`;
  await now.scene();
  await syncUntil(
    [old, now],
    async () =>
      (await old.page.evaluate(status("Synced"))) === true &&
      (await now.page.evaluate(arrived)) === true,
    `the updated build to sync ${name}`,
  );
  const [there, here] = [await stored(old), await stored(now)];
  same(there, here, `the two devices differ after ${name}`);
  expect(
    written(there) && there.includes(text),
    `the updated build lacks ${name} or what was written before it`,
  );
  same(
    quoted(incompatibleRows(there)),
    quoted(incompatibleRows(sent)),
    `the update changed the new records after ${name}`,
  );
  same(await onServer(), here, `the server differs after ${name}`);
  await chromes.pop()?.close();
}

try {
  const now = await begin();
  if (!boundaryOnly) {
    await interop(now);
    const held = await stored(now);
    expect(
      untouched(held) && untouched(await onServer()),
      "an untouched world has new fields or records",
    );
  }
  // Leave just one incompatible feature on the server for each old reader.
  const clear = async (...commands: StoryCommand[]) => {
    const undone = await now.page.evaluate(
      `${inPage}; trial.run(${quoted(commands)})`,
    );
    expect(undone === null, `could not clear the last edit: ${undone}`);
    await now.reload();
    await syncUntil(
      [now],
      () => now.page.evaluate(status("Synced")),
      "clearing the edit",
    );
    expect(
      untouched(await onServer()),
      "the server still has new fields or records",
    );
  };
  await boundary(now, "nesting an event", [NEST], ['"parentEventId":"storm"']);
  await clear({ ...NEST, parentEventId: null });
  await boundary(now, "naming the eras", [ERAS], ['"eraConfig"']);
  await clear({ type: "setEraConfig", eras: [] });
  const mara = { kind: "actor", id: "mara" } as const;
  const guild = { kind: "actor", id: "guild" } as const;
  await boundary(
    now,
    "linking a count",
    [{ type: "updateCount", id: "berths", about: [guild, mara] }],
    ['"about":[{"id":"guild","kind":"actor"},{"id":"mara","kind":"actor"}]'],
  );
  await clear({ type: "updateCount", id: "berths", about: null });
  await boundary(
    now,
    "recording world state",
    [
      {
        type: "setRelationship",
        id: "tie",
        from: mara,
        to: guild,
        kind: "owes",
        note: "A debt",
      },
      {
        type: "setEntityState",
        id: "before",
        subject: mara,
        attribute: "status",
        value: "free",
      },
      {
        type: "setEntityState",
        id: "after",
        subject: mara,
        attribute: "status",
        event: "wreck",
        value: "bound",
      },
      {
        type: "setEtude",
        id: "debt",
        title: "Debt",
        summary: "",
        scope: "world",
        since: "wreck",
      },
      { type: "setEtudeLink", etudeId: "debt", target: mara },
    ],
    [
      "relationship/tie",
      "entityState/actor/mara/status/baseline",
      "entityState/actor/mara/status/event/wreck",
      "etude/debt",
      "etudeLink/debt/actor/mara",
    ],
  );
  console.log(
    "Each older reader asked for an update, kept local writing and left the server intact. After updating, both devices and the server agreed.",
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
