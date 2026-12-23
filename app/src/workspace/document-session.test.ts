import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import type { ChangeOrigin } from "~/storage/change-log";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type {
  JsonValue,
  StorageAdapter,
  StorageError,
  StoredDocument,
} from "~/storage/types";
import { blockHistory, changesOf, namesOf } from "~/test/change-log";
import { createStorageConnection } from "./connection";
import {
  type DocumentSession,
  openDocumentSession,
  type SessionOptions,
} from "./document-session";

const STORED: JsonValue = [
  { type: "h1", id: "h", children: [{ text: "The Salt Road" }] },
  { type: "p", id: "p1", children: [{ text: "Mara walked." }] },
  {
    type: "p",
    id: "l1",
    listStyleType: "disc",
    indent: 1,
    children: [{ text: "salt" }],
  },
  {
    type: "p",
    id: "l2",
    listStyleType: "disc",
    indent: 2,
    children: [{ text: "rope" }],
  },
  { type: "blockquote", id: "q", children: [{ text: "Keep moving." }] },
  {
    type: "ai_segment",
    id: "seg",
    status: "ready",
    children: [{ type: "p", id: "s1", children: [{ text: "The road bent." }] }],
  },
];

const document = (content: JsonValue = STORED): StoredDocument => ({
  id: "doc1",
  title: "Chapter one",
  content,
  updatedAt: 1,
});

