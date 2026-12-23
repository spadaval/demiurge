import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IDBFactory } from "fake-indexeddb";
import { errAsync } from "neverthrow";
import { exportBundle, importBundle } from "~/history/bundle";
import { draft, Repository } from "~/history/repository";
import { openIndexedDbStorage, openRevisionStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { BatchWrite, JsonValue, StorageAdapter } from "~/storage/types";
import { exportWorld, importWorld } from "~/storage/world-file";
import { SPAWN_TIMEOUT_MS } from "~/test/spawn";
import { applyStoryCommand, type StoryCommand } from "./commands";
import {
  containerPosition,
  containersInOrder,
  migrationId,
} from "./containers";
import { readerOrderQuery } from "./queries";
import {
  addSceneWithDocument,
  executeStoryCommand,
  executeStoryCommands,
  loadStory,
  saveStory,
  storyFromRecords,
  storyToRecords,
} from "./store";
import { newStory, parseStory, type Story, serializeStory } from "./story";
import { executeStoryTool } from "./tools";
import { activeStory } from "./trash";
import { prepareWiki } from "./wiki";

const source = await Bun.file(
  new URL("../storage/fixtures/lighthouse-v3.json", import.meta.url),
).text();
const required = <T>(value: T | undefined): T => {
  if (value === undefined) throw Error("Missing test record");
  return value;
};
const run = (story: Story, ...commands: StoryCommand[]) =>
  commands.reduce(
    (s, c) => applyStoryCommand(s, c)._unsafeUnwrap().story,
    story,
  );
const ids = (story: Story) => story.scenes.map((s) => s.id);
const withoutMembership = (story: Story) =>
  story.scenes.map(({ bookId: _b, chapterId: _c, ...s }) => s);

/** Independent v1 input includes unnamed runs, root chapters and planned rows. */
const scene = (id: string, book?: string, chapter?: string) => ({
  id,
  title: id,
  summary: "",
  actors: [],
  depicts: [],
  pressures: [],
  ...(book === undefined ? {} : { book }),
  ...(chapter === undefined ? {} : { chapter }),
});
const legacy: JsonValue = {
  version: 1,
  timeline: JSON.parse(JSON.stringify(newStory("").timeline)),
  premise: "Runs",
  actors: [],
  drives: [],
  facts: [],
  readerQuestions: [],
  openQuestions: [],
  scenes: [
    scene("a", "Same", "Same"),
    scene("b", "Same", "Same"),
    scene("root"),
    scene("c", "Same", "Same"),
    scene("d", "Same", ""),
    scene("e", "", ""),
    scene("f", undefined, "Ashore"),
  ],
};

test("v1 migration uses every scene, preserves unnamed and unassigned runs, and is idempotent in v2", () => {
  const story = parseStory(JSON.stringify(legacy))._unsafeUnwrap();
  expect(story.version).toBe(2);
  expect(ids(story)).toEqual(["a", "b", "root", "c", "d", "e", "f"]);
  expect(story.books.map((b) => [b.id, b.title])).toEqual([
    [migrationId("book", "a"), "Same"],
    [migrationId("book", "c"), "Same"],
    [migrationId("book", "e"), ""],
  ]);
  expect(story.chapters.map((c) => [c.id, c.title])).toEqual([
    [migrationId("chapter", "a"), "Same"],
    [migrationId("chapter", "c"), "Same"],
    [migrationId("chapter", "d"), ""],
    [migrationId("chapter", "e"), ""],
    [migrationId("chapter", "f"), "Ashore"],
  ]);
  expect(story.scenes[2]?.bookId).toBeUndefined();
  expect(story.scenes[2]?.chapterId).toBeUndefined();
  expect(story.chapters.at(-1)?.bookId).toBeUndefined();
  expect(
    story.scenes.every(
      (s) =>
        !Object.hasOwn(s, "book") &&
        !Object.hasOwn(s, "chapter") &&
        s.documentId === undefined,
    ),
  ).toBe(true);
  expect(parseStory(serializeStory(story))._unsafeUnwrap()).toEqual(story);
  const emptied = {
    ...story,
    scenes: withoutMembership(story),
    books: [],
    chapters: [],
  };
  expect(
    storyFromRecords(storyToRecords(emptied)._unsafeUnwrap())._unsafeUnwrap(),
  ).toEqual(emptied);
  expect(
    parseStory(JSON.stringify({ ...legacy, scenes: [] }))._unsafeUnwrap().books,
  ).toEqual([]);
});

for (const adapter of ["memory", "IndexedDB"]) {
  test(`${adapter}: pure v1 reads, one atomic migration with Wiki preparation, v3 JSON, empty placement and second load`, async () => {
    const factory = new IDBFactory();
    const storage =
      adapter === "memory"
        ? createMemoryStorage()
        : (
            await openIndexedDbStorage({ factory, name: adapter })
          )._unsafeUnwrap();
    (await importWorld(storage, source))._unsafeUnwrap();
    const old = (await storage.dump())._unsafeUnwrap();
    const migrated = (await loadStory(storage))._unsafeUnwrap();
    const disclosure = readerOrderQuery(migrated, "confession")._unsafeUnwrap();
    expect((await loadStory(storage))._unsafeUnwrap()).toEqual(migrated);
    expect((await storage.dump())._unsafeUnwrap()).toEqual(old);
    let batches: (readonly BatchWrite[])[] = [];
    const failing: StorageAdapter = {
      ...storage,
      batch: (writes) => {
        batches.push(writes);
        return errAsync({
          kind: "failure",
          operation: "save",
          message: "atomic write rejected",
          cause: null,
        });
      },
    };
    expect((await prepareWiki(failing, 20)).isErr()).toBe(true);
    expect(batches).toHaveLength(1);
    expect(
      batches[0]?.some(
        (w) => w.kind === "saveStoryRecord" && w.record.id === "story",
      ),
    ).toBe(true);
    expect(
      batches[0]?.some(
        (w) => w.kind === "saveStoryRecord" && w.record.kind === "book",
      ),
    ).toBe(true);
    expect(
      batches[0]?.some(
        (w) => w.kind === "saveStoryRecord" && w.record.kind === "chapter",
      ),
    ).toBe(true);
    expect((await storage.dump())._unsafeUnwrap()).toEqual(old);
    batches = [];
    const tracked: StorageAdapter = {
      ...storage,
      batch: (writes) => {
        batches.push(writes);
        return storage.batch(writes);
      },
    };
    (await prepareWiki(tracked, 21))._unsafeUnwrap();
    expect(batches).toHaveLength(1);
    expect(
      (
        await saveStory(tracked, (await loadStory(tracked))._unsafeUnwrap(), 22)
      )._unsafeUnwrap().changes,
    ).toEqual([]);
    expect(batches).toHaveLength(1);
    for (const command of [
      { type: "addBook", id: "empty", title: "" },
      ...["one", "two", "three"].map((id) => ({
        type: "addChapter",
        id,
        title: "Repeated",
        bookId: "empty",
      })),
      { type: "moveBook", id: "empty", index: 1, order: -1 },
      {
        type: "moveChapter",
        id: "three",
        bookId: "empty",
        index: 1,
        order: -2,
      },
    ] as StoryCommand[])
      (await executeStoryCommand(tracked, command, 23))._unsafeUnwrap();
    const planned = (await loadStory(storage))._unsafeUnwrap();
    expect(ids(planned)).toEqual(ids(migrated));
    expect(readerOrderQuery(planned, "confession")._unsafeUnwrap()).toEqual(
      disclosure,
    );
    expect(
      containerPosition(
        planned,
        required(planned.books.find((b) => b.id === "empty")),
        "book",
      ),
    ).toBe(1);
    expect(planned.chapters.filter((c) => c.bookId === "empty")).toHaveLength(
      3,
    );
    expect(planned.scenes.some((s) => s.bookId === "empty")).toBe(false);
    expect(
      containersInOrder(planned, "chapter", "empty").map((c) => c.id),
    ).toEqual(["three", "one", "two"]);
    const exported = (await exportWorld(storage))._unsafeUnwrap();
    expect(JSON.parse(exported).version).toBe(3);
    const copy =
      adapter === "memory"
        ? createMemoryStorage()
        : (
            await openIndexedDbStorage({ factory, name: `${adapter}-copy` })
          )._unsafeUnwrap();
    (await importWorld(copy, exported))._unsafeUnwrap();
    expect(serializeStory((await loadStory(copy))._unsafeUnwrap())).toBe(
      serializeStory(planned),
    );
    expect(
      containersInOrder(
        (await loadStory(copy))._unsafeUnwrap(),
        "chapter",
        "empty",
      ).map((c) => c.id),
    ).toEqual(["three", "one", "two"]);
    expect((await copy.outlines.list())._unsafeUnwrap()).toEqual([
      ...old.outlines,
    ]);
    expect((await copy.timelines.list())._unsafeUnwrap()).toEqual([
      ...old.timelines,
    ]);
    expect((await copy.documents.list())._unsafeUnwrap()).toEqual([
      ...old.documents,
    ]);
    expect((await loadStory(copy))._unsafeUnwrap()).toEqual(
      (await loadStory(storage))._unsafeUnwrap(),
    );
    if (adapter === "IndexedDB") {
      storage.close();
      const reopened = (
        await openIndexedDbStorage({ factory, name: adapter, create: false })
      )._unsafeUnwrap();
      expect(serializeStory((await loadStory(reopened))._unsafeUnwrap())).toBe(
        serializeStory(planned),
      );
      reopened.close();
    } else storage.close();
    copy.close();
  });
}

test("container moves preserve membership, knowledge and disclosure and refuse splits before writing", async () => {
  const storage = createMemoryStorage();
  (await importWorld(storage, source))._unsafeUnwrap();
  const before = (await loadStory(storage))._unsafeUnwrap();
  const first = before.books[0];
  if (!first) throw Error("Missing fixture book");
  const moved = (
    await executeStoryCommand(
      storage,
      { type: "moveBook", id: first.id, index: 3 },
      30,
    )
  )._unsafeUnwrap();
  expect(ids(moved.story)).toEqual([
    "quiet",
    "storm-night",
    "confession",
    "arrival",
  ]);
  expect(moved.story.knowledge).toEqual(before.knowledge);
  expect(moved.story.memberships).toEqual(before.memberships);
  expect(moved.story.scenes.find((s) => s.id === "arrival")).toEqual(
    before.scenes[0],
  );
  expect(moved.changes.some((c) => c.id === "sceneOrder")).toBe(true);
  (
    await executeStoryCommand(
      storage,
      { type: "moveBook", id: first.id, index: 0 },
      31,
    )
  )._unsafeUnwrap();
  expect(
    readerOrderQuery(
      (await loadStory(storage))._unsafeUnwrap(),
      "confession",
    )._unsafeUnwrap(),
  ).toEqual(readerOrderQuery(before, "confession")._unsafeUnwrap());
  const packed = run(
    newStory(""),
    { type: "addBook", id: "b", title: "B" },
    { type: "addChapter", id: "c", title: "C", bookId: "b" },
    ...["a", "b", "c"].map(
      (id): StoryCommand => ({ type: "addScene", id, title: id, summary: "" }),
    ),
    ...["a", "b", "c"].map(
      (id, index): StoryCommand => ({
        type: "moveScene",
        id,
        index,
        bookId: "b",
        chapterId: "c",
      }),
    ),
    { type: "addScene", id: "outside", title: "Root", summary: "" },
  );
  expect(
    applyStoryCommand(packed, {
      type: "setSceneChapter",
      id: "b",
      book: null,
      chapter: null,
    }).isErr(),
  ).toBe(true);
  expect(
    applyStoryCommand(packed, { type: "moveScene", id: "b", index: 3 }).isErr(),
  ).toBe(true);
  expect(
    applyStoryCommand(packed, {
      type: "moveScene",
      id: "b",
      index: 3,
      bookId: null,
      chapterId: null,
    }).isOk(),
  ).toBe(true);
  expect(
    applyStoryCommand(packed, {
      type: "moveScene",
      id: "b",
      index: 3,
      bookId: null,
    }).isErr(),
  ).toBe(true);
  const destination = run(packed, {
    type: "addBook",
    id: "destination",
    title: "B",
  });
  (await saveStory(storage, destination, 32))._unsafeUnwrap();
  const priorMove = (await storage.dump())._unsafeUnwrap();
  let transaction: readonly BatchWrite[] = [];
  const failedMove: StorageAdapter = {
    ...storage,
    batch: (writes) => {
      transaction = writes;
      return errAsync({
        kind: "failure",
        operation: "save",
        message: "move rejected",
        cause: null,
      });
    },
  };
  expect(
    (
      await executeStoryCommand(
        failedMove,
        { type: "moveChapter", id: "c", bookId: "destination", index: 1 },
        33,
      )
    ).isErr(),
  ).toBe(true);
  expect(
    transaction.some(
      (w) => w.kind === "saveStoryRecord" && w.record.kind === "chapter",
    ),
  ).toBe(true);
  expect(
    transaction.some(
      (w) => w.kind === "saveStoryRecord" && w.record.kind === "scene",
    ),
  ).toBe(true);
  expect(
    transaction.some(
      (w) => w.kind === "saveStoryRecord" && w.record.id === "sceneOrder",
    ),
  ).toBe(true);
  expect((await storage.dump())._unsafeUnwrap()).toEqual(priorMove);
  const chapterMove = run(
    packed,
    { type: "addBook", id: "destination", title: "B" },
    { type: "moveChapter", id: "c", bookId: "destination", index: 1 },
  );
  expect(ids(chapterMove)).toEqual(["outside", "a", "b", "c"]);
  expect(
    chapterMove.scenes
      .slice(1)
      .every((s) => s.bookId === "destination" && s.chapterId === "c"),
  ).toBe(true);
});

test("empty placements respect root chapters and a moved populated parent; nullable metadata clears", () => {
  let story = run(
    newStory(""),
    { type: "addBook", id: "b", title: "B" },
    {
      type: "addChapter",
      id: "end",
      title: "End",
      bookId: "b",
      status: "draft",
      wordTarget: 200,
    },
    { type: "addChapter", id: "root", title: "Root", bookId: null },
  );
  for (const id of ["a", "b", "c", "d", "e", "f"])
    story = run(story, { type: "addScene", id, title: id, summary: "" });
  story = run(
    story,
    { type: "moveScene", id: "a", index: 0, bookId: "b", chapterId: null },
    { type: "moveScene", id: "b", index: 1, bookId: "b", chapterId: null },
    { type: "moveScene", id: "c", index: 2, bookId: null, chapterId: "root" },
    { type: "moveScene", id: "d", index: 3, bookId: null, chapterId: "root" },
    { type: "addBook", id: "empty", title: "" },
  );
  expect(
    applyStoryCommand(story, {
      type: "moveBook",
      id: "empty",
      index: 3,
    }).isErr(),
  ).toBe(true);
  expect(
    applyStoryCommand(story, {
      type: "moveChapter",
      id: "end",
      bookId: "b",
      index: 5,
    }).isErr(),
  ).toBe(true);
  story = run(story, { type: "moveChapter", id: "end", bookId: "b", index: 2 });
  const end = required(story.chapters.find((c) => c.id === "end"));
  expect(containerPosition(story, end, "chapter")).toBe(2);
  story = run(story, { type: "moveBook", id: "b", index: 4 });
  expect(containerPosition(story, end, "chapter")).toBe(6);
  story = run(story, {
    type: "updateChapter",
    id: "end",
    status: null,
    wordTarget: null,
  });
  expect(story.chapters.find((c) => c.id === "end")).not.toHaveProperty(
    "status",
  );
  expect(story.chapters.find((c) => c.id === "end")).not.toHaveProperty(
    "wordTarget",
  );
  expect(story.chapters.find((c) => c.id === "end")?.bookId).toBe("b");
});

test("legacy setSceneChapter reuses adjacent runs, creates distinct remote runs, clears membership, and new prose inherits IDs", async () => {
  let story = run(
    newStory(""),
    ...["a", "b", "c", "d"].map(
      (id): StoryCommand => ({ type: "addScene", id, title: id, summary: "" }),
    ),
  );
  story = run(
    story,
    { type: "setSceneChapter", id: "a", book: "Same", chapter: "Same" },
    { type: "setSceneChapter", id: "b", book: "Same", chapter: "Same" },
    { type: "setSceneChapter", id: "d", book: "Same", chapter: "Same" },
  );
  expect(story.scenes[0]?.bookId).toBe(story.scenes[1]?.bookId);
  expect(story.scenes[0]?.chapterId).toBe(story.scenes[1]?.chapterId);
  expect(story.scenes[3]?.bookId).not.toBe(story.scenes[0]?.bookId);
  story = run(story, {
    type: "setSceneChapter",
    id: "b",
    book: null,
    chapter: null,
  });
  expect(story.scenes[1]?.bookId).toBeUndefined();
  expect(story.scenes[1]?.chapterId).toBeUndefined();
  const storage = createMemoryStorage();
  (await saveStory(storage, story, 1))._unsafeUnwrap();
  (
    await addSceneWithDocument(
      storage,
      { id: "prose", title: "First prose", content: [], updatedAt: 2 },
      2,
    )
  )._unsafeUnwrap();
  const loaded = (await loadStory(storage))._unsafeUnwrap();
  expect(loaded.scenes.at(-1)?.bookId).toBe(story.scenes.at(-1)?.bookId);
  expect(loaded.scenes.at(-1)?.chapterId).toBe(story.scenes.at(-1)?.chapterId);
  expect(loaded.scenes.at(-1)?.documentId).toBe("prose");
});

test("unsupported stored records refuse reads, writer preparation, direct saves and agent edits without rewriting", async () => {
  const storage = createMemoryStorage();
  (await importWorld(storage, source))._unsafeUnwrap();
  const known = (await loadStory(storage))._unsafeUnwrap();
  (
    await storage.storyRecords.save({
      id: "future/x",
      kind: "future",
      data: {},
      updatedAt: 3,
    })
  )._unsafeUnwrap();
  const before = (await storage.dump())._unsafeUnwrap();
  expect((await loadStory(storage))._unsafeUnwrapErr()).toMatchObject({
    kind: "invalid_story",
    message: expect.stringContaining("Reload this tab"),
  });
  expect((await prepareWiki(storage)).isErr()).toBe(true);
  expect((await saveStory(storage, known)).isErr()).toBe(true);
  expect(
    (
      await executeStoryTool(storage, "addBook", { id: "b", title: "B" })
    ).isErr(),
  ).toBe(true);
  expect((await storage.dump())._unsafeUnwrap()).toEqual(before);
});

test("old and new checkpoints and bundles preserve IDs and empty containers without reader writes", async () => {
  const factory = new IDBFactory();
  const storage = (
    await openIndexedDbStorage({ factory, name: "history" })
  )._unsafeUnwrap();
  const revisions = (
    await openRevisionStorage({ factory, name: "history" })
  )._unsafeUnwrap();
  const repo = new Repository(revisions, storage, {
    async flushAll() {},
    hasUnsavedChanges: () => false,
  });
  (await importWorld(storage, source))._unsafeUnwrap();
  const old = (await repo.checkpoint())._unsafeUnwrap();
  (
    await executeStoryCommand(storage, {
      type: "addBook",
      id: "empty",
      title: "Empty",
    })
  )._unsafeUnwrap();
  for (const id of ["one", "two", "three"])
    (
      await executeStoryCommand(storage, {
        type: "addChapter",
        id,
        title: id,
        bookId: "empty",
      })
    )._unsafeUnwrap();
  const expected = serializeStory((await loadStory(storage))._unsafeUnwrap());
  const saved = (await repo.checkpoint())._unsafeUnwrap();
  const bundle = (await exportBundle(revisions, saved))._unsafeUnwrap();
  const returned = (
    await repo.checkout({
      ...saved,
      action: { kind: "restore", oid: draft(old.catalog).head },
    })
  )._unsafeUnwrap();
  const raw = (await storage.storyRecords.load("story"))._unsafeUnwrap().data;
  expect(raw).toMatchObject({ version: 1 });
  (await loadStory(storage))._unsafeUnwrap();
  expect(
    (await storage.storyRecords.load("story"))._unsafeUnwrap().data,
  ).toEqual(raw);
  (
    await repo.checkout({
      ...returned,
      action: { kind: "restore", oid: draft(saved.catalog).head },
    })
  )._unsafeUnwrap();
  expect(serializeStory((await loadStory(storage))._unsafeUnwrap())).toBe(
    expected,
  );
  const imported = (
    await importBundle(
      revisions,
      (await repo.checkpoint())._unsafeUnwrap(),
      bundle,
    )
  )._unsafeUnwrap();
  const added = imported.catalog.drafts.find(
    (d) => d.id !== imported.catalog.active,
  );
  if (!added) throw Error("Missing imported draft");
  const world = (await repo.read(added.head))._unsafeUnwrap();
  (
    await repo.checkout({
      ...imported,
      action: { kind: "switch", id: added.id },
    })
  )._unsafeUnwrap();
  expect(serializeStory((await loadStory(storage))._unsafeUnwrap())).toBe(
    expected,
  );
  expect(serializeStory((await loadStory(storage))._unsafeUnwrap())).toBe(
    expected,
  );
  expect(
    serializeStory(storyFromRecords(world.storyRecords)._unsafeUnwrap()),
  ).toBe(expected);
  storage.close();
  revisions.close();
});

test(
  "CLI and agent register all container commands and persist only v2 IDs",
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "demiurge-containers-"));
    try {
      const path = join(dir, "story.json");
      await Bun.write(path, JSON.stringify(legacy));
      const script = new URL("../../scripts/story.ts", import.meta.url)
        .pathname;
      const query = Bun.spawnSync(["bun", script, path, "reader-order"]);
      expect(query.exitCode).toBe(0);
      expect(JSON.parse(await Bun.file(path).text()).version).toBe(1);
      for (const args of [
        [
          "add-book",
          "empty",
          "Empty",
          "--status",
          "planned",
          "--word-target",
          "500",
        ],
        ["add-chapter", "new", "New", "--book", "empty"],
        ["update-book", "empty", "--title", "Renamed"],
        ["update-chapter", "new", "--notes", "Plan"],
        ["move-book", "empty", "1", "--order", "-1"],
        ["move-chapter", "new", "1", "--book", "empty"],
        ["move-scene", "root", "1", "--book", "none", "--chapter", "none"],
      ]) {
        const result = Bun.spawnSync(["bun", script, path, ...args]);
        expect({
          code: result.exitCode,
          error: result.stderr.toString(),
        }).toEqual({ code: 0, error: "" });
      }
      const original = await Bun.file(path).text();
      const story = parseStory(original)._unsafeUnwrap();
      for (const [kind, line] of [
        ["book", 'book "empty" "Renamed" (empty)'],
        ["chapter", 'chapter "new" "New" (book "empty", empty)'],
      ] as const) {
        const listed = Bun.spawnSync(["bun", script, path, "list", kind]);
        expect(listed.exitCode).toBe(0);
        expect(listed.stdout.toString()).toContain(line);
      }
      expect(await Bun.file(path).text()).toBe(original);
      expect(story.version).toBe(2);
      expect(story.books.find((b) => b.id === "empty")?.title).toBe("Renamed");
      expect(story.chapters.find((c) => c.id === "new")?.notes).toBe("Plan");
      const storage = createMemoryStorage();
      (await saveStory(storage, story))._unsafeUnwrap();
      for (const [name, args] of [
        ["addBook", { id: "agent-book", title: "Agent" }],
        [
          "addChapter",
          { id: "agent-chapter", title: "Agent", bookId: "agent-book" },
        ],
        ["updateBook", { id: "agent-book", synopsis: "Plan" }],
        [
          "updateChapter",
          { id: "agent-chapter", wordTarget: 100, status: "planned" },
        ],
        ["moveBook", { id: "agent-book", index: 0 }],
        [
          "moveChapter",
          { id: "agent-chapter", index: 0, bookId: "agent-book" },
        ],
        [
          "updateChapter",
          { id: "agent-chapter", wordTarget: null, status: null },
        ],
      ] as const)
        expect(
          (await executeStoryTool(storage, name, args))._unsafeUnwrap().ok,
        ).toBe(true);
      const saved = (await loadStory(storage))._unsafeUnwrap();
      expect(
        saved.chapters.find((c) => c.id === "agent-chapter"),
      ).not.toHaveProperty("wordTarget");
      expect(
        saved.scenes.every(
          (s) => !Object.hasOwn(s, "book") && !Object.hasOwn(s, "chapter"),
        ),
      ).toBe(true);
      expect(withoutMembership(saved)).toEqual(withoutMembership(story));
      const beforeList = (await storage.dump())._unsafeUnwrap();
      const result = (
        await executeStoryTool(storage, "list", {})
      )._unsafeUnwrap();
      if (!result.ok || result.kind !== "query") throw Error("List failed");
      const lines = result.lines.map((line) => line.trim());
      expect(lines).toContain('book "agent-book" "Agent" (empty)');
      expect(lines).toContain(
        'chapter "agent-chapter" "Agent" (book "agent-book", empty)',
      );
      for (const id of ["a", "c"]) {
        expect(lines).toContain(
          `book "${migrationId("book", id)}" "Same" (starts at scene:${id})`,
        );
      }
      expect(lines).toContain(
        `chapter "${migrationId("chapter", "f")}" "Ashore" (root, starts at scene:f)`,
      );
      expect((await storage.dump())._unsafeUnwrap()).toEqual(beforeList);
    } finally {
      await rm(dir, { force: true, recursive: true });
    }
  },
  SPAWN_TIMEOUT_MS,
);

