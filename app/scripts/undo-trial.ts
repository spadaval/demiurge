/**
 * Tries an agent's turn that changes the world and a scene's prose in headless
 * Chrome, against the built app and a stub model on this machine, at 320 pixels
 * and on the two screens it is made for, in a scene with beats: the line under
 * the turn that says what it changed (worldcrafter-cphx) and the marks beside
 * the paragraphs it wrote (worldcrafter-yx9v). It guards what the tests can't see
 * without layout or a real caret: nothing scrolls sideways, targets are large
 * enough to touch, Show, Undo, Redo and Put back work by finger, mouse and
 * keyboard, a mark stands clear of the words, opens and goes by all three, and
 * writing or undoing prose in the scene that is open keeps what was just typed
 * there, the caret, and Ctrl+Z.
 *
 * Run `bun run build` first, then `bun run check:undo`. With a folder as its
 * argument it saves a screenshot of each view there.
 */
import { fileURLToPath } from "node:url";
import { streamed, streamedToolCalls } from "../src/agent/stub-llm";
import type { JsonObject } from "../src/llm/types";
import {
  isTouched,
  key,
  openChrome,
  press,
  saveShot,
  serveApp,
  setWidth,
  sleep,
} from "./chrome";
import type { Trial } from "./undo-trial-page";

const quoted = JSON.stringify;
const built = await Bun.build({
  entrypoints: [fileURLToPath(new URL("undo-trial-page.ts", import.meta.url))],
  target: "browser",
  format: "iife",
});
const inPage = await built.outputs[0]?.text();

const AGENTS = "The agent wrote this first line instead.";
const ADDED = "Nobody spoke of it again.";
const EARLIER = " Typed before asking.";
const WRITERS = " Typed a moment before.";
const steps = [
  streamedToolCalls(
    {
      name: "write",
      args: {
        actors: [
          {
            ref: "actor:mara",
            name: "Marah",
            notes: `Keeper now. ${"Saltlight".repeat(12)}`,
          },
        ],
        scenes: [{ ref: "scene:arrival", title: "Landfall" }],
      },
    },
    { name: "read", args: { refs: ["scene:arrival", "actor:mara"] } },
  ),
  streamedToolCalls(
    {
      name: "editProse",
      args: {
        ref: "scene:arrival",
        request: "Please change it.",
        replace: [{ block: "b_arr1", text: AGENTS }],
        insert: [{ after: "b_arr2", text: ADDED }],
      },
    },
    {
      name: "editProse",
      args: {
        ref: "actor:mara",
        request: "Please change it.",
        replace: [
          { block: "m1", text: "She keeps the lamp." },
          { block: "m2", text: "She has kept it for ten years." },
        ],
      },
    },
  ),
  streamed(["Done."]),
];
/** Calls the tools for a writer's message, and ends the turn after them. */
const stub = async (request: Request) => {
  if (!new URL(request.url).pathname.startsWith("/v1/")) return null;
  const body = (await request.json()) as { messages: { role: string }[] };
  // Whether a beat still tells the text written by hand under it.
  if (quoted(body).includes("The passage now:"))
    return streamed(["SAME"])(body as unknown as JsonObject);
  const answered = body.messages.filter(({ role }) => role === "tool").length;
  const step = answered === 0 ? 0 : answered === 2 ? 1 : 2;
  return (steps[step] as (typeof steps)[number])(body as unknown as JsonObject);
};

const PROSE = ".prose[contenteditable=true]";

const LINE = `document.querySelector(".run-change-head > [id]")?.textContent ?? ""`;
const button = (name: string) =>
  `[...document.querySelectorAll(".run-change button")].find((b) => b.offsetWidth > 0 && b.textContent === ${quoted(name)})`;
const SHOWN = `document.querySelector(${quoted(PROSE)})?.textContent ?? ""`;

/** What is wrong with the topic as it is laid out now. */
const LAID_OUT = (touch: boolean) => `(() => {
  const wrong = [];
  if (document.documentElement.scrollWidth > innerWidth) wrong.push("the window scrolls sideways");
  const sheets = document.querySelectorAll(".co-author");
  if (sheets.length !== 1) wrong.push("the co-author is open " + sheets.length + " times");
  const sheet = sheets[0].getBoundingClientRect();
  for (const part of document.querySelectorAll(".co-author, .run-change, .run-change *")) {
    const at = part.getBoundingClientRect();
    if (at.width === 0) continue;
    if (at.left < sheet.left - 1 || at.right > sheet.right + 1) wrong.push((part.className || part.tagName) + " is cut off");
  }
  if (${touch}) for (const b of document.querySelectorAll(".run-change button, .run-change summary")) {
    const at = b.getBoundingClientRect();
    if (at.width < 43.5 || at.height < 43.5) wrong.push(b.textContent + " is " + at.width + " by " + at.height + "px");
  }
  return [...new Set(wrong)];
})()`;

