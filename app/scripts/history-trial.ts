/**
 * Tries a document's History in headless Chrome, against the built app and a
 * stub model on this machine, at 320, 860 and 1,400 pixels (worldcrafter-m1ro).
 * It guards what the tests can't see without layout: nothing scrolls sideways,
 * targets are large enough to touch, focus goes where the text went, and
 * restoring, putting back and undoing work by finger, mouse and keyboard with
 * the scene open. It also opens the History of a scene with 5,000 changes and
 * fails when that takes a second.
 *
 * Run `bun run build` first, then `bun run check:history`. With a folder as
 * its argument it saves a screenshot of each view there.
 */
import { fileURLToPath } from "node:url";
import { streamed } from "../src/agent/stub-llm";
import type { JsonObject } from "../src/llm/types";
import {
  key,
  openChrome,
  press,
  saveShot,
  serveApp,
  setWidth,
  sleep,
} from "./chrome";

const quoted = JSON.stringify;
const built = await Bun.build({
  entrypoints: [
    fileURLToPath(new URL("history-trial-page.ts", import.meta.url)),
  ],
  target: "browser",
  format: "iife",
});
const inPage = await built.outputs[0]?.text();

const CHANGES = 5000;
const LIMIT_MS = 1000;
const SCENE = "doc-arrival";
const MADE = "The lamp went out.";
const AGENTS = "The agent wrote this line instead of hers.";
const stub = async (request: Request) =>
  new URL(request.url).pathname.startsWith("/v1/")
    ? streamed([MADE])((await request.json()) as JsonObject)
    : null;

const PROSE = ".prose[contenteditable=true]";
const SHOWN = `document.querySelector(${quoted(PROSE)})?.textContent ?? ""`;
/** A visible button or link by its words or its label. */
const named = (name: string, within = "body") =>
  `[...document.querySelectorAll(${quoted(`${within} :is(button, a)`)})].find((b) => b.offsetWidth > 0 && (b.textContent.trim() === ${quoted(name)} || (b.getAttribute("aria-label") ?? "").startsWith(${quoted(name)})))`;
const row = (title: string) =>
  `[...document.querySelectorAll(".history-row")].find((r) => r.querySelector(".history-row-title").textContent === ${quoted(title)})`;
const FIRST_ROW = `document.querySelector(".history-row-title")?.textContent`;

/** What is wrong with the page as it is laid out now. */
const LAID_OUT = (touch: boolean) => `(() => {
  const wrong = [];
  // The list sticks to the top, over a header that has scrolled away.
  const scrollTop = (part) => { for (let at = part; at; at = at.parentElement) if (at.scrollTop > 0) return at.scrollTop; return 0; };
  if (document.documentElement.scrollWidth > innerWidth) wrong.push("the window scrolls sideways");
  for (const sheet of document.querySelectorAll(".history-sheet, .trash-sheet")) {
    const pane = sheet.closest(".pane").getBoundingClientRect();
    for (const part of [sheet, ...sheet.querySelectorAll("*")]) {
      const at = part.getBoundingClientRect();
      if (at.width === 0 || part.closest(".context-viewer")) continue;
      if (at.left < pane.left - 1 || at.right > pane.right + 1) wrong.push((part.className || part.tagName) + " is cut off");
    }
    const parts = [".history-head", ".history-list", ".history-moment"].map((name) => sheet.querySelector(name)).filter((part) => part?.offsetWidth > 0);
    parts.forEach((part, i) => {
      const a = part.getBoundingClientRect();
      if (a.width < 200) wrong.push(part.className + " is only " + a.width + "px wide");
      for (const other of parts.slice(i + 1)) {
        const b = other.getBoundingClientRect();
        if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1 && scrollTop(sheet) === 0) wrong.push(part.className + " overlaps " + other.className);
      }
    });
    if (${touch}) for (const b of sheet.querySelectorAll("button, .history-actions a, .trash-history a")) {
      const at = b.getBoundingClientRect();
      if (at.width === 0 || b.closest(".context-viewer")) continue;
      if (at.width < 43.5 || at.height < 43.5) wrong.push(b.textContent + " is " + at.width + " by " + at.height + "px");
    }
  }
  return [...new Set(wrong)];
})()`;

