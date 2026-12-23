/**
 * A longer run of the three-device test on real storage than `bun run check`
 * makes (`src/sync/combine/stored-trial.ts`).
 *
 *     bun scripts/sync-trial.ts <memory|IndexedDB> [first seed] [seeds] [steps in each] [deletions]
 *
 * With `deletions`, devices do little else than delete what others write in.
 * The same numbers give the same steps on any machine. A failure prints its
 * seed and the shortest steps that still fail, and exits with 1.
 */
import { storedTrials } from "../src/sync/combine/stored-trial";
import { DELETIONS } from "../src/sync/combine/trial-steps";
import { TRIAL_STORAGES } from "../src/sync/combine/trial-storage";

const args = process.argv.slice(2);
const only = args.at(-1) === "deletions" ? DELETIONS : undefined;
const [name = "", ...numbers] = only ? args.slice(0, -1) : args;
const [from = 1, count = 100, length = 80] = numbers.map(Number);
const on = Object.entries(TRIAL_STORAGES).find(([key]) => key === name)?.[1];
if (
  !on ||
  ![from, count, length].every((n) => Number.isSafeInteger(n) && n >= 0)
) {
  console.error(
    "usage: bun scripts/sync-trial.ts <memory|IndexedDB> [first seed] [seeds] [steps in each] [deletions]",
  );
  process.exit(2);
}
const started = performance.now();
let reported = started;
/** A long run says every ten seconds how far it is. */
const onRun = (seed: number) => {
  if (performance.now() - reported < 10_000) return;
  reported = performance.now();
  console.error(`${name}: nothing lost up to seed ${seed}`);
};
try {
  const stats = await storedTrials({
    on,
    from,
    count,
    length,
    onRun,
    ...(only ? { only } : {}),
  });
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  console.log(
    `${name}, seeds ${from} to ${from + count - 1}, ${length} steps each${only ? ", deletions" : ""}: ` +
      `nothing lost, in ${seconds} s`,
  );
  console.log(JSON.stringify(stats));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
