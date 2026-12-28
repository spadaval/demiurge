/**
 * Screenshots of the built app's demo world, for judging the design: every
 * main page, plus the menus, dialogs and dark corners a page opens. It serves
 * `app/dist/` itself, so run `bun run build` first.
 *
 *   bun scripts/shots.ts <folder> [--only home,scene] [--size 1440x900 [--touch]]
 *
 * It takes them on the two screens the app is made for, each in a folder of
 * its own: a full 4K window and the Fold's inner display (`SCREENS`). The
 * co-author's are also taken with the Fold on its side and with its keyboard
 * open. `--size` takes one other window instead.
 *
 * Each page is loaded fresh, so a shot never depends on the one before it.
 * It exits non-zero when a page scrolls sideways, reaches below the window or
 * throws, when something covers a control, when the co-author's message box is
 * out of sight, or when opening the co-author loses the line being read
 * (`keepsLine`).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { type Chrome, openChrome, serveApp, sleep } from "./chrome";
import { seedDossier } from "./dossier-seed";
import { RULES_WORLD, RUNNING_WORLD } from "./rules-seed";
import { SIMULATE_WORLD, stubModel } from "./simulate-seed";
import { seedTree } from "./story-tree-seed";
import { ERAS_WORLD, LOOPED_WORLD } from "./timeline-seed";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    size: { type: "string" },
    only: { type: "string" },
    touch: { type: "boolean", default: false },
  },
});
const folder = positionals[0];
if (!folder) {
  console.error("Name a folder: bun scripts/shots.ts <folder>");
  process.exit(2);
}
/** A backup for the import page to show. */
const WORLD_FILE = await Bun.file(
  new URL("../src/storage/fixtures/lighthouse-v3.json", import.meta.url),
).text();

interface Screen {
  /** The folder its pictures go in, inside the one named. */
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly touch: boolean;
  /** Only the shots that say so are taken on it. */
  readonly some?: true;
}
/** The Fold's window is lower than its 971px by the browser's own bars. */
const SCREENS: readonly Screen[] = [
  { name: "4k", width: 3840, height: 2160, touch: false },
  { name: "fold", width: 875, height: 915, touch: true },
  { name: "fold-side", width: 971, height: 819, touch: true, some: true },
  { name: "fold-keyboard", width: 875, height: 540, touch: true, some: true },
  {
    name: "fold-side-keyboard",
    width: 971,
    height: 440,
    touch: true,
    some: true,
  },
];
const [width, height] = values.size?.split("x").map(Number) ?? [];
const screens: readonly Screen[] =
  width && height
    ? [{ name: "", width, height, touch: values.touch }]
    : SCREENS;

interface Shot {
  readonly name: string;
  /** The hash route, and any extra query beside `?demo`. */
  readonly at: string;
  readonly query?: string;
  /** Opens a new, empty world of this browser's own instead of the demo. */
  readonly empty?: true;
  /** JavaScript that fills an empty world before its page is loaded again. */
  readonly seed?: string;
  /** Another page of the app, by its query: the import page. */
  readonly bare?: string;
  /** JavaScript run first, to write what the shot is of. */
  readonly write?: string;
  /** JavaScript run in the page before the shot; may be async. */
  readonly act?: string;
  /** The page is scrolled down first, and what is read then must still be in
   * sight once `act` has run. */
  readonly keepsLine?: true;
  /** Taken on every screen, those of `some` too. */
  readonly everywhere?: true;
}

/** Clicks the first visible control whose text or label matches. */
const press = (label: string, event = "click") =>
  `await press(${JSON.stringify(label)}, ${JSON.stringify(event)});`;

/** Types into the first field that matches. */
const typeIn = (selector: string, text: string) =>
  `await typeIn(${JSON.stringify(selector)}, ${JSON.stringify(text)});`;

const PIECE = `The bells of Hallow ring at low water, when the ropes hang slack and nobody living is near enough to pull them.

Mara counted nine. There had been seven bells in the tower when it went under, and her grandmother had known each by name. *Two more*, she wrote, and under it, because the ink was still wet and she did not trust herself to remember, the hour.

“You heard it too,” said the ferryman. He had shipped his oars. The boat turned a little on the slack, the way a compass needle does before it settles.

“I heard seven,” said Mara.

He looked at the page in her lap for a long time. Then he began, quite gently, to row them away from the tower.`;
/** One story with a long way on, a fork, and a second start. */
const TREE = seedTree(
  "t",
  [
    ["a", null, "A drowned bell tower, and who still rings it"],
    ["b", "a", "Mara goes out at low water to count the bells"],
    ["c", "b", "Continue."],
    ["d", "c", "The ferryman knows more than he says"],
    ["e", "d", "She goes down to the tower alone"],
    ["f", "d", "He takes her there himself, at a price"],
    ["g", "f", "What the price turns out to be"],
    ["h", "f", "Told by the ferryman instead"],
    ["i", "a", "The same night, from inside the tower"],
    ["j", null, "Ten premises about a town that sold its bells"],
  ].map(([id, parent, direction]) => ({
    id: id as string,
    parent: parent ?? null,
    direction: direction as string,
    text: PIECE,
  })),
  "The Bells of Hallow",
);
/** A world of two eras, for the article of someone who lived through both. */
const LIVED = { empty: true, seed: seedDossier() } as const;
const MARA = { at: "/world?at=actor:mara", ...LIVED } as const;
/** Scrolls an article to a part of it, from the bar over it. */
const toEra = (name: string) =>
  `[...document.querySelectorAll(".horizon-stops button")].find((b) => b.textContent === ${JSON.stringify(name)}).click(); await wait(1200);`;
/** The bar is there wherever the article is scrolled to, and says when. */
const BAR_SAYS = (era: string, date: string) => `{
  const bar = document.querySelector(".horizon-bar");
  const off = bar.getBoundingClientRect().top - document.querySelector(".page").getBoundingClientRect().top;
  if (Math.abs(off) > 1) throw new Error("the bar is " + off + "px from the page's top");
  const now = bar.querySelector("[aria-current]")?.textContent;
  if (now !== ${JSON.stringify(era)}) throw new Error("the bar is at " + now);
  const date = bar.querySelector(".time")?.textContent;
  if (date !== ${JSON.stringify(date)}) throw new Error("the bar says " + date);
}`;

/** The story tree with this piece open. */
const PIECES = { at: "/tree/t", empty: true, seed: TREE } as const;
/** The Timeline of a world with eras, with everything in its war shown. */
const UNFOLD = `${press("3 nested in The Kiln War")} ${press("3 nested in The nine days")} ${press("2 nested in The ninth day")}`;
const timeline = (name: string, act: string, seed = ERAS_WORLD): Shot => ({
  name: `timeline-${name}`,
  at: "/world?at=timeline",
  empty: true,
  seed,
  act,
});
/** An event picked on the Timeline: beside it where the page has the room,
 * and the event's own page where it hasn't. */
const PICK_EVENT = `const wide = document.querySelector(".page").clientWidth >= 1080; ${press("The nine days at Low Gate")} await wait(300); if (wide !== !!document.querySelector(".event-panel")) throw new Error("the event opened in the wrong place"); if (wide && document.querySelector(".event-panel").clientWidth < 380) throw new Error("the event's panel is squeezed"); if (!document.querySelector(".event-editor")) throw new Error("the event didn't open");`;
/** Narrows the Timeline to the events of one Etude. */
const NARROW = `{ const choice = document.querySelector("select[aria-label=Etude]"); choice.value = "gate"; choice.dispatchEvent(new Event("change", { bubbles: true })); await wait(300); if (!document.querySelector(".page").textContent.includes("A letter arrives")) throw new Error("the Etude's events aren't listed"); }`;
const inOutline = (id: string) =>
  `document.querySelector('.story-tree [data-id="${id}"]')`;
/** Shows the outline, where it takes turns with the piece. */
const OUTLINE = `if (!document.querySelector(".tree-outline").checkVisibility()) ${press("Pages")}`;
const openPiece = (id: string) =>
  `while (!${inOutline(id)}) await new Promise((r) => setTimeout(r, 20)); ${inOutline(id)}.click(); await new Promise((r) => setTimeout(r, 200));`;
const pieceMenu = (id: string) =>
  `${OUTLINE} { const box = ${inOutline(id)}.getBoundingClientRect(); ${inOutline(id)}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: box.left + 60, clientY: box.bottom })); await new Promise((r) => setTimeout(r, 200)); }`;
const PIECE_MENU = press("Actions for this page");

/** Opens a document tool from its bar. */
const tool = (name: string) => press(name);

/** Presses a page control, through the head's "⋯" where that holds it. */
const open = (label: string) =>
  `if ([...document.querySelectorAll(".masthead-controls button")].some((b) => visible(b) && b.textContent.trim().startsWith(${JSON.stringify(label)}))) await press(${JSON.stringify(label)}); else { await press("Page actions"); await press(${JSON.stringify(label)}); }`;

