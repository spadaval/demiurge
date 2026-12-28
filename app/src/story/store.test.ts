import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, ResultAsync } from "neverthrow";
import { validateDocument } from "../content/schema";
import { openIndexedDbStorage } from "../storage/indexeddb";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter, StoredDocument } from "../storage/types";
import { applyStoryCommand, type StoryCommand } from "./commands";
import { lighthouse as fixture } from "./fixtures/lighthouse";
import documentsFile from "./fixtures/lighthouse.documents.json";
import {
  addArticleDocument,
  addSceneWithDocument,
  executeStoryCommand,
  loadStory,
  STORY_RECORD_KINDS,
  saveStory,
  sceneDocuments,
  storyFromRecords,
  storyRecordId,
  storyToRecords,
} from "./store";
import { newStory, parseStory, type Story, serializeStory } from "./story";
import { activeStory } from "./trash";

const documents: StoredDocument[] = documentsFile;

async function value<T, E>(result: ResultAsync<T, E>): Promise<T> {
  return (await result)._unsafeUnwrap();
}

/** Equal as story files: the same records, whatever order unordered lists are in. */
const sameStory = (a: Story, b: Story) =>
  expect(serializeStory(a)).toBe(serializeStory(b));

function run(story: Story, ...commands: StoryCommand[]): Story {
  return commands.reduce(
    (current, command) =>
      applyStoryCommand(current, command)._unsafeUnwrap().story,
    story,
  );
}

describe("the lighthouse fixture", () => {
  test("fills every list of the story and its timeline", () => {
    const { timeline, ...rest } = fixture;
    const empty = [
      ...Object.entries(rest),
      ...Object.entries(timeline).map(([key, v]) => [`timeline.${key}`, v]),
    ].filter(([, v]) => Array.isArray(v) && v.length === 0);
    // Older builds refuse these, as they do an era: see below.
    expect(empty).toEqual([
      ["beats", []],
      ["rules", []],
    ]);
    expect(fixture.premise).not.toBe("");
  });

  test("has a record of every kind", () => {
    const kinds = new Set(
      storyToRecords(fixture)
        ._unsafeUnwrap()
        .map((record) => record.kind),
    );
    // The trials open its world in older builds, which stop at eras,
    // beats and rules. All have tests of their own.
    expect([...kinds, "eraConfig", "beat", "rule"].sort()).toEqual(
      [...STORY_RECORD_KINDS].sort(),
    );
  });

  test("links every scene to a valid Plate document", () => {
    for (const document of documents) {
      expect(validateDocument(document.content).isOk()).toBe(true);
    }
    expect(fixture.scenes.map((scene) => scene.documentId)).toEqual(
      documents.map((document) => document.id),
    );
  });
});

const adapters: [string, () => Promise<StorageAdapter>][] = [
  ["memory", async () => createMemoryStorage()],
  [
    "IndexedDB",
    async () => {
      // One factory per test, kept so the test can reopen the same database.
      const factory = new IDBFactory();
      const open = async () =>
        (
          await openIndexedDbStorage({ name: "story", factory })
        )._unsafeUnwrap();
      const storage = await open();
      return { ...storage, reopen: open } as StorageAdapter;
    },
  ],
];

/** The same store after a reload: reopened from disk where there is one. */
async function reloaded(storage: StorageAdapter): Promise<StorageAdapter> {
  const reopen = (storage as { reopen?: () => Promise<StorageAdapter> }).reopen;
  if (reopen === undefined) return storage;
  storage.close();
  return reopen();
}

