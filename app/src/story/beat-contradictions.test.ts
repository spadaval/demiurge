import { describe, expect, test } from "bun:test";
import { contradictionKind, contradictionRefs } from "../app/inspector-model";
import { ninefoldStory } from "../demo/ninefold-story";
import { compareEvents, compileChronology } from "../time/chronology";
import { storyContradictions } from "./contradictions";
import { lighthouse } from "./fixtures/lighthouse";
import { contradictionsQuery } from "./queries";
import { formatRef } from "./refs";
import { renderStory } from "./render";
import { type Beat, newStory, type Ref, type Scene, type Story } from "./story";

const secret: Ref = { kind: "fact", id: "secret" };
const lamp: Ref = { kind: "object", id: "lamp" };
const event = (id: string): Ref => ({ kind: "event", id });

const scene = (id: string, more: Partial<Scene> = {}): Scene => ({
  id,
  title: id,
  summary: "",
  actors: [],
  depicts: [],
  pressures: [],
  reveals: [],
  implies: [],
  withholds: [],
  plants: [],
  paysOff: [],
  ...more,
});

/** Scenes `first`, `s` and `after`, with these beats in `s` in this order. */
function story(
  beats: Record<string, Partial<Beat>>,
  scenes: Record<string, Partial<Scene>> = {},
  more: Partial<Story> = {},
): Story {
  const base = newStory("");
  return {
    ...base,
    facts: [{ id: "secret", text: "Mara put the lamp out", about: [] }],
    actors: [{ id: "mara", name: "Mara", kind: "person", notes: "" }],
    objects: [{ id: "lamp", name: "The lamp", notes: "" }],
    timeline: {
      ...base.timeline,
      events: ["dusk", "storm", "wreck", "loose"].map((id) => ({
        id,
        label: id,
        summary: "",
      })),
      positions: ["dusk", "storm", "wreck"].map((id, start) => ({
        event: id,
        frame: "world",
        start,
        end: start,
        precision: null,
        authority: { level: "asserted" as const },
      })),
    },
    scenes: ["first", "s", "after"].map((id) =>
      scene(id, {
        ...(id === "s" ? { beats: Object.keys(beats) } : {}),
        ...scenes[id],
      }),
    ),
    beats: Object.entries(beats).map(([id, b]) => ({
      id,
      sceneId: "s",
      name: id,
      summary: "",
      purpose: "",
      ...b,
    })),
    ...more,
  };
}

const found = (s: Story) =>
  storyContradictions(s).map((c) =>
    c.source === "beat"
      ? `${c.kind} ${formatRef(c.beat)} ${formatRef(c.ref)} ${formatRef(c.other)}`
      : c.source === "reliesOn"
        ? `unmet ${formatRef(c.at)} ${formatRef(c.ref)}`
        : c.source,
  );

describe("beats out of their order in story time", () => {
  const back = { depicts: ["dusk"] };

  test("a beat that shows an event before an earlier beat's is reported", () => {
    expect(found(story({ a: { depicts: ["storm"] }, b: back }))).toEqual([
      "out_of_order beat:s/b event:dusk beat:s/a",
    ]);
    // Past a beat between them that shows nothing, or an event of no known time.
    expect(
      found(
        story({
          a: { depicts: ["storm"] },
          b: {},
          c: { depicts: ["loose"] },
          d: back,
        }),
      ),
    ).toEqual(["out_of_order beat:s/d event:dusk beat:s/a"]);
  });

  test("an order that only constraints give counts too", () => {
    const s = story({ a: { depicts: ["storm"] }, b: { depicts: ["loose"] } });
    expect(found(s)).toEqual([]);
    const after = {
      ...s,
      timeline: {
        ...s.timeline,
        constraints: [
          {
            id: "c",
            a: "loose",
            relation: "before" as const,
            b: "dusk",
            duration: null,
            authority: { level: "asserted" as const },
          },
        ],
      },
    };
    expect(found(after)).toEqual([
      "out_of_order beat:s/b event:loose beat:s/a",
    ]);
  });

  test("a point known to come later is never taken for an earlier one", () => {
    const s = story({});
    const order = compileChronology(s.timeline, []);
    const at = (id: string, end: "start" | "end") => order.point(id, end) ?? -1;
    const events = s.timeline.events.map(({ id }) => id);
    for (const a of events)
      for (const b of events)
        if (order.notBefore(at(a, "end"), at(b, "start")))
          expect(compareEvents(order, a, b)).not.toBe("before");
    expect(order.notBefore(at("dusk", "end"), at("wreck", "start"))).toBe(
      false,
    );
    expect(order.notBefore(at("wreck", "end"), at("dusk", "start"))).toBe(true);
  });

  test("a flashback, the same event again and beats in order are not", () => {
    for (const beats of [
      { a: { depicts: ["storm"] }, b: { ...back, flashback: true } },
      { a: { ...back, flashback: true }, b: { depicts: ["storm"] } },
      { a: { depicts: ["storm"] }, b: { depicts: ["storm"] } },
      { a: back, b: { depicts: ["storm"] }, c: { depicts: ["wreck"] } },
      // The second falls within what the first shows.
      { a: { depicts: ["dusk", "wreck"] }, b: { depicts: ["storm"] } },
      { a: { depicts: ["storm"] }, b: { depicts: ["loose"] } },
    ])
      expect(found(story(beats))).toEqual([]);
  });
});

