import { describe, expect, test } from "bun:test";
import { errAsync, okAsync } from "neverthrow";
import { createDocumentEditor } from "~/editor/document-editor";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { createStorageConnection } from "./connection";
import { requestPersistentStorage } from "./persistence";
import {
  activeTab,
  closeTab,
  type KeyValueStore,
  loadTabs,
  mergePanes,
  NO_PANES,
  NO_TABS,
  openTab,
  openTabs,
  sheetName,
  sheetTab,
} from "./tabs";
import { createWorkspace, UNTITLED } from "./workspace";
import { acquireWriterLock, type LockRequester } from "./writer-lock";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function memoryKeyValue(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
}

function workspace(
  options: {
    storage?: StorageAdapter;
    tabStore?: KeyValueStore;
    worldId?: string;
    readOnly?: boolean;
  } = {},
) {
  const storage = options.storage ?? createMemoryStorage();
  let clock = 0;
  return createWorkspace({
    worldId: options.worldId ?? "w1",
    connection: createStorageConnection(storage, () =>
      errAsync({
        kind: "failure",
        operation: "open",
        message: "no reopen",
        cause: null,
      }),
    ),
    tabStore: options.tabStore ?? memoryKeyValue(),
    readOnly: options.readOnly ?? false,
    now: () => ++clock,
    saveDelayMs: 60_000,
    retryDelayMs: 60_000,
  });
}

describe("tabs", () => {
  test("open inserts after the active tab; reopening only activates", () => {
    let state = openTab(NO_TABS, "a");
    state = openTab(state, "b");
    state = openTab({ ...state, active: "a" }, "c");
    expect(state).toEqual({ open: ["a", "c", "b"], active: "c" });
    expect(openTab(state, "a")).toEqual({ open: ["a", "c", "b"], active: "a" });
  });

  test("closing the active tab activates its right neighbour, else its left", () => {
    const state = { open: ["a", "b", "c"], active: "b" };
    expect(closeTab(state, "b")).toEqual({ open: ["a", "c"], active: "c" });
    expect(closeTab({ ...state, active: "c" }, "c")).toEqual({
      open: ["a", "b"],
      active: "b",
    });
    expect(closeTab({ open: ["a"], active: "a" }, "a")).toEqual(NO_TABS);
    expect(closeTab(state, "a")).toEqual({ open: ["b", "c"], active: "b" });
  });

  test("unreadable persisted state loads as no tabs", () => {
    const store = memoryKeyValue();
    store.setItem("worldcrafter:w1:tabs", "{not json");
    expect(loadTabs(store, "w1")).toEqual(NO_PANES);
    store.setItem(
      "worldcrafter:w1:tabs",
      JSON.stringify({ open: ["a", 3, "a"], active: "z" }),
    );
    expect(mergePanes(loadTabs(store, "w1"))).toEqual({
      open: ["a"],
      active: null,
    });
  });
});

