import { expect, test } from "bun:test";
import { failureOf } from "./trial";
import { DELETIONS, reduce, type Step, stepsFrom } from "./trial-steps";
import { trials } from "./trials";

// `bun scripts/combine-trial.ts` makes longer runs.
test("three devices agree after any run, and nothing written is lost", () => {
  // Before decision 16, a redo took out another device's text in seeds 337,
  // 649, 765, 777, 796 and 933.
  const stats = trials({ from: 1, count: 1000, length: 80 });
  // A change to the steps could leave the hard cases out unnoticed.
  expect(stats.rebases).toBeGreaterThan(4000);
  expect(stats.retries).toBeGreaterThan(350);
  expect(stats.conflicts).toBeGreaterThan(1000);
  expect(stats.refused).toBeGreaterThan(900);
  expect(stats.found).toBeGreaterThan(1300);
}, 60_000);

test("three devices lose nothing when they delete what others write in", () => {
  trials({ from: 1, count: 300, length: 80, only: DELETIONS });
  // Each of these lost a text under an earlier rule. 515 still does when a
  // record both devices deleted isn't merged.
  for (const from of [515, 547, 1391, 1750, 200104])
    trials({ from, count: 1, length: 80, only: DELETIONS });
  // In 3386 two devices each list the same words, and each has written over
  // them where they stood.
  for (const from of [942526, 940074, 3007692, 3005934, 3386])
    trials({ from, count: 1, length: 200, only: DELETIONS });
}, 60_000);

test("a listed text is dropped only where its writer let it go", () => {
  // One wrote over a text that another then lists, and a third had dismissed.
  trials({ from: 18747, count: 1, length: 80, only: DELETIONS });
  // An alternative deleted apart, in a passage that was deleted and put back.
  trials({ from: 524823, count: 1, length: 80 });
});

test("a text that a device took outlasts another's dismissal of it", () => {
  // Seeds that lost one under an earlier rule.
  for (const from of [9, 98])
    trials({ from, count: 1, length: 80, only: DELETIONS });
  // Taken where it had stood before its device's other changes.
  trials({ from: 6204771, count: 1, length: 200 });
});

test("a conflict that was dismissed doesn't come back", () => {
  // Seeds that listed one again under an earlier rule.
  expect(trials({ from: 1597, count: 1, length: 80 }).returned).toBe(0);
  // An edit undone and done again while its document went, then a lost push.
  const lost = { from: 2014005, count: 1, length: 200, only: DELETIONS };
  expect(trials(lost).returned).toBe(0);
});

test("a seed always gives the same steps", () => {
  expect(stepsFrom(7, 40)).toEqual(stepsFrom(7, 40));
  expect(stepsFrom(7, 40)).not.toEqual(stepsFrom(8, 40));
});

test("a failing run is cut down to the steps it needs", () => {
  // No such act: any run that still has this step throws.
  const broken = { id: 1, device: 0, act: "none", pick: [0, 0, 0] };
  const steps = [
    ...stepsFrom(3, 20),
    broken as unknown as Step,
    ...stepsFrom(4, 20).map((step) => ({ ...step, id: step.id + 100 })),
  ];
  expect(failureOf(steps)).not.toBeNull();
  expect(reduce(steps, (some) => failureOf(some) !== null)).toEqual([
    broken as unknown as Step,
  ]);
});
