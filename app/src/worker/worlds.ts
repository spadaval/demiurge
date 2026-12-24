/**
 * Every synced world, in one D1 database (`app/migrations/`). It answers the
 * operations of `src/sync/protocol.ts` for one person (`people.ts`); the
 * rules are in `docs/rebuild/sync.md`.
 *
 * D1 has no transaction across round trips, so a condition on what the
 * database holds has to be SQL in the batch that depends on it. Here a
 * condition that fails gives null for a column that can't be null, and the
 * failed statement takes the whole batch back.
 *
 * Imports here are relative: Wrangler bundles this file with the Worker.
 */
import {
  type BundleRow,
  checkRequest,
  isSyncOperation,
  type ListedWorld,
  PAGE_LENGTH,
  PAGE_ROWS,
  type RecordRow,
  type Revision,
  type SentRecord,
  type SyncOperation,
  type SyncRequest,
  type SyncResponse,
  splitText,
} from "../sync/protocol";

/** The parts of Cloudflare's D1 binding this Worker uses. */
export interface D1Statement {
  bind(...values: (string | number | null)[]): D1Statement;
}
export interface D1Result {
  readonly results: unknown[];
  readonly meta?: {
    readonly rows_read?: number;
    readonly rows_written?: number;
  };
}
export interface D1Database {
  prepare(sql: string): D1Statement;
  /** Runs `statements` in order as one transaction. */
  batch(statements: D1Statement[]): Promise<D1Result[]>;
}

/** An answer that isn't the operation's own. */
class Refusal extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** The same for a world that isn't there and one that is somebody else's. */
const unknownWorld = () => new Refusal(404, "no such world");

type Handlers = {
  [Op in SyncOperation]: (
    request: SyncRequest<Op>,
  ) => Promise<SyncResponse<Op>>;
};

