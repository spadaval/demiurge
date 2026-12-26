import { describe, expect, test } from "bun:test";
import { applyStoryCommand } from "~/story/commands";
import type { EraConfig } from "~/story/eras";
import { newStory, type Story } from "~/story/story";
import { type TimeRelation, WORLD_FRAME } from "~/time/timeline";
import {
  coordinate,
  eraSpan,
  eventRelations,
  moment,
  moveEvent,
  readWhen,
  relatable,
  siblingsOf,
  type TimelineNode,
  typedWhen,
  worldTimeline,
} from "./timeline-model";

const ERAS: EraConfig = {
  eras: [
    {
      id: "b",
      label: "BT",
      name: "Before Tide",
      direction: "backward",
      epoch: 0,
    },
    {
      id: "a",
      label: "AT",
      name: "After Tide",
      direction: "forward",
      epoch: 0,
    },
  ],
};

/**
 * `day<war@-12`: the day is part of the war and happens in year -12;
 * `war@-14..-10` lasts until the end of -11. Then what is set between them.
 */
function world(
  events: string,
  constraints = "",
  { eras, unit = "year" }: { eras?: EraConfig | undefined; unit?: string } = {
    eras: ERAS,
  },
): Story {
  const base = newStory("");
  const read = events.split(" ").map((each) => {
    const [name = "", when] = each.split("@");
    const [id = "", parentEventId] = name.split("<");
    const [start, end] = (when ?? "").split("..").map(Number);
    return { id, parentEventId, when, start: start ?? 0, end };
  });
  return {
    ...base,
    ...(eras ? { eraConfig: eras } : {}),
    timeline: {
      ...base.timeline,
      worldUnit: unit,
      events: read.map(({ id, parentEventId }) => ({
        id,
        label: id,
        summary: "",
        ...(parentEventId ? { parentEventId } : {}),
      })),
      positions: read
        .filter(({ when }) => when !== undefined)
        .map(({ id, start, end }) => ({
          event: id,
          frame: WORLD_FRAME,
          start,
          end: end ?? start + 1,
          precision: null,
          authority: { level: "asserted" },
        })),
      constraints: constraints
        .split(" ")
        .filter(Boolean)
        .map((each) => {
          const [a = "", relation = "before", b = "", gap] = each.split(":");
          return {
            id: each,
            a,
            relation: relation as TimeRelation,
            b,
            duration: gap ? { amount: Number(gap), frame: WORLD_FRAME } : null,
            authority: { level: "asserted" },
          };
        }),
    },
  };
}

const outline = ({ row, nested }: TimelineNode): string =>
  nested.length > 0
    ? `${row.event.id}(${nested.map(outline).join(" ")})`
    : row.event.id;
const spine = (story: Story) =>
  worldTimeline(story, []).spine.map(
    ({ key, items }) => `${key}: ${items.map(outline).join(" ")}`,
  );
const table = (story: Story) =>
  worldTimeline(story, [])
    .table()
    .map(
      ({ key, items }) =>
        `${key}: ${items.map(({ event }) => event.id).join(" ")}`,
    );
const position = (story: Story, id: string) => {
  const found = story.timeline.positions.find((p) => p.event === id);
  if (!found) throw new Error(`${id} has no date`);
  return found;
};

