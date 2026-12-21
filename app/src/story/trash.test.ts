import { expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { prepareSuggestionCommand } from "../agent/bookkeeping";
import { buildContextPacket } from "../agent/context";
import { createBible } from "../app/bible";
import { worldTabTitle } from "../app/inspector";
import { createLayerSource } from "../app/layers";
import { manuscriptView } from "../app/manuscript";
import { createAppServices } from "../app/services";
import {
  detectProseSuggestions,
  listInternalSources,
  resolveInternalSource,
} from "../app/sources-model";
import { gatherWorldContext } from "../context/gather";
import { draft, Repository } from "../history/repository";
import { bibleScene } from "../layers/bible";
import {
  openIndexedDbStorage,
  openRevisionStorage,
} from "../storage/indexeddb";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter, StoredDocument } from "../storage/types";
import { exportWorld, importWorld } from "../storage/world-file";
import { scopeName, topicScopeProblem } from "../talk/scope";
import { createTimelineStore } from "../time/store";
import { createStorageConnection } from "../workspace/connection";
import { createWorkspace } from "../workspace/workspace";
import { createWorldStore, directRenameDocument } from "../world/store";
import { applyStoryCommand } from "./commands";
import { lighthouse } from "./fixtures/lighthouse";
import docs from "./fixtures/lighthouse.documents.json";
import { storyGaps } from "./gaps";
import {
  contradictionsQuery,
  listQuery,
  readerOrderQuery,
  showQuery,
  wikiQuery,
} from "./queries";
import {
  addArticleDocument,
  executeStoryCommand,
  executeStoryCommands,
  loadStory,
  registerTrashGuard,
  saveStory,
  startSceneDocument,
  storyToRecords,
} from "./store";
import { newStory, parseStory, type Story, serializeStory } from "./story";
import { executeStoryTool } from "./tools";
import { activeStory, inTrash, parseTrash, trashedDocuments } from "./trash";
import { prepareWiki } from "./wiki";

const document = (id: string, text = "Secret prose"): StoredDocument => ({
  id,
  title: id,
  content: [{ type: "p", id: "p", children: [{ text }] }],
  updatedAt: 1,
});
const run = (story: Story, command: Parameters<typeof applyStoryCommand>[1]) =>
  applyStoryCommand(story, command)._unsafeUnwrap().story;
const keyValue = () => ({ getItem: () => null, setItem: () => {} });
const workspaceFor = (storage: StorageAdapter, tabs = keyValue()) =>
  createWorkspace({
    worldId: "trash",
    readOnly: false,
    tabStore: tabs,
    connection: createStorageConnection(storage, () => okAsync(storage)),
    schedule: () => () => {},
  });