test("v2 retains missing parents and rejects invalid metadata or mixed version records without erasing data", () => {
  const story = run(newStory(""), {
    type: "addScene",
    id: "a",
    title: "A",
    summary: "",
  });
  const partial = {
    ...story,
    scenes: story.scenes.map((s) => ({
      ...s,
      bookId: "late-book",
      chapterId: "late-chapter",
    })),
  };
  expect(
    parseStory(serializeStory(partial))._unsafeUnwrap().scenes[0],
  ).toMatchObject({ bookId: "late-book", chapterId: "late-chapter" });
  const withBook = run(story, { type: "addBook", id: "b", title: "B" });
  for (const patch of [
    { wordTarget: -1 },
    { wordTarget: 1.5 },
    { status: 2 },
    { order: "bad" },
    { unknown: "field" },
  ]) {
    const raw = JSON.parse(serializeStory(withBook));
    Object.assign(raw.books[0], patch);
    expect(parseStory(JSON.stringify(raw)).isErr()).toBe(true);
  }
  const records = storyToRecords(withBook)._unsafeUnwrap();
  expect(
    storyFromRecords(
      records.map((r) =>
        r.id === "story" ? { ...r, data: { version: 1, premise: "" } } : r,
      ),
    ).isErr(),
  ).toBe(true);
  expect(
    storyToRecords({
      ...story,
      scenes: story.scenes.map((s) => ({ ...s, book: "legacy title" })),
    }).isErr(),
  ).toBe(true);
});

