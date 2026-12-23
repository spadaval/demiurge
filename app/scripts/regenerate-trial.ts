/**
 * Tries regenerating AI text in a scene in headless Chrome, against the built
 * app and a stub model on this machine, at 320, 860 and 1,400 pixels
 * (worldcrafter-2zwj). It guards what the tests can't see without layout or a
 * real caret: the switch between versions fits and is large enough to touch,
 * works by finger, mouse and keyboard and keeps focus, Ctrl+Z and deleting
 * work from the keyboard, and only the version on the page is in the
 * manuscript.
 *
 * Run `bun run build` first, then `bun run check:regenerate`. With a folder as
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
import type { Trial } from "./regenerate-trial-page";

const quoted = JSON.stringify;
const built = await Bun.build({
  entrypoints: [
    fileURLToPath(new URL("regenerate-trial-page.ts", import.meta.url)),
  ],
  target: "browser",
  format: "iife",
});
const inPage = await built.outputs[0]?.text();

const FIRST = "The lamp room smelled of salt.";
const SECOND = "Cold oil, and no wind at all.";
const HALF = "Somebody had already";
const MINE = " Mine.";

/** Sends the text so far and then nothing, until it is told to stop. */
const held = (text: string) =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        const data = { choices: [{ index: 0, delta: { content: text } }] };
        controller.enqueue(
          new TextEncoder().encode(`data: ${quoted(data)}\n\n`),
        );
      },
    }),
    { headers: { "Content-Type": "text/event-stream" } },
  );

/** What the model says next, and every request it had. */
const replies: ((body: JsonObject) => Response | Promise<Response>)[] = [];
const requests: string[] = [];
const stub = async (request: Request) => {
  if (!new URL(request.url).pathname.startsWith("/v1/")) return null;
  const body = (await request.json()) as JsonObject;
  requests.push(quoted(body));
  return (
    (await replies.shift()?.(body)) ??
    new Response("nothing to say", { status: 500 })
  );
};

const PROSE = ".prose[contenteditable=true]";
const SEGMENT = `document.querySelector(${quoted(`${PROSE} [data-ai-segment]`)})`;
/** The generated text, without its caption. */
const TEXT = `[...(${SEGMENT}?.querySelectorAll("p") ?? [])].map((p) => p.textContent).join("|")`;
const SWITCH = `(${SEGMENT}?.querySelector(".ai-segment-versions")?.textContent ?? "")`;
const action = (name: string) =>
  `[...(${SEGMENT}?.querySelectorAll(".ai-segment-controls button") ?? [])].find((b) => (b.ariaLabel ?? b.textContent) === ${quoted(name)})`;
const button = (name: string, within = "document") =>
  `[...(${within}).querySelectorAll("button")].find((b) => b.offsetWidth > 0 && b.textContent.trim() === ${quoted(name)})`;
const FOCUSED = `(document.activeElement?.closest("[data-ai-segment]") ? document.activeElement.ariaLabel ?? document.activeElement.textContent : "")`;

