/** Events that are part of others, and the world's eras, across the bible. */
import { describe, expect, test } from "bun:test";
import {
  contradictionKind,
  contradictionRefs,
  momentInYear,
  worldPosition,
} from "../app/inspector-model";
import { compareEvents, compileChronology } from "../time/chronology";
import { applyStoryCommand, type StoryCommand } from "./commands";
import { storyContradictions } from "./contradictions";
import type { Era } from "./eras";
import { showQuery } from "./queries";
import { readLines } from "./reading";
import { renderStory } from "./render";
import { STORY_RECORD_KINDS, storyFromRecords, storyToRecords } from "./store";
import {
  newStory,
  parseStory,
  type Story,
  serializeStory,
  storyFromJson,
} from "./story";
import { whatThisTouches } from "./touches";
import { activeStory } from "./trash";

const run = (story: Story, ...commands: StoryCommand[]): Story =>
  commands.reduce(
    (now, command) => applyStoryCommand(now, command)._unsafeUnwrap().story,
    story,
  );
const event = (id: string): StoryCommand => ({
  type: "addEvent",
  id,
  label: `The ${id}`,
  summary: "",
});
const nest = (id: string, parentEventId: string | null): StoryCommand => ({
  type: "setEventParent",
  event: id,
  parentEventId,
});
const at = (id: string, start: number): StoryCommand => ({
  type: "setPosition",
  event: id,
  frame: "world",
  position: { start, end: start + 1 },
});
const parents = (story: Story) =>
  Object.fromEntries(
    story.timeline.events.flatMap(({ id, parentEventId }) =>
      parentEventId === undefined ? [] : [[id, parentEventId]],
    ),
  );
const ERAS: Era[] = [
  {
    id: "bt",
    label: "BT",
    name: "Before Tide",
    direction: "backward",
    epoch: 0,
  },
  { id: "at", label: "AT", name: "After Tide", direction: "forward", epoch: 0 },
];

const war = run(
  newStory("A long war."),
  event("war"),
  event("siege"),
  event("breach"),
  event("peace"),
  nest("siege", "war"),
  nest("breach", "siege"),
);
/** As sync can leave it: each part of the other, and one whose whole is gone. */
const looped: Story = {
  ...war,
  timeline: {
    ...war.timeline,
    events: [
      { id: "a", label: "The a", summary: "", parentEventId: "b" },
      { id: "b", label: "The b", summary: "", parentEventId: "a" },
      { id: "c", label: "The c", summary: "", parentEventId: "gone" },
    ],
  },
};

