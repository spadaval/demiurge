/**
 * Devices that carry a world through the real Worker handler and its SQL
 * (`worker/testing.ts`), on memory and IndexedDB storage.
 */
import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, ok, okAsync, type Result, ResultAsync } from "neverthrow";
import {
  createReplay,
  EMPTY_STATE,
  type HistoryEntry,
  stateOf,
  type WorldState,
} from "../storage/change-log";
import {
  databaseOf,
  FIXTURE_NAME,
  loadFixture,
  readStores,
} from "../storage/fixtures/old-world";
import { openIndexedDbStorage } from "../storage/indexeddb";
import { createMemoryStorage } from "../storage/memory";
import type { JsonValue, StorageAdapter } from "../storage/types";
import { versionsOf } from "../test/versions";
import { undoChange } from "../undo/undo";
import { inProcessWorker, sqliteD1 } from "../worker/testing";
import { decodeBundle, encodeBundle } from "./bundle";
import {
  fetchLog,
  listWorlds,
  openWorld,
  type SyncError,
  syncWorld,
  turnOn,
} from "./client";
import { listConflicts } from "./conflicts";
import { createFetchTransport, type SyncTransport } from "./transport";

async function value<T, E>(result: ResultAsync<T, E>): Promise<T> {
  return (await result)._unsafeUnwrap();
}
async function failed<T, E>(result: ResultAsync<T, E>): Promise<E> {
  return (await result)._unsafeUnwrapErr();
}

const openDatabase = (factory = new IDBFactory(), device?: string) =>
  value(
    openIndexedDbStorage({
      name: FIXTURE_NAME,
      factory,
      ...(device ? { device: () => device } : {}),
    }),
  );

const ADAPTERS: [string, () => Promise<StorageAdapter>][] = [
  ["memory", async () => createMemoryStorage()],
  ["IndexedDB", () => openDatabase()],
];

/** What to do to a request: lose it, or lose its answer. */
type Fault = "before" | "after" | null;

function server() {
  const db = sqliteD1();
  const worker = inProcessWorker(undefined, { db });
  /** A transport of its own, whose requests `fault` can spoil. */
  const connect = (
    fault: (operation: string) => Fault | Promise<Fault> = () => null,
  ) => {
    const asked: string[] = [];
    const transport = createFetchTransport({
      fetch: async (url, init) => {
        const operation = url.split("/").at(-1) ?? "";
        asked.push(operation);
        const spoiled = await fault(operation);
        if (spoiled === "before") throw new TypeError("offline");
        const response = await worker.fetch(url, init);
        if (spoiled === "after") throw new TypeError("the answer was lost");
        return response;
      },
    });
    return { transport, asked };
  };
  const rows = (sql: string) =>
    db.sqlite.query<Record<string, string | number>, []>(sql).all();
  return { db, connect, transport: connect().transport, rows };
}

const text = (id: string, words: string): JsonValue => ({
  type: "p",
  id,
  children: [{ text: words }],
});
const scene = (id: string, words: string[], updatedAt = 1) => ({
  id,
  title: `Scene ${id}`,
  content: words.map((word, i) => text(`${id}-${i}`, word)),
  updatedAt,
});
/** A story record that holds one note. */
const probe = (id: string, note: string, updatedAt = 1) => ({
  id: `count/${id}`,
  kind: "count",
  data: { id, label: id, notes: note, values: [] },
  updatedAt,
});
const writer = { who: "writer", label: "test" } as const;

/** A little of everything a world holds. */
async function write(storage: StorageAdapter, name = "one") {
  await value(
    storage.documents.save(scene(name, ["Once", "Twice"]), {
      who: "writer",
      burst: { id: `${name}-sitting`, document: name },
    }),
  );
  await value(
    storage.annotations.save(
      {
        id: `${name}-note`,
        documentId: name,
        kind: "note",
        data: { text: "why?" },
        updatedAt: 1,
      },
      { who: "agent", change: `${name}-run`, why: { session: "s" } },
    ),
  );
  await value(
    storage.annotations.save(
      {
        id: `${name}-note`,
        documentId: name,
        kind: "note",
        data: { text: "because" },
        updatedAt: 2,
      },
      { who: "agent", change: `${name}-run`, why: { topic: "t" } },
    ),
  );
  await value(
    storage.requests.save({
      id: `${name}-request`,
      documentId: name,
      request: { prompt: "On." },
      createdAt: 1,
    }),
  );
  await value(storage.storyRecords.save(probe(name, "é 🏮"), writer));
  await value(storage.storyRecords.save(probe(`${name}-gone`, "x"), writer));
  await value(storage.storyRecords.delete(`count/${name}-gone`, writer));
}

const conflictsIn = async (storage: StorageAdapter) =>
  (await value(listConflicts(storage))).map(({ conflict }) => conflict);

const worldOf = async (storage: StorageAdapter) =>
  stateOf(await value(storage.dump()));

/** The log in the server's order, from what a device holds. */
async function logOf(storage: StorageAdapter) {
  const revisions = await value(storage.sync.revisions());
  const entries: HistoryEntry[] = [];
  for (const revision of revisions)
    entries.push(...(await value(storage.sync.entries(revision))));
  return {
    revisions,
    entries,
    ...(await value(storage.sync.details(entries))),
  };
}

/** Replays a device's log in the server's order, from its first start. */
async function replayed(storage: StorageAdapter): Promise<WorldState> {
  const { entries, starts } = await logOf(storage);
  let replay = createReplay(EMPTY_STATE);
  const left = [...starts];
  for (const entry of entries) {
    const start = entry.kind === "start" ? left.shift() : undefined;
    if (entry.version !== "main") continue;
    if (start) replay = createReplay(start.state);
    replay.apply(entry);
  }
  return replay.state();
}