/** What is wrong with the AI text and its caption as they are laid out now. */
const LAID_OUT = (touch: boolean) => `(() => {
  const wrong = [];
  if (document.documentElement.scrollWidth > innerWidth) wrong.push("the window scrolls sideways");
  const parts = [...document.querySelectorAll(${quoted(`${PROSE} [data-ai-segment], ${PROSE} [data-ai-segment] *`)})];
  for (const part of parts) {
    const at = part.getBoundingClientRect();
    if (at.width === 0 || part.closest("svg")) continue;
    if (at.left < 0 || at.right > innerWidth) wrong.push((part.className || part.tagName) + " is cut off");
  }
  const buttons = [...document.querySelectorAll(".ai-segment-controls button")].filter((b) => b.offsetWidth > 0);
  const boxes = buttons.map((b) => b.getBoundingClientRect());
  if (${touch}) boxes.forEach((at, i) => {
    if (at.width < 43.5 || at.height < 43.5) wrong.push((buttons[i].ariaLabel ?? buttons[i].textContent) + " is " + at.width + " by " + at.height + "px");
  });
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) wrong.push("two buttons overlap");
  }));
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
      `regenerate-${width}-${where.replaceAll(" ", "-")}`,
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
  /** Presses a button of the caption with the keyboard, as Tab would reach it. */
  const enter = async (name: string) => {
    await inView(action(name));
    await page.evaluate(`(${action(name)}).focus()`);
    await key(page, "Enter", { type: "keyDown", text: "\r" });
  };
  /** Waits for the AI text to read `text`, as `versions` of them. */
  const shows = async (text: string, versions: string) => {
    await page.until(
      `${TEXT} === ${quoted(text)} && ${SWITCH} === ${quoted(versions)}`,
      `“${text}” as “${versions}”`,
    );
  };
  const focusOn = (name: string) =>
    page.until(`${FOCUSED} === ${quoted(name)}`, `focus on ${name}`);
  /** Puts the caret in the AI text: at its end, or around all of it. */
  const caret = async (all = false) => {
    await tap(`${SEGMENT}?.querySelector("p")`);
    await page.evaluate(`(() => {
      const range = document.createRange();
      range.selectNodeContents(${SEGMENT}.querySelector("p"));
      if (!${all}) range.collapse(false);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    })()`);
    await sleep(100);
  };
  const saved = () =>
    page.until(
      `trial.stored().then(({ manuscript }) => manuscript.includes(${TEXT}.split("|")[0]))`,
      "the save",
    );
  const load = async () => {
    await page.until(
      `!!document.querySelector("#sidebar-trees") && new URLSearchParams(location.search).has("world")`,
      "the app",
    );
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

  try {
    replies.length = 0;
    requests.length = 0;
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
    await page.evaluate(`location.hash = "#/doc/doc-arrival"`);
    await tap(
      `[...document.querySelectorAll(${quoted(`${PROSE} > *`)})].find((b) => b.textContent.startsWith("One barrel left."))`,
    );
    replies.push(streamed([FIRST]));
    // It comes a moment after the caret rests, and moves into place.
    await page.until(
      `document.querySelector(".inline-generate")?.dataset.visible === "true"`,
      "Generate next",
    );
    await sleep(400);
    await tap(`document.querySelector(".inline-generate-next")`);
    await shows(FIRST, "");
    await page.until(`!!(${action("Regenerate")})`, "the end");
    await laidOut("one");
    await caret();
    await page.send("Input.insertText", { text: MINE });

    // Another version, by finger or mouse, and back to the edited first.
    replies.push(streamed([SECOND]));
    await tap(action("Regenerate"));
    await shows(SECOND, "Version 2 of 2");
    await laidOut("two");
    await tap(action("Previous version"));
    await shows(FIRST + MINE, "Version 1 of 2");
    await focusOn("Previous version");
    await laidOut("back to the first");

    // The keyboard goes on from there, past the end too.
    await enter("Next version");
    await shows(SECOND, "Version 2 of 2");
    await focusOn("Next version");
    await key(page, "Enter", { type: "keyDown", text: "\r" });
    await shows(SECOND, "Version 2 of 2");

    // Stopped part-way, both earlier ones are as they were.
    replies.push(() => held(HALF));
    await enter("Regenerate");
    await page.until(`${TEXT} === ${quoted(HALF)}`, "part of the text");
    await focusOn("Stop");
    await laidOut("writing");
    await key(page, "Enter", { type: "keyDown", text: "\r" });
    await shows(HALF, "Version 3 of 3");
    await focusOn("Regenerate");

    // Ctrl+Z takes it back, and Ctrl+Shift+Z brings it again.
    await caret();
    await key(page, "z", { modifiers: 2 });
    await shows(SECOND, "Version 2 of 2");
    await key(page, "z", { modifiers: 10 });
    await shows(HALF, "Version 3 of 3");

    // One deleted while it is written gives its place back.
    replies.push(() => held("Not this one"));
    await tap(action("Regenerate"));
    await page.until(`${TEXT} === "Not this one"`, "part of the text");
    await caret(true);
    await key(page, "Delete");
    await shows(HALF, "Version 3 of 3");

    // It is all there after a reload, with one version in the manuscript.
    await saved();
    await reload();
    await shows(HALF, "Version 3 of 3");
    await tap(action("Previous version"));
    await shows(SECOND, "Version 2 of 3");
    await saved();
    const stored = (await page.evaluate("trial.stored()")) as Awaited<
      ReturnType<Trial["stored"]>
    >;
    expect(
      "only the version shown should be in the manuscript",
      stored.manuscript.includes(SECOND) &&
        !stored.manuscript.includes(FIRST) &&
        !stored.manuscript.includes(HALF),
      stored.manuscript,
    );
    expect(
      "nothing should be archived",
      !stored.kinds.includes("ai_provenance_archived"),
      stored.kinds,
    );
    expect(
      "every version should be from the same request",
      requests.length === 4 && new Set(requests).size === 1,
      requests.length,
    );

    // Accepted, the others are in Outline & versions.
    await enter("Accept");
    await page.until(`${SEGMENT} === null`, "plain text");
    await page.until(
      `document.body.textContent.includes("The other 2 versions are under Alternatives in Outline & versions.")`,
      "where the others are",
    );
    await saveShot(page, process.argv[2], `regenerate-${width}-accepted`);
    await tap(button("Outline & versions"));
    const alternatives = `[...document.querySelectorAll(".passages-toggle")].find((b) => b.textContent.includes("Alternatives"))`;
    await page.until(`!!(${alternatives})`, "Alternatives");
    if (
      (await page.evaluate(
        `(${alternatives}).getAttribute("aria-expanded")`,
      )) !== "true"
    )
      await tap(alternatives);
    await inView(`document.querySelector(".passages-branch")`);
    expect(
      "the panel should fit",
      (await page.evaluate(
        "document.documentElement.scrollWidth <= innerWidth",
      )) === true,
    );
    await saveShot(page, process.argv[2], `regenerate-${width}-panel`);
    await tap(
      `document.querySelector('.passages-version[data-active="false"] .passages-action-strong')`,
    );
    await shows(FIRST + MINE, "Version 1 of 3");
    return problems;
  } catch (cause) {
    await saveShot(page, process.argv[2], `regenerate-${width}-failed`);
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
