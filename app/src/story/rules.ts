/**
 * Runs the rules of a world (`StoryRule`): code that the writer, the model or
 * another device wrote, and that lists where the story breaks a law of its
 * world.
 *
 * Nothing here runs that code. Whoever calls gives a `RuleSandbox`, and there
 * is no other: the browser's is `../agent/rule-sandbox.ts`, and outside a
 * browser there is none, so rules aren't run (`rulesNotRun`). What comes back
 * from it could be anything the rule made up, so it is read as data and only
 * the words and refs in it are kept. Nothing of a run is stored.
 */

import { hashRecord } from "../storage/canonical";
import { createStore, type Store } from "../workspace/store";
import { formatRef, parseRef } from "./refs";
import {
  type RuleWorldSnapshot,
  ruleWorldOf,
  ruleWorldSnapshot,
} from "./rule-world";
import type { Ref, StoryRule, StoryView } from "./story";
import { activeStory } from "./trash";

/** How long one rule may take, and all of them together. */
export const RULE_MS = 2_000;
export const RULES_MS = 5_000;

/** With less of the run left than this share, a rule isn't begun. */
const TOO_LITTLE = 0.02;

/** So many run at once, so that one that never ends doesn't hold the others. */
const AT_ONCE = 4;

/** At most this much comes back from a rule. More is a mistake in it. */
const MOST_FINDINGS = 500;
const MOST_REFS = 50;
const LONGEST_MESSAGE = 2_000;

// -------------------------------------------------------------- The sandbox

/** One run of `RULE_PROGRAM`, which finds the rule and the world in `given`. */
export interface RuleJob {
  readonly program: string;
  readonly given: string;
  readonly ms: number;
  readonly signal?: AbortSignal | undefined;
}

export type RuleJobEnd =
  /** Whatever the code sent. Nothing about it can be trusted. */
  | { readonly kind: "done"; readonly value: unknown }
  | {
      readonly kind: "failed";
      readonly why: "timeout" | "stopped" | "unavailable" | "thrown";
      readonly message: string;
    };

/** A place where code reaches nothing but what it is given. */
export interface RuleSandbox {
  run(job: RuleJob): Promise<RuleJobEnd>;
}

/**
 * What runs in the worker, as the body of a function given `given`. The rule
 * is one expression, a function, and starts on the first line of its own
 * script, so that an error says the line its author sees.
 */
export const RULE_PROGRAM = `
"use strict";
const { code, snapshot } = JSON.parse(given);
const failed = (kind, error) => {
  const thrown = error instanceof Error;
  // The engine puts two lines around the code of a function it makes.
  const line = thrown && /rule\\.js:(\\d+)/.exec(error.stack ?? "");
  return {
    kind,
    message: thrown ? String(error) : "It threw " + String(error),
    ...(line && Number(line[1]) > 2 ? { line: Number(line[1]) - 2 } : {}),
  };
};
let rule;
try {
  rule = new Function('"use strict"; const rule = ' + code + "\\n;return rule;\\n//# sourceURL=rule.js")();
} catch (error) {
  return failed(error instanceof SyntaxError ? "syntax" : "runtime", error);
}
if (typeof rule !== "function")
  return { kind: "syntax", message: "The code has to be one function: (world) => [...]" };
const world = (${ruleWorldOf.toString()})(snapshot);
let found;
try {
  found = rule(world);
} catch (error) {
  return failed("runtime", error);
}
if (typeof found?.then === "function")
  return { kind: "invalid_return", message: "It returned a promise. A rule answers at once, without async or await." };
if (found === undefined)
  return { kind: "invalid_return", message: "It returned nothing. Return a list of findings, [] when there are none." };
try {
  return { kind: "returned", found: JSON.parse(JSON.stringify(found)) };
} catch (error) {
  return { kind: "invalid_return", message: "What it returned can't be sent back: " + String(error) };
}
`;

// ------------------------------------------------------------------ A run

export type RunnableRule = Pick<StoryRule, "id" | "name" | "code">;

/** A finding with the rule that made it, its refs checked. */
export type WorldRuleFinding = {
  readonly ruleId: string;
  readonly ruleName: string;
  readonly message: string;
  /** Refs that read as refs. What one names may be gone. */
  readonly refs: readonly Ref[];
};

/**
 * Why a rule said nothing about the story. `syntax`, `runtime`, `timeout` and
 * `invalid_return` are its own fault. With `not_run` it never started: the
 * others had used the time up, or there was nowhere to run it.
 */