/** Lets Slate's onChange microtask run. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function openDb(factory: IDBFactory) {
  return (
    await openIndexedDbStorage({ name: "world-test", factory })
  )._unsafeUnwrap();
}

function sessionOptions(
  storage: StorageAdapter,
  reopen: () => ResultAsync<StorageAdapter, StorageError> = () =>
    errAsync({
      kind: "failure",
      operation: "open",
      message: "Storage open failed: no reopen in this test",
      cause: null,
    }),
): SessionOptions {
  return {
    connection: createStorageConnection(storage, reopen),
    readOnly: false,
    now: () => 100,
    // Saves are driven by flush() in these tests.
    saveDelayMs: 60_000,
    retryDelayMs: 60_000,
  };
}

async function open(options: SessionOptions): Promise<DocumentSession> {
  return (await openDocumentSession("doc1", options))._unsafeUnwrap();
}

const blockIds = (session: DocumentSession) => {
  const ids: unknown[] = [];
  const visit = (node: { id?: unknown; children?: unknown }) => {
    if (node.id !== undefined) ids.push(node.id);
    if (Array.isArray(node.children)) node.children.forEach(visit);
  };
  session.editor.children.forEach(visit);
  return ids;
};

describe("document session", () => {
  test("load, edit, save and reload keeps the content and every block ID", async () => {
    const factory = new IDBFactory();
    const storage = await openDb(factory);
    (await storage.documents.save(document()))._unsafeUnwrap();

    const session = await open(sessionOptions(storage));
    expect(session.status.get()).toEqual({ kind: "saved" });
    const loadedIds = blockIds(session);
    expect(loadedIds).toEqual(["h", "p1", "l1", "l2", "q", "seg", "s1"]);

    // Type at the end of the paragraph, then split the first list item.
    const { editor } = session;
    editor.tf.select(editor.api.end([1]) ?? []);
    editor.tf.insertText(" Then she stopped.");
    editor.tf.select({ path: [2, 0], offset: 2 });
    editor.tf.insertBreak();
    await tick();
    expect(session.status.get()).toEqual({ kind: "unsaved" });
    expect(session.hasUnsavedChanges()).toBe(true);

    expect(await session.flush()).toEqual({ kind: "saved" });
    const edited = structuredClone(editor.children);
    const editedIds = blockIds(session);
    expect(editedIds.slice(0, 3)).toEqual(["h", "p1", "l1"]);
    expect(editedIds.slice(4)).toEqual(["l2", "q", "seg", "s1"]);
    session.dispose();
    storage.close();

    // A fresh connection to the same database, as after a page reload.
    const reloaded = await open(sessionOptions(await openDb(factory)));
    expect(reloaded.editor.children).toEqual(edited);
    expect(blockIds(reloaded)).toEqual(editedIds);
    expect(reloaded.hasUnsavedChanges()).toBe(false);
  });

  test("content outside the schema is not saved, and the writer is told why", async () => {
    const storage = createMemoryStorage();
    (await storage.documents.save(document()))._unsafeUnwrap();
    const session = await open(sessionOptions(storage));

    // setNodes on `id` is not guarded by the block-ID plugin, so it can
    // produce a duplicate the validator rejects.
    session.editor.tf.setNodes({ id: "h" }, { at: [1] });
    await tick();
    const status = await session.flush();
    expect(status).toMatchObject({
      kind: "invalid",
      error: { kind: "invalid_content", reason: 'duplicate block id "h"' },
    });
    expect(session.hasUnsavedChanges()).toBe(true);
    expect(
      (await storage.documents.load("doc1"))._unsafeUnwrap().content,
    ).toEqual(STORED);

    // Fixing it lets the next save through.
    session.editor.tf.setNodes({ id: "p1" }, { at: [1] });
    await tick();
    expect(await session.flush()).toEqual({ kind: "saved" });
  });

  test("a lost IndexedDB connection is reopened and the save retried", async () => {
    const factory = new IDBFactory();
    const storage = await openDb(factory);
    (await storage.documents.save(document()))._unsafeUnwrap();
    let reopened = 0;
    const options = sessionOptions(storage, () => {
      reopened++;
      return openIndexedDbStorage({ name: "world-test", factory });
    });
    const session = await open(options);

    storage.close(); // as when the browser drops the connection
    session.editor.tf.insertText("!", { at: { path: [1, 0], offset: 0 } });
    await tick();
    expect(await session.flush()).toEqual({ kind: "saved" });
    expect(reopened).toBe(1);
    expect(options.connection.status.get()).toEqual({ kind: "open" });

    const check = await openDb(factory);
    const saved = (await check.documents.load("doc1"))._unsafeUnwrap();
    expect(JSON.stringify(saved.content)).toContain("!Mara walked.");
  });

  test("when storage can't be reopened the writer is told and the edit is kept for retry", async () => {
    const factory = new IDBFactory();
    const storage = await openDb(factory);
    (await storage.documents.save(document()))._unsafeUnwrap();
    let available = false;
    const options = sessionOptions(storage, () =>
      available
        ? openIndexedDbStorage({ name: "world-test", factory })
        : errAsync({
            kind: "failure",
            operation: "open",
            message: "Storage open failed: connection lost",
            cause: null,
          }),
    );
    const session = await open(options);

    storage.close();
    session.editor.tf.insertText("!", { at: { path: [1, 0], offset: 0 } });
    await tick();
    expect(await session.flush()).toMatchObject({ kind: "failed" });
    expect(options.connection.status.get()).toMatchObject({ kind: "lost" });
    expect(session.hasUnsavedChanges()).toBe(true);

    available = true;
    expect(await session.flush()).toEqual({ kind: "saved" });
    expect(options.connection.status.get()).toEqual({ kind: "open" });
  });

  test("repeated stored IDs are repaired on load and the original kept as a snapshot", async () => {
    const storage = createMemoryStorage();
    const duplicated: JsonValue = [
      { type: "p", id: "a", children: [{ text: "one" }] },
      { type: "p", id: "a", children: [{ text: "two" }] },
    ];
    (await storage.documents.save(document(duplicated)))._unsafeUnwrap();
    const session = await open(sessionOptions(storage));
    expect(session.hasUnsavedChanges()).toBe(true);
    expect(await session.flush()).toEqual({ kind: "saved" });

    const saved = (await storage.documents.load("doc1"))._unsafeUnwrap();
    const ids = (saved.content as { id: string }[]).map((block) => block.id);
    expect(ids[0]).toBe("a");
    expect(ids[1]).not.toBe("a");
    const [snapshot] = (await storage.snapshots.list("doc1"))._unsafeUnwrap();
    expect(snapshot?.reason).toBe("repaired_on_load");
    expect(
      (await storage.snapshots.load(snapshot?.id ?? -1))._unsafeUnwrap()
        .content,
    ).toEqual(duplicated);
  });

  test("edits made while a save is in flight are saved next", async () => {
    const storage = createMemoryStorage();
    (await storage.documents.save(document()))._unsafeUnwrap();
    const session = await open(sessionOptions(storage));
    session.editor.tf.insertText("A", { at: { path: [1, 0], offset: 0 } });
    await tick();
    const first = session.flush();
    session.editor.tf.insertText("B", { at: { path: [1, 0], offset: 0 } });
    await tick();
    await first;
    expect(await session.flush()).toEqual({ kind: "saved" });
    const saved = (await storage.documents.load("doc1"))._unsafeUnwrap();
    expect(JSON.stringify(saved.content)).toContain("BAMara");
  });

  test("a read-only session never writes", async () => {
    const storage = createMemoryStorage();
    const duplicated: JsonValue = [
      { type: "p", id: "a", children: [{ text: "one" }] },
      { type: "p", id: "a", children: [{ text: "two" }] },
    ];
    (await storage.documents.save(document(duplicated)))._unsafeUnwrap();
    const session = await open({
      ...sessionOptions(storage),
      readOnly: true,
    });
    session.setTitle("Renamed");
    expect(session.status.get()).toEqual({
      kind: "read_only",
      reason: { kind: "other_tab" },
    });
    expect(await session.flush()).toEqual({
      kind: "read_only",
      reason: { kind: "other_tab" },
    });
    expect((await storage.documents.load("doc1"))._unsafeUnwrap()).toEqual(
      document(duplicated),
    );
  });

  describe("snapshots", () => {
    const contents = async (storage: StorageAdapter) => {
      const infos = (await storage.snapshots.list("doc1"))._unsafeUnwrap();
      const all = [];
      for (const info of infos) {
        const snapshot = (
          await storage.snapshots.load(info.id)
        )._unsafeUnwrap();
        all.push({ reason: snapshot.reason, content: snapshot.content });
      }
      return all;
    };

    test("opening snapshots the stored content once; reopening unchanged adds none", async () => {
      const storage = createMemoryStorage();
      (await storage.documents.save(document()))._unsafeUnwrap();
      (await open(sessionOptions(storage))).dispose();
      (await open(sessionOptions(storage))).dispose();
      expect(await contents(storage)).toEqual([
        { reason: "periodic", content: STORED },
      ]);
    });

    test("a saved select-all + delete can be recovered after reload", async () => {
      const storage = createMemoryStorage();
      (await storage.documents.save(document()))._unsafeUnwrap();
      const session = await open(sessionOptions(storage));
      session.editor.tf.select([]);
      session.editor.tf.deleteFragment();
      await tick();
      expect(await session.flush()).toEqual({ kind: "saved" });
      session.dispose();

      const reloaded = await open(sessionOptions(storage));
      expect(reloaded.editor.api.string([])).toBe("");
      const history = await contents(storage);
      expect(history[0]?.content).toEqual(STORED);
      // Opening the emptied document snapshots it too.
      expect(history).toHaveLength(2);
    });

    test("while editing, a save snapshots at most once per interval", async () => {
      const storage = createMemoryStorage();
      (await storage.documents.save(document()))._unsafeUnwrap();
      let clock = 0;
      const session = await open({
        ...sessionOptions(storage),
        now: () => clock,
        snapshotIntervalMs: 1000,
      });
      const edit = async (text: string) => {
        session.editor.tf.insertText(text, { at: { path: [1, 0], offset: 0 } });
        await tick();
        await session.flush();
      };
      clock = 500;
      await edit("a");
      expect(await contents(storage)).toHaveLength(1); // only the open one
      clock = 1200;
      await edit("b");
      clock = 1500;
      await edit("c");
      const history = await contents(storage);
      expect(history).toHaveLength(2);
      expect(JSON.stringify(history[1]?.content)).toContain("baMara");
      clock = 2300;
      await edit("d");
      expect(await contents(storage)).toHaveLength(3);
    });

    test("saveWith writes the document, its records and a snapshot in one batch", async () => {
      const storage = createMemoryStorage();
      (await storage.documents.save(document()))._unsafeUnwrap();
      let failBatch = true;
      const flaky: StorageAdapter = {
        ...storage,
        batch: (writes) =>
          failBatch
            ? errAsync({
                kind: "failure",
                operation: "save",
                collection: "documents",
                message: "Storage save documents failed: disk full",
                cause: null,
              })
            : storage.batch(writes),
        // The connection closes a failing adapter before trying to reopen.
        close: () => undefined,
      };
      const session = await open(sessionOptions(flaky));
      const record = {
        id: "seg",
        documentId: "doc1",
        kind: "ai_provenance_archived",
        data: { requestId: "r1" },
        updatedAt: 100,
      };
      session.editor.tf.unwrapNodes({ at: [5] });
      await tick();

      // A failed batch writes nothing and keeps everything for the retry.
      expect(
        await session.saveWith({
          annotations: [record],
          snapshot: "accepted_ai_change",
        }),
      ).toMatchObject({ kind: "failed" });
      expect(session.hasUnsavedChanges()).toBe(true);
      expect(
        (await storage.documents.load("doc1"))._unsafeUnwrap().content,
      ).toEqual(STORED);
      expect((await storage.annotations.list())._unsafeUnwrap()).toEqual([]);
      expect(await contents(storage)).toHaveLength(1);

      failBatch = false;
      expect(await session.flush()).toEqual({ kind: "saved" });
      expect(session.hasUnsavedChanges()).toBe(false);
      const saved = (await storage.documents.load("doc1"))._unsafeUnwrap();
      expect(JSON.stringify(saved.content)).not.toContain("ai_segment");
      expect((await storage.annotations.load("seg"))._unsafeUnwrap()).toEqual(
        record,
      );
      expect((await contents(storage)).at(-1)).toEqual({
        reason: "accepted_ai_change",
        content: saved.content,
      });
    });

    test("saveWith with no content change still writes its records", async () => {
      const storage = createMemoryStorage();
      (await storage.documents.save(document()))._unsafeUnwrap();
      const session = await open(sessionOptions(storage));
      const record = {
        id: "seg",
        documentId: "doc1",
        kind: "ai_provenance",
        data: {},
        updatedAt: 100,
      };
      expect(await session.saveWith({ annotations: [record] })).toEqual({
        kind: "saved",
      });
      expect((await storage.annotations.load("seg"))._unsafeUnwrap()).toEqual(
        record,
      );
    });

    describe("when the snapshot on open can't be written", () => {
      const quota: StorageError = {
        kind: "failure",
        operation: "save",
        collection: "snapshots",
        message: "Storage save snapshots failed: QuotaExceededError",
        cause: null,
      };
      /** A disk with room to read but none to write snapshots. */
      const fullDisk = (storage: StorageAdapter): StorageAdapter => {
        const full: StorageAdapter = {
          ...storage,
          snapshots: { ...storage.snapshots, save: () => errAsync(quota) },
          // The connection closes a failing adapter before reopening it.
          close: () => undefined,
        };
        return full;
      };
      const options = (storage: StorageAdapter) =>
        sessionOptions(storage, () => okAsync(storage));

      test("the document opens read-only, with the reason, and writes nothing", async () => {
        const storage = createMemoryStorage();
        (await storage.documents.save(document()))._unsafeUnwrap();
        const session = await open(options(fullDisk(storage)));

        expect(session.readOnly).toBe(true);
        expect(session.readOnlyReason).toEqual({
          kind: "no_snapshot",
          error: quota,
        });
        expect(session.status.get()).toEqual({
          kind: "read_only",
          reason: { kind: "no_snapshot", error: quota },
        });
        expect(session.editor.api.string([1])).toBe("Mara walked.");

        session.setTitle("Renamed");
        session.editor.tf.insertText("lost", {
          at: { path: [1, 0], offset: 0 },
        });
        await tick();
        expect(session.hasUnsavedChanges()).toBe(false);
        expect(
          await session.saveWith({ snapshot: "accepted_ai_change" }),
        ).toEqual(session.status.get());
        expect((await storage.documents.load("doc1"))._unsafeUnwrap()).toEqual(
          document(),
        );
        expect(await contents(storage)).toEqual([]);
      });

      test("content needing repair stays as stored until a snapshot can keep it", async () => {
        const storage = createMemoryStorage();
        const duplicated: JsonValue = [
          { type: "p", id: "a", children: [{ text: "one" }] },
          { type: "p", id: "a", children: [{ text: "two" }] },
        ];
        (await storage.documents.save(document(duplicated)))._unsafeUnwrap();
        const session = await open(options(fullDisk(storage)));
        expect(session.readOnlyReason?.kind).toBe("no_snapshot");
        expect(await session.flush()).toMatchObject({ kind: "read_only" });
        expect((await storage.documents.load("doc1"))._unsafeUnwrap()).toEqual(
          document(duplicated),
        );

        // With room again, reopening snapshots the original and repairs it.
        const reopened = await open(options(storage));
        expect(reopened.readOnlyReason).toBeNull();
        expect(await reopened.flush()).toEqual({ kind: "saved" });
        expect(await contents(storage)).toEqual([
          { reason: "repaired_on_load", content: duplicated },
        ]);
      });

      test("snapshots that can't be listed also open it read-only", async () => {
        const storage = createMemoryStorage();
        (await storage.documents.save(document()))._unsafeUnwrap();
        const unreadable: StorageAdapter = {
          ...storage,
          snapshots: { ...storage.snapshots, list: () => errAsync(quota) },
          close: () => undefined,
        };
        const session = await open(options(unreadable));
        expect(session.readOnlyReason?.kind).toBe("no_snapshot");
      });

      test("a document that can't be loaded still fails to open", async () => {
        const storage = createMemoryStorage();
        const result = await openDocumentSession("doc1", options(storage));
        expect(result._unsafeUnwrapErr()).toMatchObject({ kind: "not_found" });
      });
    });

    test("a read-only session takes no snapshots", async () => {
      const storage = createMemoryStorage();
      (await storage.documents.save(document()))._unsafeUnwrap();
      await open({ ...sessionOptions(storage), readOnly: true });
      expect(await contents(storage)).toEqual([]);
    });
  });
});

