/**
 * Tries a scene's beats in headless Chrome, against the built app, in a 4K
 * window with the mouse and on the Fold's inner display with a finger
 * (worldcrafter-vrfy). It guards what the tests can't see without layout or a
 * real caret: the headers over the text change nothing about writing it (the
 * same keys in Text, where there are none, leave the same text and caret, and
 * no line of it moves), hidden text is never typed in or lost, a beat dragged
 * or moved by keyboard is one Ctrl+Z and one Redo, as a beat removed or linked
 * after some typing is, with the typing kept, and all of it is there after a
 * reload. The scene has beats with text, with a model's text and with none,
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

    if (touch) {
      step = "swiped on its grip";
      await inSight(D);
      const scrolled = () =>
        page.evaluate(`document.querySelector(".page").scrollTop`);
      const from = (await scrolled()) as number;
      const at = (await page.evaluate(
        `(${grip(D)}).getBoundingClientRect().top`,
      )) as number;
      let line: unknown;
      const seen = async () => {
        line = await page.evaluate(`!!document.querySelector(".beats-drop")`);
      };
      for (const by of [250, -250]) {
        const before = (await scrolled()) as number;
        const y = by < 0 ? at + by : at + by / 2;
        await drag(page, grip(D), y, touch, seen, 0);
        same("a swipe on a grip takes hold of a beat", line, false);
        const moved = Math.abs(((await scrolled()) as number) - before);
        if (moved < 50)
          problems.push(`${width}px: a swipe on a grip scrolled ${moved}px`);
      }
      await orderIs("a swipe", [A, B, C, E, D].join("|"), text);
      await page.evaluate(
        `document.querySelector(".page").scrollTop = ${from}`,
      );

      step = "held and let go";
      await inSight(D);
      const middle = (await page.evaluate(
        `(() => { const { top, height } = (${grip(D)}).getBoundingClientRect(); return top + height / 2; })()`,
      )) as number;
      await drag(page, grip(D), middle, touch, seen);
      same("a finger that rests on a grip has hold", line, true);
      await orderIs("letting go", [A, B, C, E, D].join("|"), text);
    }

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
    const link = async (typed: string) => {
      await page.evaluate(`(${card(B)}).querySelector(".beat-name").focus()`);
      await tap(`(${card(B)}).querySelector(".beat-link-add")`);
      await page.until(`!!document.querySelector(".beat-picker input")`, "it");
      await page.evaluate(
        `document.querySelector(".beat-picker input").focus()`,
      );
      if (typed) await type(typed);
      await page.until(
        `document.querySelectorAll(".beat-picker [role=option]").length > 0`,
        "something to link",
      );
    };
    const LINKS = `(${card(B)}).querySelectorAll(".beat-link").length`;
    const linksAre = async (what: string, count: number) => {
      await page
        .until(`${LINKS} === ${count}`, "the links")
        .catch(async () =>
          same(`the links after ${what}`, await page.evaluate(LINKS), count),
        );
    };
    await link("barrel");
    const cut = await page.evaluate(`(() => {
      const at = document.querySelector(".beat-picker").getBoundingClientRect();
      return at.left < 0 || at.right > innerWidth;
    })()`);
    same("whether the picker is cut off", cut, false);
    await saveShot(page, folder, `beats-${width}-picker`);
    await key(page, "Enter", { type: "keyDown", text: "\r" });
    await linksAre("Enter", 1);
    await looked();

    step = "Ctrl+Z after a link";
    const unlinked = await words();
    await caretTo(0, 0);
    await type("Kept. ");
    const typed = await words();
    await link("");
    await looked();
    await saveShot(page, folder, `beats-${width}-picker-all`);
    await key(page, "Enter", { type: "keyDown", text: "\r" });
    await linksAre("another", 2);
    await undo();
    await linksAre("one Ctrl+Z", 1);
    same("the text after one Ctrl+Z", await words(), typed);
    await redo();
    await linksAre("Redo", 2);
    await undo();
    await linksAre("Ctrl+Z again", 1);
    await undoTo(unlinked);

    step = "Ctrl+Z after a beat is removed";
    await tap(`document.querySelector(".beat-ghost")`);
    await sleep(200);
    await type("Three knocks.");
    const knocked = await words();
    same("what was typed", knocked.includes("Three knocks."), true);
    await tap(labelled(`Actions for ${D}`));
    await tap(
      `[...document.querySelectorAll("[role=menuitem]")].find((i) => i.textContent.trim() === "Remove")`,
    );
    await orderIs("Remove", [B, A, C, E].join("|"));
    await undo();
    await orderIs("one Ctrl+Z", [B, A, C, E, D].join("|"));
    same("the text after one Ctrl+Z", await words(), knocked);
    await redo();
    await orderIs("Redo", [B, A, C, E].join("|"));
    same("the text after Redo", await words(), knocked);
    await undo();
    await orderIs("Ctrl+Z again", [B, A, C, E, D].join("|"));
    await looked();
    // What is stored agrees, and the text is still the beat's.
    await sleep(1200);
    await reload();
    await goTo();
    await orderIs("a reload", [B, A, C, E, D].join("|"));
    same("the text after a reload", await words(), knocked);
    same(
      "whether its beat is written",
      await page.evaluate(`(${card(E)}).dataset.written !== undefined`),
      true,
    );
    await caretTo(knocked.indexOf("Three knocks."), 13);
    for (let i = 0; i < 13; i++) await key(page, "Backspace");
    await key(page, "Backspace");
    await sleep(200);
    same("the text without it", await words(), unlinked);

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

/**
 * What is wrong with where everything placed by measuring the prose stands:
 * over words or over one another, or away from the paragraph it is about.
 */
