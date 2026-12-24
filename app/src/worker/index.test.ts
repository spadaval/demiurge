import { describe, expect, test } from "bun:test";
import { ROWS_HEADER } from "../sync/protocol";
import { type Env, handleRequest } from "./index";
import { BODIES_MIGRATION, WRITING_MIGRATION } from "./schema";
import { allowAll, inProcessWorker, migrations, sqliteD1 } from "./testing";

const post = (path: string, body: unknown, method = "POST") =>
  new Request(`https://app.test${path}`, {
    method,
    ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
  });

describe("Worker routing", () => {
  test("serves everything outside /api/ from the assets, with or without a database", async () => {
    for (const worker of [
      inProcessWorker(),
      inProcessWorker(allowAll, { db: null }),
    ]) {
      const response = await handleRequest(
        post("/index.html", null, "GET"),
        worker.env,
        null,
      );
      expect(await response.text()).toBe("asset");
    }
  });

  test("refuses sync until Access is configured", async () => {
    const { env } = inProcessWorker();
    const response = await handleRequest(post("/api/sync/list", {}), env, null);
    expect(response.status).toBe(503);
  });

  test("refuses sync the same way until a database is bound, and says so", async () => {
    const { env } = inProcessWorker(allowAll, { db: null });
    const response = await handleRequest(
      post("/api/sync/list", {}),
      env,
      allowAll,
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: "sync is not configured: bind a D1 database as DB",
    });
  });

  test("refuses a request Access did not let through", async () => {
    const { env } = inProcessWorker();
    const response = await handleRequest(
      post("/api/sync/list", {}),
      env,
      async () => ({ ok: false, reason: "no Access token" }),
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "no Access token" });
  });

  test("answers 404, 405 and 400 for bad calls", async () => {
    const { env } = inProcessWorker();
    const call = (request: Request) => handleRequest(request, env, allowAll);
    for (const path of ["/api/other", "/api/sync/default/pull", "/api/sync/x"])
      expect((await call(post(path, {}))).status).toBe(404);
    expect((await call(post("/api/sync/list", null, "GET"))).status).toBe(405);
    const bad = await call(
      post("/api/sync/pull", { world: "w", after: { rev: -1 } }),
    );
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({
      error: "after.rev: expected an integer of at least 0",
    });
  });

  const refusals = async (env: Env) =>
    Promise.all(
      ["/api/account", "/api/sync/list", "/api/sync/create"].map(
        async (path) => {
          const response = await handleRequest(post(path, {}), env, allowAll);
          return [response.status, await response.json()];
        },
      ),
    );

  test("refuses sync and accounts while the schema is older or missing, and goes on once it is applied", async () => {
    const error = `the sync database is older than this build: apply ${WRITING_MIGRATION}`;
    const none = sqliteD1(0);
    none.sqlite.run("DROP TABLE d1_migrations");
    for (const db of [none, sqliteD1(0), sqliteD1(1)]) {
      const { env } = inProcessWorker(allowAll, { db });
      const tables = db.sqlite.query("SELECT * FROM sqlite_master").all();
      expect(await refusals(env)).toEqual(Array(3).fill([503, { error }]));
      expect(db.sqlite.query("SELECT * FROM sqlite_master").all()).toEqual(
        tables,
      );
      const page = await handleRequest(post("/", null, "GET"), env, allowAll);
      expect(await page.text()).toBe("asset");
    }
    const db = sqliteD1(migrations().indexOf(WRITING_MIGRATION));
    const { env } = inProcessWorker(allowAll, { db });
    await refusals(env);
    db.sqlite.exec(
      await Bun.file(
        new URL(`../../migrations/${WRITING_MIGRATION}`, import.meta.url),
      ).text(),
    );
    db.sqlite.run("INSERT INTO d1_migrations (name) VALUES (?)", [
      WRITING_MIGRATION,
    ]);
    const response = await handleRequest(
      post("/api/sync/list", {}),
      env,
      allowAll,
    );
    expect(await response.json()).toEqual({ worlds: [] });
  });

  test("without the migration for requests and sessions, refuses only those", async () => {
    const db = sqliteD1(migrations().indexOf(WRITING_MIGRATION) + 1);
    const { env } = inProcessWorker(allowAll, { db });
    const status = async (path: string, method = "POST") =>
      (await handleRequest(post(path, {}, method), env, allowAll)).status;
    const bodies = () =>
      Promise.all([
        status("/api/sync/body", "PUT"),
        status("/api/sync/device"),
        status("/api/sync/bodies"),
      ]);
    expect(await bodies()).toEqual([503, 503, 503]);
    // As with every migration: the last is refused for what it was sent.
    expect((await refusals(env)).map(([code]) => code)).toEqual([
      200, 200, 400,
    ]);
    db.sqlite.exec(
      await Bun.file(
        new URL(`../../migrations/${BODIES_MIGRATION}`, import.meta.url),
      ).text(),
    );
    db.sqlite.run("INSERT INTO d1_migrations (name) VALUES (?)", [
      BODIES_MIGRATION,
    ]);
    expect(await bodies()).not.toContain(503);
  });

  test("SYNC_OFF refuses sync and accounts, and keeps what is stored", async () => {
    const db = sqliteD1();
    const off = inProcessWorker(allowAll, { db, vars: { SYNC_OFF: "1" } });
    expect(await refusals(off.env)).toEqual(
      Array(3).fill([503, { error: "sync is turned off for now" }]),
    );
    const { env } = inProcessWorker(allowAll, { db });
    expect((await refusals(env)).map(([status]) => status)).toEqual([
      200, 200, 400,
    ]);
  });

  test("a sync answer says how many rows D1 read and wrote for it", async () => {
    const db = sqliteD1();
    const { env } = inProcessWorker(allowAll, {
      db: {
        prepare: db.prepare,
        batch: async (statements) =>
          (await db.batch(statements)).map((result) => ({
            ...result,
            meta: { rows_read: 2, rows_written: 1 },
          })),
      },
    });
    await handleRequest(post("/api/sync/list", {}), env, allowAll);
    const again = await handleRequest(
      post("/api/sync/list", {}),
      env,
      allowAll,
    );
    // Who is asking, then the list.
    expect(again.headers.get(ROWS_HEADER)).toBe("4 read, 2 written");
  });
});