export type RuleRunErrorKind =
  | "syntax"
  | "runtime"
  | "timeout"
  | "invalid_return"
  | "not_run";

export type RuleRunError = {
  readonly ruleId: string;
  readonly ruleName: string;
  readonly kind: RuleRunErrorKind;
  readonly message: string;
  /** The line of its code, from 1, where that is known. */
  readonly line?: number;
};

export interface RuleRun {
  readonly findings: readonly WorldRuleFinding[];
  /** One for each rule that failed. Those rules have no findings. */
  readonly errors: readonly RuleRunError[];
}

type Failure = Pick<RuleRunError, "kind" | "message" | "line">;
type Outcome = readonly WorldRuleFinding[] | Failure;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const cut = (text: string) =>
  text.length > LONGEST_MESSAGE ? `${text.slice(0, LONGEST_MESSAGE)}…` : text;

const invalid = (message: string): Failure => ({
  kind: "invalid_return",
  message,
});

/** A ref as a rule gives it: its text, or the record's own `Ref`. */
function refOf(value: unknown): Ref | null {
  const parts = (isRecord(value) ? value : {}) as Partial<
    Record<"kind" | "id" | "questionId" | "sceneId", unknown>
  >;
  const { kind, id, questionId = "", sceneId = "" } = parts;
  const text =
    typeof value === "string"
      ? value
      : [kind, id, questionId, sceneId].every((s) => typeof s === "string")
        ? formatRef({ kind, id, questionId, sceneId } as Ref)
        : "";
  // Read back from its text, so that only a real ref comes out.
  return text.length > LONGEST_MESSAGE ? null : parseRef(text).unwrapOr(null);
}

/** What a rule returned as findings, or what is wrong with it. */
function findingsOf(rule: RunnableRule, found: unknown): Outcome {
  if (!Array.isArray(found))
    return invalid("It has to return a list of findings: [{ message, refs }]");
  if (found.length > MOST_FINDINGS)
    return invalid(
      `It returned ${found.length} findings, and ${MOST_FINDINGS} is the most.`,
    );
  const findings: WorldRuleFinding[] = [];
  for (let i = 0; i < found.length; i++) {
    const each: unknown = found[i];
    const at = `Finding ${i + 1}`;
    if (!isRecord(each) || typeof each.message !== "string" || !each.message)
      return invalid(`${at} has no message: return { message, refs }`);
    const given: unknown = each.refs ?? [];
    if (!Array.isArray(given) || given.length > MOST_REFS)
      return invalid(`${at}: refs has to be a list of at most ${MOST_REFS}`);
    const refs: Ref[] = [];
    for (let n = 0; n < given.length; n++) {
      const ref = refOf(given[n]);
      if (ref === null)
        return invalid(
          `${at}: refs[${n}] is not a ref: write "kind:id", as "event:siege"`,
        );
      refs.push(ref);
    }
    findings.push({
      ruleId: rule.id,
      ruleName: rule.name,
      message: cut(each.message),
      refs,
    });
  }
  return findings;
}

const KINDS: readonly unknown[] = ["syntax", "runtime", "invalid_return"];

/** What the sandbox sent back for a rule. All of it can be the rule's work. */
function outcomeOf(rule: RunnableRule, end: RuleJobEnd): Outcome {
  if (end.kind === "failed")
    return {
      kind:
        end.why === "timeout"
          ? "timeout"
          : end.why === "thrown"
            ? "runtime"
            : "not_run",
      message: cut(end.message),
    };
  const { value } = end;
  if (isRecord(value)) {
    if (value.kind === "returned") return findingsOf(rule, value.found);
    if (KINDS.includes(value.kind) && typeof value.message === "string")
      return {
        kind: value.kind as RuleRunErrorKind,
        message: cut(value.message),
        ...(Number.isSafeInteger(value.line)
          ? { line: value.line as number }
          : {}),
      };
  }
  return invalid("It broke off without an answer.");
}

export interface RunRules {
  readonly sandbox: RuleSandbox;
  /** Those to run, on or off. Without it, all that are on. */
  readonly rules?: readonly RunnableRule[];
  readonly signal?: AbortSignal | undefined;
  /** Shorter times, for a test. */
  readonly limits?: { readonly rule: number; readonly run: number };
}

