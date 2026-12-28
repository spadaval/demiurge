/**
 * Where a script the model wrote is run (`./script.ts`). The host is given
 * the script and what answers its calls, and gives it nothing else: no page,
 * no storage and no network. `./script-sandbox.ts` is the one in the browser.
 */
import type { JsonValue } from "../llm/types";

export type ScriptAnswer =
  | { readonly ok: true; readonly value: JsonValue }
  /** The call throws this in the script. */
  | { readonly ok: false; readonly message: string };

export type ScriptEnd = {
  /** What it printed with `console`, a line for each. */
  readonly printed: readonly string[];
} & (
  | { readonly kind: "done"; readonly value: JsonValue }
  | {
      readonly kind: "failed";
      readonly message: string;
      /** Why it ended, when that wasn't the script failing by itself. */
      readonly cause?: "timeout" | "stopped" | "unavailable";
    }
);

export interface ScriptRun {
  readonly code: string;
  /** The functions the script has. */
  readonly names: readonly string[];
  /** Answers a call of one of `names`. The host makes one at a time. */
  readonly call: (name: string, args: JsonValue) => Promise<ScriptAnswer>;
  /**
   * Text the script finds as `given`, for one that gets all it works on at
   * once. Without it there is no such name.
   */
  readonly given?: string;
  /** Stops it, as its time running out does. */
  readonly signal?: AbortSignal | undefined;
}

export interface ScriptHost {
  run(script: ScriptRun): Promise<ScriptEnd>;
}

/** How long a script may take, its calls included. */
export const SCRIPT_MS = 15_000;

/**
 * What runs around a script, wherever that is: the body of a function given
 * the global object of an otherwise empty worker. It waits for a port, and
 * for the script on it. It is text, because the worker is made from text.
 */
export const SCRIPT_WORKER = `
"use strict";
self.onmessage = ({ ports: [port] }) => {
  self.onmessage = null;
  const calls = new Map();
  const printed = [];
  let made = 0;
  let lost;
  const text = (value) => {
    if (typeof value === "string") return value;
    if (value instanceof Error) return String(value);
    try { return JSON.stringify(value) ?? String(value); } catch { return String(value); }
  };
  const print = (...values) => {
    if (printed.length < 500) printed.push(values.map(text).join(" "));
  };
  const fail = (error) => {
    const thrown = error instanceof Error;
    // The two lines around the script come first in its function.
    const line = thrown && /script\\.js:(\\d+)/.exec(error.stack ?? "");
    const at = line && Number(line[1]) > 2 ? "Line " + (Number(line[1]) - 2) + ": " : "";
    const what = !thrown ? "It threw " + text(error)
      : error.refused ? error.message : String(error);
    port.postMessage({ kind: "failed", message: at + what, printed });
  };
  const caller = (name) => (args = {}) => {
    // Made here, so that it knows the line the call is on.
    const error = new Error();
    const id = made++;
    const message = { kind: "call", id, name, args: JSON.parse(JSON.stringify(args)) };
    let over;
    const done = new Promise((resolve) => { over = resolve; });
    const answer = new Promise((resolve, reject) => {
      const settle = (reply) => {
        calls.delete(id);
        over();
        if (reply.ok) return resolve(reply.value);
        error.message = reply.message;
        error.refused = true;
        reject(error);
      };
      calls.set(id, { settle, done });
    });
    port.postMessage(message);
    return answer;
  };
  // A call that failed and that nothing waited for.
  self.onunhandledrejection = (event) => {
    event.preventDefault();
    lost ??= { error: event.reason };
  };
  const run = async ({ code, names, given }) => {
    const Script = (async () => {}).constructor;
    const script = new Script(...names, "console", ...(given === undefined ? [] : ["given"]), code + "\\n//# sourceURL=script.js");
    const value = await script(
      ...names.map(caller),
      { log: print, info: print, warn: print, error: print, debug: print, table: print },
      ...(given === undefined ? [] : [given]),
    );
    // Calls it didn't wait for are part of what it does.
    while (calls.size > 0)
      await Promise.all([...calls.values()].map(({ done }) => done));
    // A browser reports an unhandled rejection in a task it queues once these
    // microtasks end. The first timer may come before it, the second not.
    await new Promise((resolve) => setTimeout(() => setTimeout(resolve)));
    if (lost) throw lost.error;
    port.postMessage({
      kind: "done",
      value: JSON.parse(JSON.stringify(value ?? null) ?? "null"),
      printed,
    });
  };
  port.onmessage = ({ data }) => {
    if (data.kind === "answer") calls.get(data.id)?.settle(data);
    else run(data).catch(fail);
  };
};
`;

/** As many lines as `SCRIPT_WORKER` keeps. */
const MOST_PRINTED = 500;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/**
 * Runs a script over `connect`, which starts a worker with `SCRIPT_WORKER` in
 * it, hands it `port`, and returns what stops it.
 */
export function runOver(
  { code, names, call, given, signal }: ScriptRun,
  connect: (port: MessagePort, broken: (why: string) => void) => () => void,
  ms: number = SCRIPT_MS,
): Promise<ScriptEnd> {
  return new Promise((resolve) => {
    const { port1: port, port2 } = new MessageChannel();
    let over = false;
    let stop = () => {};
    const end = (result: ScriptEnd) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", aborted);
      port.close();
      stop();
      resolve(result);
    };
    const failed = (
      message: string,
      cause: "timeout" | "stopped" | "unavailable",
    ) => end({ kind: "failed", message, cause, printed: [] });
    const broken = (why: string) => failed(why, "unavailable");
    const aborted = () => failed("The writer stopped it.", "stopped");
    const timer = setTimeout(
      () =>
        failed(
          `It took longer than ${ms / 1000} seconds and was stopped. Do less in one script, or look for a loop that never ends.`,
          "timeout",
        ),
      ms,
    );
    // One at a time, in the order they were made.
    let last: Promise<unknown> = Promise.resolve();
    port.onmessage = ({ data }: MessageEvent<unknown>) => {
      if (over) return;
      // A script can get hold of the port and send what it likes, so only text
      // is read as text: a list as long as they come would hang the page.
      const sent = isRecord(data) ? data : {};
      const printed = Array.isArray(sent.printed)
        ? sent.printed
            .slice(0, MOST_PRINTED)
            .filter((line) => typeof line === "string")
        : [];
      if (sent.kind === "failed")
        end({
          kind: "failed",
          message:
            typeof sent.message === "string" ? sent.message : "It broke.",
          printed,
        });
      else if (sent.kind === "done")
        // It came through JSON on the other side.
        end({ kind: "done", value: sent.value as JsonValue, printed });
      // With nothing to call, there is nothing else to send. It could go on
      // without end, and the page would do nothing but hear it.
      else if (names.length === 0)
        end({ kind: "failed", message: "It sent what it can't.", printed });
      else if (sent.kind === "call") {
        const { id, name, args } = sent;
        last = last.then(async () => {
          if (over) return;
          const answer: ScriptAnswer =
            typeof name === "string" && names.includes(name)
              ? await call(name, args as JsonValue)
              : {
                  ok: false,
                  message: `${String(name)} is not a function here`,
                };
          if (!over) port.postMessage({ kind: "answer", id, ...answer });
        });
        last.catch((cause: unknown) =>
          end({ kind: "failed", message: String(cause), printed: [] }),
        );
      }
    };
    signal?.addEventListener("abort", aborted);
    stop = connect(port2, broken);
    if (signal?.aborted) aborted();
    else if (over) stop();
    else port.postMessage({ kind: "run", code, names, given });
  });
}
