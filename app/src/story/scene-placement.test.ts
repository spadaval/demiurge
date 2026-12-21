import { expect, test } from "bun:test";
import { createMemoryStorage } from "~/storage/memory";
import type { StoryCommand } from "./commands";
import { containersInOrder } from "./containers";
import { toldBefore } from "./learning";
import {
  addSceneWithDocument,
  executeStoryCommands,
  loadStory,
  saveStory,
} from "./store";
import { activeStory } from "./trash";

const document = (id: string) => ({
  id,
  title: "Untitled",
  content: [{ type: "p", id: `${id}-p`, children: [{ text: "" }] }],
  updatedAt: 42,
});
const book = (id: string): StoryCommand => ({
  type: "addBook",
  id,
  title: "Same",
});
const chapter = (id: string, bookId: string | null): StoryCommand => ({
  type: "addChapter",
  id,
  title: "Same",
  bookId,
});
const scene = (
  id: string,
  index: number,
  bookId: string | null,
  chapterId: string | null,
): StoryCommand[] => [
  { type: "addScene", id, title: id, summary: "" },
  { type: "moveScene", id, index, bookId, chapterId },
];

test("filling repeated empty chapters keeps siblings and reader knowledge in canonical order", async () => {
  const storage = createMemoryStorage();
  (
    await executeStoryCommands(storage, [
      book("book"),
      chapter("one", "book"),
      chapter("two", "book"),
      chapter("three", "book"),
      ...scene("later", 0, null, null),
    ])
  )._unsafeUnwrap();
  // Empty book before a later root scene; all three chapters share its boundary.
  (
    await executeStoryCommands(storage, [
      { type: "moveBook", id: "book", index: 0 },
    ])
  )._unsafeUnwrap();
  const original = (await loadStory(storage))._unsafeUnwrap();
  // Reader disclosure is intentional existing material and must stay attached.
  const first = original.scenes[0];
  if (!first) throw Error("Missing later scene");
  (
    await saveStory(storage, {
      ...original,
      scenes: [{ ...first, reveals: [{ kind: "scene", id: "later" }] }],
    })
  )._unsafeUnwrap();
  (
    await addSceneWithDocument(storage, document("middle"), 42, {
      kind: "chapter",
      id: "two",
    })
  )._unsafeUnwrap();
  (
    await addSceneWithDocument(storage, document("middle2"), 43, {
      kind: "chapter",
      id: "two",
    })
  )._unsafeUnwrap();
  const loaded = (await loadStory(storage))._unsafeUnwrap();
  expect(loaded.scenes.map((s) => s.id)).toEqual([
    "middle",
    "middle2",
    "later",
  ]);
  expect(containersInOrder(loaded, "chapter", "book").map((c) => c.id)).toEqual(
    ["one", "two", "three"],
  );
  expect(loaded.scenes.slice(0, 2).map((s) => [s.bookId, s.chapterId])).toEqual(
    [
      ["book", "two"],
      ["book", "two"],
    ],
  );
  expect(toldBefore(loaded, 2).told).toEqual([]);
  expect(toldBefore(loaded, 3).told[0]?.ref).toEqual({
    kind: "scene",
    id: "later",
  });
  expect(loaded.scenes[2]?.reveals).toEqual([{ kind: "scene", id: "later" }]);
});

test("chapter append stays before hidden neighboring chapters and within hidden target runs", async () => {
  const storage = createMemoryStorage();
  (
    await executeStoryCommands(storage, [
      book("book"),
      chapter("first", "book"),
      chapter("hidden", "book"),
      chapter("last", "book"),
      ...scene("a", 0, "book", "first"),
      ...scene("b", 1, "book", "hidden"),
      ...scene("c", 2, "book", "last"),
      { type: "removeScene", id: "b" },
    ])
  )._unsafeUnwrap();
  (
    await addSceneWithDocument(storage, document("a2"), 42, {
      kind: "chapter",
      id: "first",
    })
  )._unsafeUnwrap();
  (
    await addSceneWithDocument(storage, document("b2"), 43, {
      kind: "chapter",
      id: "hidden",
    })
  )._unsafeUnwrap();
  const loaded = (await loadStory(storage))._unsafeUnwrap();
  expect(loaded.scenes.map((s) => s.id)).toEqual(["a", "a2", "b", "b2", "c"]);
  expect(activeStory(loaded).scenes.map((s) => s.id)).toEqual([
    "a",
    "a2",
    "b2",
    "c",
  ]);
  expect(loaded.scenes.find((s) => s.id === "b2")?.chapterId).toBe("hidden");
});

test("root chapters append before a hidden book; book creation stays direct; generic append inherits the final run", async () => {
  const storage = createMemoryStorage();
  (
    await executeStoryCommands(storage, [
      chapter("root", null),
      book("book"),
      chapter("inside", "book"),
      ...scene("root1", 0, null, "root"),
      ...scene("hidden-book", 1, "book", "inside"),
      { type: "removeScene", id: "hidden-book" },
    ])
  )._unsafeUnwrap();
  (
    await addSceneWithDocument(storage, document("root2"), 42, {
      kind: "chapter",
      id: "root",
    })
  )._unsafeUnwrap();
  expect(
    (await loadStory(storage))._unsafeUnwrap().scenes.map((s) => s.id),
  ).toEqual(["root1", "root2", "hidden-book"]);
  (
    await addSceneWithDocument(storage, document("generic"), 43)
  )._unsafeUnwrap();
  let loaded = (await loadStory(storage))._unsafeUnwrap();
  expect(loaded.scenes.at(-1)?.chapterId).toBe("inside");
  expect(loaded.scenes.at(-1)?.bookId).toBe("book");
  (
    await addSceneWithDocument(storage, document("direct"), 44, {
      kind: "book",
      id: "book",
    })
  )._unsafeUnwrap();
  loaded = (await loadStory(storage))._unsafeUnwrap();
  expect(loaded.scenes.at(-1)?.chapterId).toBeUndefined();
  expect(loaded.scenes.at(-1)?.bookId).toBe("book");
  expect((await storage.documents.list())._unsafeUnwrap()).toHaveLength(3);
});

test("an empty root chapter between hidden runs fills its own boundary", async () => {
  const storage = createMemoryStorage();
  (
    await executeStoryCommands(storage, [
      book("left"),
      book("right"),
      chapter("root", null),
      ...scene("a", 0, "left", null),
      ...scene("b", 1, "right", null),
      { type: "moveChapter", id: "root", bookId: null, index: 1 },
      { type: "removeScene", id: "a" },
      { type: "removeScene", id: "b" },
    ])
  )._unsafeUnwrap();
  (
    await addSceneWithDocument(storage, document("new"), 42, {
      kind: "chapter",
      id: "root",
    })
  )._unsafeUnwrap();
  const loaded = (await loadStory(storage))._unsafeUnwrap();
  expect(loaded.scenes.map((s) => s.id)).toEqual(["a", "new", "b"]);
  expect(loaded.scenes[1]?.chapterId).toBe("root");
  expect(loaded.scenes[1]?.bookId).toBeUndefined();
});
