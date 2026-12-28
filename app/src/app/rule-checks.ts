/**
 * When the world's rules run, and what is known about each. They run as a page
 * that shows them opens, a moment after the story or a rule was saved while
 * one is open, and when the writer or the co-author asks. Nothing runs on a
 * key: code being typed isn't stored until its field is left.
 *
 * What a rule was found to do is kept with the code it was found with, so a
 * rule changed since, or one a run never came to, is not known to pass.
 */
import {
  enabledRules,
  type RuleRun,
  type RuleRunError,
  type WorldRuleFinding,
  type WorldRulesService,
} from "~/story/rules";
import type { Story, StoryRule, StoryView } from "~/story/story";
import { activeStory } from "~/story/trash";
import { createStore } from "~/workspace/store";
import type { Bible } from "./bible";

/** Long enough for a few edits in a row to be one run. */
export const SETTLE_MS = 1000;

export interface RuleResult {
  readonly code: string;
  readonly at: number;
  /** Whether the rule was on as it ran. */
  readonly on: boolean;
  readonly findings: readonly WorldRuleFinding[];
  /** Why it said nothing about the story. */
  readonly error: RuleRunError | null;
}

export interface RuleChecksState {
  readonly results: ReadonlyMap<string, RuleResult>;
  /** Rules being tried alone. */
  readonly trying: ReadonlySet<string>;
}

/** What its last run said, also of code changed since. A rule switched off says
 * nothing of the story any more, until it is tried by itself while off. */
export const lastResultOf = (
  { results }: RuleChecksState,
  { id, enabled }: Pick<StoryRule, "id" | "enabled">,
): RuleResult | undefined => {
  const result = results.get(id);
  return enabled || !result?.on ? result : undefined;
};

/** What is known about a rule as it is written now. */
export const resultOf = (
  state: RuleChecksState,
  { code, ...rule }: Pick<StoryRule, "id" | "code" | "enabled">,
): RuleResult | undefined => {
  const result = lastResultOf(state, rule);
  return result?.code === code ? result : undefined;
};

/** As they were made, on every page. One that came without a time is old. */
export const rulesInOrder = (rules: readonly StoryRule[]): StoryRule[] =>
  [...rules].sort(
    (a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || (a.id < b.id ? -1 : 1),
  );

/** What the rules that are on were last found to break, for as long as they
 * are written the same. */
export const ruleFindings = (
  state: RuleChecksState,
  story: Pick<Story, "rules">,
): WorldRuleFinding[] =>
  rulesInOrder(enabledRules(story)).flatMap(
    (rule) => resultOf(state, rule)?.findings ?? [],
  );

export function createRuleChecks({
  bible,
  service,
  settleMs = SETTLE_MS,
  now = Date.now,
}: {
  bible: Pick<Bible, "state">;
  service: WorldRulesService;
  settleMs?: number;
  now?: () => number;
}) {
  const state = createStore<RuleChecksState>({
    results: new Map(),
    trying: new Set(),
  });
  /** Which run each result is of: one begun earlier never replaces it. */
  const known = new Map<string, number>();
  let begun = 0;
  const keep = (
    turn: number,
    rules: readonly StoryRule[],
    { findings, errors }: RuleRun,
    at = now(),
  ) => {
    const results = new Map(state.get().results);
    for (const { id, code, enabled } of rules) {
      if (turn < (known.get(id) ?? 0)) continue;
      known.set(id, turn);
      results.set(id, {
        code,
        at,
        on: enabled,
        findings: findings.filter(({ ruleId }) => ruleId === id),
        error: errors.find(({ ruleId }) => ruleId === id) ?? null,
      });
    }
    state.set({ ...state.get(), results });
  };
  /** A run that broke says so of each rule: none may be taken for a pass. */
  const broke = (turn: number, rules: readonly StoryRule[], cause: unknown) => {
    console.error("The world's rules could not be run", cause);
    keep(turn, rules, {
      findings: [],
      errors: rules.map(({ id, name }) => ({
        ruleId: id,
        ruleName: name,
        kind: "not_run",
        message: `It couldn’t be run. ${cause instanceof Error ? cause.message : String(cause)}`,
      })),
    });
  };

  /** `service`, with what each run found kept here, whoever asked for it. */
  const kept: WorldRulesService = {
    ...service,
    async run(source, options) {
      const story = activeStory(source);
      const turn = ++begun;
      const run = await service.run(source, options);
      const last = service.state.get();
      // One that a newer run stopped found nothing out.
      if (last.status === "ready" && last.findings === run.findings)
        keep(turn, enabledRules(story), run, last.lastRunAt ?? now());
      return run;
    },
  };

  const story = (): StoryView | null => {
    const now = bible.state.get();
    return now.kind === "ready" ? activeStory(now.story) : null;
  };
  const runAll = async (options?: { again?: boolean }): Promise<void> => {
    const at = story();
    if (!at) return;
    try {
      await kept.run(at, options);
    } catch (cause) {
      broke(++begun, enabledRules(at), cause);
    }
  };

  let pages = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let unsubscribe = () => {};
  const trials = new Map<string, AbortController>();
  const trying = (id: string, on: boolean) => {
    const next = new Set(state.get().trying);
    if (on) next.add(id);
    else next.delete(id);
    state.set({ ...state.get(), trying: next });
  };

  return {
    state,
    /** For everything else that runs the world's rules, as the co-author. */
    service: kept,
    /** Runs what is on again, also when nothing has changed. */
    runAll: () => runAll({ again: true }),
    /** Runs one, on or off. A newer trial of it stops the one before. */
    async runOne(id: string): Promise<void> {
      const at = story();
      const rule = at?.rules.find((each) => each.id === id);
      if (!at || !rule) return;
      trials.get(id)?.abort();
      const stop = new AbortController();
      trials.set(id, stop);
      const turn = ++begun;
      trying(id, true);
      try {
        const run = await service.test(at, [rule], stop.signal);
        if (!stop.signal.aborted) keep(turn, [rule], run);
      } catch (cause) {
        if (!stop.signal.aborted) broke(turn, [rule], cause);
      } finally {
        if (trials.get(id) === stop) {
          trials.delete(id);
          trying(id, false);
        }
      }
    },
    /**
     * Keeps the rules checked for as long as a page shows them. Call what it
     * returns as the page closes: with none open, nothing runs by itself.
     */
    watch(): () => void {
      if (pages++ === 0) {
        unsubscribe = bible.state.subscribe(() => {
          clearTimeout(timer);
          timer = setTimeout(() => void runAll(), settleMs);
        });
        void runAll();
      }
      let open = true;
      return () => {
        if (!open) return;
        open = false;
        if (--pages > 0) return;
        clearTimeout(timer);
        unsubscribe();
      };
    },
  };
}

export type RuleChecks = ReturnType<typeof createRuleChecks>;