/** Opens the drawer where the sidebar is one. */
const SIDEBAR = `if (!visible(document.querySelector(".rail")) || getComputedStyle(document.querySelector(".rail")).visibility === "hidden") { document.querySelector(".rail-toggle").click(); await new Promise((r) => setTimeout(r, 300)); }`;

/** Shows the sidebar's other half. */
const WORLD_HALF = press("World");

/** Opens the menu of the first sidebar row whose key starts this way. */
const menuOn = (key: string) => `await menuOn(${JSON.stringify(key)});`;

/** Presses a key where focus is. */
const key = (name: string) =>
  `document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(name)}, bubbles: true, cancelable: true }));`;
const ENTER = `${key("Enter")} await wait(400);`;

/** From here on the browser has no room for another write. */
const REFUSE = `IDBObjectStore.prototype.put = () => { throw new DOMException("The quota has been exceeded.", "QuotaExceededError"); };`;

/** The demo's scene with beats, some written and some not. */
/** The last scene, which ends with what could come next. */
const LAST_SCENE = "/doc/scene-5-1";

const BEATS = "/doc/scene-4-2";

/** Ideas on the Scratchpad, for Process to read, typed as the editor hears
 * typing: words put there by `execCommand` never reach it. */
const WRITE_IDEAS = `
  await wait(300);
  const pad = document.querySelector("[aria-label='Scratchpad text']");
  const input = async (inputType, data) => { pad.dispatchEvent(new InputEvent("beforeinput", { inputType, data, bubbles: true, cancelable: true })); await wait(60); };
  pad.focus();
  await select(0, 0, 0);
  const lines = ["What if the bells aren’t rung by the tide? Someone below is ringing them.", "The drowned keepers. They call themselves the Low Ringers, and they count.", "Orrin Pell went down first. He wants a living keeper to take his place.", "There is a stair under the harbour, dry at the bottom. The sealed door opens onto it."];
  for (const [i, line] of lines.entries()) {
    if (i > 0) await input("insertParagraph", null);
    await input("insertText", line);
  }
  await wait(600);`;
/** Asks for a selection's review, sends it and waits for the line it ends in. */
const ASK = `await select(1, 0, 40); ${press("Process")} ${press("Process selection")}`;
const PROCESS = (then: string) =>
  `${ASK} document.querySelector(".process-ask .button-primary").click(); for (let i = 0; i < 100 && !document.querySelector(".scratchpad-foot .notice")?.textContent.includes(${JSON.stringify(then)}); i++) await wait(50); if (!document.querySelector(".scratchpad-foot .notice")?.textContent.includes(${JSON.stringify(then)})) throw new Error("the notice did not come");`;
const REVIEW = `${PROCESS("ready")} ${press("Review")}`;
const pad = (name: string, act: string, query?: string): Shot => ({
  name,
  at: "/scratchpad",
  write: WRITE_IDEAS,
  act,
  ...(query ? { query } : {}),
});

/** Opens the co-author from the page's head. */
const BESIDE = press("Co-author");
/** Writes in its message box, and sends it. */
const ASK_FOR = `${typeIn(
  ".composer textarea",
  "The harbour bells are rung from below, by the keepers who drowned. Put them in the world, and add a line to the scene where Kesh hears them.",
)} await wait(100); document.querySelector(".composer-send").click();`;
const until = (test: string, what: string) =>
  `for (let i = 0; i < 160 && !(${test}); i++) await wait(50); if (!(${test})) throw new Error(${JSON.stringify(`never saw ${what}`)}); await wait(400);`;
// With the keyboard up, the thread's Back arrow replaces the header toggle.
const ALL_CONVERSATIONS = `await press(document.querySelector(".thread-head") ? "Back to all conversations" : "All conversations", "click");`;
const conversation = (title: string) =>
  `if (!document.querySelector(".conversations")) { ${ALL_CONVERSATIONS} } { const row = [...document.querySelectorAll(".conversation-open")].find((b) => b.textContent.startsWith(${JSON.stringify(title)})); if (!row) throw new Error("not listed: " + ${JSON.stringify(title)}); row.click(); } await wait(400);`;
/** The world's own rules, once they have run. */
const RAN = until(
  `!document.querySelector('[data-status="running"]') && [...document.querySelectorAll(".section-note")].every((note) => note.textContent !== "Running")`,
  "the end of the run",
);
/** The line under the caret and Run are in sight, also over a keyboard. */
const WRITE_RULE = `${press("Tidecraft always")} {
  const code = document.querySelector(".rule-code");
  code.focus();
  code.setSelectionRange(170, 170);
  await wait(300);
  const seen = (el) => { const b = el.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; };
  if (!seen(code) || !seen(document.querySelector(".rule-foot button"))) throw new Error("the code or Run is out of sight");
}`;
const rules = (name: string, act: string, seed = RULES_WORLD): Shot => ({
  name: `rules${name && `-${name}`}`,
  at: "/world?at=rules",
  empty: true,
  seed,
  act,
});
const DONE = until(
  `document.querySelector(".changed-things") && !document.querySelector(".doing")`,
  "what the turn changed",
);
const beside = (
  name: string,
  at: string,
  act: string,
  query?: string,
): Shot => ({
  name: `co-author-${name}`,
  at,
  act: BESIDE + act,
  everywhere: true,
  ...(query ? { query } : {}),
});

/** What See changes opened is there to read, and the keyboard goes. */
const CHANGES_SHOW = `
  {
    await wait(100);
    const view = document.querySelector(".thread-scroll").getBoundingClientRect();
    const head = document.querySelector(".run-change-head").getBoundingClientRect();
    const first = document.querySelector(".run-change-records > li").getBoundingClientRect();
    if (head.top < view.top || first.top + 60 > view.bottom)
      throw new Error("See changes opened them out of sight");
    const ring = document.activeElement.getBoundingClientRect().top - 4;
    if (ring < view.top)
      throw new Error("the outline of Hide changes is cut off, by " + (view.top - ring) + "px");
    if (document.activeElement.matches("textarea"))
      throw new Error("the caret stayed in the message box");
  }`;

/** Simulate, at the foot of a scene. Nothing here reaches a real model. */
const simulate = (
  name: string,
  act: string,
  {
    at = "/doc/doc-confession",
    ...model
  }: { readonly at?: string } & Parameters<typeof stubModel>[0] = {},
): Shot => ({
  name: `simulate-${name}`,
  // Its page can't open until the world is filled.
  at: "/overview",
  empty: true,
  seed: SIMULATE_WORLD,
  act: `${stubModel(model)} location.hash = ${JSON.stringify(`#${at}`)}; ${until(`document.querySelector(".prose") && document.querySelector(".document-ways [data-simulate]") && document.querySelector(".what-next")`, "the scene")} ${act}`,
});
/** Types in one of its two fields, and leaves the caret there. */
const TELL = (field: number, text: string) =>
  `{ const field = document.querySelectorAll(".simulate textarea")[${field}]; type(field, ${JSON.stringify(text)}); field.focus(); }`;
const TOLD = `${TELL(0, "The lamp has gone out. Rain is coming in under the door, and the log book lies open on the table between them.")} ${TELL(1, "Ivo’s brother drowned on the wreck. Mara must not say so yet: let her come close to it and stop.")}`;
const OPENS_AFTER = `{ const event = document.querySelector('.simulate select[aria-label="Event"]'); event.value = "wreck"; event.dispatchEvent(new Event("change", { bubbles: true })); await wait(100); }`;
const NEXT_SCENE = `document.querySelector(".what-next [data-simulate]").click(); await wait(200); ${OPENS_AFTER} ${TOLD} await wait(200);`;
const THIS_SCENE = `document.querySelector(".document-ways [data-simulate]").click(); await wait(300);`;
/** What is typed in and the button that runs it, also over a keyboard. */
const RUN_IN_SIGHT = `await wait(300); for (const seen of [document.activeElement, document.querySelector(".simulate-foot button")]) { const b = seen.getBoundingClientRect(); const page = document.querySelector(".page").getBoundingClientRect(); if (b.top < page.top || b.bottom > page.bottom) throw new Error("out of sight: " + (seen.getAttribute("aria-label") ?? seen.textContent ?? seen.tagName) + " " + b.top + "-" + b.bottom); }`;
const RAN_IT = `document.querySelector(".simulate-foot button").click(); ${until(`document.querySelector(".simulate-status")?.textContent === "" && document.querySelector(".simulate-outcome") && document.querySelector(".simulate-foot button")?.textContent === "Run"`, "the end of the run")} await wait(500);`;
const SHOW = (selector: string) =>
  `document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: "start" }); await wait(200);`;
