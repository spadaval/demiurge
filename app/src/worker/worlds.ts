/**
 * Every synced world, in one D1 database (`app/migrations/`). It answers the
 * operations of `src/sync/protocol.ts` for the identity Access names; the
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
   * Refuses a world that isn't this identity's. A world never changes hands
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
    records.flatMap(({ collection, key, json }) => {
      const parts = json === null ? [] : splitText(json);
      return [
        ...parts.map((body, part) =>
          sql(
            `INSERT INTO records (world, version, collection, key, part, rev, size, body)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT (world, version, collection, key, part)
             DO UPDATE SET rev = excluded.rev, size = excluded.size, body = excluded.body`,
            world,
            version,
            collection,
            key,
            part,
            rev,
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
   * How many of the rows whose sizes are `sizes` make a page. Sizes are read
   * first, so that the database never reads bodies the page has no room for.
   */
  const fitting = (sizes: readonly { size: number }[]) => {
    let length = 0;
    let rows = 0;
    for (const { size } of sizes.slice(0, PAGE_ROWS)) {
      length += size;
      if (rows > 0 && length > PAGE_LENGTH) break;
      rows += 1;
    }
    return rows;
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
      const { rev, finished } = await find(world);
      const [last] = await read<{ held: number }>(
        sql(
          `SELECT COALESCE(MAX(last), 0) AS held FROM pushes
           WHERE world = ?1 AND device = ?2`,
          world,
          device,
        ),
      );
      return { rev, finished, held: last?.held ?? 0 };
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
      const place = [
        world,
        after.rev,
        after.part,
        through ?? Number.MAX_SAFE_INTEGER,
      ];
      const sizes = await read<{ rev: number; part: number; size: number }>(
        sql(
          `SELECT rev, part, size FROM bundles
           WHERE world = ?1 AND (rev, part) > (?2, ?3) AND rev <= ?4
           ORDER BY rev, part LIMIT ${PAGE_ROWS + 1}`,
          ...place,
        ),
      );
      const rows = fitting(sizes);
      if (rows === 0) return { rows: [], more: false };
      return {
        // Bundles never change, so these are the rows whose sizes were read.
        rows: await read<BundleRow>(
          sql(
            `SELECT b.rev, b.part, b.body, p.device, p.first, p.last
             FROM bundles b JOIN pushes p ON p.world = b.world AND p.rev = b.rev
             WHERE b.world = ?1 AND (b.rev, b.part) > (?2, ?3) AND b.rev <= ?4
             ORDER BY b.rev, b.part LIMIT ?5`,
            ...place,
            rows,
          ),
        ),
        more: rows < sizes.length,
      };
    },

    async records({ world, version, after }) {
      await findFinished(world);
      const from = [
        world,
        version,
        after?.collection ?? "",
        after?.key ?? "",
        after?.part ?? -1,
      ];
      const where = `FROM records WHERE world = ?1 AND version = ?2
        AND (collection, key, part) > (?3, ?4, ?5)
        ORDER BY collection, key, part`;
      const sizes = await read<{ size: number }>(
        sql(`SELECT size ${where} LIMIT ${PAGE_ROWS + 1}`, ...from),
      );
      const rows = fitting(sizes);
      // Read together, so that the rows are what `rev` left. A push since the
      // sizes were read moved it, and then the device starts again.
      const [page, at] = await run(
        sql(
          `SELECT collection, key, part, body ${where} LIMIT ?6`,
          ...from,
          rows,
        ),
        sql("SELECT rev FROM worlds WHERE world = ?1", world),
      );
      return {
        rev: (at as { rev: number }[])[0]?.rev ?? 0,
        rows: page as RecordRow[],
        more: rows < sizes.length,
      };
    },
  };
}

const answer = (body: unknown, status = 200) => Response.json(body, { status });

/** Answers one `POST /api/sync/<operation>` from `owner`. */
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