for (const adapter of ["memory", "IndexedDB"]) {
  const make = async () =>
    adapter === "memory"
      ? createMemoryStorage()
      : (
          await openIndexedDbStorage({
            name: "trash",
            factory: new IDBFactory(),
          })
        )._unsafeUnwrap();
  test(`${adapter}: Lighthouse removal keeps knowledge, scene links, prose and unrelated edits through backup and restore`, async () => {
    const storage = await make();
    (await saveStory(storage, lighthouse, 1))._unsafeUnwrap();
    for (const doc of docs) (await storage.documents.save(doc))._unsafeUnwrap();
    const article = document("mara-article");
    (
      await addArticleDocument(
        storage,
        { kind: "actor", id: "mara" },
        article,
        2,
      )
    )._unsafeUnwrap();
    const before = (await loadStory(storage))._unsafeUnwrap();
    for (const type of ["removeActor", "removeActor", "removeScene"] as const)
      (
        await executeStoryCommand(
          storage,
          { type, id: type === "removeScene" ? "storm-night" : "mara" },
          3,
        )
      )._unsafeUnwrap();
    const removed = (await loadStory(storage))._unsafeUnwrap();
    expect(removed.actors).toEqual(before.actors);
    expect(removed.knowledge).toEqual(before.knowledge);
    expect(removed.scenes).toEqual(before.scenes);
    expect(removed.trash).toHaveLength((before.trash?.length ?? 0) + 2);
    expect(showQuery(removed, { kind: "actor", id: "mara" }).isErr()).toBe(
      true,
    );
    expect(listQuery(removed, "actor").lines.join("\n")).not.toContain("Mara");
    expect(JSON.stringify(wikiQuery(removed))).not.toContain("Mara");
    expect(
      (
        await buildContextPacket(storage, { kind: "record", ref: "actor:mara" })
      ).isErr(),
    ).toBe(true);
    expect(
      (
        await buildContextPacket(storage, {
          kind: "scene",
          scene: "storm-night",
        })
      ).isErr(),
    ).toBe(true);
    expect(
      (
        await executeStoryTool(storage, "show", { ref: "actor:mara" })
      )._unsafeUnwrap().ok,
    ).toBe(false);
    expect(
      (
        await executeStoryCommand(storage, {
          type: "addActor",
          id: "mara",
          name: "Replacement",
          kind: "person",
          notes: "",
        })
      ).isErr(),
    ).toBe(true);
    expect(storyToRecords(activeStory(removed)).isErr()).toBe(true);
    expect((await saveStory(storage, activeStory(removed))).isErr()).toBe(true);
    expect(
      (
        await startSceneDocument(storage, "storm-night", document("new"))
      ).isErr(),
    ).toBe(true);
    (
      await executeStoryCommand(
        storage,
        { type: "setPremise", premise: "Unrelated edit" },
        4,
      )
    )._unsafeUnwrap();
    const json = (await exportWorld(storage))._unsafeUnwrap();
    expect(json).toContain("Secret prose");
    expect(json).toContain('"trash"');
    const copy = createMemoryStorage();
    (await importWorld(copy, json))._unsafeUnwrap();
    for (const id of [
      "mara-article",
      before.scenes.find((s) => s.id === "storm-night")?.documentId ?? "",
    ])
      expect((await workspaceFor(copy).commands.openDocument(id)).isErr()).toBe(
        true,
      );
    (
      await executeStoryCommand(
        copy,
        { type: "restoreScene", id: "storm-night" },
        5,
      )
    )._unsafeUnwrap();
    (
      await executeStoryTool(copy, "restoreActor", { id: "mara" }, 5)
    )._unsafeUnwrap();
    (
      await executeStoryCommand(copy, { type: "restoreActor", id: "mara" }, 6)
    )._unsafeUnwrap();
    const restored = (await loadStory(copy))._unsafeUnwrap();
    expect(restored.premise).toBe("Unrelated edit");
    expect(restored.knowledge).toEqual(before.knowledge);
    expect(restored.scenes).toEqual(before.scenes);
    expect(restored.actors).toEqual(before.actors);
    expect(restored.trash).toEqual(before.trash);
    expect((await copy.documents.load(article.id))._unsafeUnwrap()).toEqual(
      article,
    );
    expect(parseStory(serializeStory(removed))._unsafeUnwrap().trash).toEqual(
      removed.trash,
    );
    expect(
      manuscriptView(removed, { position: () => undefined }).scenes.has(
        before.scenes[1]?.documentId ?? "",
      ),
    ).toBe(false);
    storage.close();
  });
  test(`${adapter}: loose ownership validates in the serialized command, with failed writes rolling back`, async () => {
    const storage = await make();
    (await storage.documents.save(document("loose")))._unsafeUnwrap();
    (
      await executeStoryCommand(storage, {
        type: "removeDocument",
        id: "loose",
      })
    )._unsafeUnwrap();
    expect(
      trashedDocuments((await loadStory(storage))._unsafeUnwrap()).has("loose"),
    ).toBe(true);
    (
      await executeStoryCommand(storage, {
        type: "restoreDocument",
        id: "loose",
      })
    )._unsafeUnwrap();
    (
      await executeStoryCommand(storage, {
        type: "addScene",
        id: "s",
        title: "Scene",
        summary: "",
      })
    )._unsafeUnwrap();
    const link = executeStoryCommand(storage, {
      type: "setSceneDocument",
      id: "s",
      documentId: "loose",
    });
    const remove = executeStoryCommand(storage, {
      type: "removeDocument",
      id: "loose",
    });
    expect((await link).isOk()).toBe(true);
    expect((await remove).isErr()).toBe(true);
    expect((await loadStory(storage))._unsafeUnwrap().trash).toBeUndefined();
    const failed: StorageAdapter = {
      ...storage,
      batch: () =>
        errAsync({
          kind: "read_only",
          operation: "save",
          collection: "documents",
        }),
    };
    expect(
      (
        await executeStoryCommand(failed, { type: "removeScene", id: "s" })
      ).isErr(),
    ).toBe(true);
    expect((await loadStory(storage))._unsafeUnwrap().trash).toBeUndefined();
    (
      await executeStoryCommand(storage, {
        type: "setSceneDocument",
        id: "s",
        documentId: null,
      })
    )._unsafeUnwrap();
    expect(
      (await workspaceFor(storage).commands.openDocument("loose")).isOk(),
    ).toBe(true);
    storage.close();
  });
}

