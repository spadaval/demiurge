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
import { newStory, type Ref, type Story, type StoryRule } from "./story";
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

describe("each kind of contradiction is told from another of its kind", () => {
  const ASSERTED = { level: "asserted" } as const;
  const EVENTS = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const cast = (id: string, kind: "person" | "organization") => ({
    id,
    name: id,
    kind,
    notes: "",
  });
  /** Events `a` to `h` ten years apart, two scenes of two beats, no problem. */
  const sound: Story = {
    ...newStory(""),
    timeline: {
      ...newStory("").timeline,
      events: EVENTS.map((id) => ({ id, label: id, summary: "" })),
      positions: EVENTS.map((id, i) => ({
        event: id,
        frame: "world",
        start: i * 10,
        end: i * 10,
        precision: null,
        authority: ASSERTED,
      })),
    },
    actors: [
      cast("mara", "person"),
      cast("ivo", "person"),
      cast("guild", "organization"),
    ],
    facts: ["one", "two"].map((id) => ({ id, text: id, about: [] })),
    objects: [{ id: "lamp", name: "The lamp", notes: "" }],
    scenes: ["s", "t"].map((id) => ({
      id,
      title: id,
      documentId: `doc-${id}`,
      summary: "",
      actors: [],
      depicts: [],
      pressures: [],
      reveals: [],
      implies: [],
      withholds: [],
      plants: [],
      paysOff: [],
      beats: [`${id}1`, `${id}2`],
    })),
    beats: ["s1", "s2", "t1", "t2"].map((id) => ({
      id,
      sceneId: id[0] ?? "",
      name: id,
      summary: "",
      purpose: "",
    })),
  };

  type Edit = (story: Story) => Story;
  const time =
    (more: (t: Story["timeline"]) => Partial<Story["timeline"]>): Edit =>
    (story) => ({
      ...story,
      timeline: { ...story.timeline, ...more(story.timeline) },
    });
  const order = (
    id: string,
    a: string,
    relation: "before" | "after" | "during" | "simultaneous",
    b: string,
    amount?: number,
  ) =>
    time((t) => ({
      constraints: [
        ...t.constraints,
        {
          id,
          a,
          relation,
          b,
          duration: amount === undefined ? null : { amount, frame: "world" },
          authority: ASSERTED,
        },
      ],
    }));
  const part = (parents: Record<string, string>) =>
    time((t) => ({
      events: t.events.map((e) =>
        parents[e.id] === undefined
          ? e
          : { ...e, parentEventId: parents[e.id] as string },
      ),
      // Where nothing is dated, being part of each other is all that is wrong.
      positions: t.positions.filter(({ event: id }) => !(id in parents)),
    }));
  const causes =
    (...pairs: [string, string][]): Edit =>
    (story) => ({
      ...story,
      causes: [
        ...story.causes,
        ...pairs.map(([cause, effect]) => ({ cause, effect })),
      ],
    });
  const beat =
    (id: string, more: object): Edit =>
    (story) => ({
      ...story,
      beats: story.beats.map((b) => (b.id === id ? { ...b, ...more } : b)),
    });
  const count =
    (id: string, more: Partial<Story["counts"][number]>): Edit =>
    (story) => ({
      ...story,
      counts: [
        ...story.counts,
        { id, label: id, notes: "", values: [], ...more },
      ],
    });
  const value = (at: string, n: number) => ({ at, value: n, note: "" });
  const all =
    (...edits: Edit[]): Edit =>
    (story) =>
      edits.reduce((s, edit) => edit(s), story);
  const know =
    (id: string, since: string, until: string): Edit =>
    (story) => ({
      ...story,
      knowledge: [
        ...story.knowledge,
        {
          id,
          actor: "mara",
          how: "knows",
          what: { kind: "fact", id: id === "k1" ? "one" : "two" },
          since,
          until,
        },
      ],
    });
  const join =
    (id: string, member: string): Edit =>
    (story) => ({
      ...story,
      memberships: [
        ...story.memberships,
        { id, member, group: "guild", since: "d", until: "b" },
      ],
    });
  const undecided =
    (id: string): Edit =>
    (story) => ({
      ...story,
      openQuestions: [
        ...story.openQuestions,
        { id, question: id, about: [], candidates: [], conflict: true },
      ],
    });
  const frames = (id: string): Edit =>
    time((t) => ({
      frames: t.frames.some((f) => f.id === "fay")
        ? t.frames
        : [
            {
              id: "fay",
              label: "Fay",
              unit: "year",
              reference: "world",
              rate: 1,
            },
          ],
      correspondences: [
        ...t.correspondences,
        ...(id === "one" ? [["one", "b", "a"]] : [["two", "d", "c"]]).map(
          ([name = "", from = "", to = ""]) => ({
            id: name,
            frame: "fay",
            from,
            to,
            rate: 0,
            authority: ASSERTED,
          }),
        ),
      ],
    }));

  /** Two edits that each make one contradiction of the kind. */
  const KINDS: [string, Edit, Edit][] = [
    [
      "dates against an order",
      order("1", "b", "before", "a"),
      order("2", "d", "before", "c"),
    ],
    [
      "dates against the same time",
      order("1", "a", "simultaneous", "b"),
      order("2", "c", "simultaneous", "d"),
    ],
    [
      "dates against being during",
      order("1", "a", "during", "b"),
      order("2", "c", "during", "d"),
    ],
    [
      "dates against being part of",
      time((t) => ({
        events: t.events.map((e) =>
          e.id === "a" ? { ...e, parentEventId: "b" } : e,
        ),
      })),
      time((t) => ({
        events: t.events.map((e) =>
          e.id === "c" ? { ...e, parentEventId: "d" } : e,
        ),
      })),
    ],
    [
      "orders against each other",
      all(
        time((t) => ({
          positions: t.positions.filter(({ event: id }) => id > "b"),
        })),
        order("1", "a", "before", "b"),
        order("2", "b", "before", "a"),
      ),
      all(
        time((t) => ({
          positions: t.positions.filter(({ event: id }) => !"cd".includes(id)),
        })),
        order("3", "c", "before", "d"),
        order("4", "d", "before", "c"),
      ),
    ],
    ["a part of itself", part({ a: "b", b: "a" }), part({ c: "d", d: "c" })],
    [
      "a duration",
      order("1", "a", "before", "b", 3),
      order("2", "c", "before", "d", 3),
    ],
    [
      "two durations of one pair",
      order("1", "a", "before", "b", 3),
      order("2", "a", "before", "b", 30),
    ],
    [
      "an unknown event",
      order("1", "a", "before", "gone"),
      order("2", "b", "before", "gone"),
    ],
    [
      "an unknown frame",
      time((t) => ({
        follows: [...t.follows, { entity: "x", frame: "none" }],
      })),
      time((t) => ({
        follows: [...t.follows, { entity: "y", frame: "none" }],
      })),
    ],
    ["a frame", frames("one"), frames("two")],
    ["an effect first", causes(["b", "a"]), causes(["c", "a"])],
    ["a circle of causes", causes(["a", "a"]), causes(["b", "b"])],
    ["knowledge", know("k1", "d", "b"), know("k2", "d", "b")],
    ["membership", join("m1", "mara"), join("m2", "ivo")],
    [
      "a count above its total",
      count("oil", { total: 5, values: [value("a", 9)] }),
      count("men", { total: 5, values: [value("a", 9)] }),
    ],
    [
      "a count the wrong way",
      count("oil", {
        direction: "rises",
        values: [value("a", 9), value("b", 1)],
      }),
      count("men", {
        direction: "rises",
        values: [value("a", 9), value("b", 1)],
      }),
    ],
    [
      "a beat out of order",
      all(beat("s1", { depicts: ["d"] }), beat("s2", { depicts: ["a"] })),
      all(beat("t1", { depicts: ["d"] }), beat("t2", { depicts: ["a"] })),
    ],
    [
      "one beat ahead of two set-ups",
      all(
        beat("s2", { plants: [lamp, { kind: "fact", id: "one" }] }),
        beat("s1", { paysOff: [lamp] }),
      ),
      all(
        beat("s2", { plants: [lamp, { kind: "fact", id: "one" }] }),
        beat("s1", { reliesOn: [{ kind: "fact", id: "one" }] }),
      ),
    ],
    [
      "what a beat relies on",
      beat("s1", { reliesOn: [{ kind: "fact", id: "one" }] }),
      beat("t1", { reliesOn: [{ kind: "fact", id: "one" }] }),
    ],
    [
      "what a scene relies on",
      (story) => ({
        ...story,
        scenes: story.scenes.map((s) =>
          s.id === "s" ? { ...s, reliesOn: [{ kind: "fact", id: "one" }] } : s,
        ),
      }),
      (story) => ({
        ...story,
        scenes: story.scenes.map((s) =>
          s.id === "t" ? { ...s, reliesOn: [{ kind: "fact", id: "one" }] } : s,
        ),
      }),
    ],
    ["an open question", undecided("q1"), undecided("q2")],
  ];

  const said = (story: Story) => messages(storyContradictions(story));

  test("the story they are made in has none", () => {
    expect(said(sound)).toEqual([]);
  });

  test.each(KINDS)("%s: one resolved, one added", (_name, first, second) => {
    const [one, other, both] = [
      first(sound),
      second(sound),
      second(first(sound)),
    ];
    for (const kept of [one, other]) {
      const lone = said(both).filter((line) => !said(kept).includes(line));
      expect(lone).toHaveLength(1);
      const resolved = evaluateStoryDiff(both, kept);
      expect(messages(resolved.resolvedContradictions)).toEqual(lone);
      expect(resolved.addedContradictions).toEqual([]);
      const added = evaluateStoryDiff(kept, both);
      expect(messages(added.addedContradictions)).toEqual(lone);
      expect(added.resolvedContradictions).toEqual([]);
    }
  });

  /** Every record renamed, and an unrelated event dated between the others. */
  const unrelated: Edit = (story) => ({
    ...story,
    timeline: {
      ...story.timeline,
      events: [
        ...story.timeline.events.map((e) => ({ ...e, label: `The ${e.id}` })),
        { id: "new", label: "New", summary: "" },
      ],
      positions: [
        ...story.timeline.positions,
        {
          event: "new",
          frame: "world",
          start: 5,
          end: 5,
          precision: null,
          authority: ASSERTED,
        },
      ],
    },
    actors: story.actors.map((a) => ({ ...a, name: `Old ${a.name}` })),
    scenes: story.scenes.map((s) => ({ ...s, title: `The ${s.title}` })),
    facts: story.facts.map((f) => ({ ...f, text: `${f.text}!` })),
  });

  test.each(
    KINDS,
  )("%s: an unrelated edit changes neither", (_name, first, second) => {
    const both = second(first(sound));
    const { addedContradictions, resolvedContradictions } = evaluateStoryDiff(
      both,
      unrelated(both),
    );
    expect([addedContradictions, resolvedContradictions]).toEqual([[], []]);
  });

  const compared = (before: Story, after: Story) => {
    const found = evaluateStoryDiff(before, after);
    return [
      found.addedContradictions.length,
      found.resolvedContradictions.length,
    ];
  };

  test("an order that holds isn't drawn into a clash around it", () => {
    const clash = order("1", "h", "before", "a")(sound);
    expect(compared(clash, order("2", "c", "before", "d")(clash))).toEqual([
      0, 0,
    ]);
    // One that doesn't hold is found there all the same.
    expect(compared(clash, order("2", "d", "before", "c")(clash))).toEqual([
      1, 0,
    ]);
  });

  test("two clashes over the same years are listed as one, gone when both are", () => {
    const [ca, db] = [
      order("1", "c", "before", "a"),
      order("2", "d", "before", "b"),
    ];
    const both = db(ca(sound));
    expect(said(both)).toHaveLength(1);
    expect(compared(both, ca(sound))).toEqual([0, 0]);
    expect(compared(ca(sound), both)).toEqual([1, 0]);
    expect(compared(both, sound)).toEqual([0, 1]);
  });

  test("a date moved within the same clash is the same clash", () => {
    const clash = order("1", "b", "before", "a")(sound);
    const moved = time((t) => ({
      positions: t.positions.map((p) =>
        p.event === "b" ? { ...p, start: 15, end: 15 } : p,
      ),
    }))(clash);
    expect(compared(clash, moved)).toEqual([0, 0]);
  });

  test("one clash traded for another of the same events is both", () => {
    const [was, now] = [
      causes(["a", "b"], ["b", "a"]),
      causes(["a", "c"], ["c", "a"]),
    ];
    const undated = time(() => ({ positions: [] }))(sound);
    expect(compared(was(undated), now(undated))).toEqual([1, 1]);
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
