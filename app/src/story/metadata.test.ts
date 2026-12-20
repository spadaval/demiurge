import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { createBible } from "../app/bible";
import { p } from "../content/test-trees";
import { extractAliases } from "../context/gather";
import { openIndexedDbStorage } from "../storage/indexeddb";
import { createMemoryStorage } from "../storage/memory";
import { exportWorld, importWorld } from "../storage/world-file";
import { applyStoryCommand, type StoryCommand } from "./commands";
import {
  addArticleDocument,
  addSceneWithDocument,
  executeStoryCommand,
  executeStoryCommands,
  loadStory,
  saveStory,
  startSceneDocument,
  storyFromRecords,
  storyToRecords,
} from "./store";
import {
  newStory,
  parseStory,
  resolveRef,
  type Story,
  serializeStory,
} from "./story";
import { executeStoryTool } from "./tools";
import { prepareWiki, reconcileArticles } from "./wiki";

const craft = {
  summary: "The flood",
  genre: "Fantasy",
  style: "Spare",
  tense: "Past",
  pov: "Close third",
  eraNotes: "Before the flood",
};
const doc = (id: string, now = 20) => ({
  id,
  title: id,
  content: [p(`${id}-p`, { text: "Written prose." })],
  updatedAt: now,
});
const apply = (story: Story, command: StoryCommand, now?: number) =>
  applyStoryCommand(story, command, now)._unsafeUnwrap().story;
function authored() {
  let story = newStory("Keep this premise", 1);
  for (const command of [
    { type: "addBook", id: "b", title: "Book", synopsis: "Keep synopsis" },
    { type: "addChapter", id: "c", title: "Chapter", bookId: "b" },
    { type: "addFolder", id: "f", name: "People", parentId: null },
    {
      type: "addActor",
      id: "a",
      name: "Mara",
      kind: "person",
      notes: "Alias: The Keeper\nKeep these notes",
    },
    { type: "addObject", id: "o", name: "Compass", notes: "Keep object notes" },
    {
      type: "addEntity",
      id: "e",
      name: "Harbor",
      kind: "place",
      notes: "Keep entity notes",
    },
    { type: "addScene", id: "s", title: "Arrival", summary: "Scene summary" },
  ] satisfies StoryCommand[])
    story = apply(story, command, 2);
  for (const command of [
    { type: "setWorldMetadata", ...craft },
    { type: "setBookMetadata", id: "b", ...craft },
    {
      type: "setFolderMetadata",
      id: "f",
      description: "People of the reef",
      defaultKind: "person",
    },
    { type: "setSceneMetadata", id: "s", tags: ["arrival"], status: "Draft" },
    ...(["actor", "object", "entity"] as const).map((kind, i) => ({
      type: "setArticleMetadata" as const,
      ref: { kind, id: ["a", "o", "e"][i] ?? "" },
      summary: `${kind} summary`,
      aliases: ["Old name"],
      tags: ["reef"],
      status: "Sketch",
    })),
  ] satisfies StoryCommand[])
    story = apply(story, command, 3);
  return story;
}

for (const adapter of ["memory", "indexeddb"]) {
  describe(`optional metadata on ${adapter}`, () => {
    test("round-trips every field through story JSON, records and world export/import", async () => {
      const storage =
        adapter === "memory"
          ? createMemoryStorage()
          : (
              await openIndexedDbStorage({
                name: "metadata",
                factory: new IDBFactory(),
              })
            )._unsafeUnwrap();
      const story = authored();
      const expected = serializeStory(story);
      expect(serializeStory(parseStory(expected)._unsafeUnwrap())).toBe(
        expected,
      );
      expect(
        serializeStory(
          storyFromRecords(
            storyToRecords(story)._unsafeUnwrap(),
          )._unsafeUnwrap(),
        ),
      ).toBe(expected);
      (await saveStory(storage, story, 100))._unsafeUnwrap();
      expect(serializeStory((await loadStory(storage))._unsafeUnwrap())).toBe(
        expected,
      );
      const second = (await saveStory(storage, story, 200))._unsafeUnwrap();
      expect(second.saved).toEqual([]);
      expect(second.deleted).toEqual([]);
      const file = (await exportWorld(storage))._unsafeUnwrap();
      const target = createMemoryStorage();
      (await importWorld(target, file))._unsafeUnwrap();
      expect(serializeStory((await loadStory(target))._unsafeUnwrap())).toBe(
        expected,
      );
      expect(JSON.parse((await exportWorld(target))._unsafeUnwrap())).toEqual(
        JSON.parse(file),
      );
      expect(story.premise).toBe("Keep this premise");
      expect(story.books[0]?.synopsis).toBe("Keep synopsis");
      expect(story.createdAt).toBe(1);
      expect(story.updatedAt).toBe(3);
      expect(story.actors[0]?.createdAt).toBe(2);
      expect(story.actors[0]?.updatedAt).toBe(3);
      target.close();
      storage.close();
    });
  });
}

