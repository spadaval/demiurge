/**
 * Rules over trusted fixtures, in this process: `scriptInPlace` runs the very
 * text that the browser's worker is given. That the browser keeps a rule in,
 * and stops one that never ends, is tried by `bun run check:script`.
 */
import { describe, expect, test } from "bun:test";
import { ninefoldStory } from "../demo/ninefold-story";
import { lighthouse } from "../story/fixtures/lighthouse";
import { longStory } from "../story/fixtures/long-story";
import { RULE_WORLDS } from "../story/fixtures/rule-worlds";
import { formatRef } from "../story/refs";
import { RULE_TEMPLATES } from "../story/rule-templates";
import {
  type RuleWorld,
  ruleWorldOf,
  ruleWorldSnapshot,
} from "../story/rule-world";
import {
  type RuleRunError,
  type RuleSandbox,
  ruleRunLines,
  runWorldRules,
} from "../story/rules";
import {
  newStory,
  parseStory,
  type Story,
  serializeStory,
} from "../story/story";
import {
  sceneWorldContext,
  type WorldStateSnapshot,
  worldStateAt,
} from "../story/world-state";
import { compareEvents, compileChronology } from "../time/chronology";
import type { Constraint, TimeEvent } from "../time/timeline";
import { createRuleSandbox } from "./rule-sandbox";
import { rulesInPlace } from "./rules-in-place";
import { scriptInPlace } from "./script-in-place";

const sandbox = rulesInPlace;

const rule = (code: string, id = "r") => ({ id, name: `Rule ${id}`, code });

const run = (code: string, story: Story = lighthouse) =>
  runWorldRules(story, { sandbox, rules: [rule(code)] });

const errorOf = async (code: string) => {
  const { findings, errors } = await run(code);
  expect(findings).toEqual([]);
  expect(errors).toHaveLength(1);
  const { ruleId, ruleName, ...error } = errors[0] as RuleRunError;
  expect([ruleId, ruleName]).toEqual(["r", "Rule r"]);
  return error;
};

describe("what a rule reads", () => {
  /** The world as the worker has it, after JSON and from its text. */
  const worldOf = async (story: Story): Promise<RuleWorld> =>
    new Function(`return ${ruleWorldOf.toString()}`)()(
      JSON.parse(JSON.stringify(await ruleWorldSnapshot(story))),
    );
  const plain = (state: Partial<WorldStateSnapshot>) => ({
    eventId: state.eventId,
    entityStates: Object.fromEntries(
      [...(state.entityStates ?? [])].map(([subject, fields]) => [
        subject,
        Object.fromEntries(fields),
      ]),
    ),
    inventory: Object.fromEntries(state.inventory ?? []),
    knowledge: state.knowledge,
    memberships: state.memberships,
    relationships: state.relationships,
    drives: state.drives,
    counts: state.counts,
    worldEtudes: state.worldEtudes,
  });

  for (const [name, story] of [
    ["the lighthouse", lighthouse],
    ["the Ninefold", ninefoldStory()],
    ["a book with events of unknown order", longStory(12)],
  ] as const)
    test(`it says what the app says of ${name}, doubts included`, async () => {
      expect(parseStory(serializeStory(story)).isOk()).toBe(true);
      const world = await worldOf(story);
      const chronology = compileChronology(story.timeline, []);
      const ids = story.timeline.events.map(({ id }) => id);
      for (const id of ids) {
        expect(JSON.parse(JSON.stringify(world.stateAt(id)))).toEqual(
          JSON.parse(
            JSON.stringify(plain(worldStateAt(story, chronology, id))),
          ),
        );
        for (const other of ids)
          expect(world.compareEvents(id, other)).toBe(
            compareEvents(chronology, id, other),
          );
      }
      for (const { id } of story.scenes) {
        const { scene, told, withheld, storyEtudes, ...state } =
          world.sceneAt(id) ?? {};
        const context = sceneWorldContext(story, chronology, id);
        expect(
          JSON.parse(
            JSON.stringify({ scene, told, withheld, storyEtudes, ...state }),
          ),
        ).toMatchObject(
          JSON.parse(
            JSON.stringify({
              ...plain(context),
              scene: context.scene,
              storyEtudes: context.storyEtudes,
              told: context.reader.told,
              withheld: context.reader.withheld,
            }),
          ),
        );
      }
    });

  test("it takes refs and IDs alike, and says undefined for what isn't there", async () => {
    const story = RULE_WORLDS["object-in-hand"]?.broken as Story;
    const world = await worldOf(story);
    const held = world.valueOf("event:opening", "object:key", "Held By");
    expect(held).toMatchObject({
      status: "holds",
      since: "theft",
      value: { value: { kind: "actor", id: "ivo" } },
    });
    expect(
      world.valueOf("opening", { kind: "object", id: "key" }, "heldBy"),
    ).toEqual(held as NonNullable<typeof held>);
    expect(world.inventoryOf("opening", "actor:ivo")).toHaveLength(1);
    expect(world.inventoryOf("theft", "actor:ivo")).toEqual([]);
    expect(world.stateAt("nothing")).toBeUndefined();
    expect(world.sceneAt("nothing")).toBeUndefined();
    expect(world.compareEvents("theft", "nothing")).toBeUndefined();
    expect(world.span("theft", "opening")).toBeUndefined();
  });

  test("it has no rules, no Trash, and is frozen", async () => {
    const [found] = (
      await run(
        `(world) => {
          const out = ["rules" in world.story, "trash" in world.story];
          for (const change of [
            () => { world.story.actors.push({}); },
            () => { world.story.actors[0].name = "X"; },
            () => { world.stateAt(world.story.timeline.events[0].id).knowledge.pop(); },
            () => { world.stateAt = null; },
          ]) try { change(); out.push(true); } catch { out.push(false); }
          return [{ message: out.join() }];
        }`,
      )
    ).findings;
    expect(found?.message).toBe("false,false,false,false,false,false");
  });
});