/** The server's records, as whoever reads the database later would. */
function serverRecords(from: ReturnType<typeof server>): WorldState {
  const joined = new Map<string, { collection: string; json: string }>();
  for (const { collection, key, body } of from.rows(
    "SELECT * FROM records WHERE version = 'main' AND deleted = 0 ORDER BY collection, key, part",
  )) {
    const at = `${collection}/${key}`;
    const json = `${joined.get(at)?.json ?? ""}${body}`;
    joined.set(at, { collection: String(collection), json });
  }
  const state = structuredClone(EMPTY_STATE) as unknown as Record<
    string,
    unknown[]
  >;
  for (const { collection, json } of joined.values())
    state[collection]?.push(JSON.parse(json));
  return state as unknown as WorldState;
}

/** Both devices, and the server, hold one world with one history. */
async function expectSame(
  from: ReturnType<typeof server>,
  a: StorageAdapter,
  b: StorageAdapter,
) {
  const world = await worldOf(a);
  expect(await worldOf(b)).toEqual(world);
  expect(serverRecords(from)).toEqual(world);
  const log = await logOf(a);
  expect(log.entries.length).toBeGreaterThan(0);
  expect(await logOf(b)).toEqual(log);
  for (const storage of [a, b]) {
    expect(await replayed(storage)).toEqual(world);
    const agreed = (await value(storage.sync.agreed())).filter(
      ({ deleted }) => !deleted,
    );
    expect(agreed).toHaveLength(Object.values(world).flat().length);
  }
}

/** Everything a device keeps that a stopped sync must leave alone. */
const everything = async (storage: StorageAdapter) => ({
  records: await value(storage.dump()),
  state: await value(storage.sync.state()),
  place: await value(storage.sync.place()),
  agreed: await value(storage.sync.agreed()),
  revisions: await value(storage.sync.revisions()),
  log: await value(storage.history.log()),
});

const contents = (from: ReturnType<typeof server>) =>
  ["worlds", "pushes", "bundles", "records"].map((table) =>
    from.rows(`SELECT * FROM ${table}`),
  );