const MARK = ".agent-mark-button";
const mark = (n: number) => `document.querySelectorAll(${quoted(MARK)})[${n}]`;
const CARD = `document.querySelector(".agent-mark-card")`;
const inCard = (name: string) =>
  `[...document.querySelectorAll(".agent-mark-card button")].find((b) => b.textContent === ${quoted(name)})`;

/** What is wrong with where the marks, and an open one's card, stand. */
const MARKS_LAID_OUT = (touch: boolean) => `(() => {
  const wrong = [];
  const over = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  if (document.documentElement.scrollWidth > innerWidth) wrong.push("the window scrolls sideways");
  const words = () => [...document.querySelectorAll(${quoted(`${PROSE} > *`)})].flatMap((b) => {
    const range = document.createRange();
    range.selectNodeContents(b);
    return [...range.getClientRects()];
  });
  for (const button of document.querySelectorAll(${quoted(MARK)})) {
    // Below the fold it would seem to lie under the tools' bar.
    button.scrollIntoView({ block: "center" });
    const label = button.querySelector(".agent-mark-label").getBoundingClientRect();
    const seen = label.width > 1 ? label : button.getBoundingClientRect();
    if (seen.width === 0) wrong.push("a mark can't be seen");
    if (seen.left < 0 || seen.right > innerWidth) wrong.push("a mark is off the page");
    if (words().some((word) => over(seen, word))) wrong.push("a mark covers words");
    for (const tool of document.querySelectorAll(".document-tools button, .document-tools a"))
      if (tool.offsetWidth > 0 && over(seen, tool.getBoundingClientRect())) wrong.push("a mark covers " + (tool.ariaLabel ?? tool.textContent));
    const at = button.getBoundingClientRect();
    // An open card may lie over the marks after it.
    if (${touch} && !document.querySelector(".agent-mark-card")) for (const [x, y] of [[0, -20], [0, 20], [-20, 0], [20, 0]]) {
      const hit = document.elementFromPoint(at.left + at.width / 2 + x, at.top + at.height / 2 + y);
      if (!button.contains(hit)) wrong.push("a mark is too small to touch at " + x + "," + y);
    }
  }
  const card = document.querySelector(".agent-mark-card");
  if (card) {
    const at = card.getBoundingClientRect();
    if (at.left < 0 || at.right > innerWidth) wrong.push("the card is cut off");
    if (${touch}) for (const b of card.querySelectorAll("button")) {
      const size = b.getBoundingClientRect();
      if (size.width < 43.5 || size.height < 43.5) wrong.push(b.textContent + " is " + size.width + " by " + size.height + "px");
    }
  }
  return [...new Set(wrong)];
})()`;