test("empty books and chapters stay before their direct sibling when its first scene changes", () => {
  let story = run(
    newStory(""),
    { type: "addBook", id: "book", title: "A" },
    { type: "addChapter", id: "populated", title: "A", bookId: "book" },
  );
  for (const id of ["a", "b", "outside"])
    story = run(story, { type: "addScene", id, title: id, summary: "" });
  for (const [index, id] of ["a", "b"].entries())
    story = run(story, {
      type: "moveScene",
      id,
      index,
      bookId: "book",
      chapterId: "populated",
    });
  story = run(
    story,
    { type: "addBook", id: "prologue", title: "Prologue" },
    { type: "addChapter", id: "empty", title: "Empty", bookId: "book" },
    { type: "moveBook", id: "prologue", index: 0 },
    { type: "moveChapter", id: "empty", bookId: "book", index: 0 },
    { type: "moveScene", id: "b", index: 0 },
  );
  expect(ids(story)).toEqual(["b", "a", "outside"]);
  expect(
    containerPosition(
      story,
      required(story.books.find((b) => b.id === "prologue")),
      "book",
    ),
  ).toBe(0);
  expect(
    containerPosition(
      story,
      required(story.chapters.find((c) => c.id === "empty")),
      "chapter",
    ),
  ).toBe(0);
  const reloaded = parseStory(serializeStory(story))._unsafeUnwrap();
  expect(containersInOrder(reloaded, "book").map((b) => b.id)).toEqual([
    "prologue",
    "book",
  ]);
  expect(
    containersInOrder(reloaded, "chapter", "book").map((c) => c.id),
  ).toEqual(["empty", "populated"]);
  expect(
    containerPosition(
      reloaded,
      required(reloaded.books.find((b) => b.id === "prologue")),
      "book",
    ),
  ).toBe(0);
  expect(
    containerPosition(
      reloaded,
      required(reloaded.chapters.find((c) => c.id === "empty")),
      "chapter",
    ),
  ).toBe(0);
});