describe.each(ADAPTERS)("syncing between devices on %s", (_, open) => {
  /** A laptop with a world, and a phone that has opened it. */
  async function together() {
    const from = server();
    const laptop = { storage: await open(), transport: from.transport };
    await write(laptop.storage);
    await value(turnOn({ ...laptop, name: "Lighthouse" }));
    const [listed] = await value(listWorlds(from.transport));
    const world = listed?.world ?? "";
    const phone = { storage: await open(), transport: from.transport };
    await value(openWorld({ ...phone, world }));
    await value(fetchLog(phone));
    return { from, laptop, phone, world };
  }

  test("a world reaches a second device whole, with its log, and goes on both ways", async () => {
    const { from, laptop, phone, world } = await together();
    expect(await value(listWorlds(from.transport))).toMatchObject([
      { world, name: "Lighthouse" },
    ]);
    await expectSame(from, laptop.storage, phone.storage);
    // Requests are linked by the log, and stay here until worldcrafter-qzzq.
    expect(await value(phone.storage.requests.list())).toEqual([]);

    await write(phone.storage, "two");
    await value(phone.storage.documents.save(scene("one", ["Once", "Thrice"])));
    const own = await value(phone.storage.history.log());
    expect(await value(syncWorld(phone))).toEqual({
      received: 0,
      sent: own.length,
    });
    expect(await value(syncWorld(laptop))).toEqual({
      received: own.length,
      sent: 0,
    });
    await expectSame(from, laptop.storage, phone.storage);

    await value(laptop.storage.documents.delete("two", writer));
    await value(syncWorld(laptop));
    await value(syncWorld(phone));
    await expectSame(from, laptop.storage, phone.storage);
    expect(
      (await value(phone.storage.documents.listTombstones())).map(
        ({ key }) => key,
      ),
    ).toEqual(["two"]);
    // Nothing is left to do, and doing it again does nothing.
    const before = contents(from);
    expect(await value(syncWorld(laptop))).toEqual({ received: 0, sent: 0 });
    expect(await value(syncWorld(phone))).toEqual({ received: 0, sent: 0 });
    expect(contents(from)).toEqual(before);
  });

  test("received entries keep who made them, and each device's history stays its own", async () => {
    const { laptop, phone } = await together();
    const mine = await value(laptop.storage.history.changes());
    const log = await value(laptop.storage.history.log());
    await write(phone.storage, "two");
    const theirs = await value(phone.storage.history.changes());
    await value(syncWorld(phone));
    await value(syncWorld(laptop));

    expect(await value(laptop.storage.history.changes())).toEqual(mine);
    expect(await value(laptop.storage.history.log())).toEqual(log);
    const { changes } = await logOf(laptop.storage);
    expect(changes.find(({ id }) => id === "two-run")).toEqual({
      id: "two-run",
      version: "main",
      who: "agent",
      why: { session: "s", topic: "t" },
      label: null,
      burst: null,
    });
    expect(theirs.changes.map(({ id }) => id).sort()).toEqual(
      changes
        .map(({ id }) => id)
        .filter((id) => theirs.changes.some((change) => change.id === id))
        .sort(),
    );
    // What the laptop writes next is its own change, on its own list.
    await value(laptop.storage.storyRecords.save(probe("two", "mine"), writer));
    const after = await value(laptop.storage.history.changes());
    expect(after.changes.slice(1)).toEqual([...mine.changes]);
    expect(await value(laptop.storage.history.log())).toHaveLength(
      log.length + 1,
    );
  });

  test("a new device can write before its log arrives, and the log can stop and go on", async () => {
    const from = server();
    const laptop = { storage: await open(), transport: from.transport };
    await value(turnOn({ ...laptop, name: "World" }));
    // Each bundle is over a page's room, so each page holds part of one.
    for (const n of [1, 2, 3]) {
      const noise = Array.from(
        crypto.getRandomValues(new Uint8Array(60_000)),
        (byte) => byte.toString(16),
      ).join("");
      await value(
        laptop.storage.documents.save(scene(`s${n}`, Array(9).fill(noise))),
      );
      await value(
        laptop.storage.storyRecords.save(
          probe(
            `p${n}`,
            crypto.getRandomValues(new Uint32Array(90_000)).join(),
          ),
        ),
      );
      await value(syncWorld(laptop));
    }
    expect(
      from.rows("SELECT * FROM bundles WHERE part > 0").length,
    ).toBeGreaterThan(0);
    const [listed] = await value(listWorlds(from.transport));
    const phone = { storage: await open(), transport: from.transport };
    await value(openWorld({ ...phone, world: listed?.world ?? "" }));
    expect(await worldOf(phone.storage)).toEqual(await worldOf(laptop.storage));
    expect(await value(phone.storage.sync.revisions())).toEqual([]);

    await value(phone.storage.storyRecords.save(probe("early", "x"), writer));
    expect(await value(syncWorld(phone))).toEqual({ received: 0, sent: 1 });
    await value(syncWorld(laptop));

    const kept = [];
    let done = false;
    for (let i = 0; !done && i < 40; i += 1) {
      // One at a time, though no bundle here fits a page.
      done = await value(fetchLog(phone, 1));
      kept.push((await value(phone.storage.sync.revisions())).length);
      // A device can close here; a sync can run here.
      if (i === 1) {
        await value(laptop.storage.storyRecords.save(probe("late", "y")));
        await value(syncWorld(laptop));
        await value(syncWorld(phone));
      }
    }
    expect(done).toBe(true);
    expect(new Set(kept).size).toBeGreaterThan(2);
    expect((await value(phone.storage.sync.state()))?.log).toBeNull();
    await expectSame(from, laptop.storage, phone.storage);
  });

  test("a first upload that stops anywhere shows no world, and starting again finishes it", async () => {
    let finished = false;
    for (let stop = 0; !finished; stop += 1) {
      for (const how of ["before", "after"] as const) {
        const from = server();
        const storage = await open();
        await write(storage);
        let left = stop;
        const spoiled = from.connect(() => (left-- === 0 ? how : null));
        const first = await turnOn({
          storage,
          transport: spoiled.transport,
          name: "World",
        });
        finished = first.isOk();
        const shown = await value(listWorlds(from.transport));
        // Only an end whose answer was lost shows it.
        const ended = how === "after" && spoiled.asked.at(-1) === "finish";
        expect(shown).toHaveLength(finished || ended ? 1 : 0);
        // Writing goes on meanwhile, and goes with the next sync.
        await value(storage.storyRecords.save(probe("since", "x"), writer));
        const again = { storage, transport: from.transport };
        await value(turnOn({ ...again, name: "World" }));
        await value(syncWorld(again));
        expect(from.rows("SELECT * FROM worlds")).toHaveLength(1);
        const phone = { storage: await open(), transport: from.transport };
        const [listed] = await value(listWorlds(from.transport));
        await value(openWorld({ ...phone, world: listed?.world ?? "" }));
        await value(fetchLog(phone));
        await expectSame(from, storage, phone.storage);
      }
    }
  });

  test("a first upload the server keeps refusing gives up, and can go on later", async () => {
    const from = server();
    const storage = await open();
    await write(storage);
    let asked = 0;
    const refusing: SyncTransport = {
      ...from.transport,
      send: (operation, request) => {
        asked += 1;
        return operation === "push"
          ? errAsync({ kind: "refused", message: "" })
          : from.transport.send(operation, request);
      },
    };
    const turning = { storage, name: "World" };
    expect(await failed(turnOn({ ...turning, transport: refusing }))).toEqual({
      kind: "busy",
    });
    expect(asked).toBeLessThan(6);
    await value(turnOn({ ...turning, transport: from.transport }));
    expect(await value(listWorlds(from.transport))).toHaveLength(1);
  });

  test("a push another device got ahead of is combined with it, and sent again", async () => {
    const { from, laptop, phone } = await together();
    await write(phone.storage, "two");
    await value(laptop.storage.storyRecords.save(probe("mine", "x"), writer));
    let ahead = true;
    // The phone's push lands after the laptop has pulled.
    const slow = from.connect(async (operation) => {
      if (operation === "push" && ahead) {
        ahead = false;
        await value(syncWorld(phone));
      }
      return null;
    });
    const { received, sent } = await value(
      syncWorld({ storage: laptop.storage, transport: slow.transport }),
    );
    expect(received).toBeGreaterThan(0);
    expect(sent).toBe(1);
    expect(slow.asked).toEqual(["pull", "push", "pull", "push"]);
    await value(syncWorld(phone));
    await expectSame(from, laptop.storage, phone.storage);
  });

  test("what both devices wrote apart is in both, whoever syncs first", async () => {
    const { from, laptop, phone } = await together();
    await write(phone.storage, "two");
    await value(laptop.storage.storyRecords.save(probe("mine", "x"), writer));
    const [entry] = (await value(laptop.storage.history.log())).slice(-1);
    await value(syncWorld(phone));
    await value(syncWorld(laptop));
    // Nobody else touched what it wrote, so it was sent as it was written.
    expect((await value(laptop.storage.history.log())).at(-1)).toEqual(
      entry as HistoryEntry,
    );
    await value(syncWorld(phone));
    await expectSame(from, laptop.storage, phone.storage);
    const world = await worldOf(phone.storage);
    expect(world.documents.map(({ id }) => id)).toEqual(["one", "two"]);
    expect(world.storyRecords.map(({ id }) => id)).toContain("count/mine");
  });

  test("a push whose answer was lost is found, not sent twice", async () => {
    const { from, laptop, phone } = await together();
    await value(laptop.storage.storyRecords.save(probe("mine", "x"), writer));
    const before = await everything(laptop.storage);
    const { transport } = from.connect((operation) =>
      operation === "push" ? "after" : null,
    );
    expect(
      (await failed(syncWorld({ storage: laptop.storage, transport }))).kind,
    ).toBe("network");
    // It landed, and this device doesn't take that for granted.
    expect(await everything(laptop.storage)).toEqual(before);
    const pushes = from.rows("SELECT * FROM pushes").length;

    await value(laptop.storage.storyRecords.save(probe("later", "y"), writer));
    expect(await value(syncWorld(laptop))).toEqual({ received: 0, sent: 2 });
    expect(from.rows("SELECT * FROM pushes")).toHaveLength(pushes + 1);
    await value(syncWorld(phone));
    await expectSame(from, laptop.storage, phone.storage);
  });

  test("a lost answer followed by another device's push: what landed counts as sent", async () => {
    const { from, laptop, phone } = await together();
    const lose = async () => {
      const { transport } = from.connect((operation) =>
        operation === "push" ? "after" : null,
      );
      await failed(syncWorld({ storage: laptop.storage, transport }));
    };
    await value(laptop.storage.storyRecords.save(probe("mine", "x"), writer));
    await lose();
    await value(syncWorld(phone));
    await value(phone.storage.storyRecords.save(probe("mine", "z"), writer));
    await value(syncWorld(phone));
    expect(await value(syncWorld(laptop))).toEqual({ received: 1, sent: 1 });
    expect(await value(laptop.storage.storyRecords.load("count/mine"))).toEqual(
      probe("mine", "z"),
    );
    await expectSame(from, laptop.storage, phone.storage);

    // With something newer here as well, only that is combined and sent.
    await value(laptop.storage.storyRecords.save(probe("mine", "a"), writer));
    await lose();
    await value(syncWorld(phone));
    await value(phone.storage.storyRecords.save(probe("other", "b"), writer));
    await value(syncWorld(phone));
    await value(laptop.storage.storyRecords.save(probe("mine", "c"), writer));
    expect(await value(syncWorld(laptop))).toEqual({ received: 1, sent: 2 });
    expect(await value(laptop.storage.storyRecords.load("count/mine"))).toEqual(
      probe("mine", "c"),
    );
    // Its own older text is no other device's.
    expect(await conflictsIn(laptop.storage)).toEqual([]);
    await value(syncWorld(phone));
    await expectSame(from, laptop.storage, phone.storage);
  });

  test("something written while a pull runs is not written over", async () => {
    const { from, laptop, phone } = await together();
    await value(phone.storage.storyRecords.save(probe("one", "phone"), writer));
    await value(syncWorld(phone));
    const { storage } = laptop;
    let typed = false;
    const slow: SyncTransport = {
      ...from.transport,
      send: (operation, request) =>
        from.transport.send(operation, request).andThen((answer) => {
          if (typed) return from.transport.send(operation, request);
          typed = true;
          return storage.storyRecords
            .save(probe("one", "laptop"), writer)
            .mapErr(() => ({ kind: "network", message: "" }) as const)
            .map(() => answer);
        }),
    };
    await value(syncWorld({ storage, transport: slow }));
    expect(await value(storage.storyRecords.load("count/one"))).toEqual(
      probe("one", "laptop"),
    );
    // The other device's is listed beside it, with where each came from.
    const change = async (of: StorageAdapter, nth: number) => {
      const { changes } = await value(of.history.changes());
      const { device = "", id = "" } = changes[nth] ?? {};
      return { device, change: id };
    };
    expect(await conflictsIn(storage)).toEqual([
      {
        collection: "storyRecords",
        key: "count/one",
        unit: "data:notes",
        texts: [{ value: "phone", from: await change(phone.storage, 0) }],
        // The change after it is the one that lists this conflict.
        kept: { value: "laptop", from: await change(storage, 1) },
      },
    ]);
    await value(syncWorld(phone));
    await expectSame(from, storage, phone.storage);
  });

  /**
   * The laptop has "Once" changed to "Twice over" by the change `mine`, and
   * the phone has sent "Received" for the other paragraph.
   */
  async function undoing() {
    const { from, laptop: inner, phone } = await together();
    const { storage: base } = inner;
    await value(
      base.documents.save(scene("one", ["Twice over", "Twice"]), {
        who: "agent",
        change: "mine",
      }),
    );
    await value(syncWorld(inner));
    await value(syncWorld(phone));
    await value(
      phone.storage.documents.save(scene("one", ["Twice over", "Received"], 5)),
    );
    await value(syncWorld(phone));
    let started: Promise<Result<unknown, unknown>> | null = null;
    /** Starts `other` just before the first write, and gives it time. */
    const interrupted =
      (other: () => ResultAsync<unknown, unknown>) =>
      <T, E>(write: () => ResultAsync<T, E>): ResultAsync<T, E> => {
        if (started) return write();
        started = (async () => await other())();
        return ResultAsync.fromSafePromise(
          Promise.race([started, Bun.sleep(60)]),
        ).andThen(write);
      };
    const settledSame = async (storage: StorageAdapter) => {
      expect((await started)?.isOk()).toBe(true);
      const laptop = { storage, transport: from.transport };
      await value(syncWorld(laptop));
      await value(syncWorld(phone));
      expect((await value(storage.documents.load("one"))).content).toEqual(
        scene("one", ["Once", "Received"]).content,
      );
      expect(await conflictsIn(storage)).toEqual([]);
      await expectSame(from, storage, phone.storage);
    };
    return { from, base, interrupted, settledSame };
  }

  test("a sync that arrives in the middle of an undo waits for it", async () => {
    const { from, base, interrupted, settledSame } = await undoing();
    const land = interrupted(() =>
      syncWorld({ storage, transport: from.transport }),
    );
    const storage: StorageAdapter = {
      ...base,
      batch: (writes, origin) => land(() => base.batch(writes, origin)),
    };
    await value(undoChange(storage, "mine"));
    await settledSame(storage);
  });

  test("an undo asked for in the middle of a sync waits for it", async () => {
    const { from, base, interrupted, settledSame } = await undoing();
    const land = interrupted(() => undoChange(storage, "mine"));
    const storage: StorageAdapter = {
      ...base,
      sync: {
        ...base.sync,
        write: (write) =>
          write.live
            ? land(() => base.sync.write(write))
            : base.sync.write(write),
      },
    };
    await value(syncWorld({ storage, transport: from.transport }));
    await settledSame(storage);
  });

  test("two fetches of the log at once both end with all of it", async () => {
    const from = server();
    const laptop = { storage: await open(), transport: from.transport };
    await value(turnOn({ ...laptop, name: "World" }));
    for (const n of [1, 2, 3]) {
      // Each bundle takes several pages.
      const noise = Array.from({ length: 16 }, () =>
        crypto.getRandomValues(new Uint32Array(16_000)).join(),
      ).join();
      await value(laptop.storage.storyRecords.save(probe(`p${n}`, noise)));
      await value(syncWorld(laptop));
    }
    const parts = from.rows("SELECT * FROM bundles WHERE part > 0");
    expect(parts.length).toBeGreaterThan(0);
    const [listed] = await value(listWorlds(from.transport));
    const phone = { storage: await open(), transport: from.transport };
    await value(openWorld({ ...phone, world: listed?.world ?? "" }));
    // The first holds part of a bundle when the second stores all of it.
    let pulls = 0;
    const slow = from.connect(async (operation) => {
      if (operation === "pull" && ++pulls === 2) await Bun.sleep(100);
      return null;
    });
    const both = await Promise.all([
      fetchLog({ ...phone, transport: slow.transport }),
      fetchLog(phone, 1),
    ]);
    expect(both.map((each) => each._unsafeUnwrap())).toEqual([true, true]);
    await expectSame(from, laptop.storage, phone.storage);
  });

  test("a write whose answer storage lost is known to have landed", async () => {
    const { from, laptop, phone } = await together();
    await value(phone.storage.storyRecords.save(probe("new", "x"), writer));
    await value(syncWorld(phone));
    const { storage: base } = laptop;
    let lost = 0;
    const storage: StorageAdapter = {
      ...base,
      // As a connection that closed under the write is opened again.
      guardedWrite: (attempt) =>
        attempt(storage).orElse((error) =>
          error.kind === "failure" ? attempt(storage) : errAsync(error),
        ),
      sync: {
        ...base.sync,
        write: (write) =>
          base.sync.write(write).andThen((done) =>
            write.live && lost++ === 0
              ? errAsync({
                  kind: "failure",
                  operation: "save",
                  message: "closed",
                  cause: null,
                } as const)
              : okAsync(done),
          ),
      },
    };
    const shown: (readonly string[])[] = [];
    const { received } = await value(
      syncWorld({
        storage,
        transport: from.transport,
        hold: (_, write) =>
          write(() => ok(undefined))
            .map(({ value, written }) => {
              shown.push([...written.collections]);
              return value;
            })
            .mapErr((error) => error as SyncError),
      }),
    );
    expect(lost).toBe(1);
    expect(received).toBe(1);
    // What was written is shown, though the first answer said it had failed.
    expect(shown).toEqual([["storyRecords"]]);
    await expectSame(from, storage, phone.storage);
  });

  test("no record, bundle or start is too big", async () => {
    const from = server();
    const laptop = { storage: await open(), transport: from.transport };
    const noise = () =>
      Array.from({ length: 5 }, () =>
        String.fromCharCode(
          ...crypto
            .getRandomValues(new Uint16Array(60_000))
            .map((unit) => 0x4e00 + (unit % 0x5000)),
        ),
      ).join("🏮");
    const big = scene("big", [noise(), noise(), noise()]);
    expect(Buffer.byteLength(JSON.stringify(big))).toBeGreaterThan(2_000_000);
    await value(laptop.storage.documents.save(big));
    await value(turnOn({ ...laptop, name: "World" }));
    const phone = { storage: await open(), transport: from.transport };
    const [listed] = await value(listWorlds(from.transport));
    await value(openWorld({ ...phone, world: listed?.world ?? "" }));
    await value(fetchLog(phone));
    await expectSame(from, laptop.storage, phone.storage);
    // And in an ordinary push.
    await value(
      phone.storage.documents.save(
        scene("big", [noise(), noise(), noise()], 2),
      ),
    );
    await value(syncWorld(phone));
    await value(syncWorld(laptop));
    await expectSame(from, laptop.storage, phone.storage);
  });

  test("a start another device recorded in Main replaces the world, with its state", async () => {
    const { from, laptop, phone, world } = await together();
    const { agreed } = (await value(laptop.storage.sync.state())) ?? {};
    const state = {
      ...EMPTY_STATE,
      storyRecords: Array.from({ length: 40 }, (_, i) =>
        probe(`${i}`, "x".repeat(80_000)),
      ),
    };
    const entry: HistoryEntry = {
      kind: "start",
      reason: "version",
      device: "third",
      seq: 1,
      at: 5,
      version: "main",
      change: "back",
      records: [],
      links: [],
      mark: { head: null, exact: true, snapshot: null },
    };
    const kept = Object.values(await worldOf(laptop.storage)).flat();
    expect(kept.length).toBeGreaterThan(0);
    const cleared = from.rows("SELECT DISTINCT collection, key FROM records");
    await value(
      from.transport.send("push", {
        world,
        base: agreed ?? 0,
        device: "third",
        follows: null,
        first: 1,
        last: 1,
        version: "main",
        bundle: await encodeBundle({
          device: "third",
          entries: [entry],
          changes: [
            {
              id: "back",
              version: "main",
              who: "writer",
              why: {},
              label: "restoreVersion",
              burst: null,
            },
          ],
          starts: [{ seq: 1, state }],
          about: {},
        }),
        records: [
          ...cleared.map(({ collection, key }) => ({
            collection: String(collection),
            key: String(key),
            json: "{}",
            deleted: true,
          })),
          ...state.storyRecords.map((record) => ({
            collection: "storyRecords",
            key: record.id,
            json: JSON.stringify(record),
            deleted: false,
          })),
        ],
      }),
    );
    await value(syncWorld(laptop));
    await value(syncWorld(phone));
    expect((await worldOf(phone.storage)).storyRecords).toHaveLength(40);
    await expectSame(from, laptop.storage, phone.storage);
  });

  test("a record this build couldn't have stored is refused, and nothing of it lands", async () => {
    const { from, laptop, world } = await together();
    const { agreed } = (await value(laptop.storage.sync.state())) ?? {};
    const push = async (bundle: string) =>
      value(
        from.transport.send("push", {
          world,
          base: agreed ?? 0,
          device: "third",
          follows: null,
          first: 1,
          last: 1,
          version: "main",
          bundle,
          records: [],
        }),
      );
    await push(
      await encodeBundle({
        device: "third",
        entries: [
          {
            kind: "edit",
            device: "third",
            seq: 1,
            at: 5,
            version: "main",
            change: "c",
            links: [],
            records: [
              {
                collection: "storyRecords",
                key: "count/bad",
                before: null,
                after: 5,
                parts: [{ part: "field:colour", after: "blue" }],
              },
            ],
          },
        ],
        changes: [
          {
            id: "c",
            version: "main",
            who: "writer",
            why: {},
            label: null,
            burst: null,
          },
        ],
        starts: [],
        about: {},
      }),
    );
    const before = await everything(laptop.storage);
    const refused = {
      kind: "invalid_record",
      rev: (agreed ?? 0) + 1,
      collection: "storyRecords",
      key: "count/bad",
    };
    expect(await failed(syncWorld(laptop))).toMatchObject(refused);
    expect(await everything(laptop.storage)).toEqual(before);
    // Bundles of a later build say so.
    const newer = JSON.stringify({ format: 2 });
    from.db.sqlite
      .query("UPDATE bundles SET body = ? WHERE rev = ?")
      .run(
        Buffer.from(Bun.gzipSync(Buffer.from(newer))).toString("base64"),
        (agreed ?? 0) + 1,
      );
    expect(await failed(syncWorld(laptop))).toEqual({ kind: "newer_app" });
  });

  test("a device that shares this one's ID and pushes while the world opens is noticed", async () => {
    const { from, laptop, world } = await together();
    for (const during of ["status", "records"]) {
      const storage = await open();
      const { device } = await value(storage.sync.place());
      const { agreed } = (await value(laptop.storage.sync.state())) ?? {};
      let pushed = false;
      const slow = from.connect(async (operation) => {
        if (operation !== during || pushed) return null;
        pushed = true;
        await value(
          from.transport.send("push", {
            world,
            base: agreed ?? 0,
            device,
            follows: null,
            first: 1,
            last: 1,
            version: "main",
            bundle: await encodeBundle({
              device,
              entries: [
                {
                  kind: "edit",
                  device,
                  seq: 1,
                  at: 5,
                  version: "main",
                  change: "c",
                  links: [],
                  records: [],
                },
              ],
              changes: [
                {
                  id: "c",
                  version: "main",
                  who: "writer",
                  why: {},
                  label: null,
                  burst: null,
                },
              ],
              starts: [],
              about: {},
            }),
            records: [],
          }),
        );
        return null;
      });
      const phone = { storage, transport: slow.transport };
      await value(openWorld({ ...phone, world }));
      expect(pushed).toBe(true);
      await value(syncWorld(phone));
      await value(storage.storyRecords.save(probe(during, "mine"), writer));
      // Without an ID of its own it could never send this.
      expect((await value(syncWorld(phone))).sent).toBe(1);
      await value(syncWorld(laptop));
    }
  });

  test("an edit to another device's annotation says which document it is about", async () => {
    const { from, laptop, phone } = await together();
    const annotate = (at: StorageAdapter, words: string, updatedAt: number) =>
      value(
        at.annotations.save(
          {
            id: "theirs",
            documentId: "one",
            kind: "note",
            data: { text: words },
            updatedAt,
          },
          writer,
        ),
      );
    await annotate(phone.storage, "made", 1);
    await value(syncWorld(phone));
    await value(syncWorld(laptop));
    const sent: string[] = [];
    const listening: SyncTransport = {
      ...from.transport,
      send: (operation, request) => {
        if ("bundle" in request) sent.push(request.bundle);
        return from.transport.send(operation, request);
      },
    };
    await annotate(laptop.storage, "edited", 2);
    await annotate(laptop.storage, "edited again", 3);
    await value(syncWorld({ storage: laptop.storage, transport: listening }));
    const { device, last } = await value(laptop.storage.sync.place());
    const bundle = await value(
      decodeBundle(sent[0] ?? "", { rev: 1, device, first: last - 1, last }),
    );
    expect(bundle.about).toEqual({ theirs: "one" });
  });

  test("records that change while they download are fetched again", async () => {
    const { from, laptop, world } = await together();
    await value(
      laptop.storage.documents.save(scene("long", ["x".repeat(1_500_000)])),
    );
    await value(syncWorld(laptop));
    let pushed = false;
    const slow = from.connect(async (operation) => {
      if (operation === "records" && slow.asked.length === 3 && !pushed) {
        pushed = true;
        // On a page that has already come.
        await value(laptop.storage.annotations.delete("one-note", writer));
        await value(syncWorld(laptop));
      }
      return null;
    });
    const storage = await open();
    await value(openWorld({ storage, transport: slow.transport, world }));
    expect(pushed).toBe(true);
    expect(await worldOf(storage)).toEqual(await worldOf(laptop.storage));
  });

  test("a world that holds anything isn't replaced by one from the server", async () => {
    const { from, world } = await together();
    const storage = await open();
    await write(storage, "mine");
    const before = await everything(storage);
    expect(
      await failed(openWorld({ storage, transport: from.transport, world })),
    ).toEqual({ kind: "not_empty" });
    expect(await everything(storage)).toEqual(before);
    expect(
      await failed(syncWorld({ storage, transport: from.transport })),
    ).toEqual({ kind: "not_syncing" });
  });
});

