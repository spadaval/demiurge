/**
 * Tries World rules and Continuity in headless Chrome, over the built app, at
 * 4K with a mouse and on the Fold's inner display with a finger: a starter
 * rule is added, turned off, when what it found goes, and on, finds what
 * breaks it on Continuity, in links a finger can press, and
 * leads there, is broken and put right, removed and brought back by Undo, and
 * is the same after a reload. Then it times typing in the code of a rule while
 * the rules run on a book of 200 scenes.
 *
 * Run `bun run build` first, then `bun run check:rules [folder for pictures]`.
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
import type { Trial } from "./rules-trial-page";

const folder = process.argv[2];
const quoted = JSON.stringify;
const built = await Bun.build({
  entrypoints: [fileURLToPath(new URL("rules-trial-page.ts", import.meta.url))],
  target: "browser",
  format: "iife",
  define: { "import.meta.url": "location.href" },
});
const inPage = await built.outputs[0]?.text();
const server = serveApp();
const origin = `http://127.0.0.1:${server.port}`;
const problems: string[] = [];
const expect = (what: string, passed: boolean, found?: unknown) => {
  if (!passed)
    problems.push(
      `${what}${found === undefined ? "" : `, found ${quoted(found)}`}`,
    );
};

async function open(width: number) {
  const chrome = await openChrome(`${origin}/#/trash`, `${width},900`);
  const { page } = chrome;
  await setWidth(page, width);
  const touch = width < 3000;
  const call = <T>(expression: string) =>
    page.evaluate(expression) as Promise<T>;
  const ready = async () => {
    await page.until(
      `document.readyState === "complete" && !globalThis.trial && !!document.querySelector(".pane") && new URLSearchParams(location.search).has("world")`,
      "the app",
    );
    await page.evaluate(`${inPage}; true`);
  };
  await ready();
  const control = (name: string) =>
    `[...document.querySelectorAll("button, a, [role=menuitem]")].find((b) => b.offsetWidth > 0 && (b.getAttribute("aria-label") ?? b.textContent).trim() === ${quoted(name)})`;
  const tap = async (element: string) => {
    await page.until(`!!(${element})`, element);
    await page.evaluate(`(${element}).scrollIntoView({ block: "center" })`);
    await sleep(80);
    await press(page, element, touch);
  };
  const go = async (at: string, seen: string) => {
    await page.evaluate(`location.hash = "#/world?at=${at}"; true`);
    await page.until(`!!document.querySelector(${quoted(seen)})`, at);
  };
  return {
    page,
    call,
    control,
    tap,
    go,
    touch,
    close: chrome.close,
    async reload() {
      await page.evaluate("globalThis.trial = undefined; location.reload()");
      await sleep(300);
      await ready();
    },
    /** Puts text in the code in place of all that is there. */
    async write(text: string) {
      await tap(`document.querySelector(".rule-code")`);
      await page.evaluate(`document.querySelector(".rule-code").select()`);
      await page.send("Input.insertText", { text });
    },
    status: (words: string) =>
      page.until(
        `document.querySelector(".rule-status > span")?.textContent === ${quoted(words)}`,
        `the rule to say ${words}`,
      ),
    rules: () => call<Awaited<ReturnType<Trial["rules"]>>>("trial.rules()"),
    shot: (name: string) =>
      saveShot(page, folder, `${touch ? "fold" : "4k"}-${name}`),
    async sound(where: string) {
      const wide = await call<number>(
        `Math.max(document.documentElement.scrollWidth - innerWidth, document.querySelector(".page").scrollWidth - document.querySelector(".page").clientWidth)`,
      );
      expect(`${where} scrolls sideways at ${width}px`, wide <= 0, wide);
      if (!touch) return;
      const small = await call<string[]>(
        `[...document.querySelectorAll(":is(.findings, .contradictions, .rule-failures, .pacing) .row-body :is(a, button)")].filter((b) => b.offsetWidth > 0 && b.getBoundingClientRect().height < 43.5).map((b) => b.textContent + " " + b.getBoundingClientRect().height)`,
      );
      expect(
        `${where} has links too small for a finger`,
        small.length === 0,
        small,
      );
    },
  };
}

