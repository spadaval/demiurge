/**
 * Devices that change a scene's beats apart, before, while and after they
 * become records (`./beats.ts`), through the store's own writes.
 */
import { describe, expect, test } from "bun:test";
import { PASSAGE_BEATS_KIND } from "~/story/beats-migration";
import {
  add,
  beat,
  beatsTrial,
  began,
  change,
  now,
  type Outline,
  old,
  opened,
  order,
  read,
  remove,
  type Step,
  sync,
  xyz,
} from "./beats-trial";
import { openConflict } from "./merge";
import { ModelDevice, ModelServer } from "./model";
import { stateOfWorld } from "./world";

/** Two devices each do their steps apart, and then sync in this order. */
async function apart(
  start: Outline,
  one: readonly Step[],
  other: readonly Step[],
  otherFirst: boolean,
) {
  const world = await began(start);
  const server = new ModelServer(world);
  const [a, b] = [new ModelDevice("a", world), new ModelDevice("b", world)];
  for (const step of one) await step(a);
  for (const step of other) await step(b);
  const turns = otherFirst ? [b, a, b, a] : [a, b, a, b];
  for (const device of turns) sync(server, device);
  const [left, right] = [stateOfWorld(a.world), stateOfWorld(b.world)];
  expect(left).toEqual(right);
  const outline = await read(await opened(a.world));
  const open = [...a.world.values()].filter(
    (held) => (openConflict(held, a.world)?.texts.length ?? 0) > 0,
  );
  const [held] = left.annotations.filter(
    ({ kind }) => kind === PASSAGE_BEATS_KIND,
  );
  return {
    ...outline,
    ids: outline.beats.map(({ id }) => id),
    /** The beats that are still in the annotation. */
    legacy: (held?.data as unknown as Outline | undefined)?.beats ?? [],
    conflicts: open.map(({ key }) => decodeURIComponent(key)),
  };
}

describe.each([
  ["the one that moved them syncs first", false],
  ["the other syncs first", true],
])("a scene's beats changed apart, when %s", (_, otherFirst) => {
  const run = (one: Step[], other: Step[], start = xyz) =>
    apart(start, one, other, otherFirst);

  test("a beat deleted after the move stays deleted beside older changes", async () => {
    const made = await run(
      [now(remove("y"))],
      [old(change("x", { summary: "Older build" }))],
    );
    expect(made.ids).toEqual(["x", "z"]);
    expect(made.beats[0]).toMatchObject({ summary: "Older build" });
    expect(made.anchors).toEqual({ a: "x", b: null, c: "z" });
    expect(made).toMatchObject({ legacy: [], conflicts: [] });
  });

  test("a beat deleted where they weren't moved stays deleted", async () => {
    const made = await run(
      [now(change("x", { purpose: "Moved here" }))],
      [old(remove("y"))],
    );
    expect(made.ids).toEqual(["x", "z"]);
    expect(made.beats[0]).toMatchObject({ purpose: "Moved here" });
    expect(made).toMatchObject({ legacy: [], conflicts: [] });
  });

  test("two devices that each move them don't bring back what one deleted", async () => {
    const made = await run(
      [now(remove("y"))],
      [now(change("x", { summary: "Mine" })), now(add("n", 1))],
    );
    expect(made.ids).toEqual(["x", "n", "z"]);
    expect(made.beats[0]).toMatchObject({ summary: "Mine" });
    expect(made).toMatchObject({ legacy: [], conflicts: [] });
  });

  test("beats added on both and moved on one are all there, in one order", async () => {
    const made = await run(
      [now(add("m", 0)), now(order("m", "z", "x", "y"))],
      [now(add("n"))],
    );
    expect([...made.ids].sort()).toEqual(["m", "n", "x", "y", "z"]);
    expect(made.ids.filter((id) => id !== "n")).toEqual(["m", "z", "x", "y"]);
    expect(made.conflicts).toEqual([]);
  });

  test("different orders on both end as one, with no conflict", async () => {
    const made = await run(
      [now(order("z", "x", "y"))],
      [now(order("y", "x", "z"))],
    );
    expect([...made.ids].sort()).toEqual(["x", "y", "z"]);
    expect(made.conflicts).toEqual([]);
  });

  test("an edit keeps a beat the other device deleted, with its paragraphs' beats listed", async () => {
    const made = await run(
      [now(remove("y"))],
      [old(change("y", { summary: "Kept for this" }))],
    );
    expect(made.ids).toEqual(["x", "y", "z"]);
    expect(made.beats[1]).toMatchObject({ summary: "Kept for this" });
    expect(made.legacy).toEqual([]);
  });

  test("the only beat, deleted as it was moved, stays deleted", async () => {
    const made = await run([now(remove("x"))], [now(add("n"))], {
      beats: [beat("x")],
      anchors: { a: "x", b: null, c: null },
    });
    expect(made.ids).toEqual(["n"]);
    expect(made.anchors).toMatchObject({ a: null });
  });

  test("clashing texts of one field list the other, as for any record", async () => {
    const made = await run(
      [now(change("x", { summary: "One" }))],
      [old(change("x", { summary: "Two" }))],
    );
    expect(["One", "Two"]).toContain(made.beats[0]?.summary as string);
    expect(made.conflicts).toHaveLength(1);
    expect(made.conflicts[0]).toContain("beat");
  });

  test("changes from before and after the update are one row of changes", async () => {
    const made = await run(
      [old(add("w")), old(remove("z")), now(change("w", { name: "W" }))],
      [old(change("y", { name: "Y" })), now(remove("x"))],
    );
    expect(made.beats.map(({ name }) => name)).toEqual(["Y", "W"]);
    expect(made).toMatchObject({ legacy: [], conflicts: [] });
  });

  test("changes on older builds alone leave the beats where they are", async () => {
    const made = await run([old(remove("y"))], [old(add("n"))]);
    expect(made.ids).toEqual(["x", "z", "n"]);
    expect(made.legacy).toHaveLength(3);
  });
});

test("three devices that go on from any mix of both forms end alike", async () => {
  for (let seed = 1; seed <= 60; seed++) await beatsTrial(seed, 14);
}, 30_000);

test("and when some link the scene to another document and back", async () => {
  for (let seed = 1; seed <= 60; seed++) await beatsTrial(seed, 14, true);
}, 30_000);