describe.each(adapters)("story store on %s", (_, open) => {
  test("the fixture saves, reloads and links to its scene documents", async () => {
    const storage = await open();
    for (const document of documents) {
      await value(storage.documents.save(document));
    }
    const saved = await value(saveStory(storage, fixture, 1000));
    expect(saved.deleted).toEqual([]);
    expect(saved.saved).toHaveLength(
      storyToRecords(fixture)._unsafeUnwrap().length,
    );

    const again = await reloaded(storage);
    const loaded = await value(loadStory(again));
    sameStory(loaded, fixture);
    expect(loaded.scenes).toEqual(fixture.scenes);

    const linked = await value(sceneDocuments(again, loaded));
    expect(linked.shared).toEqual([]);
    expect(
      linked.scenes.map((prose) =>
        prose.kind === "linked" ? prose.document : prose.kind,
      ),
    ).toEqual(documents);
    again.close();
  });

  test("records have string keys built from the item and the save time", async () => {
    const storage = await open();
    await value(saveStory(storage, fixture, 1000));
    const records = await value(storage.storyRecords.list());
    for (const record of records) {
      expect(record.updatedAt).toBe(1000);
      expect(
        record.id === record.kind || record.id.startsWith(`${record.kind}/`),
      ).toBe(true);
    }
    const ids = records.map((record) => record.id);
    expect(ids).toContain("actor/mara");
    expect(ids).toContain("cause/storm/wreck");
    expect(ids).toContain("participant/wreck/actor/ivo");
    expect(ids).toContain(
      "deliberateGap/drive_without_origin/drive/sell-light",
    );
    expect(ids).toContain("deliberateGap/no_reader_question");
    expect(ids).toContain("position/wreck/log");
    expect(ids).toContain("placement/confession");
    expect(ids).toContain("follow/mara");
    expect(ids).toContain("sceneOrder");
    storage.close();
  });

  test("saving writes only what changed", async () => {
    const storage = await open();
    await value(saveStory(storage, fixture, 1000));
    expect(await value(saveStory(storage, fixture, 2000))).toEqual({
      saved: [],
      deleted: [],
      changes: [],
    });

    const renamed = run(fixture, {
      type: "updateScene",
      id: "arrival",
      title: "Landfall",
    });
    const before = await value(storage.storyRecords.load("scene/arrival"));
    const savedRenamed = await value(saveStory(storage, renamed, 3000));
    const record = await value(storage.storyRecords.load("scene/arrival"));
    expect(savedRenamed).toEqual({
      saved: ["scene/arrival"],
      deleted: [],
      changes: [
        {
          id: "scene/arrival",
          kind: "scene",
          before: before.data,
          after: record.data,
        },
      ],
    });
    expect(record.data).toMatchObject({ title: "Landfall" });
    expect(record.updatedAt).toBe(3000);
    expect(
      (await value(storage.storyRecords.load("actor/mara"))).updatedAt,
    ).toBe(1000);

    const confession = renamed.scenes.find((s) => s.id === "confession");
    const moved = run(renamed, {
      type: "moveScene",
      id: "confession",
      index: 0,
      // Its own chapter, which it holds alone: only the order changes.
      bookId: null,
      chapterId: confession?.chapterId ?? null,
    });
    expect(await value(saveStory(storage, moved, 4000))).toMatchObject({
      saved: ["sceneOrder"],
      deleted: [],
    });
    expect(
      (await value(loadStory(storage))).scenes.map((scene) => scene.id),
    ).toEqual(["confession", "arrival", "storm-night"]);
    storage.close();
  });

  test("removing items retains their canonical records and telling order", async () => {
    const storage = await open();
    await value(saveStory(storage, fixture, 1000));
    const change = await value(
      executeStoryCommand(
        storage,
        { type: "removeScene", id: "confession" },
        2000,
      ),
    );
    const loaded = await value(loadStory(storage));
    sameStory(loaded, change.story);
    const ids = (await value(storage.storyRecords.list())).map((r) => r.id);
    expect(ids).toContain("scene/confession");
    expect(change.changes.map((c) => c.kind)).toEqual(["trash"]);
    expect(loaded.scenes).toEqual(fixture.scenes);
    expect(activeStory(loaded).scenes.map((s) => s.id)).toEqual([
      "arrival",
      "storm-night",
    ]);
    expect(ids).toContain("knowledge/mara-knows");
    storage.close();
  });

  test("a command that is refused writes nothing", async () => {
    const storage = await open();
    await value(saveStory(storage, fixture, 1000));
    const refused = await executeStoryCommand(
      storage,
      { type: "setSceneDocument", id: "arrival", documentId: "doc-confession" },
      2000,
    );
    expect(refused._unsafeUnwrapErr()).toMatchObject({ kind: "duplicate_id" });
    const records = await value(storage.storyRecords.list());
    expect(records.every((record) => record.updatedAt === 1000)).toBe(true);
    storage.close();
  });

  test("a story whose items would share a record is refused whole", async () => {
    const storage = await open();
    await value(saveStory(storage, newStory("first"), 1000));
    const twice: Story = {
      ...fixture,
      actors: [
        ...fixture.actors,
        { id: "mara", name: "Twin", kind: "person", notes: "" },
      ],
    };
    expect(
      (await saveStory(storage, twice, 2000))._unsafeUnwrapErr(),
    ).toMatchObject({
      kind: "invalid_story",
      message: "two items would be stored as actor/mara",
    });
    expect((await value(loadStory(storage))).premise).toBe("first");
    storage.close();
  });

  test("an empty store holds an empty story", async () => {
    const storage = await open();
    sameStory(await value(loadStory(storage)), newStory(""));
    storage.close();
  });

  test("scene documents report unlinked, missing and shared prose", async () => {
    const storage = await open();
    const [first] = documents;
    if (first === undefined) throw new Error("expected a document");
    await value(storage.documents.save(first));
    const story = run(
      newStory(""),
      { type: "addScene", id: "a", title: "A", summary: "" },
      { type: "addScene", id: "b", title: "B", summary: "" },
      { type: "addScene", id: "c", title: "C", summary: "" },
      { type: "setSceneDocument", id: "a", documentId: first.id },
      { type: "setSceneDocument", id: "b", documentId: "gone" },
    );
    // Stored data can still hold what the commands refuse.
    const shared: Story = {
      ...story,
      scenes: [
        ...story.scenes,
        { ...story.scenes[0], id: "d", title: "D" } as Story["scenes"][number],
      ],
    };
    const linked = await value(sceneDocuments(storage, shared));
    expect(linked.scenes.map((prose) => [prose.scene.id, prose.kind])).toEqual([
      ["a", "linked"],
      ["b", "missing"],
      ["c", "unlinked"],
      ["d", "linked"],
    ]);
    expect(linked.scenes[1]).toMatchObject({ documentId: "gone" });
    expect(linked.shared).toEqual([
      { documentId: first.id, scenes: ["a", "d"] },
    ]);
    storage.close();
  });
});

