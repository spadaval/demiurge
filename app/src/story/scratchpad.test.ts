import { expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync } from "neverthrow";
import { buildContextPacket } from "~/agent/context";
import { createBible } from "~/app/bible";
import { manuscriptView } from "~/app/manuscript";
import { createScratchpad } from "~/app/scratchpad";
import { tabOfPath, tabRoute } from "~/app/tab-routes";
import { type BuildContextInput, buildContext } from "~/context/builder";
import { gatherWorldContext } from "~/context/gather";
import { freshWorld } from "~/storage/fresh-world";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type {
  StorageAdapter,
  StorageError,
  StoredDocument,
} from "~/storage/types";
import {
  checkStoredRecord,
  exportWorld,
  importWorld,
  parseWorldFile,
} from "~/storage/world-file";
import { fromBackup, versionsOf } from "~/test/versions";
import { createTimelineStore } from "~/time/store";
import { createStorageConnection } from "~/workspace/connection";
import { loadTabs, SCRATCHPAD_TAB } from "~/workspace/tabs";
import { createWorkspace } from "~/workspace/workspace";
import { createWorldStore, directRenameDocument } from "~/world/store";
import { applyStoryCommand } from "./commands";
import { SCRATCHPAD_ID } from "./scratchpad-id";
import {
  addArticleDocument,
  addSceneWithDocument,
  addScratchpadDocument,
  loadScratchpad,
  loadStory,
  saveStory,
  storyFromRecords,
} from "./store";
import { newStory, parseStory, serializeStory } from "./story";
import { prepareWiki } from "./wiki";

const prose = (text: string): StoredDocument => ({
  id: SCRATCHPAD_ID,
  purpose: "world-scratchpad",
  title: "World Scratchpad",
  content: [{ id: "p", type: "p", children: [{ text }] }],
  updatedAt: 1,
});
const fail: StorageError = {
  kind: "failure",
  operation: "save",
  collection: "documents",
  message: "Disk full",
  cause: null,
};
const workspaceFor = (storage: StorageAdapter) =>
  createWorkspace({
    worldId: "scratchpad",
    readOnly: false,
    tabStore: { getItem: () => null, setItem: () => {} },
    connection: createStorageConnection(storage, () => okAsync(storage)),
    schedule: () => () => {},
  });

