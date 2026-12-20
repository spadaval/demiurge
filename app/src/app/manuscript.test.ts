import { expect, test } from "bun:test";
import { applyStoryCommand, type StoryCommand } from "~/story/commands";
import { newStory, type Story } from "~/story/story";
import { type Position, sceneEventId } from "~/time/timeline";
import { manuscriptView } from "./manuscript";

function run(...commands: StoryCommand[]): Story {
  return commands.reduce(
    (story, command) => applyStoryCommand(story, command)._unsafeUnwrap().story,
    newStory(""),
  );
}

const scene = (id: string, document = true): StoryCommand[] => [
  { type: "addScene", id, title: id, summary: "" },
  ...(document
    ? [{ type: "setSceneDocument" as const, id, documentId: `doc-${id}` }]
    : []),
];

const chapter = (
  id: string,
  book: string | null,
  name: string | null,
): StoryCommand => ({ type: "setSceneChapter", id, book, chapter: name });

const unplaced = { position: () => undefined };

const rows = (story: Story, chronology = unplaced) =>
  manuscriptView(story, chronology).books.map((book) => ({
    title: book.title,
    scenes: book.scenes.map((row) => `${row.position} ${row.documentId}`),
  }));

test("scenes no book is named for read in telling order, numbered from 1", () => {
  const story = run(...scene("a"), ...scene("b"), ...scene("c"));
  expect(rows(story)).toEqual([
    { title: null, scenes: ["1 doc-a", "2 doc-b", "3 doc-c"] },
  ]);
});

test("runs of a book and chapter number scenes chapter.scene within the book", () => {
  const story = run(
    ...scene("a"),
    ...scene("b"),
    ...scene("c"),
    ...scene("d"),
    chapter("a", "One", "I"),
    chapter("b", "One", "I"),
    chapter("c", "One", "II"),
    chapter("d", "Two", "I"),
  );
  const view = manuscriptView(story, unplaced);
  expect(rows(story)).toEqual([
    { title: "One", scenes: ["1.1 doc-a", "1.2 doc-b", "2.1 doc-c"] },
    { title: "Two", scenes: ["1.1 doc-d"] },
  ]);
  expect(view.scenes.get("doc-c")?.chapterTitle).toBe("II");
  expect(view.books.map((book) => book.id)).toEqual(
    story.books.map((book) => book.id),
  );
});

test("a planned scene keeps its row and numbering before prose", () => {
  const story = run(...scene("a"), ...scene("sketch", false), ...scene("b"));
  expect(rows(story)).toEqual([
    { title: null, scenes: ["1 doc-a", "2 undefined", "3 doc-b"] },
  ]);
  expect([...manuscriptView(story, unplaced).scenes.keys()]).toEqual([
    "doc-a",
    "doc-b",
  ]);
});

test("a scene's time is its latest placed event, else the older timeline's", () => {
  const story = run(
    ...scene("a"),
    ...scene("b"),
    ...scene("c"),
    { type: "addEvent", id: "late", label: "Late", summary: "" },
    { type: "addEvent", id: "early", label: "Early", summary: "" },
    {
      type: "setPosition",
      event: "late",
      frame: "world",
      position: { start: 1203, end: 1204 },
    },
    {
      type: "setPosition",
      event: "early",
      frame: "world",
      position: { start: 900, end: 901 },
    },
    { type: "setSceneEvents", id: "a", depicts: ["late"] },
    { type: "setSceneEvents", id: "b", depicts: ["early"] },
  );
  const legacy: Position = {
    event: sceneEventId("doc-c"),
    frame: "world",
    start: 1210,
    end: 1211,
    precision: null,
    authority: { level: "asserted" },
  };
  const view = manuscriptView(story, {
    position: (event) => (event === legacy.event ? legacy : undefined),
  });
  const [a, b, c] = view.books[0]?.scenes ?? [];
  expect([a?.time?.start, b?.time?.start, c?.time?.start]).toEqual([
    1203, 900, 1210,
  ]);
  expect([a?.flashback, b?.flashback, c?.flashback]).toEqual([
    false,
    true,
    false,
  ]);
});

test("empty and blank chapters count before planned prose, without reordering root or book-direct scenes", () => {
  const story = run(
    { type: "addBook", id: "b", title: "" },
    { type: "addChapter", id: "empty", title: "", bookId: "b" },
    { type: "addChapter", id: "middle", title: "Same", bookId: "b" },
    { type: "addChapter", id: "last", title: "Same", bookId: "b" },
    ...scene("a", false),
    { type: "moveScene", id: "a", index: 0, bookId: "b", chapterId: "middle" },
    ...scene("direct", false),
    { type: "moveScene", id: "direct", index: 1, bookId: "b", chapterId: null },
    ...scene("root", false),
  );
  const view = manuscriptView(story, unplaced);
  expect(view.books.flatMap((b) => b.scenes.map((s) => s.id))).toEqual(
    story.scenes.map((s) => s.id),
  );
  expect(view.allScenes.get("a")?.position).toBe("2.1");
  expect(view.books[0]?.entries.map((e) => e.id)).toEqual([
    "empty",
    "middle",
    "direct",
    "last",
  ]);
  expect(view.allScenes.get("root")?.position).toBe("1");
  expect(view.scenes.size).toBe(0);
});

test("split runs and mismatched parents never reorder or duplicate scenes during sync", () => {
  const story = run(
    ...scene("a"),
    ...scene("b", false),
    ...scene("c"),
    { type: "addBook", id: "book", title: "Book" },
    { type: "addChapter", id: "chapter", title: "Chapter", bookId: "book" },
  );
  const inBook = { bookId: "book" };
  const inChapter = { ...inBook, chapterId: "chapter" };
  for (const membership of [
    [inBook, {}, inBook],
    [inChapter, inBook, inChapter],
    [{ chapterId: "chapter", bookId: "late" }, inBook, {}],
  ]) {
    const scenes = story.scenes.map((scene, i) => ({
      ...scene,
      ...membership[i],
    }));
    const incomplete = { ...story, scenes };
    const view = manuscriptView(incomplete, unplaced);
    expect(view.ungrouped).toBe(true);
    expect(view.books.flatMap((b) => b.scenes.map((s) => s.id))).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect([...view.scenes.keys()]).toEqual(["doc-a", "doc-c"]);
    expect(view.allScenes.get("b")?.position).toBe("2");
  }
  expect(manuscriptView(story, unplaced).ungrouped).toBe(false);
});
