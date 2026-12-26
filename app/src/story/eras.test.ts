import { describe, expect, test } from "bun:test";
import { describeWhen, parseWhen, type Span, writeWhen } from "./calendar";
import {
  describeEra,
  describeEraMoment,
  describeEraWhen,
  type Era,
  eraAt,
  eraProblem,
  parseEraWhen,
  writeEraWhen,
} from "./eras";

const BT: Era = {
  id: "bt",
  label: "BT",
  name: "Before Tide",
  direction: "backward",
  epoch: 0,
};
const AT: Era = {
  ...BT,
  id: "at",
  label: "AT",
  name: "After Tide",
  direction: "forward",
};
const TIDE = [BT, AT];
/** Three counts that follow each other, on a calendar of the world's own. */
const AGES: Era[] = [
  { ...BT, id: "old", label: "BF", name: "Before the Founding", epoch: 1200 },
  { ...AT, id: "first", label: "FA", name: "First Age", epoch: 1199 },
  {
    ...AT,
    id: "second",
    label: "2A",
    name: "Second Age",
    epoch: 1450,
    present: 88,
  },
];

const parsed = (text: string, eras: readonly Era[] = TIDE) =>
  parseEraWhen(text, eras)._unsafeUnwrap();
const refused = (text: string, eras: readonly Era[] = TIDE) =>
  parseEraWhen(text, eras)._unsafeUnwrapErr();

/** Reads back what was written, as `positionFrom` puts a start and end. */
function back(span: Span, eras: readonly Era[]): Span {
  const { start, end } = writeEraWhen(span, eras);
  const from = parsed(start, eras);
  return {
    start: from.start,
    end: end === undefined ? from.end : parsed(end, eras).end,
  };
}

describe("a year in an era", () => {
  test("is the plain year it always was", () => {
    expect(parsed("14 BT")).toEqual({ start: -14, end: -13 });
    expect(parsed("12 AT")).toEqual({ start: 12, end: 13 });
    expect(parsed("1 BT")).toEqual({ start: -1, end: 0 });
    expect(parsed("0 AT")).toEqual({ start: 0, end: 1 });
    // The same as what a world without eras stores for it.
    expect(parsed("14 BT")).toEqual(parseWhen("-14")._unsafeUnwrap());
  });

  test("counts from the epoch it is given", () => {
    expect(parsed("1 BF", AGES)).toEqual({ start: 1199, end: 1200 });
    expect(parsed("1 FA", AGES)).toEqual({ start: 1200, end: 1201 });
    expect(parsed("88 2A", AGES)).toEqual({ start: 1538, end: 1539 });
    expect(parsed("1300 BF", AGES)).toEqual({ start: -100, end: -99 });
  });

  test("is written many ways", () => {
    const year = parsed("12 AT");
    for (const text of [
      "12AT",
      " 12  at ",
      "AT 12",
      "12 After Tide",
      "after  tide 12",
    ])
      expect([text, parsed(text)]).toEqual([text, year]);
    expect(parsed("1954")).toEqual({ start: 1954, end: 1955 });
    expect(parsed("-14")).toEqual(parsed("14 BT"));
  });

  test("takes a month, a day and a minute of the same calendar year", () => {
    for (const [text, plain] of [
      ["312-10 BT", "-312-10"],
      ["312-10-04 BT", "-312-10-04"],
      ["12-02-29 AT", "12-02-29"],
      ["12-10-04 21:30 AT", "12-10-04 21:30"],
    ] as const)
      expect([text, parsed(text)]).toEqual([
        text,
        parseWhen(plain)._unsafeUnwrap(),
      ]);
    expect(parsed("88-06-01 2A", AGES)).toEqual(
      parseWhen("1538-06-01")._unsafeUnwrap(),
    );
  });

  test("says what is wrong with one it can't read", () => {
    expect(refused("0 BT")).toContain("BT counts back from 1");
    expect(refused("13.2 BT")).toContain("fraction of a year");
    expect(refused("312-13 BT")).toBe("month 13 is not 1 to 12");
    expect(refused("312 BC")).toContain("is not a time");
    expect(refused("BT")).toContain("is not a time");
    // Digits that touch are one number, and a label needn't start apart.
    expect(refused("122A", AGES)).toContain("is not a time");
    expect(refused("312 BAT")).toContain("is not a time");
  });

  test("a fraction of one is a moment, in an era that counts on", () => {
    expect(parsed("12.5 AT")).toEqual({ start: 12.5, end: 12.5 });
  });

  test("prefers the longest matching label or name regardless of era order", () => {
    const CE: Era = {
      id: "ce",
      label: "CE",
      name: "Common Era",
      direction: "forward",
      epoch: 0,
    };
    const BCE: Era = {
      id: "bce",
      label: "BCE",
      name: "Before Common Era",
      direction: "backward",
      epoch: 0,
    };
    for (const eras of [
      [CE, BCE],
      [BCE, CE],
    ]) {
      expect(parsed("44 BCE", eras)).toEqual({ start: -44, end: -43 });
      expect(parsed("44 Before Common Era", eras)).toEqual({
        start: -44,
        end: -43,
      });
      expect(parsed("44 CE", eras)).toEqual({ start: 44, end: 45 });
      expect(parsed("44 Common Era", eras)).toEqual({ start: 44, end: 45 });
      expect(refused("122A", AGES)).toContain("is not a time");
    }
  });
});

