import { expect, test } from "bun:test";
import { applyStoryCommand, type StoryCommand } from "./commands";
import { numberedScene, storyNumbers } from "./scene-numbers";
import { newStory, type Story } from "./story";

const built = (commands: StoryCommand[]) =>
  commands.reduce<Story>(
    (story, command) => applyStoryCommand(story, command)._unsafeUnwrap().story,
    newStory("Test"),
  );
const scene = (
  id: string,
  index: number,
  at: { bookId: string; chapterId: string | null } | object = {},
): StoryCommand[] => [
  { type: "addScene", id, title: id, summary: "" },
  { type: "moveScene", id, index, ...at },
];

test("a scene goes by its chapter's place and its own, and one in no chapter by a plain count of its own", () => {
  const story = built([
    { type: "addBook", id: "b", title: "Book" },
    { type: "addChapter", id: "one", title: "I", bookId: "b" },
    { type: "addChapter", id: "two", title: "II", bookId: "b" },
    ...scene("first", 0, { bookId: "b", chapterId: "one" }),
    ...scene("second", 1, { bookId: "b", chapterId: "two" }),
    ...scene("third", 2, { bookId: "b", chapterId: "two" }),
    ...scene("after", 3, { bookId: "b", chapterId: null }),
  ]);
  const { scenes, chapters } = storyNumbers(story);
  expect(Object.fromEntries(scenes)).toEqual({
    first: "1.1",
    second: "2.1",
    third: "2.2",
    after: "1",
  });
  expect(Object.fromEntries(chapters)).toEqual({ one: "1", two: "2" });
  expect(story.scenes.map((s) => numberedScene(story, s))).toEqual([
    "1.1 first",
    "2.1 second",
    "2.2 third",
    "1 after",
  ]);
  // The same story is numbered once.
  expect(storyNumbers(story)).toBe(storyNumbers(story));
});

test("a scene with no title is still named, and one that isn't in the story has no number", () => {
  const story = built(scene("s", 0));
  const [only] = story.scenes;
  if (!only) throw new Error("No scene");
  expect(numberedScene(story, { ...only, title: " " })).toBe(
    "1 Untitled scene",
  );
  expect(numberedScene(story, { ...only, id: "gone" })).toBe("s");
});
