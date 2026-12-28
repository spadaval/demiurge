/**
 * Runs the rules of a world (`../story/rules.ts`) in the sandbox that the
 * co-author's scripts run in. A rule is given nothing to call.
 */
import type { RuleJobEnd, RuleSandbox } from "../story/rules";
import type { ScriptHost } from "./script-host";
import { createScriptSandbox } from "./script-sandbox";

/** Runs rules on `hostFor`, which is given how long one may take. */
export const createRuleSandbox = (
  hostFor: (ms: number) => ScriptHost = createScriptSandbox,
): RuleSandbox => ({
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
          ? `It took longer than ${Math.round(ms / 100) / 10} seconds. Look for a loop that never ends.`
          : end.message,
    };
  },
});