test("an empty chapter at book end stays there when the next chapter moves into the book", () => {
  const story = parseStory(
    JSON.stringify({
      ...legacy,
      scenes: [scene("a", "One", "First"), scene("b", "Two", "Second")],
    }),
  )._unsafeUnwrap();
  const bookId = migrationId("book", "a");
  const first = migrationId("chapter", "a");
  const second = migrationId("chapter", "b");
  const planned = run(
    story,
    ...["start", "end", "last"].map(
      (id): StoryCommand => ({ type: "addChapter", id, title: id, bookId }),
    ),
    { type: "moveChapter", id: "start", bookId, index: 0 },
    { type: "moveChapter", id: "end", bookId, index: 1 },
    { type: "moveChapter", id: "last", bookId, index: 1 },
    { type: "moveChapter", id: second, bookId, index: 0 },
  );
  expect(
    containersInOrder(planned, "chapter", bookId).map((c) => c.id),
  ).toEqual([second, "start", first, "end", "last"]);
  const empty = run(
    planned,
    { type: "addBook", id: "empty", title: "Empty" },
    { type: "moveChapter", id: "last", bookId: "empty", index: 0 },
  );
  expect(empty.chapters.find((c) => c.id === "last")).not.toHaveProperty(
    "beforeSceneId",
  );
});

