/**
 * Runs the rules of a world (`../story/rules.ts`) in the sandbox that the
 * co-author's scripts run in. A rule is given nothing to call.
 */
import type { RuleJobEnd, RuleSandbox } from "../story/rules";
import type { ScriptHost } from "./script-host";
import { createScriptSandbox } from "./script-sandbox";

const tooLong = (ms: number) =>
  `It took longer than ${Math.max(0.1, Math.round(ms / 100) / 10)} seconds.`;

const STOPPED = "It was stopped.";

/**
 * Reads a rule's code in a worker, which is stopped with its time. It is one
 * of the app's own and no sandbox, since reading code runs none of it.
 */
const readInWorker: RuleSandbox["read"] = ({ code, ms, signal }) =>
  new Promise((resolve) => {
    // Nothing tells a listener of a stop that came before it.
    if (signal?.aborted)
      return resolve({ kind: "failed", why: "stopped", message: STOPPED });
    const worker = new Worker(
      new URL("./rule-types-worker.ts", import.meta.url),
      { type: "module" },
    );
    const end = (result: RuleJobEnd) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stopped);
      worker.terminate();
      resolve(result);
    };
    const failed = (
      why: "timeout" | "stopped" | "unavailable",
      message: string,
    ) => end({ kind: "failed", why, message });
    const stopped = () => failed("stopped", STOPPED);
    const timer = setTimeout(
      () => failed("timeout", `${tooLong(ms)} Its code can't be read in time.`),
      ms,
    );
    signal?.addEventListener("abort", stopped);
    worker.onmessage = ({ data }: MessageEvent<unknown>) =>
      end({ kind: "done", value: data });
    // Offline, and this part of the app was never fetched.
    worker.onerror = () =>
      failed("unavailable", "What reads rules could not be loaded.");
    worker.postMessage(code);
  });

/** Runs rules on `hostFor`, which is given how long one may take. */
export const createRuleSandbox = (
  hostFor: (ms: number) => ScriptHost = createScriptSandbox,
  read: RuleSandbox["read"] = readInWorker,
): RuleSandbox => ({
  read,
  async run({ program, given, ms, signal }): Promise<RuleJobEnd> {
    const end = await hostFor(ms).run({
      code: program,
      given,
      names: [],
      call: async () => ({ ok: false, message: "A rule can call nothing" }),
      signal,
    });
    if (end.kind === "done") return { kind: "done", value: end.value };
    return {
      kind: "failed",
      why: end.cause ?? "thrown",
      message:
        end.cause === "timeout"
          ? `${tooLong(ms)} Look for a loop that never ends.`
          : end.message,
    };
  },
});