const SIMULATE: readonly Shot[] = [
  simulate("closed", SHOW(".what-next")),
  { ...simulate("setup", NEXT_SCENE + RUN_IN_SIGHT), everywhere: true },
  {
    ...simulate("setup-beside", NEXT_SCENE + BESIDE + SHOW(".simulate")),
    everywhere: true,
  },
  simulate(
    "running",
    `${NEXT_SCENE} document.querySelector(".simulate-foot button").click(); ${until(`document.querySelector(".simulate-status")?.textContent.startsWith("1 of 2")`, "one move")} ${SHOW(".simulate")}`,
    { waiting: ["Ivo"] },
  ),
  simulate("landed", NEXT_SCENE + RAN_IT),
  simulate(
    "done",
    `${NEXT_SCENE} ${RAN_IT} for (const move of document.querySelectorAll(".simulate-move > summary")) move.click(); await wait(200); ${SHOW(".simulate-outcome")}`,
  ),
  simulate(
    "sent",
    `${NEXT_SCENE} ${RAN_IT} ${press("What was sent for the Director")} for (const part of document.querySelectorAll("dialog summary")) if (part.textContent.startsWith("What it was told")) part.click();`,
  ),
  simulate("failed", `${NEXT_SCENE} ${RAN_IT} ${SHOW(".simulate-outcome")}`, {
    refused: ["Ivo"],
    wrong: true,
  }),
  simulate(
    "upstream",
    `${NEXT_SCENE} ${RAN_IT} ${SHOW(".simulate-outcome")} document.querySelector(".simulate-upstream").scrollIntoView({ block: "center" });`,
    { upstream: true },
  ),
  simulate(
    "upstream-changed",
    `${NEXT_SCENE} ${RAN_IT} ${press("Make this change")} ${until(`document.querySelector(".simulate-upstream .run-change")`, "its Undo")} document.querySelector(".simulate-upstream").scrollIntoView({ block: "center" });`,
    { upstream: true },
  ),
  simulate("unplaced", THIS_SCENE),
  simulate("scene", `${THIS_SCENE} ${TOLD} ${RAN_IT} ${SHOW(".beat")}`, {
    at: "/doc/doc-arrival",
  }),
];

/** The co-author beside a page: closed is every other shot. */
const CO_AUTHOR: readonly Shot[] = [
  {
    ...rules("beside", `${RAN} ${press("Every scene has")} ${BESIDE}`),
    everywhere: true,
  },
  { name: "co-author-closed", at: BEATS, everywhere: true },
  { ...beside("following", BEATS, ""), keepsLine: true },
  beside(
    "model",
    BEATS,
    `{
    const box = document.querySelector(".co-author-foot");
    const width = box.clientWidth - parseFloat(getComputedStyle(box).paddingLeft) - parseFloat(getComputedStyle(box).paddingRight);
    const button = box.querySelector(width >= 480 ? ".composer-model" : ".composer-actions");
    if (!visible(button)) throw new Error("Missing model picker at " + width);
    button.click();
    ${until('document.querySelector("[role=menuitemradio]")', "model choices")}
  }`,
  ),
  beside("pinned", "/world?at=actor:ardelia", open("Discuss")),
  beside(
    "working",
    BEATS,
    ASK_FOR +
      until(
        `document.querySelector(".doing p")?.textContent.startsWith("Adding The")`,
        "what it adds",
      ),
    "&stall",
  ),
  // Reading further up, its turn is out of sight and what it does is not.
  beside(
    "working-above",
    BEATS,
    conversation("What Ardelia misses") +
      ASK_FOR +
      until(
        `document.querySelector(".doing p")?.textContent.startsWith("Adding The")`,
        "what it adds",
      ) +
      `{
        const view = document.querySelector(".thread-scroll");
        view.scrollTop -= 700;
        await wait(300);
        const { top, bottom } = view.getBoundingClientRect();
        const line = document.querySelector(".doing").getBoundingClientRect();
        if (line.top < top || line.bottom > bottom + 1) throw new Error("what it is doing went out of sight");
        if (line.bottom < bottom - 1) throw new Error("the text shows under what it is doing");
      }`,
    "&stall",
  ),
  beside("changed", BEATS, ASK_FOR + DONE),
  beside(
    "changes",
    BEATS,
    `${ASK_FOR} ${DONE} ${press("See changes")} ${CHANGES_SHOW}`,
  ),
  beside(
    "undone",
    BEATS,
    `${ASK_FOR} ${DONE} ${press("Undo")} await wait(600);`,
  ),
  beside(
    "failed",
    BEATS,
    ASK_FOR +
      until(`document.querySelector(".turn-stopped")`, "that it failed") +
      `{
        const again = document.querySelector(".turn-stopped button").getBoundingClientRect();
        if (again.bottom > document.querySelector(".thread-scroll").getBoundingClientRect().bottom)
          throw new Error("Try again is out of sight");
      }`,
    "&refuse",
  ),
  beside(
    "long",
    "/world?at=actor:ardelia",
    conversation("What Ardelia misses"),
  ),
  beside(
    "typed",
    "/world?at=actor:ardelia",
    `${conversation("What Ardelia misses")} ${typeIn(
      ".composer textarea",
      "Then she should do it to Aldric too, in the last scene, and he should let her. What would he be about to apologize for?",
    )}`,
  ),
  beside(
    "unfinished",
    BEATS,
    `${conversation("What Ardelia misses")} ${typeIn(
      ".composer textarea",
      "Then she should do it to Aldric too.",
    )} ${press("Back to all conversations")}
      if (!document.querySelector(".conversations h3")?.textContent.startsWith("Unfinished"))
        throw new Error("a message not sent isn't first in the list");`,
  ),
  // What was typed before the model went keeps its box.
  beside(
    "model-off",
    BEATS,
    `${conversation("What Ardelia misses")} ${typeIn(
      ".composer textarea",
      "Then she should do it to Aldric too.",
    )} location.hash = "#/settings";
      ${until(`document.querySelectorAll(".model-picker").length > 1`, "Settings")}
      document.querySelectorAll(".model-picker")[1].click(); await wait(200);
      ${press("Off")} ${press("Close Settings")}
      ${until(`document.querySelector(".needs-model")`, "the way to set one up")}`,
  ),
  beside("raised", BEATS, conversation("Where the Undertow sleeps")),
  beside(
    "resolved",
    BEATS,
    `${ALL_CONVERSATIONS} document.querySelector(".closed-conversations summary").click(); ${conversation("Names for the ferryman")}`,
  ),
  beside("sent", BEATS, `${press("What is sent")} ${press("From your world")}`),
  beside("taken-off", BEATS, press("Take ")),
  beside(
    "menu",
    BEATS,
    `${ALL_CONVERSATIONS} document.querySelector(".conversation-row [aria-haspopup=menu]").click(); await wait(200);`,
  ),
  beside("home", "/overview", ""),
  { ...beside("dossier", MARA.at, ""), ...LIVED },
  {
    ...beside(
      "dossier-era",
      MARA.at,
      toEra("After Tide") + BAR_SAYS("After Tide", "0 AT"),
    ),
    ...LIVED,
  },
  beside("scratchpad", "/scratchpad", `${WRITE_IDEAS} await wait(300);`),
  beside("settings", "/settings", ""),
  { ...beside("empty", "/overview", ""), empty: true },
];

