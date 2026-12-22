import { expect, test } from "bun:test";
import { errAsync, okAsync, type ResultAsync } from "neverthrow";
import { failure } from "~/storage/internal";
import { createMemoryStorage } from "~/storage/memory";
import type {
  ReadOnlyError,
  StorageAdapter,
  StorageError,
} from "~/storage/types";
import { createConnectedStorage } from "./connected-storage";
import { createStorageConnection } from "./connection";

const document = { id: "d1", title: "Aldric", content: [], updatedAt: 1 };

function setup(readOnly: boolean) {
  const backing = createMemoryStorage();
  let reopened = 0;
  const connection = createStorageConnection(backing, () => {
    reopened++;
    return errAsync({
      kind: "failure",
      operation: "open",
      message: "no",
      cause: null,
    });
  });
  return {
    backing,
    storage: createConnectedStorage(connection, readOnly),
    reopened: () => reopened,
  };
}

async function contents(storage: StorageAdapter) {
  return {
    documents: (await storage.documents.list())._unsafeUnwrap(),
    worldEntries: (await storage.worldEntries.list())._unsafeUnwrap(),
    annotations: (await storage.annotations.list())._unsafeUnwrap(),
    requests: (await storage.requests.list())._unsafeUnwrap(),
    snapshots: (await storage.snapshots.list("d1"))._unsafeUnwrap(),
    outlines: (await storage.outlines.list())._unsafeUnwrap(),
    timelines: (await storage.timelines.list())._unsafeUnwrap(),
    storyRecords: (await storage.storyRecords.list())._unsafeUnwrap(),
    agentRecords: (await storage.agentRecords.list())._unsafeUnwrap(),
    talkRecords: (await storage.talkRecords.list())._unsafeUnwrap(),
    treeRecords: (await storage.treeRecords.list())._unsafeUnwrap(),
  };
}

test("a read-only tab's writes are refused before they reach storage; reads work", async () => {
  const { backing, storage, reopened } = setup(true);
  (await backing.documents.save(document))._unsafeUnwrap();
  const before = await contents(backing);

  const writes: [
    ResultAsync<unknown, StorageError>,
    Omit<ReadOnlyError, "kind">,
  ][] = [
    [
      storage.documents.save(document),
      { operation: "save", collection: "documents", id: "d1" },
    ],
    [
      storage.documents.delete("d1"),
      { operation: "delete", collection: "documents", id: "d1" },
    ],
    [
      storage.worldEntries.save({ documentId: "d1", facts: {}, updatedAt: 1 }),
      { operation: "save", collection: "worldEntries", id: "d1" },
    ],
    [
      storage.worldEntries.delete("d1"),
      { operation: "delete", collection: "worldEntries", id: "d1" },
    ],
    [
      storage.annotations.save({
        id: "a1",
        documentId: "d1",
        kind: "note",
        data: null,
        updatedAt: 1,
      }),
      { operation: "save", collection: "annotations", id: "a1" },
    ],
    [
      storage.annotations.delete("a1"),
      { operation: "delete", collection: "annotations", id: "a1" },
    ],
    [
      storage.requests.save({
        id: "r1",
        documentId: null,
        request: null,
        createdAt: 1,
      }),
      { operation: "save", collection: "requests", id: "r1" },
    ],
    [
      storage.requests.delete("r1"),
      { operation: "delete", collection: "requests", id: "r1" },
    ],
    [
      storage.snapshots.save({
        documentId: "d1",
        reason: "periodic",
        content: [],
      }),
      { operation: "save", collection: "snapshots" },
    ],
    [
      storage.outlines.save({ id: "o1", books: [], updatedAt: 1 }),
      { operation: "save", collection: "outlines", id: "o1" },
    ],
    [
      storage.outlines.delete("o1"),
      { operation: "delete", collection: "outlines", id: "o1" },
    ],
    [
      storage.timelines.save({ id: "t1", timeline: null, updatedAt: 1 }),
      { operation: "save", collection: "timelines", id: "t1" },
    ],
    [
      storage.timelines.delete("t1"),
      { operation: "delete", collection: "timelines", id: "t1" },
    ],
    [
      storage.storyRecords.save({
        id: "actor/mara",
        kind: "actor",
        data: {},
        updatedAt: 1,
      }),
      { operation: "save", collection: "storyRecords", id: "actor/mara" },
    ],
    [
      storage.storyRecords.delete("actor/mara"),
      { operation: "delete", collection: "storyRecords", id: "actor/mara" },
    ],
    [
      storage.agentRecords.save({
        id: "s1/session",
        sessionId: "s1",
        kind: "session",
        data: {},
        updatedAt: 1,
      }),
      { operation: "save", collection: "agentRecords", id: "s1/session" },
    ],
    [
      storage.agentRecords.delete("s1/session"),
      { operation: "delete", collection: "agentRecords", id: "s1/session" },
    ],
    [
      storage.talkRecords.save({
        id: "t1/topic",
        topicId: "t1",
        kind: "topic",
        data: {},
        updatedAt: 1,
      }),
      { operation: "save", collection: "talkRecords", id: "t1/topic" },
    ],
    [
      storage.batch([
        {
          kind: "saveTalkRecord",
          record: {
            id: "t1/topic",
            topicId: "t1",
            kind: "topic",
            data: {},
            updatedAt: 1,
          },
        },
      ]),
      { operation: "save", collection: "talkRecords", id: "t1/topic" },
    ],
    [
      storage.treeRecords.save({
        id: "a/tree",
        treeId: "a",
        kind: "tree",
        data: {},
        updatedAt: 1,
      }),
      { operation: "save", collection: "treeRecords", id: "a/tree" },
    ],
    [
      storage.batch([{ kind: "deleteTreeRecord", id: "a/removed" }]),
      { operation: "delete", collection: "treeRecords", id: "a/removed" },
    ],
    [
      storage.batch([{ kind: "deleteStoryRecord", id: "actor/mara" }]),
      { operation: "delete", collection: "storyRecords", id: "actor/mara" },
    ],
  ];
  for (const [write, expected] of writes) {
    expect((await write)._unsafeUnwrapErr()).toEqual({
      kind: "read_only",
      ...expected,
    });
  }

  expect(await contents(storage)).toEqual(before);
  expect(await contents(backing)).toEqual(before);
  expect((await storage.documents.load("d1"))._unsafeUnwrap()).toEqual(
    document,
  );
  // A refusal is not a connection failure: nothing was reopened.
  expect(reopened()).toBe(0);
});