test("v2 membership survives scene-first sync without metadata or parents", () => {
  for (const membership of [
    { bookId: "b" },
    { chapterId: "c" },
    { bookId: "b", chapterId: "c" },
  ]) {
    const record = {
      id: "scene/a",
      kind: "scene",
      data: { ...scene("a"), ...membership },
    };
    const partial = storyFromRecords([record])._unsafeUnwrap();
    expect(partial.scenes[0]).toMatchObject(membership);
    expect(partial.books).toEqual([]);
    expect(partial.chapters).toEqual([]);
    expect(
      storyFromRecords([
        record,
        { id: "story", kind: "story", data: { version: 1, premise: "" } },
      ]).isErr(),
    ).toBe(true);
    expect(
      storyFromRecords([
        record,
        { id: "scene/b", kind: "scene", data: scene("b", "Legacy") },
      ]).isErr(),
    ).toBe(true);
  }
  const legacyScene = {
    id: "scene/b",
    kind: "scene",
    data: scene("b", "Legacy"),
  };
  expect(
    storyFromRecords([
      legacyScene,
      { id: "story", kind: "story", data: { premise: "" } },
    ])._unsafeUnwrap().books[0]?.title,
  ).toBe("Legacy");
});

test("removing an anchor keeps empty siblings before the surviving run through reload", () => {
  const story = parseStory(
    JSON.stringify({
      ...legacy,
      scenes: [
        scene("a", "One", "First"),
        scene("b", "One", "First"),
        scene("c", "One", "Next"),
        scene("d", "Two"),
      ],
    }),
  )._unsafeUnwrap();
  const bookId = migrationId("book", "a");
  const planned = run(
    story,
    { type: "addBook", id: "prologue", title: "Prologue" },
    { type: "moveBook", id: "prologue", index: 0 },
    { type: "addChapter", id: "intro", title: "Intro", bookId },
    { type: "moveChapter", id: "intro", index: 0, bookId },
    { type: "addChapter", id: "root", title: "Root", bookId: null },
    { type: "moveChapter", id: "root", index: 0, bookId: null },
    { type: "removeScene", id: "a" },
  );
  const loaded = parseStory(serializeStory(planned))._unsafeUnwrap();
  expect(containersInOrder(loaded, "book").map((b) => b.id)).toEqual([
    "prologue",
    bookId,
    migrationId("book", "d"),
  ]);
  expect(containersInOrder(loaded, "chapter", bookId).map((c) => c.id)).toEqual(
    ["intro", migrationId("chapter", "a"), migrationId("chapter", "c")],
  );
  expect(
    activeStory(loaded).chapters.find((c) => c.id === "root")?.beforeSceneId,
  ).toBe("b");
  const last = run(
    loaded,
    { type: "removeScene", id: "c" },
    { type: "removeScene", id: "b" },
  );
  expect(
    activeStory(last).chapters.find((c) => c.id === "intro"),
  ).not.toHaveProperty("beforeSceneId");
  expect(
    activeStory(last).books.find((b) => b.id === "prologue")?.beforeSceneId,
  ).toBe("d");
});

