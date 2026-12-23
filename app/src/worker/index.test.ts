import { describe, expect, test } from "bun:test";
import { handleRequest, SyncWorld } from "./index";
import { allowAll, inProcessWorker } from "./testing";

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

  test("the old Durable Object class is still there, and answers nothing", () => {
    expect(new SyncWorld().fetch().status).toBe(410);
  });
});