describe("workspace commands", () => {
  test("a document open in two panes has one session, kept until its last tab closes", async () => {
    const ws = workspace();
    const created = (await ws.commands.createDocument())._unsafeUnwrap();
    const id = created.documentId;
    ws.commands.splitRight();
    const right = ws.tabs.get().activePaneId;
    const again = (
      await ws.commands.openDocument(id, { paneId: right, background: true })
    )._unsafeUnwrap();
    expect(again).toBe(created);
    expect(ws.loaded.get().has(id)).toBe(true);

    // Closing it in one pane only removes that pane's tab.
    (await ws.commands.closeTab(id, { paneId: right }))._unsafeUnwrap();
    expect(ws.tabs.get().panes).toHaveLength(1);
    expect(ws.session(id)).toBe(created);

    (await ws.commands.closeTab(id))._unsafeUnwrap();
    expect(ws.session(id)).toBeUndefined();
    expect(ws.loaded.get().has(id)).toBe(false);
  });

  test("a held document has one session with its tab, and release saves it and lets it go", async () => {
    const storage = createMemoryStorage();
    const ws = workspace({ storage });
    const created = (await ws.commands.createDocument())._unsafeUnwrap();
    const id = created.documentId;
    const held = ws.hold(id);
    expect((await held.session)._unsafeUnwrap()).toBe(created);
    (await ws.commands.closeTab(id))._unsafeUnwrap();
    expect(ws.session(id)).toBe(created);

    created.editor.tf.insertText("Held", { at: { path: [0, 0], offset: 0 } });
    await tick();
    expect(ws.hasUnsavedChanges()).toBe(true);
    held.release();
    held.release();
    for (let i = 0; i < 5; i++) await tick();
    expect(ws.session(id)).toBeUndefined();
    const saved = (await storage.documents.load(id))._unsafeUnwrap();
    expect(JSON.stringify(saved.content)).toContain("Held");
    // A hold opens no tab.
    const again = ws.hold(id);
    (await again.session)._unsafeUnwrap();
    expect(ws.tabs.get().panes.flatMap((p) => p.open)).toEqual([]);
    again.release();
  });

  test("a document's next session that can save takes the editor offered to it", async () => {
    const storage = createMemoryStorage();
    let snapshots = false;
    const sometimesFull: StorageAdapter = {
      ...storage,
      snapshots: {
        ...storage.snapshots,
        save: (snapshot) =>
          snapshots
            ? storage.snapshots.save(snapshot)
            : errAsync({
                kind: "failure",
                operation: "save",
                collection: "snapshots",
                message: "disk full",
                cause: null,
              }),
      },
      close: () => undefined,
    };
    const ws = workspace({ storage: sometimesFull });
    const offered = createDocumentEditor([
      { type: "p", id: "p1", children: [{ text: "Stored" }] },
    ]);
    ws.provideEditor("doc1", offered);
    (
      await storage.documents.save({
        id: "doc1",
        title: UNTITLED,
        content: [{ type: "p", id: "p1", children: [{ text: "Stored" }] }],
        updatedAt: 1,
      })
    )._unsafeUnwrap();
    offered.tf.insertText(" and typed", {
      at: { path: [0, 0], offset: "Stored".length },
    });

    // A read-only session can't save what the editor holds, so it leaves it.
    const readOnly = ws.hold("doc1");
    const first = (await readOnly.session)._unsafeUnwrap();
    expect(first.readOnlyReason?.kind).toBe("no_snapshot");
    expect(first.editor).not.toBe(offered);
    readOnly.release();
    for (let i = 0; i < 5; i++) await tick();
    expect(ws.session("doc1")).toBeUndefined();

    snapshots = true;
    const held = ws.hold("doc1");
    const session = (await held.session)._unsafeUnwrap();
    expect(session.editor).toBe(offered);
    expect(session.hasUnsavedChanges()).toBe(true);
    // Its changes are the session's now.
    offered.tf.insertText(".", {
      at: { path: [0, 0], offset: "Stored and typed".length },
    });
    await session.flush();
    expect(
      JSON.stringify((await storage.documents.load("doc1"))._unsafeUnwrap()),
    ).toContain("Stored and typed.");
    held.release();
    for (let i = 0; i < 5; i++) await tick();
    expect(ws.session("doc1")).toBeUndefined();

    // Taken once: the next session loads what was saved, in its own editor.
    const again = ws.hold("doc1");
    expect((await again.session)._unsafeUnwrap().editor).not.toBe(offered);
    again.release();

    // A withdrawn offer is not taken.
    const other = createDocumentEditor([]);
    ws.provideEditor("doc1", other)();
    for (let i = 0; i < 5; i++) await tick();
    const last = ws.hold("doc1");
    expect((await last.session)._unsafeUnwrap().editor).not.toBe(other);
    last.release();
  });

  test("create, open and close documents as tabs, persisted per world", async () => {
    const storage = createMemoryStorage();
    const tabStore = memoryKeyValue();
    const ws = workspace({ storage, tabStore });

    const first = (await ws.commands.createDocument())._unsafeUnwrap();
    ws.commands.keepTab(first.documentId);
    const second = (
      await ws.commands.createDocument({ title: "Old Mill" })
    )._unsafeUnwrap();
    expect(mergePanes(ws.tabs.get())).toEqual({
      open: [first.documentId, second.documentId],
      active: second.documentId,
    });
    expect(ws.documents.get().map((d) => d.title)).toEqual([
      "Old Mill",
      UNTITLED,
    ]);

    // Another world keeps its own tabs; a new workspace restores these.
    expect(loadTabs(tabStore, "w2")).toEqual(NO_PANES);
    const restored = workspace({ storage, tabStore });
    expect(restored.tabs.get()).toEqual(ws.tabs.get());

    (await ws.commands.openDocument(first.documentId))._unsafeUnwrap();
    expect(activeTab(ws.tabs.get())).toBe(first.documentId);
    const after = (
      await ws.commands.closeTab(first.documentId)
    )._unsafeUnwrap();
    expect(mergePanes(after)).toEqual({
      open: [second.documentId],
      active: second.documentId,
    });
    expect(ws.session(first.documentId)).toBeUndefined();
  });

  test("sheets open and close as tabs beside documents, with no session", async () => {
    const tabStore = memoryKeyValue();
    const ws = workspace({ tabStore });
    const doc = (await ws.commands.createDocument())._unsafeUnwrap();
    const topic = sheetTab("topic/t1");
    expect(sheetName(topic)).toBe("topic/t1");
    expect(sheetName(doc.documentId)).toBeNull();
    ws.commands.keepTab(doc.documentId);
    ws.commands.openSheet(topic);
    ws.commands.keepTab(topic);
    ws.commands.openSheet(sheetTab("inbox"));
    expect(mergePanes(ws.tabs.get())).toEqual({
      open: [doc.documentId, topic, sheetTab("inbox")],
      active: sheetTab("inbox"),
    });
    expect(ws.session(topic)).toBeUndefined();
    expect(loadTabs(tabStore, "w1")).toEqual(ws.tabs.get());
    expect(() => ws.commands.openSheet(doc.documentId)).toThrow();

    const after = (await ws.commands.closeTab(topic))._unsafeUnwrap();
    expect(mergePanes(after)).toEqual({
      open: [doc.documentId, sheetTab("inbox")],
      active: sheetTab("inbox"),
    });
  });

  test("replacing a loading preview neither reopens it nor leaks its session", async () => {
    const storage = createMemoryStorage();
    const writer = workspace({ storage });
    const { documentId } = (
      await writer.commands.createDocument()
    )._unsafeUnwrap();
    const ws = workspace({ storage });
    ws.commands.showTab(documentId);
    const pending = ws.commands.openDocument(documentId, { background: true });
    ws.commands.showTab(sheetTab("inbox"));
    expect((await pending)._unsafeUnwrapErr().kind).toBe("closed");
    expect(openTabs(ws.tabs.get())).toEqual([sheetTab("inbox")]);
    expect(ws.session(documentId)).toBeUndefined();
  });

  test("document edits keep a preview even after it saves", async () => {
    const ws = workspace();
    const session = (await ws.commands.createDocument())._unsafeUnwrap();
    session.editor.tf.insertText("Edited", { at: { path: [0, 0], offset: 0 } });
    await session.flush();
    ws.commands.showTab(sheetTab("inbox"));
    expect(openTabs(ws.tabs.get())).toEqual([
      session.documentId,
      sheetTab("inbox"),
    ]);
    expect(ws.session(session.documentId) === session).toBe(true);
  });

  test("closing a tab saves it first", async () => {
    const storage = createMemoryStorage();
    const ws = workspace({ storage });
    const session = (await ws.commands.createDocument())._unsafeUnwrap();
    session.editor.tf.insertText("Draft", {
      at: { path: [0, 0], offset: 0 },
    });
    await tick();
    (await ws.commands.closeTab(session.documentId))._unsafeUnwrap();
    const saved = (
      await storage.documents.load(session.documentId)
    )._unsafeUnwrap();
    expect(JSON.stringify(saved.content)).toContain("Draft");
  });

  test("a tab whose changes can't be saved refuses to close", async () => {
    const ws = workspace();
    const session = (await ws.commands.createDocument())._unsafeUnwrap();
    session.editor.tf.insertNodes(
      { type: "p", children: [{ text: "two" }] },
      { at: [1] },
    );
    session.editor.tf.setNodes(
      { id: session.editor.children[0]?.id },
      { at: [1] },
    );
    await tick();
    const refused = (
      await ws.commands.closeTab(session.documentId)
    )._unsafeUnwrapErr();
    expect(refused).toMatchObject({
      kind: "unsaved",
      status: { kind: "invalid" },
    });
    expect(openTabs(ws.tabs.get())).toContain(session.documentId);
    expect(ws.hasUnsavedChanges()).toBe(true);
  });

  test("rename goes through the document's session", async () => {
    const storage = createMemoryStorage();
    const ws = workspace({ storage });
    const session = (await ws.commands.createDocument())._unsafeUnwrap();
    session.editor.tf.insertText("Body", { at: { path: [0, 0], offset: 0 } });
    await tick();
    (
      await ws.commands.renameDocument(session.documentId, "  The Mill ")
    )._unsafeUnwrap();
    await ws.flushAll();
    const saved = (
      await storage.documents.load(session.documentId)
    )._unsafeUnwrap();
    // The rename did not overwrite the unsaved body edit, or vice versa.
    expect(saved.title).toBe("The Mill");
    expect(JSON.stringify(saved.content)).toContain("Body");
    expect(ws.documents.get()[0]?.title).toBe("The Mill");
  });

  test("renaming a document that is not open saves it and keeps no tab", async () => {
    const storage = createMemoryStorage();
    const ws = workspace({ storage });
    const session = (await ws.commands.createDocument())._unsafeUnwrap();
    (await ws.commands.closeTab(session.documentId))._unsafeUnwrap();
    (
      await ws.commands.renameDocument(session.documentId, "Later")
    )._unsafeUnwrap();
    expect(ws.session(session.documentId)).toBeUndefined();
    expect(openTabs(ws.tabs.get())).toEqual([]);
    expect(
      (await storage.documents.load(session.documentId))._unsafeUnwrap().title,
    ).toBe("Later");
  });

  test("opening a document while it is being renamed keeps its session alive", async () => {
    const storage = createMemoryStorage();
    const ws = workspace({ storage });
    const created = (await ws.commands.createDocument())._unsafeUnwrap();
    (await ws.commands.closeTab(created.documentId))._unsafeUnwrap();

    // Rename (not open as a tab) and open race for the same session.
    const [renamed, opened] = await Promise.all([
      ws.commands.renameDocument(created.documentId, "Raced"),
      ws.commands.openDocument(created.documentId),
    ]);
    renamed._unsafeUnwrap();
    const session = opened._unsafeUnwrap();
    expect(ws.session(created.documentId)).toBe(session);

    session.editor.tf.insertText("Kept", { at: { path: [0, 0], offset: 0 } });
    await tick();
    expect(session.status.get()).toEqual({ kind: "unsaved" });
    expect(ws.hasUnsavedChanges()).toBe(true);
    await ws.flushAll();
    const saved = (
      await storage.documents.load(created.documentId)
    )._unsafeUnwrap();
    expect(saved.title).toBe("Raced");
    expect(JSON.stringify(saved.content)).toContain("Kept");
  });

  test("reopening a tab while it is closing keeps the tab and its session", async () => {
    const storage = createMemoryStorage();
    const ws = workspace({ storage });
    const session = (await ws.commands.createDocument())._unsafeUnwrap();
    const id = session.documentId;
    session.editor.tf.insertText("one", { at: { path: [0, 0], offset: 0 } });
    await tick();

    // The close is saving when the open arrives.
    const [closed, opened] = await Promise.all([
      ws.commands.closeTab(id),
      ws.commands.openDocument(id),
    ]);
    expect(closed._unsafeUnwrapErr()).toEqual({
      kind: "still_open",
      documentId: id,
    });
    expect(openTabs(ws.tabs.get())).toEqual([id]);
    expect(opened._unsafeUnwrap()).toBe(session);
    expect(ws.session(id)).toBe(session);

    session.editor.tf.insertText("two ", { at: { path: [0, 0], offset: 0 } });
    await tick();
    expect(ws.hasUnsavedChanges()).toBe(true);
    await ws.flushAll();
    const saved = (await storage.documents.load(id))._unsafeUnwrap();
    expect(JSON.stringify(saved.content)).toContain("two one");

    // The tab still holds exactly one reference: one close disposes it.
    (await ws.commands.closeTab(id))._unsafeUnwrap();
    expect(ws.session(id)).toBeUndefined();
    expect(openTabs(ws.tabs.get())).toEqual([]);
  });

  test("closing a tab while it is loading leaves no tab and no session", async () => {
    const storage = createMemoryStorage();
    const writer = workspace({ storage });
    const created = (await writer.commands.createDocument())._unsafeUnwrap();
    const ws = workspace({ storage });

    const [opened, closed] = await Promise.all([
      ws.commands.openDocument(created.documentId),
      ws.commands.closeTab(created.documentId),
    ]);
    expect(opened._unsafeUnwrapErr()).toEqual({
      kind: "closed",
      documentId: created.documentId,
    });
    expect(mergePanes(closed._unsafeUnwrap())).toEqual(NO_TABS);
    expect(ws.session(created.documentId)).toBeUndefined();

    // Opening again works, and one close releases it.
    (await ws.commands.openDocument(created.documentId))._unsafeUnwrap();
    (await ws.commands.closeTab(created.documentId))._unsafeUnwrap();
    expect(ws.session(created.documentId)).toBeUndefined();
  });

  test("a rename whose save failed releases its session once a retry saves", async () => {
    const storage = createMemoryStorage();
    const writer = workspace({ storage });
    const created = (await writer.commands.createDocument())._unsafeUnwrap();
    (await writer.commands.closeTab(created.documentId))._unsafeUnwrap();

    // Document saves fail until `failing` is cleared; reopening "works".
    let failing = true;
    const flaky: StorageAdapter = {
      ...storage,
      // The connection closes a failing adapter before reopening.
      close: () => undefined,
      documents: {
        ...storage.documents,
        save: (record) =>
          failing
            ? errAsync({
                kind: "failure",
                operation: "save",
                collection: "documents",
                id: record.id,
                message: "Storage save failed: disk full",
                cause: null,
              })
            : storage.documents.save(record),
      },
    };
    const ws = createWorkspace({
      worldId: "w1",
      connection: createStorageConnection(flaky, () => okAsync(flaky)),
      tabStore: memoryKeyValue(),
      readOnly: false,
      saveDelayMs: 60_000,
      retryDelayMs: 60_000,
    });
    const renamed = await ws.commands.renameDocument(
      created.documentId,
      "Later",
    );
    expect(renamed._unsafeUnwrapErr()).toMatchObject({ kind: "unsaved" });
    const session = ws.session(created.documentId);
    expect(session).toBeDefined();
    expect(ws.hasUnsavedChanges()).toBe(true);

    failing = false;
    expect(await session?.flush()).toEqual({ kind: "saved" });
    expect(ws.session(created.documentId)).toBeUndefined();
    expect(
      (await storage.documents.load(created.documentId))._unsafeUnwrap().title,
    ).toBe("Later");
  });

  test("a failed load closed meanwhile releases its reference only once", async () => {
    const storage = createMemoryStorage();
    const writer = workspace({ storage });
    const created = (await writer.commands.createDocument())._unsafeUnwrap();
    const id = created.documentId;
    (await writer.commands.closeTab(id))._unsafeUnwrap();

    let failLoads = 1;
    const flaky: StorageAdapter = {
      ...storage,
      close: () => undefined,
      documents: {
        ...storage.documents,
        load: (key) =>
          failLoads-- > 0
            ? errAsync({ kind: "not_found", collection: "documents", id: key })
            : storage.documents.load(key),
      },
    };
    const ws = createWorkspace({
      worldId: "w1",
      connection: createStorageConnection(flaky, () => okAsync(flaky)),
      tabStore: memoryKeyValue(),
      readOnly: false,
      saveDelayMs: 60_000,
    });

    // The open fails and is retried while a close of the same tab waits.
    let retried: ReturnType<typeof ws.commands.openDocument> | undefined;
    const first = ws.commands.openDocument(id).orElse((error) => {
      retried = ws.commands.openDocument(id);
      return errAsync(error);
    });
    const closing = ws.commands.closeTab(id);
    await first;
    await closing;
    const session = (await (retried ?? first))._unsafeUnwrap();

    (await ws.commands.renameDocument(id, "Renamed"))._unsafeUnwrap();
    expect(ws.session(id)).toBe(session);
    session.editor.tf.insertText("kept", { at: { path: [0, 0], offset: 0 } });
    await tick();
    expect(ws.hasUnsavedChanges()).toBe(true);
    await ws.flushAll();
    const saved = (await storage.documents.load(id))._unsafeUnwrap();
    expect(JSON.stringify(saved.content)).toContain("kept");
  });

  test("a failed rename is released when another save already stored its title", async () => {
    // The rename's save fails; the close's retry succeeds. Starting the close
    // k microtasks after the failure covers every point at which the retry can
    // finish relative to the rename handling its failure.
    for (const trigger of ["saving", "failed"] as const)
      for (let k = 0; k < 30; k++) {
        const storage = createMemoryStorage();
        const writer = workspace({ storage });
        const created = (
          await writer.commands.createDocument()
        )._unsafeUnwrap();
        const id = created.documentId;
        (await writer.commands.closeTab(id))._unsafeUnwrap();

        // Fails the save and the connection's retry of it.
        let failSaves = 2;
        const flaky: StorageAdapter = {
          ...storage,
          close: () => undefined,
          documents: {
            ...storage.documents,
            save: (record) =>
              failSaves-- > 0
                ? errAsync({
                    kind: "failure",
                    operation: "save",
                    message: "Storage save failed: busy",
                    cause: null,
                  })
                : storage.documents.save(record),
          },
        };
        const ws = createWorkspace({
          worldId: "w1",
          connection: createStorageConnection(flaky, () => okAsync(flaky)),
          tabStore: memoryKeyValue(),
          readOnly: false,
          saveDelayMs: 60_000,
          retryDelayMs: 60_000,
        });
        const session = (await ws.commands.openDocument(id))._unsafeUnwrap();
        const stop = session.status.subscribe(() => {
          if (session.status.get().kind !== trigger) return;
          stop();
          let wait = Promise.resolve();
          for (let i = 0; i < k; i++) wait = wait.then(() => undefined);
          void wait.then(() => ws.commands.closeTab(id));
        });
        const renamed = await ws.commands.renameDocument(id, "Later");
        expect(renamed.isOk() || renamed.error.kind === "unsaved").toBe(true);
        for (let i = 0; i < 3; i++) await tick();
        expect(session.hasUnsavedChanges()).toBe(false);
        expect({ trigger, k, held: ws.session(id) !== undefined }).toEqual({
          trigger,
          k,
          held: false,
        });
        expect(openTabs(ws.tabs.get())).toEqual([]);
        expect((await storage.documents.load(id))._unsafeUnwrap().title).toBe(
          "Later",
        );
      }
  });

  test("a close behind a failed close reports that the tab stays open", async () => {
    const storage = createMemoryStorage();
    // The first save and the connection's retry of it fail; later saves work.
    let failSaves = 2;
    const flaky: StorageAdapter = {
      ...storage,
      close: () => undefined,
      documents: {
        ...storage.documents,
        save: (record) =>
          record.title === "Doomed" && failSaves-- > 0
            ? errAsync({
                kind: "failure",
                operation: "save",
                message: "Storage save failed: busy",
                cause: null,
              })
            : storage.documents.save(record),
      },
    };
    const ws = createWorkspace({
      worldId: "w1",
      connection: createStorageConnection(flaky, () => okAsync(flaky)),
      tabStore: memoryKeyValue(),
      readOnly: false,
      saveDelayMs: 60_000,
      retryDelayMs: 60_000,
    });
    const session = (await ws.commands.createDocument())._unsafeUnwrap();
    const id = session.documentId;
    session.setTitle("Doomed");
    const [first, second] = await Promise.all([
      ws.commands.closeTab(id),
      ws.commands.closeTab(id),
    ]);
    expect(first._unsafeUnwrapErr()).toMatchObject({ kind: "unsaved" });
    expect(second._unsafeUnwrapErr()).toEqual({
      kind: "still_open",
      documentId: id,
    });
    expect(openTabs(ws.tabs.get())).toEqual([id]);
    expect(ws.session(id)).toBe(session);
    // The tab still holds exactly one lease.
    (await ws.commands.closeTab(id))._unsafeUnwrap();
    expect(ws.session(id)).toBeUndefined();
  });

  test("a read-only workspace does not overwrite the persisted tabs", async () => {
    const storage = createMemoryStorage();
    const tabStore = memoryKeyValue();
    const writer = workspace({ storage, tabStore });
    const a = (await writer.commands.createDocument())._unsafeUnwrap();
    writer.commands.keepTab(a.documentId);
    const b = (await writer.commands.createDocument())._unsafeUnwrap();
    (await writer.commands.openDocument(a.documentId))._unsafeUnwrap();
    const persisted = tabStore.data.get("worldcrafter:w1:tabs");

    const reader = workspace({ storage, tabStore, readOnly: true });
    (await reader.commands.closeTab(a.documentId))._unsafeUnwrap();
    (await reader.commands.openDocument(b.documentId))._unsafeUnwrap();
    expect(mergePanes(reader.tabs.get())).toEqual({
      open: [b.documentId],
      active: b.documentId,
    });
    expect(tabStore.data.get("worldcrafter:w1:tabs")).toBe(persisted);
  });

  test("opening a document that no longer exists drops its tab", async () => {
    const tabStore = memoryKeyValue();
    tabStore.setItem(
      "worldcrafter:w1:tabs",
      JSON.stringify({ open: ["gone"], active: "gone" }),
    );
    const ws = workspace({ tabStore });
    const error = (await ws.commands.openDocument("gone"))._unsafeUnwrapErr();
    expect(error).toMatchObject({ kind: "not_found", id: "gone" });
    expect(mergePanes(ws.tabs.get())).toEqual(NO_TABS);
  });

  test("a document that couldn't be snapshotted on open refuses a rename", async () => {
    const storage = createMemoryStorage();
    (
      await storage.documents.save({
        id: "doc1",
        title: UNTITLED,
        content: [{ type: "p", id: "p1", children: [{ text: "" }] }],
        updatedAt: 1,
      })
    )._unsafeUnwrap();
    const full: StorageAdapter = {
      ...storage,
      snapshots: {
        ...storage.snapshots,
        save: () =>
          errAsync({
            kind: "failure",
            operation: "save",
            collection: "snapshots",
            message: "disk full",
            cause: null,
          }),
      },
      close: () => undefined,
    };
    const later = workspace({ storage: full });
    const opened = (await later.commands.openDocument("doc1"))._unsafeUnwrap();
    expect(opened.readOnlyReason?.kind).toBe("no_snapshot");
    expect(
      (await later.commands.renameDocument("doc1", "x"))._unsafeUnwrapErr(),
    ).toMatchObject({
      kind: "document_read_only",
      documentId: "doc1",
      reason: { kind: "no_snapshot" },
    });
    expect((await storage.documents.load("doc1"))._unsafeUnwrap().title).toBe(
      UNTITLED,
    );
  });

  test("a read-only workspace can open documents but not create or rename them", async () => {
    const storage = createMemoryStorage();
    const writer = workspace({ storage });
    const created = (await writer.commands.createDocument())._unsafeUnwrap();
    const reader = workspace({ storage, readOnly: true });
    const opened = (
      await reader.commands.openDocument(created.documentId)
    )._unsafeUnwrap();
    expect(opened.readOnly).toBe(true);
    expect((await reader.commands.createDocument())._unsafeUnwrapErr()).toEqual(
      { kind: "read_only" },
    );
    expect(
      (
        await reader.commands.renameDocument(created.documentId, "x")
      )._unsafeUnwrapErr(),
    ).toEqual({ kind: "read_only" });
  });
});