test("removing the only scene leaves the newly empty book and chapter in place", () => {
  const story = parseStory(
    JSON.stringify({
      ...legacy,
      scenes: [scene("a", "One", "First"), scene("root"), scene("b", "Two")],
    }),
  )._unsafeUnwrap();
  const bookId = migrationId("book", "a");
  const planned = run(
    story,
    { type: "addBook", id: "prologue", title: "Prologue" },
    { type: "moveBook", id: "prologue", index: 0 },
    { type: "addChapter", id: "intro", title: "Intro", bookId },
    { type: "moveChapter", id: "intro", index: 0, bookId },
    { type: "addChapter", id: "outro", title: "Outro", bookId },
  );
  const after = run(planned, { type: "removeScene", id: "a" });
  expect(containersInOrder(after, "book").map((b) => b.id)).toEqual([
    "prologue",
    bookId,
    migrationId("book", "b"),
  ]);
  expect(containersInOrder(after, "chapter", bookId).map((c) => c.id)).toEqual([
    "intro",
    migrationId("chapter", "a"),
    "outro",
  ]);
  expect(
    activeStory(after).books.find((b) => b.id === bookId)?.beforeSceneId,
  ).toBe("root");
});

test("empty siblings stay in their source book when a scene or chapter leaves", () => {
  const bookId = migrationId("book", "a");
  const first = migrationId("chapter", "a");
  const second = migrationId("chapter", "b");
  const initial = run(
    parseStory(
      JSON.stringify({
        ...legacy,
        scenes: [
          scene("a", "One", "First"),
          scene("b", "One", "Second"),
          scene("c", "Two", "Third"),
        ],
      }),
    )._unsafeUnwrap(),
    { type: "addChapter", id: "middle", title: "Middle", bookId },
    { type: "moveChapter", id: "middle", index: 1, bookId },
    { type: "addChapter", id: "intro", title: "Intro", bookId },
    { type: "moveChapter", id: "intro", index: 0, bookId },
  );
  const order = (s: Story) =>
    containersInOrder(s, "chapter", bookId).map((c) => c.id);
  const commands: StoryCommand[] = [
    { type: "moveChapter", id: first, bookId: null, index: 0 },
    {
      type: "moveChapter",
      id: first,
      bookId: migrationId("book", "c"),
      index: 2,
    },
    { type: "moveScene", id: "a", bookId: null, chapterId: null, index: 0 },
    { type: "setSceneChapter", id: "a", book: null, chapter: null },
  ];
  for (const command of commands) {
    const moved = parseStory(
      serializeStory(run(initial, command)),
    )._unsafeUnwrap();
    const expected =
      command.type === "moveChapter"
        ? ["intro", "middle", second]
        : ["intro", first, "middle", second];
    expect(order(moved)).toEqual(expected);
    expect(moved.chapters.find((c) => c.id === "intro")?.beforeSceneId).toBe(
      "b",
    );
    expect(order(run(moved, { type: "removeScene", id: "a" }))).toEqual(
      expected,
    );
  }
});

test("an empty chapter skips the whole departing range and stays at book end when no successor remains", () => {
  const bookId = migrationId("book", "a");
  const initial = run(
    parseStory(
      JSON.stringify({
        ...legacy,
        scenes: [
          scene("a", "One", "First"),
          scene("b", "One", "First"),
          scene("c", "Two", "Next"),
        ],
      }),
    )._unsafeUnwrap(),
    { type: "addChapter", id: "intro", title: "Intro", bookId },
    { type: "moveChapter", id: "intro", index: 0, bookId },
  );
  const moved = run(initial, {
    type: "moveChapter",
    id: migrationId("chapter", "a"),
    index: 1,
    bookId: null,
  });
  expect(moved.chapters.find((c) => c.id === "intro")).not.toHaveProperty(
    "beforeSceneId",
  );
  expect(containersInOrder(moved, "book").map((b) => b.id)).toEqual([
    bookId,
    migrationId("book", "c"),
  ]);
});