async function tryAt(origin: string, width: number): Promise<string[]> {
  const chrome = await openChrome(`${origin}/#/trash`, "1400,900");
  const { page } = chrome;
  const touch = isTouched(width);
  const problems: string[] = [];
  const expect = (what: string, passed: boolean, found?: unknown) => {
    if (!passed)
      problems.push(
        `${width}px: ${what}${found === undefined ? "" : `, found ${quoted(found)}`}`,
      );
  };
  const laidOut = async (where: string, check = LAID_OUT) => {
    for (const wrong of (await page.evaluate(check(touch))) as string[])
      problems.push(`${width}px, ${where}: ${wrong}`);
    await saveShot(
      page,
      process.argv[2],
      `undo-${width}-${where.replaceAll(" ", "-")}`,
    );
  };
  const inView = async (element: string) => {
    await page.until(`!!(${element})`, element);
    await page.evaluate(`(${element}).scrollIntoView({ block: "center" })`);
    await sleep(50);
  };
  const tap = async (element: string) => {
    await inView(element);
    await press(page, element, touch);
  };
  /** Presses a button of the line with the keyboard, as Tab would reach it. */
  const enter = async (name: string) => {
    await inView(button(name));
    await page.evaluate(`(${button(name)}).focus()`);
    await key(page, "Enter", { type: "keyDown", text: "\r" });
  };
  /**
   * Presses again when it is refused. A press here takes the caret out of words
   * typed in a beat, which asks a model whether the beat still tells them, and
   * while it is asked the undo is refused. A known fault: writers press again.
   */
  const untilTaken = async (press: () => Promise<void>) => {
    await press();
    await sleep(600);
    if (
      await page.evaluate(
        `document.querySelector(".run-change")?.textContent.includes("Finish or stop the work") === true`,
      )
    )
      await press();
  };
  const ready = `!!document.querySelector("#sidebar") && new URLSearchParams(location.search).has("world")`;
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
  const stored = () =>
    page.evaluate("trial.stored()") as ReturnType<Trial["stored"]>;
  const hash = async (to: string, there: string) => {
    // On a phone's screen the co-author covers the page it is beside.
    const hide = `document.querySelector(".co-author-hide")`;
    if (width < 700 && (await page.evaluate(`!!(${hide})`)))
      await press(page, hide, touch);
    await page.evaluate(`location.hash = ${quoted(to)}`);
    await page.until(there, to);
  };

  try {
    await setWidth(page, width);
    await load();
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
    await reload();
    const before = await stored();

    // A turn from the scene's own discussions, right after typing in the scene.
    await hash("#/doc/doc-arrival", `!!document.querySelector("${PROSE}")`);
    const paragraph = `[...document.querySelectorAll(${quoted(`${PROSE} > *`)})].find((b) => b.textContent.startsWith("One barrel left."))`;
    const toItsEnd = async () => {
      await tap(paragraph);
      await page.evaluate(`(() => {
        const range = document.createRange();
        range.selectNodeContents(${paragraph});
        range.collapse(false);
        getSelection().removeAllRanges();
        getSelection().addRange(range);
      })()`);
      await sleep(100);
    };
    await toItsEnd();
    await page.send("Input.insertText", { text: EARLIER });
    // A narrow page keeps it in the menu at its head.
    const discuss = `[...document.querySelectorAll("button, a, [role=menuitem]")].find((b) => b.offsetWidth > 0 && b.textContent.trim() === "Discuss")`;
    if (!(await page.evaluate(`!!(${discuss})`)))
      await tap(
        `[...document.querySelectorAll('[aria-label="Page actions"]')].find((b) => b.offsetWidth > 0)`,
      );
    await tap(discuss);
    const composer = `document.querySelector(".composer textarea")`;
    await tap(composer);
    await page.send("Input.insertText", { text: "Please change it." });
    await tap(`document.querySelector(".composer .composer-send")`);
    await page.until(`(${LINE}) !== ""`, "the line");
    const said = await page.evaluate(LINE);
    expect("the line", said === "Changed 1 article and 1 scene.", said);
    await laidOut("changed");

    // What it wrote in the scene, beside what was typed, with its marks.
    const { topic } = await stored();
    const toTopic = () =>
      hash(`#/topic/${topic}`, `!!(${button("See changes")})`);
    await hash("#/doc/doc-arrival", `(${SHOWN}).includes("barrel")`);
    await page.until(`(${SHOWN}).includes(${quoted(AGENTS)})`, "the prose");
    const written = (await page.evaluate(SHOWN)) as string;
    expect(
      "the edit should keep what was typed before it",
      written.includes(`One barrel left.${EARLIER}`) && written.includes(ADDED),
      written,
    );
    const marks = (count: number) =>
      page.until(
        `document.querySelectorAll(${quoted(MARK)}).length === ${count}`,
        `${count} marks`,
      );
    await marks(2);
    await laidOut("marked", MARKS_LAID_OUT);
    await tap(mark(0));
    await page.until(`!!(${inCard("Open the request")})`, "the card");
    await inView(CARD);
    await laidOut("mark open", MARKS_LAID_OUT);
    await key(page, "Escape");
    await page.until(
      `!(${CARD}) && document.activeElement === ${mark(0)}`,
      "Escape to close the card and keep focus",
    );
    await key(page, "ArrowDown");
    await page.until(`document.activeElement === ${mark(1)}`, "the next mark");
    await key(page, "Enter", { type: "keyDown", text: "\r" });
    await page.until(`!!(${inCard("Dismiss")})`, "the card, by keyboard");
    await tap(inCard("Dismiss"));
    await marks(1);
    await reload();
    await marks(1);
    await hash("#/world?at=actor:mara", `!!(${mark(1)})`);
    await laidOut("article marked", MARKS_LAID_OUT);
    await hash(
      "#/doc/doc-arrival",
      `(${SHOWN}).includes("barrel") && !!(${mark(0)})`,
    );
    await tap(mark(0));
    await page.until(`!!(${inCard("Open the request")})`, "the card again");
    await tap(inCard("Open the request"));
    await page.until(`!!(${button("See changes")})`, "the request");
    await toTopic();
    await enter("See changes");
    await page.until(
      `document.querySelector(".run-change-records")?.textContent.includes(${quoted(AGENTS)}) === true`,
      "before and after",
    );
    await inView(`document.querySelector(".run-change-records")`);
    await laidOut("shown");
    await enter("Hide changes");

    // Typing in the open scene, then Undo before it could save itself.
    await hash("#/doc/doc-arrival", `(${SHOWN}).includes("barrel")`);
    await page.until(`(${SHOWN}).includes(${quoted(AGENTS)})`, "the prose");
    await toItsEnd();
    await page.send("Input.insertText", { text: WRITERS });
    await toTopic();
    await untilTaken(() => tap(button("Undo")));
    await page.until(`!!(${button("Redo")})`, "the undo");
    await laidOut("undone");
    let now = await stored();
    expect(
      "undo should put the records back",
      now.mara === before.mara && now.title === before.title,
      now,
    );
    expect("undo should put the prose back", !now.scene.includes(AGENTS));
    expect("undo should keep the typing", now.scene.includes(WRITERS));
    await hash("#/doc/doc-arrival", `(${SHOWN}).includes("barrel")`);
    const seen = (await page.evaluate(SHOWN)) as string;
    expect(
      "the open scene should show both",
      !seen.includes(AGENTS) &&
        seen.includes(`One barrel left.${EARLIER}${WRITERS}`),
      seen,
    );
    // Changing tabs drops the caret, undo or not.
    await toItsEnd();
    await page.send("Input.insertText", { text: " And after." });
    await page.until(
      `(${SHOWN}).includes(${quoted(`One barrel left.${EARLIER}${WRITERS} And after.`)})`,
      "typing to go on at the caret",
    );
    for (let i = 0; i < 4; i++) await key(page, "z", { modifiers: 2 });
    const undone = (await page.evaluate(SHOWN)) as string;
    expect(
      "Ctrl+Z should take back typing alone",
      !undone.includes(AGENTS) &&
        !undone.includes("And after.") &&
        undone.includes("One barrel left."),
      undone,
    );

    // Redo by keyboard, and it is all there after a reload.
    await toTopic();
    await untilTaken(() => enter("Redo"));
    await page.until(`!!(${button("Undo")})`, "the redo");
    now = await stored();
    expect(
      "redo should bring the change back",
      now.mara === "Marah" && now.scene.includes(AGENTS),
      now,
    );

    // A part written over since stays, and its older text can go back.
    await hash("#/doc/doc-arrival", `(${SHOWN}).includes("barrel")`);
    await tap(
      `[...document.querySelectorAll(${quoted(`${PROSE} > *`)})].find((b) => b.textContent.includes(${quoted(AGENTS)}))`,
    );
    await page.send("Input.insertText", { text: " Mine now. " });
    await toTopic();
    await untilTaken(() => enter("Undo"));
    await page.until(
      `document.querySelectorAll(".run-change-stays > li").length === 1`,
      "what stayed",
    );
    await reload();
    await page.until(`!!(${button("Put back")})`, "what stayed, reloaded");
    await inView(`document.querySelector(".run-change-stays")`);
    await laidOut("stayed");
    expect(
      "what stayed should be the writer's",
      (await stored()).scene.includes("Mine now."),
    );
    await tap(button("Copy"));
    await page.until(
      `document.querySelector(".run-change-stays output")?.textContent !== ""`,
      "what copying did",
    );
    await tap(button("Put back"));
    await page.until(
      `document.querySelectorAll(".run-change-stays > li").length === 0`,
      "the older text",
    );
    await laidOut("put back");
    now = await stored();
    expect(
      "putting back should restore the older text",
      !now.scene.includes("Mine now.") && now.scene.includes("rowed in"),
      now.scene,
    );
    return problems;
  } catch (cause) {
    await saveShot(page, process.argv[2], `undo-${width}-failed`);
    return [...problems, `${width}px: ${String(cause)}`];
  } finally {
    await chrome.close();
  }
}

const server = serveApp(stub);
const problems: string[] = [];
try {
  // One Chrome at a time: on a busy machine its storage can fail as they start.
  for (const width of [320, 875, 3840])
    problems.push(...(await tryAt(`http://127.0.0.1:${server.port}`, width)));
} finally {
  server.stop(true);
}
for (const problem of problems) console.log(`FAIL: ${problem}`);
console.log(problems.length === 0 ? "\nPASS" : "\nFAIL");
process.exit(problems.length === 0 ? 0 : 1);