const SHOTS: readonly Shot[] = [
  { name: "home", at: "/overview" },
  { name: "scene", at: "/" },
  { name: "scene-layers", at: "/", query: "&layers=all" },
  {
    name: "scene-layers-menu",
    at: "/",
    act: `${open("Layers")} for (const b of document.querySelectorAll(".layers-row > button[aria-pressed=false]")) b.click(); await wait(400);`,
  },
  {
    name: "scene-request",
    at: "/",
    query: "&generate=send",
    act: `await press("Actions for Below them, the tide turns."); await press("What was sent");`,
  },
  {
    name: "scene-generate",
    at: "/",
    act: `await caret(0); await wait(900); await press("Prompt"); await wait(500);`,
  },
  { name: "scene-ai", at: "/", query: "&generate=send" },
  {
    // A beat's AI text shows what can be done with it at the caret.
    name: "scene-ai-caret",
    at: "/",
    act: `await caret([...document.querySelectorAll(".prose > *")].findIndex((b) => b.matches(".ai-segment"))); await wait(900);`,
  },
  { name: "scene-next", at: LAST_SCENE, act: `await ideas();` },
  {
    name: "scene-next-planned",
    at: LAST_SCENE,
    act: `for (let i = 0; i < 40 && !document.querySelector(".what-next textarea"); i++) await wait(50); const field = document.querySelector(".what-next textarea"); field.focus(); type(field, ["Kesh opens the door while Ardelia sleeps", "He takes the key from her coat", "The seal is warm"].join(String.fromCharCode(10))); await wait(200);`,
  },
  {
    name: "scene-next-written",
    at: LAST_SCENE,
    act: `await ideas(); document.querySelectorAll(".what-next .tree-way-open")[2].click(); for (let i = 0; i < 100 && !document.querySelector(".ai-segment[data-status=ready]"); i++) await wait(100);`,
  },
  {
    name: "scene-caret",
    at: "/",
    act: `await caret(1); for (let i = 0; i < 60 && !document.querySelector(".inline-generate[data-visible=true]"); i++) await wait(50); await wait(300);`,
  },
  {
    name: "scene-selection",
    at: "/",
    act: "await select(1, 4, 60);",
  },
  {
    name: "scene-menu",
    at: "/",
    act: `await press("Scene actions");`,
  },
  {
    name: "scene-count",
    at: "/",
    act: `document.querySelector(".writing-count summary").click();`,
  },
  { name: "scene-beats", at: BEATS, act: press("Beats") },
  {
    name: "scene-beats-open",
    at: BEATS,
    act: `${press("Beats")} await wait(200); ${press("Show the text of The door knows her, and Kesh says so.")} await wait(200);`,
  },
  { name: "scene-text", at: BEATS, act: press("Text") },
  {
    name: "scene-folded",
    at: BEATS,
    act: `for (let i = 0; i < 40 && !document.querySelector(".beat"); i++) await wait(50); ${press("Hide the text of The door knows her, and Kesh says so.")} document.activeElement.blur(); await wait(300);`,
  },
  {
    // "+ Add a beat", between the last beat and the notes under the text.
    name: "beats-end",
    at: BEATS,
    query: "&layers=all",
    act: `${until('document.querySelector(".beats-add")', "the end")} document.querySelector(".beats-add").scrollIntoView({ block: "center" }); await wait(300);`,
  },
  {
    // The caret in the empty line of a beat that isn't written yet.
    name: "beat-start",
    at: BEATS,
    act: `${until('document.querySelector(".beat-ghost")', "an unwritten beat")} ${press("Not written yet. Type here, or draft it.")} await wait(400);`,
  },
  // A paragraph the co-author wrote, and what folding does to its mark.
  {
    name: "beat-mark",
    at: BEATS,
    query: "&agent",
    act: `${until('document.querySelector(".agent-mark")', "the mark")} await wait(300);`,
  },
  {
    name: "beat-mark-above-folded",
    at: BEATS,
    query: "&agent",
    act: `${until('document.querySelector(".agent-mark")', "the mark")} ${press("Hide the text of Ardelia touches the sealed door.")} document.activeElement.blur(); await wait(300);`,
  },
  {
    name: "beat-mark-folded",
    at: BEATS,
    query: "&agent",
    act: `${until('document.querySelector(".agent-mark")', "the mark")} ${press("Hide the text of The door knows her, and Kesh says so.")} document.activeElement.blur(); await wait(300);`,
  },
  {
    // A beat with several links, each with its way to unlink.
    name: "beat-links",
    at: BEATS,
    act: `document.querySelectorAll(".beat textarea.beat-name")[1].focus(); await wait(300);`,
  },
  {
    // What it lists before anything is typed: every kind, facts first.
    name: "beat-picker-all",
    at: BEATS,
    act: `document.querySelectorAll(".beat textarea.beat-name")[1].focus(); await wait(300); ${press("Link a record")} await wait(400);`,
  },
  {
    name: "beat-picker",
    at: BEATS,
    act: `document.querySelectorAll(".beat textarea.beat-name")[1].focus(); await wait(300); ${press("Link a record")} await wait(200); await typeIn(".beat-picker input", "door"); await wait(200);`,
  },
  {
    name: "beat-moved",
    at: BEATS,
    act: `const name = [...document.querySelectorAll(".beat-name")].at(-1); name.focus(); await wait(200); name.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, bubbles: true, cancelable: true })); for (let i = 0; i < 40 && !document.querySelector(".beats-notice"); i++) await wait(50); if (!document.querySelector(".beats-notice")) throw new Error("the beat did not move"); await wait(300);`,
  },
  {
    name: "beat",
    at: BEATS,
    act: `document.querySelector(".beat textarea").focus(); await wait(300);`,
  },
  {
    // What another draft should do differently, on a beat that has text.
    name: "beat-again",
    at: BEATS,
    act: `document.querySelector(".beat[data-written] textarea").focus(); await wait(300); await typeIn(".beat-note", "Colder, and no moon"); await wait(300);`,
  },
  {
    // A sentence longer than its text pushes the beats under it down.
    name: "beat-long",
    at: BEATS,
    act: `const field = [...document.querySelectorAll(".beat[data-written] .beat-name")].at(-1); field.focus(); type(field, "Kesh lifts the lamp to see her hand, and the light finds the old burn across the palm, and the ink under it, and for a moment neither of them says whose name it is or who had it put there, or why she never told him"); await wait(50); field.blur(); await wait(1500); if (document.querySelector(".beat-stale")) await press("It’s fine"); await wait(300);`,
  },
  {
    name: "beat-matched",
    at: BEATS,
    act: `const field = document.querySelector(".beat[data-written] textarea"); field.focus(); type(field, "Kesh finds the door already open"); await wait(50); field.blur(); for (let i = 0; i < 100 && !document.querySelector(".beat-matched"); i++) await wait(100); if (!document.querySelector(".beat-matched")) throw new Error("the text was not changed"); await wait(200);`,
  },
  {
    // One with two drafts among those with one: the counts are one column.
    name: "beats-two-drafts",
    at: BEATS,
    act: `const field = document.querySelector(".beat[data-written] textarea"); field.focus(); type(field, "Kesh finds the door already open"); await wait(50); field.blur(); ${until('document.querySelector(".beat-drafts")', "a second draft")} await press("Beats"); await wait(400); document.activeElement.blur(); await wait(200); const ends = new Set([...document.querySelectorAll(".beat-count")].map((e) => Math.round(e.getBoundingClientRect().right))); if (ends.size !== 1) throw new Error("the word counts end at " + [...ends].join(", "));`,
  },
  {
    name: "beat-told",
    at: BEATS,
    act: `for (let i = 0; i < 40 && !document.querySelector(".beat"); i++) await wait(50); await select(0, 0, 9); document.querySelector(".prose").dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: "Only one of the lamps", bubbles: true, cancelable: true })); await wait(500); document.querySelector(".sheet .title-field").focus(); for (let i = 0; i < 100 && !document.querySelector(".beat-told"); i++) await wait(100); if (!document.querySelector(".beat-told")) throw new Error("the beat was not changed"); await wait(200);`,
  },
  {
    name: "reference",
    at: BEATS,
    act: `document.querySelector(".prose [data-entry]").click(); await wait(400);`,
  },
  {
    name: "history",
    at: "/",
    act: `${press("History")} ${press("The whole text")}`,
  },
  { name: "history-menu", at: "/", act: press("History") },
  {
    name: "write-caret",
    at: "/",
    act: `await caret(1); await wait(900); await press("Write…"); await wait(300);`,
  },
  {
    name: "write-selection",
    at: "/",
    act: `await select(1, 4, 60); await press("Rewrite"); await wait(300);`,
  },
  {
    name: "write-draft",
    at: "/",
    act: `await select(1, 4, 60); await press("Rewrite"); await wait(300); document.querySelector(".writing-actions .button-primary").click(); await wait(2500);`,
  },
  { name: "details", at: "/", act: tool("Details") },
  {
    name: "details-end",
    at: "/",
    act: `await press("Details"); await wait(200); document.querySelector(".scene-check > summary").click(); await wait(200); const pane = document.querySelector(".document-tool:not([hidden])"); const close = document.querySelector(".document-tools-close"); const x = close.getBoundingClientRect(); for (let y = 0; y < pane.scrollHeight; y += 12) { pane.scrollTo(0, y); const under = document.elementsFromPoint(x.left + 2, x.top + x.height / 2).find((e) => !close.contains(e))?.closest("a, button, select, input, textarea"); if (under) throw new Error("the ✕ covers " + (under.ariaLabel ?? under.textContent)); }`,
  },
  {
    name: "links-cite",
    at: "/",
    act: `await select(1, 4, 60); await press("Cite"); await wait(300);`,
  },
  {
    // The form was left open in the closed panel. Typing now must not
    // replace the words selected.
    name: "links-cite-again",
    at: "/",
    act: `await select(1, 4, 60); await press("Cite"); await wait(300); await press("Close"); await wait(100); await select(2, 4, 30); await press("Cite"); await wait(300); if (document.activeElement?.name !== "title") throw new Error("the caret stayed in the prose");`,
  },
  { name: "check-scene", at: "/", act: tool("Check scene") },
  {
    name: "article-cite",
    at: "/world?at=actor:ardelia",
    act: `await select(0, 4, 40); await press("Cite"); await wait(300); const field = document.activeElement; if (field?.name !== "title" || field.getBoundingClientRect().bottom > innerHeight) throw new Error("the citation is not in reach");`,
  },
  {
    name: "article-link-scene",
    at: "/world?at=actor:ardelia",
    act: `await press("Link a scene"); await wait(200);`,
  },
  { name: "scratchpad", at: "/scratchpad" },
  { name: "trash", at: "/trash" },
  {
    // Whichever way the page offers to move its scene to Trash.
    name: "trash-items",
    at: "/",
    act: `
      for (const name of ["Night Market", "Undertow"]) {
        const row = [...document.querySelectorAll(".rail a")].find((a) => a.textContent.includes(name));
        row.click();
        await wait(500);
        row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 140, clientY: 200 }));
        await wait(100);
        if (document.querySelector("[role=menu]")) await press("Move to Trash");
        else { await press("Move scene to Trash"); await press("Move " + name + " to Trash"); }
        await wait(300);
      }
      location.hash = "/trash";
      await wait(500);
      document.querySelector(".trash-restore")?.focus();`,
  },
  {
    name: "scratchpad-written",
    at: "/scratchpad",
    write: WRITE_IDEAS,
    act: `${press("Discuss")}
      const word = [...document.querySelectorAll(".scratchpad .page-head .button span")].find((e) => e.textContent === "History");
      if (!word || word.getBoundingClientRect().width < 20) throw new Error("the Scratchpad's History button doesn't show its name");`,
  },
  // Everything Process shows.
  pad("process-dialog", ASK),
  pad(
    "process-sent-details",
    `${ASK} document.querySelector(".process-ask summary").click(); await wait(200);`,
  ),
  pad("process-running", PROCESS("Reading your ideas"), "&stall"),
  pad("process-ready", PROCESS("ready")),
  pad("process-failed", PROCESS("didn’t answer"), "&refuse"),
  pad(
    "process-failed-details",
    `${PROCESS("didn’t answer")} ${press("Details")}`,
    "&refuse",
  ),
  pad("review", REVIEW),
  pad(
    "review-end",
    `${REVIEW} { const list = document.querySelector(".review-dock .document-tool"); list.scrollTop = list.scrollHeight; } await wait(200);`,
  ),
  pad(
    "review-left-out",
    `${REVIEW} ${press("Leave out Orrin Pell")} ${press("Leave out The Bell Stair")}`,
  ),
  pad(
    "review-left-out-needs",
    `${REVIEW} ${press("Leave out The Low Ringers")} [...document.querySelectorAll(".review-dock h3")].find((h) => h.textContent === "Memberships").scrollIntoView({ block: "center" }); await wait(200);`,
  ),
  pad("review-menu", `${REVIEW} ${press("Review actions")}`),
  pad(
    "review-sent",
    `${REVIEW} ${press("Review actions")} ${press("What was sent")}`,
  ),
  pad(
    "review-added",
    `${REVIEW} document.querySelector(".review-foot .button").click(); for (let i = 0; i < 60 && !document.querySelector(".review-dock .run-change"); i++) await wait(50); await wait(200);`,
  ),
  {
    name: "home-review",
    at: "/scratchpad",
    write: WRITE_IDEAS,
    act: `${PROCESS("ready")} location.hash = "#/overview"; await wait(600); document.querySelector("[aria-label='Ideas to look over']").scrollIntoView({ block: "center" }); await wait(200);`,
  },
  { name: "settings", at: "/settings" },
  { name: "timeline", at: "/world?at=timeline" },
  { name: "questions", at: "/world?at=questions" },
  { name: "contradictions", at: "/world?at=contradictions" },
  rules("", RAN),
  // While a rule that never ends still has its two seconds.
  rules(
    "running",
    until(`document.querySelector('[data-status="running"]')`, "a run"),
    RUNNING_WORLD,
  ),
  rules("add", RAN + press("Add rule")),
  rules("finding", RAN + press("Every scene has")),
  rules("error", RAN + press("Tidecraft always")),
  // Someone writes in the code, with the keyboard up where there is one.
  { ...rules("writing", RAN + WRITE_RULE), everywhere: true },
  rules(
    "removed",
    `${RAN} ${press("More actions for Tidecraft")} ${press("Remove rule")}`,
  ),
  { ...rules("", RAN), name: "continuity", at: "/world?at=contradictions" },
  {
    ...rules("", ""),
    name: "continuity-pacing",
    at: "/world?at=contradictions",
    act: `${RAN} ${press("Pacing")} document.querySelector(".pacing").scrollIntoView({ block: "end" }); await wait(200);`,
  },
  { name: "scene-order", at: "/world?at=reader-order" },
  { name: "article", at: "/world?at=actor:ardelia" },
  // A written scene's record: its page, with Details open.
  {
    name: "scene-record",
    at: "/world?at=scene:scene-4-2",
    act: `await wait(300); if (!location.hash.startsWith("#/doc/") || !document.querySelector(".scene-details")) throw new Error("its details did not open");`,
  },
  {
    name: "scene-order-menu",
    at: "/world?at=reader-order",
    act: press("The Winter Seal", "contextmenu"),
  },
  { name: "dossier", ...MARA },
  {
    name: "dossier-era",
    ...MARA,
    act: toEra("After Tide") + BAR_SAYS("After Tide", "0 AT"),
  },
  {
    // The events inside an event unfold where they are.
    name: "dossier-nested",
    ...MARA,
    act: `${toEra("After Tide")} const inner = document.querySelector('[data-event="mirror"] details'); if (inner.open) throw new Error("it is open already"); inner.querySelector("summary").click(); await wait(500); if (inner.querySelector(".era-event").getBoundingClientRect().height < 20) throw new Error("it did not unfold");`,
  },
  {
    name: "dossier-end",
    ...MARA,
    act: `const page = document.querySelector(".page"); page.scrollTop = page.scrollHeight; await wait(900);`,
  },
  {
    name: "dossier-add",
    at: "/world?at=entity:chart-house",
    ...LIVED,
    act: press("Add to the story"),
  },
  // What changed for a thing at each event, and who holds it at the start.
  { name: "dossier-object", at: "/world?at=object:astrolabe", ...LIVED },
  // Notes are the text of an article that has no other, and written in.
  {
    name: "dossier-notes",
    at: "/world?at=actor:corin",
    ...LIVED,
    act: `if (document.querySelector(".article-prose .prose[contenteditable=true]")?.textContent.startsWith("Surveyor") !== true) throw new Error("the notes aren't the text");`,
  },
  { name: "etudes", at: "/world?at=etudes", ...LIVED },
  {
    name: "etudes-story",
    at: "/world?at=etudes",
    ...LIVED,
    act: press("Story"),
  },
  {
    name: "etudes-add",
    at: "/world?at=etudes",
    ...LIVED,
    act: press("Add Etude"),
  },
  {
    name: "etudes-end",
    at: "/world?at=etudes",
    ...LIVED,
    act: `const page = document.querySelector(".page"); page.scrollTop = page.scrollHeight; await wait(500);`,
  },
  { name: "people", at: "/folder?id=starter-people", ...LIVED },
  {
    // The old Cast page's address, which a saved tab may still hold.
    name: "people-from-cast",
    at: "/world?at=cast",
    ...LIVED,
    act: `if (!location.hash.startsWith("#/folder")) throw new Error("the old Cast page went to " + location.hash);`,
  },
  {
    name: "motivation-add",
    at: "/world?at=actor:kesh",
    act: press("Add motivation"),
  },
  { name: "event-add", at: "/world?at=timeline", act: press("Add event") },
  timeline("eras", UNFOLD),
  timeline(
    "table",
    // Too narrow a page has no switch to it.
    `const wide = document.querySelector(".page").clientWidth >= 1080; const offered = !!document.querySelector(".timeline-tools .segmented"); if (wide !== offered) throw new Error("the table is offered on the wrong pages"); if (wide) ${press("Table")}`,
  ),
  timeline("date", `${UNFOLD} ${press("41 to 38 BL")}`),
  timeline(
    "relation",
    `${press("Set date of “The unfired plate")} ${press("Another event")}`,
  ),
  timeline("eras-edit", press("Eras…")),
  timeline("loop", "", LOOPED_WORLD),
  timeline(
    "reference",
    press("The sluice at Low Gate gives way inside The lower town floods"),
  ),
  timeline(
    "reference-undated",
    press("The defenders are counted, and one is missing inside"),
  ),
  // The era a typed date was in counts from another year.
  timeline(
    "date-shifted",
    `${press("1 LY")} ${typeIn(".when-form input.tabular", "5")} ${press("Eras…")} ${typeIn("dialog .rows > li:last-child .era-epoch input", "2")} ${press("Save")} ${press("Set date")}`,
  ),
  timeline("event", `${press("3 nested in The Kiln War")} ${PICK_EVENT}`),
  timeline(
    "event-table",
    `if (document.querySelector(".page").clientWidth >= 1080) { ${press("Table")} } else { ${press("3 nested in The Kiln War")} } ${PICK_EVENT}`,
  ),
  // Only the events of one Etude, each with what it is part of.
  timeline("etude", NARROW),
  timeline(
    "etude-table",
    `${NARROW} if (document.querySelector(".page").clientWidth >= 1080) ${press("Table")}`,
  ),
  timeline(
    "event-changes",
    `${press("3 nested in The Kiln War")} ${PICK_EVENT} const said = [...document.querySelectorAll(".event-editor .change-verb")]; if (!said.some((verb) => verb.textContent === "obtained")) throw new Error("nobody obtained the key"); said[0].scrollIntoView({ block: "center" }); await wait(300);`,
  ),
  timeline(
    "event-when",
    `${press("3 nested in The Kiln War")} ${PICK_EVENT} { const at = document.querySelector(".event-editor .when"); at.click(); await wait(300); if (!document.querySelector(".event-editor .when-form")) throw new Error("no form for the date"); }`,
  ),
  {
    ...timeline("event-add", press("Add a participant")),
    at: "/world?at=event:siege",
  },
  { ...timeline("event-page", ""), at: "/world?at=event:siege" },
  // The narrowest a page gets on the Fold.
  timeline("beside", `${UNFOLD} ${BESIDE}`),
  {
    name: "question-add",
    at: "/world?at=questions",
    act: press("Add question"),
  },
  { name: "article-place", at: "/world?at=entity:salt-gate" },
  {
    name: "article-fact",
    at: "/world?at=actor:ardelia",
    act: press("Add fact"),
  },
  {
    name: "article-row-menu",
    at: "/world?at=actor:ardelia",
    act: press("More actions for Ardelia is Aldric's sister."),
  },
  { name: "event", at: "/world?at=event:sealing" },
  { name: "drive", at: "/world?at=drive:keep-shut" },
  { name: "fact", at: "/world?at=fact:ardelia-sister" },
  { name: "quantity", at: "/world?at=count:lamps" },
  { name: "question", at: "/world?at=open-question:who-lit-lamps" },
  { name: "record-gone", at: "/world?at=drive:gone" },
  ...[
    "timeline",
    "etudes",
    "questions",
    "contradictions",
    "reader-order",
    "rules",
  ].map(
    (view): Shot => ({
      name: `empty-${view}`,
      at: `/world?at=${view}`,
      empty: true,
    }),
  ),
  { name: "book", at: "/book?id=ninefold%3Abook-one" },
  { name: "chapter", at: "/chapter?id=ninefold%3Achapter-IV" },
  {
    name: "book-details",
    at: "/book?id=ninefold%3Abook-one",
    act: `${press("Details")} document.querySelector(".page-details")?.scrollIntoView();`,
  },
  {
    name: "book-new",
    at: "/book?id=ninefold%3Abook-one",
    act: press("New scene or chapter in Book One"),
  },
  {
    name: "chapter-row-menu",
    at: "/chapter?id=ninefold%3Achapter-IV",
    act: press("Actions for Night Market"),
  },
  {
    name: "chapter-typing",
    at: "/chapter?id=ninefold%3Achapter-IV",
    act: `const f = document.querySelector(".collection-page [data-kind=passage] textarea"); f.focus(); document.execCommand("insertText", false, "Ardelia finds the door the keepers sealed, and the keeper who sealed it.");`,
  },
  { name: "folder", at: "/folder?id=starter-people" },
  { name: "home-menu", at: "/overview", act: press("World actions") },
  {
    name: "download",
    at: "/overview",
    act: press("World actions") + press("Download manuscript…"),
  },
  { name: "empty-home", at: "/overview", empty: true },
  { name: "versions", at: "/overview", empty: true, act: press("Worldlines") },
  {
    name: "versions-two",
    at: "/overview",
    empty: true,
    act: `${press("Worldlines")} ${press("New worldline")}
      document.querySelector(".versions-form input").value = "What if she stays";
      document.querySelector(".versions-form [type=submit]").click();
      await wait(900);`,
  },
  {
    name: "versions-moment",
    at: "/overview",
    empty: true,
    act: `${press("Worldlines")}
      document.querySelector(".versions-row").click();
      await wait(300);
      ${press("See the world then")} ${press("Name this moment")}`,
  },
  {
    name: "world-menu",
    at: "/overview",
    empty: true,
    act: SIDEBAR + press("Switch worlds"),
  },
  {
    name: "worlds",
    at: "/overview",
    empty: true,
    act: SIDEBAR + press("Switch worlds") + press("Manage worlds…"),
  },
  {
    name: "world-actions",
    at: "/overview",
    empty: true,
    act:
      SIDEBAR +
      press("Switch worlds") +
      press("Manage worlds…") +
      press("Actions for"),
  },
  {
    name: "tree-start",
    at: "/overview",
    empty: true,
    act: SIDEBAR + press("New story tree"),
  },
  {
    name: "tree-idea",
    ...PIECES,
    act:
      openPiece("g") +
      typeIn(".tree-next textarea", "The town buys its bells back"),
  },
  { name: "tree", ...PIECES, act: openPiece("g") },
  { name: "tree-fork", ...PIECES, act: openPiece("d") },
  { name: "tree-outline", ...PIECES, act: openPiece("g") + OUTLINE },
  { name: "tree-row-menu", ...PIECES, act: pieceMenu("f") },
  {
    name: "tree-menu",
    ...PIECES,
    act: openPiece("f") + PIECE_MENU,
  },
  {
    name: "tree-asking",
    ...PIECES,
    act: openPiece("f") + press("Change the idea and write it"),
  },
  { name: "tree-edit", ...PIECES, act: openPiece("g") + press("Edit") },
  {
    name: "tree-rename",
    ...PIECES,
    act: openPiece("f") + PIECE_MENU + press("RenameF2"),
  },
  {
    name: "tree-folded",
    ...PIECES,
    act: openPiece("d") + pieceMenu("d") + press("Fold"),
  },
  { name: "tree-deleted", ...PIECES, act: openPiece("f") + press("Delete") },
  {
    name: "tree-deleted-list",
    ...PIECES,
    act: `${openPiece("f")} ${press("Delete")} ${OUTLINE} for (let i = 0; i < 100 && !document.querySelector(".tree-deleted summary"); i++) await wait(20); document.querySelector(".tree-deleted summary").click();`,
  },
  { name: "tree-failed", ...PIECES, act: openPiece("g") + press("Regenerate") },
  {
    name: "tree-new-start",
    ...PIECES,
    act: openPiece("g") + OUTLINE + press("New start"),
  },
  {
    name: "tree-sent",
    ...PIECES,
    act: openPiece("f") + PIECE_MENU + press("What was sent"),
  },
  ...CO_AUTHOR,
  ...SIMULATE,
  { name: "settings-worlds", at: "/settings?section=worlds" },
  // The demo keeps nothing, so only a world of its own can be at risk.
  { name: "storage-notice", at: "/overview", empty: true },
  {
    name: "storage-notice-dismissed",
    at: "/settings?section=worlds",
    empty: true,
    act: `await press("Dismiss"); if (document.querySelector(".storage-notice")) throw new Error("the notice stayed");`,
  },
  { name: "settings-role", at: "/settings?section=writing" },
  {
    // A llama.cpp server, with XTC and DRY open because one is in use.
    name: "settings-samplers",
    at: "/settings?section=writing",
    empty: true,
    seed: `localStorage.setItem("worldcrafter:" + new URLSearchParams(location.search).get("world") + ":backend-profile", ${JSON.stringify(JSON.stringify({ name: "Local", kind: "llamacpp", baseUrl: "http://localhost:8080/v1", model: "local", sampler: { temperature: 0.8, min_p: 0.05, dry_multiplier: 0.8 } }))})`,
    act: `document.querySelector(".sampler-grid").scrollIntoView();`,
  },
  {
    name: "settings-role-changed",
    at: "/settings?section=defaults",
    act: typeIn("[data-section=defaults] input[inputmode=decimal]", "0.8"),
  },
  {
    name: "settings-role-problem",
    at: "/settings?section=defaults",
    act: `${typeIn("[data-section=defaults] input[inputmode=decimal]", "warm")} document.querySelector("[data-section=defaults] input[inputmode=decimal]").blur();`,
  },
  {
    name: "settings-provider",
    at: "/settings",
    act: press("Edit Demo model"),
  },
  { name: "settings-add", at: "/settings", act: press("Add provider") },
  {
    name: "settings-picker",
    at: "/settings",
    act: `document.querySelector(".model-picker")?.click();`,
  },
  { name: "import", at: "", bare: "import" },
  {
    name: "import-preview",
    at: "",
    bare: "import",
    act: `const input = document.querySelector("input[type=file]"); const files = new DataTransfer(); files.items.add(new File([${JSON.stringify(WORLD_FILE)}], "The Lighthouse.json")); input.files = files.files; input.dispatchEvent(new Event("change", { bubbles: true }));`,
  },
  { name: "find", at: "/overview", act: press("Find") },
  // The sidebar: its menus, a name being edited, and its far end.
  { name: "sidebar", at: "/overview", act: SIDEBAR },
  { name: "scene-row-menu", at: "/", act: SIDEBAR + menuOn("scene:") },
  { name: "sidebar-chapter-menu", at: "/", act: SIDEBAR + menuOn("chapter:") },
  { name: "book-row-menu", at: "/", act: SIDEBAR + menuOn("book:") },
  {
    name: "folder-row-menu",
    at: "/",
    act: SIDEBAR + WORLD_HALF + menuOn("folder:"),
  },
  {
    name: "find-results",
    at: "/overview",
    act: `${press("Find")}
      type(document.querySelector(".find-dialog input"), "ardelia");`,
  },
  {
    name: "move-to-chapter",
    at: "/",
    act: SIDEBAR + menuOn("scene:") + press("Move to chapter"),
  },
  {
    name: "manuscript-add",
    at: "/",
    act: SIDEBAR + press("New scene or chapter"),
  },
  {
    name: "world-add",
    at: "/",
    act: SIDEBAR + WORLD_HALF + press("New article or folder"),
  },
  {
    name: "rename",
    at: "/",
    act: SIDEBAR + menuOn("chapter:") + press("Rename"),
  },
  {
    name: "delete-chapter",
    at: "/",
    act: SIDEBAR + menuOn("chapter:") + press("Delete chapter…"),
  },
  {
    name: "deleted-chapter",
    at: "/",
    act:
      SIDEBAR +
      menuOn("chapter:") +
      press("Delete chapter…") +
      press("Delete chapter"),
  },
  {
    name: "moved",
    at: "/",
    act:
      SIDEBAR +
      menuOn("scene:") +
      press("Move to chapter") +
      `[...document.querySelectorAll("[role^=menuitem]")].find((i) => i.textContent.trim() === "Chapter IV").click(); await wait(500);`,
  },
  {
    name: "rename-refused",
    at: "/overview",
    empty: true,
    act: `${SIDEBAR} ${press("New scene or chapter")} ${press("New chapter")} await wait(500); ${REFUSE} await typeIn(".rail .inline-rename", "The Winter Seal"); ${ENTER} await wait(600);`,
  },
  {
    name: "row-refused",
    at: "/overview",
    empty: true,
    act: `${SIDEBAR} ${press("New scene or chapter")} ${press("New book")} await wait(500); ${ENTER} await wait(300); ${menuOn("book:")} ${press("New chapter")} await wait(500); ${ENTER} document.querySelector('[data-row^="book:"] a').click(); await wait(500); document.querySelector('.object-row a').focus(); ${key("F2")} await wait(200); ${REFUSE} await typeIn(".object-row .inline-rename", "The Winter Seal"); ${ENTER} await wait(600);`,
  },
  { name: "sidebar-scene", at: "/", act: SIDEBAR },
  { name: "sidebar-world", at: "/world?at=actor:ardelia", act: SIDEBAR },
  {
    name: "sidebar-empty-folders",
    at: "/world?at=contradictions",
    act: `${SIDEBAR} document.querySelector('[data-row="container:empty-folders"] .rail-link')?.click(); await wait(200); const s = document.querySelector(".rail-scroll"); s.scrollTop = s.scrollHeight;`,
  },
  {
    name: "sidebar-books",
    at: "/world?at=questions",
    act: `${SIDEBAR} ${press("New scene or chapter")} ${press("New book")} await wait(400); await typeIn(".rail .inline-rename", "The Second Archive, a title too long for its row"); ${ENTER} ${menuOn("book:")} ${key("Escape")}`,
  },
  {
    name: "sidebar-folded",
    at: "/overview",
    act: `${SIDEBAR} for (const fold of [...document.querySelectorAll('[data-row^="chapter:"] .rail-fold')]) fold.click(); ${press("Story trees")}`,
  },
];

