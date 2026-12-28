/** What a run of rules makes of its sandbox, and the service that keeps it. */
import { describe, expect, test } from "bun:test";
import { storyContradictions } from "./contradictions";
import { lighthouse } from "./fixtures/lighthouse";
import {
  createWorldRules,
  RULE_MS,
  RULES_MS,
  type RuleJob,
  type RuleJobEnd,
  type RuleSandbox,
  rulesNotRun,
  runWorldRules,
  worldRulesKey,
} from "./rules";
import type { Story, StoryRule } from "./story";

const rule = (id: string, more: Partial<StoryRule> = {}): StoryRule => ({
  id,
  name: `Rule ${id}`,
  description: "",
  enabled: true,
  code: "() => []",
  ...more,
});
const withRules = (...rules: StoryRule[]): Story => ({ ...lighthouse, rules });

const found = (message: string): RuleJobEnd => ({
  kind: "done",
  value: { kind: "returned", found: [{ message }] },
});

/** A sandbox that runs nothing and answers what the test says. */
function answering(answer: (job: RuleJob) => RuleJobEnd | Promise<RuleJobEnd>) {
  const jobs: RuleJob[] = [];
  const sandbox: RuleSandbox = {
    read: async ({ code }) => ({ kind: "done", value: code }),
    async run(job) {
      jobs.push(job);
      return answer(job);
    },
  };
  return { sandbox, jobs };
}

describe("a run", () => {
  test("only runs what is on, unless it is told which", async () => {
    const { sandbox, jobs } = answering(() => found("x"));
    const story = withRules(rule("on"), rule("off", { enabled: false }));
    const ran = await runWorldRules(story, { sandbox });
    expect(ran.findings.map(({ ruleId }) => ruleId)).toEqual(["on"]);
    expect(jobs).toHaveLength(1);
    const asked = await runWorldRules(story, {
      sandbox,
      rules: [rule("off")],
    });
    expect(asked.findings.map(({ ruleId }) => ruleId)).toEqual(["off"]);
  });

  test("a world without rules asks nothing of the sandbox", async () => {
    const { sandbox, jobs } = answering(() => found("x"));
    expect(await runWorldRules(lighthouse, { sandbox })).toEqual({
      findings: [],
      errors: [],
    });
    expect(jobs).toEqual([]);
  });

  test("one that is stopped, or never started, is an error and not a pass", async () => {
    const { sandbox, jobs } = answering(async ({ ms }) => {
      await Bun.sleep(ms);
      return { kind: "failed", why: "timeout", message: "too long" };
    });
    const ids = Array.from({ length: 13 }, (_, i) => `r${i}`);
    const { findings, errors } = await runWorldRules(
      withRules(...ids.map((id) => rule(id))),
      { sandbox, limits: { rule: 200, run: 500 } },
    );
    expect(findings).toEqual([]);
    expect(errors.map(({ ruleId }) => ruleId)).toEqual(ids);
    // Four at a time, and half as long for the third four.
    expect(errors.map(({ kind }) => kind)).toEqual([
      ...Array.from({ length: 12 }, () => "timeout" as const),
      "not_run",
    ]);
    expect(jobs).toHaveLength(12);
  });

  test("a sandbox that isn't there, or throws, fails the rule alone", async () => {
    const story = withRules(rule("a"), rule("b"));
    let calls = 0;
    const { sandbox } = answering(() => {
      if (calls++ === 0) throw new Error("no worker");
      return { kind: "failed", why: "unavailable", message: "none" };
    });
    const { errors } = await runWorldRules(story, { sandbox });
    expect(errors.map(({ kind }) => kind)).toEqual(["not_run", "not_run"]);
  });
});