describe("story records", () => {
  test("IDs encode their parts, so a slash in an ID can't collide", () => {
    const story = run(
      newStory(""),
      { type: "addEvent", id: "a/b", label: "", summary: "" },
      { type: "addEvent", id: "c", label: "", summary: "" },
      { type: "addEvent", id: "a", label: "", summary: "" },
      { type: "addEvent", id: "b/c", label: "", summary: "" },
      { type: "addCause", cause: "a/b", effect: "c" },
      { type: "addCause", cause: "a", effect: "b/c" },
    );
    const ids = storyToRecords(story)
      ._unsafeUnwrap()
      .filter((record) => record.kind === "cause")
      .map((record) => record.id);
    expect(ids).toEqual(["cause/a%2Fb/c", "cause/a/b%2Fc"]);
    expect(storyRecordId("event", "a/b")).toBe("event/a%2Fb");
  });

  test("scenes the order doesn't name come last, by ID", () => {
    const records = storyToRecords(fixture)
      ._unsafeUnwrap()
      .map((record) =>
        record.kind === "sceneOrder"
          ? { ...record, data: ["storm-night", "gone", "storm-night"] }
          : record,
      );
    expect(
      storyFromRecords(records)
        ._unsafeUnwrap()
        .scenes.map((scene) => scene.id),
    ).toEqual(["storm-night", "arrival", "confession"]);
  });

  test("records without the story or timeline record still load", () => {
    const records = storyToRecords(fixture)
      ._unsafeUnwrap()
      .filter(
        (record) => record.kind !== "story" && record.kind !== "timeline",
      );
    const story = storyFromRecords(records)._unsafeUnwrap();
    expect(story.premise).toBe("");
    expect(story.timeline.worldUnit).toBe("year");
    expect(story.actors).toHaveLength(fixture.actors.length);
  });

  test("a record of an unknown kind or the wrong shape fails the load", () => {
    const records = storyToRecords(fixture)._unsafeUnwrap();
    expect(
      storyFromRecords([
        ...records,
        { id: "spell/x", kind: "spell", data: {} },
      ])._unsafeUnwrapErr(),
    ).toEqual({
      kind: "invalid_story",
      message:
        "record spell/x has unsupported kind spell. Reload this tab to update the app. Keep an old-format backup before opening an older world in the updated app.",
    });
    expect(
      storyFromRecords(
        records.map((record) =>
          record.id === "actor/mara"
            ? { ...record, data: { id: "mara", name: 3 } }
            : record,
        ),
      )._unsafeUnwrapErr(),
    ).toMatchObject({ kind: "invalid_story" });
  });
});