describe("a rule that fails", () => {
  test("each way is told apart and names the rule and the line", async () => {
    expect(await errorOf("(world) => {\n  return [;\n}")).toMatchObject({
      kind: "syntax",
      line: 2,
    });
    expect(await errorOf("return []")).toMatchObject({ kind: "syntax" });
    expect(await errorOf("[]")).toMatchObject({ kind: "syntax" });
    expect(
      await errorOf(
        "(world: RuleWorld): RuleFinding[] => {\n  const a: any = null;\n  return a.b;\n}",
      ),
    ).toMatchObject({ kind: "runtime", line: 3 });
    expect(await errorOf(`() => { throw "no"; }`)).toEqual({
      kind: "runtime",
      message: "It threw no",
    });
    expect(await errorOf("(world) => world.nothing()")).toMatchObject({
      kind: "runtime",
      line: 1,
    });
  });

  test("the line is the one the writer sees, under blank lines and comments", async () => {
    const body = (mistake: string) =>
      `(world: RuleWorld): RuleFinding[] => {\n  const a: any = null;\n  ${mistake}\n  return [];\n}`;
    for (const above of [
      "",
      "\n\n",
      "// a law\n",
      "/* (a)\n * law */\n\n// b\n",
    ])
      for (const [kind, mistake] of [
        ["syntax", "const b = [;"],
        ["runtime", "a.b;"],
      ] as const)
        expect(await errorOf(above + body(mistake))).toMatchObject({
          kind,
          line: above.split("\n").length + 2,
        });
    // Many comments before what is no function don't take long to give up on.
    const from = performance.now();
    expect(await errorOf(`${"/**/ ".repeat(2000)}nothing here`)).toMatchObject({
      kind: "syntax",
    });
    expect(performance.now() - from).toBeLessThan(1000);
  });

  test("whatever isn't a list of findings is refused", async () => {
    for (const returned of [
      "undefined",
      "null",
      "true",
      `"fine"`,
      "{ message: 'one' }",
      "[1]",
      "[null]",
      "[{}]",
      "[{ message: 3 }]",
      "[{ message: 'a', refs: 'event:x' }]",
      "[{ message: 'a', refs: ['x'] }]",
      "[{ message: 'a', refs: [{ kind: 'constructor', id: 'x' }] }]",
      "Array.from({ length: 501 }, () => ({ message: 'a' }))",
      "Promise.resolve([])",
      "(() => { const a = []; a.push(a); return a; })()",
      "[{ message: 'a', refs: [1n] }]",
    ])
      expect({
        returned,
        kind: (await errorOf(`() => (${returned})`)).kind,
      }).toEqual({ returned, kind: "invalid_return" });
  });

  test("the others still run, and it is never counted as passing", async () => {
    const ran = await runWorldRules(lighthouse, {
      sandbox,
      rules: [
        rule("() => { throw new Error('broken') }", "bad"),
        rule("() => [{ message: 'Seen', refs: ['actor:mara'] }]", "good"),
        rule("nonsense nonsense", "worse"),
      ],
    });
    expect(ran.findings).toEqual([
      {
        ruleId: "good",
        ruleName: "Rule good",
        message: "Seen",
        refs: [{ kind: "actor", id: "mara" }],
      },
    ]);
    expect(ran.errors.map(({ ruleId }) => ruleId)).toEqual(["bad", "worse"]);
    const lines = ruleRunLines(ran);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe("- rule:good: Seen [actor:mara]");
    expect(lines[1]).toContain('rule:bad ("Rule bad")');
    expect(lines[1]).toContain("checked nothing");
  });

  test("what a rule sends through the port itself is no answer", async () => {
    // It takes the port as the worker answers, and says that all is well.
    const steal = (sent: string): RuleSandbox =>
      createRuleSandbox(
        () => ({
          run: (script) =>
            scriptInPlace.run({ ...script, code: `return ${sent};` }),
        }),
        rulesInPlace.read,
      );
    for (const sent of [
      "null",
      "[]",
      "{}",
      `{ kind: "returned" }`,
      `{ kind: "syntax" }`,
      `{ kind: "timeout", message: "x" }`,
      `{ kind: "returned", found: { length: 1e9 } }`,
    ]) {
      const { findings, errors } = await runWorldRules(lighthouse, {
        sandbox: steal(sent),
        rules: [rule("() => []")],
      });
      expect(findings).toEqual([]);
      expect(errors.map(({ kind }) => kind)).toEqual(["invalid_return"]);
    }
  });
});