describe("a time written in its era", () => {
  const SPANS: Span[] = [
    { start: -14, end: -13 },
    { start: -1, end: 0 },
    { start: 0, end: 1 },
    { start: 12, end: 13 },
    { start: -312, end: -300 },
    { start: -3, end: 6 },
    { start: 1199, end: 1201 },
    { start: 1449, end: 1451 },
    { start: 1954.8, end: 1954.8 },
    { start: -13.2, end: -13.2 },
    { start: -14, end: -14 },
    { start: 612, end: 612 },
    { start: 1200.123456789, end: 1300.987654321 },
    ...[
      "-312-10",
      "-312-10-04",
      "-1-12-31",
      "0-01-01",
      "12-02-29",
      "1538-06-01 21:30",
      "1199-12-31 23:59",
    ].map((text) => parseWhen(text)._unsafeUnwrap()),
  ];

  for (const [name, eras] of [
    ["one pair", TIDE],
    ["ages of its own", AGES],
    ["only a backward era", [BT]],
    ["only a later forward one", [{ ...AT, epoch: 5000 }]],
    [
      "an epoch before year 0",
      [
        { ...BT, epoch: -500 },
        { ...AT, epoch: -501 },
      ],
    ],
    ["none", []],
  ] as const)
    test(`reads back exactly, with ${name}`, () => {
      for (const span of SPANS) expect(back(span, eras)).toEqual(span);
      for (let year = -2000; year <= 2000; year += 7)
        expect(back({ start: year, end: year + 1 }, eras)).toEqual({
          start: year,
          end: year + 1,
        });
    });

  test("uses the latest count that has begun, else the next one's countdown", () => {
    const label = (at: number) => eraAt(at, AGES)?.label;
    expect([1198.5, 1199, 1449, 1449.9, 1450, 9000].map(label)).toEqual([
      "BF",
      "FA",
      "FA",
      "FA",
      "2A",
      "2A",
    ]);
    expect(eraAt(5, [BT])).toBeUndefined();
    expect(writeEraWhen({ start: -14, end: -13 }, TIDE)).toEqual({
      start: "14 BT",
    });
    expect(writeEraWhen({ start: -3, end: 6 }, TIDE)).toEqual({
      start: "3 BT",
      end: "5 AT",
    });
    expect(writeEraWhen(parsed("312-10-04 BT"), TIDE)).toEqual({
      start: "312-10-04 BT",
    });
  });

  test("falls back to the plain year when an era can't say it", () => {
    expect(writeEraWhen({ start: 5, end: 6 }, [BT])).toEqual({ start: "5" });
    expect(writeEraWhen({ start: -13.2, end: -13.2 }, TIDE)).toEqual({
      start: "-13.2",
    });
    // Stored by a build that allows more than this one sets.
    const odd = [
      { ...AT, epoch: 0.5 },
      { ...BT, label: "" },
    ];
    for (const span of SPANS) expect(back(span, odd)).toEqual(span);
  });

  test("without eras is what it was", () => {
    for (const span of SPANS) {
      expect(writeEraWhen(span, [])).toEqual(writeWhen(span));
      expect(describeEraWhen(span, [])).toBe(describeWhen(span));
    }
  });
});

