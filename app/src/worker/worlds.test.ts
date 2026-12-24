/** The sync API over the SQL the Worker sends D1 (`testing.ts`). */
import { describe, expect, test } from "bun:test";
import {
  createJoiner,
  type RecordCursor,
  type RecordRow,
  ROW_LENGTH,
  type SyncOperation,
  type SyncRequest,
  type SyncResponse,
  splitText,
} from "../sync/protocol";
import type { AccessVerifier } from "./access";
import { inProcessWorker, sqliteD1 } from "./testing";
import type { D1Database } from "./worlds";

const as =
  (email: string): AccessVerifier =>
  async () => ({ ok: true, email });

function server(db: D1Database = sqliteD1()) {
  const user =
    (email: string) =>
    async <Op extends SyncOperation>(
      operation: Op,
      request: SyncRequest<Op>,
      // biome-ignore lint/suspicious/noExplicitAny: a test reads whatever came back.
    ): Promise<{ status: number; body: any }> => {
      const response = await inProcessWorker(as(email), { db }).fetch(
        `/api/sync/${operation}`,
        { method: "POST", body: JSON.stringify(request) },
      );
      return { status: response.status, body: await response.json() };
    };
  return { user, call: user("writer@example.com") };
}

const sent = (
  collection: string,
  key: string,
  json: string,
  deleted = false,
) => ({ collection, key, json, deleted });
const pushOf = (
  world: string,
  base: number,
  first: number,
  more: Partial<SyncRequest<"push">> = {},
): SyncRequest<"push"> => ({
  world,
  base,
  device: "laptop",
  follows: null,
  first,
  last: first,
  bundle: `bundle ${first}`,
  version: "main",
  records: [sent("storyRecords", "k", JSON.stringify({ first }))],
  ...more,
});

/** A finished world with one push. */
async function worldOf(
  call: ReturnType<typeof server>["call"],
  token = "token",
): Promise<string> {
  const { body } = await call("create", { token, name: "World" });
  const { world } = body;
  await call("push", pushOf(world, 0, 1));
  const finish = { world, device: "laptop", last: 1, records: 1 };
  expect((await call("finish", finish)).status).toBe(200);
  return world;
}

/** Every row of every table. */
const contents = (db: ReturnType<typeof sqliteD1>) =>
  ["worlds", "pushes", "bundles", "records"].map((table) =>
    db.sqlite.query(`SELECT * FROM ${table}`).all(),
  );

/** `db`, where `meanwhile` runs once, before batch number `at` from now. */
function interrupted(
  db: ReturnType<typeof sqliteD1>,
  at: number,
  meanwhile: () => Promise<unknown>,
): D1Database {
  let batches = 0;
  return {
    prepare: db.prepare,
    async batch(statements) {
      batches += 1;
      if (batches === at) await meanwhile();
      return db.batch(statements);
    },
  };
}

