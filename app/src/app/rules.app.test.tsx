/** The World rules page, and what the rules came to on Continuity. */
import { describe, expect, test } from "bun:test";
import { act } from "react";
import { rulesInPlace } from "~/agent/rules-in-place";
import { longTypedStory } from "~/story/fixtures/long-story";
import { RULE_WORLDS } from "~/story/fixtures/rule-worlds";
import { analyzePacing, pacingSignals } from "~/story/pacing";
import { RULE_TEMPLATES } from "~/story/rule-templates";
import { createWorldRules, type RuleSandbox } from "~/story/rules";
import { MAX_RULE_CODE, type Story, type StoryRule } from "~/story/story";
import { pickMenu } from "~/test/menu";
import {
  button,
  click,
  fill,
  saved,
  settle,
  showWorld,
  until,
  worldPages,
} from "~/test/world-page";

worldPages();

const [TEMPLATE] = RULE_TEMPLATES;
if (!TEMPLATE) throw new Error("no starter rules");
const broken = RULE_WORLDS[TEMPLATE.id]?.broken as Story;
const rule = (more: Partial<StoryRule> = {}): StoryRule => ({
  ...TEMPLATE,
  id: "places",
  enabled: true,
  ...more,
});
const FINDING =
  'Mara is at "Storm" and "Wedding", which happen at the same time in different places.';

const show = (
  story: Story,
  at: string,
  sandbox: RuleSandbox = rulesInPlace,
  kept: Readonly<Record<string, string>> = {},
) => showWorld(story, { at, kept, rules: createWorldRules({ sandbox }) });

const status = (view: ParentNode) =>
  view.querySelector(".rule-status > span")?.textContent;
const label = (view: ParentNode, name: string) => {
  const found = view.querySelector<HTMLTextAreaElement>(
    `.rule textarea[aria-label="${name}"]`,
  );
  if (!found) throw new Error(`no ${name}`);
  return found;
};
const leave = (field: HTMLElement) =>
  act(async () => {
    field.focus();
    field.blur();
  });
const toast = () => document.querySelector(".toasts")?.textContent ?? "";
const undo = async () => {
  await click(button(document.querySelector(".toasts") as Element, "Undo"));
  await settle();
};
const parts = ({ name, description, code, enabled }: StoryRule) => ({
  name,
  description,
  code,
  enabled,
});
const only = async () => {
  const { rules } = await saved();
  expect(rules).toHaveLength(1);
  return parts(rules[0] as StoryRule);
};

describe("every change lands at once, with an Undo", () => {
  test("a starter is added on and open, and Undo takes it away", async () => {
    const { view } = await show(broken, "rules");
    await pickMenu(view, "Add rule", TEMPLATE.name);
    await until(() => view.querySelector(".rule-code") !== null);
    expect(await only()).toEqual(parts(rule()));
    expect(document.activeElement).toBe(button(view, TEMPLATE.name));
    await until(() => toast().includes(`Added “${TEMPLATE.name}”.`));
    await undo();
    expect((await saved()).rules).toEqual([]);
    expect(view.querySelector(".rule")).toBeNull();
  });

  test("so are a switch, a name, a description and code", async () => {
    const { view } = await show({ ...broken, rules: [rule()] }, "rules");
    await click(button(view, TEMPLATE.name));
    const before = await only();

    const flip = () =>
      view.querySelector<HTMLElement>('[role="switch"]') as HTMLElement;
    expect(flip().getAttribute("aria-checked")).toBe("true");
    await click(flip());
    await until(() => flip().getAttribute("aria-checked") === "false");
    expect((await only()).enabled).toBe(false);
    expect(toast()).toContain("Turned “Nobody is in two places at once” off.");
    await undo();
    expect(await only()).toEqual(before);

    for (const [name, field, text] of [
      ["Name", "name", "One place"],
      ["Description", "description", "Shorter"],
      ["Code", "code", "() => []"],
    ] as const) {
      const at = label(view, name);
      await fill(at, text);
      // Nothing is saved, and so nothing runs, for as long as one types.
      expect(await only()).toEqual(before);
      await leave(at);
      await until(() => toast().includes("Undo"));
      expect(await only()).toEqual({ ...before, [field]: text });
      await undo();
      expect(await only()).toEqual(before);
      expect(label(view, name).value).toBe(before[field]);
    }
    expect(document.querySelector("dialog")).toBeNull();
  });

  test("a removed rule comes back whole, with what was being written", async () => {
    const { view } = await show({ ...broken, rules: [rule()] }, "rules");
    await click(button(view, TEMPLATE.name));
    await fill(label(view, "Code"), "() => [] // half written");
    await pickMenu(view, `More actions for ${TEMPLATE.name}`, "Remove rule");
    await until(() => view.querySelector(".rule") === null);
    expect((await saved()).rules).toEqual([]);
    await until(() => toast().includes("Removed"));
    await undo();
    expect(await only()).toEqual(
      parts(rule({ code: "() => [] // half written" })),
    );
  });

  test("Undo won't take back what was changed again since", async () => {
    const { view, services } = await show(
      { ...broken, rules: [rule()] },
      "rules",
    );
    await act(() => services.ruleEdits.turn("places", false));
    const taken = services.objects.undos.get().at(-1)?.id;
    await act(() => services.ruleEdits.turn("places", true));
    await act(() => services.objects.undo(taken));
    expect((await only()).enabled).toBe(true);
    expect(view.querySelector(".rule")).not.toBeNull();
  });

  test("code past the limit isn't saved, and its words are kept", async () => {
    const { view, services } = await show(
      { ...broken, rules: [rule()] },
      "rules",
    );
    await click(button(view, TEMPLATE.name));
    const long = "x".repeat(MAX_RULE_CODE + 1);
    await fill(label(view, "Code"), long);
    await leave(label(view, "Code"));
    await until(() => view.querySelector(".record-problem") !== null);
    expect(view.querySelector(".record-problem")?.textContent).toContain(
      "at most 50000 characters",
    );
    expect(label(view, "Code").value).toBe(long);
    expect((await only()).code).toBe(TEMPLATE.code);
    // They outlive the page, and Home lists them.
    await click(button(view, TEMPLATE.name));
    expect([...services.records.pending.get().keys()]).toEqual([
      "rule:places/code",
    ]);
    await click(button(view, TEMPLATE.name));
    expect(label(view, "Code").value).toBe(long);
  });
});

