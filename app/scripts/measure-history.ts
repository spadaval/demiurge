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
import { fileURLToPath } from "node:url";
import { openChrome } from "./chrome";
import type { DayResult } from "./measure-history/page";

/** The build that was live before the change log. */
const BEFORE = "2d6935f1";
/** Writing days in the year. */
const YEAR_DAYS = 300;
const SAMPLE_DAYS = [10, 150, 290];
const SCENES = [2000, 10_000];
const SAVES = 150;
const ROUNDS = 3;

const app = fileURLToPath(new URL("../", import.meta.url));

async function bundle(root: string, logs: boolean): Promise<string> {
  const built = await Bun.build({
    entrypoints: [join(app, "scripts/measure-history/page.ts")],
    target: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "measured-build",
        setup(build) {
          // The page is the same; the app under it is `root`'s.
          build.onResolve({ filter: /^~\// }, ({ path }) =>
            path === "~/storage/origin" && !logs
              ? { path, namespace: "no-log" }
              : { path: `${join(root, "src", path.slice(2))}.ts` },
          );
          build.onLoad({ filter: /.*/, namespace: "no-log" }, () => ({
            contents: "export const recordedAs = (storage) => storage;",
            loader: "js",
          }));
          // As vite.config.ts does.
          build.onLoad(
            { filter: /isomorphic-git\/index\.js$/ },
            async ({ path }) => ({
              contents: `import { Buffer } from "buffer/";\n${await Bun.file(path).text()}`,
              loader: "js",
            }),
          );
        },
      },
    ],
  });
  if (!built.success) throw new AggregateError(built.logs, "The build failed");
  const [output] = built.outputs;
  if (!output) throw new Error("The build wrote nothing");
  return output.text();
}

/** A page of `script`, in a Chrome of its own with empty storage. */
async function run<T>(
  script: string,
  use: (call: (code: string) => Promise<unknown>) => Promise<T>,
): Promise<T> {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (request) =>
      new URL(request.url).pathname === "/page.js"
        ? new Response(script, {
            headers: { "Content-Type": "text/javascript" },
          })
        : new Response(
            '<!doctype html><meta charset="utf-8"><script type="module" src="/page.js"></script>',
            { headers: { "Content-Type": "text/html" } },
          ),
  });
  const chrome = await openChrome(server.url.href, "800,600");
  try {
    await chrome.page.until("!!window.measureHistory", "the page to load");
    return await use((code) => chrome.page.evaluate(`measureHistory.${code}`));
  } finally {
    await chrome.close();
    server.stop(true);
  }
}

const median = (items: readonly number[]) => {
  const sorted = [...items].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
};
const sum = (items: readonly number[]) => items.reduce((a, b) => a + b, 0);
const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;
const ms = (time: number) => `${time.toFixed(1)} ms`;

const old = mkdtempSync(join(tmpdir(), "demiurge-before-"));
try {
  const archive = Bun.spawnSync(
    ["sh", "-c", `git archive ${BEFORE} src | tar -x -C "$1"`, "sh", old],
    { cwd: app },
  );
  if (archive.exitCode !== 0) throw new Error(archive.stderr.toString());
  symlinkSync(join(app, "node_modules"), join(old, "node_modules"));

  const words = JSON.stringify(
    (await Bun.file(join(app, "../docs/philosophy.md")).text())
      .split(/[^\p{L}'’]+/u)
      .filter(Boolean),
  );
  const [now, before] = await Promise.all([
    bundle(app, true),
    bundle(old, false),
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
