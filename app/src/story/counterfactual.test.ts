import { describe, expect, test } from "bun:test";
import { rulesInPlace } from "../agent/rules-in-place";
import { createMemoryStorage } from "../storage/memory";
import type { StoryCommand } from "./commands";
import { applyStoryCommands } from "./commands";
import { storyContradictions } from "./contradictions";
import {
  type Counterfactual,
  counterfactualLines,
  evaluateCounterfactual,
  evaluateStoryDiff,
  type Patch,
  supposedEdit,
} from "./counterfactual";
import { lighthouse } from "./fixtures/lighthouse";
import { longTypedStory } from "./fixtures/long-story";
import { RULE_WORLDS } from "./fixtures/rule-worlds";
import { formatRef } from "./refs";
import { RULE_TEMPLATES } from "./rule-templates";
import type { RuleJobEnd, RuleSandbox } from "./rules";
import { loadStory, saveStory } from "./store";
import type { Ref, Story, StoryRule } from "./story";
import { activeStory } from "./trash";

/** Everything in it refuses to be changed. */
function frozen<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(frozen);
  }
  return value;
}

const change = (story: Story, ...commands: StoryCommand[]): Story =>
  applyStoryCommands(story, commands)._unsafeUnwrap().story;

const diff = (story: Story, ...commands: StoryCommand[]) =>
  evaluateStoryDiff(story, change(story, ...commands));

const evaluate = async (
  story: Story,
  patch: Patch,
  options?: Parameters<typeof evaluateCounterfactual>[2],
): Promise<Counterfactual> =>
  (await evaluateCounterfactual(story, patch, options))._unsafeUnwrap();

const messages = (list: readonly { message: string }[]) =>
  list.map(({ message }) => message);

const NOTHING = {
  addedContradictions: [],
  resolvedContradictions: [],
  affectedCanonAnchors: [],
  shiftedDisclosures: [],
  pacingDelta: { added: [], gone: [], scenes: [] },
  decisions: [],
};

/** The wreck fixed, and the storm put after what it caused. */
const canon = change(lighthouse, {
  type: "setEventDetails",
  id: "wreck",
  canon: true,
});
const backwards: StoryCommand = {
  type: "addCause",
  cause: "tide",
  effect: "storm",
};
const lamp: Ref = { kind: "object", id: "lamp" };

describe("nothing is written", () => {
  test("the story given is deeply unchanged, and may be frozen", async () => {
    const story = frozen(structuredClone(lighthouse));
    const before = structuredClone(lighthouse);
    const patch: Patch = {
      scenes: [{ ref: "scene:confession", after: "start", plants: [] }],
      actors: [{ ref: "actor:mara", name: "Maren", body: "Her first words." }],
      beats: [{ ref: "beat:arrival/a", name: "A", reveals: ["object:lamp"] }],
    } as unknown as Patch;
    // Written as the tool would parse it.
    const { WRITE } = await import("./write-schema");
    const write = WRITE.parse(patch, "")._unsafeUnwrap();
    const found = await evaluate(story, write, { sandbox: rulesInPlace });
    expect(found.commands.length).toBeGreaterThan(3);
    expect(found.shiftedDisclosures.length).toBeGreaterThan(0);
    expect(story).toEqual(before);
  });

  test("a world in storage sees no call at all", async () => {
    const storage = createMemoryStorage();
    (await saveStory(storage, lighthouse, 1))._unsafeUnwrap();
    const story = (await loadStory(storage))._unsafeUnwrap();
    const calls: string[] = [];
    const spy = (at: object, path: string) => {
      for (const [name, member] of Object.entries(at)) {
        if (typeof member === "function")
          Object.assign(at, {
            [name]: (...args: unknown[]) => {
              calls.push(`${path}${name}`);
              return member.apply(at, args);
            },
          });
        else if (typeof member === "object" && member !== null)
          spy(member, `${path}${name}.`);
      }
    };
    spy(storage, "");
    await evaluate(story, [backwards], { sandbox: rulesInPlace });
    expect(calls).toEqual([]);
    // The spy does see one.
    expect((await loadStory(storage))._unsafeUnwrap()).toEqual(story);
    expect(calls.length).toBeGreaterThan(0);
  });

  test("an edit that can't be made is refused with every mistake", async () => {
    const refused = await evaluateCounterfactual(lighthouse, [
      { type: "removeActor", id: "nobody" },
    ]);
    expect(refused._unsafeUnwrapErr()).toMatchObject({
      kind: "refused",
      issues: [{ message: expect.stringContaining("nobody") }],
    });
    const written = supposedEdit(lighthouse, {
      drives: [
        { ref: "keep-light", actor: "nobody" },
        { ref: "sell-light", actor: "no-one" },
      ],
    });
    expect(written._unsafeUnwrapErr()).toHaveLength(2);
  });

  test("a story without its Trash is weighed with it, and no edit is no change", async () => {
    const active = activeStory({
      ...lighthouse,
      trash: [{ kind: "scene", id: "arrival" }],
    });
    expect(await evaluate(active, [])).toMatchObject({
      ...NOTHING,
      commands: [],
    });
  });
});