describe("a set-up that comes after its use", () => {
  test("a payoff or a reliance before the beat that plants or reveals it", () => {
    expect(
      found(story({ a: { paysOff: [lamp] }, b: { plants: [lamp] } })),
    ).toEqual(["set_up_late beat:s/a object:lamp beat:s/b"]);
    expect(
      found(story({ a: { reliesOn: [secret] }, b: { reveals: [secret] } })),
    ).toEqual(["set_up_late beat:s/a fact:secret beat:s/b"]);
  });

  test("someone in the scene knowing it, or being it, doesn't make it in time", () => {
    const knowledge = [
      { id: "k", actor: "mara", how: "knows" as const, what: secret },
    ];
    const there = { actors: ["mara"], depicts: ["storm"] };
    const relies = { reliesOn: [secret] };
    const late = { a: relies, b: { reveals: [secret] } };
    expect(found(story(late, { s: there }, { knowledge }))).toEqual([
      "set_up_late beat:s/a fact:secret beat:s/b",
    ]);
    // With no later beat to tell it, her knowing it is enough.
    expect(found(story({ a: relies }, { s: there }, { knowledge }))).toEqual(
      [],
    );
    // An earlier scene or beat told the reader already.
    expect(
      found(
        story(late, { first: { reveals: [secret] }, s: there }, { knowledge }),
      ),
    ).toEqual([]);
    expect(
      found(
        story(
          { zero: { implies: [secret] }, ...late },
          { s: there },
          { knowledge },
        ),
      ),
    ).toEqual([]);
    // What has happened by then, but that a later beat is the first to tell.
    const storm = event("storm");
    expect(
      found(
        story({
          a: { depicts: ["wreck"], reliesOn: [storm] },
          b: { reveals: [storm] },
        }),
      ),
    ).toEqual(["set_up_late beat:s/a event:storm beat:s/b"]);
    // Someone in the scene's cast whom a later beat introduces.
    const mara: Ref = { kind: "actor", id: "mara" };
    const who = { s: { actors: ["mara"] } };
    expect(
      found(story({ a: { reliesOn: [mara] }, b: { reveals: [mara] } }, who)),
    ).toEqual(["set_up_late beat:s/a actor:mara beat:s/b"]);
    expect(found(story({ a: { reliesOn: [mara] } }, who))).toEqual([]);
  });

  test("is not reported when told before, by the same beat, or never planted", () => {
    for (const [beats, scenes] of [
      [{ a: { plants: [lamp] }, b: { paysOff: [lamp] } }, {}],
      [{ a: { plants: [lamp], paysOff: [lamp] }, b: { plants: [lamp] } }, {}],
      [
        { a: { paysOff: [lamp] }, b: { plants: [lamp] } },
        { first: { plants: [lamp] } },
      ],
      [{ a: { paysOff: [lamp] } }, {}],
    ] as const)
      expect(
        found(
          story(
            beats as unknown as Record<string, Partial<Beat>>,
            scenes as unknown as Record<string, Partial<Scene>>,
          ),
        ),
      ).toEqual([]);
  });
});