test("changing only a scene's chapter keeps the placement of its book's siblings", () => {
  const story = parseStory(
    JSON.stringify({
      ...legacy,
      scenes: [scene("a", "A", "First"), scene("b", "B")],
    }),
  )._unsafeUnwrap();
  const bookId = migrationId("book", "a");
  const updated = run(
    story,
    { type: "addBook", id: "before", title: "Before" },
    { type: "moveBook", id: "before", index: 0 },
    { type: "moveScene", id: "a", index: 0, bookId, chapterId: null },
  );
  expect(containersInOrder(updated, "book").map((b) => b.id)).toEqual([
    "before",
    bookId,
    migrationId("book", "b"),
  ]);
});

test("in-place root chapter changes and new books keep empty root siblings before the anchor", () => {
  const initial = run(
    parseStory(
      JSON.stringify({
        ...legacy,
        scenes: [scene("a", undefined, "Root"), scene("b", "Next")],
      }),
    )._unsafeUnwrap(),
    { type: "addBook", id: "empty", title: "Before" },
    { type: "moveBook", id: "empty", index: 0 },
    { type: "addChapter", id: "root-empty", title: "Before", bookId: null },
    { type: "moveChapter", id: "root-empty", bookId: null, index: 0 },
  );
  const commands: StoryCommand[] = [
    { type: "moveScene", id: "a", index: 0, bookId: null, chapterId: null },
    { type: "setSceneChapter", id: "a", book: null, chapter: "Changed" },
    { type: "setSceneChapter", id: "a", book: null, chapter: null },
    { type: "setSceneChapter", id: "a", book: "New book", chapter: null },
  ];
  for (const command of commands) {
    const after = parseStory(
      serializeStory(run(initial, command)),
    )._unsafeUnwrap();
    expect(after.scenes.map((s) => s.id)).toEqual(["a", "b"]);
    expect(
      containerPosition(
        after,
        required(after.books.find((b) => b.id === "empty")),
        "book",
      ),
    ).toBe(0);
    expect(
      containerPosition(
        after,
        required(after.chapters.find((c) => c.id === "root-empty")),
        "chapter",
      ),
    ).toBe(0);
  }
});

test("a book-direct scene assigned to an empty chapter leaves the prologue before it", () => {
  const initial = run(
    parseStory(
      JSON.stringify({
        ...legacy,
        scenes: [scene("a", "One"), scene("b", "Two")],
      }),
    )._unsafeUnwrap(),
    {
      type: "addChapter",
      id: "before",
      title: "Before",
      bookId: migrationId("book", "a"),
    },
    {
      type: "moveChapter",
      id: "before",
      bookId: migrationId("book", "a"),
      index: 0,
    },
    {
      type: "addChapter",
      id: "destination",
      title: "Destination",
      bookId: migrationId("book", "a"),
    },
  );
  const after = parseStory(
    serializeStory(
      run(initial, {
        type: "moveScene",
        id: "a",
        index: 0,
        bookId: migrationId("book", "a"),
        chapterId: "destination",
      }),
    ),
  )._unsafeUnwrap();
  expect(
    containersInOrder(after, "chapter", migrationId("book", "a")).map(
      (c) => c.id,
    ),
  ).toEqual(["before", "destination"]);
  expect(after.chapters.find((c) => c.id === "before")?.beforeSceneId).toBe(
    "a",
  );
});

test("filling the middle of three empty chapters preserves their outline order", () => {
  const story = run(
    newStory(""),
    { type: "addBook", id: "book", title: "Book" },
    ...["one", "two", "three"].map(
      (id): StoryCommand => ({
        type: "addChapter",
        id,
        title: id,
        bookId: "book",
      }),
    ),
    { type: "addScene", id: "new", title: "Planned", summary: "" },
    {
      type: "moveScene",
      id: "new",
      index: 0,
      bookId: "book",
      chapterId: "two",
    },
  );
  const reloaded = parseStory(serializeStory(story))._unsafeUnwrap();
  expect(
    containersInOrder(reloaded, "chapter", "book").map((c) => c.id),
  ).toEqual(["one", "two", "three"]);
});

test("filling a middle empty book keeps its empty siblings on their respective sides", () => {
  const story = run(
    newStory(""),
    ...["before", "middle", "after"].map(
      (id): StoryCommand => ({ type: "addBook", id, title: id }),
    ),
    { type: "addScene", id: "new", title: "Plan", summary: "" },
    {
      type: "moveScene",
      id: "new",
      index: 0,
      bookId: "middle",
      chapterId: null,
    },
  );
  expect(
    containersInOrder(
      parseStory(serializeStory(story))._unsafeUnwrap(),
      "book",
    ).map((c) => c.id),
  ).toEqual(["before", "middle", "after"]);
});

for (const kind of ["book", "chapter"] as const) {
  test(`filling a ${kind} at its anchor keeps both neighbors in outline order`, () => {
    const parent = kind === "chapter" ? "parent" : null;
    let story = run(
      newStory(""),
      { type: "addScene", id: "direct", title: "Direct", summary: "" },
      { type: "addScene", id: "next", title: "Next", summary: "" },
    );
    if (parent)
      story = run(
        story,
        { type: "addBook", id: parent, title: parent },
        {
          type: "moveScene",
          id: "direct",
          index: 0,
          bookId: parent,
          chapterId: null,
        },
        {
          type: "moveScene",
          id: "next",
          index: 1,
          bookId: parent,
          chapterId: null,
        },
      );
    const names = ["left", "middle", "right", "last"];
    for (const id of names) {
      const index = id === "last" ? 1 : 0;
      const order = id === "last" ? -1 : names.indexOf(id);
      story =
        kind === "book"
          ? run(
              story,
              { type: "addBook", id, title: id },
              { type: "moveBook", id, index, order },
            )
          : run(
              story,
              { type: "addChapter", id, title: id, bookId: parent },
              { type: "moveChapter", id, bookId: parent, index, order },
            );
    }
    const filled = run(story, {
      type: "moveScene",
      id: "direct",
      index: 0,
      bookId: parent ?? "middle",
      chapterId: parent ? "middle" : null,
    });
    const result = containersInOrder(
      parseStory(serializeStory(filled))._unsafeUnwrap(),
      kind,
      parent ?? undefined,
    );
    expect(result.map((c) => c.id)).toEqual(names);
    expect(result[0]?.beforeSceneId).toBe("direct");
    expect(result[2]?.beforeSceneId).toBe("next");
  });
}