test("omission keeps metadata, null clears, empty strings and lists survive; invalid values refuse", () => {
  const before = authored();
  const same = apply(before, { type: "setWorldMetadata", ...craft }, 90);
  expect(same).toBe(before);
  const cleared = apply(
    before,
    { type: "setWorldMetadata", genre: null, summary: "" },
    4,
  );
  expect(cleared.genre).toBeUndefined();
  expect(cleared.summary).toBe("");
  expect(cleared.pov).toBe(craft.pov);
  const empty = apply(
    cleared,
    {
      type: "setArticleMetadata",
      ref: { kind: "actor", id: "a" },
      aliases: [],
      tags: null,
    },
    5,
  );
  expect(empty.actors[0]?.aliases).toEqual([]);
  expect(empty.actors[0]?.tags).toBeUndefined();
  expect(empty.actors[0]?.notes).toContain("Keep these notes");
  for (const invalid of [
    { ...before, genre: 3 },
    { ...before, chapters: [{ ...before.chapters[0], ...craft }] },
    { ...before, updatedAt: -1 },
    { ...before, actors: [{ ...before.actors[0], aliases: [5] }] },
    { ...before, folders: [{ ...before.folders[0], defaultKind: "invalid" }] },
  ])
    expect(parseStory(JSON.stringify(invalid)).isErr()).toBe(true);
  expect(
    applyStoryCommand(
      before,
      {
        type: "setArticleMetadata",
        ref: { kind: "scene", id: "s" },
        summary: "No",
      },
      5,
    ).isErr(),
  ).toBe(true);
  expect(
    applyStoryCommand(
      before,
      { type: "setBookMetadata", id: "missing", genre: "No" },
      5,
    ).isErr(),
  ).toBe(true);
});

test("legacy reads, migration and starter preparation never invent authored times", async () => {
  const storage = createMemoryStorage();
  (await prepareWiki(storage, 10))._unsafeUnwrap();
  const before = (await exportWorld(storage))._unsafeUnwrap();
  (await prepareWiki(storage, 20))._unsafeUnwrap();
  expect((await exportWorld(storage))._unsafeUnwrap()).toBe(before);
  const seed = (await loadStory(storage))._unsafeUnwrap();
  expect(seed.createdAt).toBeUndefined();
  expect(seed.updatedAt).toBeUndefined();
  expect(
    seed.folders.every(
      (f) => f.createdAt === undefined && f.updatedAt === undefined,
    ),
  ).toBe(true);
  const legacy = JSON.parse(serializeStory(newStory("Historic")));
  legacy.version = 1;
  delete legacy.books;
  delete legacy.chapters;
  legacy.scenes = [
    {
      id: "old",
      title: "Old",
      summary: "",
      actors: [],
      depicts: [],
      pressures: [],
      book: "Book",
      chapter: "Chapter",
    },
  ];
  const migrated = parseStory(JSON.stringify(legacy))._unsafeUnwrap();
  expect(migrated.books[0]?.createdAt).toBeUndefined();
  expect(migrated.chapters[0]?.createdAt).toBeUndefined();
  expect(migrated.scenes[0]?.createdAt).toBeUndefined();
  (await saveStory(storage, migrated, 25))._unsafeUnwrap();
  const read = (await loadStory(storage))._unsafeUnwrap();
  expect(read).toEqual(migrated);
  const edited = apply(
    read,
    { type: "updateScene", id: "old", title: "New" },
    30,
  );
  expect(edited.scenes[0]?.createdAt).toBeUndefined();
  expect(edited.scenes[0]?.updatedAt).toBe(30);
  expect(edited.createdAt).toBeUndefined();
  expect(edited.books[0]?.updatedAt).toBeUndefined();
  storage.close();
});