describe("single writer", () => {
  /** A Web Locks stand-in with exclusive, never-released locks. */
  function fakeLocks(): LockRequester {
    const held = new Set<string>();
    return {
      request(name, _options, callback) {
        if (held.has(name)) return Promise.resolve(callback(null));
        held.add(name);
        return Promise.resolve(callback({ name }));
      },
    };
  }

  test("the first tab writes, a second tab of the same world reads", async () => {
    const locks = fakeLocks();
    expect(await acquireWriterLock(locks, "w1")).toBe("writer");
    expect(await acquireWriterLock(locks, "w1")).toBe("reader");
    expect(await acquireWriterLock(locks, "w2")).toBe("writer");
  });

  test("without Web Locks the tab writes unguarded", async () => {
    expect(await acquireWriterLock(undefined, "w1")).toBe("unguarded");
  });
});

describe("persistent storage", () => {
  test("reports granted, refused and unsupported", async () => {
    const manager = (persisted: boolean, granted: boolean) => ({
      persisted: async () => persisted,
      persist: async () => granted,
    });
    expect(await requestPersistentStorage(manager(true, false))).toBe(
      "granted",
    );
    expect(await requestPersistentStorage(manager(false, true))).toBe(
      "granted",
    );
    expect(await requestPersistentStorage(manager(false, false))).toBe(
      "refused",
    );
    expect(await requestPersistentStorage(undefined)).toBe("unsupported");
  });
});