test("filling a book elsewhere leaves its former neighbors at their own boundary", () => {
  const story = run(
    newStory(""),
    ...["existing", "left", "middle", "right"].map(
      (id): StoryCommand => ({ type: "addBook", id, title: id }),
    ),
    { type: "addScene", id: "a", title: "Existing", summary: "" },
    {
      type: "moveScene",
      id: "a",
      index: 0,
      bookId: "existing",
      chapterId: null,
    },
    { type: "addScene", id: "b", title: "New", summary: "" },
    { type: "moveScene", id: "b", index: 0, bookId: "middle", chapterId: null },
  );
  expect(containersInOrder(story, "book").map((b) => b.id)).toEqual([
    "middle",
    "existing",
    "left",
    "right",
  ]);
});

test("transferring first or last scenes keeps intervening headings in place", () => {
  // Each outline starts with A (empty or populated), an empty heading,
  // then B. Move B's first scene into A without changing scene order.
  const cases = [
    { kind: "book", first: scene("a", "A"), later: scene("b", "B") },
    { kind: "book", first: scene("a", "A"), later: scene("b", "B", "Whole") },
    {
      kind: "chapter",
      first: scene("a", "Book", "A"),
      later: scene("b", "Book", "B"),
    },
    {
      kind: "chapter",
      first: scene("a", undefined, "A"),
      later: scene("b", undefined, "B"),
    },
  ] as const;
  for (const { kind, first, later } of cases) {
    const whole = later.chapter === "Whole";
    for (const earlierFilled of [true, false]) {
      for (const keepsScene of whole ? [false] : [true, false]) {
        const scenes = [
          ...(earlierFilled ? [first] : []),
          later,
          ...(keepsScene ? [{ ...later, id: "c" }] : []),
        ];
        let outlined = parseStory(
          JSON.stringify({ ...legacy, scenes }),
        )._unsafeUnwrap();
        const index = earlierFilled ? 1 : 0;
        const parent = kind === "chapter" ? outlined.books[0]?.id : undefined;
        for (const id of earlierFilled ? ["between"] : ["start", "between"]) {
          outlined =
            kind === "book"
              ? run(
                  outlined,
                  { type: "addBook", id, title: id },
                  { type: "moveBook", id, index },
                )
              : run(
                  outlined,
                  { type: "addChapter", id, title: id, bookId: parent ?? null },
                  { type: "moveChapter", id, index, bookId: parent ?? null },
                );
        }
        const order = (s: Story) =>
          containersInOrder(s, kind, parent).map((c) => c.id);
        const before = order(outlined);
        const dest = required(before[0]);
        const moved = run(
          outlined,
          whole
            ? {
                type: "moveChapter",
                id: migrationId("chapter", "b"),
                index,
                bookId: dest,
              }
            : {
                type: "moveScene",
                id: "b",
                index,
                bookId: kind === "book" ? dest : (parent ?? null),
                chapterId: kind === "book" ? null : dest,
              },
        );
        const after = parseStory(serializeStory(moved))._unsafeUnwrap();
        expect(ids(after)).toEqual(ids(outlined));
        expect(order(after)).toEqual(before);
      }
    }
  }
});

test("empty chapters travel with a book when its first scene is placed elsewhere", () => {
  const outlined = run(
    parseStory(
      JSON.stringify({ ...legacy, scenes: [scene("a", "Existing")] }),
    )._unsafeUnwrap(),
    { type: "addBook", id: "new", title: "New" },
    ...["one", "two", "three"].map(
      (id): StoryCommand => ({
        type: "addChapter",
        id,
        title: id,
        bookId: "new",
      }),
    ),
    { type: "addScene", id: "b", title: "Plan", summary: "" },
  );
  const moved = run(outlined, {
    type: "moveScene",
    id: "b",
    index: 0,
    bookId: "new",
    chapterId: "two",
  });
  const after = parseStory(serializeStory(moved))._unsafeUnwrap();
  expect(ids(after)).toEqual(["b", "a"]);
  expect(containersInOrder(after, "chapter", "new").map((c) => c.id)).toEqual([
    "one",
    "two",
    "three",
  ]);
  expect(after.chapters.find((c) => c.id === "one")?.beforeSceneId).toBe("b");
  expect(
    after.chapters.find((c) => c.id === "three")?.beforeSceneId,
  ).toBeUndefined();
});

test("saving the same book and chapter positions leaves no new anchors or authored times", async () => {
  const storage = createMemoryStorage();
  (await importWorld(storage, source))._unsafeUnwrap();
  (await prepareWiki(storage, 1))._unsafeUnwrap();
  const before = (await exportWorld(storage))._unsafeUnwrap();
  const story = (await loadStory(storage))._unsafeUnwrap();
  for (const book of story.books) {
    const result = (
      await executeStoryCommands(
        storage,
        [
          { type: "updateBook", id: book.id, title: book.title },
          {
            type: "moveBook",
            id: book.id,
            index: containerPosition(story, book, "book"),
          },
        ],
        2,
      )
    )._unsafeUnwrap();
    expect(result.changes).toEqual([]);
  }
  for (const chapter of story.chapters) {
    const result = (
      await executeStoryCommands(
        storage,
        [
          { type: "updateChapter", id: chapter.id, title: chapter.title },
          {
            type: "moveChapter",
            id: chapter.id,
            index: containerPosition(story, chapter, "chapter"),
            bookId: chapter.bookId ?? null,
          },
        ],
        3,
      )
    )._unsafeUnwrap();
    expect(result.changes).toEqual([]);
  }
  expect((await exportWorld(storage))._unsafeUnwrap()).toEqual(before);
  storage.close();
});

test("order-only moves do not publish stale copies of scenes, books or chapters", async () => {
  const storage = createMemoryStorage();
  const story = parseStory(JSON.stringify(legacy))._unsafeUnwrap();
  (await saveStory(storage, story, 10))._unsafeUnwrap();
  for (const command of [
    { type: "moveScene", id: "b", index: 0 },
    { type: "moveBook", id: required(story.books[0]).id, index: 1 },
    {
      type: "moveChapter",
      id: required(story.chapters[2]).id,
      index: 3,
      bookId: required(story.books[1]).id,
    },
  ] satisfies StoryCommand[]) {
    const result = (
      await executeStoryCommand(storage, command, 20)
    )._unsafeUnwrap();
    expect(result.changes.map((c) => c.id)).toEqual(["sceneOrder"]);
  }
  storage.close();
});