for (const adapter of ["memory", "IndexedDB"]) {
  const make = async () =>
    adapter === "memory"
      ? createMemoryStorage()
      : (
          await openIndexedDbStorage({ name: "pad", factory: new IDBFactory() })
        )._unsafeUnwrap();

  test(`${adapter}: first edit commits one owner and document, duplicate creation refuses, JSON and Story round-trip`, async () => {
    const storage = await make();
    expect((await loadScratchpad(storage))._unsafeUnwrap()).toBeNull();
    expect((await storage.dump())._unsafeUnwrap().storyRecords).toHaveLength(0);
    const results = await Promise.all([
      addScratchpadDocument(storage, prose("First idea")),
      addScratchpadDocument(storage, prose("Other idea")),
    ]);
    expect(results.filter((r) => r.isOk())).toHaveLength(1);
    const story = (await loadStory(storage))._unsafeUnwrap();
    expect(story.scratchpad?.documentId).toBe(SCRATCHPAD_ID);
    expect(parseStory(serializeStory(story))._unsafeUnwrap()).toEqual(story);
    const source = (await exportWorld(storage))._unsafeUnwrap();
    expect(JSON.parse(source).version).toBe(4);
    expect(
      parseWorldFile(
        JSON.stringify({ ...JSON.parse(source), version: 3 }),
      ).isErr(),
    ).toBe(true);
    const copy = await make();
    (await importWorld(copy, source))._unsafeUnwrap();
    expect((await loadScratchpad(copy))._unsafeUnwrap()).toEqual(
      prose("First idea"),
    );
    expect((await exportWorld(copy))._unsafeUnwrap()).toBe(source);
    storage.close();
    copy.close();
  });

  test(`${adapter}: failed first batch stores neither half and retries without losing typing`, async () => {
    const base = await make();
    let blocked = true;
    const storage: StorageAdapter = {
      ...base,
      batch: (writes) => (blocked ? errAsync(fail) : base.batch(writes)),
    };
    const workspace = workspaceFor(storage);
    const pad = createScratchpad(createBible(storage), workspace);
    await pad.open();
    expect((await base.documents.list())._unsafeUnwrap()).toHaveLength(0);
    const editor = pad.state.get().editor;
    if (!editor) throw new Error("Missing Scratchpad editor");
    editor?.tf.select({ path: [0, 0], offset: 0 });
    editor?.tf.insertText("An idea");
    await workspace.flushAll();
    expect(workspace.hasUnsavedChanges()).toBe(true);
    expect((await base.documents.list())._unsafeUnwrap()).toHaveLength(0);
    expect((await loadStory(base))._unsafeUnwrap().scratchpad).toBeUndefined();
    editor?.tf.insertText(" kept while storage failed");
    blocked = false;
    await workspace.flushAll();
    expect(pad.state.get().session?.editor === editor).toBe(true);
    expect(workspace.hasUnsavedChanges()).toBe(false);
    expect(
      JSON.stringify((await loadScratchpad(base))._unsafeUnwrap()?.content),
    ).toContain("kept while storage failed");
    const session = pad.state.get().session;
    editor?.tf.insertText(" and autosaved");
    await workspace.flushAll();
    expect((await loadScratchpad(base))._unsafeUnwrap()?.purpose).toBe(
      "world-scratchpad",
    );
    expect(
      JSON.stringify((await loadScratchpad(base))._unsafeUnwrap()?.content),
    ).toContain("and autosaved");
    session?.dispose();
    base.close();
  });

  for (const collision of [
    "unrelated document",
    "owner only",
    "document only",
    "scene",
    "actor",
    "object",
    "entity",
    "legacy entry",
  ]) {
    test(`${adapter}: ${collision} is unknown ownership and never claimed or overwritten`, async () => {
      const storage = await make();
      let story = newStory("");
      if (collision === "unrelated document") {
        const { purpose: _, ...ordinary } = prose("Unrelated prose");
        (await storage.documents.save(ordinary))._unsafeUnwrap();
      }
      if (collision === "owner only")
        story.scratchpad = { documentId: SCRATCHPAD_ID };
      if (collision === "document only")
        (await storage.documents.save(prose("Partial sync")))._unsafeUnwrap();
      if (collision === "scene") {
        story = applyStoryCommand(story, {
          type: "addScene",
          id: "s",
          title: "Scene",
          summary: "",
        })._unsafeUnwrap().story;
        const first = story.scenes[0];
        if (first) first.documentId = SCRATCHPAD_ID;
      }
      if (collision === "actor")
        story.actors.push({
          id: "a",
          name: "A",
          kind: "person",
          notes: "",
          documentId: SCRATCHPAD_ID,
        });
      if (collision === "object")
        story.objects.push({
          id: "o",
          name: "O",
          notes: "",
          documentId: SCRATCHPAD_ID,
        });
      if (collision === "entity")
        story.entities.push({
          id: "e",
          name: "E",
          kind: "place",
          notes: "",
          documentId: SCRATCHPAD_ID,
        });
      if (collision === "legacy entry")
        (
          await storage.worldEntries.save({
            documentId: SCRATCHPAD_ID,
            facts: {},
            updatedAt: 1,
          })
        )._unsafeUnwrap();
      (await saveStory(storage, story))._unsafeUnwrap();
      const before = (await storage.dump())._unsafeUnwrap();
      expect((await loadScratchpad(storage)).isErr()).toBe(true);
      expect(
        (await addScratchpadDocument(storage, prose("Do not claim"))).isErr(),
      ).toBe(true);
      expect((await storage.dump())._unsafeUnwrap()).toEqual(before);
      storage.close();
    });
  }
}

