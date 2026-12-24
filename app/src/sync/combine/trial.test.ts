import { expect, test } from "bun:test";
import { failureOf } from "./trial";
import { DELETIONS, reduce, type Step, stepsFrom } from "./trial-steps";
import { trials } from "./trials";

// `bun scripts/combine-trial.ts` makes longer runs.
test("three devices agree after any run, and nothing written is lost", () => {
  // Seed 679 is the first to need `outlived` (`stillHeld`), and 766 the first
  // to dismiss a conflict about an alternative whose passage is gone.
  const stats = trials({ from: 1, count: 1000, length: 80 });
  // A change to the steps could leave the hard cases out unnoticed.
  expect(stats.rebases).toBeGreaterThan(4000);
  expect(stats.retries).toBeGreaterThan(350);
  expect(stats.conflicts).toBeGreaterThan(1000);
  expect(stats.refused).toBeGreaterThan(900);
  expect(stats.found).toBeGreaterThan(1300);
}, 60_000);

test("three devices lose nothing when they delete what others write in", () => {
  // Each of these seeds fails with one of the faults that `mergeRecord`,
  // `mergeCluster` or `rebase` had once: 12 is a text typed and deleted by the
  // device that combines, 199 and 230 one that was undone before its document
  // was found deleted, 276 one dismissed because it stood in a document that
  // another device deleted, and 280 a document put back and deleted again.
  trials({ from: 1, count: 300, length: 80, only: DELETIONS });
  // Both typed in it and deleted it (515). A document only this device still
  // had (1391). One dismissed before its device had pushed (1750). A deletion
  // undone over another device's paragraph (547).
  for (const from of [515, 547, 1391, 1750])
    trials({ from, count: 1, length: 80, only: DELETIONS });
  // These need longer runs. A text taken back into the place it had when its
  // device last synced, and dismissed elsewhere (942526). One undone with its
  // document and done again (940074). One taken in a document that another
  // device had deleted meanwhile, and dismissed elsewhere (3007692, 3005934).
  for (const from of [942526, 940074, 3007692, 3005934])
    trials({ from, count: 1, length: 200, only: DELETIONS });
}, 60_000);

test("a text that a device took outlasts another's dismissal of it", () => {
  // Without that, 9 fails when it is dismissed on another device, and 98 when
  // it was dismissed because its document was gone. In the run of 1000 above,
  // 905, 927 and 980 fail with one of the two or with 547's.
  for (const from of [9, 98])
    trials({ from, count: 1, length: 80, only: DELETIONS });
  // Taken where it had stood before its device's other changes.
  trials({ from: 6204771, count: 1, length: 200 });
});

test("a conflict that was dismissed doesn't come back", () => {
  // Compare the listed texts together with the one in place (`unmoved` in
  // `combineTexts`), and this is the first seed that lists one again.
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
