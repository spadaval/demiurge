/**
 * Runs rules in this very process, for tests on rules they wrote themselves.
 * It keeps nothing in and can't stop a loop, so nothing in the app uses it.
 */
import { readRule } from "../story/rule-types";
import { createRuleSandbox } from "./rule-sandbox";
import { scriptInPlace } from "./script-in-place";

export const rulesInPlace = createRuleSandbox(
  () => scriptInPlace,
  async ({ code }) => ({ kind: "done", value: readRule(code) }),
);