describe("TypeScript", () => {
  test("types go, and what is left runs as it was written", async () => {
    const { findings, errors } =
      await run(`(world: RuleWorld): RuleFinding[] => {
  type Row = { id: string };
  const rows = world.story.actors as readonly Row[];
  const first = <T,>(list: readonly T[]): T | undefined => list[0];
  return [{ message: first(rows)!.id satisfies string }];
} // the end`);
    expect(errors).toEqual([]);
    expect(findings[0]?.message).toBe(lighthouse.actors[0]?.id as string);
  });
});

describe("the starter rules", () => {
  for (const template of RULE_TEMPLATES)
    test(`${template.id} finds what breaks it, and nothing where nothing does`, async () => {
      const worlds = RULE_WORLDS[template.id];
      if (!worlds) throw new Error(`no worlds for ${template.id}`);
      for (const story of [worlds.broken, worlds.sound])
        expect(parseStory(serializeStory(story)).isOk()).toBe(true);
      const broken = await runWorldRules(worlds.broken, {
        sandbox,
        rules: [template],
      });
      expect(broken.errors).toEqual([]);
      expect(broken.findings).toHaveLength(1);
      expect(broken.findings[0]?.refs.map(formatRef).length).toBeGreaterThan(1);
      for (const story of [
        worlds.sound,
        newStory("Empty"),
        lighthouse,
        ninefoldStory(),
      ])
        expect(
          await runWorldRules(story, { sandbox, rules: [template] }),
        ).toEqual({ findings: [], errors: [] });
    });
});

test("a value since an event called null isn't one that always held", async () => {
  const told = RULE_WORLDS["object-in-hand"]?.broken as Story;
  const [event, later] = told.timeline.events as [TimeEvent, TimeEvent];
  const [link] = told.timeline.constraints as [Constraint];
  const member = (id: string, span: { since?: string; until?: string }) => ({
    id,
    member: "mara",
    group: "harbour",
    role: id,
    ...span,
  });
  const story: Story = {
    ...told,
    timeline: {
      ...told.timeline,
      events: [{ ...event, id: "null" }, later],
      constraints: [{ ...link, a: "null", b: later.id }],
    },
    participants: [],
    entityStates: [],
    memberships: [
      member("always", {}),
      member("joined", { since: "null" }),
      member("not yet", { since: later.id }),
      member("left", { until: "null" }),
    ],
  };
  const world: RuleWorld = new Function(`return ${ruleWorldOf.toString()}`)()(
    JSON.parse(JSON.stringify(await ruleWorldSnapshot(story))),
  );
  expect(
    world
      .stateAt(later.id)
      ?.memberships.map(({ state }) => [
        state.status,
        state.status === "uncertain" ? undefined : state.since,
      ]),
  ).toEqual([
    ["holds", null],
    ["holds", "null"],
    ["absent", null],
    ["absent", "null"],
  ]);
});

test("a worker isn't started for a run already stopped", async () => {
  const had = globalThis.Worker;
  let started = 0;
  globalThis.Worker = class {
    constructor() {
      started++;
    }
  } as unknown as typeof Worker;
  try {
    const read = createRuleSandbox().read({
      code: "() => []",
      ms: 1000,
      signal: AbortSignal.abort(),
    });
    expect(await read).toMatchObject({ kind: "failed", why: "stopped" });
    expect(started).toBe(0);
  } finally {
    globalThis.Worker = had;
  }
});