describe("what a scene or beat relies on", () => {
  const relies = { reliesOn: [secret] };

  test("is reported when nothing before it establishes it", () => {
    expect(found(story({}, { s: relies }))).toEqual([
      "unmet scene:s fact:secret",
    ]);
    expect(found(story({ a: relies }))).toEqual(["unmet beat:s/a fact:secret"]);
    expect(
      found(story({}, { s: relies, after: { reveals: [secret] } })),
    ).toEqual(["unmet scene:s fact:secret"]);
    expect(
      found(
        story({}, { s: { depicts: ["dusk"], reliesOn: [event("wreck")] } }),
      ),
    ).toEqual(["unmet scene:s event:wreck"]);
  });

  test("is met by what an earlier scene or beat told", () => {
    expect(
      found(story({}, { first: { reveals: [secret] }, s: relies })),
    ).toEqual([]);
    expect(found(story({ a: { reveals: [secret] }, b: relies }))).toEqual([]);
    // Only a beat told it, two scenes before.
    expect(
      found(story({ a: { implies: [secret] } }, { after: relies })),
    ).toEqual([]);
    // Someone's knowledge of it tells it too.
    const knowledge = [
      { id: "k", actor: "mara", how: "knows" as const, what: secret },
    ];
    expect(
      found(
        story(
          {},
          {
            first: { reveals: [{ kind: "knowledge", id: "k" }] },
            s: relies,
          },
          { knowledge },
        ),
      ),
    ).toEqual([]);
  });

  test("is met by what holds as it opens in story time", () => {
    // The storm is over by the wreck, though no scene showed it.
    const wreck = { depicts: ["wreck"], reliesOn: [event("storm")] };
    expect(found(story({}, { s: wreck }))).toEqual([]);
    expect(found(story({ a: wreck }))).toEqual([]);
    const knows = (since: string): Partial<Story> => ({
      knowledge: [
        { id: "k", actor: "mara", how: "knows", what: secret, since },
      ],
    });
    const there = { ...relies, actors: ["mara"], depicts: ["storm"] };
    expect(found(story({}, { s: there }, knows("dusk")))).toEqual([]);
    expect(found(story({}, { s: there }, knows("wreck")))).toEqual([
      "unmet scene:s fact:secret",
    ]);
  });
});

test("beats that link nothing raise nothing", () => {
  const plain = story({
    a: { summary: "Dusk after the storm", learns: "Mara lied" },
    b: { summary: "Before the storm", holdsBack: "The lamp" },
  });
  expect(found(plain)).toEqual([]);
  for (const s of [lighthouse, ninefoldStory()]) {
    expect(found(s)).not.toContain("beat");
    const first = s.scenes[0]?.id ?? "";
    const beats = ["a", "b"].map((id) => ({
      id,
      sceneId: first,
      name: id,
      summary: "The wreck",
      purpose: "",
    }));
    expect(storyContradictions({ ...s, beats })).toEqual(
      storyContradictions(s),
    );
  }
});

test("each is named, linked and printed wherever contradictions are", () => {
  const s = story(
    {
      a: { depicts: ["storm"], paysOff: [lamp] },
      b: { depicts: ["dusk"], plants: [lamp] },
    },
    { after: { reliesOn: [secret] } },
  );
  const all = storyContradictions(s);
  expect(all.map(contradictionKind)).toEqual([
    "Set up too late",
    "Beat out of order",
    "Relies on something not established",
  ]);
  expect(all.map((c) => contradictionRefs(s, c).map(formatRef))).toEqual([
    ["beat:s/a", "beat:s/b", "object:lamp"],
    ["beat:s/b", "beat:s/a", "event:dusk"],
    ["scene:after", "fact:secret"],
  ]);
  expect(contradictionsQuery(s).lines).toEqual([
    '- In "s", the beat "a" pays off "The lamp" before the beat "b" plants it. [beat:s/a]',
    `- In "s", the beat "b" shows "dusk", which happens before "storm", shown earlier in the scene. It isn't marked as a flashback. [beat:s/b]`,
    `- "after" relies on "Mara put the lamp out", which nothing before it tells and which isn't known to hold as it opens. [scene:after]`,
  ]);
  const printed = renderStory(s);
  for (const { message } of all) expect(printed).toContain(message);
});