describe("worlds on the server", () => {
  test("a push during any read leaves an answer that was true at one moment", async () => {
    const long = `"${"x".repeat(ROW_LENGTH)}"`;
    for (let at = 1; at <= 4; at += 1) {
      const db = sqliteD1();
      const { call } = server(db);
      const push = (world: string) =>
        call(
          "push",
          pushOf(world, 1, 2, {
            records: [
              sent("storyRecords", "k", long),
              sent("storyRecords", "new", "2"),
            ],
          }),
        );
      const during = async <Op extends SyncOperation>(
        operation: Op,
        request: (world: string) => SyncRequest<Op>,
      ): Promise<SyncResponse<Op>> => {
        const world = await worldOf(call, `${operation} ${at}`);
        const slow = server(interrupted(db, at, () => push(world)));
        return (await slow.call(operation, request(world))).body;
      };
      const records = await during("records", (world) => ({
        world,
        version: "main",
        after: null,
      }));
      expect(records.more).toBe(false);
      expect(records.rows.map(({ key, part }) => `${key}/${part}`)).toEqual(
        records.rev === 1 ? ["k/0"] : ["k/0", "k/1", "new/0"],
      );
      const status = await during("status", (world) => ({
        world,
        device: "laptop",
      }));
      expect(status.held).toBe(status.rev);
      const pulled = await during("pull", (world) => ({
        world,
        after: { rev: 1, part: -1 },
        through: null,
      }));
      expect([1, 2]).toContain(pulled.rows.length);
      expect(pulled.more).toBe(false);
    }
  });

  test("many worlds live in one database, each apart", async () => {
    const { call } = server();
    const [one, two] = [await worldOf(call, "a"), await worldOf(call, "b")];
    await call("push", pushOf(one, 1, 2));
    const records = async (world: string) =>
      (await call("records", { world, version: "main", after: null })).body;
    expect(await records(one)).toMatchObject({
      rev: 2,
      rows: [{ body: '{"first":2}' }],
    });
    expect(await records(two)).toMatchObject({
      rev: 1,
      rows: [{ body: '{"first":1}' }],
    });
    const { body } = await call("list", {});
    expect(body.worlds.map((w: { world: string }) => w.world).sort()).toEqual(
      [one, two].sort(),
    );
  });

  test("of two pushes on one revision, run against each other, one lands", async () => {
    for (let round = 0; round < 20; round += 1) {
      const db = sqliteD1();
      const { call } = server(db);
      const world = await worldOf(call);
      const phone = pushOf(world, 1, 1, { device: "phone" });
      const answers = await Promise.all([
        call("push", pushOf(world, 1, 2)),
        call("push", phone),
      ]);
      expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
      expect((await call("status", { world, device: "x" })).body.rev).toBe(2);
      expect(db.sqlite.query("SELECT * FROM pushes").all()).toHaveLength(2);
      expect(db.sqlite.query("SELECT * FROM bundles").all()).toHaveLength(2);
    }
  });

  test("a push that isn't built on the newest revision, or skips or repeats an entry, changes nothing", async () => {
    const db = sqliteD1();
    const { call } = server(db);
    const world = await worldOf(call);
    await call("push", pushOf(world, 1, 2));
    const before = contents(db);
    for (const push of [
      pushOf(world, 1, 3),
      pushOf(world, 3, 3),
      pushOf(world, 2, 2),
      pushOf(world, 2, 4),
      pushOf(world, 2, 2, { device: "phone" }),
    ]) {
      const { status, body } = await call("push", push);
      expect(status).toBe(409);
      expect(body.error).toContain("doesn't go on from revision 2");
    }
    expect(contents(db)).toEqual(before);
    expect((await call("push", pushOf(world, 2, 3))).status).toBe(200);
  });

  test("a push that fails part-way changes nothing, and isn't called refused", async () => {
    const db = sqliteD1();
    const { call } = server(db);
    const world = await worldOf(call);
    db.sqlite.exec(
      `CREATE TRIGGER full BEFORE INSERT ON records WHEN NEW.key = 'late'
       BEGIN SELECT RAISE(ABORT, 'database is full'); END`,
    );
    const before = contents(db);
    const { status, body } = await call(
      "push",
      pushOf(world, 1, 2, {
        records: [
          sent("storyRecords", "k", "{}", true),
          sent("storyRecords", "late", "{}"),
        ],
      }),
    );
    expect(status).toBe(500);
    expect(body.error).toContain("database is full");
    expect(contents(db)).toEqual(before);
  });

  test("a renamed device goes on from the entry it was copied after", async () => {
    const { call } = server();
    const world = await worldOf(call);
    await call("push", pushOf(world, 1, 2));
    const copy = (first: number, seq: number, base = 2) =>
      pushOf(world, base, first, {
        device: "copy",
        follows: { device: "laptop", seq },
      });
    // The server doesn't hold entry 3 of the laptop, and 2 isn't free.
    for (const push of [copy(4, 3), copy(2, 2), copy(1, 1)])
      expect((await call("push", push)).status).toBe(409);
    expect((await call("push", copy(3, 2))).status).toBe(200);
    // From there it goes on from its own.
    expect((await call("push", copy(3, 2, 3))).status).toBe(409);
    expect((await call("push", copy(4, 2, 3))).status).toBe(200);
  });

  test("nobody else can list, read or write a world, or learn that it exists", async () => {
    const db = sqliteD1();
    const { user, call } = server(db);
    const world = await worldOf(call);
    const before = contents(db);
    const other = user("intruder@example.com");
    expect((await other("list", {})).body).toEqual({ worlds: [] });
    const asked = async (id: string) => [
      await other("status", { world: id, device: "laptop" }),
      await other("push", pushOf(id, 1, 2)),
      await other("upload", { world: id, version: "main", records: [] }),
      await other("finish", {
        world: id,
        device: "laptop",
        last: 1,
        records: 1,
      }),
      await other("pull", {
        world: id,
        after: { rev: 0, part: 0 },
        through: null,
      }),
      await other("records", { world: id, version: "main", after: null }),
    ];
    const theirs = await asked(world);
    // The same answers as for a world that was never made.
    expect(theirs).toEqual(await asked("no-such-world"));
    for (const answer of theirs)
      expect(answer).toEqual({ status: 404, body: { error: "no such world" } });
    expect(contents(db)).toEqual(before);
    // The same token from somebody else makes a world of their own.
    const { body } = await other("create", { token: "token", name: "Mine" });
    expect(body.world).not.toBe(world);
  });

  test("a world is made once for each token, under an ID of the server's", async () => {
    const { call } = server();
    const create = async () =>
      (await call("create", { token: "default", name: "World" })).body.world;
    const world = await create();
    expect(world).toMatch(/^[0-9a-f-]{36}$/);
    expect(await create()).toBe(world);
  });

  test("a world isn't offered, or readable, until all of its first upload is there", async () => {
    const { call } = server();
    const { body } = await call("create", { token: "t", name: "World" });
    const { world } = body;
    await call("push", pushOf(world, 0, 1, { records: [] }));
    const records = [sent("documents", "d", "{}")];
    const finish = { world, device: "laptop", last: 2, records: 1 };
    const pull = { world, after: { rev: 0, part: 0 }, through: null };
    const hidden = async () => {
      expect((await call("finish", finish)).status).toBe(409);
      expect((await call("list", {})).body.worlds).toEqual([]);
      expect((await call("pull", pull)).status).toBe(404);
      expect(
        (await call("records", { world, version: "main", after: null })).status,
      ).toBe(404);
    };
    await hidden();
    await call("upload", { world, version: "main", records });
    await hidden();
    await call("push", pushOf(world, 1, 2, { records: [] }));
    const done = await call("finish", finish);
    expect(done).toEqual({
      status: 200,
      body: {
        rev: 2,
        revisions: [
          { rev: 1, device: "laptop", first: 1, last: 1 },
          { rev: 2, device: "laptop", first: 2, last: 2 },
        ],
      },
    });
    expect((await call("list", {})).body.worlds).toHaveLength(1);
    // From here only a push changes records, and finishing again is the same.
    expect(
      (await call("upload", { world, version: "main", records })).status,
    ).toBe(409);
    await call("push", pushOf(world, 2, 3));
    expect(await call("finish", finish)).toEqual(done);
  });

  test("a long record is split over rows, and leaves none behind when it shrinks", async () => {
    const db = sqliteD1();
    const { call } = server(db);
    const world = await worldOf(call);
    // A pair of units astride the first cut, and three-byte letters after.
    const long = `${"a".repeat(ROW_LENGTH - 1)}🏮${"語".repeat(ROW_LENGTH * 2)}`;
    const send = (base: number, json: string, deleted = false) =>
      call(
        "push",
        pushOf(world, base, base + 1, {
          bundle: long,
          records: [sent("documents", "d", json, deleted)],
        }),
      );
    expect((await send(1, long)).status).toBe(200);
    const read = async () => {
      const joiner = createJoiner<RecordRow>();
      const found: RecordRow[] = [];
      let after: RecordCursor | null = null;
      for (;;) {
        const page: SyncResponse<"records"> = (
          await call("records", { world, version: "main", after })
        ).body;
        found.push(...joiner.add(page.rows, page.more));
        const last = page.rows.at(-1);
        if (!page.more || !last) return found;
        after = { collection: last.collection, key: last.key, part: last.part };
      }
    };
    const documentOf = async () =>
      (await read()).find(({ key }) => key === "d")?.body;
    expect(await documentOf()).toBe(long);
    const pulled = await call("pull", {
      world,
      after: { rev: 1, part: 0 },
      through: null,
    });
    expect(pulled.body.more).toBe(true);
    expect((await send(2, '"short"')).status).toBe(200);
    expect(await documentOf()).toBe('"short"');
    const rows = () =>
      db.sqlite.query("SELECT part FROM records WHERE key = 'd'").all().length;
    expect(rows()).toBe(1);
    // Deleted, it says so and keeps what it said.
    expect((await send(3, '"short"', true)).status).toBe(200);
    expect((await read()).find(({ key }) => key === "d")).toMatchObject({
      body: '"short"',
      deleted: true,
    });
  });
});

test("splitting never makes an empty or an overlong part", () => {
  for (const length of [0, 1, ROW_LENGTH, ROW_LENGTH + 1, ROW_LENGTH * 3]) {
    const parts = splitText("🏮".repeat(length / 2).padEnd(length, "x"));
    expect(parts.join("")).toHaveLength(length);
    expect(parts.every((part) => part.length <= ROW_LENGTH)).toBe(true);
    if (length > 0) expect(parts.every((part) => part !== "")).toBe(true);
  }
});