describe("what a run came to", () => {
  test("each way to fail is named on both pages, and never a pass", async () => {
    const story = {
      ...broken,
      rules: [
        rule({ id: "a", name: "Misspelt", code: "(world) => [" }),
        rule({ id: "b", name: "Thrower", code: "() => { throw 'no' }" }),
        rule({ id: "c", name: "Counter", code: "() => 7" }),
      ],
    };
    const { view, router } = await show(story, "rules");
    const statuses = () =>
      [...view.querySelectorAll(".rule-status > span:first-of-type")].map(
        ({ textContent }) => textContent,
      );
    await until(() => !statuses().includes("Running"));
    expect(statuses()).toEqual([
      "Can’t be read",
      "Broke",
      "Didn’t return findings",
    ]);
    await act(() =>
      router.navigate({ to: "/world", search: { at: "contradictions" } }),
    );
    await until(() => view.querySelectorAll(".rule-failure").length === 3);
    const failures = [...view.querySelectorAll(".rule-failure")];
    expect(failures.map((f) => f.querySelector("a")?.textContent)).toEqual([
      "Misspelt",
      "Thrower",
      "Counter",
    ]);
  });

  test("contradictions are there while a run that never ends goes on", async () => {
    const stuck: RuleSandbox = {
      read: async ({ code }) => ({ kind: "done", value: code }),
      run: () => new Promise(() => {}),
    };
    const story: Story = {
      ...broken,
      rules: [rule()],
      openQuestions: [
        {
          id: "q",
          question: "Two tides in one night?",
          about: [],
          conflict: true,
          candidates: [],
        },
      ],
    };
    const { view } = await show(story, "contradictions", stuck);
    expect(view.querySelector(".contradictions")?.textContent).toContain(
      "Two tides in one night?",
    );
    await until(
      () => view.querySelector(".section-note")?.textContent === "Running",
    );
    expect(view.querySelector(".rail-count")).not.toBeNull();
  });

  test("a finding names its rule and opens its records, and one that is gone is no link", async () => {
    const code = `() => [{ message: "Odd.", refs: ["actor:mara", "event:gone"] }]`;
    const story = {
      ...broken,
      rules: [rule(), rule({ id: "strange", name: "Odd", code })],
    };
    const { view, router, services } = await show(story, "contradictions");
    await until(() => view.querySelectorAll(".findings > li").length === 2);
    const [first, second] = [...view.querySelectorAll(".findings > li")];
    expect(first?.textContent).toContain(FINDING);
    expect(
      [...(first?.querySelectorAll("a") ?? [])].map((a) => a.textContent),
    ).toEqual([TEMPLATE.name, "Mara", "Storm", "Wedding"]);
    expect(second?.textContent).toContain("gone (removed)");
    expect(second?.querySelectorAll("a")).toHaveLength(2);
    // The sidebar counts them beside the contradictions, of which there are none.
    expect(
      [...view.querySelectorAll(".rail-place")]
        .find((row) => row.textContent?.startsWith("Continuity"))
        ?.querySelector(".rail-count")?.textContent,
    ).toBe("2");
    // The rule's name goes to the page it is on, with it open.
    await click(second?.querySelector("a") as HTMLElement);
    await until(() => view.querySelector(".rule-code") !== null);
    expect(router.state.location.search).toEqual({ at: "rules" });
    expect(label(view, "Code").value).toBe(code);
    expect(services.workspace.tabs.get().open).toHaveLength(1);
  });

  test("a rule that finds 500 things shows them in parts", async () => {
    const code = `() => Array.from({ length: 500 }, (_, i) => ({ message: "No. " + i, refs: Array(50).fill("actor:mara") }))`;
    const { view } = await show(
      { ...broken, rules: [rule({ code })] },
      "contradictions",
    );
    await until(() => view.querySelector(".findings > li") !== null);
    expect(view.querySelectorAll(".findings > li")).toHaveLength(30);
    await click(button(view, "Show 30 more of 470"));
    expect(view.querySelectorAll(".findings > li")).toHaveLength(60);
  });

  test("a rule switched off shows nothing it found while it was on", async () => {
    const { view } = await show({ ...broken, rules: [rule()] }, "rules");
    await click(button(view, TEMPLATE.name));
    await until(() => status(view) === "1 finding");
    expect(view.querySelector(".rule-found")).not.toBeNull();
    const flip = () =>
      view.querySelector<HTMLElement>('[role="switch"]') as HTMLElement;
    await click(flip());
    await until(() => status(view) === "Off");
    expect(view.querySelector(".rule-found")).toBeNull();
    await click(flip());
    await until(() => status(view) === "1 finding");
    expect(view.querySelector(".rule-found")).not.toBeNull();
  });

  test("Run saves what is written and tries it, also with the rule off", async () => {
    const { view } = await show(
      { ...broken, rules: [rule({ enabled: false })] },
      "rules",
    );
    expect(status(view)).toBe("Off");
    await click(button(view, TEMPLATE.name));
    await click(button(view, "Run"));
    await until(() => status(view) === "1 finding");
    expect(view.querySelector(".rule-found")?.textContent).toContain(FINDING);
    await fill(label(view, "Code"), "(world) => {\n  return ]\n}");
    expect(status(view)).toBe("Off");
    await click(button(view, "Run"));
    await until(() => status(view) === "Can’t be read");
    await click(button(view, "Line 2"));
    const field = label(view, "Code");
    expect(document.activeElement).toBe(field);
    expect(field.value.slice(field.selectionStart, field.selectionEnd)).toBe(
      "  return ]",
    );
    expect((await only()).enabled).toBe(false);
  });
});

