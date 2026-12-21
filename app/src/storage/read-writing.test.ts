import { expect, spyOn, test } from "bun:test";
import { IDBDatabase, IDBFactory } from "fake-indexeddb";
import type { ResultAsync } from "neverthrow";
import {
  legacyClaimsDocuments,
  legacyClaimsEntries,
  legacyClaimsStory,
} from "~/manuscript/fixtures/legacy-claims";
import { readSavedWriting } from "~/manuscript/saved-view";
import { saveStory, storyToRecords } from "~/story/store";
import {
  DB_VERSION,
  openIndexedDbStorage,
  openRevisionStorage,
} from "./indexeddb";
import { createMemoryStorage } from "./memory";
import type { WritingRecords } from "./types";
import { exportWorld } from "./world-file";

const value = async <T, E>(result: ResultAsync<T, E>): Promise<T> =>
  (await result)._unsafeUnwrap();

for (const adapter of ["memory", "IndexedDB"] as const) {
  test(`${adapter}: the narrow read is detached and excludes histories and discussions`, async () => {
    const factory = new IDBFactory(),
      name = "narrow-read";
    const storage =
      adapter === "memory"
        ? createMemoryStorage()
        : await value(openIndexedDbStorage({ name, factory }));
    await value(saveStory(storage, legacyClaimsStory));
    for (const d of legacyClaimsDocuments)
      await value(storage.documents.save(d));
    for (const e of legacyClaimsEntries)
      await value(storage.worldEntries.save(e));
    // These collections deliberately hold invalid application data. Reading
    // current writing must neither inspect nor validate their contents.
    await value(
      storage.snapshots.save({
        documentId: "person",
        reason: "periodic",
        content: { private: "old private revision" },
      }),
    );
    await value(
      storage.requests.save({
        id: "request",
        documentId: null,
        request: "private saved request",
        createdAt: 1,
      }),
    );
    await value(
      storage.talkRecords.save({
        id: "topic/message",
        topicId: "topic",
        kind: "message",
        data: "private transcript",
        updatedAt: 1,
      }),
    );
    const before = await value(exportWorld(storage));
    const revision =
      adapter === "IndexedDB"
        ? await value(openRevisionStorage({ name, factory }))
        : undefined;
    const state = revision ? await value(revision.state()) : undefined;
    const transactions: {
      stores: string[];
      mode: IDBTransactionMode | undefined;
    }[] = [];
    const original = IDBDatabase.prototype.transaction;
    const spy = spyOn(IDBDatabase.prototype, "transaction").mockImplementation(
      function (this: IDBDatabase, stores, mode, options) {
        transactions.push({
          stores: typeof stores === "string" ? [stores] : Array.from(stores),
          mode,
        });
        return original.call(this, stores, mode, options);
      },
    );
    let records: WritingRecords;
    try {
      records = await value(storage.readWriting());
    } finally {
      spy.mockRestore();
    }
    expect(Object.keys(records).sort()).toEqual([
      "documents",
      "storyRecords",
      "worldEntries",
    ]);
    if (adapter === "IndexedDB")
      expect(transactions).toEqual([
        {
          stores: ["documents", "storyRecords", "worldEntries"],
          mode: "readonly",
        },
      ]);
    expect(JSON.stringify(records)).not.toContain("private");
    const expected = structuredClone(records);
    const content = records.documents[0]?.content;
    if (Array.isArray(content)) content.pop();
    expect(await value(storage.readWriting())).toEqual(expected);
    expect(await value(exportWorld(storage))).toBe(before);
    if (revision) expect<unknown>(await value(revision.state())).toEqual(state);
    storage.close();
    revision?.close();
    expect((await storage.readWriting()).isErr()).toBe(true);
  });
}

test("a reader started while an atomic write is held waits for story, document and legacy ownership together", async () => {
  const factory = new IDBFactory(),
    name = "held-writing";
  const storage = await value(openIndexedDbStorage({ name, factory }));
  const story = {
    ...legacyClaimsStory,
    scenes: legacyClaimsStory.scenes.slice(0, 1),
  };
  await value(saveStory(storage, story));
  const document = legacyClaimsDocuments.find((d) => d.id === "legacy-scene");
  const personEntry = legacyClaimsEntries.find(
    (e) => e.documentId === "person",
  );
  const sceneEntry = legacyClaimsEntries.find(
    (e) => e.documentId === "legacy-scene",
  );
  if (!document || !personEntry || !sceneEntry)
    throw new Error("Missing legacy claim fixture");
  await value(storage.documents.save(document));
  await value(
    storage.worldEntries.save({
      ...personEntry,
      documentId: document.id,
    }),
  );
  expect((await value(readSavedWriting(storage))).manuscriptComplete).toBe(
    false,
  );
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open(name);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  expect(db.version).toBe(DB_VERSION);
  const schema = [...db.objectStoreNames];
  const changed = {
    ...story,
    scenes: story.scenes.map((s) => ({ ...s, title: "After atomic write" })),
  };
  const tx = db.transaction(
    ["documents", "storyRecords", "worldEntries"],
    "readwrite",
  );
  const readStarted =
    Promise.withResolvers<ReturnType<typeof readSavedWriting>>();
  const committed = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
  const first = tx.objectStore("documents").put({
    ...document,
    content: [
      {
        type: "p",
        id: "body",
        children: [{ text: "After atomic write body" }],
      },
    ],
  });
  first.onsuccess = () => {
    // The document has changed inside an uncommitted transaction. Start the
    // reader before issuing the remaining writes; it must never see half.
    readStarted.resolve(readSavedWriting(storage));
    for (const record of storyToRecords(changed)._unsafeUnwrap())
      tx.objectStore("storyRecords").put({ ...record, updatedAt: 2 });
    tx.objectStore("worldEntries").put(sceneEntry);
  };
  const view = (await readStarted.promise)._unsafeUnwrap();
  await committed;
  expect(view.manuscriptComplete).toBe(true);
  expect(view.scenes[0]?.title).toBe("After atomic write");
  expect(view.scenes[0]?.body).toMatchObject({
    kind: "ready",
    documentId: document.id,
    content: [
      {
        type: "p",
        id: "body",
        children: [{ text: "After atomic write body" }],
      },
    ],
  });
  expect([...db.objectStoreNames]).toEqual(schema);
  expect(db.version).toBe(DB_VERSION);
  db.close();
  storage.close();
});