describe("an event inside another", () => {
  test("is refused inside itself, its parts, or nothing that is there", () => {
    const refusal = (id: string, parent: string) =>
      applyStoryCommand(war, nest(id, parent))._unsafeUnwrapErr();
    expect(refusal("war", "war").kind).toBe("invalid_command");
    expect(refusal("war", "breach").message).toBe(
      "event war can't be part of event breach, which is part of it",
    );
    expect(refusal("war", "nowhere").kind).toBe("unknown_id");
    expect(refusal("nowhere", "war").kind).toBe("unknown_id");
    expect(parents(run(war, nest("breach", "peace")))).toEqual({
      siege: "war",
      breach: "peace",
    });
  });

  test("keeps no field once it is part of nothing", () => {
    const out = run(war, nest("siege", null));
    expect(
      out.timeline.events.filter((e) => "parentEventId" in e).map((e) => e.id),
    ).toEqual(["breach"]);
  });

  test("moves up when what it was part of is removed", () => {
    expect(parents(run(war, { type: "removeEvent", id: "siege" }))).toEqual({
      breach: "war",
    });
    const rootless = run(war, { type: "removeEvent", id: "war" });
    expect(parents(rootless)).toEqual({ breach: "siege" });
    expect(serializeStory(rootless)).not.toContain('"war"');
  });

  test("keeps a contradiction it makes, and says so", () => {
    const placed = run(war, at("war", 10), at("peace", 50));
    const change = applyStoryCommand(
      placed,
      nest("peace", "war"),
    )._unsafeUnwrap();
    expect(change.problems.map(({ kind }) => kind)).toEqual(["contradiction"]);
    expect(parents(change.story).peace).toBe("war");
  });

  test("is said where the event is", () => {
    const { lines } = showQuery(
      war,
      { kind: "event", id: "siege" },
      { prose: [], proseLine: () => "", locate: () => "" },
    )._unsafeUnwrap();
    expect(lines).toContain('part of: event:war ("The war")');
    expect(lines).toContain('parts: event:breach ("The breach")');
    const read = readLines(war, { kind: "event", id: "siege" });
    expect(read).toContain('parent: event:war ("The war")');
    expect(renderStory(war, ["events"])).toContain(
      "**The breach** [part of The siege]",
    );
    const touched = whatThisTouches(war, {
      kind: "event",
      id: "siege",
    })._unsafeUnwrap();
    expect(
      JSON.stringify(touched.direct).match(
        /the event it is part of|a part of it/g,
      ),
    ).toHaveLength(2);
  });

  test("and a during that says the same is not said again", () => {
    const twice = run(
      war,
      { type: "constrain", id: "x", a: "siege", relation: "during", b: "war" },
      {
        type: "constrain",
        id: "y",
        a: "siege",
        relation: "during",
        b: "peace",
      },
    );
    expect(renderStory(twice, ["events"])).toContain(
      "**The siege** [part of The war; during The peace]",
    );
  });

  test("goes through Trash as it is", () => {
    const gone = run(
      war,
      { type: "setEraConfig", eras: ERAS },
      {
        type: "addActor",
        id: "mara",
        name: "Mara",
        kind: "person",
        notes: "",
      },
      { type: "removeActor", id: "mara" },
    );
    const active = activeStory(gone);
    expect(active.actors).toEqual([]);
    expect(active.eraConfig).toEqual({ eras: ERAS });
    expect(parents(active)).toEqual(parents(war));
  });
});

describe("a loop or a missing whole that sync left", () => {
  test("opens, from records in any order and from a file", () => {
    const records = storyToRecords(looped)._unsafeUnwrap();
    for (const given of [records, [...records].reverse()]) {
      const story = storyFromRecords(given)._unsafeUnwrap();
      expect(parents(story)).toEqual({ a: "b", b: "a", c: "gone" });
      const found = storyContradictions(story);
      expect(found.map(({ message }) => message)).toEqual([
        'Events are recorded as part of each other, in a circle: "The b" is part of "The a" is part of "The b". "The b" counts as part of nothing until you change what it is part of',
      ]);
      expect(found.map(contradictionKind)).toEqual([
        "Events inside each other",
      ]);
      expect(found.flatMap((c) => contradictionRefs(story, c))).toEqual([
        { kind: "event", id: "b" },
        { kind: "event", id: "a" },
      ]);
    }
    expect(
      storyFromJson(JSON.parse(JSON.stringify(looped)))._unsafeUnwrap().timeline
        .events,
    ).toEqual(looped.timeline.events);
    expect(parseStory(serializeStory(looped)).isOk()).toBe(true);
  });

  test("takes edits, and is settled by one", () => {
    const edited = applyStoryCommand(looped, {
      type: "describeEvent",
      id: "a",
      summary: "It goes on.",
    })._unsafeUnwrap();
    expect(edited.problems).toEqual([]);
    expect(parents(edited.story)).toEqual({ a: "b", b: "a", c: "gone" });
    const settled = run(looped, nest("b", null));
    expect(storyContradictions(settled)).toEqual([]);
    expect(
      compareEvents(compileChronology(settled.timeline, []), "a", "b"),
    ).toBe("concurrent");
    expect(parents(run(looped, { type: "removeEvent", id: "b" }))).toEqual({
      c: "gone",
    });
  });
});