const IN_PLACE = `(() => {
  const wrong = [];
  const box = (e) => e.getBoundingClientRect();
  const over = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  // A speaker's cue reaches 3px into the leading of the line it is for.
  const around = (e) => { const { left, right, top, bottom } = box(e); return { left, right, top, bottom: bottom - (e.matches(".cue") ? 3 : 0) }; };
  const shown = (e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && box(e).width > 1;
  const all = (q) => [...document.querySelectorAll(q)].filter(shown);
  const px = (n) => Math.round(n);
  if (document.documentElement.scrollWidth > innerWidth) wrong.push("the window scrolls sideways");
  const prose = document.querySelector(".prose");
  const words = [...prose.querySelectorAll("[data-slate-string]")].filter((s) => s.checkVisibility()).flatMap((s) => [...s.getClientRects()].map((at) => ({ e: s, at, name: "words: " + s.textContent.slice(0, 24) })));
  const parts = all(".beat, .beat-ghost, .beats-add, .beats-drop, .beat-here, .gloss-note[data-visible=true], .agent-mark-label, .prose .cue, .ai-segment-foot, .inline-generate[data-visible=true], .what-next").map((e) => ({ e, at: around(e), name: e.className + " " + (e.getAttribute("aria-label") ?? e.textContent).slice(0, 24) }));
  for (const part of parts) {
// A long AI text's foot is stuck to the window's edge, over its own words.
    const stuck = part.e.matches(".ai-segment-foot") && part.at.bottom < box(part.e.parentElement).bottom - 1;
    for (const line of words) if (!(stuck && part.e.parentElement.contains(line.e)) && over(part.at, line.at)) wrong.push(part.name + " is over " + line.name);
    for (const other of parts)
      if (part !== other && !part.e.contains(other.e) && !other.e.contains(part.e) && parts.indexOf(part) < parts.indexOf(other) && over(part.at, other.at)) wrong.push(part.name + " is over " + other.name);
  }
  const blocks = [...prose.children].filter((b) => b.checkVisibility());
  // Between the text it follows and its own, with nothing in between.
  for (const beat of all(".beat")) {
    const { top, bottom } = box(beat);
    const next = [...blocks, ...all(".beat, .beat-ghost").filter((e) => e !== beat)].map(box).filter((b) => b.bottom > bottom + 1).sort((a, b) => a.top - b.top)[0];
    if (next && (next.top < bottom - 1 || next.top > bottom + 40)) wrong.push(beat.ariaLabel + " is " + px(next.top - bottom) + "px above what follows it");
  }
  const counts = new Set(all(".beat-count").map((e) => px(box(e).right)));
  if (counts.size > 1) wrong.push("the word counts end at " + [...counts].join(", "));
  const marked = prose.querySelector('[data-block-id="p-ardelia"]');
  const marks = [...document.querySelectorAll(".agent-mark")];
  const markable = document.querySelector(".agent-marks-anchor").checkVisibility();
  if (markable && marks.length !== (marked.checkVisibility() ? 1 : 0)) wrong.push(marks.length + " marks for a paragraph that is " + (marked.checkVisibility() ? "shown" : "hidden"));
  for (const mark of marks) if (markable && marked.checkVisibility() && Math.abs(box(mark).top - box(marked).top) > 1.5) wrong.push("the mark is " + px(box(mark).top - box(marked).top) + "px from its paragraph");
  const add = all(".beats-add")[0];
  const end = Math.max(...[...blocks, ...all(".beat, .beat-ghost")].map((e) => box(e).bottom));
  if (add && (box(add).top < end - 1 || box(add).top > end + 40)) wrong.push("+ Add a beat is " + px(box(add).top - end) + "px from the end");
  // In the column beside it, a note is level with its words or right under the note before.
  const column = document.querySelector(".gloss-column");
  if (getComputedStyle(column).position === "relative") {
    let last = -Infinity;
    for (const note of all(".gloss-note[data-visible=true]").sort((a, b) => box(a).top - box(b).top)) {
      const key = note.querySelector(".gloss-key, .gloss-letter")?.textContent.trim();
      const at = [...prose.querySelectorAll("[data-anchor]")].filter((a) => a.dataset.anchor === note.dataset.note).at(-1);
      if (at) { const line = [...at.getClientRects()].at(-1); const { top } = box(note); if (Math.abs(top - line.top) > 2 && Math.abs(top - last) > 24) wrong.push("the note " + (key ?? "") + " is " + px(top - line.top) + "px from its words"); }
      last = box(note).bottom;
    }
  }
  return [...new Set(wrong)];
})()`;

