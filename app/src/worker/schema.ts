/**
 * Whether the database has the schema a request's SQL is written for. A
 * deploy doesn't apply `app/migrations/`, so a build can go live before them.
 * Only what needs a missing migration is refused, so that writing goes on
 * syncing while the rest waits.
 *
 * Imports here are relative: Wrangler bundles this file with the Worker.
 */
import { BODY_ROUTE } from "../sync/protocol";
import type { D1Database } from "./worlds";

/**
 * The newest file of `app/migrations/` that signing in and syncing writing
 * need. A test fails while the newest of all is neither this nor the next.
 */
export const WRITING_MIGRATION = "0002_people.sql";
/** The newest that the requests and sessions need. */
export const BODIES_MIGRATION = "0003_bodies.sql";

/** What of the API needs the second. */
const BODY_OPERATIONS: readonly string[] = [BODY_ROUTE, "device", "bodies"];

/** The databases seen to have each. A schema never goes back. */
const current = new Map<string, WeakSet<D1Database>>();

/**
 * The migration `db` still needs before it can answer `operation`, or null
 * when it can. Wrangler applies them in order, so one stands for all before it.
 */
export async function missingMigration(
  db: D1Database,
  operation: string,
): Promise<string | null> {
  const needed = BODY_OPERATIONS.includes(operation)
    ? BODIES_MIGRATION
    : WRITING_MIGRATION;
  const seen = current.get(needed) ?? new WeakSet();
  current.set(needed, seen);
  if (seen.has(db)) return null;
  // Wrangler lists here what it has applied, and makes the table itself.
  const table = db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'd1_migrations'",
  );
  const [made] = await db.batch([table]);
  if (!made?.results.length) return needed;
  const [applied] = await db.batch([
    db.prepare("SELECT name FROM d1_migrations WHERE name = ?1").bind(needed),
  ]);
  if (!applied?.results.length) return needed;
  seen.add(db);
  return null;
}