describe("who an open document's saves name", () => {
  const setup = async (content?: JsonValue) => {
    const storage = createMemoryStorage();
    (await storage.documents.save(document(content)))._unsafeUnwrap();
    return { storage, session: await open(sessionOptions(storage)) };
  };
  const type = (session: DocumentSession, path: number[], text: string) => {
    session.editor.tf.insertText(text, {
      at: session.editor.api.end(path) ?? path,
    });
  };
  const GENERATION: ChangeOrigin = {
    who: "generation",
    change: "generation:seg",
    why: { request: "r1" },
  };
  /** What was logged after the document was first stored. */
  const since = async (storage: StorageAdapter) =>
    (await namesOf(storage, { document: "doc1" })).slice(1);

  test("typing is one change of the writer's, until the document closes", async () => {
    const { storage, session } = await setup();
    type(session, [1], " One.");
    await session.flush();
    type(session, [1], " Two.");
    await session.flush();
    expect(await since(storage)).toEqual(["writer"]);
    session.dispose();
    const again = await open(sessionOptions(storage));
    type(again, [1], " Three.");
    await again.flush();
    expect(await since(storage)).toEqual(["writer", "writer"]);
    expect(await blockHistory(storage, "doc1", "p1")).toEqual([
      "app: Mara walked.",
      "writer: Mara walked. One.",
      "writer: Mara walked. One. Two.",
      "writer: Mara walked. One. Two. Three.",
    ]);
  });

  test("a command is a change of its own, apart from typing not yet saved", async () => {
    const { storage, session } = await setup();
    type(session, [1], " Typed.");
    session.mark();
    session.editor.tf.removeNodes({ at: [5] });
    await session.saveWith(
      { snapshot: "accepted_ai_change" },
      { who: "writer", label: "aCommand" },
    );
    const changes = (await changesOf(storage, { document: "doc1" })).slice(1);
    expect(changes.map(({ label }) => label)).toEqual([null, "aCommand"]);
    expect(await blockHistory(storage, "doc1", "s1")).toEqual([
      "app: The road bent.",
      "writer: -",
    ]);
    const entries = (await storage.history.log())._unsafeUnwrap();
    const command = entries.filter(({ change }) => change === changes[1]?.id);
    expect(
      command.flatMap(({ records }) =>
        records.flatMap(({ parts }) => parts.map(({ part }) => part)),
      ),
    ).not.toContain("block:p1");
  });

  test("while a generation streams, its segment is its own and the rest is the writer's", async () => {
    const { storage, session } = await setup();
    const end = session.generating({
      segmentId: "seg",
      replaces: null,
      origin: GENERATION,
    });
    type(session, [5, 0], " It rained.");
    type(session, [1], " Typed.");
    await session.flush();
    type(session, [5, 0], " It poured.");
    await session.flush();
    end();
    type(session, [5, 0], " By hand.");
    await session.flush();
    expect(await blockHistory(storage, "doc1", "s1")).toEqual([
      "app: The road bent.",
      "generation: The road bent. It rained.",
      "generation: The road bent. It rained. It poured.",
      "writer: The road bent. It rained. It poured. By hand.",
    ]);
    expect(await blockHistory(storage, "doc1", "p1")).toEqual([
      "app: Mara walked.",
      "writer: Mara walked. Typed.",
    ]);
    // Three saves of one generation are one change, linked to its request.
    const generated = (await changesOf(storage)).filter(
      ({ who }) => who === "generation",
    );
    expect(generated).toHaveLength(1);
    expect(generated[0]).toMatchObject({ why: { request: "r1" }, entries: 2 });
  });

  test("what a generation writes while its last save is being written stays its own", async () => {
    const storage = createMemoryStorage();
    (await storage.documents.save(document()))._unsafeUnwrap();
    // The first write waits, as one to a disk can.
    const { promise: slow, resolve: go } = Promise.withResolvers<void>();
    let writing = false;
    const save: StorageAdapter["documents"]["save"] = (record, origin) => {
      writing = true;
      return ResultAsync.fromSafePromise(slow).andThen(() =>
        storage.documents.save(record, origin),
      );
    };
    const session = await open(
      sessionOptions({
        ...storage,
        documents: { ...storage.documents, save },
      }),
    );
    type(session, [1], " Typed.");
    const end = session.generating({
      segmentId: "seg",
      replaces: null,
      origin: GENERATION,
    });
    type(session, [5, 0], " It rained.");
    // The typing is written first, so the generation's part is still to come.
    const first = session.saveWith({}, GENERATION);
    while (!writing) await Bun.sleep(0);
    type(session, [5, 0], " It poured.");
    const last = session.saveWith({}, GENERATION);
    end();
    go();
    await Promise.all([first, last]);
    expect(await session.flush()).toEqual({ kind: "saved" });
    expect(await since(storage)).toEqual(["writer", "generation"]);
    expect(await blockHistory(storage, "doc1", "s1")).toEqual([
      "app: The road bent.",
      "generation: The road bent. It rained.",
      "generation: The road bent. It rained. It poured.",
    ]);
  });

  test("typing while a generation has nothing new to save is one write", async () => {
    const storage = createMemoryStorage();
    (await storage.documents.save(document()))._unsafeUnwrap();
    let saves = 0;
    const session = await open({
      ...sessionOptions(storage),
      onSaved: () => saves++,
    });
    const end = session.generating({
      segmentId: "seg",
      replaces: null,
      origin: GENERATION,
    });
    type(session, [1], " Typed.");
    await session.flush();
    end();
    expect(saves).toBe(1);
    expect(await since(storage)).toEqual(["writer"]);
  });

  test("what loading repaired is the app's, and typing over it isn't", async () => {
    const { storage, session } = await setup([
      { type: "p", id: "a", children: [{ text: "one" }] },
      { type: "p", id: "a", children: [{ text: "two" }] },
    ]);
    type(session, [0], " typed");
    expect(await session.flush()).toEqual({ kind: "saved" });
    expect(await since(storage)).toEqual(["app repairDocument", "writer"]);
    expect<unknown>(
      (await storage.documents.load("doc1"))._unsafeUnwrap().content,
    ).toEqual(session.editor.children);
  });

  test("a failed save keeps who made what for the retry", async () => {
    const storage = createMemoryStorage();
    (await storage.documents.save(document()))._unsafeUnwrap();
    let fail = true;
    const save: StorageAdapter["documents"]["save"] = (record, origin) =>
      fail
        ? errAsync({
            kind: "failure",
            operation: "save",
            message: "no",
            cause: null,
          })
        : storage.documents.save(record, origin);
    const flaky: StorageAdapter = {
      ...storage,
      documents: { ...storage.documents, save },
      // The retry reopens storage, which would close it for good.
      close: () => undefined,
    };
    const session = await open(sessionOptions(flaky, () => okAsync(flaky)));
    type(session, [1], " Typed.");
    session.mark();
    type(session, [0], " (command)");
    expect(
      await session.saveWith({}, { who: "writer", label: "aCommand" }),
    ).toMatchObject({ kind: "failed" });
    type(session, [1], " More.");
    fail = false;
    expect(await session.flush()).toEqual({ kind: "saved" });
    expect(await since(storage)).toEqual([
      "writer",
      "writer aCommand",
      "writer",
    ]);
    expect(await blockHistory(storage, "doc1", "p1")).toEqual([
      "app: Mara walked.",
      "writer: Mara walked. Typed.",
      "writer: Mara walked. Typed. More.",
    ]);
  });
});
