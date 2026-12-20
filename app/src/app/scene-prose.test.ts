import { expect, test } from "bun:test";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import {
  executeStoryCommand,
  executeStoryCommands,
  loadStory,
  startSceneDocument,
} from "~/story/store";
import { createStorageConnection } from "~/workspace/connection";
import { createWorkspace } from "~/workspace/workspace";
import { createLayerSource } from "./layers";
import { createAppServices } from "./services";

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("Missing test value");
  return value;
}

async function setup(storage: StorageAdapter, readOnly = false) {
  const keyValue = { getItem: () => null, setItem: () => {} };
  const workspace = createWorkspace({
    worldId: "scene-test",
    connection: createStorageConnection(storage, () => okAsync(storage)),
    tabStore: keyValue,
    readOnly,
    saveDelayMs: 60_000,
  });
  return createAppServices({
    workspace,
    keyValue,
    layerSource: createLayerSource(),
    environment: {
      role: readOnly ? "reader" : "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: null,
    },
  });
}
const plan = (storage: StorageAdapter) =>
  executeStoryCommand(storage, {
    type: "addScene",
    id: "planned",
    title: "Quiet",
    summary: "",
  });

test("duplicate starts, close and reopen before the bible refresh share one prose document", async () => {
  const base = createMemoryStorage();
  (await plan(base))._unsafeUnwrap();
  let holdReads = false;
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const storage: StorageAdapter = {
    ...base,
    close: () => {},
    batch: (writes) =>
      base.batch(writes).map((r) => {
        if (writes.some((w) => w.kind === "saveDocument")) holdReads = true;
        return r;
      }),
    storyRecords: {
      ...base.storyRecords,
      list: () =>
        holdReads
          ? ResultAsync.fromSafePromise(gate).andThen(() =>
              base.storyRecords.list(),
            )
          : base.storyRecords.list(),
    },
  };
  const services = await setup(storage);
  const { manuscript, workspace } = services;
  try {
    const [one, two] = await Promise.all([
      manuscript.startProse("planned"),
      manuscript.startProse("planned"),
    ]);
    const id = one._unsafeUnwrap().documentId;
    expect(two._unsafeUnwrap().documentId).toBe(id);
    const stale = services.bible.state.get();
    expect(
      stale.kind === "ready" && stale.story.scenes[0]?.documentId,
    ).toBeUndefined();
    expect((await base.documents.list())._unsafeUnwrap()).toHaveLength(1);
    const local = manuscript.state.get();
    expect(local.kind === "ready" && local.view.scenes.has(id)).toBe(true);
    const first = required(workspace.session(id)).editor;
    first.tf.select(required(first.api.end([])));
    first.tf.insertText("Original.");
    await Promise.resolve();
    await workspace.flushAll();
    (await workspace.commands.closeTab(id))._unsafeUnwrap();
    expect(
      (await manuscript.startProse("planned"))._unsafeUnwrap().documentId,
    ).toBe(id);
    const reopened = required(workspace.session(id)).editor;
    reopened.tf.select(required(reopened.api.end([])));
    reopened.tf.insertText("Stranded.");
    await Promise.resolve();
    expect(workspace.hasUnsavedChanges()).toBe(true);
    holdReads = false;
    release();
    await services.bible.refresh();
    await workspace.flushAll();
    expect(workspace.hasUnsavedChanges()).toBe(false);
    expect(
      JSON.stringify((await base.documents.load(id))._unsafeUnwrap().content),
    ).toContain("Original.Stranded.");
    expect((await loadStory(base))._unsafeUnwrap().scenes[0]?.documentId).toBe(
      id,
    );
    const reloaded = await setup(base);
    expect(
      (await reloaded.manuscript.startProse("planned"))._unsafeUnwrap()
        .documentId,
    ).toBe(id);
    expect(
      JSON.stringify(required(reloaded.workspace.session(id)).editor.children),
    ).toContain("Original.Stranded.");
    expect((await base.documents.list())._unsafeUnwrap()).toHaveLength(1);
  } finally {
    holdReads = false;
    release();
  }
});

test("failed first saves retry the reserved ID; failed opens retry the committed owner", async () => {
  const base = createMemoryStorage();
  (await plan(base))._unsafeUnwrap();
  let failSave = true;
  let failOpen = false;
  const ids: string[] = [];
  const storage: StorageAdapter = {
    ...base,
    close: () => {},
    batch: (writes) => {
      const doc = writes.find((w) => w.kind === "saveDocument");
      if (doc?.kind === "saveDocument") {
        ids.push(doc.record.id);
        if (failSave)
          return errAsync({
            kind: "failure",
            operation: "save",
            collection: "documents",
            message: "disk full",
            cause: null,
          });
      }
      return base.batch(writes);
    },
    documents: {
      ...base.documents,
      load: (id) =>
        failOpen
          ? errAsync({ kind: "not_found", collection: "documents", id })
          : base.documents.load(id),
    },
  };
  const { manuscript, workspace } = await setup(storage);
  expect((await manuscript.startProse("planned")).isErr()).toBe(true);
  expect((await base.documents.list())._unsafeUnwrap()).toHaveLength(0);
  expect(
    (await loadStory(base))._unsafeUnwrap().scenes[0]?.documentId,
  ).toBeUndefined();
  failSave = false;
  failOpen = true;
  expect((await manuscript.startProse("planned")).isErr()).toBe(true);
  expect(ids.length).toBeGreaterThanOrEqual(2);
  expect(new Set(ids).size).toBe(1);
  expect(ids[0]).toBe(ids[1]);
  failOpen = false;
  const id = (await manuscript.startProse("planned"))._unsafeUnwrap()
    .documentId;
  expect(id).toBe(required(ids[0]));
  expect(workspace.session(id)).toBeDefined();
  expect((await base.documents.list())._unsafeUnwrap()).toHaveLength(1);
});

test("read-only scenes create nothing and starting prose never overwrites another document", async () => {
  const base = createMemoryStorage();
  (await plan(base))._unsafeUnwrap();
  const services = await setup(base, true);
  expect(
    (await services.manuscript.startProse("planned"))._unsafeUnwrapErr(),
  ).toEqual({ kind: "read_only" });
  expect((await base.documents.list())._unsafeUnwrap()).toHaveLength(0);
  const doc = { id: "occupied", title: "Loose", content: [], updatedAt: 1 };
  (await base.documents.save(doc))._unsafeUnwrap();
  expect((await startSceneDocument(base, "planned", doc)).isErr()).toBe(true);
  expect(
    (await loadStory(base))._unsafeUnwrap().scenes[0]?.documentId,
  ).toBeUndefined();
});

test("competing storage starts return one owner, and refused multi-command forms save nothing", async () => {
  const storage = createMemoryStorage();
  (await plan(storage))._unsafeUnwrap();
  const doc = { title: "", content: [], updatedAt: 1 };
  const [first, second] = await Promise.all([
    startSceneDocument(storage, "planned", { ...doc, id: "first" }),
    startSceneDocument(storage, "planned", { ...doc, id: "second" }),
  ]);
  expect(first._unsafeUnwrap()).toBe(second._unsafeUnwrap());
  expect((await storage.documents.list())._unsafeUnwrap()).toHaveLength(1);
  const before = (await loadStory(storage))._unsafeUnwrap();
  const refused = await executeStoryCommands(storage, [
    { type: "addBook", id: "new", title: "Uncommitted" },
    { type: "moveBook", id: "new", index: 99 },
  ]);
  expect(refused.isErr()).toBe(true);
  expect((await loadStory(storage))._unsafeUnwrap()).toEqual(before);
});