test("direct UI, compound scene/plan commands and agent tools share explicit mutation time and no-ops", async () => {
  const storage = createMemoryStorage();
  const bible = createBible(storage);
  await bible.refresh();
  (
    await bible.execute({ type: "addBook", id: "b", title: "Book" }, 10)
  )._unsafeUnwrap();
  (
    await executeStoryCommands(
      storage,
      [
        { type: "addChapter", id: "c", title: "Chapter", bookId: "b" },
        { type: "addScene", id: "planned", title: "Planned", summary: "" },
        {
          type: "moveScene",
          id: "planned",
          index: 0,
          bookId: "b",
          chapterId: "c",
        },
      ],
      15,
    )
  )._unsafeUnwrap();
  (
    await startSceneDocument(storage, "planned", doc("prose", 18))
  )._unsafeUnwrap();
  (await addSceneWithDocument(storage, doc("next"), 20))._unsafeUnwrap();
  (
    await bible.edit({ type: "updateScene", id: "next", title: "New" }, 25)
  )._unsafeUnwrap();
  (
    await executeStoryCommand(
      storage,
      {
        type: "addActor",
        id: "a",
        name: "Mara",
        kind: "person",
        notes: "Notes",
      },
      30,
    )
  )._unsafeUnwrap();
  (
    await addArticleDocument(
      storage,
      { kind: "actor", id: "a" },
      doc("article"),
      35,
    )
  )._unsafeUnwrap();
  const tool = (
    await executeStoryTool(
      storage,
      "setArticleMetadata",
      {
        ref: "actor:a",
        summary: "Summary",
        aliases: ["Keeper"],
        tags: ["Reef"],
        status: "Draft",
      },
      40,
    )
  )._unsafeUnwrap();
  expect(tool.ok).toBe(true);
  const changed = (await loadStory(storage))._unsafeUnwrap();
  expect(changed.books[0]?.createdAt).toBe(10);
  expect(changed.chapters[0]?.createdAt).toBe(15);
  expect(changed.scenes[0]).toMatchObject({ createdAt: 15, updatedAt: 18 });
  expect(changed.scenes[1]).toMatchObject({
    createdAt: 20,
    updatedAt: 25,
    bookId: "b",
    chapterId: "c",
  });
  expect(changed.actors[0]).toMatchObject({
    createdAt: 30,
    updatedAt: 40,
    notes: "Notes",
    summary: "Summary",
  });
  const snapshot = (await exportWorld(storage))._unsafeUnwrap();
  (
    await bible.edit({ type: "updateScene", id: "next", title: "New" }, 99)
  )._unsafeUnwrap();
  (
    await executeStoryCommands(
      storage,
      [
        { type: "updateBook", id: "b", title: "Book" },
        {
          type: "moveScene",
          id: "next",
          index: 1,
          bookId: "b",
          chapterId: "c",
        },
      ],
      100,
    )
  )._unsafeUnwrap();
  (
    await startSceneDocument(storage, "planned", doc("unused", 110))
  )._unsafeUnwrap();
  (
    await executeStoryTool(
      storage,
      "setArticleMetadata",
      { ref: "actor:a", summary: "Summary" },
      120,
    )
  )._unsafeUnwrap();
  (
    await executeStoryCommands(
      storage,
      [
        { type: "updateScene", id: "next", title: "Temporary" },
        { type: "updateScene", id: "next", title: "New" },
      ],
      130,
    )
  )._unsafeUnwrap();
  expect((await exportWorld(storage))._unsafeUnwrap()).toBe(snapshot);
  storage.close();
});

test("authored aliases stay separate from redirects and legacy label matching keeps every old spelling", () => {
  expect(
    extractAliases(
      [
        "Alias: Keeper\nAliases: Mare\nAliase: Old Keeper\nAKA: Beacon\nA.K.A.: Light\nAlso known as: Captain",
      ],
      "Mara",
    ),
  ).toEqual(["Keeper", "Mare", "Old Keeper", "Beacon", "Light", "Captain"]);
  const story = authored();
  story.aliases = [{ kind: "actor", from: "old-id", to: "a" }];
  const changed = apply(
    story,
    {
      type: "setArticleMetadata",
      ref: { kind: "actor", id: "a" },
      aliases: ["Keeper"],
    },
    4,
  );
  expect(changed.aliases).toEqual(story.aliases);
  expect(resolveRef(changed, { kind: "actor", id: "old-id" })).toEqual({
    kind: "actor",
    id: "a",
  });
  const actor = changed.actors[0];
  if (actor === undefined) throw new Error("Missing fixture actor");
  const duplicate = {
    ...actor,
    id: "copy",
    documentId: "same",
    summary: "Other summary",
    aliases: ["Other name"],
    tags: ["Other tag"],
  };
  const reconciled = reconcileArticles({
    ...changed,
    actors: [{ ...actor, documentId: "same" }, duplicate],
  });
  expect(reconciled.actors).toHaveLength(1);
  expect(reconciled.actors[0]?.aliases).toEqual(["Keeper", "Other name"]);
  expect(reconciled.actors[0]?.summary).toContain("Other summary");
  expect(
    reconciled.aliases.some((a) => a.from === "copy" && a.to === "a"),
  ).toBe(true);
});

test("world defaults live outside the legacy premise record and never shadow other story fields", () => {
  const story = newStory("Original");
  const saved = (value: Story) => storyToRecords(value)._unsafeUnwrap();
  const records = saved(
    apply(story, { type: "setWorldMetadata", summary: "New" }, 5),
  );
  const metadata = {
    id: "worldMetadata",
    kind: "worldMetadata" as const,
    data: { summary: "New", updatedAt: 5 },
  };
  expect(records).toContainEqual(metadata);
  expect(records.filter((r) => r.kind !== "worldMetadata")).toEqual(
    saved(story),
  );
  expect(storyFromRecords([metadata])._unsafeUnwrap()).toMatchObject({
    summary: "New",
    premise: "",
  });
  for (const data of [
    { premise: "Replace" },
    { updatedAt: -1 },
    { genre: 3 },
    null,
    [],
  ]) {
    expect(
      storyFromRecords([...saved(story), { ...metadata, data }]).isErr(),
    ).toBe(true);
  }
  expect(storyFromRecords([...records, metadata]).isErr()).toBe(true);
});
