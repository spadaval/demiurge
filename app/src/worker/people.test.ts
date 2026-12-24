/** Who a signed-in address is, through the Worker's own routes. */
import { expect, test } from "bun:test";
import { ACCOUNT_PATH, SIGN_IN_PATH, signInUrl } from "../account/protocol";
import type { AccessVerifier } from "./access";
import { personOf } from "./people";
import { inProcessWorker, sqliteD1 } from "./testing";
import type { D1Database } from "./worlds";

const as =
  (email: string): AccessVerifier =>
  async () => ({ ok: true, email });

const sync = async (
  db: D1Database,
  email: string,
  operation: string,
  body: object = {},
) =>
  (
    await inProcessWorker(as(email), { db }).fetch(`/api/sync/${operation}`, {
      method: "POST",
      body: JSON.stringify(body),
    })
  ).json();

test("an address is one person from its first request on, however many arrive at once", async () => {
  const db = sqliteD1();
  const made = await Promise.all(
    Array.from({ length: 5 }, () => personOf(db, "a@example.com")),
  );
  expect(new Set(made).size).toBe(1);
  expect(await personOf(db, "a@example.com")).toBe(made[0] ?? "");
  expect(await personOf(db, "b@example.com")).not.toBe(made[0] ?? "");
  expect(db.sqlite.query("SELECT * FROM people").all()).toHaveLength(2);
});

test("a world belongs to the person, so it stays theirs when their address changes", async () => {
  const db = sqliteD1();
  const { world } = (await sync(db, "old@example.com", "create", {
    token: "t",
    name: "Saltcombe",
  })) as { world: string };
  expect(
    JSON.stringify(db.sqlite.query("SELECT * FROM worlds").all()),
  ).not.toContain("@");
  db.sqlite.run(
    "UPDATE sign_ins SET email = 'new@example.com' WHERE email = 'old@example.com'",
  );
  const ask = { world, device: "laptop" };
  expect(await sync(db, "new@example.com", "status", ask)).toMatchObject({
    rev: 0,
  });
  // Whoever is given the old address next is somebody else.
  expect(await sync(db, "old@example.com", "status", ask)).toEqual({
    error: "no such world",
  });
});

test("the account says who is signed in, and only to them", async () => {
  const get = (verify: AccessVerifier | null, db?: null) =>
    inProcessWorker(verify, db === null ? { db } : {}).fetch(ACCOUNT_PATH, {});
  const signedIn = await get(as("a@example.com"));
  expect(await signedIn.json()).toEqual({ email: "a@example.com" });
  expect(signedIn.headers.get("cache-control")).toBe("no-store");
  expect((await get(async () => ({ ok: false, reason: "no" }))).status).toBe(
    403,
  );
  expect((await get(null)).status).toBe(503);
  expect((await get(as("a@example.com"), null)).status).toBe(503);
});

test("a database without the tables fails with an error, and nothing else", async () => {
  const db = sqliteD1();
  db.sqlite.run("DROP TABLE sign_ins");
  const response = await inProcessWorker(as("a@example.com"), { db }).fetch(
    ACCOUNT_PATH,
    {},
  );
  expect(response.status).toBe(500);
});

test("signing in goes back to the page it was asked from, and nowhere else", async () => {
  const { fetch } = inProcessWorker(as("a@example.com"));
  const from = async (url: string) =>
    (await fetch(url, {})).headers.get("location");
  const page = "https://app.test/?world=w1#/settings?section=account";
  expect(await from(signInUrl(page))).toBe(page);
  for (const elsewhere of [
    "https://evil.test/",
    "//evil.test/",
    "/\\evil.test/",
    "javascript:alert(1)",
    "/api/sign-in",
  ])
    expect(
      await from(`${SIGN_IN_PATH}?to=${encodeURIComponent(elsewhere)}`),
    ).toBe("https://app.test/");
  expect(await from(SIGN_IN_PATH)).toBe("https://app.test/");
});