describe("contradictions", () => {
  test("one the edit makes is added, and taking it back resolves it", () => {
    const made = diff(lighthouse, backwards);
    expect(messages(made.addedContradictions)).toEqual([
      '"The storm" happens before "The spring tide", which is recorded as its cause.',
    ]);
    expect(made.resolvedContradictions).toEqual([]);
    const undone = diff(change(lighthouse, backwards), {
      type: "removeCause",
      cause: "tide",
      effect: "storm",
    });
    expect(undone.addedContradictions).toEqual([]);
    expect(undone.resolvedContradictions).toEqual(made.addedContradictions);
  });

  test("one that is still there under a new name is neither", () => {
    const wrong = change(lighthouse, backwards);
    const renamed = diff(wrong, {
      type: "describeEvent",
      id: "storm",
      label: "The great gale",
    });
    expect(renamed.addedContradictions).toEqual([]);
    expect(renamed.resolvedContradictions).toEqual([]);
  });

  test("a circle that grows is added to, and one that shrinks isn't fixed", () => {
    const circle = change(lighthouse, {
      type: "addCause",
      cause: "wreck",
      effect: "storm",
    });
    const longer: StoryCommand[] = [
      { type: "addEvent", id: "x", label: "X", summary: "" },
      { type: "addCause", cause: "wreck", effect: "x" },
      { type: "addCause", cause: "x", effect: "storm" },
    ];
    const grown = diff(circle, ...longer);
    expect(grown.addedContradictions).toMatchObject([{ kind: "cycle" }]);
    expect(grown.resolvedContradictions).toEqual([]);
    const shrunk = diff(change(circle, ...longer), {
      type: "removeCause",
      cause: "x",
      effect: "storm",
    });
    expect([shrunk.addedContradictions, shrunk.resolvedContradictions]).toEqual(
      [[], []],
    );
  });

  test("an order written again under another ID is the same one", () => {
    const order = (id: string): StoryCommand => ({
      type: "constrain",
      id,
      a: "tide",
      relation: "before",
      b: "storm",
    });
    const wrong = change(lighthouse, order("one"));
    expect(
      storyContradictions(wrong).some(
        (c) => c.source === "timeline" && c.problem.kind === "contradiction",
      ),
    ).toBe(true);
    const again = diff(
      wrong,
      { type: "removeConstraint", id: "one" },
      order("two"),
    );
    expect([again.addedContradictions, again.resolvedContradictions]).toEqual([
      [],
      [],
    ]);
  });
});

test("answering a question is a decision, and fixes nothing", () => {
  const story: Story = {
    ...lighthouse,
    openQuestions: lighthouse.openQuestions.map((q) =>
      q.id === "who-lit"
        ? {
            id: q.id,
            question: q.question,
            about: [],
            conflict: true,
            candidates: [
              { id: "mara", answer: "Mara did.", touches: [] },
              { id: "ivo", answer: "Ivo did.", touches: [] },
            ],
          }
        : q,
    ),
  };
  const answered = diff(story, {
    type: "answerOpenQuestion",
    id: "who-lit",
    candidateId: "mara",
  });
  const question: Ref = { kind: "openQuestion", id: "who-lit" };
  const mara: Ref = { kind: "candidate", questionId: "who-lit", id: "mara" };
  // The conflict is no longer listed, but the edit made nothing agree.
  expect(answered).toEqual({
    ...NOTHING,
    decisions: [{ question, before: null, after: mara, leftOpen: false }],
  });
  // An edit that changes the world is no decision.
  expect(diff(story, backwards).decisions).toEqual([]);
  // Saying outright that there is no conflict does resolve it.
  const settled = diff(story, {
    type: "updateOpenQuestion",
    id: "who-lit",
    conflict: false,
  });
  expect(settled.resolvedContradictions).toMatchObject([{ ref: question }]);
  expect(settled.decisions).toEqual([]);
});

