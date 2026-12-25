/**
 * Tries Worldlines in headless Chrome, against the built app, at 320, 860 and
 * 1,400 pixels (worldcrafter-0e3x). It guards what the tests can't see
 * without a layout and a real page: nothing scrolls sideways, targets are
 * large enough to touch, focus goes where the writer does, a restore reaches
 * the scene that is open, a switch reloads the world on another worldline, and
 * one worldline's changes come into another and go again. It also opens Worldlines
 * on a year of 5,000 changes, and fails when that or an old moment takes over a
 * second, or bringing the year into another worldline over three.
 *
 * Run `bun run build` first, then `bun run check:versions`. With a folder as
 * its argument it saves a screenshot of each view there.
 */
import { fileURLToPath } from "node:url";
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
    fileURLToPath(new URL("versions-trial-page.ts", import.meta.url)),
  ],
  target: "browser",
  format: "iife",
});
const inPage = await built.outputs[0]?.text();

const CHANGES = 5000;
const LIMIT_MS = 1000;
const MERGE_LIMIT_MS = 3000;
const SCENE = "doc-arrival";
const AGENTS = "The agent wrote this line instead of hers.";
const TYPED = "Typed a moment before.";

const PROSE = ".prose[contenteditable=true]";
const SHOWN = `document.querySelector(${quoted(PROSE)})?.textContent ?? ""`;
const DIALOG = ".versions-dialog";
const IDLE = `!!document.querySelector(".versions-body") && !document.querySelector("${DIALOG} progress")`;
const ROWS = `document.querySelectorAll(".versions-row").length`;
/** A visible button by its words or its label. */
const named = (name: string, within = DIALOG) =>
  `[...document.querySelectorAll(${quoted(`${within} :is(button, a)`)})].find((b) => b.offsetWidth > 0 && (b.textContent.trim() === ${quoted(name)} || (b.getAttribute("aria-label") ?? "").startsWith(${quoted(name)})))`;
const version = (name: string) =>
  `[...document.querySelectorAll(".versions-body nav button")].find((b) => b.textContent.trim().startsWith(${quoted(name)}))`;
const row = (words: string) =>
  `[...document.querySelectorAll(".versions-row")].find((r) => r.textContent.includes(${quoted(words)}))`;
const TEXT = `document.querySelector("${DIALOG}")?.textContent ?? ""`;

