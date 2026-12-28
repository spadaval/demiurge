/**
 * Tries a scene's beats in headless Chrome, against the built app, in a 4K
 * window with the mouse and on the Fold's inner display with a finger
 * (worldcrafter-vrfy). It guards what the tests can't see without layout or a
 * real caret: the headers over the text change nothing about writing it (the
 * same keys in Text, where there are none, leave the same text and caret, and
 * no line of it moves), hidden text is never typed in or lost, a beat dragged
 * or moved by keyboard is one Ctrl+Z and one Redo, and all of it is there after
 * a reload. The scene has beats with text, with a model's text and with none,
 * and a paragraph of no beat.
 *
 * Run `bun run build` first, then `bun run check:beats`. With a folder as its
 * argument it saves a screenshot of each step there. `--measure` only times
 * opening and typing in a scene of 30 beats and 150 paragraphs, and `--build
 * <folder>` does it on another build.
 */
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { Trial } from "./beat-editor-trial-page";
import {
  drag,
  isTouched,
  key,
  openChrome,
  press,
  saveShot,
  serveApp,
  setWidth,
  sleep,
} from "./chrome";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { measure: { type: "boolean" }, build: { type: "string" } },
});
const [folder] = positionals;
const quoted = JSON.stringify;
const built = await Bun.build({
  entrypoints: [
    fileURLToPath(new URL("beat-editor-trial-page.ts", import.meta.url)),
  ],
  target: "browser",
  format: "iife",
});
const inPage = await built.outputs[0]?.text();

const [ALT, CTRL, SHIFT] = [1, 2, 8];
const PROSE = `document.querySelector('.prose[contenteditable="true"]')`;
/** Each paragraph's words, in order. */
const WORDS = `[...${PROSE}.querySelectorAll('[data-slate-node="element"]')].filter((e) => !e.querySelector('[data-slate-node="element"]')).map((e) => [...e.querySelectorAll("[data-slate-string]")].map((s) => s.textContent).join(""))`;
/** The paragraph the caret is in, and where in its words. */
const CARET = `(() => {
  const { focusNode, focusOffset, isCollapsed } = getSelection();
  if (!${PROSE}.contains(focusNode)) return "not in the prose";
  const all = [...${PROSE}.querySelectorAll('[data-slate-node="element"]')].filter((e) => !e.querySelector('[data-slate-node="element"]'));
  return all.findIndex((e) => e.contains(focusNode)) + ":" + focusOffset + (isCollapsed ? "" : " selecting");
})()`;
const card = (name: string) =>
  `[...document.querySelectorAll(".beat")].find((b) => b.getAttribute("aria-label") === ${quoted(name)})`;
const labelled = (label: string) =>
  `[...document.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === ${quoted(label)})`;
const called = (name: string) =>
  `[...document.querySelectorAll("button, label")].find((b) => b.offsetWidth > 0 && b.textContent.trim() === ${quoted(name)})`;
const NAMES = `[...document.querySelectorAll(".beat-name")].map((n) => n.value).join("|")`;

/** What is wrong with where the headers stand. */
const LAID_OUT = (touch: boolean) => `(() => {
  const wrong = [];
  const over = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  if (document.documentElement.scrollWidth > innerWidth) wrong.push("the window scrolls sideways");
  const page = document.querySelector(".page");
  if (page.scrollWidth > page.clientWidth) wrong.push("the page scrolls sideways");
  const beats = [...document.querySelectorAll(".beat")];
  const text = [...document.querySelectorAll(".prose [data-slate-string]")].filter((s) => s.checkVisibility()).flatMap((s) => [...s.getClientRects()]);
  for (const beat of beats) {
    const at = beat.getBoundingClientRect();
    const name = beat.getAttribute("aria-label");
    if (text.some((line) => over(at, line))) wrong.push(name + " covers words");
    if (beats.some((other) => other !== beat && over(at, other.getBoundingClientRect()))) wrong.push(name + " covers another beat");
    for (const control of beat.querySelectorAll("button, a, select")) {
      const box = control.getBoundingClientRect();
      if (box.width === 0) continue;
      if (box.left < 0 || box.right > innerWidth) wrong.push(control.ariaLabel + " is off the page");
      const enough = control.matches("a, .text-action") ? 0 : 43.5;
      if (${touch} && (box.height < 43.5 || box.width < enough)) wrong.push((control.ariaLabel ?? control.textContent) + " is " + Math.round(box.width) + " by " + Math.round(box.height) + "px");
    }
  }
  return [...new Set(wrong)];
})()`;

