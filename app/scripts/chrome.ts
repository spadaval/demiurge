/**
 * Headless Chrome for the scripts that check the built app in a real browser:
 * serve `app/dist/`, open a page with a fresh profile, and drive it over the
 * DevTools protocol. Run `bun run build` first.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));

export const sleep = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Serves `dist/` on a free port; the app routes by hash, so paths are files.
 * `also` may answer a request first, as a stub model does.
 */
export function serveApp(
  also?: (request: Request) => Promise<Response | null>,
) {
  return Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      const answer = await also?.(request);
      if (answer) return answer;
      const path = new URL(request.url).pathname;
      const file = Bun.file(join(dist, path === "/" ? "index.html" : path));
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

/** How to end each Chrome that is open, when the script ends without it. */
const open = new Set<() => void>();
process.on("exit", () => {
  for (const end of open) end();
});
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.once(signal, () => process.exit(1));

/**
 * Opens `url` in its own Chrome with an empty profile. A profile is 170 MB of
 * the machine's temporary space, so it goes however the script ends.
 */
export async function openChrome(url: string, window: string) {
  const profile = mkdtempSync(join(tmpdir(), "demiurge-chrome-"));
  const chrome = spawn(
    "google-chrome",
    [
      "--headless=new",
      "--disable-gpu",
      `--window-size=${window}`,
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      url,
    ],
    // A group of its own, so that Chrome's helpers end with it. One left
    // behind writes its files again after the profile is removed.
    { stdio: "ignore", detached: true },
  );
  const end = () => {
    try {
      if (chrome.pid) process.kill(-chrome.pid, "SIGKILL");
    } catch {
      // It has ended already.
    }
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    open.delete(end);
  };
  open.add(end);
  const close = async () => {
    if (chrome.exitCode === null && chrome.signalCode === null) {
      const exited = new Promise((resolve) => chrome.once("exit", resolve));
      chrome.kill();
      await exited;
    }
    end();
  };
  try {
    const socket = await pageSocket(profile);
    return { page: devtools(socket), close };
  } catch (cause) {
    await close();
    throw cause;
  }
}