test("owner and document arriving separately stay quarantined until both agree", async () => {
  for (const ownerFirst of [true, false]) {
    const storage = createMemoryStorage();
    const owner = {
      id: "scratchpad",
      kind: "scratchpad",
      data: { documentId: SCRATCHPAD_ID },
      updatedAt: 1,
    };
    if (ownerFirst) (await storage.storyRecords.save(owner))._unsafeUnwrap();
    else (await storage.documents.save(prose("Partial")))._unsafeUnwrap();
    expect((await loadScratchpad(storage)).isErr()).toBe(true);
    if (ownerFirst)
      (await storage.documents.save(prose("Partial")))._unsafeUnwrap();
    else (await storage.storyRecords.save(owner))._unsafeUnwrap();
    expect((await loadScratchpad(storage))._unsafeUnwrap()).toEqual(
      prose("Partial"),
    );
    expect(storyFromRecords([owner, { ...owner, id: "other" }]).isErr()).toBe(
      true,
    );
    // A late owner must never claim unrelated prose.
    const { purpose: _, ...unrelated } = prose("Keep unrelated");
    (await storage.documents.save(unrelated))._unsafeUnwrap();
    expect((await loadScratchpad(storage)).isErr()).toBe(true);
    expect(
      (await storage.documents.load(SCRATCHPAD_ID))._unsafeUnwrap(),
    ).toEqual(unrelated);
  }
});

