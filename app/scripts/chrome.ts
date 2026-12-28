/**
 * Headless Chrome for the scripts that check the built app in a real browser:
 * serve `app/dist/`, open a page with a fresh profile, and drive it over the
 * DevTools protocol. Run `bun run build` first.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, statfsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));

export const sleep = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Serves `dist/` on a free port; the app routes by hash, so paths are files.
 * `also` may answer a request first, as a stub model does, and `folder` may
 * hold another build.
 */
export function serveApp(
  also?: (request: Request) => Promise<Response | null>,
  folder = dist,
) {
  return Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      const answer = await also?.(request);
      if (answer) return answer;
      const path = new URL(request.url).pathname;
      const file = Bun.file(join(folder, path === "/" ? "index.html" : path));
      return (await file.exists())
        ? new Response(file)
        : new Response("Not found", { status: 404 });
    },
  });
}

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

async function pageSocket(profile: string): Promise<WebSocket> {
  for (let i = 0; i < 100; i++) {
    const port = debuggingPort(profile);
    if (port !== null) {
      try {
        const targets = (await (
          await fetch(`http://127.0.0.1:${port}/json`)
        ).json()) as { type: string; webSocketDebuggerUrl: string }[];
        const found = targets.find((t) => t.type === "page");
        if (found) {
          const socket = new WebSocket(found.webSocketDebuggerUrl);
          await new Promise((resolve) =>
            socket.addEventListener("open", resolve),
          );
          return socket;
        }
      } catch {
        // Chrome is still starting.
      }
    }
    await sleep(100);
  }
  throw new Error("Chrome did not open the page");
}

/** A DevTools connection: commands, and evaluating in the page. */
function devtools(socket: WebSocket) {
  let next = 1;
  const waiting = new Map<number, (message: unknown) => void>();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data)) as { id?: number };
    if (message.id !== undefined) waiting.get(message.id)?.(message);
  });
  const send = (method: string, params: object): Promise<unknown> => {
    const id = next++;
    const reply = new Promise<unknown>((resolve) => waiting.set(id, resolve));
    socket.send(JSON.stringify({ id, method, params }));
    return reply;
  };
  const evaluate = async (expression: string): Promise<unknown> => {
    const message = (await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })) as {
      result?: { result?: { value?: unknown }; exceptionDetails?: unknown };
    };
    if (message.result?.exceptionDetails) {
      throw new Error(JSON.stringify(message.result.exceptionDetails));
    }
    return message.result?.result?.value;
  };
  const until = async (expression: string, what: string) => {
    for (let i = 0; i < 100; i++) {
      if ((await evaluate(expression)) === true) return;
      await sleep(100);
    }
    throw new Error(`timed out waiting for ${what}`);
  };
  return { send, evaluate, until };
}

export type Chrome = Awaited<ReturnType<typeof openChrome>>;

/**
 * Runs Chrome and outlives the script by a moment: when the script closes
 * this shell's input, or dies in any way at all (Ctrl-C, SIGTERM, a crash,
 * even SIGKILL), the shell reads the end of it, stops Chrome with all of its
 * children and deletes the profile. It leads its own process group, so a
 * signal sent to the script's group doesn't reach it first.
 */
const KEEPER = `
  profile=$1; shift
  TMPDIR=$profile "$@" & chrome=$!
  cat >/dev/null
  trap "" TERM
  kill -TERM 0
  wait "$chrome"
  for _ in 1 2 3 4 5; do rm -rf "$profile" && exit; sleep 0.2; done`;

/** Opens `url` in its own Chrome with an empty profile. */
export async function openChrome(url: string, window: string) {
  // Chrome gives a page little storage on a full disk, and a save in the app
  // then fails without saying why.
  const { bavail, bsize } = statfsSync(tmpdir());
  if (bavail * bsize < 2 * 1024 ** 3)
    console.error(
      `${tmpdir()} has under 2 GB free. If a page fails to save, set TMPDIR to a folder with more.`,
    );
  const profile = mkdtempSync(join(tmpdir(), "demiurge-chrome-"));
  const keeper = spawn(
    "sh",
    [
      "-c",
      KEEPER,
      "sh",
      profile,
      "google-chrome",
      "--headless=new",
      "--disable-gpu",
      // A new profile downloads some 170 MB of components otherwise.
      "--disable-component-update",
      "--disable-background-networking",
      "--no-first-run",
      `--window-size=${window}`,
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      url,
    ],
    { stdio: ["pipe", "ignore", "ignore"], detached: true },
  );
  const exited = new Promise((resolve) => keeper.once("exit", resolve));
  const close = async () => {
    keeper.stdin.end();
    await exited;
  };
  try {
    const socket = await pageSocket(profile);
    return { page: devtools(socket), close };
  } catch (cause) {
    await close();
    throw cause;
  }
}