/** The rules a check of the story runs. */
export const enabledRules = (story: Pick<StoryView, "rules">): StoryRule[] =>
  story.rules.filter(({ enabled }) => enabled);

type Strip = (code: string) => string | Failure;

/** `(world: RuleWorld): RuleFinding[] =>`, before a body in braces. */
const ARROW = /^\s*\([^()]*\)\s*(?::[^=(){}]*)?=>(?=\s*\{)/;

/** Loaded when a rule is first run, so that a world without one never does. */
async function typeStripper(): Promise<Strip> {
  const { transform } = await import("sucrase");
  const start = "const rule = ";
  const strip = (code: string) =>
    transform(`${start}${code}\n;`, {
      transforms: ["typescript"],
      disableESTransforms: true,
    });
  const mistakeIn = (code: string): string | null => {
    try {
      strip(code);
      return null;
    } catch (cause) {
      return cause instanceof Error ? cause.message : String(cause);
    }
  };
  return (code) => {
    const mistake = mistakeIn(code);
    if (mistake === null)
      return strip(code).code.slice(start.length).replace(/\n;$/, "");
    // It gives up on an arrow function at its first line, wherever the mistake
    // is. The same body in a plain function shows the place.
    const text =
      mistakeIn(
        code.replace(
          ARROW,
          (head) => `function (world)${head.replace(/[^\n]/g, "")}`,
        ),
      ) ?? mistake;
    // `Unexpected token (3:5)`, the lines as the code has them.
    const line = /\((\d+):\d+\)/.exec(text)?.[1];
    return {
      kind: "syntax",
      message: `${text.replace(/\s*\(\d+:\d+\)/, "").replace(/^Error transforming [^:]*: /, "")}. The code has to be one function: (world: RuleWorld): RuleFinding[] => { … }`,
      ...(line === undefined ? {} : { line: Number(line) }),
    };
  };
}

/**
 * Runs rules on a story and says what they found. It never throws: a rule
 * that fails, and one that couldn't be run, is an error that names it, and
 * the others go on.
 */
export async function runWorldRules(
  source: StoryView,
  {
    sandbox,
    rules: asked,
    signal,
    limits = { rule: RULE_MS, run: RULES_MS },
  }: RunRules,
): Promise<RuleRun> {
  const story = activeStory(source);
  const rules = asked ?? enabledRules(story);
  if (rules.length === 0) return { findings: [], errors: [] };
  const outcomes = new Map<RunnableRule, Outcome>();
  const notRun = (message: string): Failure => ({ kind: "not_run", message });
  let strip: Strip | null = null;
  try {
    strip = await typeStripper();
  } catch {
    // Offline, and this part of the app was never fetched.
    for (const rule of rules)
      outcomes.set(
        rule,
        notRun("What rules need to run could not be loaded. Try again online."),
      );
  }
  if (strip !== null) {
    const ready: { rule: RunnableRule; code: string }[] = [];
    for (const rule of rules) {
      const code = strip(rule.code);
      if (typeof code === "string") ready.push({ rule, code });
      else outcomes.set(rule, code);
    }
    if (ready.length > 0) {
      const world = JSON.stringify(
        (await ruleWorldSnapshot(story)) satisfies RuleWorldSnapshot,
      );
      const until = performance.now() + limits.run;
      const next = ready.values();
      const work = async () => {
        for (const { rule, code } of next) {
          const left = until - performance.now();
          outcomes.set(
            rule,
            signal?.aborted
              ? notRun("The run was stopped.")
              : left < limits.run * TOO_LITTLE
                ? notRun(
                    `The other rules used up the ${limits.run / 1000} seconds of the run.`,
                  )
                : outcomeOf(
                    rule,
                    await sandbox
                      .run({
                        program: RULE_PROGRAM,
                        given: `{"code":${JSON.stringify(code)},"snapshot":${world}}`,
                        ms: Math.min(limits.rule, left),
                        signal,
                      })
                      .catch(
                        (cause: unknown): RuleJobEnd => ({
                          kind: "failed",
                          why: "unavailable",
                          message: String(cause),
                        }),
                      ),
                  ),
          );
        }
      };
      await Promise.all(Array.from({ length: AT_ONCE }, work));
    }
  }
  const findings: WorldRuleFinding[] = [];
  const errors: RuleRunError[] = [];
  for (const rule of rules) {
    const outcome = outcomes.get(rule) ?? notRun("It was not reached.");
    if ("kind" in outcome)
      errors.push({ ruleId: rule.id, ruleName: rule.name, ...outcome });
    else findings.push(...outcome);
  }
  return { findings, errors };
}

// ------------------------------------------------------------- The service

export interface WorldRulesState extends RuleRun {
  /** While `running`, `findings` and `errors` are still those of the run before. */
  readonly status: "idle" | "running" | "ready";
  /** When the last run ended, by the clock. Null before the first. */
  readonly lastRunAt: number | null;
  /** The story and rules of the last run begun (`worldRulesKey`). */
  readonly key: string | null;
}

/**
 * The last run of a world's rules, kept in memory and nowhere else.
 */
export interface WorldRulesService {
  readonly state: Store<WorldRulesState>;
  /**
   * Runs the rules that are on, unless the last run was of the same story and
   * rules, or `again` is set. The answer is always of the story given, also
   * when another run has begun since and `state` is about that one.
   */
  run(story: StoryView, options?: { again?: boolean }): Promise<RuleRun>;
  /** Runs these alone, on or off, and leaves `state` as it is. */
  test(
    story: StoryView,
    rules: readonly RunnableRule[],
    signal?: AbortSignal,
  ): Promise<RuleRun>;
}

/** What a run depends on: the story, and the rules that are on. */
export async function worldRulesKey(source: StoryView): Promise<string> {
  const { rules: _, trash: __, ...story } = activeStory(source);
  const rules = enabledRules(source).map(({ id, name, code }) => [
    id,
    name,
    code,
  ]);
  return (await Promise.all([hashRecord(story), hashRecord(rules)])).join(" ");
}

export function createWorldRules({
  sandbox,
  now = Date.now,
}: {
  sandbox: RuleSandbox;
  now?: () => number;
}): WorldRulesService {
  const state = createStore<WorldRulesState>({
    status: "idle",
    lastRunAt: null,
    findings: [],
    errors: [],
    key: null,
  });
  const running = new Map<string, Promise<RuleRun>>();
  return {
    state,
    async run(story, { again = false } = {}) {
      const key = await worldRulesKey(story);
      const last = state.get();
      // A rule that wasn't run may well be, the next time.
      const whole = last.errors.every(({ kind }) => kind !== "not_run");
      if (!again && last.status === "ready" && last.key === key && whole)
        return { findings: last.findings, errors: last.errors };
      state.set({ ...last, status: "running", key });
      const begun = running.get(key);
      if (begun) return begun;
      const run = runWorldRules(story, { sandbox }).then(
        (found) => {
          running.delete(key);
          if (state.get().key === key)
            state.set({ status: "ready", lastRunAt: now(), key, ...found });
          return found;
        },
        (cause: unknown) => {
          running.delete(key);
          if (state.get().key === key) state.set(last);
          throw cause;
        },
      );
      running.set(key, run);
      return run;
    },
    test: (story, rules, signal) =>
      runWorldRules(story, { sandbox, rules, signal }),
  };
}

// --------------------------------------------------------------- As lines

/** `rule:one-place ("Nobody is in two places")`. */
const named = ({ id, name }: Pick<StoryRule, "id" | "name">) =>
  `rule:${id}${name ? ` (${JSON.stringify(name)})` : ""}`;

/** What a run found, a line for each finding and each rule that failed. */
export function ruleRunLines({ findings, errors }: RuleRun): string[] {
  return [
    ...findings.map(({ ruleId, message, refs }) => {
      const about = refs.length ? ` [${refs.map(formatRef).join(", ")}]` : "";
      return `- rule:${ruleId}: ${message}${about}`;
    }),
    ...errors.map(
      ({ ruleId, ruleName, kind, message, line }) =>
        `- ${named({ id: ruleId, name: ruleName })} ${RULE_ERROR_WORDS[kind]}, so it checked nothing. ${line === undefined ? "" : `Line ${line}: `}${message}`,
    ),
  ];
}

const RULE_ERROR_WORDS: Record<RuleRunErrorKind, string> = {
  syntax: "can't be read as code",
  runtime: "failed",
  timeout: "was stopped",
  invalid_return: "gave no list of findings",
  not_run: "was not run",
};

/**
 * What a place with no sandbox says of the rules it would run: those that are
 * on, unless it is told which.
 */
export const rulesNotRun = (
  story: StoryView,
  rules: readonly RunnableRule[] = enabledRules(story),
): string[] =>
  rules.map((rule) => `- ${named(rule)}: not executed outside browser sandbox`);