async function theRule(width: number) {
  const app = await open(width);
  const { page, control, tap, go, status, rules, call, shot, sound } = app;
  try {
    await page.evaluate("trial.broken()");
    await app.reload();
    const { name, code } = await call<Trial["starter"]>("trial.starter");
    await go("rules", ".report-start");
    await tap(control("Add rule"));
    await tap(control(name));
    await page.until(`!!document.querySelector(".rule-code")`, "the rule");
    await status("1 finding");
    await sound("World rules");
    const flip = `document.querySelector("[role=switch]")`;
    for (const on of [false, true]) {
      await tap(flip);
      await page.until(
        `${flip}.getAttribute("aria-checked") === "${on}"`,
        "the switch",
      );
      await page.until(
        `${on ? "!!" : "!"}document.querySelector(".rule-found")`,
        on ? "what it found again" : "what it found to go",
      );
    }
    expect("the rule is stored", (await rules())[0]?.enabled === true);

    await go("contradictions", ".findings > li");
    await sound("Continuity");
    await shot("finding");
    const link = `[...document.querySelectorAll(".findings a")].at(-1)`;
    const to = await call<string>(`${link}.textContent`);
    await tap(link);
    await page.until(
      `document.querySelector(".page-title")?.textContent.includes(${quoted(to)}) || document.querySelector(".page-title")?.value?.includes(${quoted(to)})`,
      `the page of ${to}`,
    );

    // Its name on Continuity goes to its code.
    await go("contradictions", ".findings > li");
    await tap(control(name));
    await page.until(`!!document.querySelector(".rule-code")`, "its code");
    const wrong = "(world) => {\n  return [;\n}";
    await app.write(wrong);
    await tap(control("Run"));
    await status("Can’t be read");
    expect("Run saves the code", (await rules())[0]?.code === wrong);
    expect("the error says its line", await call(`!!(${control("Line 2")})`));
    await shot("error");
    // Long code, with Run at the window's edge and what it says below that.
    await app.write(`(world) => {\n  return [;\n${"  // more\n".repeat(60)}}`);
    await page.evaluate(`document.querySelector(".page").scrollTop = 0`);
    await sleep(80);
    await press(page, control("Run"), app.touch);
    await page.until(
      `(() => { const found = document.querySelector(".rule-found:not([data-stale]) .rule-failure")?.getBoundingClientRect(); return !!found && found.bottom <= document.querySelector(".page").getBoundingClientRect().bottom + 1; })()`,
      "what went wrong under long code to be in sight",
    );
    await shot("error-long");
    await app.write(wrong);
    await tap(control("Run"));
    await status("Can’t be read");
    await go("contradictions", ".rule-failure");
    await sound("Continuity with a rule that failed");
    expect(
      "Continuity names the rule that can't be read",
      await call(
        `document.querySelector(".rule-failure").textContent.startsWith(${quoted(name)})`,
      ),
    );

    await go("rules", ".rule-code");
    await app.write(code);
    await tap(control("Run"));
    await status("1 finding");

    await tap(control(`More actions for ${name}`));
    await tap(control("Remove rule"));
    await page.until(`!document.querySelector(".rule")`, "the rule to go");
    expect("no rule is stored", (await rules()).length === 0);
    await tap(control("Undo"));
    await page.until(`!!document.querySelector(".rule")`, "the rule back");
    const before = await rules();
    expect(
      "Undo brings the rule back whole",
      quoted(before) === quoted([{ name, code, enabled: true }]),
      before,
    );
    await app.reload();
    await status("1 finding");
    expect(
      "a reload changes nothing",
      quoted(await rules()) === quoted(before) &&
        (await call(`document.querySelector(".rule-code").value`)) === code,
    );
    console.log(`${width}px: every step done`);
  } finally {
    await app.close();
  }
}

/** The keys typed, and how long each took to be on the screen. */
const TIMED = `(() => {
  globalThis.typed = [];
  document.querySelector(".rule-code").addEventListener("input", (event) => {
    const from = event.timeStamp;
    const running = !!document.querySelector("[data-status=running]");
    requestAnimationFrame(() => setTimeout(() => typed.push({ took: performance.now() - from, running })));
  });
  return true;
})()`;

async function theTyping(width: number) {
  const app = await open(width);
  const { page, control, tap, go, call } = app;
  try {
    await page.evaluate("trial.long()");
    await app.reload();
    await go("rules", ".rule");
    await tap(control("Never ends"));
    await app.status("Running").catch(() => {});
    await page.until(
      `!document.querySelector("[data-status=running]")`,
      "the first run to end",
    );
    // As a flex box, a link would lose the space between a scene's number and name.
    await go("contradictions", ".findings > li");
    await app.sound("Continuity on a long book");
    const gaps = await call<number[]>(
      `[...document.querySelectorAll(".findings a:has(.num)")].map((a) => {
        const number = a.querySelector(".num");
        const range = document.createRange();
        range.selectNodeContents(a.lastChild);
        return range.getClientRects()[0].left - number.getBoundingClientRect().right;
      })`,
    );
    expect(
      `at ${width}px a finding's scene has a space after its number`,
      gaps.length > 0 && gaps.every((gap) => gap > 1),
      [gaps.length, Math.min(...gaps)],
    );
    await go("rules", ".rule-code");
    await tap(`document.querySelector(".rule-code")`);
    await page.evaluate(TIMED);
    const type = async (count: number) => {
      for (let i = 0; i < count; i++) {
        await page.send("Input.insertText", { text: "x" });
        await sleep(25);
      }
    };
    await key(page, "End");
    await type(40);
    const idle = await call<{ took: number }[]>("typed.splice(0)");
    // What was typed is saved, and all the rules run again: the snapshot of
    // the book, then two seconds of a rule that never ends.
    await page.evaluate(
      `document.querySelector(".rule-code").blur(); document.querySelector(".rule-code").focus(); true`,
    );
    await page.until(
      `!!document.querySelector("[data-status=running]")`,
      "a run",
    );
    await type(60);
    const during = (
      await call<{ took: number; running: boolean }[]>("typed.splice(0)")
    ).filter(({ running }) => running);
    const say = (keys: { took: number }[]) => {
      const sorted = keys.map(({ took }) => took).sort((a, b) => a - b);
      const at = (part: number) =>
        Math.round(sorted[Math.floor((sorted.length - 1) * part)] ?? 0);
      return {
        text: `${sorted.length} keys, half on the screen within ${at(0.5)} ms, the slowest after ${at(1)} ms`,
        half: at(0.5),
        most: at(1),
      };
    };
    const [rest, busy] = [say(idle), say(during)];
    console.log(
      `${width}px, typing in a rule beside 200 scenes:\n  no run: ${rest.text}\n  in a run: ${busy.text}`,
    );
    expect("keys were typed in a run", during.length >= 15, during.length);
    expect("typing in a run is as fast", busy.half <= 50, busy);
    expect("no key in a run waits long", busy.most <= 200, busy);
  } finally {
    await app.close();
  }
}

try {
  for (const width of [3840, 875]) await theRule(width);
  for (const width of [3840, 875]) await theTyping(width);
} finally {
  server.stop(true);
}
if (problems.length > 0) {
  console.error(problems.map((problem) => `- ${problem}`).join("\n"));
  process.exit(1);
}
console.log("World rules and Continuity work.");