describe("the world's eras", () => {
  const dated = run(war, at("war", -14), at("peace", 12), {
    type: "setEraConfig",
    eras: ERAS,
  });

  test("are one record, which a world without them doesn't have", () => {
    const kinds = (story: Story) =>
      storyToRecords(story)
        ._unsafeUnwrap()
        .filter(({ kind }) => kind === "eraConfig");
    expect(STORY_RECORD_KINDS).toContain("eraConfig");
    expect(kinds(war)).toEqual([]);
    expect(kinds(dated)).toEqual([
      { id: "eraConfig", kind: "eraConfig", data: { eras: ERAS } } as never,
    ]);
    const none = run(dated, { type: "setEraConfig", eras: [] });
    expect("eraConfig" in none).toBe(false);
    expect(kinds(none)).toEqual([]);
    const again = storyFromRecords(
      storyToRecords(dated)._unsafeUnwrap(),
    )._unsafeUnwrap();
    expect(serializeStory(again)).toBe(serializeStory(dated));
  });

  test("move no event: only how its time is said changes", () => {
    const plain = run(dated, { type: "setEraConfig", eras: [] });
    expect(dated.timeline).toEqual(plain.timeline);
    expect(renderStory(plain, ["events"])).toContain("**The war** (year -14)");
    expect(renderStory(dated, ["events"])).toContain("**The war** (14 BT)");
    expect(renderStory(dated, ["events"])).toContain("**The peace** (12 AT)");
    expect(renderStory(dated, ["eras"])).toContain(
      "- BT, Before Tide: counts back from year 0",
    );
    expect(renderStory(plain)).not.toContain("Eras");
    expect(readLines(dated, { kind: "world" })).toContain(
      "era: AT, After Tide: counts on from year 0, so 1 AT is year 1",
    );
  });

  test("don't change a row whose margin has the plain year", () => {
    const position = worldPosition(dated, "war");
    expect(position && momentInYear(dated, position)).toBeNull();
  });

  test("apply only where the clock counts years", () => {
    const days: Story = {
      ...dated,
      timeline: { ...dated.timeline, worldUnit: "day" },
    };
    expect(renderStory(days, ["events"])).toContain("(day 12 to 13)");
    expect(renderStory(days)).not.toContain("Before Tide");
  });

  test("are refused when they can't be read, and open whatever they say", () => {
    const refusal = (eras: Era[]) =>
      applyStoryCommand(war, {
        type: "setEraConfig",
        eras,
      })._unsafeUnwrapErr().message;
    const [bt, after] = ERAS as [Era, Era];
    expect(refusal([bt, { ...after, label: "bt" }])).toBe(
      'two eras are called "bt"',
    );
    const load = (eraConfig: unknown) =>
      storyFromJson(JSON.parse(JSON.stringify({ ...war, eraConfig })));
    // What a later build may allow, or two edits that crossed.
    expect(load({ eras: [bt, { ...after, label: "BT" }] }).isOk()).toBe(true);
    for (const [bad, message] of [
      [
        { eras: [{ ...bt, direction: "sideways" }] },
        "direction must be one of",
      ],
      [{ eras: [{ ...bt, epoch: "0" }] }, "epoch must be a number"],
      [{ eras: [bt, bt] }, "duplicate id bt"],
      [{ eras: [], more: 1 }, "eraConfig.more is not a known field"],
    ] as const)
      expect(load(bad)._unsafeUnwrapErr().message).toContain(message);
  });
});

test("a world that uses neither stores what it did before", () => {
  const plain = run(newStory("Still."), event("e"), event("f"), at("e", 3));
  const stored = JSON.stringify(storyToRecords(plain)._unsafeUnwrap());
  const file = serializeStory(plain);
  for (const word of ["eraConfig", "parentEventId", "eras"])
    expect([stored.includes(word), file.includes(word)]).toEqual([
      false,
      false,
    ]);
});
