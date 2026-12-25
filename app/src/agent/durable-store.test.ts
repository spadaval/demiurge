import { describe, expect, test } from "bun:test";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { registerStorageConformance } from "@earendil-works/pi-durable/testing";
import { IDBFactory } from "fake-indexeddb";
import { openIndexedDbStorage } from "../storage/indexeddb";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter } from "../storage/types";
import { openWorldStore } from "./durable";

/**
 * `pi-durable`'s own suite for a store. Each case gets a world of its own.
 * With `reopened`, every commit is played again from the world's records
 * before the next read, so what a case sees is what was stored.
 */
const runner = { describe, expect, it: test };

registerStorageConformance(runner, "in a world in memory", async (use) => {
  const store = await openWorldStore(createMemoryStorage(), "talk-1");
  await use(store);
  await store.close(BACKGROUND_CONTEXT);
});

const indexedDb = async (): Promise<StorageAdapter> =>
  (
    await openIndexedDbStorage({
      name: "worldcrafter",
      factory: new IDBFactory(),
    })
  )._unsafeUnwrap();

registerStorageConformance(runner, "in a world in IndexedDB", async (use) => {
  const world = await indexedDb();
  await use(await openWorldStore(world, "talk-1"));
});

registerStorageConformance(
  runner,
  "read back from the world after every commit",
  async (use) => {
    const world = await indexedDb();
    let store = await openWorldStore(world, "talk-1");
    let closed = false;
    await use(
      new Proxy(store, {
        get(_target, name) {
          const member = Reflect.get(store, name) as unknown;
          if (typeof member !== "function") return member;
          return async (...args: unknown[]) => {
            const result = await member.apply(store, args);
            if (name === "close") closed = true;
            if (name === "commit" && !closed)
              store = await openWorldStore(world, "talk-1");
            return result;
          };
        },
      }),
    );
  },
);

describe("the co-author's state in the world", () => {
  test("is no change to the world", async () => {
    for (const world of [createMemoryStorage(), await indexedDb()]) {
      const before = (await world.history.log())._unsafeUnwrap();
      const record = {
        id: "talk-1/state/000001",
        sessionId: "talk-1/state",
        kind: "state",
        data: { version: 1, seq: 1, writes: [] },
        updatedAt: 1,
      };
      (
        await world.batch([{ kind: "saveAgentRecord", record }])
      )._unsafeUnwrap();
      expect((await world.history.log())._unsafeUnwrap()).toEqual(before);
      expect(
        (await world.agentRecords.load(record.id))._unsafeUnwrap(),
      ).toEqual(record);
    }
  });
});