const HELPERS = `
const ideas = async () => {
  const end = () => document.querySelector(".what-next");
  for (let i = 0; i < 40 && !end(); i++) await wait(50);
  [...end().querySelectorAll("button")].find((b) => b.textContent.trim() === "Suggest").click();
  for (let i = 0; i < 100 && !end().textContent.includes("Suggest others"); i++) await wait(100);
  end().scrollIntoView({ block: "nearest" });
};
const type = (field, text) => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value").set.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const select = async (block, from, to) => {
  const prose = document.querySelector(".prose");
  prose.focus({ preventScroll: true });
  const at = (offset) => {
    const walk = document.createTreeWalker(prose.children[block], NodeFilter.SHOW_TEXT);
    let node = walk.nextNode();
    while (node && (offset > node.length || node.parentElement.closest("[contenteditable=false]"))) {
      if (!node.parentElement.closest("[contenteditable=false]")) offset -= node.length;
      node = walk.nextNode();
    }
    return [node, offset];
  };
  const range = document.createRange();
  range.setStart(...at(from));
  range.setEnd(...at(to));
  const selection = getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  await wait(300);
};
const caret = (block) => select(block, 4, 4);
const visible = (el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
const typeIn = async (selector, text) => {
  const field = document.querySelector(selector);
  if (!field) throw new Error("No field: " + selector);
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value").set.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.focus();
};
const press = async (label, kind) => {
  for (let i = 0; i < 40; i++) {
    const all = [...document.querySelectorAll("button,a,summary,.segmented label,[role=button],[role=treeitem],[role^=menuitem]")].filter((el) => visible(el) && !el.disabled);
    const named = (test) => all.find((el) => test((el.getAttribute("aria-label") ?? "").trim()) || test((el.textContent ?? "").trim()));
    // An exact name wins, so "Discuss" is never "Discussions".
    const found = named((name) => name === label) ?? named((name) => name.startsWith(label));
    if (found) {
      found.scrollIntoView({ block: "nearest" });
      // A list still scrolling closes the menu this opens.
      await new Promise((r) => setTimeout(r, 50));
      if (kind === "contextmenu") { const b = found.getBoundingClientRect(); found.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.left + 40, clientY: b.bottom })); }
      else found.click();
      await new Promise((r) => setTimeout(r, 350));
      return;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("No control: " + label);
};
const menuOn = async (key) => {
  const row = [...document.querySelectorAll("[data-row]")].find((r) => r.dataset.row.startsWith(key));
  row.scrollIntoView({ block: "center" });
  await new Promise((r) => setTimeout(r, 100));
  const b = row.getBoundingClientRect();
  row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.left + 96, clientY: b.bottom }));
  await new Promise((r) => setTimeout(r, 200));
};`;

