/**
 * Tries a deployed sync server through its API, signed in as whoever the
 * token is for. From `app/`, with that token in SYNC_TOKEN (how to get one is
 * in docs/rebuild/sync.md, "Trying the live server"):
 *
 *   bun scripts/sync-live.ts <site> race [rounds]
 *   bun scripts/sync-live.ts <site> measure [world-file.json]
 *   bun scripts/sync-live.ts <site> bodies
 *   bun scripts/sync-live.ts <site> worlds
 *   bun scripts/sync-live.ts <site> record <world> <collection> <key>
 *   bun scripts/sync-live.ts <site> mend <world> <collection> <key> <record.json> [--unchecked]
 *
 * `race` sends two pushes at once and checks that one lands. `measure` makes
 * a world called "Sync trial" and prints the rows and time of each request.
 * `bodies` tries the bucket: it sends a request and reads it back.
 * `record` prints a record and why this build refuses it (of the one with API
 * keys, only its length), and `mend` adds a
 * revision that replaces it. `--unchecked` lets `mend` write a record this
 * build refuses, to try on a test world what a device then says.
 */
import { readFileSync } from "node:fs";
import type { JsonValue } from "../src/storage/types";
import { listWorlds } from "../src/sync/client";
import { createFetchTransport } from "../src/sync/transport";
import {
  bodies,
  measure,
  measuring,
  mend,
  race,
  readRecord,
  report,
  shown,
  value,
} from "./sync-server/live";

const token = process.env.SYNC_TOKEN;
const args = process.argv.slice(2).filter((arg) => arg !== "--unchecked");
const unchecked = process.argv.includes("--unchecked");
const [site, command, ...rest] = args;
const usage = (): never => {
  console.error(
    "SYNC_TOKEN=<token> bun scripts/sync-live.ts <site> race [rounds] | measure [world-file.json] | bodies | worlds | record <world> <collection> <key> | mend <world> <collection> <key> <record.json> [--unchecked]",
  );
  process.exit(2);
};
if (!token || !site || !URL.canParse(site)) usage();

const meter = measuring((url, init) =>
  fetch(url, {
    ...init,
    headers: { ...(init.headers as object), "cf-access-token": token ?? "" },
  }),
);
const transport = createFetchTransport({
  fetch: meter.fetch,
  origin: new URL(site as string).origin,
});

try {
  if (command === "race") {
    const rounds = Number(rest[0] ?? 10);
    const { world, firstWon } = await race(transport, rounds);
    console.log(
      `${rounds} rounds: one push landed and one was refused each time. The one sent first won ${firstWon}. World ${world}.`,
    );
  } else if (command === "measure") {
    const file =
      rest[0] === undefined ? undefined : readFileSync(rest[0], "utf8");
    const world = await measure(transport, meter.phase, 10, file);
    for (const line of report(meter.calls)) console.log(line);
    console.log(`World ${world}, "Sync trial".`);
  } else if (command === "bodies") {
    const world = await bodies(transport);
    console.log(`A request went to the bucket and came back. World ${world}.`);
  } else if (command === "worlds") {
    for (const { world, name, rev } of await value(listWorlds(transport)))
      console.log(`${world}  revision ${rev}  ${name}`);
  } else if (command === "record" && rest.length === 3) {
    const [world, collection, key] = rest as [string, string, string];
    const found = await readRecord(transport, world, collection, key);
    console.log(shown(found.held));
    console.error(found.problem ?? "This build accepts it.");
  } else if (command === "mend" && rest.length === 4) {
    const [world, collection, key, file] = rest as [
      string,
      string,
      string,
      string,
    ];
    const record = JSON.parse(readFileSync(file, "utf8")) as JsonValue;
    const rev = await mend(transport, world, collection, key, record, {
      unchecked,
    });
    console.log(`Revision ${rev} replaces ${collection}/${key}.`);
  } else usage();
} catch (cause) {
  console.error(cause instanceof Error ? cause.message : String(cause));
  process.exit(1);
}
