/**
 * Checks and restores synced worlds from an export of the server's database.
 * It changes nothing on the server. From `app/`:
 *
 *   bunx wrangler d1 export demiurge --env ink --remote --output <dump.sql> \
 *     --table worlds --table pushes --table bundles --table records
 *   bun scripts/sync-server.ts check <dump.sql> [world]
 *   bun scripts/sync-server.ts restore <dump.sql> <world> <file.json> [revision]
 *
 * `check` makes each world again from its log and compares that with its
 * `records` rows; it exits with 1 if any differ. `restore` writes a world as
 * its log says it was, now or at a revision, to a file for the app's import.
 * Neither shows a record's text, and the file has no model settings or keys.
 * A dump holds everything anybody wrote: keep it out of the repository.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseWorldFile } from "../src/storage/world-file";
import { compare, loadDump, worldFileAt, worldsIn } from "./sync-server/dump";

const USAGE = `check <dump.sql> [world]
restore <dump.sql> <world> <file.json> [revision]`;

const fail = (message: string, code = 1): never => {
  console.error(message);
  process.exit(code);
};

const [command, dump, id, out, at] = process.argv.slice(2);
if (dump === undefined || !["check", "restore"].includes(command ?? ""))
  fail(USAGE, 2);
const db = loadDump(readFileSync(dump as string, "utf8"));
const worlds = worldsIn(db);
const chosen = worlds.filter(({ world }) => id === undefined || world === id);
if (id !== undefined && chosen.length === 0)
  fail(
    `No world ${id}. There are: ${worlds.map((w) => `${w.world} (${w.name})`).join(", ")}`,
  );

if (command === "check") {
  let wrong = 0;
  for (const world of chosen) {
    const title = `${world.world} (${world.name}), revision ${world.rev}`;
    if (world.finished === null) {
      console.log(`${title}: not checked, its first upload hasn't finished`);
      continue;
    }
    try {
      const { same, differences } = await compare(db, world);
      console.log(
        `${title}: ${same} records are what the log says, ${differences.length} aren't`,
      );
      for (const difference of differences) console.log(`  ${difference}`);
      wrong += differences.length;
    } catch (cause) {
      wrong += 1;
      console.log(`${title}: the log can't be read: ${String(cause)}`);
    }
  }
  process.exit(wrong > 0 ? 1 : 0);
}

const [world] = chosen;
if (!world || id === undefined || out === undefined) fail(USAGE, 2);
else {
  const rev = at === undefined ? world.rev : Number(at);
  if (!Number.isInteger(rev) || rev < 1 || rev > world.rev)
    fail(`Revisions of this world go from 1 to ${world.rev}.`);
  if (existsSync(out)) fail(`${out} is there already.`);
  const text = await worldFileAt(db, world.world, rev);
  const problem = parseWorldFile(text);
  if (problem.isErr())
    fail(
      `The app wouldn't import revision ${rev}: ${JSON.stringify(problem.error)}. Try an earlier one.`,
    );
  writeFileSync(out, text);
  console.log(`Wrote ${world.name} at revision ${rev} to ${out}.`);
}