function open(db: D1Database, owner: string, now: () => number): Handlers {
  const sql = (text: string, ...values: (string | number | null)[]) =>
    db.prepare(text).bind(...values);
  /** Runs statements as one transaction. The rows of each are trusted. */
  const run = async (...statements: D1Statement[]) =>
    (await db.batch(statements)).map(({ results }) => results);
  const read = async <Row>(statement: D1Statement) =>
    (await run(statement))[0] as Row[];

  /**
   * Refuses a world that isn't this person's. A world never changes hands
   * and is never deleted, so what follows needn't ask again.
   */
  const find = async (world: string) => {
    const [found] = await read<{ rev: number; finished: number | null }>(
      sql(
        "SELECT rev, finished FROM worlds WHERE world = ?1 AND owner = ?2",
        world,
        owner,
      ),
    );
    if (!found) throw unknownWorld();
    return found;
  };
  /** A world other devices may read: one whose first upload has finished. */
  const findFinished = async (world: string) => {
    const found = await find(world);
    if (found.finished === null) throw unknownWorld();
    return found;
  };

  const store = (
    world: string,
    version: string,
    /** What gives the revision the records are at. */
    rev: number,
    records: readonly SentRecord[],
  ) =>
    records.flatMap(({ collection, key, json, deleted }) => {
      const parts = splitText(json);
      return [
        ...parts.map((body, part) =>
          sql(
            `INSERT INTO records (world, version, collection, key, part, rev, deleted, size, body)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT (world, version, collection, key, part)
             DO UPDATE SET rev = excluded.rev, deleted = excluded.deleted, size = excluded.size, body = excluded.body`,
            world,
            version,
            collection,
            key,
            part,
            rev,
            deleted ? 1 : 0,
            body.length,
            body,
          ),
        ),
        // The rest of a longer text the record had before.
        sql(
          `DELETE FROM records WHERE world = ?1 AND version = ?2
           AND collection = ?3 AND key = ?4 AND part >= ?5`,
          world,
          version,
          collection,
          key,
          parts.length,
        ),
      ];
    });

  /**
   * One page of the rows of `table` that `where` picks, in the order of `key`,
   * and whether there are more. Everything the answer says has to come from one
   * batch: between two, a push can change what the first one read. So SQL
   * works out what fits, from the sizes alone, and reads only those bodies.
   */
  const page = async <Row, Also = never>(
    options: {
      readonly table: string;
      readonly key: string;
      readonly where: string;
      /** The rows of the page, given its keys as `page`; ends in a `WHERE`. */
      readonly select: string;
      readonly values: readonly (string | number)[];
    },
    ...also: D1Statement[]
  ): Promise<{ rows: Row[]; more: boolean; also: Also[] }> => {
    const { table, key, where, select, values } = options;
    const [rows, count, ...rest] = await run(
      sql(
        `WITH sized AS (
           SELECT ${key}, size FROM ${table} WHERE ${where}
           ORDER BY ${key} LIMIT ${PAGE_ROWS}
         ), page AS (
           SELECT ${key}, ROW_NUMBER() OVER (ORDER BY ${key}) AS place,
             SUM(size) OVER (ORDER BY ${key}) AS length FROM sized
         )
         ${select} AND (page.place = 1 OR page.length <= ${PAGE_LENGTH})
         ORDER BY page.place`,
        ...values,
      ),
      sql(
        `SELECT COUNT(*) AS found FROM (
           SELECT 1 FROM ${table} WHERE ${where} LIMIT ${PAGE_ROWS + 1}
         )`,
        ...values,
      ),
      ...also,
    );
    const [{ found }] = count as [{ found: number }];
    return {
      rows: rows as Row[],
      more: (rows as Row[]).length < found,
      also: rest.map(([first]) => first as Also),
    };
  };

  return {
    async list() {
      return {
        worlds: await read<ListedWorld>(
          sql(
            `SELECT world, name, rev, created_at AS createdAt, changed_at AS changedAt
             FROM worlds WHERE owner = ?1 AND finished IS NOT NULL
             ORDER BY changed_at DESC, world`,
            owner,
          ),
        ),
      };
    },

    async create({ token, name }) {
      const [, found] = await run(
        sql(
          `INSERT INTO worlds (world, owner, token, name, rev, finished, created_at, changed_at)
           VALUES (?1, ?2, ?3, ?4, 0, NULL, ?5, ?5)
           ON CONFLICT (owner, token) DO NOTHING`,
          crypto.randomUUID(),
          owner,
          token,
          name,
          now(),
        ),
        sql(
          "SELECT world FROM worlds WHERE owner = ?1 AND token = ?2",
          owner,
          token,
        ),
      );
      const [made] = found as { world: string }[];
      if (!made) throw new Error("the world was not stored");
      return made;
    },

    async status({ world, device }) {
      // One statement, so that `held` is as `rev` left it.
      const [found] = await read<SyncResponse<"status">>(
        sql(
          `SELECT rev, finished, (
             SELECT COALESCE(MAX(last), 0) FROM pushes
             WHERE world = ?1 AND device = ?3
           ) AS held FROM worlds WHERE world = ?1 AND owner = ?2`,
          world,
          owner,
          device,
        ),
      );
      if (!found) throw unknownWorld();
      return found;
    },

    async push(request) {
      const { world, base, device, follows, first, last, version } = request;
      await find(world);
      if (last < first) throw new Refusal(400, "last: expected first or more");
      const rev = base + 1;
      const at = now();
      try {
        await run(
          // `rev` is null, and so refused, unless the world is still at
          // `base` and `first` goes on from this device's last entry. A
          // device the server doesn't know goes on from the one it was.
          sql(
            `INSERT INTO pushes (world, rev, device, first, last, at)
             VALUES (?1, (
               SELECT rev + 1 FROM worlds WHERE world = ?1 AND rev = ?2
               AND ?4 = 1 + COALESCE(
                 (SELECT MAX(last) FROM pushes WHERE world = ?1 AND device = ?3),
                 (SELECT MIN(MAX(last), ?8) FROM pushes WHERE world = ?1 AND device = ?7),
                 0
               )
             ), ?3, ?4, ?5, ?6)`,
            world,
            base,
            device,
            first,
            last,
            at,
            follows?.device ?? null,
            follows?.seq ?? 0,
          ),
          sql(
            "UPDATE worlds SET rev = ?2, changed_at = ?3 WHERE world = ?1",
            world,
            rev,
            at,
          ),
          ...splitText(request.bundle).map((body, part) =>
            sql(
              `INSERT INTO bundles (world, rev, part, size, body)
               VALUES (?1, ?2, ?3, ?4, ?5)`,
              world,
              rev,
              part,
              body.length,
              body,
            ),
          ),
          ...store(world, version, rev, request.records),
        );
      } catch (cause) {
        // Which it was can't be told from D1's message for certain. A push
        // that would still fit was stopped by something else.
        const held = async (of: string) =>
          (await this.status({ world, device: of })).held;
        const mine = await held(device);
        const from =
          mine > 0 || follows === null
            ? mine
            : Math.min(await held(follows.device), follows.seq);
        const { rev: newest } = await find(world);
        if (newest === base && first === from + 1) throw cause;
        throw new Refusal(
          409,
          `the push doesn't go on from revision ${newest} and entry ${from}`,
        );
      }
      return { rev };
    },

    async upload({ world, version, records }) {
      const { finished, rev } = await find(world);
      const refusal = new Refusal(409, "the first upload has finished");
      if (finished !== null) throw refusal;
      try {
        await run(
          // Null, and so refused, once the upload has finished.
          sql(
            `UPDATE worlds SET rev = CASE WHEN finished IS NULL THEN rev END
             WHERE world = ?1`,
            world,
          ),
          ...store(world, version, rev, records),
        );
      } catch (cause) {
        if ((await find(world)).finished === null) throw cause;
        throw refusal;
      }
      return {};
    },

    async finish({ world, device, last, records }) {
      await find(world);
      await run(
        sql(
          `UPDATE worlds SET finished = rev WHERE world = ?1 AND finished IS NULL
           AND ?2 = (SELECT COUNT(*) FROM records WHERE world = ?1 AND part = 0)
           AND ?3 = (SELECT MAX(last) FROM pushes WHERE world = ?1 AND device = ?4)`,
          world,
          records,
          last,
          device,
        ),
      );
      const { finished } = await find(world);
      if (finished === null)
        throw new Refusal(409, "the first upload isn't complete");
      return {
        rev: finished,
        revisions: await read<Revision>(
          sql(
            `SELECT rev, device, first, last FROM pushes
             WHERE world = ?1 AND rev <= ?2 ORDER BY rev`,
            world,
            finished,
          ),
        ),
      };
    },

    async pull({ world, after, through }) {
      await findFinished(world);
      const { rows, more } = await page<BundleRow>({
        table: "bundles",
        key: "rev, part",
        where: "world = ?1 AND (rev, part) > (?2, ?3) AND rev <= ?4",
        select: `SELECT rev, part, b.body, p.device, p.first, p.last FROM page
          JOIN bundles b USING (rev, part) JOIN pushes p USING (world, rev)
          WHERE world = ?1`,
        values: [
          world,
          after.rev,
          after.part,
          through ?? Number.MAX_SAFE_INTEGER,
        ],
      });
      return { rows, more };
    },

    async device({ world, device, name }) {
      await find(world);
      await run(
        sql(
          `INSERT INTO devices (world, device, name) VALUES (?1, ?2, ?3)
           ON CONFLICT (world, device) DO UPDATE SET name = excluded.name`,
          world,
          device,
          name,
        ),
      );
      return {};
    },

    async bodies({ world, collection, key, under }) {
      await findFinished(world);
      const [bodies, devices] = await run(
        sql(
          `SELECT key, device FROM bodies
           WHERE world = ?1 AND collection = ?2 AND key >= ?3 AND key ${under ? "<" : "<="} ?4
           ORDER BY key, at DESC`,
          world,
          collection,
          // "0" comes right after "/".
          ...(under ? [`${key}/`, `${key}0`] : [key, key]),
        ),
        sql("SELECT device, name FROM devices WHERE world = ?1", world),
      );
      return { bodies, devices } as SyncResponse<"bodies">;
    },

    async records({ world, version, after }) {
      await findFinished(world);
      const { rows, more, also } = await page<
        Omit<RecordRow, "deleted"> & { deleted: number },
        { rev: number }
      >(
        {
          table: "records",
          key: "collection, key, part",
          where: `world = ?1 AND version = ?2
            AND (collection, key, part) > (?3, ?4, ?5)`,
          select: `SELECT collection, key, part, r.deleted, r.body FROM page
            JOIN records r USING (collection, key, part)
            WHERE r.world = ?1 AND r.version = ?2`,
          values: [
            world,
            version,
            after?.collection ?? "",
            after?.key ?? "",
            after?.part ?? -1,
          ],
        },
        sql("SELECT rev FROM worlds WHERE world = ?1", world),
      );
      return {
        rev: also[0]?.rev ?? 0,
        rows: rows.map((row) => ({ ...row, deleted: row.deleted === 1 })),
        more,
      };
    },
  };
}

const answer = (body: unknown, status = 200) => Response.json(body, { status });

/** Answers one `POST /api/sync/<operation>` from the person `owner`. */
export async function handleSync(
  request: Request,
  operation: string,
  db: D1Database,
  owner: string,
  now: () => number = Date.now,
): Promise<Response> {
  if (!isSyncOperation(operation))
    return answer({ error: "no such sync operation" }, 404);
  if (request.method !== "POST") return answer({ error: "use POST" }, 405);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return answer({ error: "the body is not JSON" }, 400);
  }
  const handlers = open(db, owner, now);
  const respond = async <Op extends SyncOperation>(op: Op) => {
    const checked = checkRequest(op, body);
    if (checked.isErr()) {
      const { path, reason } = checked.error;
      return answer({ error: `${path}: ${reason}` }, 400);
    }
    return answer(await handlers[op](checked.value));
  };
  try {
    return await respond(operation);
  } catch (cause) {
    if (cause instanceof Refusal)
      return answer({ error: cause.message }, cause.status);
    const reason = cause instanceof Error ? cause.message : String(cause);
    return answer({ error: `the sync database failed: ${reason}` }, 500);
  }
}