async function tryAt(origin: string, width: number): Promise<string[]> {
  const chrome = await openChrome(`${origin}/#/trash`, "1400,900");
  const { page } = chrome;
  const touch = width <= 860;
  const problems: string[] = [];
  const expect = (what: string, passed: boolean, found?: unknown) => {
    if (!passed)
      problems.push(
        `${width}px: ${what}${found === undefined ? "" : `, found ${quoted(found)}`}`,
      );
  };
  const laidOut = async (where: string) => {
    for (const wrong of (await page.evaluate(LAID_OUT(touch))) as string[])
      problems.push(`${width}px, ${where}: ${wrong}`);
    await saveShot(
      page,
      process.argv[2],
      `history-${width}-${where.replaceAll(" ", "-")}`,
    );
  };
  const inView = async (element: string) => {
    await page.until(`!!(${element})`, element);
    await page.evaluate(
      `(${element}).scrollIntoView({ block: "center" }); true`,
    );
    await sleep(50);
  };
  const tap = async (element: string) => {
    await inView(element);
    await press(page, element, touch);
  };
  /** Presses something with the keyboard, as Tab would reach it. */
  const enter = async (element: string) => {
    await inView(element);
    await page.evaluate(`(${element}).focus()`);
    await key(page, "Enter", { type: "keyDown", text: "\r" });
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
  const hash = async (to: string, there: string) => {
    await page.evaluate(`location.hash = ${quoted(to)}`);
    await page.until(there, to);
  };
  const prose = () => hash(`#/doc/${SCENE}`, `(${SHOWN}).includes("barrel")`);
  const caretIn = async (words: string) => {
    const block = `[...document.querySelectorAll(${quoted(`${PROSE} [data-slate-node=element]`)})].findLast((b) => b.textContent.includes(${quoted(words)}))`;
    await tap(block);
    await page.evaluate(`(() => {
      const range = document.createRange();
      range.selectNodeContents(${block});
      range.collapse(false);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    })()`);
    await sleep(100);
  };
  const said = async (what: string) =>
    page.until(`${FIRST_ROW} === ${quoted(what)}`, `“${what}” to come first`);
  const listed = `document.querySelectorAll(".history-row").length > 0`;
  const textShown = `document.querySelectorAll(".history-block").length > 0`;
  /** Back to the list, where the text took its place. */
  const toList = async () => {
    if (await page.evaluate(`!!(${named("All changes")})`)) {
      await enter(named("All changes"));
      await page.until(
        `document.activeElement?.classList.contains("history-row") === true`,
        "focus to go back to the row",
      );
    }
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
    await page.evaluate(`trial.rewrite("${SCENE}", ${quoted(AGENTS)})`);
    await page.evaluate("trial.lose()");
    await reload();

    // The writer types, a model writes on, and the writer accepts that.
    await prose();
    await caretIn("barrel");
    await page.send("Input.insertText", { text: " Typed a moment before." });
    await key(page, "Enter", {
      type: "keyDown",
      text: "\r",
      modifiers: 2,
    });
    await page.until(`(${SHOWN}).includes(${quoted(MADE)})`, "the AI text");
    await tap(named("Accept", ".prose"));
    await page.until(`!document.querySelector(".ai-segment")`, "accepting");
    const written = (await page.evaluate(SHOWN)) as string;

    // Its History, from the toolbar.
    await tap(named("History", ".document-toolbar"));
    await tap(named("The whole text", ".menu"));
    await page.until(listed, "the list");
    await laidOut("list");
    const titles = (await page.evaluate(
      `[...document.querySelectorAll(".history-row-title")].map((t) => t.textContent)`,
    )) as string[];
    for (const title of ["Accepted AI text", "Wrote text", "Typing", "Edited"])
      expect(`the list should have “${title}”`, titles.includes(title), titles);
    const log = await page.evaluate("trial.entries()");

    // The agent's change, marked. Looking records nothing.
    await enter(row("Edited"));
    await page.until(textShown, "the text");
    const narrow = (await page.evaluate(
      `getComputedStyle(document.querySelector(".history-list")).display === "none"`,
    )) as boolean;
    expect("one column on a phone, two above", narrow === (width === 320));
    if (narrow)
      expect(
        "focus should follow into the text",
        (await page.evaluate(
          `document.activeElement?.classList.contains("history-moment-title")`,
        )) === true,
      );
    const marks = await page.evaluate(
      `[...document.querySelectorAll("[data-mark]")].map((b) => b.dataset.mark).join()`,
    );
    expect(
      "one paragraph reworded, one reset",
      marks === "changed,format",
      marks,
    );
    await laidOut("text");
    await enter(named("Go to the next of 2 changes", ".history-moment"));
    expect(
      "the first change should have focus",
      (await page.evaluate(`document.activeElement?.dataset.mark`)) ===
        "changed",
    );
    expect(
      "looking should record nothing",
      (await page.evaluate("trial.entries()")) === log,
    );

    // Back to how it began, then Undo by keyboard.
    await enter(named("Restore this text"));
    await page.until(
      `document.querySelector(".history-moment-title")?.textContent === "Restored an earlier text"`,
      "the restore to be shown",
    );
    expect(
      "focus should go to the restore",
      (await page.evaluate(
        `document.activeElement?.classList.contains("history-moment-title")`,
      )) === true,
    );
    await toList();
    await said("Restored an earlier text");
    const restored = (await page.evaluate(`trial.text("${SCENE}")`)) as string;
    expect(
      "restoring should take the later text out",
      !restored.includes(MADE) && restored.includes(AGENTS),
      restored,
    );
    await prose();
    expect(
      "the editor should show what was restored",
      !((await page.evaluate(SHOWN)) as string).includes(MADE),
    );
    await hash(`#/history/${SCENE}`, listed);
    await tap(row("Restored an earlier text"));
    await page.until(textShown, "the restore");
    await laidOut("restored");
    await enter(named("Undo", ".history-moment"));
    await page.until(`!!(${named("Redo", ".history-moment")})`, "the undo");
    await prose();
    const again = (await page.evaluate(SHOWN)) as string;
    expect("undo should bring it all back", again === written, again);

    // One paragraph, from an older text.
    await hash(`#/history/${SCENE}`, listed);
    await tap(row("Edited"));
    await page.until(textShown, "the text");
    await tap(
      `document.querySelector(".history-block[data-mark] .history-more")`,
    );
    await inView(named("Earlier wordings"));
    await laidOut("paragraph");
    await tap(named("Earlier wordings"));
    await page.until(
      `document.querySelectorAll(".history-wordings li").length === 2`,
      "its wordings",
    );
    await laidOut("wordings");
    await enter(named("Put back", ".history-wordings"));
    await page.until(
      `document.querySelectorAll(".history-wordings li").length === 3`,
      "the older wording",
    );
    await prose();
    expect(
      "only that paragraph should go back",
      await page
        .evaluate(
          `!(${SHOWN}).includes(${quoted(AGENTS)}) && (${SHOWN}).includes(${quoted(MADE)})`,
        )
        .then((is) => is === true),
    );

    // What a model wrote leads to its request, from the caret.
    await caretIn(MADE);
    await tap(named("History", ".document-toolbar"));
    await tap(named("The paragraph at the caret", ".menu"));
    await page.until(
      `document.querySelector(".history-wordings li") !== null`,
      "the paragraph the model wrote",
    );
    await enter(named("Request", ".history-wordings"));
    await page.until(
      `!!document.querySelector(".history-request .context-viewer")`,
      "the request",
    );
    await inView(`document.querySelector(".history-request")`);
    await laidOut("request");

    // Trash has the history of what is deleted.
    await hash("#/trash", `!!(${named("History of The other keeper")})`);
    await laidOut("trash");
    await tap(named("History of The other keeper"));
    await page.until(`${FIRST_ROW} === "Deleted"`, "the deleted document");
    await enter(row("Deleted"));
    await page.until(textShown, "what it said");
    await laidOut("deleted");
    expect(
      "a deleted document can only be read",
      (await page.evaluate(`!!(${named("Restore this text")})`)) === false,
    );

    // A scene changed thousands of times. Its layout doesn't change the cost.
    if (width === 1400) {
      const count = await page.evaluate(`trial.long(${CHANGES})`);
      expect("the long scene's changes", count === CHANGES, count);
      await reload();
      const time = (start: string, until: string) =>
        page.evaluate(
          `trial.timed(() => { ${start} }, () => ${until})`,
        ) as Promise<number>;
      const cold = await time(
        `location.hash = "#/history/long"`,
        `document.querySelectorAll(".history-row").length === 50`,
      );
      const newest = await time(
        `document.querySelector(".history-row").click()`,
        `document.querySelectorAll(".history-block").length === 200`,
      );
      await laidOut("long");
      const older = await time(
        `(${named("Show older changes")}).click()`,
        `document.querySelectorAll(".history-row").length === 100`,
      );
      const wordings = await time(
        `location.hash = "#/history/long?block=long-37"`,
        `document.querySelectorAll(".history-wordings li").length > 20`,
      );
      console.log(
        `${CHANGES.toLocaleString("en")} changes to 200 paragraphs: History opens in ${cold} ms, its newest text in ${newest} ms, an older page in ${older} ms, a paragraph's wordings in ${wordings} ms`,
      );
      expect(`opening should take under ${LIMIT_MS} ms`, cold < LIMIT_MS, cold);
      expect(
        `a text should take under ${LIMIT_MS} ms`,
        newest < LIMIT_MS,
        newest,
      );
    }
    return problems;
  } catch (cause) {
    await saveShot(page, process.argv[2], `history-${width}-failed`);
    return [...problems, `${width}px: ${String(cause)}`];
  } finally {
    await chrome.close();
  }
}

const server = serveApp(stub);
const problems: string[] = [];
const only = Number(process.env.WIDTH ?? 0);
try {
  // One Chrome at a time: on a busy machine its storage can fail as they start.
  for (const width of only ? [only] : [320, 860, 1400])
    problems.push(...(await tryAt(`http://127.0.0.1:${server.port}`, width)));
} finally {
  server.stop(true);
}
for (const problem of problems) console.log(`FAIL: ${problem}`);
console.log(problems.length === 0 ? "\nPASS" : "\nFAIL");
process.exit(problems.length === 0 ? 0 : 1);