for (const { name } of screens)
  mkdirSync(join(folder, name), { recursive: true });
const only = values.only?.split(",");
const unknown = only?.filter((name) => !SHOTS.some((s) => s.name === name));
if (unknown?.length)
  throw new Error(
    `No page is called ${unknown.join(" or ")}. There are: ${SHOTS.map((s) => s.name).join(", ")}`,
  );
const wanted = SHOTS.filter((s) => !only || only.includes(s.name));
const server = serveApp();
let failed = false;

/** What the router says when a page throws. */
const BROKE = `(async () => {
  const show = [...document.querySelectorAll("button")].find((b) => b.textContent === "Show Error");
  show?.click();
  await new Promise((r) => setTimeout(r, show ? 100 : 0));
  return show ? document.body.innerText.slice(0, 400) : "";
})()`;

/** Scrolls down, and remembers the paragraph a third of the way down. */
const READ = `(() => {
  const page = document.querySelector(".page");
  page.scrollTop = page.scrollHeight / 3;
  const box = page.getBoundingClientRect();
  const at = box.top + box.height / 3;
  const lines = [...document.querySelectorAll(".prose > *")];
  window.reading = lines.find((e) => e.getBoundingClientRect().bottom > at) ?? lines.at(-1);
  // A big window can hold the whole of it.
  const fits = page.scrollHeight <= page.clientHeight;
  return (fits || page.scrollTop > 0) && window.reading !== undefined;
})()`;
const STILL_READ = `(() => {
  const box = document.querySelector(".page").getBoundingClientRect();
  const line = window.reading.getBoundingClientRect();
  return line.top < box.top + box.height * 0.6 && line.bottom > box.top;
})()`;