describe("scene documents and chapters", () => {
  const base = run(
    newStory(""),
    { type: "addScene", id: "a", title: "A", summary: "" },
    { type: "addScene", id: "b", title: "B", summary: "" },
  );

  test("a scene links to one document, and two scenes never share one", () => {
    const linked = run(base, {
      type: "setSceneDocument",
      id: "a",
      documentId: "doc-a",
    });
    expect(linked.scenes[0]?.documentId).toBe("doc-a");
    expect(
      applyStoryCommand(linked, {
        type: "setSceneDocument",
        id: "b",
        documentId: "doc-a",
      })._unsafeUnwrapErr(),
    ).toMatchObject({
      kind: "duplicate_id",
      message: "document doc-a is already the prose of scene a",
    });
    const unlinked = run(linked, {
      type: "setSceneDocument",
      id: "a",
      documentId: null,
    });
    expect(unlinked.scenes[0]).not.toHaveProperty("documentId");
  });

  test("a scene's book and chapter are set and cleared", () => {
    const grouped = run(base, {
      type: "setSceneChapter",
      id: "a",
      book: "One",
      chapter: "The Lamp",
    });
    expect(grouped.scenes[0]).toMatchObject({
      bookId: grouped.books[0]?.id,
      chapterId: grouped.chapters[0]?.id,
    });
    expect(grouped.books[0]?.title).toBe("One");
    expect(grouped.chapters[0]?.title).toBe("The Lamp");
    const cleared = run(grouped, {
      type: "setSceneChapter",
      id: "a",
      book: null,
      chapter: "Ashore",
    });
    expect(cleared.scenes[0]).not.toHaveProperty("bookId");
    expect(
      cleared.chapters.find((c) => c.id === cleared.scenes[0]?.chapterId)
        ?.title,
    ).toBe("Ashore");
    expect(
      applyStoryCommand(base, {
        type: "setSceneChapter",
        id: "a",
        book: " ",
        chapter: null,
      })._unsafeUnwrapErr(),
    ).toMatchObject({ kind: "invalid_command" });
  });

  test("the story file keeps them, and files without them read the same", () => {
    const grouped = run(
      base,
      { type: "setSceneDocument", id: "a", documentId: "doc-a" },
      { type: "setSceneChapter", id: "a", book: "One", chapter: "Two" },
    );
    const text = serializeStory(grouped);
    expect(text).toContain('"documentId": "doc-a"');
    sameStory(parseStory(text)._unsafeUnwrap(), grouped);
    expect(serializeStory(base)).not.toContain("documentId");
  });
});

describe("addSceneWithDocument", () => {
  const document = (id: string): StoredDocument => ({
    id,
    title: "Untitled",
    content: [{ type: "p", id: `${id}-p`, children: [{ text: "" }] }],
    updatedAt: 5,
  });

  test("stores the document and a scene whose prose it is, at the end", async () => {
    const storage = createMemoryStorage();
    await value(addSceneWithDocument(storage, document("d1"), 5));
    await value(addSceneWithDocument(storage, document("d2"), 6));
    const story = await value(loadStory(storage));
    expect(
      story.scenes.map(({ id, title, documentId }) => [id, title, documentId]),
    ).toEqual([
      ["d1", "Untitled", "d1"],
      ["d2", "Untitled", "d2"],
    ]);
    expect((await value(storage.documents.load("d2"))).title).toBe("Untitled");
  });

  test("continues the last scene's book and chapter", async () => {
    const storage = createMemoryStorage();
    await value(addSceneWithDocument(storage, document("d1"), 5));
    await value(
      executeStoryCommand(storage, {
        type: "setSceneChapter",
        id: "d1",
        book: "Book One",
        chapter: "Chapter I",
      }),
    );
    await value(addSceneWithDocument(storage, document("d2"), 6));
    const [first, added] = (await value(loadStory(storage))).scenes;
    expect([added?.bookId, added?.chapterId]).toEqual([
      first?.bookId,
      first?.chapterId,
    ]);
    expect(added?.bookId).toBeDefined();
    expect(added?.chapterId).toBeDefined();
  });

  test("writes neither the document nor the scene when the batch fails", async () => {
    const storage = createMemoryStorage();
    const failing: StorageAdapter = {
      ...storage,
      batch: () =>
        errAsync({
          kind: "failure",
          operation: "save",
          message: "disk full",
          cause: null,
        }),
    };
    const added = await addSceneWithDocument(failing, document("d1"), 5);
    expect(added._unsafeUnwrapErr().kind).toBe("failure");
    expect((await storage.documents.list())._unsafeUnwrap()).toEqual([]);
    expect(activeStory(await value(loadStory(storage))).scenes).toEqual([]);
  });

  test("refuses a document that is already a scene's prose", async () => {
    const storage = createMemoryStorage();
    await value(addSceneWithDocument(storage, document("d1"), 5));
    const again = await addSceneWithDocument(storage, document("d1"), 6);
    expect(again._unsafeUnwrapErr().kind).toBe("duplicate_id");
    expect((await value(loadStory(storage))).scenes).toHaveLength(1);
  });
});