// ------------------------------------------------------------------ Profiles

describe("a copied browser profile", () => {
  /** A laptop that syncs, and what copying its profile gives. */
  async function copied() {
    const from = server();
    const factory = new IDBFactory();
    const laptop = {
      storage: await openDatabase(factory, "profile"),
      transport: from.transport,
    };
    await write(laptop.storage);
    await value(turnOn({ ...laptop, name: "World" }));
    const copy = async () => ({
      storage: await openDatabase(await databaseOf(await readStores(factory))),
      transport: from.transport,
    });
    return { from, laptop, copy };
  }

  test("takes a new ID once its old one is used elsewhere, and both go on", async () => {
    const { from, laptop, copy } = await copied();
    const twin = await copy();
    const history = await value(twin.storage.history.changes());
    const log = await value(twin.storage.history.log());

    await value(laptop.storage.storyRecords.save(probe("a", "laptop"), writer));
    await value(syncWorld(laptop));
    await value(syncWorld(twin));
    const place = await value(twin.storage.sync.place());
    expect(place.device).not.toBe("profile");
    expect(place.line).toEqual([{ device: "profile", through: log.length }]);
    // Its history still lists what it did before, and nothing it didn't.
    const strip = ({ changes }: typeof history) =>
      changes.map((change) => ({ ...change, device: "" }));
    expect(strip(await value(twin.storage.history.changes()))).toEqual(
      strip(history),
    );
    expect(await value(twin.storage.history.log())).toEqual(log);

    await value(twin.storage.storyRecords.save(probe("b", "twin"), writer));
    await value(syncWorld(twin));
    await value(laptop.storage.storyRecords.save(probe("c", "laptop"), writer));

    // The server has the shared log once, and what each did after.
    const pushes = from.rows("SELECT device, first, last FROM pushes");
    const n = log.length;
    expect(pushes.slice(-2)).toEqual([
      { device: "profile", first: n + 1, last: n + 1 },
      { device: place.device, first: n + 1, last: n + 1 },
    ]);
    expect(
      pushes
        .filter(({ last }) => Number(last) <= n)
        .every(({ device }) => device === "profile"),
    ).toBe(true);
    expect((await value(twin.storage.history.log())).at(-1)).toMatchObject({
      device: place.device,
      seq: n + 1,
    });
    expect(await replayed(twin.storage)).toEqual(await worldOf(twin.storage));

    const phone = { storage: await openDatabase(), transport: from.transport };
    const [listed] = await value(listWorlds(from.transport));
    await value(openWorld({ ...phone, world: listed?.world ?? "" }));
    await value(fetchLog(phone));
    await expectSame(from, twin.storage, phone.storage);
    for (const device of [laptop, twin]) await value(syncWorld(device));
    await expectSame(from, laptop.storage, twin.storage);
  });

  test("with unsent changes on both sides, its own get new names and are combined", async () => {
    const { from, laptop, copy } = await copied();
    // Written before the copy, so both hold it unsent.
    await value(laptop.storage.storyRecords.save(probe("s", "shared"), writer));
    const twin = await copy();
    await value(laptop.storage.storyRecords.save(probe("a", "laptop"), writer));
    await value(twin.storage.storyRecords.save(probe("b", "twin"), writer));
    const log = await value(twin.storage.history.log());
    const n = log.length;
    await value(syncWorld(laptop));
    expect(await value(syncWorld(twin))).toEqual({ received: 1, sent: 2 });
    const { device, line } = await value(twin.storage.sync.place());
    expect(device).not.toBe("profile");
    expect(line).toEqual([{ device: "profile", through: n - 1 }]);
    expect(await value(twin.storage.history.log())).toEqual(
      log.map((entry) => (entry.seq === n ? { ...entry, device } : entry)),
    );
    await value(syncWorld(laptop));
    await expectSame(from, laptop.storage, twin.storage);
  });

  /** Both wrote what the copy has, and each then undoes it. */
  async function undone(before: (laptop: StorageAdapter) => Promise<void>) {
    const { from, laptop, copy } = await copied();
    const change = { who: "agent", change: "run" } as const;
    await value(
      laptop.storage.documents.save(scene("one", ["New", "Newer"]), change),
    );
    await value(syncWorld(laptop));
    const twin = await copy();
    await before(laptop.storage);
    for (const { storage } of [laptop, twin])
      expect((await value(undoChange(storage, "run"))).outcome).toBe("undone");
    for (const device of [laptop, twin, laptop]) await value(syncWorld(device));
    await expectSame(from, laptop.storage, twin.storage);
    const [document] = (await worldOf(twin.storage)).documents;
    return { laptop, twin, document };
  }

  test("two devices that undo one change while apart undo it once", async () => {
    const { laptop, twin, document } = await undone(async () => {});
    expect(document?.content).toEqual(scene("one", ["Once", "Twice"]).content);
    expect(await conflictsIn(twin.storage)).toEqual([]);
    // Each recorded it under one name, and the second found nothing left to do.
    const { entries } = await logOf(twin.storage);
    const undos = entries.filter(({ change }) => change === "undo/1/run");
    expect(undos.map(({ records }) => records.length)).toEqual([1, 0]);
    expect(new Set(undos.map(({ device }) => device)).size).toBe(2);
    for (const { storage } of [laptop, twin])
      expect((await value(undoChange(storage, "run"))).outcome).toBe("already");
  });

  test("two undos that could take back different parts combine like other changes", async () => {
    // The laptop had written over one of the two paragraphs, so it keeps that.
    const { twin, document } = await undone(async (storage) => {
      await value(storage.documents.save(scene("one", ["New", "Mine"], 5)));
    });
    expect(document?.content).toEqual(scene("one", ["Once", "Twice"]).content);
    expect(await conflictsIn(twin.storage)).toMatchObject([
      { unit: "block:one-1", texts: [{ value: text("one-1", "Mine") }] },
    ]);
  });

  test("that wrote nothing of its own takes in what the other sent of their shared log", async () => {
    const { from, laptop, copy } = await copied();
    await value(laptop.storage.storyRecords.save(probe("s", "shared"), writer));
    const twin = await copy();
    await value(laptop.storage.storyRecords.save(probe("a", "laptop"), writer));
    await value(syncWorld(laptop));
    // One of the two entries in that push is this device's too.
    expect(await value(syncWorld(twin))).toEqual({ received: 1, sent: 1 });
    await expectSame(from, laptop.storage, twin.storage);
  });
});

