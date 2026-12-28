/**
 * Many seeds of the three-device sync test, going on past a failure, and every
 * seed that failed. `combine-trial.ts` and `sync-trial.ts` stop at the first.
 *
 *     bun scripts/trial-sweep.ts <rule|memory|IndexedDB|moved> <first seed> <seeds> <steps> [deletions|beats|rules|links] [processes=N]
 *
 * With `deletions`, devices do little else than delete what others write in,
 * and with `beats` little else than change one scene's beats. `moved` runs
 * `beats-trial.ts`: some devices are on a build from before beats were
 * records, and every run moves them (14 steps are enough). With `links` they
 * also link the scene to another document and back.
 * The seeds are shared out among the processes (3 unless you say). It ends
 * with one line for the run and one for each failing seed, and exits with 1 if
 * there are any. Seeds where a dismissed conflict came back are named too, and
 * don't count as failed: nothing is lost by it. The two scripts above cut a seed down to the steps it needs.
 */
import { TRIAL_STORAGES } from "../src/storage/trial-storage";
import { beatsTrial } from "../src/sync/combine/beats-trial";
import { storedOutcomeOf } from "../src/sync/combine/stored-trial";
import { outcomeOf } from "../src/sync/combine/trial";
import {
  type Act,
  BEATS,
  DELETIONS,
  RULES,
  stepsFrom,
} from "../src/sync/combine/trial-steps";

const usage = (): never => {
  console.error(
    "usage: bun scripts/trial-sweep.ts <rule|memory|IndexedDB|moved> <first seed> <seeds> <steps> [deletions|beats|links] [processes=N]",
  );
  process.exit(2);
};
const args = process.argv.slice(2);
const [name = "", ...rest] = args;
const FOCUS: Readonly<Record<string, readonly Act[]>> = {
  deletions: DELETIONS,
  beats: BEATS,
  rules: RULES,
};
const about = rest.find((arg) => arg in FOCUS);
const links = rest.includes("links");
const option = (key: string) => {
  const found = rest.find((arg) => arg.startsWith(`${key}=`));
  return found === undefined ? undefined : Number(found.split("=")[1]);
};
const [from = -1, count = -1, length = -1] = rest.slice(0, 3).map(Number);
const processes = option("processes") ?? 3;
const share = option("share");
const on = Object.entries(TRIAL_STORAGES).find(([key]) => key === name)?.[1];
if (
  (name !== "rule" && name !== "moved" && !on) ||
  ![from, count, length, processes].every((n) => Number.isSafeInteger(n)) ||
  Math.min(from, count, length) < 0 ||
  processes < 1
)
  usage();

interface Found {
  readonly failed: [seed: number, why: string][];
  /** Seeds where a dismissed conflict is listed again for no known reason. */
  readonly returned: number[];
  /** Counts of what the runs went through, added up. */
  readonly stats: Record<string, number>;
}

/** One process's seeds: every `processes`th from `share`. */
async function work(share: number): Promise<Found> {
  const found: Found = { failed: [], returned: [], stats: {} };
  const add = (stats: object) => {
    for (const [key, value] of Object.entries(stats))
      if (typeof value === "number")
        found.stats[key] = (found.stats[key] ?? 0) + value;
      else add(value as object);
  };
  for (let seed = from + share; seed < from + count; seed += processes) {
    if (name === "moved") {
      await beatsTrial(seed, length, links).catch((error: Error) =>
        found.failed.push([seed, error.message]),
      );
      continue;
    }
    const only = about === undefined ? undefined : FOCUS[about];
    const steps = stepsFrom(seed, length, only);
    const outcome = on
      ? await storedOutcomeOf(steps, { on })
      : outcomeOf(steps);
    if ("failure" in outcome)
      found.failed.push([seed, outcome.failure.split("\n")[0] ?? ""]);
    else {
      add(outcome.stats);
      if (outcome.stats.returned > 0) found.returned.push(seed);
    }
  }
  return found;
}

if (share !== undefined) console.log(JSON.stringify(await work(share)));
else {
  const started = performance.now();
  const shares = await Promise.all(
    Array.from({ length: processes }, async (_, index): Promise<Found> => {
      const child = Bun.spawn(
        [process.execPath, import.meta.path, ...args, `share=${index}`],
        { stdout: "pipe", stderr: "inherit" },
      );
      const said = await new Response(child.stdout).text();
      if ((await child.exited) !== 0) throw new Error("a process stopped");
      return JSON.parse(said) as Found;
    }),
  );
  const failed = shares.flatMap((found) => found.failed);
  const returned = shares.flatMap((found) => found.returned);
  const stats: Record<string, number> = {};
  for (const found of shares)
    for (const [key, value] of Object.entries(found.stats))
      stats[key] = (stats[key] ?? 0) + value;
  console.log(
    `${name}${about ? `, ${about}` : ""}${links ? ", links" : ""}: seeds ${from} to ${from + count - 1}, ${length} steps each: ` +
      `${failed.length} failed, ${returned.length} had a dismissed conflict return, in ${((performance.now() - started) / 1000).toFixed(0)} s`,
  );
  console.log(JSON.stringify(stats));
  for (const [seed, why] of failed.sort(([a], [b]) => a - b))
    console.log(`  ${seed}: ${why}`);
  if (returned.length > 0)
    console.log(`  returned: ${returned.sort((a, b) => a - b).join(" ")}`);
  process.exit(failed.length > 0 ? 1 : 0);
}
