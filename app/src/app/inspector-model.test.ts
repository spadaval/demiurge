import { expect, test } from "bun:test";
import { ninefoldStory } from "~/demo/ninefold-story";
import {
  chronology,
  momentInYear,
  moveSceneBeside,
  sceneRows,
} from "./inspector-model";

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

test("a scene moved beside another takes its chapter, and one already there stays", () => {
  const story = ninefoldStory();
  const [first, second] = story.scenes;
  const last = story.scenes.at(-1);
  if (!first || !second || !last) throw new Error("no scenes");
  const command = moveSceneBeside(story, first.id, last.id, true)?.command;
  expect(command?.to.scenes.at(-1)).toEqual({
    id: first.id,
    bookId: last.bookId ?? null,
    chapterId: last.chapterId ?? null,
  });
  expect(moveSceneBeside(story, first.id, first.id, true)).toBeNull();
});