describe("the events by era", () => {
  test("each stands in its own date's era, and the undated last", () => {
    const story = world("letter lamps@3 war@-14..-10 kiln@-300");
    expect(spine(story)).toEqual([
      "era:b: kiln war",
      "era:a: lamps",
      "unplaced: letter",
    ]);
  });

  test("an undated event is unplaced though what is inside it has a date", () => {
    const story = world("war day<war@-12");
    expect(spine(story)).toEqual(["unplaced: war(day)"]);
    // The table lists each one by its own date.
    expect(table(story)).toEqual(["era:b: day", "unplaced: war"]);
  });

  test("with no eras there is one group of dates", () => {
    expect(spine(world("b@2 a@-2 c", "", {}))).toEqual([
      "outside: a b",
      "unplaced: c",
    ]);
  });

  test("a date no era counts stands outside them", () => {
    const eras = { eras: ERAS.eras.slice(1) };
    expect(spine(world("old@-5 new@5", "", { eras }))).toEqual([
      "outside: old",
      "era:a: new",
    ]);
  });

  test("the table has an event before what is inside it in the same year", () => {
    expect(table(world("a<z@5 z@5 b<a@5 c@6"))).toEqual(["era:a: z a b c"]);
  });

  test("events part of each other are each shown once", () => {
    const story = world("a<b b<a c<c d<gone");
    const { hierarchy } = worldTimeline(story, []);
    expect(spine(story)).toEqual(["unplaced: b(a) c d"]);
    expect(hierarchy.problems.map(({ kind }) => kind)).toEqual([
      "event_cycle",
      "event_cycle",
    ]);
  });

  test("a deep nest opens all the way down", () => {
    const deep = Array.from({ length: 300 }, (_, i) =>
      i === 0 ? "e0" : `e${i}<e${i - 1}`,
    ).join(" ");
    expect(spine(world(deep))[0]).toEndWith(`e299${")".repeat(299)}`);
  });
});

describe("dates in words", () => {
  const at = (when: string) => {
    const story = world(`x@${when}`);
    return coordinate(story, position(story, "x"));
  };
  test("a year, a span, and one across two eras", () => {
    expect(at("-312")).toBe("312 BT");
    expect(at("12")).toBe("12 AT");
    expect(at("-312..-304")).toBe("312 to 305 BT");
    expect(at("-3..5")).toBe("3 BT to 4 AT");
  });

  test("the span of an era's events", () => {
    const story = world("a@-300 b@-14..-10");
    const [group] = worldTimeline(story, []).table();
    expect(eraSpan(story, group?.items ?? [])).toBe("300 to 11 BT");
  });

  test("a clock that counts days has no eras", () => {
    const story = world("x@3", "", { eras: ERAS, unit: "day" });
    expect(coordinate(story, position(story, "x"))).toContain("3");
    expect(spine(story)).toEqual(["outside: x"]);
  });

  test("the writer's words for how exact it is are beside it", () => {
    const story = world("x@5");
    expect(
      moment(story, { ...position(story, "x"), precision: "spring" }),
    ).toContain("spring");
  });
});

describe("a date typed on a row", () => {
  const story = world("x@-312..-304 y@12");
  const typed = (start: string, era: string, end = "", precision = "") =>
    readWhen(story, { start, era, end, precision });

  test("is read in the era beside it", () => {
    expect(typed("312", "b")._unsafeUnwrap()).toEqual({
      start: -312,
      end: -311,
    });
    expect(typed("12", "a", "", " spring ")._unsafeUnwrap()).toEqual({
      start: 12,
      end: 13,
      precision: "spring",
    });
  });

  test("names its own era over the one beside it", () => {
    expect(typed("4 BT", "a", "4 AT")._unsafeUnwrap()).toEqual({
      start: -4,
      end: 5,
    });
  });

  test("comes back as it was typed", () => {
    for (const id of ["x", "y"]) {
      const { start, end } = position(story, id);
      const form = typedWhen(story, position(story, id));
      expect(readWhen(story, form)._unsafeUnwrap()).toEqual({ start, end });
    }
    expect(typedWhen(story, position(story, "x"))).toEqual({
      start: "312",
      era: "b",
      end: "305",
      precision: "",
    });
    expect(typedWhen(story, undefined, "a").era).toBe("a");
  });

  test("says which field is wrong", () => {
    expect(typed("soon", "b")._unsafeUnwrapErr().field).toBe("start");
    expect(typed("12", "a", "later")._unsafeUnwrapErr().field).toBe("end");
    expect(typed("12", "a", "3")._unsafeUnwrapErr()).toEqual({
      field: "end",
      message: "It would end before it starts",
    });
  });
});