describe("events that have to happen", () => {
  const effects = (...commands: StoryCommand[]) =>
    diff(canon, ...commands).affectedCanonAnchors.flatMap(
      ({ event, effects }) =>
        effects.map(({ how, refs }) =>
          [formatRef(event), how, ...refs.map(formatRef)].join(" "),
        ),
    );

  test("say what of them would change", () => {
    expect(effects({ type: "removeEvent", id: "wreck" })).toEqual([
      "event:wreck removed",
    ]);
    expect(
      effects({ type: "setEventDetails", id: "wreck", canon: false }),
    ).toEqual(["event:wreck released"]);
    expect(
      effects({ type: "removeCause", cause: "storm", effect: "wreck" }),
    ).toEqual(["event:wreck causes event:storm"]);
    expect(
      effects({ type: "setSceneEvents", id: "confession", depicts: ["wreck"] }),
    ).toEqual(["event:wreck shown scene:confession"]);
    expect(effects({ type: "removeMembership", id: "ivo-in-guild" })).toEqual([
      "event:wreck changes",
    ]);
  });

  test("aren't affected by what doesn't bear on them", () => {
    expect(
      effects({ type: "updateActor", id: "mara", notes: "Tall." }),
    ).toEqual([]);
    expect(
      effects({ type: "describeEvent", id: "tide", summary: "Slack." }),
    ).toEqual([]);
  });

  test("name the events that would stand otherwise to them", () => {
    expect(
      effects({ type: "removeConstraint", id: "wreck-during-storm" }),
    ).toEqual(["event:wreck time", "event:wreck order event:storm event:tide"]);
  });
});

describe("what the reader is told", () => {
  const shifts = (story: Story, ...commands: StoryCommand[]) =>
    diff(story, ...commands).shiftedDisclosures.map(
      ({ ref, how, before, after }) =>
        `${formatRef(ref)} ${how} ${[before, after].map((at) => (at ? formatRef(at.beat ?? at.scene) : "-")).join(" > ")}`,
    );

  test("moves with its link, starts and ends", () => {
    expect(
      shifts(
        lighthouse,
        { type: "setSceneLinks", id: "arrival", how: "plants", refs: [] },
        {
          type: "setSceneLinks",
          id: "storm-night",
          how: "plants",
          refs: [lamp],
        },
      ),
    ).toEqual(["object:lamp plants scene:arrival > scene:storm-night"]);
    expect(
      shifts(lighthouse, {
        type: "setSceneLinks",
        id: "confession",
        how: "paysOff",
        refs: [],
      }),
    ).toEqual(["object:lamp paysOff scene:confession > -"]);
  });

  test("moves with its scene, and not because another came in before", () => {
    const moved = shifts(lighthouse, {
      type: "moveScene",
      id: "confession",
      index: 0,
    });
    expect(moved).toEqual([
      "candidate:why-leave/debt reveals scene:confession > scene:confession",
      "object:lamp paysOff scene:confession > scene:confession",
      "reader-question:why-ivo answers scene:confession > scene:confession",
    ]);
    expect(
      shifts(
        lighthouse,
        { type: "addScene", id: "new", title: "New", summary: "" },
        { type: "moveScene", id: "new", index: 0 },
      ),
    ).toEqual([]);
  });

  test("moves from beat to beat, and as beats trade places", () => {
    const beat = (id: string, more: object) => ({
      id,
      sceneId: "arrival",
      name: id,
      summary: "",
      purpose: "",
      ...more,
    });
    const story: Story = {
      ...lighthouse,
      scenes: lighthouse.scenes.map((s) =>
        s.id === "arrival" ? { ...s, beats: ["a", "b", "c"] } : s,
      ),
      beats: [
        beat("a", { implies: [lamp] }),
        beat("b", {}),
        beat("c", { reveals: [{ kind: "fact", id: "oil-runs-out" }] }),
      ],
    };
    expect(
      shifts(story, {
        type: "moveBeat",
        sceneId: "arrival",
        id: "c",
        index: 0,
      }),
    ).toEqual(["fact:oil-runs-out reveals beat:arrival/c > beat:arrival/c"]);
    expect(
      shifts(
        story,
        {
          type: "setBeatLinks",
          sceneId: "arrival",
          id: "a",
          how: "implies",
          refs: [],
        },
        {
          type: "setBeatLinks",
          sceneId: "arrival",
          id: "b",
          how: "implies",
          refs: [lamp],
        },
      ),
    ).toEqual(["object:lamp implies beat:arrival/a > beat:arrival/b"]);
  });
});

