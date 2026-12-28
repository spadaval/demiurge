/**
 * Checks that an arrow goes on from where Home or End put the caret, and that
 * typing goes on from there (worldcrafter-plnj). In headless Chrome, against
 * the built app, at 320 pixels and on the two screens it is made for: it
 * presses each sequence in a scene with a beat's header above each paragraph
 * and in the Scratchpad, all at once and with two frames between keys,
 * types two letters, and takes them back with Ctrl+Z. Then it saves and
 * reloads. happy-dom moves no caret for Home or End, so the tests can't see
 * the browser's part of this.
 *
 * Run `bun run build` first, then `bun run check:arrows`.
 */
import { fileURLToPath } from "node:url";
import { openChrome, serveApp, setWidth, sleep } from "./chrome";

const quoted = JSON.stringify;
const built = await Bun.build({
  entrypoints: [fileURLToPath(new URL("arrow-caret-page.ts", import.meta.url))],
  target: "browser",
  format: "iife",
});
const inPage = await built.outputs[0]?.text();

const CTRL = 2;
const SHIFT = 8;
const CODES: Readonly<Record<string, number>> = {
  Home: 36,
  End: 35,
  Left: 37,
  Right: 39,
  X: 88,
  Y: 89,
  z: 90,
};
const TEXT = ["Copper bells rang.", "Low lamp", "The tide turned."] as const;

/** Keys pressed with the caret at `from`, and where X and Y belong after. */
const CASES: readonly {
  keys: string;
  from?: readonly [block: number, offset: number];
  to: readonly [block: number, offset: number];
}[] = [
  { keys: "Home Right", to: [0, 1] },
  { keys: "End Left", to: [0, 17] },
  { keys: "Ctrl+Home Right", from: [2, 5], to: [0, 1] },
  { keys: "Ctrl+End Left", to: [2, 15] },
  { keys: "Home Right Right Right Right", to: [0, 4] },
  { keys: "End Left Left Left Left", to: [0, 14] },
  { keys: "Home Ctrl+Right", to: [0, 6] },
  { keys: "End Ctrl+Left", to: [0, 13] },
  // An arrow leaves a selection at the edge it points to.
  { keys: "Shift+End Left", to: [0, 5] },
  { keys: "Shift+Home Right", to: [0, 5] },
  // Into the next paragraph and back, and within a link that ends one.
  { keys: "End Right", to: [1, 0] },
  { keys: "Home Left", from: [2, 5], to: [1, 8] },
  { keys: "End Left", from: [1, 2], to: [1, 7] },
  // Without an arrow, or without Home or End.
  { keys: "Home", to: [0, 0] },
  { keys: "End", to: [0, 18] },
  { keys: "Right", to: [0, 6] },
];

const PROSE = `document.querySelector('.prose[contenteditable="true"], [aria-label="Scratchpad text"]')`;
// The text alone: a link also has a space at each side for the caret.
const STRINGS = `(block) => [...block.querySelectorAll("[data-slate-string]")]`;
const BLOCKS = `[...${PROSE}.children].map((block) => (${STRINGS})(block).map((s) => s.textContent).join(""))`;
const PLACES = [
  { name: "scene", hash: "#/doc/doc-arrival", stored: "scene" },
  { name: "Scratchpad", hash: "#/scratchpad", stored: "pad" },
] as const;

/** Slate reads the browser's caret at most once in 100 ms. */
const SETTLED = 150;

