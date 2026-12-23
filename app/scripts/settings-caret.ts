/**
 * Checks that a writer can open Settings in the middle of a sentence and type
 * on once it closes (worldcrafter-a9ro). In headless Chrome, against the built
 * app's demo world, at 1,400 and 390 pixels: it types in a scene, opens
 * Settings with its shortcut, closes it with Escape and types again, three
 * times, once with a field of Settings used in between. Then it opens
 * Settings from the narrow screen's drawer, whose link is gone by the time it
 * closes. happy-dom has neither carets nor a browser's own dialog focus, so
 * the tests can't see this.
 *
 * Run `bun run build` first, then `bun run check:settings`.
 */
import { openChrome, serveApp, sleep } from "./chrome";

const PROSE = `document.querySelector('[data-slate-editor="true"]')`;
const STEPS = [
  { typed: "BBB", useField: true },
  { typed: "CCC", useField: false },
  { typed: "DDD", useField: false },
];

async function tryAt(origin: string, width: number): Promise<string[]> {
  const problems: string[] = [];
  const chrome = await openChrome(`${origin}/?demo#/doc/scene-4-2`, "1400,900");
  const { page } = chrome;
  const type = async (text: string) => {
    await page.send("Input.insertText", { text });
    await sleep(200);
  };
  const key = async (name: string, code: number, modifiers = 0) => {
    for (const kind of ["rawKeyDown", "keyUp"])
      await page.send("Input.dispatchKeyEvent", {
        type: kind,
        key: name,
        windowsVirtualKeyCode: code,
        modifiers,
      });
  };
  const opened = () =>
    page.until(
      `!!document.querySelector(".settings-dialog[open]")`,
      "Settings",
    );
  const close = async () => {
    await key("Escape", 27);
    await page.until(
      `!document.querySelector(".settings-dialog")`,
      "Settings to close",
    );
  };
  try {
    await page.send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await page.until(
      `!!${PROSE}?.querySelector("[data-slate-string]") && document.fonts.status === "loaded"`,
      "the scene",
    );
    await sleep(500);
    const at = (await page.evaluate(`(() => {
      const [line] = [...${PROSE}.querySelectorAll("[data-slate-string]")].sort((a, b) => b.textContent.length - a.textContent.length);
      line.scrollIntoView({ block: "center" });
      const range = document.createRange();
      range.setStart(line.firstChild, 20);
      range.setEnd(line.firstChild, 21);
      const box = range.getBoundingClientRect();
      return { x: box.left + 1, y: box.top + box.height / 2 };
    })()`)) as { x: number; y: number };
    for (const kind of ["mousePressed", "mouseReleased"])
      await page.send("Input.dispatchMouseEvent", {
        type: kind,
        ...at,
        button: "left",
        clickCount: 1,
      });
    await sleep(200);
    await type("AAA");
    for (const { typed, useField } of STEPS) {
      await key(",", 188, 2);
      await opened();
      if (useField) {
        const writing = `document.querySelector('[data-section="writing"]')`;
        await page.evaluate(`${writing}.querySelector(".role-toggle").click()`);
        await sleep(100);
        await page.evaluate(`${writing}.querySelector("textarea").focus()`);
      }
      await close();
      await type(typed);
    }
    if (!(await page.evaluate(`${PROSE}.textContent.includes("AAABBBCCCDDD")`)))
      problems.push(`${width}px: typing went on somewhere else`);
    if (width < 860) {
      await page.evaluate(`document.querySelector(".rail-toggle").click()`);
      await sleep(300);
      await page.evaluate(`(() => {
        const link = document.querySelector('#sidebar a[href*="/settings"]');
        link.focus();
        link.click();
      })()`);
      await opened();
      await close();
      await sleep(100);
      if (
        !(await page.evaluate(
          `document.activeElement.matches(".rail-toggle") === true`,
        ))
      )
        problems.push(`${width}px: the focus was lost with the drawer`);
    }
    return problems;
  } finally {
    await chrome.close();
  }
}

const server = serveApp(async () => null);
const origin = `http://127.0.0.1:${server.port}`;
let problems: string[];
try {
  problems = (
    await Promise.all([1400, 390].map((width) => tryAt(origin, width)))
  ).flat();
} finally {
  server.stop(true);
}
for (const problem of problems) console.log(`FAIL: ${problem}`);
console.log(problems.length === 0 ? "PASS" : "FAIL");
process.exit(problems.length === 0 ? 0 : 1);