test("removal through the app flushes pending article prose and refuses a failed save without closing its editor", async () => {
  const base = createMemoryStorage();
  let fail = false;
  const storage: StorageAdapter = {
    ...base,
    documents: {
      ...base.documents,
      save: (doc) =>
        fail
          ? errAsync({
              kind: "read_only",
              operation: "save",
              collection: "documents",
            })
          : base.documents.save(doc),
    },
    batch: (writes) =>
      fail
        ? errAsync({
            kind: "read_only",
            operation: "save",
            collection: "documents",
          })
        : base.batch(writes),
  };
  let story = run(newStory(""), {
    type: "addActor",
    id: "mara",
    name: "Mara",
    kind: "person",
    notes: "",
  });
  (await saveStory(storage, story))._unsafeUnwrap();
  (
    await addArticleDocument(
      storage,
      { kind: "actor", id: "mara" },
      document("article"),
    )
  )._unsafeUnwrap();
  const workspace = workspaceFor(storage);
  const services = await createAppServices({
    workspace,
    keyValue: keyValue(),
    layerSource: createLayerSource(),
    environment: {
      role: "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: null,
    },
  });
  const session = (
    await workspace.commands.openDocument("article")
  )._unsafeUnwrap();
  session.setTitle("Unsaved title");
  fail = true;
  expect(
    (await services.bible.execute({ type: "removeActor", id: "mara" })).isErr(),
  ).toBe(true);
  expect(workspace.session("article")).toBe(session);
  expect(session.hasUnsavedChanges()).toBe(true);
  expect((await loadStory(base))._unsafeUnwrap().trash).toBeUndefined();
  fail = false;
  (
    await services.bible.execute({ type: "removeActor", id: "mara" })
  )._unsafeUnwrap();
  expect(workspace.session("article")).toBeUndefined();
  expect((await workspace.commands.openDocument("article")).isErr()).toBe(true);
  expect((await base.documents.load("article"))._unsafeUnwrap().title).toBe(
    "Unsaved title",
  );
  story = (await loadStory(base))._unsafeUnwrap();
  expect(inTrash(story, { kind: "actor", id: "mara" })).toBe(true);
});

