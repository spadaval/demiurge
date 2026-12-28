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
 * It ends where the two builds have to part, which depends on how old the
 * other one is, so `--base` names its commit (`READERS` below says what each
 * can't read). For each such record or field, the other build has to ask for
 * a reload and take nothing in, the server has to keep what it holds, and the
 * reload that brings this build has to open the same world with everything in
 * it. `--boundary` runs only that.
 *
 * - 405ec020 can't read nested events, eras, count subjects or world state.
 * - d2b622d0 reads those, and can't read an event's tags, location or canon,
 *   what a scene relies on, beats, or an Etude's trajectory. With it the trial also
 *   makes a Scratchpad review with this build, and takes it in with that one.
 *
 * - Both read beats only where they were before they were records: with the
 *   anchors of the scene's document. The world begins with one there, which
 *   has to stay there until this build changes a beat of that scene.
 *
 * To build the other commit, copy its `app/` somewhere (`git archive <commit>
 * app | tar -x -C <folder>`), and run `bun install` and `bunx vite build`
 * there. Then run `bun run build` here, and `bun scripts/sync-builds-trial.ts
 * --base <commit> <folder>/app/dist [screenshots]`. When a record or field is
 * added, build the last commit without it, and give it an entry in `READERS`.
 */
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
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
const { values: options, positionals } = parseArgs({
  args: process.argv.slice(2),
  options: { base: { type: "string" }, boundary: { type: "boolean" } },
  allowPositionals: true,
});
const boundaryOnly = options.boundary === true;
const [folder, shots] = positionals;
if (!folder) throw new Error("name the folder with the other build's dist/");

/** Something the other build can't read, and how to write it and clear it. */
type Boundary = {
  name: string;
  /** What it needs and the other build reads, written and synced first. */
  first?: StoryCommand[];
  commands: StoryCommand[];
  /** What the stored rows say once it is written. */
  markers: string[];
  /** The last one of a reader leaves its records in the world. */
  clear?: StoryCommand[];
};
type Reader = {
  kinds: readonly string[];
  /** The fields of the kinds it does know, by kind. */
  fields: Readonly<Record<string, readonly string[]>>;
  /** Whether it was offered the same story tools, and so reads our reviews. */
  reviews: boolean;
  boundaries: readonly Boundary[];
};

const mara = { kind: "actor", id: "mara" } as const;
const guild = { kind: "actor", id: "guild" } as const;
const lamp = { kind: "object", id: "lamp" } as const;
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

const DEBT = {
  type: "setEtude",
  id: "debt",
  title: "Debt",
  summary: "",
  scope: "world",
  since: "wreck",
} satisfies StoryCommand;
const wreck = (details: {
  tags?: string[] | null;
  location?: typeof lamp | null;
  canon?: boolean | null;
}): StoryCommand => ({ type: "setEventDetails", id: "wreck", ...details });

/** Adding one moves the scene's older beat, `knock`, in the same write. */
const BEATS: Boundary = {
  name: "beats as records",
  commands: [
    {
      type: "addBeat",
      sceneId: "arrival",
      id: "dusk",
      name: "Dusk",
      summary: "The light goes out.",
      purpose: "",
    },
  ],
  markers: [
    "beat/arrival/knock",
    "beat/arrival/dusk",
    '"beats":["knock","dusk"]',
  ],
  clear: ["dusk", "knock"].map((id) => ({
    type: "removeBeat",
    sceneId: "arrival",
    id,
  })),
};

const RULE: StoryCommand = {
  type: "addRule",
  id: "tide",
  name: "Nobody crosses at high tide",
  description: "",
  code: "(world) => []",
};
const NEW_RULE: Boundary = {
  name: "a rule of the world",
  commands: [RULE],
  markers: ["rule/tide", '"code":"(world) => []"'],
  clear: [{ type: "removeRule", id: "tide" }],
};

const NEWEST_FIELDS = {
  event: ["tags", "location", "canon"],
  scene: ["reliesOn", "beats"],
  etude: ["trajectory"],
};
const READERS: Readonly<Record<string, Reader>> = {
  "405ec020": {
    kinds: [
      "beat",
      "rule",
      "eraConfig",
      "relationship",
      "entityState",
      "etude",
      "etudeLink",
    ],
    fields: {
      ...NEWEST_FIELDS,
      event: ["parentEventId", ...NEWEST_FIELDS.event],
      count: ["about"],
    },
    reviews: false,
    boundaries: [
      BEATS,
      NEW_RULE,
      {
        name: "nesting an event",
        commands: [NEST],
        markers: ['"parentEventId":"storm"'],
        clear: [{ ...NEST, parentEventId: null }],
      },
      {
        name: "naming the eras",
        commands: [ERAS],
        markers: ['"eraConfig"'],
        clear: [{ type: "setEraConfig", eras: [] }],
      },
      {
        name: "linking a count",
        commands: [{ type: "updateCount", id: "berths", about: [guild, mara] }],
        markers: [
          '"about":[{"id":"guild","kind":"actor"},{"id":"mara","kind":"actor"}]',
        ],
        clear: [{ type: "updateCount", id: "berths", about: null }],
      },
      {
        name: "recording world state",
        commands: [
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
          DEBT,
          { type: "setEtudeLink", etudeId: "debt", target: mara },
        ],
        markers: [
          "relationship/tie",
          "entityState/actor/mara/status/baseline",
          "entityState/actor/mara/status/event/wreck",
          "etude/debt",
          "etudeLink/debt/actor/mara",
        ],
      },
    ],
  },
  d2b622d0: {
    kinds: ["beat", "rule"],
    fields: NEWEST_FIELDS,
    reviews: true,
    boundaries: [
      BEATS,
      NEW_RULE,
      {
        name: "tagging an event",
        commands: [wreck({ tags: ["loss", "sea"] })],
        markers: ['"tags":["loss","sea"]'],
        clear: [wreck({ tags: null })],
      },
      {
        name: "placing an event",
        commands: [wreck({ location: lamp })],
        markers: ['"location":{"id":"lamp","kind":"object"}'],
        clear: [wreck({ location: null })],
      },
      {
        name: "fixing an event in canon",
        commands: [wreck({ canon: true })],
        markers: ['"canon":true'],
        clear: [wreck({ canon: null })],
      },
      {
        name: "what a scene relies on",
        commands: [{ type: "setSceneReliesOn", id: "arrival", refs: [lamp] }],
        markers: ['"reliesOn":[{"id":"lamp","kind":"object"}]'],
        clear: [{ type: "setSceneReliesOn", id: "arrival", refs: [] }],
      },
      {
        name: "a trajectory",
        // It reads the Etude itself, and only the trajectory stops it.
        first: [DEBT],
        commands: [{ ...DEBT, trajectory: "The guild calls it in." }],
        markers: ['"trajectory":"The guild calls it in."'],
      },
    ],
  },
};
const KNOWN = Object.keys(READERS).join(" or ");
const reader = READERS[options.base ?? ""] as Reader;
if (!reader) throw new Error(`say which build it is: --base ${KNOWN}`);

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
  await now.page.evaluate(
    `${inPage}; trial.seed().then(() => trial.oldBeat("arrival", "knock"))`,
  );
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

/**
 * A Scratchpad review stays on its device, so the other build meets one of
 * ours in a browser that goes back to it. It checks every key of the story
 * kept in the review, and has to open it and take it into the world.
 */
async function review(now: Device) {
  const build = `[...document.scripts].map((e) => e.src).join()`;
  released = true;
  const other = await join(theirs, "the browser that goes back");
  const newer = await other.page.evaluate(build);
  const state = await other.page.evaluate(
    `${inPage}; trial.stage("trial-review", ${quoted([
      {
        name: "describeEvent",
        args: { id: "wreck", summary: "Reviewed: at dusk." },
      },
      {
        name: "addFact",
        args: {
          id: "who",
          text: "Mara put it out.",
          about: ["actor:mara", "event:wreck"],
        },
      },
    ])})`,
  );
  expect(state === "pending", `the review made here is ${state}`);
  released = false;
  // `vite build` alone makes no `sw.js`, so nothing would replace this build's
  // worker, which goes on opening the build it keeps for offline use.
  await other.page.evaluate(
    `navigator.serviceWorker.getRegistrations().then((all) => Promise.all(all.map((one) => one.unregister()))).then(() => true)`,
  );
  await other.reload();
  expect(
    (await other.page.evaluate(build)) !== newer,
    "the browser still runs this build",
  );
  await other.go("#/scratchpad");
  const waiting = "Process, changes are waiting";
  // Discuss comes beside it a moment later, and moves it.
  await other.page.until(`!!(${named("Discuss")})`, "the Scratchpad's tools");
  await other.tap(waiting);
  const item = `[...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent.trim() === "Review the changes waiting")`;
  await other.page.until(`!!${item}`, "the review in the other build's menu");
  await press(other.page, item, false);
  await other.page.until(
    `document.querySelectorAll(".review-row").length === 2`,
    "both changes of the review in the other build",
  );
  await shot(other, "review");
  await other.tap("Add 2 to the world");
  await other.page.until(
    `(document.querySelector(".review-outcome")?.textContent ?? "").includes("Added to the world.")`,
    "the other build to take the review in",
  );
  await syncUntil(
    [other, now],
    async () => {
      const here = await stored(now);
      return here.includes("Reviewed: at dusk.") && here.includes("fact/who");
    },
    "what the other build took in",
  );
  same(await stored(other), await stored(now), "the review differs");
  await chromes.pop()?.close();
  console.log(
    "The other build opened a Scratchpad review this build made and took it in.",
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
/** The rows `reader` can't read. */
function incompatibleRows(stored: string) {
  const [rows]: [{ kind: string; data: unknown }[]] = JSON.parse(stored);
  return rows.filter(
    ({ kind, data }) =>
      reader.kinds.includes(kind) ||
      (typeof data === "object" &&
        data !== null &&
        (reader.fields[kind] ?? []).some((field) => field in data)),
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

/**
 * One feature is written while the other build is open on the same
 * world. All its markers must survive the update.
 */
async function boundary(now: Device, { name, commands, markers }: Boundary) {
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
    if (reader.reviews) await review(now);
    const held = await stored(now);
    expect(
      untouched(held) && untouched(await onServer()),
      "an untouched world has new fields or records",
    );
  }
  /** Writes what the other build reads, and leaves nothing it can't. */
  const write = async (commands: readonly StoryCommand[]) => {
    const refused = await now.page.evaluate(
      `${inPage}; trial.run(${quoted(commands)})`,
    );
    expect(refused === null, `couldn't write or clear: ${refused}`);
    await now.reload();
    await syncUntil(
      [now],
      () => now.page.evaluate(status("Synced")),
      "what lies between two boundaries",
    );
    expect(
      untouched(await onServer()),
      "the server still has new fields or records",
    );
  };
  // Only one new thing is on the server for each old reader.
  for (const each of reader.boundaries) {
    if (each.first) await write(each.first);
    await boundary(now, each);
    if (each.clear) await write(each.clear);
  }
  console.log(
    `${reader.boundaries.length} times ${options.base} asked for an update, kept local writing and left the server intact. After updating, both devices and the server agreed.`,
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