describe("moving a row", () => {
  /** What a move changes, and the order and constraints it leaves. */
  function move(story: Story, event: string, beside: string, after = false) {
    let made = 0;
    const commands = moveEvent(
      story,
      event,
      { beside, after },
      () => `new${++made}`,
    )._unsafeUnwrap();
    const next = commands.reduce(
      (now, command) => applyStoryCommand(now, command)._unsafeUnwrap().story,
      story,
    );
    return {
      order: siblingsOf(next, event).join(" "),
      added: commands.flatMap((c) =>
        c.type === "constrain" ? `${c.a} ${c.relation} ${c.b}` : [],
      ),
      removed: commands.flatMap((c) =>
        c.type === "removeConstraint" ? c.id : [],
      ),
    };
  }

  test("only what it now stands between is said", () => {
    expect(move(world("a b c d e"), "e", "c")).toEqual({
      order: "a b e c d",
      added: ["b before e", "e before c"],
      removed: [],
    });
  });

  test("in a chain, only the links beside it change", () => {
    const chain = "a:before:b b:before:c c:before:d d:before:e";
    const moved = move(world("a b c d e", chain), "b", "d", true);
    expect(moved.order).toBe("a c d b e");
    expect(moved.removed.sort()).toEqual([
      "a:before:b",
      "b:before:c",
      "d:before:e",
    ]);
    expect(moved.added.sort()).toEqual([
      "a before c",
      "b before e",
      "d before b",
    ]);
  });

  test("to either end", () => {
    const chain = "a:before:b b:before:c";
    expect(move(world("a b c", chain), "c", "a").order).toBe("c a b");
    expect(move(world("a b c", chain), "a", "c", true).order).toBe("b c a");
  });

  test("every place in a list is where it is found", () => {
    for (const chain of [
      "",
      "b:before:d",
      "d:after:a c:before:e",
      "e:before:a",
    ]) {
      const story = world("a b c d e", chain);
      for (const event of "abcde")
        for (const beside of siblingsOf(story, event))
          for (const after of [false, true]) {
            if (beside === event) continue;
            const rest = siblingsOf(story, event).filter((id) => id !== event);
            rest.splice(rest.indexOf(beside) + Number(after), 0, event);
            expect(move(story, event, beside, after).order).toBe(
              rest.join(" "),
            );
          }
    }
  });

  test("put down where it was, it changes nothing", () => {
    expect(move(world("a b c"), "b", "a", true)).toMatchObject({
      added: [],
      removed: [],
    });
  });

  test("a date is never contradicted, and says so", () => {
    const story = world("a@1 b@5 c@9");
    const refused = moveEvent(
      story,
      "c",
      { beside: "a", after: false },
      () => "n",
    );
    expect(refused._unsafeUnwrapErr()).toMatch(/“c” is dated after “.”/);
  });

  test("within one year, order is said beside the dates", () => {
    const moved = move(world("a@5 b@5 c@9"), "b", "a");
    expect(moved.order).toBe("b a c");
    expect(moved.added).toEqual(["b before a"]);
  });

  test("a gap set between two others stays", () => {
    const moved = move(world("a b c", "a:before:b:3"), "c", "b");
    expect(moved.order).toBe("a c b");
    expect(moved.removed).toEqual([]);
  });

  test("events inside another move among themselves only", () => {
    const story = world("war x<war y<war z");
    expect(move(story, "y", "x").order).toBe("y x");
    expect(
      moveEvent(story, "y", { beside: "z", after: false }, () => "n").isErr(),
    ).toBe(true);
  });
});

describe("before and after", () => {
  test("read the same from either side", () => {
    const story = world("a b c", "a:before:b c:during:a");
    expect(eventRelations(story, "a")).toMatchObject([
      { relation: "before", other: "b" },
    ]);
    expect(eventRelations(story, "b")).toMatchObject([
      { relation: "after", other: "a" },
    ]);
    expect(eventRelations(story, "c")).toMatchObject([
      { relation: "during", other: "a" },
    ]);
  });

  test("an event isn't set by what it is part of or what is inside it", () => {
    expect(relatable(world("war day<war hour<day z"), "day")).toEqual(["z"]);
  });
});
