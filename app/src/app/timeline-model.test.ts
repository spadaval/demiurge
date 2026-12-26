import { describe, expect, test } from "bun:test";
import { applyStoryCommand } from "~/story/commands";
import type { EraConfig } from "~/story/eras";
import { newStory, type Story } from "~/story/story";
import { type TimeRelation, WORLD_FRAME } from "~/time/timeline";
import {
  coordinate,
  eraSpan,
  eventRelations,
  isReference,
  moment,
  moveEvent,
  openWhen,
  readWhen,
  refreshWhen,
  relatable,
  type SpineEntry,
  siblingsOf,
  type TypedWhen,
  typedWhen,
  whenShifted,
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

/** A reference is said as the way to its event: `war>day`. */
const outline = (entry: SpineEntry): string => {
  const { id } = entry.row.event;
  if (isReference(entry)) return [...entry.within, id].join(">");
  return entry.nested.length > 0
    ? `${id}(${entry.nested.map(outline).join(" ")})`
    : id;
};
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

  test("a dated event inside an undated one is found under its own era too", () => {
    const story = world("war day<war@-12");
    expect(spine(story)).toEqual(["era:b: war>day", "unplaced: war(day)"]);
    // The table lists each one by its own date.
    expect(table(story)).toEqual(["era:b: day", "unplaced: war"]);
  });

  test("so is one in a later era than what it is inside of, by its date", () => {
    const story = world("war@-2..5 truce<war@2 lamps@1 ferry@3");
    expect(spine(story)).toEqual([
      "era:b: war(truce)",
      "era:a: lamps war>truce ferry",
    ]);
    expect(table(story)).toEqual(["era:b: war", "era:a: lamps truce ferry"]);
  });

  test("the way to it is all it is inside of, and it stands for what is inside it", () => {
    expect(
      spine(
        world("age war<age day<war@-12 hour<day@-12 note<day after<hour@4"),
      ),
    ).toEqual([
      "era:b: age>war>day",
      "era:a: age>war>day>hour>after",
      "unplaced: age(war(day(hour(after) note)))",
    ]);
  });

  test("an undated event inside a dated one is found under Unplaced too", () => {
    const story = world("war@-14..-10 day<war");
    expect(spine(story)).toEqual(["era:b: war(day)", "unplaced: war>day"]);
    expect(table(story)).toEqual(["era:b: war", "unplaced: day"]);
    // It stands for what is inside it, and comes after the rows themselves.
    expect(
      spine(world("war@-14..-10 day<war hour<day dusk<hour@-12 letter")),
    ).toEqual(["era:b: war(day(hour(dusk)))", "unplaced: letter war>day"]);
    expect(siblingsOf(world("war@-14..-10 day<war letter"), "letter")).toEqual([
      "letter",
    ]);
  });

  test("one already under its own era has no second mention", () => {
    expect(
      spine(world("war@-14..-10 day<war@-12 gap<war@-13 lost<gap@-11")),
    ).toEqual(["era:b: war(gap(lost) day)"]);
    // Nor has an undated one inside another, whatever is between them.
    expect(spine(world("war day<war@-12 hour<day"))).toEqual([
      "era:b: war>day",
      "unplaced: war(day(hour))",
    ]);
    // With no eras, every date is in the one list.
    expect(spine(world("war day<war@-12 b@2", "", {}))).toEqual([
      "outside: war>day b",
      "unplaced: war(day)",
    ]);
  });

  test("a reference is not among the events a row moves between", () => {
    const story = world("war@-2..5 truce<war@2 lamps@1 ferry@3");
    expect(siblingsOf(story, "ferry")).toEqual(["lamps", "ferry"]);
  });

  test("a reference follows known chronology order against equal-date or unplaced roots", () => {
    // Equal-date dated group: lamps after truce puts the truce reference first; reverse puts lamps first.
    const afterTruce = world(
      "war@-14..6 truce<war@3 lamps@3 ferry@4",
      "lamps:after:truce",
    );
    expect(spine(afterTruce)).toEqual([
      "era:b: war(truce)",
      "era:a: war>truce lamps ferry",
    ]);
    expect(siblingsOf(afterTruce, "lamps")).toEqual(["lamps", "ferry"]);

    const beforeTruce = world(
      "war@-14..6 truce<war@3 lamps@3 ferry@4",
      "lamps:before:truce",
    );
    expect(spine(beforeTruce)).toEqual([
      "era:b: war(truce)",
      "era:a: lamps war>truce ferry",
    ]);
    expect(siblingsOf(beforeTruce, "lamps")).toEqual(["lamps", "ferry"]);

    // Unplaced group: day before letter puts war>day first; reverse puts letter first.
    const dayFirst = world(
      "war@-14..-10 day<war letter note",
      "day:before:letter",
    );
    expect(spine(dayFirst)).toEqual([
      "era:b: war(day)",
      "unplaced: war>day letter note",
    ]);
    expect(siblingsOf(dayFirst, "letter")).toEqual(["letter", "note"]);

    const letterFirst = world(
      "war@-14..-10 day<war letter note",
      "day:after:letter",
    );
    expect(spine(letterFirst)).toEqual([
      "era:b: war(day)",
      "unplaced: letter note war>day",
    ]);
    expect(siblingsOf(letterFirst, "letter")).toEqual(["letter", "note"]);

    const between = world(
      "war@-14..-10 day<war letter note",
      "day:after:letter day:before:note",
    );
    expect(spine(between)).toEqual([
      "era:b: war(day)",
      "unplaced: letter war>day note",
    ]);
    expect(siblingsOf(between, "letter")).toEqual(["letter", "note"]);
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

  const saved = (of: Story, when: { start: number; end: number }) => {
    const form = typedWhen(of, {
      ...when,
      event: "x",
      frame: WORLD_FRAME,
      precision: null,
      authority: { level: "asserted" },
    });
    return { form, read: readWhen(of, form)._unsafeUnwrap() };
  };

  test("a span that ends where no era counts is said in plain years", () => {
    const when = { start: -4, end: 3 };
    const both = world("x@-4..3");
    expect(saved(both, when).form).toMatchObject({
      start: "4",
      era: "b",
      end: "2 AT",
    });
    expect(saved(both, when).read).toEqual(when);
    // The forward era is removed.
    const eras = { eras: ERAS.eras.slice(0, 1) };
    const story = world("x@-4..3", "", { eras });
    expect(saved(story, when)).toEqual({
      form: { start: "-4", era: "", end: "2", precision: "" },
      read: when,
    });
    // Changing how exact it is changes nothing else.
    expect(
      readWhen(story, {
        ...saved(story, when).form,
        precision: "about",
      })._unsafeUnwrap(),
    ).toEqual({ ...when, precision: "about" });
  });

  test("every span opens and saves as it is, whatever the eras", () => {
    const [back, on] = ERAS.eras;
    if (!back || !on) throw new Error("two eras");
    const configs = [
      [back],
      [on],
      [back, on],
      [
        { ...back, epoch: -3 },
        { ...on, epoch: 2 },
      ],
      [{ ...back, epoch: 4 }, on],
      [],
    ];
    const times = [-6, -4, -3.5, -1, -0.25, 0, 0.5, 1, 2, 3.75, 5];
    for (const eras of configs) {
      const story = world("x", "", { eras: { eras } });
      for (const start of times)
        for (const end of times)
          if (end >= start)
            expect(saved(story, { start, end }).read).toEqual({ start, end });
    }
  });

  test("an era removed while the form is open is not read as plain years", () => {
    const { era, ...rest }: TypedWhen = saved(world("x@-4"), {
      start: -4,
      end: -3,
    }).form;
    const later = world("x@-4", "", { eras: { eras: ERAS.eras.slice(1) } });
    expect(readWhen(later, { ...rest, era })._unsafeUnwrapErr()).toMatchObject({
      field: "start",
    });
  });

  describe("in a form open while the eras change", () => {
    const eras = (change: Partial<EraConfig["eras"][number]>): EraConfig => ({
      eras: ERAS.eras.map((era) =>
        era.id === "a" ? { ...era, ...change } : era,
      ),
    });
    const before = world("x@3 y@-2..5");
    const x = position(before, "x");
    const open = (story: Story) => openWhen(story, x);
    const later = (change: Parameters<typeof eras>[0]) =>
      world("x@3 y@-2..5", "", { eras: eras(change) });

    test("a date nobody typed is said in the new years", () => {
      for (const change of [
        { epoch: 1 },
        { epoch: -4 },
        { epoch: 9, direction: "backward" },
        { label: "TT" },
      ] as const) {
        const story = later(change);
        for (const id of ["x", "y"]) {
          const at = position(before, id);
          const draft = { ...openWhen(before, at), precision: "about" };
          const now = refreshWhen(draft, openWhen(story, at));
          expect(whenShifted(story, now)).toBeUndefined();
          expect(readWhen(story, now)._unsafeUnwrap()).toEqual({
            start: at.start,
            end: at.end,
            precision: "about",
          });
        }
      }
      const story = later({ epoch: 1 });
      expect(refreshWhen(open(before), open(story)).start).toBe("2");
    });

    test("a date typed before stays, and what it has become is said", () => {
      const story = later({ epoch: 1 });
      const typed = (next: Partial<TypedWhen>) =>
        refreshWhen({ ...open(before), ...next }, open(story));
      expect(typed({ start: "5" }).start).toBe("5");
      expect(whenShifted(story, typed({ start: "5" }))).toEqual({
        field: "start",
        message:
          "The eras have changed: “5” was 5 in your calendar and is now 6. Set the date again if that is right",
      });
      // Its other field was typed in the old years with it.
      expect(typed({ end: "7" }).start).toBe("3");
      expect(whenShifted(story, typed({ end: "7" }))?.field).toBe("start");
      // In years or an era that didn't change, it is what it was.
      for (const same of [
        { start: "5", era: "" },
        { start: "4", era: "b" },
      ])
        expect(whenShifted(story, typed(same))).toBeUndefined();
      expect(
        whenShifted(later({ name: "After" }), typed({ start: "5" })),
      ).toBeUndefined();
    });

    test("an end alone can have shifted", () => {
      const story = later({ epoch: 1 });
      const draft = { ...open(before), start: "1", era: "b", end: "4 AT" };
      expect(whenShifted(story, draft)).toMatchObject({
        field: "end",
        message: expect.stringContaining(
          "“4 AT” was 4 in your calendar and is now 5",
        ),
      });
    });
  });

  test("a clock of days has the numbers its row says", () => {
    const days = world("x", "", { eras: ERAS, unit: "day" });
    const row = (when: { start: number; end: number }) =>
      coordinate(days, {
        ...when,
        event: "x",
        frame: WORLD_FRAME,
        precision: null,
        authority: { level: "asserted" },
      });
    for (const [when, said, start, end] of [
      [{ start: 3, end: 6 }, "day 3 to 6", "3", "6"],
      [{ start: 3, end: 4 }, "day 3 to 4", "3", "4"],
      [{ start: 3, end: 3.5 }, "day 3 to 3.5", "3", "3.5"],
      [{ start: 3, end: 3 }, "day 3", "3", ""],
      [{ start: -2.25, end: -2.25 }, "day -2.25", "-2.25", ""],
    ] as const) {
      expect(row(when)).toBe(said);
      expect(saved(days, when)).toEqual({
        form: { start, era: "", end, precision: "" },
        read: when,
      });
    }
    // A first date starts in no era, though the world has some set.
    expect(typedWhen(days, undefined, "a").era).toBe("");
    for (const start of ["", "soon", "3-07-02"])
      expect(
        readWhen(days, {
          start,
          era: "",
          end: "",
          precision: "",
        })._unsafeUnwrapErr(),
      ).toEqual({
        field: "start",
        message: `“${start}” is not a number of days`,
      });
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
      made,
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
      made: 2,
      order: "a b e c d",
      added: ["e after b", "e before c"],
      removed: [],
    });
  });

  test("past the end, nothing is said of the rows it passed", () => {
    const moved = {
      made: 1,
      order: "b c d e a",
      added: ["a after e"],
      removed: [],
    };
    expect(move(world("a b c d e"), "a", "e", true)).toEqual(moved);
    expect(
      move(world("a b c d e", "d:simultaneous:e"), "a", "e", true),
    ).toEqual(moved);
    expect(move(world("a b c d e"), "e", "a")).toEqual({
      made: 1,
      order: "e a b c d",
      added: ["e before a"],
      removed: [],
    });
  });

  test("a long list with two at once at its end asks for one ID", () => {
    const ids = Array.from({ length: 150 }, (_, i) => `e${1000 + i}`);
    const story = world(ids.join(" "), "e1148:simultaneous:e1149");
    expect(move(story, "e1000", "e1149", true)).toEqual({
      made: 1,
      order: [...ids.slice(1), "e1000"].join(" "),
      added: ["e1000 after e1149"],
      removed: [],
    });
  });

  test("a row taken a step at a time is found at each step", () => {
    let story = world("a b c d e");
    let made = 0;
    const take = (beside: string, after: boolean) => {
      const commands = moveEvent(
        story,
        "c",
        { beside, after },
        () => `new${++made}`,
      )._unsafeUnwrap();
      for (const command of commands)
        story = applyStoryCommand(story, command)._unsafeUnwrap().story;
      return siblingsOf(story, "c").join("");
    };
    expect(take("b", false)).toBe("acbde");
    expect(take("a", false)).toBe("cabde");
    expect(take("a", true)).toBe("acbde");
    expect(take("b", true)).toBe("abcde");
    expect(take("d", true)).toBe("abdce");
    expect(take("e", true)).toBe("abdec");
  });

  test("the order is the same however storage lists the links", () => {
    const links = "e:before:b a:after:d c:after:a";
    const order = siblingsOf(world("a b c d e", links), "a");
    for (const mixed of [
      "a:after:d c:after:a e:before:b",
      "c:after:a e:before:b a:after:d",
    ])
      expect(siblingsOf(world("a b c d e", mixed), "a")).toEqual(order);
  });

  test("a row that only stood by a link taken back goes to its own place", () => {
    // Holding it would say that e comes before b, which nobody did.
    expect(move(world("a b c d e", "e:before:a"), "a", "e")).toEqual({
      made: 1,
      order: "a b c d e",
      added: ["a before e"],
      removed: ["e:before:a"],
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
      "b after d",
      "b before e",
    ]);
  });

  test("to either end", () => {
    const chain = "a:before:b b:before:c";
    expect(move(world("a b c", chain), "c", "a").order).toBe("c a b");
    expect(move(world("a b c", chain), "a", "c", true).order).toBe("b c a");
  });

  test("every place is where it is found, or a rule between two rows apart holds", () => {
    for (const chain of ["", "b:before:d", "d:after:a c:before:e"]) {
      const story = world("a b c d e", chain);
      const rules = chain
        .split(" ")
        .map((each) => each.split(":"))
        .filter(([, relation]) => relation)
        .map(([a, relation, b]) => (relation === "after" ? [b, a] : [a, b]));
      const order = siblingsOf(story, "a");
      for (const event of order)
        for (const beside of order)
          for (const after of [false, true]) {
            if (beside === event) continue;
            const rest = order.filter((id) => id !== event);
            const index = rest.indexOf(beside) + Number(after);
            rest.splice(index, 0, event);
            const from = order.indexOf(event);
            const near = [
              order[from - 1],
              order[from + 1],
              rest[index - 1],
              rest[index + 1],
            ];
            let made = 0;
            const plan = moveEvent(
              story,
              event,
              { beside, after },
              () => `new${++made}`,
            );
            const broken = rules.filter(
              ([first = "", second = ""]) =>
                rest.indexOf(first) > rest.indexOf(second),
            );
            if (plan.isErr()) {
              expect(plan.error).toContain("Remove that to move it past");
            }
            // Refused only for a rule with a row it isn't beside.
            expect(plan.isErr()).toBe(
              broken.some((pair) =>
                pair.every((id) => id === event || !near.includes(id)),
              ),
            );
            if (plan.isErr()) continue;
            expect(move(story, event, beside, after).order).toBe(
              rest.join(" "),
            );
          }
    }
  });

  test("an order set with a row further off is kept, and named", () => {
    const refusal = (
      constraints: string,
      event: string,
      beside: string,
      after: boolean,
    ) =>
      moveEvent(
        world("a b c d e", constraints),
        event,
        { beside, after },
        () => {
          throw new Error("nothing is to be said");
        },
      )._unsafeUnwrapErr();
    for (const set of ["a:before:c", "c:after:a"]) {
      for (const beside of ["d", "e"])
        expect(refusal(set, "a", beside, true)).toBe(
          "“a” is set to happen before “c”. Remove that to move it past",
        );
      // As far as c nothing is in the way.
      expect(move(world("a b c d e", set), "a", "b", true)).toMatchObject({
        order: "b a c d e",
        removed: [],
      });
      // Put down right past c, it is the pair the move is about.
      expect(move(world("a b c d e", set), "a", "c", true)).toMatchObject({
        order: "b c a d e",
        removed: [set],
      });
    }
    for (const set of ["c:before:e", "e:after:c"])
      expect(refusal(set, "e", "a", false)).toBe(
        "“e” is set to happen after “c”. Remove that to move it past",
      );
    // Beside a link the move may take back, the other still holds.
    expect(refusal("a:before:b a:before:c", "a", "e", true)).toContain("“c”");
  });

  test("an order that follows from other events is kept, and named", () => {
    // a happens before c, by way of an event that isn't in the list.
    const story = world("a b c d war@-9 day<war", "a:before:day day:before:c");
    expect(
      moveEvent(
        story,
        "a",
        { beside: "d", after: true },
        () => "new",
      )._unsafeUnwrapErr(),
    ).toBe(
      "“a” comes before “c” because of how other events are set, so it can’t move past it",
    );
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

  test("a pair with a gap set on it is not turned round", () => {
    const refusal = (constraint: string, event: string, beside: string) =>
      moveEvent(
        world("a b c", constraint),
        event,
        { beside, after: event === "a" },
        () => {
          throw new Error("nothing is to be said");
        },
      )._unsafeUnwrapErr();
    for (const set of ["a:before:b:3", "b:after:a:3"]) {
      expect(refusal(set, "b", "a")).toBe(
        "“b” is set to happen 3 years after “a”. Remove that to move it past",
      );
      for (const past of ["b", "c"])
        expect(refusal(set, "a", past)).toBe(
          "“a” is set to happen 3 years before “b”. Remove that to move it past",
        );
      // Where the pair stays as it is, so does the gap.
      expect(move(world("a b c", set), "b", "c", true)).toMatchObject({
        order: "a c b",
        removed: [],
      });
    }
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