test("times are said in words with their eras", () => {
  const said = (text: string, end = text) =>
    describeEraWhen({ start: parsed(text).start, end: parsed(end).end }, TIDE);
  expect(said("312 BT")).toBe("312 BT");
  expect(said("3 BT", "5 AT")).toBe("3 BT to 5 AT");
  expect(said("312-10 BT")).toBe("October 312 BT");
  expect(said("312-10-04 BT")).toBe("4 October 312 BT");
  expect(said("312-10-04 21:00 BT")).toBe("4 October 312 BT, 21:00");
  expect(said("312-10-04 BT", "312-10-06 BT")).toBe("4 to 6 October 312 BT");
  expect(said("1-12-30 BT", "0-01-02 AT")).toBe(
    "30 December 1 BT to 2 January 0 AT",
  );
  expect(describeEraWhen({ start: 12, end: 12 }, TIDE)).toBe(
    "the start of 12 AT",
  );
  expect(describeEraWhen({ start: -5, end: 9 }, [BT])).toBe("5 BT to year 8");
  expect(describeEraMoment(parsed("312-10-04 BT").start, TIDE)).toBe(
    "4 October 312 BT",
  );
  expect(AGES.map(describeEra).at(-1)).toBe(
    "2A, Second Age: counts on from year 1450, so 1 2A is year 1451; it is now 88 2A",
  );
  expect(describeEra(BT)).toBe(
    "BT, Before Tide: counts back from year 0, so 1 BT is year -1",
  );
});

test("eras that would be read two ways, or not at all, aren't set", () => {
  const problem = (...eras: Era[]) => eraProblem(eras)?.message;
  expect(problem(BT, AT)).toBeUndefined();
  // One word for both is one era's, so it is read one way.
  expect(problem({ ...BT, name: "BT" })).toBeUndefined();
  expect(problem(BT, { ...AT, id: "bt" })).toBe("era bt is there twice");
  expect(problem(BT, { ...AT, label: "bt" })).toBe('two eras are called "bt"');
  expect(problem(BT, { ...AT, label: " Before  tide" })).toContain("two eras");
  expect(problem({ ...BT, label: "12" })).toContain("needs a letter");
  expect(problem({ ...BT, epoch: 0.5 })).toContain("whole year");
  expect(problem({ ...BT, present: Number.NaN })).toContain("present");
  expect(problem({ ...BT, present: 0 })).toContain("present");
  expect(problem({ ...BT, present: -1 })).toContain("present");
  expect(problem({ ...BT, present: 1.5 })).toContain("present");
  expect(problem({ ...BT, present: 1 })).toBeUndefined();
  expect(problem({ ...AT, present: -1 })).toContain("present");
  expect(problem({ ...AT, present: Number.POSITIVE_INFINITY })).toContain(
    "present",
  );
  expect(problem({ ...AT, present: 0 })).toBeUndefined();
  expect(problem({ ...AT, present: 12.5 })).toBeUndefined();
  expect(eraProblem([BT, { ...AT, name: " " }])?.index).toBe(1);
});
