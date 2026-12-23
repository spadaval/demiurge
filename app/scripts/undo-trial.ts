/**
 * Tries the line under an agent's turn that says what it changed, in headless
 * Chrome, against the built app and a stub model on this machine, at 320, 860
 * and 1,400 pixels (worldcrafter-cphx). It guards what the tests can't see
 * without layout or a real caret: nothing scrolls sideways, targets are large
 * enough to touch, Show, Undo, Redo and Put back work by finger, mouse and
 * keyboard, and undoing prose in the scene that is open keeps what was just
 * typed there, the caret, and Ctrl+Z.
 *
 * Run `bun run build` first, then `bun run check:undo`. With a folder as its
 * argument it saves a screenshot of each view there.
 */
import { fileURLToPath } from "node:url";
import { streamed, streamedToolCalls } from "../src/agent/stub-llm";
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
import type { Trial } from "./undo-trial-page";

const quoted = JSON.stringify;
const built = await Bun.build({
  entrypoints: [fileURLToPath(new URL("undo-trial-page.ts", import.meta.url))],
  target: "browser",
  format: "iife",
});
const inPage = await built.outputs[0]?.text();

const calls = streamedToolCalls(
  {
    name: "updateActor",
    args: {
      id: "mara",
      name: "Marah",
      notes: `Keeper now. ${"Saltlight".repeat(12)}`,
    },
  },
  { name: "updateScene", args: { id: "arrival", title: "Landfall" } },
);
/** Calls the tools for a writer's message, and ends the turn after them. */
const stub = async (request: Request) => {
  if (!new URL(request.url).pathname.startsWith("/v1/")) return null;
  const body = (await request.json()) as { messages: { role: string }[] };
  const answer =
    body.messages.at(-1)?.role === "tool" ? streamed(["Done."]) : calls;
  return answer(body as unknown as JsonObject);
};

const AGENTS = "The agent wrote this first line instead.";
const WRITERS = " Typed a moment before.";
const PROSE = ".prose[contenteditable=true]";

const LINE = `document.querySelector(".run-change-line > span")?.textContent ?? ""`;
const button = (name: string) =>
  `[...document.querySelectorAll(".run-change button")].find((b) => b.offsetWidth > 0 && b.textContent === ${quoted(name)})`;
const SHOWN = `document.querySelector(${quoted(PROSE)})?.textContent ?? ""`;

/** What is wrong with the topic as it is laid out now. */
const LAID_OUT = (touch: boolean) => `(() => {
  const wrong = [];
  if (document.documentElement.scrollWidth > innerWidth) wrong.push("the window scrolls sideways");
  const sheet = document.querySelector(".topic-sheet").getBoundingClientRect();
  for (const part of document.querySelectorAll(".topic-sheet, .run-change, .run-change *")) {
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
  const ready = `!!document.querySelector("#sidebar-trees") && new URLSearchParams(location.search).has("world")`;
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

    // A turn from the scene's own Talk page, which opens beside it if it can.
    await hash("#/doc/doc-arrival", `!!document.querySelector("${PROSE}")`);
    await tap(
      `[...document.querySelectorAll("button, a")].find((b) => b.offsetWidth > 0 && b.textContent.trim() === "Talk")`,
    );
    const composer = `document.querySelector(".composer-entry textarea")`;
    await tap(composer);
    await page.send("Input.insertText", { text: "Please change it." });
    await tap(
      `[...document.querySelectorAll(".composer-entry button")].find((b) => b.textContent.trim() === "Send")`,
    );
    await page.until(`(${LINE}) !== ""`, "the line");
    const said = await page.evaluate(LINE);
    expect("the line", said === "Changed 1 article and 1 scene.", said);
    await laidOut("changed");

    // Its prose, which no agent tool writes yet (worldcrafter-yx9v).
    const topic = (await page.evaluate(
      `trial.prose(${quoted(AGENTS)})`,
    )) as string;
    await reload();
    const toTopic = () => hash(`#/topic/${topic}`, `!!(${button("Show")})`);
    if (touch) await toTopic();
    await enter("Show");
    await page.until(
      `document.querySelector(".run-change-records")?.textContent.includes(${quoted(AGENTS)}) === true`,
      "before and after",
    );
    await inView(`document.querySelector(".run-change-records")`);
    await laidOut("shown");
    await enter("Hide");

    // Typing in the open scene, then Undo before it could save itself.
    if (touch) await hash("#/doc/doc-arrival", `(${SHOWN}).includes("barrel")`);
    await page.until(`(${SHOWN}).includes(${quoted(AGENTS)})`, "the prose");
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
    await page.send("Input.insertText", { text: WRITERS });
    if (touch) await toTopic();
    await tap(button("Undo"));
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
    if (touch) await hash("#/doc/doc-arrival", `(${SHOWN}).includes("barrel")`);
    const seen = (await page.evaluate(SHOWN)) as string;
    expect(
      "the open scene should show both",
      !seen.includes(AGENTS) && seen.includes(`One barrel left.${WRITERS}`),
      seen,
    );
    // Beside the topic the scene stayed open, so its caret is where the typing
    // left it. In one pane, changing tabs drops the caret, undo or not.
    if (touch) await toItsEnd();
    else
      await page.evaluate(`document.querySelector(${quoted(PROSE)}).focus()`);
    await sleep(100);
    await page.send("Input.insertText", { text: " And after." });
    await page.until(
      `(${SHOWN}).includes(${quoted(`One barrel left.${WRITERS} And after.`)})`,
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
    if (touch) await toTopic();
    await enter("Redo");
    await page.until(`!!(${button("Undo")})`, "the redo");
    now = await stored();
    expect(
      "redo should bring the change back",
      now.mara === "Marah" && now.scene.includes(AGENTS),
      now,
    );

    // A part written over since stays, and its older text can go back.
    if (touch) await hash("#/doc/doc-arrival", `(${SHOWN}).includes("barrel")`);
    await tap(
      `[...document.querySelectorAll(${quoted(`${PROSE} > *`)})].find((b) => b.textContent.includes(${quoted(AGENTS)}))`,
    );
    await page.send("Input.insertText", { text: " Mine now. " });
    if (touch) await toTopic();
    await enter("Undo");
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
  for (const width of [320, 860, 1400])
    problems.push(...(await tryAt(`http://127.0.0.1:${server.port}`, width)));
} finally {
  server.stop(true);
}
for (const problem of problems) console.log(`FAIL: ${problem}`);
console.log(problems.length === 0 ? "\nPASS" : "\nFAIL");
process.exit(problems.length === 0 ? 0 : 1);
