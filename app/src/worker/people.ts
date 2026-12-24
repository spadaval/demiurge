/**
 * Who somebody is, whatever address they sign in with (`app/migrations/`).
 * Cloudflare Access names people by email, which can change and can be given
 * to somebody else, so nothing is stored under it but the ID it leads to.
 *
 * Imports here are relative: Wrangler bundles this file with the Worker.
 */
import type { D1Database } from "./worlds";

/** The person `email` signs in as, made the first time it does. */
export async function personOf(
  db: D1Database,
  email: string,
  now: () => number = Date.now,
): Promise<string> {
  const find = db
    .prepare("SELECT person FROM sign_ins WHERE email = ?1")
    .bind(email);
  const personIn = (rows: unknown[] | undefined) =>
    (rows as { person: string }[] | undefined)?.[0]?.person;
  const known = personIn((await db.batch([find]))[0]?.results);
  if (known !== undefined) return known;
  // Two first requests can run at once. Each batch is one transaction, so the
  // second finds the address taken, makes nobody, and reads the first's.
  const person = crypto.randomUUID();
  const [, , found] = await db.batch([
    db
      .prepare(
        `INSERT INTO people (person, created_at) SELECT ?1, ?2
         WHERE NOT EXISTS (SELECT 1 FROM sign_ins WHERE email = ?3)`,
      )
      .bind(person, now(), email),
    db
      .prepare(
        `INSERT INTO sign_ins (email, person) SELECT ?1, ?2
         WHERE NOT EXISTS (SELECT 1 FROM sign_ins WHERE email = ?1)`,
      )
      .bind(email, person),
    find,
  ]);
  const made = personIn(found?.results);
  if (made === undefined) throw new Error("the person was not stored");
  return made;
}
