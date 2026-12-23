/**
 * Measures what sync costs (docs/rebuild/sync.md, "What it costs"): what a
 * year of heavy writing takes on the server, the rows a day of it writes, what
 * one save sends, and what a new device downloads.
 *
 *     bun run measure:sync
 *
 * The devices are pages in headless Chrome with the app's own storage and
 * client, writing the days `measure:history` writes with a sync after every
 * save, which is as often as a device could. The server is the Worker's own
 * handler here, with SQLite standing in for D1.
 */
import { gzipSync } from "node:zlib";
import { inProcessWorker, sqliteD1 } from "../src/worker/testing";
import {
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
import type { SyncDay } from "./measure-sync/page";

const TABLES = ["worlds", "pushes", "bundles", "records"] as const;
/** Index entries D1 counts as written, beside the row, for each new row. */
const INDEXES = { worlds: 2, pushes: 2, bundles: 1, records: 1 };

interface Call {
  readonly phase: string;
  readonly operation: string;
  readonly asked: number;
  readonly answered: number;
  /** What an answer takes once compressed, as Cloudflare sends JSON. */
  readonly compressed: number;
  readonly took: number;
}

function openServer() {
  const db = sqliteD1();
  const worker = inProcessWorker(undefined, { db });
  const number = (sql: string) =>
    Number(Object.values(db.sqlite.query(sql).get() ?? {})[0] ?? 0);
  const measured = () => {
    const rows = TABLES.map((t) => number(`SELECT COUNT(*) FROM ${t}`));
    return {
      size:
        number("SELECT page_count FROM pragma_page_count") *
        number("SELECT page_size FROM pragma_page_size"),
      written:
        number("SELECT total_changes()") +
        sum(TABLES.map((table, i) => INDEXES[table] * (rows[i] ?? 0))),
      records: number("SELECT SUM(LENGTH(body)) FROM records"),
    };
  };
  const calls: Call[] = [];
  const at: Record<string, ReturnType<typeof measured>> = {};
  let phase = "";
  const answer = (request: Request, path: string) => {
    if (path.startsWith("/phase/")) {
      phase = path.slice("/phase/".length);
      at[phase] = measured();
      return Promise.resolve(new Response());
    }
    if (!path.startsWith("/api/sync/")) return null;
    return (async () => {
      const during = phase;
      const body = await request.text();
      const started = performance.now();
      const response = await worker.fetch(request.url, {
        method: "POST",
        body,
      });
      const text = await response.text();
      const took = performance.now() - started;
      calls.push({
        phase: during,
        operation: path.slice("/api/sync/".length),
        asked: Buffer.byteLength(body),
        answered: Buffer.byteLength(text),
        compressed: gzipSync(text).length,
        took,
      });
      return new Response(text, response);
    })();
  };
  return { answer, calls, at };
}

const kb = (bytes: number) => `${(bytes / 1000).toFixed(1)} KB`;
const script = await bundle("measure-sync/page.ts");
const words = await loadWords();
const days = await Promise.all(
  SAMPLE_DAYS.map(async (day) => {
    const server = openServer();
    const result = (await run(
      script,
      (call) => call(`syncDay(${day}, ${words})`),
      server.answer,
    )) as SyncDay;
    return { day, result, ...server };
  }),
);

const grown: number[] = [];
const downloaded: number[] = [];
const fetched: number[] = [];
const revisions: number[] = [];
for (const { day, result, calls, at } of days) {
  const during = (phase: string) =>
    calls.filter((call) => call.phase === phase);
  const total = (phase: string, pick: (call: Call) => number) =>
    sum(during(phase).map(pick));
  const pushes = during("day").filter(({ operation }) => operation === "push");
  const start = at.day;
  const end = at.records;
  if (!start || !end) throw new Error("The page skipped a part");
  // A day also adds its scene to the records, once in the year.
  grown.push(end.size - start.size);
  revisions.push(pushes.length);
  const first = during("upload").filter((c) => c.operation === "push");
  // The log fetched includes the first upload's, which isn't the day's.
  const uploaded = sum(first.map(({ asked }) => asked));
  downloaded.push(total("log", ({ answered }) => answered) - uploaded);
  fetched.push(result.log);
  console.log(
    `day ${day}: ${result.saves} saves, ${pushes.length} pushes, ${end.written - start.written} rows written, server grew ${mb(end.size - start.size)}`,
  );
  console.log(
    `  one save sends ${kb(median(pushes.map((c) => c.asked)))} at the median, ${kb(Math.max(...pushes.map((c) => c.asked)))} at most;`,
    `a sync takes ${ms(median(result.syncs))}, the server's part of a push ${ms(median(pushes.map((c) => c.took)))}, ${ms(Math.max(...pushes.map((c) => c.took)))} at most`,
  );
  console.log(
    `  first upload: ${mb(total("upload", (c) => c.asked))}, ${end.written && at.day ? at.day.written - (at.upload?.written ?? 0) : 0} rows, ${ms(result.upload)}, the server's longest answer ${ms(Math.max(...during("upload").map((c) => c.took)))}`,
  );
  console.log(
    `  opening on a new device: records ${mb(total("records", (c) => c.answered))} (${mb(total("records", (c) => c.compressed))} compressed) in ${during("records").length} requests, ${ms(result.records)};`,
    `log ${mb(total("log", (c) => c.answered))} (${mb(total("log", (c) => c.compressed))} compressed) in ${during("log").length} requests, ${ms(result.log)}`,
  );
}
const year = (perDay: readonly number[]) =>
  (sum(perDay) / perDay.length) * YEAR_DAYS;
console.log(
  `a year: server ${mb(year(grown))}, ${Math.round(year(revisions))} pushes, a new device's log ${mb(year(downloaded))}, at most ${(year(fetched) / 1000).toFixed(0)} s here`,
);
