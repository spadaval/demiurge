import { expect, test } from "bun:test";
import { errAsync, okAsync } from "neverthrow";
import { createMemoryStorage } from "~/storage/memory";
import { createStorageConnection } from "./connection";

const doc = (id: string) => ({ id, title: id, content: [], updatedAt: 1 });

test("while sealed, only the holder writes; everyone still reads", async () => {
  const storage = createMemoryStorage();
  const connection = createStorageConnection(storage, () => okAsync(storage));
  (
    await connection.run((s) => s.documents.save(doc("before")))
  )._unsafeUnwrap();

  const seal = connection.seal();
  if (seal === null) throw new Error("no seal");
  expect(connection.seal()).toBeNull();

  const refused = await connection.run((s) => s.documents.save(doc("other")));
  expect(refused._unsafeUnwrapErr()).toMatchObject({ kind: "read_only" });
  const read = await connection.run((s) => s.documents.list());
  expect(read._unsafeUnwrap().map((d) => d.id)).toEqual(["before"]);
  (await seal.run((s) => s.documents.save(doc("holder"))))._unsafeUnwrap();

  seal.release();
  (await connection.run((s) => s.documents.save(doc("after"))))._unsafeUnwrap();
  expect(
    (await storage.documents.list())._unsafeUnwrap().map((d) => d.id),
  ).toEqual(["after", "before", "holder"]);
  expect(connection.seal()).not.toBeNull();
});

test("an operation retried after a reopen is refused if the world was sealed meanwhile", async () => {
  const storage = createMemoryStorage();
  // The reopen gives a new adapter over the same world.
  const reopened = createMemoryStorage();
  const connection = createStorageConnection(storage, () => okAsync(reopened));
  let attempts = 0;
  let seal: ReturnType<typeof connection.seal> = null;
  const result = await connection.run((s) => {
    attempts += 1;
    if (attempts === 1) {
      // The first attempt fails as an aborted transaction would, and the
      // world is sealed before the retry.
      seal = connection.seal();
      return errAsync({
        kind: "failure" as const,
        operation: "save" as const,
        message: "aborted",
        cause: null,
      });
    }
    return s.documents.save(doc("late"));
  });
  expect(attempts).toBe(2);
  expect(seal).not.toBeNull();
  expect(result._unsafeUnwrapErr()).toMatchObject({ kind: "read_only" });
  expect((await reopened.documents.list())._unsafeUnwrap()).toEqual([]);
});