/** What is wrong with the screen as it is laid out now. */
const LAID_OUT = (touch: boolean) => `(() => {
  const wrong = [];
  const dialog = document.querySelector("${DIALOG}");
  const main = dialog.querySelector(".versions-main");
  const box = dialog.getBoundingClientRect();
  if (box.left < 0 || box.right > innerWidth) wrong.push("the screen is wider than the window");
  if (main.scrollWidth > main.clientWidth) wrong.push("the changes scroll sideways");
  for (const part of dialog.querySelectorAll(".versions-header *, .versions-main *")) {
    const at = part.getBoundingClientRect();
    if (at.width === 0) continue;
    if (at.left < box.left - 1 || at.right > box.right + 1) wrong.push((part.className || part.tagName) + " is cut off");
  }
  if (${touch}) for (const b of dialog.querySelectorAll("button, summary, input")) {
    const at = b.getBoundingClientRect();
    if (at.width === 0) continue;
    if (at.width < 43.5 || at.height < 43.5) wrong.push((b.textContent || b.name) + " is " + at.width + " by " + at.height + "px");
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
      `versions-${width}-${where.replaceAll(" ", "-")}`,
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
  const idle = async () => {
    await sleep(60);
    await page.until(IDLE, "Worldlines to finish");
    const alert = await page.evaluate(
      `document.querySelector(".versions-alert")?.textContent ?? null`,
    );
    expect("no error", alert === null, alert);
  };
  const ready = `!!document.querySelector("#sidebar") && new URLSearchParams(location.search).has("world")`;
  const load = async () => {
    await page.until(ready, "the app");
    await page.evaluate(`${inPage}; true`);
  };
  const reloaded = async () => {
    await page.until(
      `document.readyState === "complete" && globalThis.trial === undefined`,
      "the reload",
    );
    await load();
  };
  const reload = async () => {
    await page.evaluate("globalThis.trial = undefined; location.reload()");
    await reloaded();
  };
  const drawer = async () => {
    if (
      await page.evaluate(
        `document.querySelector(".rail-toggle").getAttribute("aria-expanded") === "false"`,
      )
    ) {
      await tap(`document.querySelector(".rail-toggle")`);
      await sleep(400);
    }
  };
  const openVersions = async () => {
    await drawer();
    await tap(`document.querySelector(".versions-open")`);
    await page.until(IDLE, "Worldlines");
  };
  const submit = async (name: string) => {
    await page.until(
      `document.activeElement?.name === "name"`,
      "focus in the name",
    );
    await laidOut("name");
    await page.evaluate("document.activeElement.select()");
    await page.send("Input.insertText", { text: name });
    await key(page, "Enter", { type: "keyDown", text: "\r" });
    await idle();
  };

  try {
    await setWidth(page, width);
    await load();
    await page.evaluate("trial.seed()");
    await page.evaluate(`trial.rewrite("${SCENE}", ${quoted(AGENTS)})`);
    await reload();

    // The writer types, and opens Worldlines before that is saved.
    await page.evaluate(`location.hash = "#/doc/${SCENE}"`);
    await page.until(`(${SHOWN}).includes("barrel")`, "the scene");
    const block = `[...document.querySelectorAll(${quoted(`${PROSE} [data-slate-node=element]`)})].findLast((b) => b.textContent.includes("barrel"))`;
    await tap(block);
    await page.evaluate(`(() => {
      const range = document.createRange();
      range.selectNodeContents(${block});
      range.collapse(false);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    })()`);
    await sleep(100);
    await page.send("Input.insertText", { text: ` ${TYPED}` });
    await openVersions();
    const written = (await page.evaluate(SHOWN)) as string;
    expect("the scene should have what was typed", written.includes(TYPED));
    await laidOut("changes");
    const groups = await page.evaluate(
      `[...document.querySelectorAll(".versions-group h5")].map((h) => h.textContent)`,
    );
    expect(
      "changes are grouped by who made them",
      quoted((groups as string[]).slice(0, 2)) === quoted(["You", "Agent"]),
      groups,
    );
    await enter(named("Only the agent's"));
    await idle();
    expect("only the agent's change", (await page.evaluate(ROWS)) === 1);

    // The world right after the agent's change, by keyboard.
    await enter(`document.querySelector(".versions-row")`);
    await enter(named("See the world then"));
    await page.until(
      `document.activeElement?.classList.contains("versions-opened") === true`,
      "focus on the moment",
    );
    await tap(`document.querySelector(".versions-kind summary")`);
    await page.until(
      `document.querySelector(".versions-text") !== null`,
      "a scene's text",
    );
    await laidOut("moment");
    await enter(named("Name this moment"));
    await submit("Before the typing");
    await laidOut("named");
    await tap(named("See the world then: Before the typing"));
    await idle();

    // Restored under the open scene, and undone from the list.
    await enter(named("Restore this moment"));
    await page.until(
      `document.activeElement?.textContent === "Restore"`,
      "focus on the answer",
    );
    await laidOut("question");
    await enter(named("Restore"));
    await idle();
    expect(
      "the open scene should be restored",
      ((await page.evaluate(SHOWN)) as string).includes(AGENTS) &&
        !((await page.evaluate(SHOWN)) as string).includes(TYPED),
      await page.evaluate(SHOWN),
    );
    await tap(named("Only the agent's"));
    await idle();
    await enter(`document.querySelector(".versions-row")`);
    await inView(named("Undo"));
    await laidOut("restored");
    await tap(named("Undo"));
    await page.until(`!!(${named("Redo")})`, "the undo");
    expect(
      "undoing should bring the typing back",
      (await page.evaluate(SHOWN)) === written,
      await page.evaluate(SHOWN),
    );

    // Another worldline, from the moment that has a name.
    await tap(named("See the world then: Before the typing"));
    await idle();
    await tap(named("New worldline from here"));
    await submit("Without the typing");
    await tap(named("Compare with current"));
    await idle();
    await tap(`document.querySelector(".versions-kind summary")`);
    await laidOut("compare");
    await enter(named("Changes"));
    await key(page, "Escape");
    await page.until(
      `document.querySelector("${DIALOG}") === null`,
      "Escape to close it",
    );
    expect(
      "focus goes back to what opened it",
      await page
        .evaluate(
          `document.activeElement?.matches(".versions-open, .rail-toggle") === true`,
        )
        .then((is) => is === true),
    );

    // Switched to: another page, on that worldline, and back to Prime with it.
    await openVersions();
    await tap(version("Without the typing"));
    await idle();
    await enter(named("Switch to this worldline"));
    await page.evaluate("globalThis.trial = undefined; true");
    await enter(named("Switch"));
    await reloaded();
    const text = async () =>
      (await page.evaluate(`trial.text("${SCENE}")`)) as string;
    expect("the world is the other worldline", !(await text()).includes(TYPED));
    await openVersions();
    expect(
      "Worldlines opens on it",
      (await page.evaluate(
        `document.querySelector(".versions-summary h2").textContent`,
      )) === "Without the typing",
    );

    // One change of Prime's comes into it, whole and alone, and goes again.
    await tap(version("Prime"));
    await idle();
    await laidOut("another worldline");
    await enter(row("Typing"));
    await laidOut("a change that can be brought in");
    await enter(named("Bring into “Without the typing”"));
    await idle();
    await laidOut("one change brought in");
    expect("Prime's typing should be in", (await text()).includes(TYPED));
    await enter(row("from “Prime”"));
    await tap(named("Undo"));
    await page.until(`!!(${named("Redo")})`, "the undo");
    expect("undoing takes it out", !(await text()).includes(TYPED));
    // All of Prime's typing comes in as one change, and goes again.
    await tap(version("Prime"));
    await idle();
    await enter(named("Bring its changes in…"));
    await page.until(`!!(${named("Bring in")})`, "the question");
    await laidOut("bring in");
    await enter(named("Bring in"));
    await idle();
    await laidOut("brought in");
    expect("Prime's changes should be in", (await text()).includes(TYPED));
    await enter(row("Brought in another worldline's changes"));
    await tap(named("Undo"));
    await page.until(`!!(${named("Redo")})`, "the undo");
    expect("undoing takes them out", !(await text()).includes(TYPED));

    await tap(named("Actions for Without the typing"));
    await tap(named("Use this worldline as Prime…"));
    await page.until(
      `(${TEXT}).includes("Prime has changed")`,
      "how much Prime changed",
    );
    await laidOut("use as Prime");
    await page.evaluate("globalThis.trial = undefined; true");
    await enter(named("Use as Prime"));
    await reloaded();
    const list = JSON.parse(
      (await page.evaluate("trial.versions()")) as string,
    );
    expect("Prime is open", list.active === "main", list.active);
    expect("Prime says what it did", !(await text()).includes(TYPED));
    await openVersions();
    await enter(row("Used another worldline as Prime"));
    await tap(named("Undo"));
    await page.until(`!!(${named("Redo")})`, "the undo");
    expect("undoing gives Prime back", (await text()).includes(TYPED));
    await key(page, "Escape");

    // A year of work. Its layout doesn't change the cost.
    if (width === 1400) {
      await page.evaluate(`trial.year(${CHANGES})`);
      await reload();
      const time = (start: string, until: string) =>
        page.evaluate(
          `trial.timed(() => { ${start} }, () => ${until})`,
        ) as Promise<number>;
      const cold = await time(
        `document.querySelector(".versions-open").click()`,
        `${IDLE} && ${ROWS} > 0`,
      );
      await laidOut("year");
      const agents = await time(
        `(${named("Only the agent's")}).click()`,
        `${IDLE} && [...document.querySelectorAll(".versions-group h5")].every((h) => h.textContent === "Agent")`,
      );
      for (let i = 0; i < 3; i++) {
        await page.evaluate(`(${named("Earlier changes")}).click()`);
        await idle();
      }
      await page.evaluate(
        `[...document.querySelectorAll(".versions-row")].at(-1).click()`,
      );
      const then = await time(
        `(${named("See the world then")}).click()`,
        `${IDLE} && document.querySelector(".versions-kind") !== null`,
      );
      const file = (await page.evaluate("trial.exported()")) as {
        ms: number;
        megabytes: number;
      };
      // All of the year, into the worldline that was left behind.
      await tap(version("Without the typing"));
      await idle();
      await tap(named("Switch to this worldline"));
      await page.evaluate("globalThis.trial = undefined; true");
      await tap(named("Switch"));
      await reloaded();
      await openVersions();
      await tap(version("Prime"));
      await idle();
      await tap(named("Bring its changes in…"));
      await page.until(`!!(${named("Bring in")})`, "the question");
      const merged = await time(
        `(${named("Bring in")}).click()`,
        `${IDLE} && !!(${row("Brought in another worldline's changes")})`,
      );
      console.log(
        `A year of ${CHANGES.toLocaleString("en")} changes to 100 scenes: Worldlines opens in ${cold} ms, the agent's changes in ${agents} ms, an old moment in ${then} ms, all of it comes into another worldline in ${merged} ms, and its backup of ${file.megabytes} MB is made in ${file.ms} ms`,
      );
      for (const [what, ms] of [
        ["opening", cold],
        ["narrowing to the agent's", agents],
        ["an old moment", then],
      ] as const)
        expect(`${what} should take under ${LIMIT_MS} ms`, ms < LIMIT_MS, ms);
      expect(
        `bringing it in should take under ${MERGE_LIMIT_MS} ms`,
        merged < MERGE_LIMIT_MS,
        merged,
      );
    }
    return problems;
  } catch (cause) {
    await saveShot(page, process.argv[2], `versions-${width}-failed`);
    return [...problems, `${width}px: ${String(cause)}`];
  } finally {
    await chrome.close();
  }
}

const server = serveApp();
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