test("pacing says which scenes turn otherwise, and which signals come and go", () => {
  const story = longTypedStory(20, 2);
  const flat = diff(
    story,
    ...["b20", "b22", "b24", "b21", "b23", "b25"].flatMap((id, i) =>
      (["reveals", "plants", "paysOff"] as const).map(
        (how): StoryCommand => ({
          type: "setBeatLinks",
          sceneId: `s${10 + (i % 3)}`,
          id,
          how,
          refs: [],
        }),
      ),
    ),
    ...[10, 11, 12].map(
      (i): StoryCommand => ({
        type: "setSceneLinks",
        id: `s${i}`,
        how: "reveals",
        refs: [],
      }),
    ),
  );
  expect(flat.pacingDelta.scenes.map(({ scene }) => scene.id)).toEqual([
    "s10",
    "s11",
    "s12",
  ]);
  const { before, after } = flat.pacingDelta.scenes[0] ?? {};
  expect(before?.reveals).toBeGreaterThan(0);
  expect(after).not.toHaveProperty("reveals");
});

describe("a stretch that only gets longer", () => {
  test("is the same one, neither added nor gone", () => {
    const scene = (id: string, more: object) => ({
      ...(lighthouse.scenes[0] as Story["scenes"][number]),
      id,
      title: id,
      documentId: `doc-${id}`,
      plants: [],
      withholds: [],
      depicts: [],
      ...more,
    });
    const told = { reveals: [lamp] };
    const flat = { pressures: ["keep-light"] };
    const story: Story = {
      ...lighthouse,
      readerQuestions: [],
      scenes: [
        ...["a", "b", "c", "d", "e", "f"].map((id) => scene(id, told)),
        ...["w", "x", "y"].map((id) => scene(id, flat)),
        scene("z", told),
      ],
    };
    const { pacingDelta } = diff(story, {
      type: "setSceneLinks",
      id: "z",
      how: "reveals",
      refs: [],
    });
    expect([pacingDelta.added, pacingDelta.gone]).toEqual([[], []]);
    expect(
      diff(story, {
        type: "setSceneLinks",
        id: "x",
        how: "reveals",
        refs: [lamp],
      }).pacingDelta.gone,
    ).toMatchObject([{ kind: "zero_delta" }]);
  });
});

// -------------------------------------------------------------- The rules

const rule = (id: string, more: Partial<StoryRule> = {}): StoryRule => ({
  id,
  name: `Rule ${id}`,
  description: "",
  enabled: true,
  code: `(world) => world.story.actors.map((a) => ({ message: a.name + " is there", refs: ["actor:" + a.id] }))`,
  ...more,
});
const withRules = (...rules: StoryRule[]): Story => ({ ...lighthouse, rules });

/** Answers `first` to the first run, which is of the story as it is. */
function inTurn(first: RuleJobEnd, then: RuleJobEnd): RuleSandbox {
  let runs = 0;
  return {
    read: async ({ code }) => ({ kind: "done", value: code }),
    run: async () => (runs++ === 0 ? first : then),
  };
}
const returned = (...found: object[]): RuleJobEnd => ({
  kind: "done",
  value: { kind: "returned", found },
});
const failed = (why: "timeout" | "unavailable" | "thrown"): RuleJobEnd => ({
  kind: "failed",
  why,
  message: why,
});

const rename: StoryCommand[] = [
  { type: "updateActor", id: "mara", notes: "Tall." },
];