test("a browser that opens a world it had before takes a new ID for it", async () => {
  const from = server();
  const laptop = {
    storage: await openDatabase(undefined, "profile"),
    transport: from.transport,
  };
  await write(laptop.storage);
  await value(turnOn({ ...laptop, name: "World" }));
  const [listed] = await value(listWorlds(from.transport));
  const again = {
    storage: await openDatabase(undefined, "profile"),
    transport: from.transport,
  };
  await value(openWorld({ ...again, world: listed?.world ?? "" }));
  await value(again.storage.storyRecords.save(probe("again", "x"), writer));
  expect(await value(syncWorld(again))).toEqual({ received: 0, sent: 1 });
  await value(fetchLog(again));
  await value(syncWorld(laptop));
  await expectSame(from, laptop.storage, again.storage);
});

// ------------------------------------------------------------------ Versions

test("a world with versions syncs Main, and the whole log with every start", async () => {
  const from = server();
  const factory = await databaseOf(await loadFixture("world-v11.json"));
  const laptop = {
    storage: await openDatabase(factory),
    transport: from.transport,
  };
  await value(turnOn({ ...laptop, name: "Lighthouse" }));
  const phone = { storage: await openDatabase(), transport: from.transport };
  const [listed] = await value(listWorlds(from.transport));
  await value(openWorld({ ...phone, world: listed?.world ?? "" }));
  await value(fetchLog(phone));
  await expectSame(from, laptop.storage, phone.storage);
  const { starts, entries } = await logOf(phone.storage);
  expect(starts).toHaveLength(2);
  expect(new Set(entries.map(({ version }) => version)).size).toBe(2);

  // Another version open: sync waits, and goes on when Main is back.
  const versions = versionsOf(laptop.storage);
  const other = (await value(laptop.storage.versions.list())).versions.find(
    ({ id }) => id !== "main",
  );
  await versions.open(other?.id ?? "");
  await value(laptop.storage.storyRecords.save(probe("elsewhere", "x")));
  expect(await failed(syncWorld(laptop))).toEqual({
    kind: "other_version",
    version: other?.id ?? "",
  });
  await versions.open("main");
  await value(laptop.storage.storyRecords.save(probe("here", "x")));
  await value(syncWorld(laptop));
  await value(syncWorld(phone));
  expect(
    (await phone.storage.storyRecords.load("count/elsewhere")).isErr(),
  ).toBe(true);
  await expectSame(from, laptop.storage, phone.storage);
});