test("generic opens, holds, renames and stale Scratchpad holds refuse; failed saves keep local writing", async () => {
  const storage = createMemoryStorage();
  const workspace = workspaceFor(storage);
  (await addScratchpadDocument(storage, prose("Private")))._unsafeUnwrap();
  (await workspace.refreshDocuments())._unsafeUnwrap();
  expect(workspace.documents.get()).toEqual([]);
  const held = workspace.holdScratchpad();
  const session = (await held.session)._unsafeUnwrap();
  expect((await workspace.commands.openDocument(SCRATCHPAD_ID)).isErr()).toBe(
    true,
  );
  expect((await workspace.hold(SCRATCHPAD_ID).session).isErr()).toBe(true);
  expect(
    (await workspace.commands.renameDocument(SCRATCHPAD_ID, "Oops")).isErr(),
  ).toBe(true);
  (await storage.storyRecords.delete("scratchpad"))._unsafeUnwrap();
  const stale = workspace.holdScratchpad();
  expect((await stale.session)._unsafeUnwrapErr().kind).toBe(
    "ownership_conflict",
  );
  stale.release();
  session.editor.tf.select({ path: [0, 0], offset: 0 });
  session.editor.tf.insertText("Uncommitted idea");
  expect((await session.flush()).kind).toBe("failed");
  expect(workspace.hasUnsavedChanges()).toBe(true);
  expect((await storage.documents.load(SCRATCHPAD_ID))._unsafeUnwrap()).toEqual(
    prose("Private"),
  );
  (
    await storage.storyRecords.save({
      id: "scratchpad",
      kind: "scratchpad",
      data: { documentId: SCRATCHPAD_ID },
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  expect((await session.flush()).kind).toBe("saved");
  held.release();
});

test("reserved prose stays outside manuscript and scene agent packets despite stale links", async () => {
  const storage = createMemoryStorage();
  const story = applyStoryCommand(newStory(""), {
    type: "addScene",
    id: "s",
    title: "Scene",
    summary: "",
  })._unsafeUnwrap().story;
  expect(
    applyStoryCommand(story, {
      type: "setSceneDocument",
      id: "s",
      documentId: SCRATCHPAD_ID,
    }).isErr(),
  ).toBe(true);
  story.actors.push({ id: "a", name: "A", kind: "person", notes: "" });
  expect(
    applyStoryCommand(story, {
      type: "setArticleDocument",
      ref: { kind: "actor", id: "a" },
      documentId: SCRATCHPAD_ID,
    }).isErr(),
  ).toBe(true);
  (await saveStory(storage, story))._unsafeUnwrap();
  expect(
    (
      await addArticleDocument(
        storage,
        { kind: "actor", id: "a" },
        prose("Hidden"),
      )
    ).isErr(),
  ).toBe(true);
  expect((await addSceneWithDocument(storage, prose("Hidden"))).isErr()).toBe(
    true,
  );
  const scene = story.scenes[0];
  if (scene) scene.documentId = SCRATCHPAD_ID;
  (await saveStory(storage, story))._unsafeUnwrap();
  (
    await storage.documents.save(prose("SECRET UNPROCESSED IDEA"))
  )._unsafeUnwrap();
  expect(
    manuscriptView(story, { position: () => undefined }).scenes.has(
      SCRATCHPAD_ID,
    ),
  ).toBe(false);
  expect(
    JSON.stringify(
      (
        await buildContextPacket(storage, { kind: "scene", scene: "s" })
      )._unsafeUnwrap(),
    ),
  ).not.toContain("SECRET UNPROCESSED IDEA");
});

test("legacy context never resurrects the reserved entry before migration, after migration or in invalid-bible fallback", async () => {
  const storage = createMemoryStorage();
  const world = createWorldStore(storage, {
    renameDocument: directRenameDocument(storage),
  });
  const timeline = createTimelineStore(storage, world);
  (await storage.documents.save(prose("PRIVATE LEGACY IDEA")))._unsafeUnwrap();
  expect(
    (
      await world.execute({
        name: "attachEntry",
        payload: { documentId: SCRATCHPAD_ID, kind: "person" },
      })
    ).isErr(),
  ).toBe(true);
  const ordinary = { ...prose("Normal scene"), id: "normal" };
  delete ordinary.purpose;
  (await storage.documents.save(ordinary))._unsafeUnwrap();
  (
    await world.execute({
      name: "attachEntry",
      payload: { documentId: "normal", kind: "person" },
    })
  )._unsafeUnwrap();
  const facts = (await storage.worldEntries.load("normal"))._unsafeUnwrap()
    .facts;
  (
    await storage.worldEntries.save({
      documentId: SCRATCHPAD_ID,
      facts,
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  expect(
    (await world.facts())
      ._unsafeUnwrap()
      .some((e) => e.documentId === SCRATCHPAD_ID),
  ).toBe(true);
  const gather = async () =>
    (
      await gatherWorldContext(world, timeline, "normal", storage)
    )._unsafeUnwrap();
  expect((await gather()).entries).toEqual([]);
  (await prepareWiki(storage))._unsafeUnwrap();
  expect(
    (await loadStory(storage))
      ._unsafeUnwrap()
      .actors.some((a) => a.documentId === SCRATCHPAD_ID),
  ).toBe(false);
  expect((await gather()).entries).toEqual([]);
  (
    await storage.storyRecords.save({
      id: "unknown",
      kind: "future",
      data: {},
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  expect(
    (await gatherWorldContext(world, timeline, "normal", storage)).isErr(),
  ).toBe(true);
});

test("request builder refuses the Scratchpad even without storage", () => {
  const result = buildContext({
    documentId: SCRATCHPAD_ID,
  } as BuildContextInput);
  expect(result._unsafeUnwrapErr()).toEqual({
    kind: "private_document",
    documentId: SCRATCHPAD_ID,
  });
});

test("legacy and split saved tabs and document routes point only to the Scratchpad sheet", () => {
  for (const saved of [
    { open: [SCRATCHPAD_ID], active: SCRATCHPAD_ID },
    {
      activePaneId: "p1",
      panes: [
        { id: "p1", size: 1, open: [SCRATCHPAD_ID], active: SCRATCHPAD_ID },
        {
          id: "p2",
          size: 1,
          open: [SCRATCHPAD_ID],
          active: SCRATCHPAD_ID,
          preview: SCRATCHPAD_ID,
        },
      ],
    },
  ]) {
    const tabs = loadTabs(
      { getItem: () => JSON.stringify(saved), setItem: () => {} },
      "w",
    );
    expect(
      tabs.panes.every(
        (p) =>
          p.open.includes(SCRATCHPAD_TAB) && !p.open.includes(SCRATCHPAD_ID),
      ),
    ).toBe(true);
  }
  expect(tabOfPath(`/doc/${encodeURIComponent(SCRATCHPAD_ID)}`)).toBe(
    SCRATCHPAD_TAB,
  );
  expect(tabRoute(SCRATCHPAD_ID)).toEqual({ to: "/scratchpad" });
});

test("history restores the Scratchpad owner, purpose and content together, here and in a backup", async () => {
  const storage = await freshWorld();
  const empty = await versionsOf(storage).now();
  (await addScratchpadDocument(storage, prose("First idea")))._unsafeUnwrap();
  const first = await versionsOf(storage).now();
  (await storage.documents.save(prose("Later idea")))._unsafeUnwrap();
  for (const world of [storage, await fromBackup(storage)]) {
    const versions = versionsOf(world);
    const pad = async () => (await loadScratchpad(world))._unsafeUnwrap();
    expect(await pad()).toEqual(prose("Later idea"));
    await versions.restore(first);
    expect((await pad())?.content).toEqual(prose("First idea").content);
    expect((await pad())?.purpose).toBe("world-scratchpad");
    // A version from before it has neither its owner nor its text.
    await versions.open(await versions.start("Before", empty));
    expect(await pad()).toBeNull();
    expect((await world.documents.list())._unsafeUnwrap()).toEqual([]);
    world.close();
  }
});

test("a failed first load preserves the first editor and can retry without reloading the world", async () => {
  const base = createMemoryStorage();
  let blocked = false;
  const storage: StorageAdapter = {
    ...base,
    close: () => {},
    documents: {
      ...base.documents,
      load: (id) => (blocked ? errAsync(fail) : base.documents.load(id)),
    },
  };
  const workspace = workspaceFor(storage);
  const pad = createScratchpad(createBible(storage), workspace);
  await pad.open();
  const editor = pad.state.get().editor;
  if (!editor) throw new Error("missing editor");
  editor.tf.select({ path: [0, 0], offset: 0 });
  blocked = true;
  editor.tf.insertText("First idea");
  await workspace.flushAll();
  expect(pad.state.get().session).toBeNull();
  expect(workspace.hasUnsavedChanges()).toBe(true);
  editor.tf.insertText(" and more typing");
  blocked = false;
  await workspace.flushAll();
  expect(pad.state.get().session?.editor === editor).toBe(true);
  expect(workspace.hasUnsavedChanges()).toBe(false);
  expect(
    JSON.stringify((await loadScratchpad(base))._unsafeUnwrap()?.content),
  ).toContain("and more typing");
});

test("failed ownership reads never seed a replacement Scratchpad", async () => {
  const base = createMemoryStorage();
  const storage: StorageAdapter = {
    ...base,
    storyRecords: { ...base.storyRecords, list: () => errAsync(fail) },
  };
  const workspace = workspaceFor(storage);
  const pad = createScratchpad(createBible(storage), workspace);
  await pad.open();
  expect(pad.state.get().editor).toBeNull();
  expect(pad.state.get().problem).not.toBeNull();
  await workspace.flushAll();
  expect((await base.documents.list())._unsafeUnwrap()).toEqual([]);
});

test("bookkeeping refuses a captured Scratchpad before loading a model or reading the bible", async () => {
  const { runBookkeeping, captureProseSnapshot } = await import(
    "~/agent/bookkeeping"
  );
  const { createDocumentEditor } = await import("~/editor/document-editor");
  const editor = createDocumentEditor([
    { type: "p", id: "p", children: [{ text: "Keep private" }] },
  ]);
  let reads = 0;
  const storage = createMemoryStorage();
  const guarded: StorageAdapter = {
    ...storage,
    storyRecords: {
      ...storage.storyRecords,
      list: () => {
        reads++;
        return storage.storyRecords.list();
      },
    },
  };
  const result = await runBookkeeping({
    storage: guarded,
    snapshot: captureProseSnapshot({ documentId: SCRATCHPAD_ID, editor }),
    fallbackTitle: "Private",
    profile: {
      name: "test",
      kind: "llamacpp",
      baseUrl: "http://unused.test",
      model: "unused",
      sampler: {},
    },
  });
  expect(result._unsafeUnwrapErr().kind).toBe("private_document");
  expect(reads).toBe(0);
});

test("whitespace is an edit, while focusing a blank Scratchpad creates nothing", async () => {
  const storage = createMemoryStorage();
  const workspace = workspaceFor(storage);
  const pad = createScratchpad(createBible(storage), workspace);
  await pad.open();
  const editor = pad.state.get().editor;
  if (!editor) throw new Error("missing editor");
  editor.tf.select({ path: [0, 0], offset: 0 });
  await workspace.flushAll();
  expect((await loadScratchpad(storage))._unsafeUnwrap()).toBeNull();
  editor.tf.insertText(" ");
  expect(workspace.hasUnsavedChanges()).toBe(true);
  await workspace.flushAll();
  expect((await loadScratchpad(storage))._unsafeUnwrap()).not.toBeNull();
  expect(workspace.hasUnsavedChanges()).toBe(false);
});

test("a stale generation request cannot be prepared, resent or regenerated on a held Scratchpad", async () => {
  const { createGenerator } = await import("~/generate/generator");
  const { createRequestStore } = await import("~/context/requests");
  const storage = createMemoryStorage();
  (await addScratchpadDocument(storage, prose("Keep private")))._unsafeUnwrap();
  const workspace = workspaceFor(storage);
  const hold = workspace.holdScratchpad();
  const session = (await hold.session)._unsafeUnwrap();
  let gathered = false;
  const generator = createGenerator({
    session,
    storage,
    requests: createRequestStore(storage),
    profile: () => undefined,
    gather: () => {
      gathered = true;
      return okAsync({ entries: [], position: { kind: "none" as const } });
    },
  });
  expect(
    (
      await generator.prepare({
        after: null,
        profile: "unused",
        layout: "chat",
        budget: { limit: 10000 },
        instruction: null,
        pins: [],
      })
    )._unsafeUnwrapErr().kind,
  ).toBe("private_document");
  expect(
    (await generator.send("old-private-request"))._unsafeUnwrapErr().kind,
  ).toBe("private_document");
  expect(
    (await generator.regenerate("old-private-segment"))._unsafeUnwrapErr().kind,
  ).toBe("private_document");
  expect(gathered).toBe(false);
  hold.release();
});

test("a Scratchpad purpose on an ordinary ID cannot enter a backup, sync record or new scene", async () => {
  const storage = createMemoryStorage();
  const document = { ...prose("Private writing"), id: "doc-arrival" };
  const before = (await storage.dump())._unsafeUnwrap();
  const { treeRecords: _, ...older } = before;
  const file = {
    format: "demiurge-world",
    version: 4,
    records: { ...older, snapshots: [], documents: [document] },
  };
  expect(
    (await importWorld(storage, JSON.stringify(file)))._unsafeUnwrapErr(),
  ).toMatchObject({
    kind: "invalid_world_file",
    path: "records.documents[0].purpose",
  });
  expect(checkStoredRecord("documents", document).isErr()).toBe(true);
  expect((await addSceneWithDocument(storage, document)).isErr()).toBe(true);
  expect((await storage.dump())._unsafeUnwrap()).toEqual(before);
});

test("a second key cannot bypass the singleton owner checks on sync or restore", () => {
  const owner = {
    id: "other",
    kind: "scratchpad",
    data: { documentId: SCRATCHPAD_ID },
    updatedAt: 1,
  };
  expect(checkStoredRecord("storyRecords", owner).isErr()).toBe(true);
  expect(storyFromRecords([owner]).isErr()).toBe(true);
  expect(
    checkStoredRecord("storyRecords", {
      ...owner,
      id: "scratchpad",
      kind: "actor",
    }).isErr(),
  ).toBe(true);
});

test("one backup preserves ordinary, Scratchpad and Trash moments", async () => {
  const source = await freshWorld();
  const { executeStoryCommand: execute } = await import("./store");
  const versions = versionsOf(source);
  const before = await versions.now();
  (await addScratchpadDocument(source, prose("First idea")))._unsafeUnwrap();
  const after = await versions.now();
  for (const command of [
    { type: "addActor", id: "mara", kind: "person", name: "Mara", notes: "" },
    { type: "removeActor", id: "mara" },
  ] as const)
    (await execute(source, command))._unsafeUnwrap();
  const copy = await fromBackup(source);
  const at = async (moment: typeof before) => {
    const state = (await copy.history.worldAt(moment))._unsafeUnwrap();
    if (!state) throw new Error("the moment is missing");
    return state;
  };
  const latest = await at(await versions.now());
  expect(
    latest.storyRecords.find((r) => r.id === "trash/actor/mara")?.data,
  ).toEqual({ kind: "actor", id: "mara" });
  expect(latest.documents).toEqual([prose("First idea")]);
  expect((await at(before)).documents).toEqual([]);
  expect((await at(after)).documents).toEqual([prose("First idea")]);
  source.close();
  copy.close();
});
