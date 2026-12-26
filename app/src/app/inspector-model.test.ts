import { expect, test } from "bun:test";
import { ninefoldStory } from "~/demo/ninefold-story";
import { newStory } from "~/story/story";
import { chronology, momentInYear, sceneRows } from "./inspector-model";

test("the time axis keeps story order, and a long gap doesn't flatten the rest", () => {
  const story = ninefoldStory();
  const rows = sceneRows(story);
  const axis = chronology(story, rows);
  if (!axis) throw new Error("no axis");
  expect(axis.at).toHaveLength(rows.length);
  const placed = rows.flatMap((row, i) => {
    const at = axis.at[i];
    return row.time && at !== null && at !== undefined
      ? [{ start: row.time.start, at }]
      : [];
  });
  placed.sort((a, b) => a.start - b.start);
  expect(placed[0]?.at).toBe(0);
  expect(placed.at(-1)?.at).toBe(1);
  for (const [i, next] of placed.slice(1).entries()) {
    const before = placed[i];
    if (!before) throw new Error("unreachable");
    if (next.start === before.start) expect(next.at).toBe(before.at);
    else expect(next.at - before.at).toBeGreaterThan(0.01);
  }
  // A scene with no time has no place on it.
  expect(rows.map((r) => !r.time)).toEqual(axis.at.map((at) => at === null));
  expect(axis.ticks.at(0)?.label).toBe("902");
  expect(axis.ticks.at(-1)?.label).toBe("1204");
});

test("a story with no dated scene has no axis", () => {
  const story = ninefoldStory();
  expect(
    chronology(
      story,
      sceneRows(story).map((row) => ({ ...row, time: undefined })),
    ),
  ).toBeNull();
});

test("a moment leaves out its year, and says nothing when that is all it has", () => {
  const story = ninefoldStory();
  const [position] = story.timeline.positions;
  if (!position) throw new Error("nothing placed");
  const at = (start: number, end: number) =>
    momentInYear(story, { ...position, start, end, precision: null });
  expect(at(1204, 1205)).toBeNull();
  // A span over several years keeps them.
  expect(at(1201, 1204)).toContain("1201");
});

test("a part of a year that no calendar names is only what its precision says", () => {
  const story = newStory("");
  const inYears = {
    ...story,
    timeline: { ...story.timeline, worldUnit: "year" as const },
  };
  const at = (precision: string | null) =>
    momentInYear(inYears, {
      event: "siege",
      frame: "world",
      start: 12.002,
      end: 12.003,
      precision,
      authority: { level: "asserted" },
    });
  expect(at("day 2, night")).toBe("day 2, night");
  expect(at(null)).toBeNull();
});
