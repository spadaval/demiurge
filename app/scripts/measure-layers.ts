/**
 * Measures the signature interaction in headless Chrome: in the demo scene,
 * opening `Layers ▾` and each layer toggle in its popover, timed from click
 * to the first painted frame, then the inline Generate next and Prompt
 * showing at the caret and following it to another block, and Prompt
 * opening the request slip. Every prose block and line box is compared
 * before and after each step (any movement is reflow). Run `bun run build`
 * first, then `bun scripts/measure-layers.ts`.
 *
 * It measures three layouts: the scene alone in one pane (1440px window);
 * the scene in the left of two panes with the World inbox on the right
 * (2560px window), where the scene's pane is still wide enough (960px or
 * more) to keep its gloss column; and the scene in a pane under 960px (900px
 * window), where the notes follow the prose. Exits non-zero if a toggle
 * takes 200 ms or more, any step moves the prose, a pane has the wrong
 * width for its layout, or the open Layers popover or a row label lies
 * outside the pane.
 *
 * Each Chrome gets its own profile in a fresh temporary directory, and picks
 * a free debugging port and writes it there, so two checkouts can measure at
 * once.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { largestMovement, stepsThatMoved } from "./measure-verdict";

const page = fileURLToPath(new URL("../dist/index.html", import.meta.url));

/** A pane at least this wide keeps the gloss column (DESIGN.md). */
const PANE_GLOSS_MIN = 960;

interface Layout {
  readonly name: string;
  readonly query: string;
  readonly window: string;
  readonly panes: number;
  /** Whether the scene's pane keeps a gloss column beside the prose. */
  readonly gloss: boolean;
}

const LAYOUTS: readonly Layout[] = [
  {
    name: "one pane",
    query: "?demo&measure",
    window: "1440,900",
    panes: 1,
    gloss: true,
  },
  {
    name: "two panes",
    query: "?demo&measure&split",
    window: "2560,1000",
    panes: 2,
    gloss: true,
  },
  {
    name: "narrow pane",
    query: "?demo&measure",
    window: "900,900",
    panes: 1,
    gloss: false,
  },
];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Target {
  type: string;
  url: string;
  webSocketDebuggerUrl: string;
}

/** The port Chrome chose, from the file it writes into its profile. */
function debuggingPort(profile: string): number | null {
  try {
    const [line] = readFileSync(join(profile, "DevToolsActivePort"), "utf8")
      .split("\n")
      .filter(Boolean);
    const port = Number(line);
    return Number.isInteger(port) && port > 0 ? port : null;
  } catch {
    return null;
  }
}

async function pageTarget(profile: string): Promise<Target> {
  for (let i = 0; i < 100; i++) {
    try {
      const port = debuggingPort(profile);
      if (port === null) throw new Error("Chrome has not opened its port yet");
      const targets = (await (
        await fetch(`http://127.0.0.1:${port}/json`)
      ).json()) as Target[];
      const found = targets.find(
        (t) => t.type === "page" && t.url.includes("index.html"),
      );
      if (found) return found;
    } catch {
      // Chrome is still starting.
    }
    await sleep(100);
  }
  throw new Error("Chrome did not open the page");
}

function evaluate(socket: WebSocket, id: number, expression: string) {
  return new Promise<unknown>((resolve, reject) => {
    const onMessage = (event: MessageEvent) => {
      const message = JSON.parse(String(event.data)) as {
        id?: number;
        result?: { result?: { value?: unknown }; exceptionDetails?: unknown };
      };
      if (message.id !== id) return;
      socket.removeEventListener("message", onMessage);
      if (message.result?.exceptionDetails) {
        reject(new Error(JSON.stringify(message.result.exceptionDetails)));
      } else resolve(message.result?.result?.value);
    };
    socket.addEventListener("message", onMessage);
    socket.send(
      JSON.stringify({
        id,
        method: "Runtime.evaluate",
        params: { expression, awaitPromise: true, returnByValue: true },
      }),
    );
  });
}

interface Result {
  step: string;
  layer: string | null;
  turnedOn: boolean | null;
  msToPaint: number;
  /** Null when the page couldn't compare the boxes; see `measure-verdict.ts`. */
  maxShiftPx: number | null;
  notesShown: number;
  lineBoxes: number;
  panes: number;
  paneWidth: number;
  glossWidth: number;
  popoverInPane: boolean | null;
}

/** Runs one layout in its own Chrome; true if it passes. */
async function measure(layout: Layout): Promise<boolean> {
  const profile = mkdtempSync(join(tmpdir(), "demiurge-measure-"));
  const chrome = spawn(
    "google-chrome",
    [
      "--headless=new",
      "--disable-gpu",
      "--allow-file-access-from-files",
      `--window-size=${layout.window}`,
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      `file://${page}${layout.query}#/`,
    ],
    { stdio: "ignore" },
  );
  try {
    const target = await pageTarget(profile);
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve) => socket.addEventListener("open", resolve));
    let ready = false;
    for (let i = 0; i < 100 && !ready; i++) {
      ready =
        (await evaluate(socket, i + 1, "!!window.__layerMeasure")) === true;
      if (!ready) await sleep(100);
    }
    const results = (await evaluate(
      socket,
      1000,
      "window.__layerMeasure",
    )) as Result[];
    socket.close();
    console.log(`\n${layout.name} (window ${layout.window}):`);
    console.table(
      results.map(
        ({
          layer: _,
          turnedOn: __,
          panes: ___,
          paneWidth: ____,
          glossWidth: _____,
          ...rest
        }) => rest,
      ),
    );
    const toggles = results.filter((r) => r.layer !== null);
    const slowest = Math.max(...toggles.map((r) => r.msToPaint));
    const moved = stepsThatMoved(results);
    const first = results[0];
    const panes = first?.panes ?? 0;
    const paneWidth = first?.paneWidth ?? 0;
    const glossWidth = first?.glossWidth ?? 0;
    console.log(
      `steps: ${results.length}, toggles: ${toggles.length}, slowest toggle click-to-paint: ${slowest} ms, largest prose movement: ${largestMovement(results)}, panes: ${panes}, scene pane: ${paneWidth} px, gloss column: ${glossWidth} px`,
    );
    const problems = [
      slowest < 200 ? null : "a toggle took 200 ms or more",
      moved.length === 0 ? null : `the prose moved: ${moved.join(", ")}`,
      panes === layout.panes ? null : `expected ${layout.panes} panes`,
      !layout.gloss || (paneWidth >= PANE_GLOSS_MIN && glossWidth > 0)
        ? null
        : `the scene pane should be at least ${PANE_GLOSS_MIN}px with a gloss column beside the prose`,
      layout.gloss || (paneWidth < PANE_GLOSS_MIN && glossWidth === 0)
        ? null
        : `the scene pane should be under ${PANE_GLOSS_MIN}px, with its notes after the prose`,
      results.every((r) => r.popoverInPane !== false)
        ? null
        : "the Layers popover or a row label lies outside the pane",
    ].filter((problem) => problem !== null);
    for (const problem of problems) console.log(`FAIL: ${problem}`);
    return problems.length === 0;
  } finally {
    if (chrome.exitCode === null && chrome.signalCode === null) {
      const exited = new Promise((resolve) => chrome.once("exit", resolve));
      chrome.kill();
      await exited;
    }
    rmSync(profile, { recursive: true, force: true });
  }
}

let passed = true;
for (const layout of LAYOUTS) {
  if (!(await measure(layout))) passed = false;
}
process.exit(passed ? 0 : 1);
