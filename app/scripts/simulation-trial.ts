/**
 * Tries Simulate in headless Chrome, over the built app, at 4K with a mouse
 * and on the Fold's inner display with a finger. From What happens next it
 * chooses who is there and when, types both fields, stops a run, runs one,
 * reads a move and what was sent for it, takes the scene back with Undo, adds
 * it again, asks the Director again after a beat was reworded, makes a change
 * upstream and takes that back, and reloads. From a scene's own tools it runs
 * one that is placed, and places the one that isn't. No model is asked: a stub
 * in the page answers, and what it was sent is read back.
 *
 * Run `bun run build` first, then `bun run check:simulation [folder for
 * pictures]`.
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
import {
  FIRST_BEATS,
  NEXT_BEATS,
  SIMULATE_WORLD,
  stubModel,
  UPSTREAM,
} from "./simulate-seed";
import type { Trial } from "./simulation-trial-page";

const SITUATION = "The lamp has gone out, and the log book lies open.";
const SECRET = "Her brother drowned on the wreck. She must not say so yet.";
const REWORDED = "Ivo asks for the date, and will not say why";

const folder = process.argv[2];
const quoted = JSON.stringify;
const built = await Bun.build({
  entrypoints: [
    fileURLToPath(new URL("simulation-trial-page.ts", import.meta.url)),
  ],
  target: "browser",
  format: "iife",
  define: { "import.meta.url": "location.href" },
});
const inPage = await built.outputs[0]?.text();
const server = serveApp();
const origin = `http://127.0.0.1:${server.port}`;
const problems: string[] = [];

async function theScreen(width: number) {
  const chrome = await openChrome(`${origin}/#/overview`, `${width},900`);
  const { page } = chrome;
  await setWidth(page, width);
  const touch = width < 3000;
  const expect = (what: string, passed: boolean, found?: unknown) => {
    if (!passed)
      problems.push(
        `${width}px: ${what}${found === undefined ? "" : `, found ${quoted(found)}`}`,
      );
  };
  const same = (what: string, found: unknown, wanted: unknown) =>
    expect(what, quoted(found) === quoted(wanted), found);
  const call = <T>(expression: string) =>
    page.evaluate(expression) as Promise<T>;
  const world = () =>
    call<Awaited<ReturnType<Trial["world"]>>>("trial.world()");
  const ready = async (model: Parameters<typeof stubModel>[0]) => {
    await page.until(
      `document.readyState === "complete" && !globalThis.trial && !!document.querySelector(".pane") && new URLSearchParams(location.search).has("world")`,
      "the app",
    );
    await page.evaluate(`${inPage}; ${stubModel(model)}; true`);
  };
  const reload = async (model: Parameters<typeof stubModel>[0] = {}) => {
    // While a save is on its way the app asks before leaving. Headless Chrome
    // shows that question to nobody, and the page then never answers again.
    await page.until(
      `window.dispatchEvent(new Event("beforeunload", { cancelable: true }))`,
      "the app to have saved, and let the page go",
    );
    await page.evaluate("globalThis.trial = undefined; location.reload()");
    await sleep(300);
    await ready(model);
  };
  const control = (name: string, within = "body") =>
    `[...document.querySelectorAll(${quoted(`${within} :is(button, a, summary, [role^=menuitem])`)})].find((b) => b.offsetWidth > 0 && (b.getAttribute("aria-label") ?? b.textContent).trim() === ${quoted(name)})`;
  const RUN = `document.querySelector(".simulate-foot button")`;
  const tap = async (element: string) => {
    await page.until(`!!(${element})`, element);
    await page.evaluate(`(${element}).scrollIntoView({ block: "center" })`);
    await sleep(80);
    // A finger lands on what is on top.
    const covered = await call<string | null>(`(() => {
      const element = ${element};
      const { left, top, width, height } = element.getBoundingClientRect();
      const hit = document.elementFromPoint(left + width / 2, top + height / 2);
      return hit && (element.contains(hit) || hit.contains(element)) ? null : (hit?.className ?? "nothing");
    })()`);
    expect(`something covers ${element}`, covered === null, covered);
    await press(page, element, touch);
  };
  const type = async (field: string, text: string) => {
    await tap(field);
    await page.evaluate(`(${field}).select()`);
    await page.send("Input.insertText", { text });
    await sleep(60);
  };
  const FIELD = (at: number) =>
    `document.querySelectorAll(".simulate textarea")[${at}]`;
  const choose = async (event: string) => {
    await page.evaluate(
      `{ const event = document.querySelector('.simulate select[aria-label="Event"]'); event.value = ${quoted(event)}; event.dispatchEvent(new Event("change", { bubbles: true })); }`,
    );
    await sleep(100);
  };
  const at = async (documentId: string) => {
    await page.evaluate(`location.hash = "#/doc/${documentId}"; true`);
    await page.until(
      `location.hash.includes(${quoted(documentId)}) && !!document.querySelector(".document-ways [data-simulate]") && !!document.querySelector(".prose")`,
      documentId,
    );
    await sleep(200);
  };
  const ended = () =>
    page.until(
      `document.querySelector(".simulate-status")?.textContent === "" && !!document.querySelector(".simulate-outcome") && ${RUN}?.textContent === "Run"`,
      "the end of the run",
    );
  const beats = () =>
    call<string[]>(
      `[...document.querySelectorAll(".beat-name")].map((b) => b.value).filter(Boolean)`,
    );
  const until = async (what: string, passed: () => Promise<boolean>) => {
    for (let i = 0; i < 50; i++) {
      if (await passed()) return;
      await sleep(100);
    }
    expect(what, false, (await world()).scenes);
  };
  const sound = async (where: string) => {
    const wide = await call<number>(
      `Math.max(document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll(".page")].map((page) => page.scrollWidth - page.clientWidth))`,
    );
    expect(`${where} scrolls sideways`, wide <= 0, wide);
    const small = await call<string[]>(
      `[...document.querySelectorAll(".simulate :is(button, summary, select, textarea)")].filter((b) => b.offsetWidth > 0 && b.getBoundingClientRect().height < ${touch ? 44 : 20}).map((b) => (b.getAttribute("aria-label") ?? b.textContent) + " " + b.getBoundingClientRect().height)`,
    );
    same(`${where} has nothing too small to press`, small, []);
  };
  const shot = (name: string) =>
    saveShot(page, folder, `${touch ? "fold" : "4k"}-simulation-${name}`);

  try {
    await ready({});
    await page.evaluate(SIMULATE_WORLD);
    await reload({ waiting: ["Ivo"], upstream: true });
    const before = await world();

    // From What happens next: when it opens, who is there, and two fields.
    await at("doc-confession");
    await tap(`document.querySelector(".what-next [data-simulate]")`);
    await page.until(`!!document.querySelector(".simulate")`, "the strip");
    for (const name of ["Ivo", "Mara"])
      if (await call(`!!(${control(`Take out ${name}`)})`))
        await tap(control(`Take out ${name}`));
    // Run says what it needs by going there, where a finger has no tooltip.
    const asksFor = async (what: string, element: string) => {
      await tap(RUN);
      await page
        .until(
          `(() => { const wanted = ${element}; const { top, bottom } = wanted.getBoundingClientRect(); return document.activeElement === wanted && getComputedStyle(wanted).outlineStyle === "solid" && top >= 0 && bottom <= innerHeight; })()`,
          what,
        )
        .catch(() => expect(`Run goes to ${what}, and marks it`, false));
    };
    const EVENT = `document.querySelector('.simulate select[aria-label="Event"]')`;
    await asksFor("when it opens", EVENT);
    await shot("wanted");
    await choose("wreck");
    await asksFor("who is there", control("Add a character", ".simulate"));
    same("a Run that needs something asks nobody", await world(), before);
    for (const name of ["Mara", "Ivo"]) {
      await tap(control("Add a character", ".simulate"));
      await tap(control(name, "[role=menu]"));
    }
    await type(FIELD(0), SITUATION);
    await type(FIELD(1), SECRET);
    await sound("the strip, filled in,");
    await shot("setup");

    // Ivo never answers. Stop keeps Mara's move and writes nothing.
    await tap(RUN);
    await page.until(
      `document.querySelector(".simulate-status")?.textContent.startsWith("1 of 2")`,
      "one move",
    );
    expect(
      "closing the tab in a run is asked about",
      await call(
        `!window.dispatchEvent(new Event("beforeunload", { cancelable: true }))`,
      ),
    );
    await tap(control("Stop", ".simulate"));
    await ended();
    expect(
      "a stopped run keeps the move that came",
      await call(
        `document.querySelectorAll("details.simulate-move").length === 1`,
      ),
    );
    // The call it stopped is over a moment later, and starts nothing again.
    await sleep(200);
    expect(
      "a stopped run stays stopped",
      await call(
        `${RUN}.textContent === "Run" && window.dispatchEvent(new Event("beforeunload", { cancelable: true }))`,
      ),
    );
    same("a stopped run writes nothing", (await world()).scenes, before.scenes);

    // All of them answer.
    await page.evaluate(`${stubModel({ upstream: true })}; true`);
    await tap(RUN);
    await page.until(
      `${quoted(FIRST_BEATS)}.every((name) => [...document.querySelectorAll(".beat-name")].some((b) => b.value === name))`,
      "the beats in the new scene",
    );
    await ended();
    const sent =
      await call<{ who: string | null; body: string }[]>("window.simulated");
    same(
      "two characters and the Director are asked",
      sent.map(({ who }) => who),
      ["Mara", "Ivo", null],
    );
    expect(
      "the situation is told to all of them",
      sent.every(({ body }) => body.includes(SITUATION)),
    );
    same(
      "only the Director is sent the Director's notes",
      sent.filter(({ body }) => body.includes(SECRET)).map(({ who }) => who),
      [null],
    );
    same("the beats are in the beat editor", await beats(), FIRST_BEATS);
    const ran = await world();
    same("one scene was added", ran.scenes.length, before.scenes.length + 1);

    const mara = `document.querySelector(".simulate-move > summary")`;
    await tap(mara);
    await tap(control("What was sent for Mara"));
    await page.until(`!!document.querySelector("dialog[open]")`, "the request");
    expect(
      "the stored request says what she was told, and not the secret",
      await call(
        `(() => { const text = document.querySelector("dialog[open]").textContent; return text.includes(${quoted(SITUATION)}) && !text.includes(${quoted(SECRET)}); })()`,
      ),
    );
    await shot("request");
    await key(page, "Escape");
    await page.until(`!document.querySelector("dialog[open]")`, "it to close");
    await sound("a finished run");
    await shot("finished");

    // One Undo takes back the scene, its beats and its event.
    await tap(control("Undo", ".simulate-outcome"));
    await until("Undo takes the whole run back", async () => {
      const { scenes, events } = await world();
      return (
        quoted(scenes) === quoted(before.scenes) &&
        quoted(events) === quoted(before.events)
      );
    });

    // Again, then the Director alone, after one of its beats was reworded.
    await at("doc-confession");
    await page.evaluate(`${stubModel({ upstream: true })}; true`);
    await tap(RUN);
    await page.until(
      `document.querySelectorAll(".beat-name").length >= 3`,
      "the beats again",
    );
    await ended();
    const reworded = `[...document.querySelectorAll(".beat-name")].find((b) => b.value === ${quoted(FIRST_BEATS[1])})`;
    await type(reworded, REWORDED);
    await page.evaluate(`document.activeElement.blur(); true`);
    await until(
      "the reworded beat is saved",
      async () =>
        (await world()).scenes.at(-1)?.beats.includes(REWORDED) === true,
    );
    await tap(control("Regenerate Director"));
    await until(
      "the Director's new beats land after the kept one",
      async () =>
        quoted((await world()).scenes.at(-1)?.beats) ===
        quoted([REWORDED, ...NEXT_BEATS]),
    );
    await ended();
    same("the beat editor shows them", await beats(), [
      REWORDED,
      ...NEXT_BEATS,
    ]);
    same(
      "nobody but the Director was asked again",
      await call(`window.simulated.slice(3).map(({ who }) => who)`),
      [null],
    );
    await shot("regenerated");

    // A change upstream, and back.
    const facts = (await world()).facts;
    const change = `[...document.querySelectorAll(".simulate-upstream > li")].find((li) => li.textContent.includes(${quoted(UPSTREAM)}))`;
    await tap(control("Make this change"));
    await until("the change upstream is made", async () =>
      (await world()).facts.includes(`${UPSTREAM}.`),
    );
    await page.until(`!!(${change})?.querySelector(".run-change")`, "its Undo");
    await sound("a change upstream");
    await tap(
      `[...(${change}).querySelectorAll("button")].find((b) => b.textContent.trim() === "Undo")`,
    );
    await until(
      "Undo takes the change upstream back",
      async () => quoted((await world()).facts) === quoted(facts),
    );

    // A reload loses neither the story nor what was typed.
    const last = await world();
    await reload();
    same("a reload changes nothing", await world(), last);
    await page.until(
      `document.querySelectorAll(".beat-name").length >= 3 && !!(${FIELD(1)})`,
      "the scene after a reload",
    );
    same(
      "what was typed is still there",
      await call(`[${FIELD(0)}.value, ${FIELD(1)}.value]`),
      [SITUATION, SECRET],
    );

    // From a scene's own tools, one that has a place.
    await at("doc-arrival");
    await tap(`document.querySelector(".document-ways [data-simulate]")`);
    await type(FIELD(0), SITUATION);
    await tap(RUN);
    await until(
      "a run on a scene adds its beats to it",
      async () =>
        quoted((await world()).scenes[0]?.beats) === quoted(FIRST_BEATS),
    );
    await ended();
    await tap(control("Undo", ".simulate-outcome"));
    await until(
      "Undo takes them out",
      async () => quoted((await world()).scenes[0]?.beats) === quoted([]),
    );

    // And the one that has none, which is placed first.
    await at("doc-confession");
    await tap(`document.querySelector(".document-ways [data-simulate]")`);
    await page.until(
      `!!(${control("Place the scene")})`,
      "the way to place the scene",
    );
    await shot("unplaced");
    await asksFor("when the scene opens", EVENT);
    await choose("wreck");
    await asksFor("the way to place it", control("Place the scene"));
    await tap(control("Place the scene"));
    await page.until(
      `!(${control("Place the scene")}) && !document.querySelector(".simulate [data-needed]")`,
      "nothing more to be needed, once it is placed",
    );
    // With the keyboard alone.
    await page.evaluate(`${stubModel({})}; ${FIELD(0)}.focus(); true`);
    await key(page, "Enter", { modifiers: 2 });
    await until("Ctrl+Enter runs it", async () =>
      (await world()).scenes.some(
        ({ documentId, beats }) =>
          documentId === "doc-confession" &&
          quoted(beats) === quoted(FIRST_BEATS),
      ),
    );
    await ended();
    await sound("a run on the scene");
    console.log(`${width}px: every step done`);
  } catch (error) {
    await shot("stuck");
    throw new Error(`${width}px: ${error}`);
  } finally {
    await chrome.close();
  }
}

try {
  const done = await Promise.allSettled([3840, 875].map(theScreen));
  for (const each of done)
    if (each.status === "rejected") problems.push(String(each.reason));
} finally {
  server.stop(true);
}
if (problems.length > 0) {
  console.error(problems.map((problem) => `- ${problem}`).join("\n"));
  process.exit(1);
}
console.log("Simulate works.");