const ready = `!!document.querySelector("#sidebar") && new URLSearchParams(location.search).has("world")`;

async function openWorld(origin: string, width: number) {
  const chrome = await openChrome(`${origin}/#/trash`, "1400,900");
  const { page } = chrome;
  const load = async () => {
    await page.until(ready, "the app");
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
  await setWidth(page, width);
  await load();
  await page.evaluate("trial.seed()");
  return { page, reload, close: chrome.close };
}

async function tryAt(origin: string, width: number): Promise<string[]> {
  const { page, reload, close } = await openWorld(origin, width);
  const touch = isTouched(width);
  const problems: string[] = [];
  let step = "the start";
  let shots = 0;
  const wrong = (what: string) => problems.push(`${width}px, ${step}: ${what}`);
  const same = (what: string, found: unknown, wanted: unknown) => {
    if (quoted(found) !== quoted(wanted))
      wrong(`${what} is ${quoted(found)}, not ${quoted(wanted)}`);
  };
  const looked = async () => {
    for (const what of (await page.evaluate(LAID_OUT(touch))) as string[])
      wrong(what);
    await saveShot(
      page,
      folder,
      `beats-${width}-${String(++shots).padStart(2, "0")}-${step.replaceAll(" ", "-")}`,
    );
  };
  const tap = async (element: string) => {
    await page.until(`!!(${element})`, element);
    await page.evaluate(`(${element}).scrollIntoView({ block: "center" })`);
    await sleep(60);
    await press(page, element, touch);
  };
  const words = () => page.evaluate(WORDS) as Promise<string[]>;
  const caret = () => page.evaluate(CARET);
  const stored = () =>
    page.evaluate("trial.stored()") as ReturnType<Trial["stored"]>;
  const goTo = async () => {
    await page.evaluate(`location.hash = "#/doc/doc-arrival"; true`);
    await page.until(
      `!!${PROSE} && document.fonts.status === "loaded" && (${WORDS}).length >= 5`,
      "the scene",
    );
    await sleep(300);
  };
  const view = async (name: "Beats" | "Both" | "Text") => {
    await tap(called(name));
    await page.until(
      `document.querySelector(".sheet").dataset.view === ${quoted(name.toLowerCase())}`,
      name,
    );
    await sleep(150);
  };
  /** Puts the caret in a paragraph's words, through the browser. */
  const caretTo = async (block: number, offset: number) => {
    await page.evaluate(`(() => {
      const all = [...${PROSE}.querySelectorAll('[data-slate-node="element"]')].filter((e) => !e.querySelector('[data-slate-node="element"]'));
      const text = all[${block}].querySelector("[data-slate-string]").firstChild;
      ${PROSE}.focus();
      getSelection().collapse(text, ${offset});
      text.parentElement.scrollIntoView({ block: "center" });
    })()`);
    // Slate reads the browser's caret at most once in 100 ms.
    await sleep(160);
  };
  const type = async (text: string) => {
    await page.send("Input.insertText", { text });
    await sleep(120);
  };
  const undo = () => key(page, "z", { modifiers: CTRL });
  const redo = () =>
    key(page, "Z", {
      modifiers: CTRL + SHIFT,
      code: "KeyZ",
      windowsVirtualKeyCode: 90,
    });
  /** The scene-wide undo, until the text is as it was. */
  const undoTo = async (wanted: readonly string[]) => {
    for (let i = 0; i < 5 && quoted(await words()) !== quoted(wanted); i++) {
      await undo();
      await sleep(80);
    }
    same("the text after Ctrl+Z", await words(), wanted);
  };
  const orderIs = async (what: string, names: string, text?: string) => {
    await page
      .until(`${NAMES} === ${quoted(names)}`, names)
      .catch(async () =>
        same(`the order after ${what}`, await page.evaluate(NAMES), names),
      );
    if (text !== undefined)
      same(
        `the text's order after ${what}`,
        (await words()).map((line) => line.slice(0, 4)).join("|"),
        text,
      );
  };

  /** The same keys and what they leave, wherever there are headers or not. */
  const write = async () => {
    const before = await words();
    const found: Record<string, unknown> = {};
    const walk = async (
      from: [number, number],
      name: string,
      times: number,
    ) => {
      await caretTo(...from);
      const path = [];
      for (let i = 0; i < times; i++) {
        await key(page, name);
        path.push(await caret());
      }
      return path;
    };
    const longest = before[3]?.length ?? 0;
    found.down = await walk([0, 4], "ArrowDown", 9);
    found.up = await walk([4, 4], "ArrowUp", 9);
    found.right = await walk(
      [2, (before[2]?.length ?? 0) - 1],
      "ArrowRight",
      3,
    );
    found.left = await walk([3, 1], "ArrowLeft", 3);
    found.home = await walk([3, 9], "Home", 1);
    found.end = await walk([2, 9], "End", 1);
    // Beside a header: from a paragraph's own edge into the one across it.
    await caretTo(3, 0);
    await key(page, "Home");
    await key(page, "ArrowLeft");
    found.acrossUp = await caret();
    await caretTo(2, 3);
    await key(page, "End");
    await key(page, "ArrowRight");
    found.acrossDown = await caret();
    await type("X");
    found.typed = await words();
    await undoTo(before);
    // At the start of a beat's first paragraph.
    await caretTo(3, 0);
    await key(page, "Backspace");
    await sleep(120);
    found.joined = [await words(), await caret()];
    await undoTo(before);
    // From inside one beat to inside another.
    await caretTo(1, 3);
    for (let i = 0; i < 3; i++)
      await key(page, "ArrowDown", { modifiers: SHIFT });
    found.selected = [
      await page.evaluate("getSelection().toString().replace(/\\s+/g, ' ')"),
      await caret(),
    ];
    await sleep(120);
    await type("Cut. ");
    found.replaced = await words();
    await undoTo(before);
    await caretTo(longest > 0 ? 3 : 0, longest);
    await type(" Mine.");
    found.appended = await words();
    await undoTo(before);
    return found;
  };
  const LINES = `[...${PROSE}.children].map((b) => { const at = b.getBoundingClientRect(); const page = document.querySelector(".sheet").getBoundingClientRect(); return [at.left - page.left, at.top - page.top, at.width, at.height].map(Math.round).join(); })`;

  try {
    step = "without beats";
    await reload();
    await goTo();
    await view("Text");
    const start = await words();
    const lines = await page.evaluate(LINES);
    await page.evaluate(`location.hash = "#/trash"; true`);
    await page.evaluate("trial.plan()");
    await reload();
    await goTo();

    step = "text alone";
    same("where each paragraph stands", await page.evaluate(LINES), lines);
    same(
      "what there is of the beats",
      await page.evaluate(`document.querySelectorAll(".beats").length`),
      0,
    );
    const plain = await write();
    await looked();

    step = "both";
    await view("Both");
    await page.until(
      `document.querySelectorAll(".beat").length === 5`,
      "beats",
    );
    await looked();
    const beside = await write();
    for (const [name, wanted] of Object.entries(plain))
      same(name, beside[name], wanted);

    step = "folded with the caret in it";
    await caretTo(0, 6);
    await tap(labelled("Hide the text of The bells ring."));
    await sleep(150);
    const SHOWN = `[...${PROSE}.children].filter((b) => b.checkVisibility()).length`;
    same("how many paragraphs show", await page.evaluate(SHOWN), 3);
    await type("LOST");
    await key(page, "Backspace");
    same("the text", await words(), start);
    await looked();
    await sleep(1200);
    await reload();
    await goTo();
    same("how many show after a reload", await page.evaluate(SHOWN), 3);
    same("the text after a reload", await words(), start);

    step = "opened from beside it";
    await caretTo(2, 0);
    await key(page, "Backspace");
    await page.until(`${SHOWN} === 4`, "the joined text to show");
    same("the joined line", (await words())[1], `${start[1]}${start[2]}`);
    await undoTo(start);
    same("how many show after Ctrl+Z", await page.evaluate(SHOWN), 5);

    const [A, B, C, D, E] = [
      "The bells ring.",
      "The tide turns.",
      "Salt on the sill.",
      "She lies about it.",
      "Something knocks.",
    ] as const;
    const order = [A, B, C, D, E].join("|");
    const text = "Copp|Low |Nobo|The |Salt";
    const grip = (name: string) => labelled(`Move ${name}`);
    const above = async (name: string) =>
      ((await page.evaluate(
        `(${card(name)}).getBoundingClientRect().top - 8`,
      )) as number) ?? 0;
    const inSight = async (name: string) => {
      await page.evaluate(
        `(${card(name)}).scrollIntoView({ block: "center" })`,
      );
      // The mouse shows a grip that is under it.
      await sleep(80);
    };

    step = "dragged with text";
    await inSight(B);
    await drag(page, grip(C), await above(B), touch, looked);
    await orderIs(
      "the drag",
      [A, C, B, D, E].join("|"),
      "Copp|Low |Nobo|Salt|The ",
    );
    await undo();
    await orderIs("one Ctrl+Z", order, text);
    await redo();
    await orderIs(
      "Redo",
      [A, C, B, D, E].join("|"),
      "Copp|Low |Nobo|Salt|The ",
    );
    await undo();
    await orderIs("taking it back", order, text);

    step = "dragged without text";
    await inSight(D);
    await drag(page, grip(E), await above(D), touch);
    await orderIs("the drag", [A, B, C, E, D].join("|"), text);
    // A finger has no Ctrl+Z: the notice takes it back.
    await tap(`document.querySelector(".beats-notice .button")`);
    await orderIs("Undo in the notice", order, text);
    await inSight(D);
    await drag(page, grip(E), await above(D), touch);
    await orderIs("the drag again", [A, B, C, E, D].join("|"), text);
    await undo();
    await orderIs("one Ctrl+Z", order, text);
    await redo();
    await orderIs("Redo", [A, B, C, E, D].join("|"), text);

    step = "given up with Escape";
    await inSight(D);
    await drag(page, grip(D), await above(E), touch, () => key(page, "Escape"));
    await sleep(100);
    await orderIs("Escape", [A, B, C, E, D].join("|"), text);

    step = "moved by keyboard";
    await page.evaluate(`(${card(B)}).querySelector(".beat-name").focus()`);
    await key(page, "ArrowUp", { modifiers: ALT });
    await orderIs(
      "Alt+Up",
      [B, A, C, E, D].join("|"),
      "The |Copp|Low |Nobo|Salt",
    );
    await undo();
    await orderIs("one Ctrl+Z", [A, B, C, E, D].join("|"), text);
    await redo();
    await orderIs(
      "Redo",
      [B, A, C, E, D].join("|"),
      "The |Copp|Low |Nobo|Salt",
    );
    await looked();

    step = "linked";
    await page.evaluate(`(${card(B)}).querySelector(".beat-name").focus()`);
    await tap(`(${card(B)}).querySelector(".beat-link-add")`);
    await page.until(`!!document.querySelector(".beat-picker input")`, "it");
    await page.evaluate(`document.querySelector(".beat-picker input").focus()`);
    await type("barrel");
    await page.until(
      `document.querySelectorAll(".beat-picker [role=option]").length > 0`,
      "something to link",
    );
    const cut = await page.evaluate(`(() => {
      const at = document.querySelector(".beat-picker").getBoundingClientRect();
      return at.left < 0 || at.right > innerWidth;
    })()`);
    same("whether the picker is cut off", cut, false);
    await saveShot(page, folder, `beats-${width}-picker`);
    await key(page, "Enter", { type: "keyDown", text: "\r" });
    await page.until(`!!(${card(B)}).querySelector(".beat-link")`, "the link");
    await looked();

    step = "reloaded";
    await sleep(1200);
    const kept = await stored();
    same("the stored order", kept.beats, [
      "tide",
      "bells",
      "salt",
      "knock",
      "lies",
    ]);
    same("how many links are stored", kept.links.length, 1);
    await reload();
    await goTo();
    await orderIs(
      "a reload",
      [B, A, C, E, D].join("|"),
      "The |Copp|Low |Nobo|Salt",
    );
    await looked();

    step = "as cards";
    await view("Beats");
    same("how many paragraphs show", await page.evaluate(SHOWN), 0);
    await looked();
    await inSight(A);
    await drag(page, grip(A), await above(B), touch, looked);
    await orderIs("the drag", [A, B, C, E, D].join("|"), text);
    await tap(labelled(`Show the text of ${B}`));
    await page.until(`${SHOWN} === 1`, "one text to open");
    step = "a card open";
    await looked();
    await view("Text");
    same("how many show in Text", await page.evaluate(SHOWN), 5);
    same("where each paragraph stands", await page.evaluate(LINES), lines);
    await sleep(1200);
    same("the words", await words(), start);
  } catch (cause) {
    wrong(String(cause));
    await saveShot(page, folder, `beats-${width}-failed`);
  } finally {
    await close();
  }
  return problems;
}

/** Opening and typing in a long scene, the middle of three runs. */
async function measureAt(origin: string, width: number) {
  const { page, reload, close } = await openWorld(origin, width);
  try {
    await page.evaluate("trial.plan()");
    const runs: Awaited<ReturnType<Trial["long"]>>[] = [];
    for (let i = 0; i < 3; i++) {
      await reload();
      await sleep(500);
      runs.push((await page.evaluate("trial.long()")) as (typeof runs)[number]);
      await page.evaluate(`location.hash = "#/trash"; true`);
      await sleep(1500);
    }
    const middle = (of: (run: (typeof runs)[number]) => number) =>
      runs.map(of).sort((a, b) => a - b)[1] ?? 0;
    console.log(
      `${width}px: opens in ${middle((r) => r.open)} ms, a key takes ${middle((r) => r.key).toFixed(1)} ms, one in 20 over ${middle((r) => r.slowKey).toFixed(1)} ms`,
    );
  } finally {
    await close();
  }
}

const server = serveApp(undefined, values.build);
const origin = `http://127.0.0.1:${server.port}`;
const problems: string[] = [];
try {
  // One at a time, so that neither slows the other.
  if (values.measure)
    for (const width of [3840, 875]) await measureAt(origin, width);
  else
    problems.push(
      ...(
        await Promise.all([3840, 875].map((width) => tryAt(origin, width)))
      ).flat(),
    );
} finally {
  server.stop(true);
}
for (const problem of problems) console.log(`FAIL: ${problem}`);
if (!values.measure) console.log(problems.length === 0 ? "PASS" : "FAIL");
process.exit(problems.length === 0 ? 0 : 1);