export type Page = Chrome["page"];

/** Windows up to the Fold's inner display, on its side too, are touched. */
export const isTouched = (width: number) => width <= 971;

/** The windows Demiurge is made for, less what the Fold's browser takes. */
const HEIGHTS: Readonly<Record<number, number>> = {
  320: 640,
  875: 915,
  3840: 2160,
};

/** Lays the page out `width` pixels wide, with touch where a phone or tablet has it. */
export async function setWidth(page: Page, width: number) {
  await page.send("Emulation.setDeviceMetricsOverride", {
    width,
    height: HEIGHTS[width] ?? 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  if (isTouched(width))
    await page.send("Emulation.setTouchEmulationEnabled", {
      enabled: true,
      maxTouchPoints: 2,
    });
}

/** Saves a screenshot in `folder`, when there is one. */
export async function saveShot(
  page: Page,
  folder: string | undefined,
  name: string,
) {
  if (!folder) return;
  const { result } = (await page.send("Page.captureScreenshot", {})) as {
    result: { data: string };
  };
  await Bun.write(
    join(folder, `${name}.png`),
    Buffer.from(result.data, "base64"),
  );
}

/**
 * Drags from the middle of what `element` finds to `y`, with a finger or the
 * mouse. `before` runs with it still held, and `hold` is how long a finger
 * rests before it moves.
 */
export async function drag(
  page: Page,
  element: string,
  y: number,
  touch: boolean,
  before?: () => Promise<unknown>,
  hold = 400,
) {
  const at = (await page.evaluate(middle(element))) as {
    x: number;
    y: number;
  } | null;
  if (!at) throw new Error(`nothing to drag: ${element}`);
  const steps = Array.from({ length: 6 }, (_, i) => ({
    x: at.x,
    y: at.y + ((y - at.y) * (i + 1)) / 6,
  }));
  // A finger rests on a grip to take hold of it.
  if (touch) {
    await fingers(page, "touchStart", [at]);
    await sleep(hold);
  } else await mouse(page, "mousePressed", at.x, at.y, { buttons: 1 });
  for (const step of steps) {
    if (touch) await fingers(page, "touchMove", [step]);
    else await mouse(page, "mouseMoved", step.x, step.y, { buttons: 1 });
    await sleep(16);
  }
  await before?.();
  if (touch) await fingers(page, "touchEnd", []);
  else await mouse(page, "mouseReleased", at.x, y);
  // Chrome takes a tap this soon after a finger's drag for the end of a fling.
  await sleep(touch ? 600 : 80);
}

/** The middle of what an expression finds, evaluated in the page. */
const middle = (element: string) => `(() => {
  const at = (${element})?.getBoundingClientRect();
  return at ? { x: at.left + at.width / 2, y: at.top + at.height / 2 } : null;
})()`;

const fingers = (
  page: Page,
  type: string,
  points: { x: number; y: number }[],
) =>
  page.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: points.map((point, id) => ({ ...point, id })),
  });

const mouse = (page: Page, type: string, x: number, y: number, more = {}) =>
  page.send("Input.dispatchMouseEvent", {
    type,
    x,
    y,
    button: "left",
    clickCount: 1,
    ...more,
  });

/** Presses the middle of what `element` finds, with a finger or the mouse. */
export async function press(page: Page, element: string, touch: boolean) {
  const at = (await page.evaluate(middle(element))) as {
    x: number;
    y: number;
  } | null;
  if (!at) throw new Error(`nothing to press: ${element}`);
  if (touch) {
    await fingers(page, "touchStart", [at]);
    await fingers(page, "touchEnd", []);
  } else {
    await mouse(page, "mousePressed", at.x, at.y);
    await mouse(page, "mouseReleased", at.x, at.y);
  }
  await sleep(80);
}

const KEYS: { readonly [key: string]: number } = {
  ArrowUp: 38,
  ArrowDown: 40,
  ArrowLeft: 37,
  ArrowRight: 39,
  Enter: 13,
  Delete: 46,
  F2: 113,
  Escape: 27,
  Backspace: 8,
  Home: 36,
  End: 35,
  " ": 32,
  z: 90,
};

/** Presses one key. `more` adds to the key's going down, as `modifiers` does. */
export async function key(page: Page, name: string, more = {}) {
  const parts = {
    key: name,
    code: name === " " ? "Space" : name === "z" ? "KeyZ" : name,
    windowsVirtualKeyCode: KEYS[name],
  };
  await page.send("Input.dispatchKeyEvent", {
    type: "rawKeyDown",
    ...parts,
    ...more,
  });
  await page.send("Input.dispatchKeyEvent", { type: "keyUp", ...parts });
  await sleep(80);
}