describe("the world's rules", () => {
  test("a real rule is broken by one edit and fixed by another", async () => {
    const template = RULE_TEMPLATES.find(({ id }) => id === "canon-needs");
    const worlds = RULE_WORLDS["canon-needs"];
    if (!template || !worlds) throw new Error("No such starter rule");
    const rules = [rule("needs", { code: template.code })];
    const turn = (a: string, b: string): StoryCommand[] => [
      { type: "removeConstraint", id: "c0" },
      { type: "constrain", id: "c1", a, relation: "before", b },
    ];
    const broken = await evaluate(
      { ...worlds.sound, rules },
      turn("fall", "betrayal"),
      { sandbox: rulesInPlace },
    );
    expect(broken.addedRuleFindings).toHaveLength(1);
    expect(broken.resolvedRuleFindings).toEqual([]);
    const fixed = await evaluate(
      { ...worlds.broken, rules },
      turn("betrayal", "fall"),
      { sandbox: rulesInPlace },
    );
    expect(fixed.resolvedRuleFindings).toHaveLength(1);
    expect(fixed.addedRuleFindings).toEqual([]);
    expect([...fixed.ruleErrors, ...fixed.skippedRules]).toEqual([]);
  });

  for (const [side, first, then] of [
    ["before", failed("timeout"), returned({ message: "x" })],
    ["after", returned({ message: "x" }), failed("timeout")],
    ["after", returned({ message: "x" }), failed("thrown")],
    ["after", returned({ message: "x" }), returned({ no: "message" })],
  ] as const)
    test(`one that fails ${side} the edit (${then.kind === "failed" ? then.why : first.kind}) is an error, never resolved or added`, async () => {
      const found = await evaluate(withRules(rule("a")), rename, {
        sandbox: inTurn(first, then),
      });
      expect(found.ruleErrors).toMatchObject([{ ruleId: "a", side }]);
      expect([
        found.addedRuleFindings,
        found.resolvedRuleFindings,
        found.changedRuleFindings,
        found.skippedRules,
      ]).toEqual([[], [], [], []]);
      expect(
        counterfactualLines(withRules(rule("a")), found).join("\n"),
      ).toContain("Nothing is known of what these rules would find:");
    });

  test("a rule that throws only on the edited world isn't fixed by it", async () => {
    const code = `(world) => {
  if (world.story.actors.length < 3) throw new Error("too few");
  return [{ message: "Wrong", refs: [] }];
}`;
    const found = await evaluate(
      withRules(rule("a", { code }), rule("b")),
      [{ type: "removeActor", id: "ivo" }],
      { sandbox: rulesInPlace },
    );
    expect(found.ruleErrors).toMatchObject([
      { ruleId: "a", side: "after", kind: "runtime" },
    ]);
    // The other rule is compared all the same.
    expect(messages(found.resolvedRuleFindings)).toEqual(["Ivo is there"]);
  });

  test("one that never started is skipped by name", async () => {
    for (const [first, then] of [
      [returned({ message: "x" }), failed("unavailable")],
      [failed("unavailable"), returned({ message: "x" })],
      [failed("unavailable"), failed("unavailable")],
    ] as const) {
      const found = await evaluate(withRules(rule("a")), rename, {
        sandbox: inTurn(first, then),
      });
      expect(found.skippedRules).toEqual([
        { ruleId: "a", ruleName: "Rule a", why: "not_run" },
      ]);
      expect([
        ...found.resolvedRuleFindings,
        ...found.addedRuleFindings,
        ...found.ruleErrors,
      ]).toEqual([]);
    }
  });

  test("without a sandbox they are skipped, and the rest still answers", async () => {
    const found = await evaluate(
      withRules(rule("a"), rule("off", { enabled: false })),
      [backwards],
    );
    expect(found.skippedRules).toEqual([
      { ruleId: "a", ruleName: "Rule a", why: "no_sandbox" },
    ]);
    expect(found.addedContradictions).toHaveLength(1);
    expect(found.resolvedRuleFindings).toEqual([]);
  });

  test("turning a rule off or rewriting it resolves nothing", async () => {
    const story = withRules(
      rule("a"),
      rule("b"),
      rule("c", { enabled: false }),
    );
    const found = await evaluate(
      story,
      [
        { type: "updateRule", id: "a", enabled: false },
        { type: "updateRule", id: "b", code: "() => []" },
        { type: "updateRule", id: "c", enabled: true },
      ],
      { sandbox: rulesInPlace },
    );
    expect(found.resolvedRuleFindings).toEqual([]);
    expect(found.skippedRules.map(({ ruleId, why }) => [ruleId, why])).toEqual([
      ["a", "turned_off"],
      ["b", "rewritten"],
    ]);
    // What a rule that is turned on finds is all new.
    expect(found.addedRuleFindings).toHaveLength(lighthouse.actors.length);
  });

  test("what is said otherwise of the same records is neither fixed nor broken", async () => {
    const found = await evaluate(
      withRules(rule("a")),
      [{ type: "updateActor", id: "mara", name: "Maren" }],
      { sandbox: rulesInPlace },
    );
    expect([found.addedRuleFindings, found.resolvedRuleFindings]).toEqual([
      [],
      [],
    ]);
    expect(
      found.changedRuleFindings.map(({ before, after }) => [
        before.message,
        after.message,
      ]),
    ).toEqual([["Mara is there", "Maren is there"]]);
  });

  test("the same finding twice is counted twice", async () => {
    const twice = { message: "x", refs: ["actor:mara"] };
    const found = await evaluate(withRules(rule("a")), rename, {
      sandbox: inTurn(returned(twice, twice), returned(twice)),
    });
    expect(found.resolvedRuleFindings).toHaveLength(1);
    expect(found.addedRuleFindings).toEqual([]);
  });
});

test("the synchronous part awaits nothing and says the same each time", () => {
  const after = change(canon, backwards);
  const once = evaluateStoryDiff(canon, after);
  expect(once).not.toBeInstanceOf(Promise);
  expect(evaluateStoryDiff(canon, after)).toEqual(once);
  expect(evaluateStoryDiff(canon, structuredClone(canon))).toEqual(NOTHING);
});
