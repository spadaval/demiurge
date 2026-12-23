/**
 * Deleting a book or chapter dissolves it: what it held keeps its place in
 * the telling, and Undo brings back the record with everything on it.
 */
import { expect, test } from "bun:test";
import { createMemoryStorage } from "~/storage/memory";
import { applyStoryCommand, type StoryCommand } from "./commands";
import {
  containerPosition,
  containerProblem,
  containersInOrder,
  containerToRemove,
  type RemovedContainer,
  restoreContainer,
} from "./containers";
import {
  addSceneWithDocument,
  executeStoryCommand,
  loadStory,
  restoreRemovedContainer,
  saveStory,
} from "./store";
import { newStory, type Story } from "./story";

const run = (story: Story, ...commands: StoryCommand[]) =>
  commands.reduce(
    (s, c) => applyStoryCommand(s, c)._unsafeUnwrap().story,
    story,
  );
const removed = (story: Story, kind: "book" | "chapter", id: string) => {
  const found = containerToRemove(story, kind, id);
  if (!found) throw Error(`No ${kind} ${id}`);
  return found as RemovedContainer;
};

/** One: [I: a b] [II, empty] [III: c] [IV, empty]; Two: [V: d]; Three, empty. */
const planned = () => {
  const scene = (
    id: string,
    index: number,
    bookId: string,
    chapterId: string,
  ): StoryCommand[] => [
    { type: "addScene", id, title: id, summary: "" },
    { type: "moveScene", id, index, bookId, chapterId },
  ];
  return run(
    newStory(""),
    { type: "addBook", id: "one", title: "One", synopsis: "The coast." },
    { type: "updateBook", id: "one", notes: "Slow start", wordTarget: 900 },
    { type: "setBookMetadata", id: "one", genre: "Gothic" },
    { type: "addBook", id: "two", title: "Two" },
    { type: "addChapter", id: "I", title: "I", bookId: "one" },
    { type: "addChapter", id: "II", title: "II", bookId: "one" },
    {
      type: "addChapter",
      id: "III",
      title: "III",
      bookId: "one",
      synopsis: "The flood.",
      notes: "Keep it short",
      status: "draft",
    },
    { type: "addChapter", id: "IV", title: "IV", bookId: "one" },
    { type: "addChapter", id: "V", title: "V", bookId: "two" },
    ...scene("a", 0, "one", "I"),
    ...scene("b", 1, "one", "I"),
    ...scene("c", 2, "one", "III"),
    ...scene("d", 3, "two", "V"),
    { type: "moveChapter", id: "II", bookId: "one", index: 2 },
    { type: "addBook", id: "three", title: "Three" },
  );
};
const ids = (items: readonly { id: string }[]) => items.map((i) => i.id);
const places = (story: Story) =>
  Object.fromEntries([
    ...story.chapters.map((c) => [
      c.id,
      [c.bookId ?? null, containerPosition(story, c, "chapter")],
    ]),
    ...story.books.map((b) => [
      b.id,
      [null, containerPosition(story, b, "book")],
    ]),
  ]);

test("removing a chapter leaves its scenes in its book, and every other heading in place", () => {
  const story = planned();
  const next = run(story, { type: "removeChapter", id: "I" });
  expect(ids(next.scenes)).toEqual(ids(story.scenes));
  expect(next.scenes.map((s) => [s.bookId, s.chapterId])).toEqual([
    ["one", undefined],
    ["one", undefined],
    ["one", "III"],
    ["two", "V"],
  ]);
  const { I: _gone, ...others } = places(story);
  expect(places(next)).toEqual(others);
  expect(containerProblem(next)).toBeUndefined();
});

test("removing a book leaves its chapters where they were, in order, in no book", () => {
  const story = planned();
  const next = run(story, { type: "removeBook", id: "one" });
  expect(ids(next.scenes)).toEqual(ids(story.scenes));
  expect(ids(next.books)).toEqual(["two", "three"]);
  expect(ids(containersInOrder(next, "chapter"))).toEqual([
    "I",
    "II",
    "III",
    "IV",
  ]);
  expect(places(next)).toEqual({
    I: [null, 0],
    II: [null, 2],
    III: [null, 2],
    IV: [null, 3],
    V: ["two", 3],
    two: [null, 3],
    three: [null, 4],
  });
  expect(containerProblem(next)).toBeUndefined();
});

test("an empty book's chapters take its place among its empty neighbours", () => {
  const story = run(
    newStory(""),
    { type: "addBook", id: "A", title: "A" },
    { type: "addBook", id: "B", title: "B" },
    { type: "addBook", id: "C", title: "C" },
    { type: "addChapter", id: "c1", title: "1", bookId: "B" },
    { type: "addChapter", id: "c2", title: "2", bookId: "B" },
  );
  const next = run(story, { type: "removeBook", id: "B" });
  const order = [...next.books, ...next.chapters].sort(
    (a, b) => a.order - b.order,
  );
  expect(ids(order)).toEqual(["A", "c1", "c2", "C"]);
});