/** The message box, wholly in the window. */
const BOX_SEEN = `(() => {
  const box = document.querySelector(".co-author .composer")?.getBoundingClientRect();
  return !box || (box.top >= 0 && box.bottom <= innerHeight && box.right <= innerWidth);
})()`;

/**
 * What can be seen but not pressed, because something lies over its middle. A
 * bar that stays put while the page scrolls under it may cover what it likes.
 * In whole pixels, as the browser finds what is at a point.
 */
const COVERED = `JSON.stringify([...document.querySelectorAll(":is(.page, .co-author, .masthead) :is(button, a[href], input, select, textarea, summary)")].flatMap((control) => {
  if (!control.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || control.disabled) return [];
  const b = control.getClientRects()[0];
  if (!b || b.width < 8 || b.height < 8) return [];
  const x = Math.floor(b.x + b.width / 2), y = Math.floor(b.y + b.height / 2);
  for (let up = control.parentElement; up; up = up.parentElement) {
    const box = up.getBoundingClientRect();
    if (getComputedStyle(up).overflow !== "visible" && (x < box.left || x >= box.right || y < box.top || y >= box.bottom)) return [];
  }
  const hit = document.elementFromPoint(x, y);
  if (!hit || hit.contains(control) && hit.matches("label") || control.contains(hit) || hit.closest("label")?.contains(control)) return [];
  for (let up = hit; up && !up.contains(control); up = up.parentElement)
    if (["sticky", "fixed"].includes(getComputedStyle(up).position)) return [];
  return [(control.getAttribute("aria-label") || control.textContent || control.name || control.tagName).trim().slice(0, 40) + " under " + hit.tagName.toLowerCase() + "." + hit.className];
}))`;

