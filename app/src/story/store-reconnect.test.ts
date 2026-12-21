import { expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { err, errAsync, ok, okAsync, ResultAsync } from "neverthrow";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { failure } from "~/storage/internal";
import { createMemoryStorage } from "~/storage/memory";
import { createConnectedStorage } from "~/workspace/connected-storage";
import { createStorageConnection } from "~/workspace/connection";
import { loadStory, saveStory, transactStory } from "./store";
import { newStory } from "./story";

for (const adapter of ["memory", "indexeddb"] as const) {
  for (const changeStory of [false, true]) {
    test(`${adapter}: the live source check runs after asynchronous ${changeStory ? "story" : "companion"} preparation on reconnect`, async () => {
      const memory = createMemoryStorage();
      const factory = new IDBFactory();
      const open = () =>
        adapter === "memory"
          ? okAsync(memory)
          : openIndexedDbStorage({ name: "conditional-write", factory });
      const first = (await open())._unsafeUnwrap();
      (await saveStory(first, newStory("Original")))._unsafeUnwrap();
      const entered = Promise.withResolvers<void>();
      const resume = Promise.withResolvers<void>();
      let attempts = 0,
        preparations = 0,
        checks = 0,
        dirty = false;
      const connection = createStorageConnection(
        {
          ...first,
          close: () => {
            if (adapter === "indexeddb") first.close();
          },
          batch: () => {
            attempts++;
            return errAsync(
              failure({ operation: "save" }, new Error("first write failed")),
            );
          },
        },
        () =>
          open().map((db) => {
            let reads = 0;
            return {
              ...db,
              storyRecords: {
                ...db.storyRecords,
                list: () => {
                  // Hold saveNow's final asynchronous read on the second attempt.
                  if (!changeStory || ++reads !== 2)
                    return db.storyRecords.list();
                  entered.resolve();
                  return ResultAsync.fromSafePromise(resume.promise).andThen(
                    () => db.storyRecords.list(),
                  );
                },
              },
              batch: (writes) => {
                attempts++;
                return db.batch(writes);
              },
            };
          }),
      );
      const storage = createConnectedStorage(connection, false);
      const result = transactStory(
        storage,
        (story, current) => {
          preparations++;
          // Use the supplied adapter for every read in this attempt.
          const prepared = current.documents.list().map(() => ({
            story: changeStory ? { ...story, premise: "Approved" } : story,
            alongside: [
              {
                kind: "saveAgentRecord" as const,
                record: {
                  id: "approved",
                  sessionId: "review",
                  kind: "decision",
                  data: true,
                  updatedAt: 1,
                },
              },
            ],
            value: "approved",
          }));
          if (changeStory || preparations !== 2) return prepared;
          entered.resolve();
          return ResultAsync.fromSafePromise(resume.promise).andThen(
            () => prepared,
          );
        },
        1,
        () => {
          checks++;
          return dirty
            ? err({
                kind: "invalid_story",
                message: "The editor has an unfinished edit.",
              })
            : ok(undefined);
        },
      );
      await entered.promise;
      dirty = true;
      resume.resolve();
      expect((await result)._unsafeUnwrapErr()).toMatchObject({
        kind: "invalid_story",
        message: "The editor has an unfinished edit.",
      });
      expect(preparations).toBe(2);
      expect(checks).toBe(changeStory ? 4 : 2);
      expect(attempts).toBe(1);
      expect((await loadStory(storage))._unsafeUnwrap().premise).toBe(
        "Original",
      );
      expect((await storage.agentRecords.load("approved")).isErr()).toBe(true);
      connection.close();
    });
  }
}