/** The beats of the demo's scene, the last two not written yet. */
const DEMO = [
  "Ardelia touches the sealed door.",
  "The door knows her, and Kesh says so.",
  "Below them, the tide turns.",
  "Kesh lifts the lamp to see her hand.",
  "She lies to him about what it means.",
  "From inside, something knocks.",
] as const;

/** The demo's scene with notes, speakers and a co-author's paragraph. */
async function layoutAt(origin: string, width: number): Promise<string[]> {
  const chrome = await openChrome(
    `${origin}/?demo&layers=all&agent#/doc/scene-4-2`,
    "1400,900",
  );
  const { page } = chrome;
  const touch = isTouched(width);
  const problems: string[] = [];
  let shots = 0;
  const tap = async (element: string) => {
    await page.until(`!!(${element})`, element);
    await page.evaluate(`(${element}).scrollIntoView({ block: "center" })`);
    await sleep(60);
    await press(page, element, touch);
  };
  const check = async (after: string) => {
    // Twice: at once, when a frame has passed, and when all has settled.
    for (const wait of [40, 350]) {
      await sleep(wait);
      for (const what of (await page.evaluate(IN_PLACE)) as string[])
        problems.push(`${width}px, ${after}, after ${wait} ms: ${what}`);
    }
    await saveShot(
      page,
      folder,
      `layout-${width}-${String(++shots).padStart(2, "0")}-${after.replaceAll(" ", "-")}`,
    );
  };
  const [A, B, C, , E, F] = DEMO;
  const focusOn = (name: string) =>
    page.evaluate(`(${card(name)}).querySelector(".beat-name").focus()`);
  const leave = () => page.evaluate("document.activeElement.blur()");
  const undo = () => key(page, "z", { modifiers: CTRL });
  const caretBlock = `[...${PROSE}.children].find((b) => b.contains(getSelection().focusNode))`;
  /** Presses an unwritten beat's line: the caret is seen there, and stays. */
  const startWriting = async (name: string, where: string) => {
    const ghost = `document.querySelector('[data-ghost="' + (${card(name)}).dataset.beat + '"]')`;
    // At the window's lower edge, where making room for it could hide it.
    await page.evaluate(`(${ghost}).scrollIntoView({ block: "end" })`);
    await sleep(100);
    await press(page, ghost, touch);
    await sleep(300);
    const seen = (await page.evaluate(`(() => {
      const line = (${caretBlock}).getBoundingClientRect();
      const beat = (${card(name)}).getBoundingClientRect();
      const ghost = document.querySelector('[data-ghost="' + (${card(name)}).dataset.beat + '"]').getBoundingClientRect();
      const pane = document.querySelector(".prose").closest(".page").getBoundingClientRect();
      return { hidden: line.bottom - pane.bottom, under: line.top - beat.bottom, ghost: line.top - ghost.top, top: line.top - ${PROSE}.getBoundingClientRect().top };
    })()`)) as {
      hidden: number;
      under: number;
      ghost: number;
      top: number;
    };
    if (seen.hidden > 1)
      problems.push(
        `${width}px, writing the ${where} beat: the caret is ${Math.round(seen.hidden)}px below the window`,
      );
    if (seen.under < -1 || seen.under > 40)
      problems.push(
        `${width}px, writing the ${where} beat: the caret is ${Math.round(seen.under)}px under its header`,
      );
    if (Math.abs(seen.ghost) > 1.5)
      problems.push(
        `${width}px, writing the ${where} beat: the caret is ${Math.round(seen.ghost)}px from the line that was pressed`,
      );
    await check(`the caret in the ${where} beat`);
    await page.send("Input.insertText", { text: "A" });
    await sleep(200);
    // In the text: with one beat left to write, "Draft 2 unwritten beats"
    // goes, and the whole page moves up by its line.
    const top = (await page.evaluate(
      `(${caretBlock}).getBoundingClientRect().top - ${PROSE}.getBoundingClientRect().top`,
    )) as number;
    if (Math.abs(top - seen.top) > 1.5)
      problems.push(
        `${width}px, writing the ${where} beat: the first letter moved the line ${Math.round(top - seen.top)}px`,
      );
    await check(`a letter in the ${where} beat`);
    for (let i = 0; i < 3; i++) await undo();
    await leave();
    await check(`undoing the ${where} beat`);
  };
  try {
    await setWidth(page, width);
    await page.until(
      `!!${PROSE} && document.fonts.status === "loaded" && document.querySelectorAll(".beat").length === 6 && document.querySelectorAll(".agent-mark").length === 1`,
      "the scene and its mark",
    );
    await check("opened");
    await tap(labelled(`Hide the text of ${A}`));
    await check("folding above the mark");
    await tap(labelled(`Hide the text of ${B}`));
    await check("folding the marked paragraph");
    await tap(labelled(`Show the text of ${A}`));
    await tap(labelled(`Show the text of ${B}`));
    await check("unfolding");
    await focusOn(A);
    await check("a header open");
    // One closes as another opens, which can leave the page as tall.
    await focusOn(C);
    await check("another header open");
    await page.send("Input.insertText", {
      text: " And it goes on turning, under the gate and the stair and the lamps, until nobody on the quay can say how long the water has been going out or what it means to take along with it when it does.",
    });
    await check("a header of several lines");
    await key(page, "Escape");
    await check("the header as it was");
    await tap(
      `document.querySelector('[data-block-id="p-lamps"] [data-slate-string]')`,
    );
    await page.send("Input.insertText", {
      text: " and the long street down to the water stood dark from one end to the other, with every shutter closed and nobody left awake to ask her where she was going",
    });
    await check("typing a line more");
    await sleep(900);
    await check("the caret at rest");
    await undo();
    await leave();
    for (const other of touch ? [700, 450, width] : [1500, 1000, width]) {
      await setWidth(page, other);
      await check(`${other} wide`);
    }
    await tap(called("Co-author"));
    await page.until(`!!document.querySelector(".co-author")`, "the co-author");
    await check("the co-author open");
    await tap(`document.querySelector(".co-author-hide")`);
    await check("the co-author closed");
    const notes = async (layer: string, what: string) => {
      await tap(
        `[...document.querySelectorAll("button")].find((b) => b.offsetWidth > 0 && b.textContent.startsWith("Layers"))`,
      );
      await tap(`document.querySelector(${JSON.stringify(layer)})`);
      await key(page, "Escape");
      await check(what);
    };
    await notes(".layers-foot button", "notes off");
    await notes(".layers-popover [data-layer=time]", "notes on");
    for (const name of ["Beats", "Text", "Both"]) {
      await tap(called(name));
      await check(name);
      if (name !== "Beats") continue;
      await tap(labelled(`Show the text of ${B}`));
      await check("a card open");
    }
    await startWriting(F, "last");
    await page.evaluate(`(${card(B)}).scrollIntoView({ block: "center" })`);
    await drag(
      page,
      labelled(`Move ${B}`),
      (await page.evaluate(
        `(${card(C)}).getBoundingClientRect().top + 200`,
      )) as number,
      touch,
      async () => {
        await check("dragging");
        await key(page, "Escape");
      },
    );
    for (const [name, times] of [
      [E, 4],
      [F, 2],
    ] as const) {
      await focusOn(name);
      for (let i = 0; i < times; i++) {
        await key(page, "ArrowUp", { modifiers: ALT });
        await sleep(250);
      }
    }
    await leave();
    await check("moved");
    // The notice of the move lies over the page's foot, where beats start.
    await tap(`document.querySelector(".beats-notice [aria-label=Dismiss]")`);
    await startWriting(E, "first");
    await startWriting(F, "middle");
  } catch (cause) {
    problems.push(`${width}px, layout: ${String(cause)}`);
    await saveShot(page, folder, `layout-${width}-failed`);
  } finally {
    await chrome.close();
  }
  return problems;
}