test("a writer tab's operations reach storage through the connection", async () => {
  const { backing, storage } = setup(false);
  (await storage.documents.save(document))._unsafeUnwrap();
  expect((await backing.documents.load("d1"))._unsafeUnwrap()).toEqual(
    document,
  );
});

test("tombstones are listed through the connection", async () => {
  const { backing, storage } = setup(false);
  (await storage.documents.save(document))._unsafeUnwrap();
  (await storage.documents.delete("d1"))._unsafeUnwrap();
  const tombstones = (await storage.documents.listTombstones())._unsafeUnwrap();
  expect(tombstones).toEqual([{ key: "d1", deletedAt: expect.any(Number) }]);
  expect(tombstones).toEqual(
    (await backing.documents.listTombstones())._unsafeUnwrap(),
  );
});

test("a read-only tab still lists tombstones", async () => {
  const { backing, storage } = setup(true);
  (await backing.storyRecords.delete("actor/mara"))._unsafeUnwrap();
  expect((await storage.storyRecords.listTombstones())._unsafeUnwrap()).toEqual(
    [{ key: "actor/mara", deletedAt: expect.any(Number) }],
  );
});

test("a reader refuses guarded writes before preparation and never reconnects", async () => {
  const { backing, storage, reopened } = setup(true);
  let prepared = false;
  expect(
    (
      await storage.guardedWrite?.(() => {
        prepared = true;
        return okAsync(undefined);
      })
    )?._unsafeUnwrapErr(),
  ).toEqual({
    kind: "read_only",
    operation: "save",
    collection: "storyRecords",
  });
  expect(prepared).toBe(false);
  expect(reopened()).toBe(0);
  expect((await backing.storyRecords.list())._unsafeUnwrap()).toEqual([]);
  backing.close();
});

for (const operation of ["save", "batch"] as const)
  test(`an ordinary document ${operation} still retries once after reconnect`, async () => {
    const backing = createMemoryStorage();
    let failed = 0,
      reopened = 0;
    const fail = () => {
      failed++;
      return errAsync(failure({ operation: "save" }, new Error("closed")));
    };
    const connection = createStorageConnection(
      {
        ...backing,
        close: () => {},
        documents: { ...backing.documents, save: fail },
        batch: fail,
      },
      () => {
        reopened++;
        return okAsync(backing);
      },
    );
    const storage = createConnectedStorage(connection, false);
    const result = await (operation === "save"
      ? storage.documents.save(document)
      : storage.batch([{ kind: "saveDocument", record: document }]));
    expect(result.isOk()).toBe(true);
    expect(failed).toBe(1);
    expect(reopened).toBe(1);
    expect((await storage.documents.load(document.id))._unsafeUnwrap()).toEqual(
      document,
    );
    expect(connection.status.get()).toEqual({ kind: "open" });
    connection.close();
  });