for (const [kind, id] of [
  ["book", "one"],
  ["book", "three"],
  ["chapter", "I"],
  ["chapter", "II"],
  ["chapter", "III"],
] as const)
  test(`undoing the removal of ${kind} ${id} restores its writing and all it held`, () => {
    const story = planned();
    const gone = removed(story, kind, id);
    const without = run(story, {
      type: kind === "book" ? "removeBook" : "removeChapter",
      id,
    });
    const back = restoreContainer(without, gone)._unsafeUnwrap();
    expect(back.whole).toBe(true);
    expect(back.story.scenes).toEqual(story.scenes);
    expect(places(back.story)).toEqual(places(story));
    const record = (s: Story) =>
      (kind === "book" ? s.books : s.chapters).find((c) => c.id === id);
    expect(record(back.story)).toMatchObject({
      title: record(story)?.title ?? "",
      synopsis: record(story)?.synopsis ?? "",
      notes: record(story)?.notes ?? "",
    });
    expect(ids(containersInOrder(back.story, "chapter", "one"))).toEqual([
      "I",
      "II",
      "III",
      "IV",
    ]);
  });

test("undo leaves a scene where it was filed since, and never splits another chapter", () => {
  const story = planned();
  const gone = removed(story, "chapter", "I");
  const without = run(story, { type: "removeChapter", id: "I" });
  const filed = run(without, {
    type: "moveScene",
    id: "b",
    index: 2,
    bookId: "two",
    chapterId: "V",
  });
  const back = restoreContainer(filed, gone)._unsafeUnwrap();
  expect(back.whole).toBe(true);
  expect(back.story.scenes.map((s) => [s.id, s.chapterId])).toEqual([
    ["a", "I"],
    ["c", "III"],
    ["b", "V"],
    ["d", "V"],
  ]);
  // Its scenes on both sides of another chapter: the writing still returns.
  const apart = run(without, {
    type: "moveScene",
    id: "b",
    index: 2,
    bookId: "one",
    chapterId: null,
  });
  const empty = restoreContainer(apart, gone)._unsafeUnwrap();
  expect(empty.whole).toBe(false);
  expect(empty.story.scenes).toEqual(apart.scenes);
  expect(empty.story.chapters.some((c) => c.id === "I")).toBe(true);
});

test("removal and undo are stored, scenes in Trash included", async () => {
  const storage = createMemoryStorage();
  const story = run(planned(), { type: "removeScene", id: "b" });
  (await saveStory(storage, story))._unsafeUnwrap();
  const done = (
    await executeStoryCommand(storage, { type: "removeBook", id: "one" })
  )._unsafeUnwrap();
  const gone = removed(done.before, "book", "one");
  const after = (await loadStory(storage))._unsafeUnwrap();
  expect(after.scenes.every((s) => s.bookId !== "one")).toBe(true);
  expect(after.trash?.map((t) => t.id)).toEqual(["b"]);
  expect(
    (await storage.storyRecords.listTombstones())._unsafeUnwrap(),
  ).toHaveLength(1);
  (await restoreRemovedContainer(storage, gone))._unsafeUnwrap();
  const back = (await loadStory(storage))._unsafeUnwrap();
  expect(back.scenes.map((s) => [s.id, s.bookId, s.chapterId])).toEqual(
    story.scenes.map((s) => [s.id, s.bookId, s.chapterId]),
  );
  expect(back.books.find((b) => b.id === "one")).toMatchObject({
    synopsis: "The coast.",
    notes: "Slow start",
    wordTarget: 900,
    genre: "Gothic",
  });
});

test("a chapter's only scene moves on alone and leaves the chapter where it was", () => {
  const story = planned();
  const next = run(story, { type: "moveScene", id: "c", index: 1 });
  expect(next.scenes.map((s) => [s.id, s.chapterId])).toEqual([
    ["a", "I"],
    ["c", "I"],
    ["b", "I"],
    ["d", "V"],
  ]);
  expect(ids(containersInOrder(next, "chapter", "one"))).toEqual([
    "I",
    "II",
    "III",
    "IV",
  ]);
  const later = run(story, { type: "moveScene", id: "c", index: 3 });
  expect(later.scenes.at(-1)).toMatchObject({
    id: "c",
    bookId: "two",
    chapterId: "V",
  });
});

test("a new scene goes directly after another, in its chapter", async () => {
  const storage = createMemoryStorage();
  (await saveStory(storage, planned()))._unsafeUnwrap();
  const add = (id: string, after: string) =>
    addSceneWithDocument(
      storage,
      { id, title: id, content: [], updatedAt: 1 },
      1,
      { kind: "after", id: after },
    );
  (await add("x", "a"))._unsafeUnwrap();
  (await add("y", "c"))._unsafeUnwrap();
  const story = (await loadStory(storage))._unsafeUnwrap();
  expect(story.scenes.map((s) => [s.id, s.chapterId])).toEqual([
    ["a", "I"],
    ["x", "I"],
    ["b", "I"],
    ["c", "III"],
    ["y", "III"],
    ["d", "V"],
  ]);
  expect((await add("z", "nowhere")).isErr()).toBe(true);
});