test("generation excludes a legacy Watcher alias after import and refuses malformed bibles", async () => {
  const base = createMemoryStorage();
  (
    await base.documents.save({
      ...document("watcher", "Watcher secret"),
      title: "Mara",
    })
  )._unsafeUnwrap();
  const world = createWorldStore(base, {
    renameDocument: directRenameDocument(base),
  });
  (
    await world.execute({
      name: "attachEntry",
      payload: { documentId: "watcher", kind: "person" },
    })
  )._unsafeUnwrap();
  (
    await world.execute({
      name: "addAlias",
      payload: { documentId: "watcher", alias: "Watcher" },
    })
  )._unsafeUnwrap();
  (await prepareWiki(base))._unsafeUnwrap();
  const owner = (await loadStory(base))
    ._unsafeUnwrap()
    .actors.find((a) => a.documentId === "watcher");
  expect(owner).toBeDefined();
  (
    await executeStoryCommand(base, {
      type: "removeActor",
      id: owner?.id ?? "",
    })
  )._unsafeUnwrap();
  const copy = createMemoryStorage();
  (
    await importWorld(copy, (await exportWorld(base))._unsafeUnwrap())
  )._unsafeUnwrap();
  (await prepareWiki(copy))._unsafeUnwrap();
  const legacy = createWorldStore(copy, {
    renameDocument: directRenameDocument(copy),
  });
  const context = await gatherWorldContext(
    legacy,
    createTimelineStore(copy, legacy),
    "draft",
    copy,
  );
  expect(context.isOk()).toBe(true);
  expect(JSON.stringify(context._unsafeUnwrap())).not.toContain("Watcher");
  (
    await copy.storyRecords.save({
      id: "broken",
      kind: "unknown",
      data: null,
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  expect(
    (
      await gatherWorldContext(
        legacy,
        createTimelineStore(copy, legacy),
        "draft",
        copy,
      )
    ).isErr(),
  ).toBe(true);
});

test("history restores removal markers together with the canonical graph", async () => {
  const factory = new IDBFactory();
  const storage = (
    await openIndexedDbStorage({ name: "trash-history", factory })
  )._unsafeUnwrap();
  (await saveStory(storage, lighthouse, 1))._unsafeUnwrap();
  const revisions = (
    await openRevisionStorage({ name: "trash-history", factory })
  )._unsafeUnwrap();
  const repo = new Repository(revisions, storage, {
    async flushAll() {},
    hasUnsavedChanges: () => false,
  });
  const before = (await repo.checkpoint())._unsafeUnwrap();
  (
    await executeStoryCommand(storage, { type: "removeActor", id: "mara" }, 2)
  )._unsafeUnwrap();
  const removed = (await repo.checkpoint())._unsafeUnwrap();
  (
    await repo.checkout({
      ...removed,
      action: { kind: "restore", oid: draft(before.catalog).head },
    })
  )._unsafeUnwrap();
  expect((await loadStory(storage))._unsafeUnwrap().trash).toEqual(
    lighthouse.trash,
  );
  const current = (await repo.checkpoint())._unsafeUnwrap();
  (
    await repo.checkout({
      ...current,
      action: { kind: "restore", oid: draft(removed.catalog).head },
    })
  )._unsafeUnwrap();
  expect(
    inTrash((await loadStory(storage))._unsafeUnwrap(), {
      kind: "actor",
      id: "mara",
    }),
  ).toBe(true);
  revisions.close();
});

test.each([
  "Actor",
  "Object",
  "Entity",
] as const)("agent remove%s preserves the article and inbound links through unrelated changes", async (kind) => {
  const storage = createMemoryStorage();
  (await saveStory(storage, lighthouse))._unsafeUnwrap();
  const id =
    kind === "Actor" ? "mara" : kind === "Object" ? "lamp" : "skerry-point";
  const current = (await loadStory(storage))._unsafeUnwrap();
  const existing =
    kind === "Object"
      ? current.objects.find((r) => r.id === id)?.documentId
      : undefined;
  const doc = document(existing ?? `${id}-prose`);
  const ref = { kind: kind.toLowerCase() as "actor" | "object" | "entity", id };
  if (existing) (await storage.documents.save(doc))._unsafeUnwrap();
  else (await addArticleDocument(storage, ref, doc))._unsafeUnwrap();
  const participant = { event: "storm", who: `${ref.kind}:${id}` };
  expect(
    (
      await executeStoryTool(storage, "setParticipant", {
        ...participant,
        role: "witness",
      })
    )._unsafeUnwrap().ok,
  ).toBe(true);
  const before = (await loadStory(storage))._unsafeUnwrap();
  expect(
    (await executeStoryTool(storage, `remove${kind}`, { id }))._unsafeUnwrap()
      .ok,
  ).toBe(true);
  expect(
    (
      await executeStoryTool(storage, "show", { ref: `${ref.kind}:${id}` })
    )._unsafeUnwrap().ok,
  ).toBe(false);
  expect(
    (
      await executeStoryTool(storage, "removeParticipant", participant)
    )._unsafeUnwrap().ok,
  ).toBe(false);
  expect(
    (
      await executeStoryTool(storage, "setPremise", { premise: "New premise" })
    )._unsafeUnwrap().ok,
  ).toBe(true);
  expect(
    (await executeStoryTool(storage, `restore${kind}`, { id }))._unsafeUnwrap()
      .ok,
  ).toBe(true);
  const restored = (await loadStory(storage))._unsafeUnwrap();
  expect(restored.scenes).toEqual(before.scenes);
  expect(restored.knowledge).toEqual(before.knowledge);
  expect(restored.participants).toEqual(before.participants);
  expect(
    (
      await executeStoryTool(storage, "removeParticipant", participant)
    )._unsafeUnwrap().ok,
  ).toBe(true);
  expect(restored.premise).toBe("New premise");
  expect((await storage.documents.load(doc.id))._unsafeUnwrap()).toEqual(doc);
});

test("pending first article prose flushes before removal and returns under its original owner", async () => {
  const storage = createMemoryStorage();
  const story = run(newStory(""), {
    type: "addActor",
    id: "mara",
    name: "Mara",
    kind: "person",
    notes: "",
  });
  (await saveStory(storage, story))._unsafeUnwrap();
  const workspace = workspaceFor(storage);
  const services = await createAppServices({
    workspace,
    keyValue: keyValue(),
    layerSource: createLayerSource(),
    environment: {
      role: "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: null,
    },
  });
  const ref = { kind: "actor" as const, id: "mara" };
  const editor = services.articleDrafts.editor(ref);
  editor.tf.insertText("First article prose", {
    at: { path: [0, 0], offset: 0 },
  });
  (
    await services.bible.execute({ type: "removeActor", id: "mara" })
  )._unsafeUnwrap();
  const removed = (await loadStory(storage))._unsafeUnwrap();
  const id = removed.actors[0]?.documentId ?? "";
  expect(
    JSON.stringify((await storage.documents.load(id))._unsafeUnwrap().content),
  ).toContain("First article prose");
  expect((await workspace.hold(id).session).isErr()).toBe(true);
  (
    await services.bible.execute({ type: "restoreActor", id: "mara" })
  )._unsafeUnwrap();
  expect((await loadStory(storage))._unsafeUnwrap().actors[0]?.documentId).toBe(
    id,
  );
});

test("pending opens, persisted tabs and held sessions cannot cross removal", async () => {
  const base = createMemoryStorage();
  (await base.documents.save(document("loose")))._unsafeUnwrap();
  let release = () => {};
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  let snapshotStarted = () => {};
  const started = new Promise<void>((resolve) => {
    snapshotStarted = resolve;
  });
  const storage: StorageAdapter = {
    ...base,
    snapshots: {
      ...base.snapshots,
      save: (input) => {
        snapshotStarted();
        return ResultAsync.fromSafePromise(barrier).andThen(() =>
          base.snapshots.save(input),
        );
      },
    },
  };
  const workspace = workspaceFor(storage);
  const opening = workspace.commands.openDocument("loose");
  await started;
  (
    await executeStoryCommand(base, { type: "removeDocument", id: "loose" })
  )._unsafeUnwrap();
  release();
  expect((await opening).isErr()).toBe(true);
  expect(workspace.session("loose")).toBeUndefined();
  (
    await executeStoryCommand(base, { type: "restoreDocument", id: "loose" })
  )._unsafeUnwrap();
  const held = workspace.hold("loose");
  const session = (await held.session)._unsafeUnwrap();
  (
    await executeStoryCommand(base, { type: "removeDocument", id: "loose" })
  )._unsafeUnwrap();
  session.setTitle("Stale editor");
  expect((await session.flush()).kind).toBe("failed");
  expect((await base.documents.load("loose"))._unsafeUnwrap().title).toBe(
    "loose",
  );
  expect(session.hasUnsavedChanges()).toBe(true);
  (
    await executeStoryCommand(base, { type: "restoreDocument", id: "loose" })
  )._unsafeUnwrap();
  expect((await session.flush()).kind).toBe("saved");
  await held.release();
});

test("moving a container while its scene is in Trash preserves membership and later edits on restore", async () => {
  const storage = createMemoryStorage();
  for (const command of [
    { type: "addBook", id: "b", title: "Book" },
    { type: "addChapter", id: "c", title: "Chapter", bookId: "b" },
    { type: "addScene", id: "a", title: "First", summary: "" },
    { type: "moveScene", id: "a", index: 0, bookId: "b", chapterId: "c" },
    { type: "addScene", id: "other", title: "Other", summary: "" },
    { type: "removeScene", id: "a" },
    { type: "moveBook", id: "b", index: 1 },
    { type: "updateChapter", id: "c", title: "Renamed while removed" },
    { type: "updateScene", id: "other", summary: "New summary" },
    { type: "restoreScene", id: "a" },
  ] satisfies import("./commands").StoryCommand[])
    (await executeStoryCommand(storage, command))._unsafeUnwrap();
  const restored = (await loadStory(storage))._unsafeUnwrap();
  expect(restored.scenes.map((s) => s.id)).toEqual(["other", "a"]);
  expect(restored.scenes[1]).toMatchObject({ bookId: "b", chapterId: "c" });
  expect(restored.chapters[0]?.title).toBe("Renamed while removed");
  expect(restored.scenes[0]?.summary).toBe("New summary");
});

test("active disclosure and continuity suspend removed targets without rewriting them", () => {
  const before = run(lighthouse, { type: "removeActor", id: "mara" });
  const removed = run(before, { type: "removeScene", id: "arrival" });
  const active = activeStory(removed);
  expect(active.knowledge.some((k) => k.actor === "mara")).toBe(false);
  expect(removed.knowledge).toEqual(lighthouse.knowledge);
  expect(readerOrderQuery(removed, "storm-night")._unsafeUnwrap()).toEqual(
    readerOrderQuery(active, "storm-night")._unsafeUnwrap(),
  );
  expect(contradictionsQuery(removed)).toEqual(contradictionsQuery(active));
  expect(contradictionsQuery(removed).lines.join("\n")).not.toContain("Mara");
  expect(removed.scenes[0]?.id).toBe("arrival");
  const keys = (s: Story) =>
    storyGaps(s).map((g) => JSON.stringify([g.kind, g.ref]));
  expect(keys(removed).every((k) => keys(lighthouse).includes(k))).toBe(true);
});

test("unsaved writing blocks removal, and a failed removal write leaves the document open and writable", async () => {
  const base = createMemoryStorage();
  let refuseRemoval = false;
  let refuseProse = false;
  const storage: StorageAdapter = {
    ...base,
    close: () => {},
    batch: (writes) =>
      (refuseRemoval &&
        writes.some(
          (w) => w.kind === "saveStoryRecord" && w.record.kind === "trash",
        )) ||
      (refuseProse && writes.some((w) => w.kind === "saveDocument"))
        ? errAsync({
            kind: "read_only",
            operation: "save",
            collection: "storyRecords",
          })
        : base.batch(writes),
    documents: {
      ...base.documents,
      save: (record) =>
        refuseProse
          ? errAsync({
              kind: "read_only",
              operation: "save",
              collection: "documents",
            })
          : base.documents.save(record),
    },
  };
  (
    await saveStory(
      storage,
      run(newStory(""), {
        type: "addActor",
        id: "mara",
        name: "Mara",
        kind: "person",
        notes: "",
      }),
    )
  )._unsafeUnwrap();
  (
    await addArticleDocument(
      storage,
      { kind: "actor", id: "mara" },
      document("article"),
    )
  )._unsafeUnwrap();
  const workspace = workspaceFor(storage);
  const services = await createAppServices({
    workspace,
    keyValue: keyValue(),
    layerSource: createLayerSource(),
    environment: {
      role: "writer",
      persistence: "granted",
      storage: "indexeddb",
      worldName: null,
    },
  });
  const session = (
    await workspace.commands.openDocument("article")
  )._unsafeUnwrap();
  // Writing that cannot be saved refuses the removal and keeps the editor.
  refuseProse = true;
  session.editor.tf.select({ path: [0, 0], offset: 0 });
  session.editor.tf.insertText("Unsaved ");
  expect(
    (await services.bible.execute({ type: "removeActor", id: "mara" })).isErr(),
  ).toBe(true);
  expect((await loadStory(storage))._unsafeUnwrap().trash).toBeUndefined();
  expect(workspace.tabs.get().panes[0]?.open).toContain("article");
  session.editor.tf.insertText("still ");
  expect(session.editor.api.string([])).toStartWith("Unsaved still ");
  refuseProse = false;
  await session.flush();
  // A failed marker write keeps the tab, its session and its prose.
  refuseRemoval = true;
  expect(
    (await services.bible.execute({ type: "removeActor", id: "mara" })).isErr(),
  ).toBe(true);
  expect(workspace.session("article")).toBeDefined();
  expect(workspace.tabs.get().panes[0]?.open).toContain("article");
  expect((await loadStory(storage))._unsafeUnwrap().trash).toBeUndefined();
  expect(
    JSON.stringify(
      (await base.documents.load("article"))._unsafeUnwrap().content,
    ),
  ).toContain("Unsaved still Secret prose");
  session.editor.tf.insertText("and on.");
  await session.flush();
  expect(
    JSON.stringify(
      (await base.documents.load("article"))._unsafeUnwrap().content,
    ),
  ).toContain("Unsaved still and on.Secret prose");
});

test("an owner linked by a later sync still reserves its prose while in Trash", async () => {
  const storage = createMemoryStorage();
  let story = run(newStory(""), {
    type: "addActor",
    id: "mara",
    name: "Mara",
    kind: "person",
    notes: "",
  });
  story = run(story, { type: "removeActor", id: "mara" });
  story = {
    ...story,
    actors: story.actors.map((a) => ({ ...a, documentId: "late" })),
  };
  (await saveStory(storage, story))._unsafeUnwrap();
  (await storage.documents.save(document("late")))._unsafeUnwrap();
  expect(
    (await workspaceFor(storage).commands.openDocument("late")).isErr(),
  ).toBe(true);
  expect(trashedDocuments(story).has("late")).toBe(true);
});

test("a removed legacy scene no longer discloses its facts to generation", async () => {
  const storage = createMemoryStorage();
  let story = run(newStory(""), {
    type: "addScene",
    id: "opening",
    title: "Opening",
    summary: "",
  });
  story = run(story, { type: "removeScene", id: "opening" });
  // The owner record can arrive with a link newer than the removal.
  story = {
    ...story,
    scenes: story.scenes.map((s) => ({ ...s, documentId: "old-prose" })),
  };
  expect(trashedDocuments(activeStory(story)).has("old-prose")).toBe(true);
  (await saveStory(storage, story))._unsafeUnwrap();
  const world = createWorldStore(storage, {
    renameDocument: directRenameDocument(storage),
  });
  const fact: import("../time/holds").FactAt = {
    entry: "sea",
    fact: { kind: "field", name: "colour" },
    state: {
      status: "holds",
      value: "green",
      since: null,
      authority: { level: "asserted" },
    },
  };
  const timeline = {
    ...createTimelineStore(storage, world),
    sceneContext: () =>
      okAsync<import("../time/holds").SceneContext, never>({
        scene: "current",
        event: "e",
        revealed: [fact],
        unrevealed: [],
        uncertain: [],
        revealedBefore: [
          { entry: "sea", fact: fact.fact, since: null, scene: "old-prose" },
        ],
        placementHint: null,
      }),
  };
  const context = (
    await gatherWorldContext(world, timeline, "current", storage)
  )._unsafeUnwrap();
  if (context.position.kind !== "scene") throw Error("No legacy position");
  expect(context.position.context.revealed).toEqual([]);
  expect(context.position.context.unrevealed).toEqual([fact]);
  expect(context.position.context.revealedBefore).toEqual([]);
});

test("visible move positions preserve removed scenes in the canonical order", () => {
  let story = newStory("");
  for (const id of ["hidden", "a", "b"])
    story = run(story, { type: "addScene", id, title: id, summary: "" });
  story = run(story, { type: "removeScene", id: "hidden" });
  story = run(story, { type: "moveScene", id: "a", index: 1 });
  expect(activeStory(story).scenes.map((s) => s.id)).toEqual(["b", "a"]);
  expect(story.scenes.map((s) => s.id)).toEqual(["hidden", "b", "a"]);
  story = run(story, { type: "restoreScene", id: "hidden" });
  expect(story.scenes.map((s) => s.id)).toEqual(["hidden", "b", "a"]);
});

test("malformed Trash kinds refuse without coercing source data", () => {
  expect(parseTrash([{ kind: { toString: null }, id: "a" }]).isErr()).toBe(
    true,
  );
  expect(
    parseTrash([
      { kind: "actor", id: "a" },
      { kind: "actor", id: "a" },
    ]).isErr(),
  ).toBe(true);
});

test("a Trash backup refuses a downgrade and validates marker identities", async () => {
  const storage = createMemoryStorage();
  (
    await executeStoryCommand(storage, {
      type: "addScene",
      id: "arrival",
      title: "Arrival",
      summary: "",
    })
  )._unsafeUnwrap();
  (
    await executeStoryCommand(storage, { type: "removeScene", id: "arrival" })
  )._unsafeUnwrap();
  const { parseWorldFile } = await import("../storage/world-file");
  const records = (await storage.dump())._unsafeUnwrap();
  const marker = records.storyRecords.find((r) => r.kind === "trash");
  if (!marker) throw Error("Missing marker");
  const { checkRecordKey } = await import("../sync/protocol");
  expect(marker.id).toBe("trash/scene/arrival");
  expect(checkRecordKey("storyRecords", marker.id, marker, "").isOk()).toBe(
    true,
  );
  const file = JSON.parse((await exportWorld(storage))._unsafeUnwrap());
  expect(file.version).toBe(5);
  for (const version of [3, 4])
    expect(parseWorldFile(JSON.stringify({ ...file, version })).isErr()).toBe(
      true,
    );
  for (const record of [
    { ...marker, id: "trash/scene/different" },
    { ...marker, kind: "actor" },
    {
      ...marker,
      data: { kind: "document", id: "arrival", documentId: "other" },
    },
  ]) {
    const text = JSON.stringify({
      ...file,
      records: { ...records, storyRecords: [record] },
    });
    expect(parseWorldFile(text).isErr()).toBe(true);
    expect(checkRecordKey("storyRecords", record.id, record, "").isErr()).toBe(
      true,
    );
  }
});

test("editing visible scene relationships cannot drop or change suspended records", async () => {
  const storage = createMemoryStorage();
  (await saveStory(storage, lighthouse))._unsafeUnwrap();
  (
    await executeStoryCommand(storage, { type: "removeActor", id: "mara" })
  )._unsafeUnwrap();
  for (const [name, input] of [
    ["removeDrive", { id: "keep-light" }],
    ["updateDrive", { id: "keep-light", want: "Changed" }],
    ["setScenePressures", { id: "arrival", pressures: ["keep-light"] }],
    ["removeKnowledge", { id: "mara-knows" }],
  ] as const)
    expect(
      (await executeStoryTool(storage, name, input))._unsafeUnwrap().ok,
    ).toBe(false);
  (
    await executeStoryCommand(storage, {
      type: "setSceneActors",
      id: "arrival",
      actors: ["ivo", "guild"],
    })
  )._unsafeUnwrap();
  const after = (await loadStory(storage))._unsafeUnwrap();
  expect(activeStory(after).scenes[0]?.actors).toEqual(["ivo", "guild"]);
  expect(
    run(after, { type: "restoreActor", id: "mara" }).scenes[0]?.actors,
  ).toEqual(["ivo", "mara", "guild"]);
});

test("Gloss, Sources, Talk, stale titles and pending suggestions see only active records", async () => {
  const story = run(run(lighthouse, { type: "removeActor", id: "mara" }), {
    type: "removeScene",
    id: "arrival",
  });
  const storage = createMemoryStorage();
  (await saveStory(storage, story))._unsafeUnwrap();
  const bible = createBible(storage);
  await bible.refresh();
  const state = bible.state.get();
  if (state.kind !== "ready") throw Error(state.kind);
  expect(state.story.scenes.some((s) => s.id === "arrival")).toBe(false);
  expect(state.story.actors.some((a) => a.id === "mara")).toBe(false);
  expect(bibleScene(story, "doc-arrival")).toBeNull();
  expect(bibleScene(story, "doc-storm-night")?.position).toBe(1);
  for (const ref of ["actor:mara", "scene:arrival"]) {
    expect(listInternalSources(story).some((s) => s.key === ref)).toBe(false);
    expect(resolveInternalSource(story, ref)).toBeNull();
    expect(topicScopeProblem(story, { kind: "record", ref })).toBeDefined();
    expect(scopeName(story, { kind: "record", ref }).removed).toBe(true);
  }
  expect(detectProseSuggestions(story, "doc-confession", "Mara")).toEqual([]);
  expect(
    worldTabTitle(story, {
      kind: "record",
      ref: { kind: "actor", id: "mara" },
    }),
  ).toBe("Removed record");
  expect(
    prepareSuggestionCommand(
      {
        kind: "summary",
        id: "s",
        title: "Mara",
        text: "New",
        subjects: [],
        rationale: "",
        command: { type: "updateActor", id: "mara", notes: "New" },
      },
      story,
    ).isErr(),
  ).toBe(true);
  expect(
    applyStoryCommand(story, {
      type: "setSceneChapter",
      id: "arrival",
      book: "Book",
      chapter: "Chapter",
    }).isErr(),
  ).toBe(true);
});

test("visible moves keep leading removed members inside their original book and chapter", () => {
  let story = newStory("");
  for (const command of [
    { type: "addBook", id: "b1", title: "One" },
    { type: "addBook", id: "b2", title: "Two" },
    { type: "addChapter", id: "c1", title: "First", bookId: "b1" },
    { type: "addChapter", id: "c2", title: "Second", bookId: "b2" },
    { type: "addScene", id: "s1", title: "One", summary: "" },
    { type: "addScene", id: "s2", title: "Two", summary: "" },
    { type: "addScene", id: "s3", title: "Three", summary: "" },
    { type: "moveScene", id: "s1", index: 0, bookId: "b1", chapterId: "c1" },
    { type: "moveScene", id: "s2", index: 1, bookId: "b1", chapterId: "c1" },
    { type: "moveScene", id: "s3", index: 2, bookId: "b2", chapterId: "c2" },
    { type: "removeScene", id: "s1" },
  ] satisfies import("./commands").StoryCommand[])
    story = run(story, command);
  for (const command of [
    { type: "moveBook", id: "b2", index: 0 },
    { type: "moveScene", id: "s3", index: 0, bookId: null, chapterId: null },
    { type: "moveChapter", id: "c2", index: 0, bookId: "b1" },
  ] satisfies import("./commands").StoryCommand[]) {
    const restored = run(run(story, command), {
      type: "restoreScene",
      id: "s1",
    });
    expect(restored.scenes.map((s) => s.id)).toEqual(["s3", "s1", "s2"]);
  }
  const inside = run(story, {
    type: "moveScene",
    id: "s3",
    index: 0,
    bookId: "b1",
    chapterId: "c1",
  });
  expect(inside.scenes.map((s) => s.id)).toEqual(["s1", "s3", "s2"]);
});

test("an editor refusing to close rolls back earlier guards before any batch writes", async () => {
  const storage = createMemoryStorage();
  (await saveStory(storage, lighthouse))._unsafeUnwrap();
  const events: string[] = [];
  registerTrashGuard(storage, (command) => {
    if (command.type !== "removeActor" || command.id === "guild")
      return errAsync({
        kind: "invalid_command",
        command: command.type,
        message: "busy",
      });
    events.push(command.id);
    return okAsync({
      async afterCommit() {
        events.push("commit");
      },
      async rollback() {
        events.push(`reopen ${command.id}`);
      },
    });
  });
  const result = await executeStoryCommands(
    storage,
    ["mara", "ivo", "guild"].map((id) => ({ type: "removeActor", id })),
  );
  expect(result.isErr()).toBe(true);
  expect(events).toEqual(["mara", "ivo", "reopen ivo", "reopen mara"]);
  expect((await loadStory(storage))._unsafeUnwrap().trash).toEqual(
    lighthouse.trash,
  );
});

test("hidden drives and facts suspend event gaps and dependent facts regardless of storage order", () => {
  let story = newStory("");
  for (const command of [
    { type: "addActor", id: "m", kind: "person", name: "M", notes: "" },
    {
      type: "addDrive",
      id: "d",
      actorId: "m",
      want: "Stay",
      stakes: "Home",
      method: "Wait",
    },
    { type: "addEvent", id: "origin", label: "Origin", summary: "" },
    { type: "addEvent", id: "claim", label: "Claim", summary: "" },
    { type: "setDriveOrigins", id: "d", origins: ["origin"] },
    {
      type: "addFact",
      id: "fact",
      text: "Secret",
      about: [
        { kind: "actor", id: "m" },
        { kind: "event", id: "claim" },
      ],
    },
    {
      type: "addFact",
      id: "child",
      text: "Dependent",
      about: [{ kind: "fact", id: "fact" }],
    },
    { type: "removeActor", id: "m" },
  ] satisfies import("./commands").StoryCommand[])
    story = run(story, command);
  story = { ...story, facts: [...story.facts].reverse() };
  expect(activeStory(story).facts).toEqual([]);
  expect(
    applyStoryCommand(story, { type: "removeFact", id: "child" }).isErr(),
  ).toBe(true);
  expect(
    storyGaps(story).filter((g) => g.kind === "event_unreferenced"),
  ).toEqual([]);
});

test("editing an answer does not unlink the removed opening scene", () => {
  const hidden = run(lighthouse, { type: "removeScene", id: "arrival" });
  const edited = run(hidden, {
    type: "setReaderQuestionScenes",
    id: "why-ivo",
    opensAt: null,
    answeredAt: "storm-night",
  });
  const restored = run(edited, { type: "restoreScene", id: "arrival" });
  expect(
    restored.readerQuestions.find((q) => q.id === "why-ivo"),
  ).toMatchObject({ opensAt: "arrival", answeredAt: "storm-night" });
});
