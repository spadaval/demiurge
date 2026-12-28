/** When the world's rules run, and what is then known about each. */
import { describe, expect, spyOn, test } from "bun:test";
import { lighthouse } from "~/story/fixtures/lighthouse";
import {
  createWorldRules,
  type RuleJob,
  type RuleJobEnd,
  type RuleSandbox,
} from "~/story/rules";
import type { Story, StoryRule } from "~/story/story";
import { createStore } from "~/workspace/store";
import type { BibleState } from "./bible";
import { createRuleChecks, resultOf, ruleFindings } from "./rule-checks";
import { statusOf, statusWords } from "./rule-findings";

const SETTLE = 20;
const rule = (id: string, code = "() => []", enabled = true): StoryRule => ({
  id,
  name: `Rule ${id}`,
  description: "",
  enabled,
  code,
});
const ending = (value: unknown): RuleJobEnd => ({ kind: "done", value });
const found = (...messages: string[]) =>
  ending({
    kind: "returned",
    found: messages.map((message) => ({ message })),
  });

function setup(
  rules: StoryRule[],
  answer: (code: string, job: RuleJob) => RuleJobEnd | Promise<RuleJobEnd>,
) {
  const ran: string[] = [];
  const sandbox: RuleSandbox = {
    read: async ({ code }) => ending(code),
    async run(job) {
      const { code } = JSON.parse(job.given) as { code: string };
      ran.push(code);
      return answer(code, job);
    },
  };
  const first: Story = { ...lighthouse, rules };
  const state = createStore<BibleState>({ kind: "ready", story: first });
  const checks = createRuleChecks({
    bible: { state },
    service: createWorldRules({ sandbox }),
    settleMs: SETTLE,
  });
  const save = (story: Partial<Story>) => {
    const now = state.get();
    if (now.kind !== "ready") throw new Error("not ready");
    state.set({ kind: "ready", story: { ...now.story, ...story } });
  };
  const story = () => (state.get() as { story: Story }).story;
  const known = (id: string) => {
    const at = story().rules.find((each) => each.id === id) as StoryRule;
    return statusWords(statusOf(at, resultOf(checks.state.get(), at)));
  };
  return { checks, ran, save, story, known };
}
/** Long enough for a run that shouldn't come to have come. */
const pause = (ms = SETTLE * 3) => Bun.sleep(ms);
/** Waits for one that should, however busy the machine, and for no more. */
async function reaches(ran: readonly unknown[], count: number) {
  for (let i = 0; i < 400 && ran.length < count; i++) await Bun.sleep(5);
  await pause();
  expect(ran).toHaveLength(count);
}

describe("when the rules run", () => {
  test("as a page opens, and once after several saves in a row", async () => {
    const { checks, ran, save } = setup([rule("a")], () => found("x"));
    const close = checks.watch();
    await reaches(ran, 1);
    save({ premise: "One" });
    save({ premise: "Two" });
    save({ premise: "Three" });
    expect(ran).toHaveLength(1);
    await reaches(ran, 2);
    // The same story read again isn't another run.
    save({});
    await reaches(ran, 2);
    close();
  });

  test("never while no page shows them, nor for a save just before it closed", async () => {
    const { checks, ran, save } = setup([rule("a")], () => found("x"));
    save({ premise: "One" });
    await pause();
    expect(ran).toEqual([]);
    const [first, second] = [checks.watch(), checks.watch()];
    await reaches(ran, 1);
    first();
    first();
    save({ premise: "Two" });
    // The other page is still open.
    await reaches(ran, 2);
    save({ premise: "Three" });
    second();
    await reaches(ran, 2);
  });

  test("one alone when it is tried, also while it is off", async () => {
    const { checks, ran, known } = setup(
      [rule("a", "a"), rule("b", "b", false)],
      () => found("x"),
    );
    expect(known("b")).toBe("Off");
    await checks.runOne("b");
    expect(ran).toEqual(["b"]);
    expect(known("b")).toBe("1 finding");
    expect(known("a")).toBe("Not run yet");
  });

  test("a newer run stops the older, whose rules aren't taken for anything", async () => {
    const waiting: ((end: RuleJobEnd) => void)[] = [];
    const { checks, save, known } = setup(
      [rule("a")],
      () => new Promise((resolve) => waiting.push(resolve)),
    );
    const close = checks.watch();
    await reaches(waiting, 1);
    save({ premise: "Newer" });
    await reaches(waiting, 2);
    waiting[0]?.(found());
    await pause(5);
    expect(known("a")).toBe("Not run yet");
    waiting[1]?.(found("x", "y"));
    for (let i = 0; i < 400 && known("a") !== "2 findings"; i++)
      await Bun.sleep(5);
    expect(known("a")).toBe("2 findings");
    close();
  });
});

