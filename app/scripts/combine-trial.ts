/**
 * A longer run of the three-device test than `bun run check` makes
 * (`src/sync/combine/trial.ts`).
 *
 *     bun scripts/combine-trial.ts [first seed] [seeds] [steps in each] [deletions]
 *
 * With `deletions`, devices do little else than delete what others write in.
 * The same numbers give the same runs on any machine. A failure prints
 * its seed and the shortest steps that still fail, and exits with 1.
 */

import { DELETIONS } from "../src/sync/combine/trial-steps";
import { trials } from "../src/sync/combine/trials";

const args = process.argv.slice(2);
const only = args.at(-1) === "deletions" ? DELETIONS : undefined;
const [from = 1, count = 1000, length = 120] = (
  only ? args.slice(0, -1) : args
).map(Number);
if (![from, count, length].every((n) => Number.isSafeInteger(n) && n >= 0)) {
  console.error(
    "usage: bun scripts/combine-trial.ts [first seed] [seeds] [steps in each] [deletions]",
  );
  process.exit(2);
}
const started = performance.now();
let reported = started;
/** A long run says every ten seconds how far it is. */
const onRun = (seed: number) => {
  if (performance.now() - reported < 10_000) return;
  reported = performance.now();
  console.error(`nothing lost up to seed ${seed}`);
};
try {
  const stats = trials({
    from,
    count,
    length,
    onRun,
    ...(only ? { only } : {}),
  });
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  console.log(
    `seeds ${from} to ${from + count - 1}, ${length} steps each${only ? ", deletions" : ""}: ` +
      `nothing lost, in ${seconds} s`,
  );
  console.log(JSON.stringify(stats));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