async function tryAt(origin: string, width: number): Promise<string[]> {
  const chrome = await openChrome(`${origin}/#/trash`, "1400,900");
  const { page } = chrome;
  const problems: string[] = [];

  /** Presses a key, without waiting for the page to have taken it. */
  const press = (name: string) => {
    const parts = name.split("+");
    const key = parts.pop() ?? "";
    const modifiers =
      (parts.includes("Ctrl") ? CTRL : 0) +
      (parts.includes("Shift") ? SHIFT : 0);
    const arrow = key === "Left" || key === "Right";
    const text = key === "X" || key === "Y" ? { text: key } : {};
    const event = {
      key: arrow ? `Arrow${key}` : key,
      code: arrow
        ? `Arrow${key}`
        : key.length === 1
          ? `Key${key.toUpperCase()}`
          : key,
      windowsVirtualKeyCode: CODES[key],
      modifiers,
    };
    return Promise.all([
      page.send("Input.dispatchKeyEvent", {
        type: "text" in text ? "keyDown" : "rawKeyDown",
        ...event,
        ...text,
      }),
      page.send("Input.dispatchKeyEvent", { type: "keyUp", ...event }),
    ]);
  };
  const frames = () =>
    page.evaluate(
      "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))",
    );
  const click = async ([block, offset]: readonly [number, number]) => {
    const at = (await page.evaluate(`(() => {
    const line = ${PROSE}.children[${block}].querySelector("[data-slate-string]").firstChild;
    line.parentElement.scrollIntoView({ block: "center" });
    const range = document.createRange();
    range.setStart(line, ${offset});
    range.setEnd(line, ${offset} + 1);
    const box = range.getBoundingClientRect();
    return { x: box.left + 1, y: box.top + box.height / 2 };
  })()`)) as { x: number; y: number };
    for (const type of ["mousePressed", "mouseReleased"])
      await page.send("Input.dispatchMouseEvent", {
        type,
        ...at,
        button: "left",
        clickCount: 1,
      });
  };
  const typedAt = ([block, offset]: readonly [number, number]) =>
    TEXT.map((text, i) =>
      i === block ? `${text.slice(0, offset)}XY${text.slice(offset)}` : text,
    );

  async function load() {
    await page.until(
      `!!document.querySelector("#sidebar") && new URLSearchParams(location.search).has("world")`,
      "the app",
    );
    await page.evaluate(`${inPage}; true`);
  }
  async function reload() {
    await page.evaluate("globalThis.trial = undefined; location.reload()");
    await page.until(
      `document.readyState === "complete" && globalThis.trial === undefined`,
      "the reload",
    );
    await load();
  }
  const open = async (hash: string, blocks: readonly string[]) => {
    await page.evaluate(`location.hash = ${quoted(hash)}; true`);
    await page.until(
      `!!${PROSE} && document.fonts.status === "loaded" && JSON.stringify(${BLOCKS}) === ${quoted(quoted(blocks))}`,
      `${hash} to show ${quoted(blocks)}`,
    );
  };

  async function tryCase(
    where: string,
    { keys, from = [0, 5], to }: (typeof CASES)[number],
    spaced: boolean,
  ) {
    await click(from);
    // Right after a click, Slate is still holding back the next caret.
    await (spaced ? frames() : sleep(SETTLED));
    const sent: Promise<unknown>[] = [];
    for (const name of [...keys.split(" "), "X", "Y"]) {
      sent.push(press(name));
      if (spaced) {
        await sent.at(-1);
        await frames();
      }
    }
    await Promise.all(sent);
    await sleep(SETTLED);
    const found = (await page.evaluate(`(() => {
    const selection = getSelection();
    const block = [...${PROSE}.children].findIndex((b) => b.contains(selection.anchorNode));
    let offset = selection.anchorOffset;
    for (const string of (${STRINGS})(${PROSE}.children[block] ?? document.body)) {
      if (string.contains(selection.anchorNode)) break;
      offset += string.textContent.length;
    }
    return { blocks: ${BLOCKS}, caret: [block, offset] };
  })()`)) as { blocks: string[]; caret: number[] };
    const wanted = { blocks: typedAt(to), caret: [to[0], to[1] + 2] };
    if (quoted(found) !== quoted(wanted))
      problems.push(
        `${where}, ${keys} from ${from.join(":")}${spaced ? ", two frames apart" : ""}: ${quoted(found)}`,
      );
    // Letters typed apart may be more than one step to take back.
    for (let i = 0; i < 4; i++) {
      if ((await page.evaluate(`JSON.stringify(${BLOCKS})`)) === quoted(TEXT))
        return;
      await press("Ctrl+z");
      await sleep(60);
    }
    await page.until(
      `JSON.stringify(${BLOCKS}) === ${quoted(quoted(TEXT))}`,
      `${where}, ${keys}: Ctrl+Z to take it back`,
    );
  }

  try {
    await setWidth(page, width);
    await load();
    await page.evaluate("trial.seed()");
    await reload();
    for (const place of PLACES) {
      const where = `${width}px, ${place.name}`;
      await open(place.hash, TEXT);
      if (place.stored === "scene")
        await page.until(
          `document.querySelectorAll(".beat").length === 4`,
          "the headers",
        );
      for (const spaced of [false, true])
        for (const one of CASES) await tryCase(where, one, spaced);
      // What was typed is what is saved, and what a reload shows.
      await click([0, 5]);
      await sleep(SETTLED);
      for (const name of ["Home", "Right", "X", "Y"]) void press(name);
      await page.until(
        `trial.stored().then((stored) => stored.${place.stored}.includes("CXYopper"))`,
        `${where}: the save`,
      );
      await reload();
      await open(place.hash, typedAt([0, 1]));
    }
  } catch (cause) {
    const shown = await page.evaluate(BLOCKS).catch(String);
    problems.push(`${width}px: ${String(cause)}, found ${quoted(shown)}`);
  } finally {
    await chrome.close();
  }
  return problems;
}

const server = serveApp();
const origin = `http://127.0.0.1:${server.port}`;
let problems: string[];
try {
  problems = (
    await Promise.all([320, 875, 3840].map((width) => tryAt(origin, width)))
  ).flat();
} finally {
  server.stop(true);
}
for (const problem of problems) console.log(`FAIL: ${problem}`);
console.log(problems.length === 0 ? "PASS" : "FAIL");
process.exit(problems.length === 0 ? 0 : 1);
