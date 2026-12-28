import { describe, expect, test } from "bun:test";
import { compareEvents, compileChronology } from "./chronology";
import {
  applyTimelineCommand,
  applyTimelineCommandKeepingProblems,
  type TimelineCommand,
  timelineProblems,
} from "./commands";
import { eventWithin, resolveEventHierarchy, withoutEvent } from "./hierarchy";
import {
  emptyTimeline,
  parseTimeline,
  type TimeEvent,
  type Timeline,
  WORLD_FRAME,
} from "./timeline";

/** `b<a`: b is part of a. */
const events = (text: string): TimeEvent[] =>
  text.split(" ").map((each) => {
    const [id = "", parent] = each.split("<");
    return {
      id,
      label: id,
      summary: "",
      ...(parent === undefined ? {} : { parentEventId: parent }),
    };
  });
const nested = (list: readonly TimeEvent[]) =>
  Object.fromEntries(resolveEventHierarchy(list).parents);

const timeline = (text: string): Timeline => ({
  ...emptyTimeline,
  events: events(text),
});
const run = (start: Timeline, ...commands: TimelineCommand[]) =>
  commands.reduce(
    (now, command) => applyTimelineCommand(now, command, [])._unsafeUnwrap(),
    start,
  );
const at = (event: string, start: number, end: number): TimelineCommand => ({
  type: "setPosition",
  event,
  frame: WORLD_FRAME,
  position: { start, end },
});

describe("which event is part of which", () => {
  test("reads parents as stored where they make sense", () => {
    const { parents, children, problems } = resolveEventHierarchy(
      events("beat<day day<war war other<war"),
    );
    expect([...parents]).toEqual([
      ["beat", "day"],
      ["day", "war"],
      ["other", "war"],
    ]);
    expect(children.get("war")).toEqual(["day", "other"]);
    expect(problems).toEqual([]);
  });

  test("a parent that isn't there counts as none, and is no problem", () => {
    const { parents, problems } = resolveEventHierarchy(
      events("a<gone b<a c<scene:s"),
    );
    expect(Object.fromEntries(parents)).toEqual({ b: "a" });
    expect(problems).toEqual([]);
  });

  test("a loop is cut at its largest ID, in whatever order it is stored", () => {
    const orders = ["a<b b<a", "b<a a<b", "a<b b<a tail<b", "tail<b b<a a<b"];
    for (const order of orders) {
      const { parents, problems } = resolveEventHierarchy(events(order));
      expect(parents.get("a")).toBe("b");
      expect(parents.has("b")).toBe(false);
      expect(problems).toMatchObject([
        { kind: "event_cycle", severed: "b", events: ["b", "a"] },
      ]);
    }
    expect(nested(events("tail<b b<a a<b"))).toEqual({ tail: "b", a: "b" });
  });

  test("the largest is by code unit, as every device compares it", () => {
    // A locale would put é and lower case elsewhere.
    expect(nested(events("Z<a a<Z"))).toEqual({ Z: "a" });
    expect(nested(events("é<z z<é"))).toEqual({ z: "é" });
    expect(nested(events("e10<e9 e9<e10"))).toEqual({ e10: "e9" });
  });

  test("cuts longer loops, several of them, and one of a single event", () => {
    const list = events("c<a a<b b<c z<z y<z q<p p<q in<b");
    const { parents, problems } = resolveEventHierarchy(list);
    expect(Object.fromEntries(parents)).toEqual({
      a: "b",
      b: "c",
      y: "z",
      p: "q",
      in: "b",
    });
    expect(problems.map((p) => p.kind === "event_cycle" && p.events)).toEqual([
      ["c", "a", "b"],
      ["q", "p"],
      ["z"],
    ]);
  });

  test("a deep chain is no trouble", () => {
    const list = Array.from({ length: 20_000 }, (_, i) => ({
      id: `e${i}`,
      label: "",
      summary: "",
      parentEventId: `e${(i + 1) % 20_000}`,
    }));
    const { parents, problems } = resolveEventHierarchy(list);
    expect(parents.size).toBe(19_999);
    expect(problems).toHaveLength(1);
    expect(eventWithin(list, "e0", "nowhere")).toBe(false);
  });

  test("an event is within itself and what holds it, loops included", () => {
    const list = events("beat<day day<war war a<b b<a");
    expect(eventWithin(list, "beat", "war")).toBe(true);
    expect(eventWithin(list, "war", "war")).toBe(true);
    expect(eventWithin(list, "war", "beat")).toBe(false);
    expect(eventWithin(list, "a", "war")).toBe(false);
  });

  test("what was in a removed event moves up, and nothing else moves", () => {
    const parents = (text: string, id: string) =>
      withoutEvent(events(text), id).map((e) => [e.id, e.parentEventId]);
    expect(parents("beat<day day<war war", "day")).toEqual([
      ["beat", "war"],
      ["war", undefined],
    ]);
    const roots = withoutEvent(events("beat<day day"), "day");
    expect(roots.map((e) => "parentEventId" in e)).toEqual([false]);
    // Its own parent is gone, so there is nowhere further up.
    expect(parents("a<b b<gone", "b")).toEqual([["a", undefined]]);
  });

  test("removing one event of a loop leaves the others as they counted", () => {
    const list = events("a<b b<c c<a in<a");
    const before = resolveEventHierarchy(list).parents;
    for (const gone of ["a", "b", "c"]) {
      const up = (id: string): string | undefined =>
        before.get(id) === gone ? before.get(gone) : before.get(id);
      const after = resolveEventHierarchy(withoutEvent(list, gone)).parents;
      for (const { id } of list)
        if (id !== gone)
          expect([gone, id, after.get(id)]).toEqual([gone, id, up(id)]);
    }
    expect(withoutEvent(events("a<b b<a"), "b")).toEqual(events("a"));
  });
});