describe("the service", () => {
  test("keeps the last run by the story and its rules, and stores nothing", async () => {
    let time = 100;
    const { sandbox, jobs } = answering(() => found(`run ${jobs.length}`));
    const service = createWorldRules({ sandbox, now: () => time++ });
    const story = withRules(rule("a"));
    const before = JSON.stringify(story);
    expect(service.state.get()).toEqual({
      status: "idle",
      lastRunAt: null,
      findings: [],
      errors: [],
      key: null,
    });
    const seen: string[] = [];
    service.state.subscribe(() => seen.push(service.state.get().status));
    await service.run(story);
    expect(seen).toEqual(["running", "ready"]);
    expect(service.state.get()).toMatchObject({
      status: "ready",
      lastRunAt: 100,
      key: await worldRulesKey(story),
    });
    // The same story made again, and a rule that is off, change nothing.
    await service.run(structuredClone(story));
    await service.run(withRules(rule("a"), rule("b", { enabled: false })));
    expect(jobs).toHaveLength(1);
    await service.run(story, { again: true });
    expect(jobs).toHaveLength(2);
    await service.run({ ...story, premise: "Another." });
    await service.run(withRules(rule("a", { code: "() => [1]" })));
    expect(jobs).toHaveLength(4);
    expect(JSON.stringify(story)).toBe(before);
  });

  test("two asked at once are one run, and a late one never covers a newer", async () => {
    const waiting: ((end: RuleJobEnd) => void)[] = [];
    const { sandbox, jobs } = answering(
      () => new Promise((resolve) => waiting.push(resolve)),
    );
    const service = createWorldRules({ sandbox });
    const until = async (count: number) => {
      while (jobs.length < count) await Bun.sleep(1);
    };
    const old = withRules(rule("a"));
    const first = [service.run(old), service.run(old)];
    await until(1);
    const newer = service.run({ ...old, premise: "Another." });
    await until(2);
    waiting[1]?.(found("new"));
    expect((await newer).findings[0]?.message).toBe("new");
    waiting[0]?.(found("old"));
    // Whoever asked for the older story is still told about that one.
    for (const { findings } of await Promise.all(first))
      expect(findings[0]?.message).toBe("old");
    expect(jobs).toHaveLength(2);
    expect(service.state.get().findings[0]?.message).toBe("new");
  });

  test("what wasn't run is tried again the next time", async () => {
    let there = false;
    const { sandbox } = answering(() =>
      there
        ? found("x")
        : { kind: "failed", why: "unavailable", message: "none" },
    );
    const service = createWorldRules({ sandbox });
    const story = withRules(rule("a"));
    expect((await service.run(story)).errors).toHaveLength(1);
    there = true;
    expect((await service.run(story)).findings).toHaveLength(1);
  });

  test("a trial of one rule leaves the last run as it was", async () => {
    const { sandbox } = answering(() => found("x"));
    const service = createWorldRules({ sandbox });
    const ran = await service.test(lighthouse, [rule("draft")]);
    expect(ran.findings).toHaveLength(1);
    expect(service.state.get().status).toBe("idle");
  });
});

describe("what doesn't run rules", () => {
  test("the app's own contradictions answer at once and never hold a rule", () => {
    const story = withRules(rule("a", { code: "() => { while (true) {} }" }));
    const found = storyContradictions(story);
    expect(Array.isArray(found)).toBe(true);
    expect(found).toEqual(storyContradictions(lighthouse));
  });

  test("a place without a sandbox names the rules it left out", () => {
    expect(
      rulesNotRun(withRules(rule("a"), rule("b", { enabled: false }))),
    ).toEqual(['- rule:a ("Rule a"): not executed outside browser sandbox']);
    expect([RULE_MS, RULES_MS]).toEqual([2_000, 5_000]);
  });

  test("what reads code is in its worker, and not in the page's own files", async () => {
    const root = new URL("..", import.meta.url).pathname;
    const importing: Record<string, string[]> = { sucrase: [], readRule: [] };
    for await (const file of new Bun.Glob("**/*.{ts,tsx}").scan(root)) {
      if (file.includes(".test.")) continue;
      const text = await Bun.file(root + file).text();
      if (/from "sucrase"|import\("sucrase"\)/.test(text))
        importing.sucrase?.push(file);
      if (/import \{[^}]*readRule[^}]*\} from/.test(text))
        importing.readRule?.push(file);
    }
    expect(importing.sucrase).toEqual(["story/rule-types.ts"]);
    expect(importing.readRule?.sort()).toEqual([
      "agent/rule-types-worker.ts",
      "agent/rules-in-place.ts",
    ]);
  });

  test("the story's own files don't import what runs code", async () => {
    const glob = new Bun.Glob("*.ts");
    for await (const file of glob.scan(import.meta.dir)) {
      if (file.includes(".test.")) continue;
      const text = await Bun.file(`${import.meta.dir}/${file}`).text();
      expect({ file, agent: /from "(\.\.|~)\/agent\//.test(text) }).toEqual({
        file,
        agent: false,
      });
    }
  });
});
