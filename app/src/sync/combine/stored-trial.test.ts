import { describe, expect, test } from "bun:test";
import type { SyncWrite } from "../../storage/sync-store";
import { TRIAL_STORAGES } from "../../storage/trial-storage";
import { storedFailureOf, storedTrials } from "./stored-trial";
import { DELETIONS, stepsFrom } from "./trial-steps";

/** The first seed that needs what a deleted document last said. */
const NEEDS_DELETED = 32;

// `bun scripts/sync-trial.ts` makes longer runs.
describe.each([
  ["memory", TRIAL_STORAGES.memory, 14],
  ["IndexedDB", TRIAL_STORAGES.IndexedDB, 10],
] as const)("three devices that write apart, on %s", (name, on, count) => {
  test("agree after any run, and nothing written is lost", async () => {
    const stats = await storedTrials({ on, from: 1, count, length: 80 });
    // A change to the steps could leave the hard cases out unnoticed.
    expect(stats.rebases).toBeGreaterThan(count * 3);
    expect(stats.conflicts).toBeGreaterThan(count);
    const { saveTorn, syncWriteTorn: _, late: __, ...faults } = stats.faults;
    for (const times of Object.values(faults)) expect(times).toBeGreaterThan(0);
    expect(saveTorn > 0).toBe(name === "IndexedDB");
  }, 60_000);

  test("lose nothing when one deletes what another writes in", async () => {
    // At seed 8 a text typed before its document was deleted was lost once
    // the deletion was undone, before deleted records kept what they said. At
    // the last three, one that another device had only listed was.
    for (const from of [8, NEEDS_DELETED, 3058, 760151, 770593])
      await storedTrials({ on, from, count: 1, length: 80, only: DELETIONS });
  }, 60_000);

  test("would go wrong if the agreed records forgot what was deleted", async () => {
    const steps = stepsFrom(NEEDS_DELETED, 80, DELETIONS);
    const spoil = ({ agreed = [], ...write }: SyncWrite): SyncWrite => ({
      ...write,
      agreed: agreed.map(({ record, ...kept }) => ({
        ...kept,
        record:
          kept.deleted && kept.collection === "documents"
            ? { ...(record as object), content: [] }
            : record,
      })),
    });
    expect(await storedFailureOf(steps, { on, spoil })).not.toBeNull();
  }, 60_000);
});