describe("the timeline with events inside events", () => {
  test("keeps a parent through storage, and leaves none out", () => {
    const read = parseTimeline(
      JSON.parse(JSON.stringify(timeline("day<war war"))),
    )._unsafeUnwrap();
    expect(read.events).toEqual(events("day<war war"));
    expect("parentEventId" in (read.events[1] ?? {})).toBe(false);
    expect(
      parseTimeline({
        ...timeline("a"),
        events: [{ id: "a", label: "a", summary: "", parentEventId: null }],
      })._unsafeUnwrapErr(),
    ).toBe("events[0].parentEventId must be an event ID");
  });

  test("an event happens during what it is part of, at any depth", () => {
    const story = run(timeline("beat<day day<war war peace"), {
      type: "constrain",
      id: "c",
      a: "war",
      relation: "before",
      b: "peace",
    });
    const chronology = compileChronology(story, []);
    expect(compareEvents(chronology, "beat", "peace")).toBe("before");
    expect(compareEvents(chronology, "beat", "war")).toBe("concurrent");
    expect(chronology.problems).toEqual([]);
  });

  test("a part placed outside the whole is a contradiction that names both", () => {
    const placed = run(
      timeline("day war"),
      at("war", 10, 20),
      at("day", 30, 31),
    );
    const nest: TimelineCommand = {
      type: "setEventParent",
      event: "day",
      parentEventId: "war",
    };
    expect(
      applyTimelineCommand(placed, nest, [])._unsafeUnwrapErr(),
    ).toMatchObject({ kind: "contradiction", events: ["day", "war"] });
    const kept = applyTimelineCommandKeepingProblems(placed, nest, []);
    const { problems } = kept._unsafeUnwrap();
    expect(problems).toHaveLength(1);
    expect(problems[0]?.message).toContain("day being part of war");
  });

  test("an overlap is still said with during, beside the tree", () => {
    const story = run(
      timeline("siege<war war winter thaw"),
      {
        type: "constrain",
        id: "overlap",
        a: "siege",
        relation: "during",
        b: "winter",
      },
      {
        type: "constrain",
        id: "c",
        a: "winter",
        relation: "before",
        b: "thaw",
      },
    );
    expect(story.constraints).toHaveLength(2);
    const chronology = compileChronology(story, []);
    expect(compareEvents(chronology, "siege", "thaw")).toBe("before");
    expect(compareEvents(chronology, "siege", "war")).toBe("concurrent");
    expect(compareEvents(chronology, "war", "thaw")).toBe("unordered");
  });

  test("a loop from sync orders by what is left of it, and blocks no edit", () => {
    const looped = timeline("a<b b<a c");
    const chronology = compileChronology(looped, []);
    expect(timelineProblems(chronology).map(({ kind }) => kind)).toEqual([
      "event_cycle",
    ]);
    expect(compareEvents(chronology, "a", "b")).toBe("concurrent");
    const ordered = run(looped, {
      type: "constrain",
      id: "x",
      a: "b",
      relation: "before",
      b: "c",
    });
    expect(compareEvents(compileChronology(ordered, []), "a", "c")).toBe(
      "before",
    );
    // The writer settles it by saying what either is part of.
    for (const event of ["a", "b"]) {
      const settled = run(looped, {
        type: "setEventParent",
        event,
        parentEventId: null,
      });
      expect(timelineProblems(compileChronology(settled, []))).toEqual([]);
    }
  });

  test("a command refuses a parent that isn't there, or is inside it", () => {
    const refusal = (event: string, parentEventId: string) =>
      applyTimelineCommand(
        timeline("beat<day day<war war"),
        { type: "setEventParent", event, parentEventId },
        [{ documentId: "s" } as never],
      )._unsafeUnwrapErr().message;
    expect(refusal("day", "gone")).toBe("event gone does not exist");
    expect(refusal("gone", "day")).toBe("event gone does not exist");
    expect(refusal("day", "scene:s")).toBe("event scene:s does not exist");
    expect(refusal("war", "war")).toBe("event war can't be part of itself");
    expect(refusal("war", "beat")).toBe(
      "event war can't be part of event beat, which is part of it",
    );
  });
});

test("a command says what it breaks where the same clock has a clash already", () => {
  const at = (event: string, start: number) => ({
    event,
    frame: "world",
    start,
    end: start,
    precision: null,
    authority: { level: "asserted" as const },
  });
  const ids = ["a", "b", "c", "d"];
  const order = (
    id: string,
    a: string,
    relation: "before" | "during",
    b: string,
  ) => ({ type: "constrain", id, a, relation, b }) as const;
  const problems = (timeline: Timeline, command: TimelineCommand) =>
    applyTimelineCommandKeepingProblems(timeline, command, [])._unsafeUnwrap();
  const dated: Timeline = {
    ...emptyTimeline,
    events: ids.map((id) => ({ id, label: id, summary: "" })),
    positions: ids.map((id, i) => at(id, i * 10)),
  };
  const clash = problems(dated, order("1", "b", "before", "a")).timeline;
  expect(
    problems(clash, order("2", "c", "during", "d")).problems,
  ).toMatchObject([{ kind: "contradiction", events: ["c", "d"] }]);
  // A sound order within the years of a clash adds nothing.
  const wide = problems(dated, order("1", "d", "before", "a")).timeline;
  expect(problems(wide, order("2", "b", "before", "c")).problems).toEqual([]);
});
