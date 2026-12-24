/**
 * The server's database from outside: reads a file `wrangler d1 export` wrote,
 * makes a world again from its log, and compares that with the `records` rows
 * (docs/rebuild/sync.md). Reading a file means the database is seen as it was
 * at one moment, and that nothing here can change it.
 */
import { Database } from "bun:sqlite";
import { canonicalJson } from "../../src/storage/canonical";
import { serializeWorldFile } from "../../src/storage/world-file";
import { decodeBundle } from "../../src/sync/bundle";
import {
  changesBetween,
  type KeptWorld,
  liveWorld,
  recordOf,
  remember,
  stateOfWorld,
  worldOf,
} from "../../src/sync/combine/world";
import {
  type BundleRow,
  createJoiner,
  type Revision,
} from "../../src/sync/protocol";

export interface ServerWorld {
  readonly world: string;
  readonly name: string;
  readonly rev: number;
  /** Null while the first upload hasn't finished. */
  readonly finished: number | null;
}

/** The database in `sql`, the text of an export. */
export function loadDump(sql: string): Database {
  const db = new Database(":memory:");
  db.exec(sql);
  return db;
}

export const worldsIn = (db: Database): ServerWorld[] =>
  db
    .query<ServerWorld, []>(
      "SELECT world, name, rev, finished FROM worlds ORDER BY created_at, world",
    )
    .all();

/** What the log makes of Main, up to revision `to`, deleted records too. */
export async function rebuild(
  db: Database,
  world: string,
  to: number,
): Promise<KeptWorld> {
  const pushes = db
    .query<Revision, [string, number]>(
      "SELECT rev, device, first, last FROM pushes WHERE world = ? AND rev <= ? ORDER BY rev",
    )
    .all(world, to);
  let kept: KeptWorld = new Map();
  for (let rev = 1; rev <= to; rev++) {
    const push = pushes[rev - 1];
    if (push?.rev !== rev) throw new Error(`revision ${rev} is missing`);
    const rows = db
      .query<Omit<BundleRow, keyof Revision>, [string, number]>(
        "SELECT part, body FROM bundles WHERE world = ? AND rev = ? ORDER BY part",
      )
      .all(world, rev);
    if (rows.length === 0 || rows.some(({ part }, i) => part !== i))
      throw new Error(`revision ${rev}: part of its bundle is missing`);
    const text = rows.map(({ body }) => body).join("");
    const bundle = await decodeBundle(text, push);
    if (bundle.isErr())
      throw new Error(
        bundle.error.kind === "newer_app"
          ? `revision ${rev} needs a newer build than this checkout`
          : `${bundle.error.error.path}: ${bundle.error.error.reason}`,
      );
    const { entries, starts } = bundle.value;
    for (const entry of entries) {
      if (entry.version !== "main") continue;
      // A start has no changes of its own: it says all there is from there on.
      const state =
        entry.kind === "start" && starts.find(({ seq }) => seq === entry.seq);
      const records = state
        ? changesBetween(liveWorld(kept), worldOf(state.state))
        : entry.records;
      kept = remember(kept, [{ ...entry, records }]).world;
    }
  }
  return kept;
}

/** The `records` rows of Main, each joined, by `<collection>/<key>`. */
function storedRecords(db: Database, world: string) {
  interface Row {
    readonly collection: string;
    readonly key: string;
    readonly part: number;
    readonly deleted: number;
    readonly body: string;
  }
  const rows = db
    .query<Row, [string]>(
      "SELECT collection, key, part, deleted, body FROM records WHERE world = ? AND version = 'main' ORDER BY collection, key, part",
    )
    .all(world);
  return new Map(
    createJoiner<Row>()
      .add(rows, false)
      .map((row) => [`${row.collection}/${row.key}`, row]),
  );
}

export interface Comparison {
  /** How many records are the same in both. */
  readonly same: number;
  /** What differs, one line for each record. */
  readonly differences: readonly string[];
}

/** Compares a world's `records` rows with what its log says they should be. */
export async function compare(
  db: Database,
  { world, rev, finished }: ServerWorld,
): Promise<Comparison> {
  const said = await rebuild(db, world, rev);
  // What was deleted before sync was turned on was never sent as a record.
  const early = await rebuild(db, world, finished ?? rev);
  const stored = storedRecords(db, world);
  const differences: string[] = [];
  let same = 0;
  for (const [name, kept] of said) {
    const row = stored.get(name);
    stored.delete(name);
    if (!row) {
      if (!kept.deleted || !early.get(name)?.deleted)
        differences.push(`${name}: in the log, and not in the records`);
      continue;
    }
    if ((row.deleted === 1) !== (kept.deleted === true))
      differences.push(
        `${name}: ${kept.deleted ? "deleted" : "there"} by the log, and ${row.deleted ? "deleted" : "there"} in the records`,
      );
    else if (canonicalOf(row.body) !== canonicalJson(recordOf(kept)))
      differences.push(`${name}: says something else in the records`);
    else same += 1;
  }
  for (const name of stored.keys())
    differences.push(`${name}: in the records, and not in the log`);
  return { same, differences };
}

function canonicalOf(body: string): string | null {
  try {
    return canonicalJson(JSON.parse(body));
  } catch {
    return null;
  }
}

/** The world as revision `rev` left it, as a file the app imports. */
export async function worldFileAt(
  db: Database,
  world: string,
  rev: number,
): Promise<string> {
  const state = stateOfWorld(liveWorld(await rebuild(db, world, rev)));
  return serializeWorldFile({ ...state, requests: [] });
}
