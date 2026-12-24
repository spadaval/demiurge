/** The requests that carry one body each (`bodies.ts`). */
import { expect, test } from "bun:test";
import { MAX_BODY_BYTES } from "../sync/protocol";
import { bodyName, handleBody } from "./bodies";
import { inProcessWorker, memoryBucket, sqliteD1 } from "./testing";

const at = Date.UTC(2026, 11, 24);

/** Two people on one server, and a world of the first one's. */
function setup() {
  const db = sqliteD1();
  const bucket = memoryBucket();
  const as =
    (email: string, vars = {}, bound: typeof bucket | null = bucket) =>
    async (query: Record<string, string>, body?: string, method?: string) => {
      const place = {
        world: "w",
        device: "laptop",
        collection: "requests",
        key: "a/b",
        ...query,
      };
      const response = await inProcessWorker(
        async () => ({ ok: true, email }),
        { db, bucket: bound, vars },
      ).fetch(`/api/sync/body?${new URLSearchParams(place)}`, {
        method: method ?? (body === undefined ? "GET" : "PUT"),
        ...(body === undefined ? {} : { body }),
      });
      return `${response.status} ${await response.text()}`;
    };
  return { db, bucket, as };
}

async function ready() {
  const all = setup();
  // The first request of each makes the person.
  await all.as("one@example.com")({});
  await all.as("two@example.com")({});
  const { person } = all.db.sqlite
    .query("SELECT person FROM sign_ins WHERE email = 'one@example.com'")
    .get() as { person: string };
  for (const [world, finished] of [
    ["w", 1],
    ["unfinished", null],
  ] as const)
    all.db.sqlite.run(
      "INSERT INTO worlds VALUES (?, ?, ?, 'World', 1, ?, ?, ?)",
      [world, person, world, finished, at, at],
    );
  return all;
}

test("a body comes back as it was sent, and is listed with its size", async () => {
  const { db, bucket, as } = await ready();
  const mine = as("one@example.com");
  expect(await mine({})).toContain("no such body");
  expect(await mine({}, "first")).toBe("200 {}");
  expect(await mine({}, "second")).toBe("200 {}");
  expect(await mine({ device: "phone" }, "third")).toBe("200 {}");
  expect(await mine({})).toBe("200 second");
  expect([...bucket.held.keys()]).toEqual([
    "w/requests/laptop/a%2Fb",
    "w/requests/phone/a%2Fb",
  ]);
  expect(
    db.sqlite.query("SELECT key, device, size, rev FROM bodies").all(),
  ).toEqual([
    { key: "a/b", device: "laptop", size: 6, rev: 1 },
    { key: "a/b", device: "phone", size: 5, rev: 1 },
  ]);
});

test("nobody else's world can be read or written, nor one not finished", async () => {
  const { bucket, as } = await ready();
  await as("one@example.com")({}, "mine");
  const other = as("two@example.com");
  expect(await other({})).toContain("404");
  expect(await other({}, "theirs")).toContain("404");
  expect(await as("one@example.com")({ world: "unfinished" }, "x")).toContain(
    "404",
  );
  expect(bucket.held.size).toBe(1);
  expect(await as("one@example.com")({})).toBe("200 mine");
});

test("a bad place, an empty body and another method are refused", async () => {
  const { as, bucket } = await ready();
  const mine = as("one@example.com");
  expect(await mine({ collection: "documents" }, "x")).toContain("400");
  expect(await mine({ key: "" }, "x")).toContain("400");
  expect(await mine({ key: "é".repeat(400) }, "x")).toContain("400");
  expect(await mine({}, "x", "POST")).toContain("405");
  expect(bucket.held.size).toBe(0);
});

test("a body that is too long, or doesn't say how long, is refused unread", async () => {
  const { db, bucket } = await ready();
  const { person } = db.sqlite
    .query("SELECT owner AS person FROM worlds")
    .get() as {
    person: string;
  };
  const place = {
    world: "w",
    device: "laptop",
    collection: "requests",
    key: "a",
  } as const;
  const put = async (length: string | null) => {
    const request = new Request(
      `https://app.test/api/sync/body?${new URLSearchParams(place)}`,
      {
        method: "PUT",
        body: "x",
        headers: length === null ? {} : { "content-length": length },
      },
    );
    const { status } = await handleBody(request, db, bucket, person);
    return [status, request.bodyUsed];
  };
  for (const length of [null, "", "many", "-1", "1e3", `${MAX_BODY_BYTES + 1}`])
    expect(await put(length)).toEqual([413, false]);
  expect(bucket.held.size).toBe(0);
  expect((await put(`${MAX_BODY_BYTES}`))[0]).toBe(200);
  expect([...bucket.held.keys()]).toEqual([bodyName(place)]);
});

test("without a bucket, or turned off, only these are refused", async () => {
  const { as } = await ready();
  for (const mine of [
    as("one@example.com", {}, null),
    as("one@example.com", { REQUESTS_OFF: "1" }),
  ])
    for (const body of [undefined, "x"])
      expect(await mine({}, body)).toContain("503");
});