describe("what is known of a rule", () => {
  test("only a run it passed is a pass", async () => {
    const ends: Record<string, RuleJobEnd> = {
      passes: found(),
      finds: found("x"),
      throws: ending({ kind: "runtime", message: "Error: no", line: 2 }),
      returns: ending({ kind: "returned", found: "nothing" }),
      loops: { kind: "failed", why: "timeout", message: "too long" },
      "never starts": { kind: "failed", why: "unavailable", message: "none" },
    };
    const { checks, known, story } = setup(
      Object.keys(ends).map((id) => rule(id, id)),
      (code) => ends[code] as RuleJobEnd,
    );
    await checks.runAll();
    expect(
      Object.fromEntries(Object.keys(ends).map((id) => [id, known(id)])),
    ).toEqual({
      passes: "Passing",
      finds: "1 finding",
      throws: "Broke",
      returns: "Didn’t return findings",
      loops: "Took too long",
      "never starts": "Didn’t run",
    });
    expect(ruleFindings(checks.state.get(), story())).toHaveLength(1);
  });

  test("a pass is of the code that ran, and not of what replaced it", async () => {
    const { checks, save, known, story } = setup([rule("a", "one")], () =>
      found("x"),
    );
    await checks.runAll();
    expect(known("a")).toBe("1 finding");
    save({ rules: [rule("a", "two")] });
    expect(known("a")).toBe("Not run yet");
    expect(ruleFindings(checks.state.get(), story())).toEqual([]);
    // Off, it is no part of what the story breaks.
    save({ rules: [rule("a", "one", false)] });
    expect(ruleFindings(checks.state.get(), story())).toEqual([]);
    expect(known("a")).toBe("Off");
  });

  test("a run that breaks fails each rule rather than leaving its pass", async () => {
    const story: Story = { ...lighthouse, rules: [rule("a")] };
    const service = createWorldRules({
      sandbox: {
        read: async () => ending("() => []"),
        run: async () => found(),
      },
    });
    let broken = false;
    const checks = createRuleChecks({
      bible: { state: createStore<BibleState>({ kind: "ready", story }) },
      service: {
        ...service,
        run: (...given) =>
          broken ? Promise.reject(new Error("bug")) : service.run(...given),
        test: () => Promise.reject(new Error("bug")),
      },
    });
    const error = () => checks.state.get().results.get("a")?.error;
    await checks.runAll();
    expect(error()).toBeNull();
    const logged = spyOn(console, "error").mockImplementation(() => {});
    broken = true;
    await checks.runAll();
    expect(error()).toMatchObject({ kind: "not_run" });
    broken = false;
    await checks.runAll();
    expect(error()).toBeNull();
    await checks.runOne("a");
    expect(error()).toMatchObject({ kind: "not_run" });
    expect(checks.state.get().trying.size).toBe(0);
    expect(logged).toHaveBeenCalledTimes(2);
    logged.mockRestore();
  });

  test("what the co-author runs is known here too", async () => {
    const { checks, known, story } = setup([rule("a")], () => found("x"));
    await checks.service.run(story());
    expect(known("a")).toBe("1 finding");
  });
});
