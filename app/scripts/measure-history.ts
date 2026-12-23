/**
 * Measures what the change log costs (docs/rebuild/history.md, "What it
 * costs"): its size after a year of heavy writing beside the snapshots and Git
 * objects kept for the same writing, and the time it adds to saving a scene.
 *
 *     bun run measure:history
 *
 * Both halves run in headless Chrome, over the real storage, checkpoints and
 * snapshot rule. It writes whole days from
 * the start, the middle and the end of one and takes their average: a day's
 * cost depends on the scene being written and on how much the world holds.
 * The time is compared with the last build that had no change log, taken from
 * Git, in turns with this one so that both meet the same machine.
 */
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  app,
  bundle,
  loadWords,
  mb,
  median,
  ms,
  run,
  SAMPLE_DAYS,
  sum,
  YEAR_DAYS,
} from "./measure-history/browser";
import type { DayResult } from "./measure-history/page";

/** The build that was live before the change log. */
const BEFORE = "2d6935f1";
const SCENES = [2000, 10_000];
const SAVES = 150;
const ROUNDS = 3;

const old = mkdtempSync(join(tmpdir(), "demiurge-before-"));
try {
  const archive = Bun.spawnSync(
    ["sh", "-c", `git archive ${BEFORE} src | tar -x -C "$1"`, "sh", old],
    { cwd: app },
  );
  if (archive.exitCode !== 0) throw new Error(archive.stderr.toString());
  symlinkSync(join(app, "node_modules"), join(old, "node_modules"));

  const words = await loadWords();
  const [now, before] = await Promise.all([
    bundle("measure-history/page.ts"),
    bundle("measure-history/page.ts", old, false),
  ]);

  // Sizes don't depend on how busy the machine is, so the days run together.
  // They are the bytes the app stores, before any compression by the browser.
  const days = await Promise.all(
    SAMPLE_DAYS.map((day) =>
      run(
        now,
        async (call) => (await call(`writeDay(${day}, ${words})`)) as DayResult,
      ),
    ),
  );
  const a = (pick: (day: DayResult) => number) =>
    (sum(days.map(pick)) / days.length) * YEAR_DAYS;
  const store = (day: DayResult, test: (name: string) => boolean) =>
    sum(
      Object.entries(day.grew)
        .filter(([name]) => test(name))
        .map(([, size]) => size),
    );
  const log = (day: DayResult) => store(day, (name) => /^history/.test(name));
  const snapshots = (day: DayResult) =>
    store(day, (name) => /^snapshot/.test(name));
  const git = (day: DayResult) =>
    store(day, (name) => name === "revisions" || name === "gitObjects");
  for (const day of days) {
    console.log(
      `day ${day.day}: ${day.saves} saves, ${day.checkpoints} checkpoints, ${day.snapshots} snapshots;`,
      `log ${mb(log(day))}, snapshots ${mb(snapshots(day))}, Git ${mb(git(day))}`,
    );
    console.log("   ", JSON.stringify(day.grew));
  }
  console.log(
    `a year: log ${mb(a(log))}, snapshots ${mb(a(snapshots))}, Git ${mb(a(git))}`,
  );

  const times = new Map<string, { now: number[]; before: number[] }>();
  for (let round = 0; round < ROUNDS; round++) {
    for (const [which, script] of [
      ["before", before],
      ["now", now],
    ] as const) {
      await run(script, async (call) => {
        for (const length of SCENES) {
          const key = `${length} words`;
          const both = times.get(key) ?? { now: [], before: [] };
          times.set(key, both);
          both[which].push(
            ...((await call(
              `timeSaves(${length}, ${SAVES}, ${words})`,
            )) as number[]),
          );
        }
      });
    }
  }
  for (const [scene, time] of times)
    console.log(
      `saving a scene of ${scene}: ${ms(median(time.before))} before, ${ms(median(time.now))} now (${ms(median(time.now) - median(time.before))} longer at the median)`,
    );
} finally {
  rmSync(old, { recursive: true, force: true });
}