test("the open rule and the Pacing fold are as they were left", async () => {
  // So short a book has no room for its counts.
  const story: Story = { ...longTypedStory(30), counts: [] };
  const signals = pacingSignals(analyzePacing(story));
  expect(signals.length).toBeGreaterThan(0);
  const { view, kept, router } = await show(
    { ...story, rules: [rule()] },
    "rules",
  );
  await click(button(view, TEMPLATE.name));
  await act(() =>
    router.navigate({ to: "/world", search: { at: "contradictions" } }),
  );
  const fold = () => view.querySelector<HTMLDetailsElement>(".pacing");
  expect(fold()?.open).toBe(false);
  // Its name, with no count and no rows.
  expect(fold()?.textContent).toBe("Pacing");
  await act(async () => {
    const at = fold();
    if (!at) return;
    at.open = true;
    at.dispatchEvent(new Event("toggle"));
  });
  const [first] = [...(fold()?.querySelectorAll("li") ?? [])];
  expect(first?.textContent).toContain(signals[0]?.message ?? "none");
  expect(first?.querySelectorAll("a").length).toBeGreaterThan(0);
  const left = kept.get("worldcrafter:w1:rules") ?? "";
  expect(JSON.parse(left)).toEqual({ open: "places", pacing: true });

  const again = await show({ ...story, rules: [rule()] }, "rules", undefined, {
    "worldcrafter:w1:rules": left,
  });
  expect(again.view.querySelector(".rule-code")).not.toBeNull();
});

test("a world without a pacing signal has no fold", async () => {
  const { view } = await show({ ...broken, rules: [rule()] }, "contradictions");
  expect(view.querySelector(".pacing")).toBeNull();
});
