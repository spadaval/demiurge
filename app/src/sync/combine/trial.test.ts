import { expect, test } from "bun:test";
import { failureOf, reduce, type Step, stepsFrom } from "./trial";
import { trials } from "./trials";

// `bun scripts/combine-trial.ts` makes longer runs.
test("three devices agree after any run, and nothing written is lost", () => {
  const stats = trials({ from: 1, count: 150, length: 80 });
  // A change to the steps could leave the hard cases out unnoticed.
  expect(stats.rebases).toBeGreaterThan(300);
  expect(stats.retries).toBeGreaterThan(50);
  expect(stats.conflicts).toBeGreaterThan(100);
  expect(stats.refused).toBeGreaterThan(50);
  expect(stats.found).toBeGreaterThan(50);
}, 60_000);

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
  expect(reduce(steps)).toEqual([broken as unknown as Step]);
});
