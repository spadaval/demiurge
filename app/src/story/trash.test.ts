import { expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { buildContextPacket } from "../agent/context";
import { createLayerSource } from "../app/layers";
import { manuscriptView } from "../app/manuscript";
import { createAppServices } from "../app/services";
import { gatherWorldContext } from "../context/gather";
import { draft, Repository } from "../history/repository";
import {
  openIndexedDbStorage,
  openRevisionStorage,
} from "../storage/indexeddb";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter, StoredDocument } from "../storage/types";
import { exportWorld, importWorld } from "../storage/world-file";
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
  loadStory,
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

test("a close refusal blocks removal, and a failed removal write reopens the saved document", async () => {
  const base = createMemoryStorage();
  let refuseRemoval = false;
  const storage: StorageAdapter = {
    ...base,
    batch: (writes) =>
      refuseRemoval &&
      writes.some(
        (w) => w.kind === "saveStoryRecord" && w.record.kind === "trash",
      )
        ? errAsync({
            kind: "read_only",
            operation: "save",
            collection: "storyRecords",
          })
        : base.batch(writes),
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
  (await workspace.commands.openDocument("article"))._unsafeUnwrap();
  const close = workspace.commands.closeTab;
  workspace.commands.closeTab = (id) =>
    errAsync({ kind: "still_open", documentId: id });
  expect(
    (await services.bible.execute({ type: "removeActor", id: "mara" })).isErr(),
  ).toBe(true);
  expect((await loadStory(storage))._unsafeUnwrap().trash).toBeUndefined();
  workspace.commands.closeTab = close;
  refuseRemoval = true;
  expect(
    (await services.bible.execute({ type: "removeActor", id: "mara" })).isErr(),
  ).toBe(true);
  expect(workspace.session("article")).toBeDefined();
  expect((await loadStory(storage))._unsafeUnwrap().trash).toBeUndefined();
  expect(
    (await base.documents.load("article"))._unsafeUnwrap().content,
  ).toEqual(document("article").content);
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
  story = run(story, {
    type: "setSceneDocument",
    id: "opening",
    documentId: "old-prose",
  });
  story = run(story, { type: "removeScene", id: "opening" });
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
