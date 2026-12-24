/**
 * Whether the database has the schema this build's SQL is written for. A
 * deploy doesn't apply `app/migrations/`, so a build can go live before them.
 *
 * Imports here are relative: Wrangler bundles this file with the Worker.
 */
import type { D1Database } from "./worlds";

/** The newest file of `app/migrations/`, which a test holds this to. */
export const NEWEST_MIGRATION = "0003_bodies.sql";

/** The databases seen to have it. A schema never goes back. */
const current = new WeakSet<D1Database>();

/** The migration `db` still needs, or null when it has them all. */
export async function missingMigration(db: D1Database): Promise<string | null> {
  if (current.has(db)) return null;
  // Wrangler lists here what it has applied, and makes the table itself.
  const table = db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'd1_migrations'",
  );
  const [made] = await db.batch([table]);
  if (!made?.results.length) return NEWEST_MIGRATION;
  const [applied] = await db.batch([
    db
      .prepare("SELECT name FROM d1_migrations WHERE name = ?1")
      .bind(NEWEST_MIGRATION),
  ]);
  if (!applied?.results.length) return NEWEST_MIGRATION;
  current.add(db);
  return null;
}