describe("addArticleDocument", () => {
  const document = (id: string): StoredDocument => ({
    id,
    title: "Saltcombe",
    content: [{ type: "p", id: `${id}-p`, children: [{ text: "Grey" }] }],
    updatedAt: 5,
  });
  const place = { kind: "entity", id: "saltcombe" } as const;
  async function withPlace() {
    const storage = createMemoryStorage();
    await value(
      executeStoryCommand(storage, {
        type: "addEntity",
        id: "saltcombe",
        name: "Saltcombe",
        kind: "place",
        notes: "",
      }),
    );
    return storage;
  }

  test("stores the document and links it as the article's prose", async () => {
    const storage = await withPlace();
    await value(addArticleDocument(storage, place, document("a1"), 6));
    const story = await value(loadStory(storage));
    expect(story.entities[0]?.documentId).toBe("a1");
    expect((await value(storage.documents.load("a1"))).content).toEqual(
      document("a1").content,
    );
  });

  test("writes neither the document nor the link when the batch fails", async () => {
    const storage = await withPlace();
    const failing: StorageAdapter = {
      ...storage,
      batch: () =>
        errAsync({
          kind: "failure",
          operation: "save",
          message: "disk full",
          cause: null,
        }),
    };
    const added = await addArticleDocument(failing, place, document("a1"), 6);
    expect(added._unsafeUnwrapErr().kind).toBe("failure");
    expect((await storage.documents.list())._unsafeUnwrap()).toEqual([]);
    expect((await value(loadStory(storage))).entities[0]?.documentId).toBe(
      undefined,
    );
  });

  test("refuses an article that already links a document, and a missing one", async () => {
    const storage = await withPlace();
    await value(addArticleDocument(storage, place, document("a1"), 6));
    const again = await addArticleDocument(storage, place, document("a2"), 7);
    expect(again._unsafeUnwrapErr().kind).toBe("invalid_command");
    expect((await storage.documents.load("a2")).isErr()).toBe(true);
    const missing = await addArticleDocument(
      storage,
      { kind: "entity", id: "nowhere" },
      document("a3"),
      8,
    );
    expect(missing._unsafeUnwrapErr().kind).toBe("unknown_id");
    expect((await value(loadStory(storage))).entities[0]?.documentId).toBe(
      "a1",
    );
  });

  test("clears the notes it was started from, and keeps them if they changed", async () => {
    for (const [stored, left] of [
      ["Old.", ""],
      ["Newer.", "Newer."],
    ] as const) {
      const storage = await withPlace();
      await value(
        executeStoryCommand(storage, {
          type: "updateEntity",
          id: place.id,
          notes: stored,
        }),
      );
      await value(
        addArticleDocument(storage, place, document("a1"), 6, "Old."),
      );
      expect((await value(loadStory(storage))).entities[0]).toMatchObject({
        documentId: "a1",
        notes: left,
      });
    }
  });
});

describe("removing a scene", () => {
  test("writes no document: prose saved while the removal is held survives", async () => {
    const storage = createMemoryStorage();
    const blank: StoredDocument = {
      id: "d1",
      title: "Untitled",
      content: [{ type: "p", id: "p", children: [{ text: "" }] }],
      updatedAt: 5,
    };
    await value(addSceneWithDocument(storage, blank, 5));
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let removalBatch = false;
    const holding: StorageAdapter = {
      ...storage,
      batch: (writes) => {
        removalBatch = true;
        expect(writes.some((w) => w.kind === "saveDocument")).toBe(false);
        return ResultAsync.fromSafePromise(held).andThen(() =>
          storage.batch(writes),
        );
      },
    };
    const removal = executeStoryCommand(holding, {
      type: "removeScene",
      id: "d1",
    });
    while (!removalBatch) await Bun.sleep(1);
    const prose = [
      { type: "p", id: "p", children: [{ text: "Saved while unlinking" }] },
    ];
    await value(storage.documents.save({ ...blank, content: prose }));
    release();
    await value(removal);
    expect(activeStory(await value(loadStory(storage))).scenes).toEqual([]);
    expect((await value(storage.documents.load("d1"))).content).toEqual(prose);
  });
});