/** Beats at rest whose sentence is printed over the one before. */
const CROSSED = `JSON.stringify([...document.querySelectorAll(".beat:not(:hover) > .beat-name")].flatMap((name, i, all) => {
  const last = all[i - 1];
  return last && last.checkVisibility() && last.getBoundingClientRect().bottom > name.getBoundingClientRect().top ? [last.value.slice(0, 40)] : [];
}))`;

async function take({ page }: Chrome, shot: Shot, screen: Screen) {
  await page.send("Emulation.setDeviceMetricsOverride", {
    width: screen.width,
    height: screen.height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  // A finger for a pointer, so the 44px targets show.
  await page.send("Emulation.setTouchEmulationEnabled", {
    enabled: screen.touch,
  });
  const query = shot.bare ?? (shot.empty ? "" : `demo${shot.query ?? ""}`);
  const url = `http://127.0.0.1:${server.port}/${query && `?${query}`}${shot.at && `#${shot.at}`}`;
  await page.send("Page.navigate", { url: "about:blank" });
  // What the last one folded, deleted or typed is no part of this one.
  await page.send("Storage.clearDataForOrigin", {
    origin: new URL(url).origin,
    storageTypes: "indexeddb,local_storage",
  });
  await page.send("Page.navigate", { url });
  const open = () =>
    page.until(
      `document.querySelector("${shot.bare ? "main h1" : ".workspace .pane"}") !== null`,
      `${shot.name} to open`,
    );
  await open();
  if (shot.seed) {
    await page.until(
      `new URLSearchParams(location.search).has("world")`,
      "a world to fill",
    );
    await page.evaluate(shot.seed);
    await page.evaluate("location.reload()");
    await sleep(500);
    await open();
  }
  await page.evaluate("document.fonts.ready.then(() => true)");
  await sleep(shot.query?.includes("generate") ? 2500 : 500);
  // Text still streaming in moves what is under it, and that is right.
  if (shot.query?.includes("generate"))
    await page.until(
      `document.querySelector(".ai-segment[data-status=generating]") === null`,
      "the text to be written",
    );
  if (shot.write)
    await page.evaluate(`(async () => { ${HELPERS} ${shot.write} })()`);
  if (shot.keepsLine && !(await page.evaluate(READ)))
    throw new Error(
      `there is no prose to scroll. ${await page.evaluate(BROKE)}`,
    );
  // A picture of where it stopped says why better than its error does.
  let stopped: unknown;
  if (shot.act)
    try {
      await page.evaluate(`(async () => { ${HELPERS} ${shot.act} })()`);
    } catch (cause) {
      stopped = cause;
    }
  await sleep(250);
  // Before the checks, so a page that fails one can be looked at.
  const { result } = (await page.send("Page.captureScreenshot", {
    format: "png",
  })) as { result: { data: string } };
  writeFileSync(
    join(folder as string, screen.name, `${shot.name}.png`),
    Buffer.from(result.data, "base64"),
  );
  const broke = await page.evaluate(BROKE);
  if (broke) throw new Error(`the app broke: ${broke}`);
  if (stopped) throw stopped;
  // Nothing should reach below the window: a focused field would drag the
  // whole app up with it.
  const lifted = await page.evaluate("document.documentElement.scrollTop");
  if (typeof lifted === "number" && lifted > 0 && !shot.bare)
    throw new Error(`the whole app scrolled up ${lifted}px`);
  const tall = await page.evaluate(
    "document.documentElement.scrollHeight - innerHeight",
  );
  if (typeof tall === "number" && tall > 0 && !shot.bare)
    throw new Error(`the document is ${tall}px taller than the window`);
  const wide = await page.evaluate(
    "document.documentElement.scrollWidth - document.documentElement.clientWidth",
  );
  if (typeof wide === "number" && wide > 0)
    throw new Error(`the page scrolls ${wide}px sideways`);
  // The window can't show either of these: the page scrolls inside it, and
  // the frame is only cut off.
  const inside = await page.evaluate(
    `Math.max(0, ...[...document.querySelectorAll(".page")].map((page) => page.scrollWidth - page.clientWidth))`,
  );
  if (typeof inside === "number" && inside > 0)
    throw new Error(`the page scrolls ${inside}px sideways in its pane`);
  const frame = await page.evaluate(
    `(() => { const frame = document.querySelector(".workspace"); return frame ? frame.scrollHeight - frame.clientHeight : 0; })()`,
  );
  // A label that is only read out is 1px high wherever it stands.
  if (typeof frame === "number" && frame > 1 && !shot.bare)
    throw new Error(`the frame can be scrolled ${frame}px up`);
  const crossed = await page.evaluate(CROSSED);
  if (crossed !== "[]")
    throw new Error(`beats run into each other: ${crossed}`);
  // What was opened over the page is meant to cover it.
  if (!shot.act) {
    const covered = await page.evaluate(COVERED);
    if (covered !== "[]") throw new Error(`can't be pressed: ${covered}`);
  }
  if (shot.keepsLine && !(await page.evaluate(STILL_READ)))
    throw new Error("the line being read went out of sight");
  if (!(await page.evaluate(BOX_SEEN)))
    throw new Error("the co-author's message box is out of sight");
}

const PATIENCE = 20_000;

async function browser(): Promise<Chrome> {
  const chrome = await openChrome("about:blank", "1440,900");
  // Three Chromes can't all have the window focus, and without it no focus
  // event fires: what shows at the caret never would.
  await chrome.page.send("Emulation.setFocusEmulationEnabled", {
    enabled: true,
  });
  // Chrome starts to promise lasting storage once a site has been used enough,
  // which part of the way through a run would take the notice about it away.
  // It takes the script without `Page.enable`, and then never runs it.
  await chrome.page.send("Page.enable", {});
  await chrome.page.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `StorageManager.prototype.persist = StorageManager.prototype.persisted = async () => false;`,
  });
  return chrome;
}

/** One Chrome working through its share; a stuck page gets a new one. */
async function worker(queue: [Screen, Shot][]) {
  let chrome = await browser();
  try {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [screen, shot] = next;
      const name = join(screen.name, shot.name);
      let late: Timer | undefined;
      const stuck = new Promise<"stuck">((resolve) => {
        late = setTimeout(() => resolve("stuck"), PATIENCE);
      });
      try {
        const work = take(chrome, shot, screen);
        work.catch(() => {});
        if ((await Promise.race([work, stuck])) === "stuck") {
          failed = true;
          console.error(`${name}: stuck for ${PATIENCE / 1000}s`);
          await chrome.close();
          chrome = await browser();
        }
      } catch (cause) {
        failed = true;
        console.error(`${name}: ${String(cause).slice(0, 600)}`);
      } finally {
        clearTimeout(late);
      }
    }
  } finally {
    await chrome.close();
  }
}

const queue = screens.flatMap((screen) =>
  wanted
    .filter((shot) => !screen.some || shot.everywhere)
    .map((shot): [Screen, Shot] => [screen, shot]),
);
const count = queue.length;
await Promise.all([worker(queue), worker(queue), worker(queue)]);
server.stop(true);
console.log(`${count} shots in ${folder}`);
process.exit(failed ? 1 : 0);
