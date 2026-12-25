/**
 * Longer runs of the test of merging versions than `bun run check` makes
 * (`src/undo/merge-trial.ts`).
 *
 *     bun scripts/merge-trial.ts <rule|IndexedDB> [first seed] [seeds] [steps in each] [deletions|restores|dismissals]
 *
 * `rule` tries how versions combine and which base counts. `IndexedDB` does
 * it through the app's storage, undo and restore, and is far slower. With
 * `deletions`, a version does little else than delete what the other writes
 * in, with `restores`, little else than go back and merge, and with
 * `dismissals`, little else than go back and settle conflicts. A failure prints
 * its seed and the shortest steps that still fail.
 */
import { TRIAL_STORAGES } from "../src/storage/trial-storage";
import { DELETIONS } from "../src/sync/combine/trial-steps";
import {
  DISMISSALS,
  type MergeStats,
  mergeTrial,
  RESTORES,
} from "../src/undo/merge-trial";

const args = process.argv.slice(2);
const MIXES = {
  deletions: DELETIONS,
  restores: RESTORES,
  dismissals: DISMISSALS,
} as const;
const mix = (["deletions", "restores", "dismissals"] as const).find(
  (name) => name === args.at(-1),
);
const only = mix && MIXES[mix];
const [on, ...numbers] = only ? args.slice(0, -1) : args;
const [from = 1, count = 200, length = 900] = numbers.map(Number);
if (
  (on !== "rule" && on !== "IndexedDB") ||
  ![from, count, length].every((n) => Number.isSafeInteger(n) && n >= 0)
) {
  console.error(
    "usage: bun scripts/merge-trial.ts <rule|IndexedDB> [first seed] [seeds] [steps in each] [deletions|restores|dismissals]",
  );
  process.exit(2);
}
const started = performance.now();
let reported = started;
const runs: MergeStats[] = [];
try {
  for (let seed = from; seed < from + count; seed++) {
    runs.push(
      await mergeTrial(seed, length, {
        ...(on === "rule" ? {} : { open: TRIAL_STORAGES.IndexedDB.open }),
        ...(only ? { only } : {}),
      }),
    );
    if (performance.now() - reported < 10_000) continue;
    reported = performance.now();
    console.error(`nothing lost up to seed ${seed}`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
const sum = (name: keyof MergeStats) =>
  runs.reduce((total, run) => total + run[name], 0);
const spread = (name: keyof MergeStats) => {
  const all = runs.map((run) => run[name]).sort((a, b) => a - b);
  const at = (part: number) => all[Math.floor((all.length - 1) * part)];
  return `median ${at(0.5)}, 90th percentile ${at(0.9)}, most ${at(1)}`;
};
console.log(
  `${on}, seeds ${from} to ${from + count - 1}, ${length} steps each${mix ? `, ${mix}` : ""}: ` +
    `nothing lost, in ${((performance.now() - started) / 1000).toFixed(1)} s`,
);
console.log(
  `${Math.round(sum("edits") / count)} edits and ${(sum("merges") / count).toFixed(1)} merges in a run; ${sum("undone")} merges taken back`,
);
console.log(
  `${(sum("brought") / count).toFixed(1)} single changes brought across in a run; ${sum("broughtUndone")} undone or done again, ${sum("refused")} refused`,
);
console.log(`open conflicts after a run's first merge: ${spread("first")}`);
console.log(`open conflicts in Main at a run's end: ${spread("open")}`);