/**
 * Presses each control of the page while another beat's header is open above
 * it, at the top of the page and scrolled. The header closes and the page
 * moves, and the press must still do what it says, where it was pressed.
 */
async function pressAt(origin: string, width: number): Promise<string[]> {
  const chrome = await openChrome(
    `${origin}/?demo&agent#/doc/scene-4-2`,
    "1400,900",
  );
  const { page } = chrome;
  const touch = isTouched(width);
  const problems: string[] = [];
  const [A, B, C, , E, F] = DEMO;
  const NOTICE = `document.querySelector(".beats-notice")`;
  const ORDER = [...DEMO].join("|");
  const written = (name: string) =>
    `(${card(name)}).dataset.written !== undefined`;
  const back = async (test: string) => {
    for (let i = 0; i < 6 && !(await page.evaluate(test)); i++) {
      await page.evaluate("document.activeElement.blur()");
      await key(page, "z", { modifiers: CTRL });
      await sleep(150);
    }
    await page.until(test, "it to be taken back");
  };
  /** Moves without a press, for the notice that says so. */
  const moveC = async () => {
    await page.evaluate(`(${card(C)}).querySelector(".beat-name").focus()`);
    await key(page, "ArrowUp", { modifiers: ALT });
    await page.until(`!!${NOTICE} && ${NAMES} !== ${quoted(ORDER)}`, "a move");
  };
  interface Press {
    readonly on: string;
    /** What is true once the press did what it says. */
    readonly did: string;
    readonly undo?: () => Promise<unknown>;
    readonly prepare?: () => Promise<unknown>;
    /** Written in the open header first, so that leaving it saves. */
    readonly typed?: string;
    /** It goes elsewhere, or is no part of the page that moves. */
    readonly moves?: true;
  }
  const MENU = `document.querySelector("[role=menu]")`;
  const presses: Readonly<Record<string, Press>> = {
    "the menu": {
      on: labelled(`Actions for ${C}`),
      did: `(() => { const menu = ${MENU}?.getBoundingClientRect(); const at = (${labelled(`Actions for ${C}`)}).getBoundingClientRect(); return !!menu && Math.min(Math.abs(menu.top - at.bottom), Math.abs(at.top - menu.bottom)) < 9; })()`,
      undo: () => key(page, "Escape"),
    },
    "the menu, after a new sentence,": {
      typed: " Again.",
      on: labelled(`Actions for ${C}`),
      did: `!!${MENU}`,
      undo: async () => {
        await key(page, "Escape");
        await sleep(1500);
        await back(`${NAMES} === ${quoted(ORDER)}`);
      },
      moves: true,
    },
    "the fold arrow": {
      on: labelled(`Hide the text of ${C}`),
      did: `!!${labelled(`Show the text of ${C}`)}`,
      undo: () =>
        page.evaluate(`(${labelled(`Show the text of ${C}`)})?.click()`),
    },
    "a draft's arrow": {
      on: `(${card(B)}).querySelector("[aria-label='Previous draft']")`,
      did: `(${card(B)}).querySelector(".beat-drafts > span").textContent === "1 of 2"`,
      undo: () =>
        page.evaluate(
          `(${card(B)}).querySelector("[aria-label='Next draft']").click()`,
        ),
    },
    "another sentence": {
      on: `(${card(C)}).querySelector(".beat-name")`,
      did: `document.activeElement === (${card(C)}).querySelector(".beat-name")`,
    },
    "the prose": {
      on: `document.querySelector('.ai-segment [data-slate-string], [data-ai-segment] [data-slate-string]')`,
      did: `${CARET} !== "not in the prose"`,
    },
    "Type here": {
      on: `document.querySelector('[data-ghost="' + (${card(F)}).dataset.beat + '"]')`,
      did: `${CARET} !== "not in the prose" && document.activeElement === ${PROSE}`,
      undo: () => back(`(${WORDS}).every((line) => line !== "")`),
      // Its line gets the space a written beat has.
      moves: true,
    },
    Draft: {
      on: `[...(${card(E)}).querySelectorAll("button")].find((b) => b.textContent === "Draft")`,
      did: written(E),
      undo: async () => {
        await sleep(400);
        await back(`!(${written(E)})`);
      },
      moves: true,
    },
    "+ Add a beat": {
      on: `document.querySelector(".beats-add")`,
      did: `document.activeElement.matches(".beat-name") && document.activeElement.value === ""`,
      undo: () => key(page, "Escape"),
      moves: true,
    },
    "a button of the notice": {
      prepare: moveC,
      on: `(${NOTICE})?.querySelector(".button")`,
      did: `${NAMES} === ${quoted(ORDER)}`,
      moves: true,
    },
    "a link's record": {
      on: `(${card(C)}).querySelector(".beat-link > a")`,
      did: `location.hash.startsWith("#/world")`,
      undo: async () => {
        await page.evaluate("history.back()");
        await page.until(`!!(${card(A)})`, "the scene");
        await sleep(300);
      },
      moves: true,
    },
  };
  try {
    await setWidth(page, width);
    await page.until(
      `!!${PROSE} && document.fonts.status === "loaded" && document.querySelectorAll(".beat").length === 6`,
      "the scene",
    );
    // Room to scroll in a 4K window too.
    await page.evaluate(
      `document.head.append(Object.assign(document.createElement("style"), { textContent: ".sheet { padding-bottom: 3000px !important }" })); true`,
    );
    // Another draft of one beat, for its arrows.
    await page.evaluate(`(${card(B)}).querySelector(".beat-note")`);
    await page.evaluate(`(${card(B)}).querySelector(".beat-name").focus()`);
    await page.until(`!!(${card(B)}).querySelector(".beat-note")`, "its note");
    await page.evaluate(`(${card(B)}).querySelector(".beat-note").focus()`);
    await page.send("Input.insertText", { text: "Colder" });
    await key(page, "Enter", { type: "keyDown", text: "\r" });
    await page.until(`!!(${card(B)}).querySelector(".beat-drafts")`, "a draft");
    await sleep(500);
    same(
      "what unlinks or links on a beat not in use",
      await page.evaluate(
        `(() => { document.activeElement.blur(); return document.querySelectorAll(".beat:not([data-on]) :is(.beat-link > button, .beat-link-add)").length; })()`,
      ),
      0,
    );
    for (const scrolled of [false, true]) {
      // Everything is in a window this tall without scrolling.
      if (touch)
        await page.send("Emulation.setDeviceMetricsOverride", {
          width,
          height: scrolled ? 915 : 2400,
          deviceScaleFactor: 1,
          mobile: false,
        });
      for (const [
        name,
        { on, did, undo, prepare, typed, moves },
      ] of Object.entries(presses)) {
        const where = `${width}px, ${scrolled ? "scrolled" : "at the top"}, ${name} with another header open`;
        try {
          await page.evaluate("document.activeElement.blur()");
          await prepare?.();
          await page.evaluate(
            `(${card(A)}).querySelector(".beat-name").focus({ preventScroll: true })`,
          );
          await page.until(`(${card(A)}).dataset.on !== undefined`, "a header");
          if (typed) await page.send("Input.insertText", { text: typed });
          await sleep(120);
          await page.evaluate(
            scrolled
              ? `(() => { const page = document.querySelector(".page"); const at = (${on}).getBoundingClientRect(); page.scrollTop = Math.max(150, page.scrollTop + at.top - innerHeight / 2); })()`
              : `document.querySelector(".page").scrollTop = 0`,
          );
          await sleep(120);
          const top = `(${on})?.getBoundingClientRect().top`;
          const before = (await page.evaluate(top)) as number;
          await press(page, on, touch);
          await page.until(did, "what it does").catch(() => {
            throw new Error("did nothing");
          });
          // What closed the menu came a moment after it opened.
          await sleep(300);
          if (!(await page.evaluate(did))) throw new Error("did not last");
          if (await page.evaluate(`(${card(A)})?.dataset.on !== undefined`))
            throw new Error("left the other header open");
          if (!scrolled || moves) continue;
          const after = (await page.evaluate(top)) as number;
          if (Math.abs(after - before) > 1.5)
            throw new Error(`moved by ${Math.round(after - before)}px`);
        } catch (cause) {
          problems.push(`${where}: ${String(cause)}`);
          await saveShot(
            page,
            folder,
            `press-${width}-${scrolled ? "scrolled" : "top"}-${name.replaceAll(/\W+/g, "-")}`,
          );
        } finally {
          await undo?.();
        }
        await sleep(100);
      }
      // The grip, which opens no header and closes none.
      await page.evaluate(
        `(${card(A)}).querySelector(".beat-name").focus({ preventScroll: true })`,
      );
      await sleep(100);
      await page.evaluate(
        `document.querySelector(".page").scrollTop = ${scrolled ? 150 : 0}`,
      );
      await sleep(100);
      await drag(
        page,
        labelled(`Move ${C}`),
        (await page.evaluate(
          `(${card(B)}).getBoundingClientRect().top - 8`,
        )) as number,
        touch,
      );
      await page
        .until(
          `${NAMES} === ${quoted([A, C, B, ...DEMO.slice(3)].join("|"))}`,
          "",
        )
        .catch(() =>
          problems.push(
            `${width}px, ${scrolled ? "scrolled" : "at the top"}: the grip moved nothing with another header open`,
          ),
        );
      await back(`${NAMES} === ${quoted(ORDER)}`);
    }
  } catch (cause) {
    problems.push(`${width}px, presses: ${String(cause)}`);
    await saveShot(page, folder, `press-${width}-failed`);
  } finally {
    await chrome.close();
  }
  return problems;

  function same(what: string, found: unknown, wanted: unknown) {
    if (quoted(found) !== quoted(wanted))
      problems.push(
        `${width}px: ${what} is ${quoted(found)}, not ${quoted(wanted)}`,
      );
  }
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
        await Promise.all(
          [3840, 875].flatMap((width) => [
            tryAt(origin, width),
            layoutAt(origin, width),
            pressAt(origin, width),
          ]),
        )
      ).flat(),
    );
} finally {
  server.stop(true);
}
for (const problem of problems) console.log(`FAIL: ${problem}`);
if (!values.measure) console.log(problems.length === 0 ? "PASS" : "FAIL");
process.exit(problems.length === 0 ? 0 : 1);
