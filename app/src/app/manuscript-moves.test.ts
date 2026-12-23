import { expect, test } from "bun:test";
import { applyStoryCommands, type StoryCommand } from "~/story/commands";
import { containerProblem, siblingsInOrder } from "~/story/containers";
import { newStory, type Story } from "~/story/story";
import {
  addContainer,
  placeContainer,
  placeScene,
  step,
  type Unit,
} from "./manuscript-moves";

const run = (story: Story, commands: readonly StoryCommand[] | null) => {
  if (!commands) throw Error("No such move");
  return applyStoryCommands(story, commands)._unsafeUnwrap().story;
};

/** "One[I(a b) II() III(c)] Two[V(d) e] loose" and back. */
function build(outline: string): Story {
  let story = newStory("");
  let bookId: string | null = null;
  let chapterId: string | null = null;
  let order = 0;
  const books: Story["books"] = [];
  const chapters: Story["chapters"] = [];
  const scenes: Story["scenes"] = [];
  const base = { synopsis: "", notes: "" };
  /** Empty headings waiting for the next scene to anchor to. */
  let waiting: {
    order: number;
    beforeSceneId?: string;
    bookId?: string;
  }[] = [];
  for (const [, open, close, word] of outline.matchAll(
    /(\w+[[(])|([\])])|(\w+)/g,
  )) {
    if (open) {
      const id = open.slice(0, -1);
      const heading = { id, title: id, ...base, order: order++ };
      waiting.push(heading);
      if (open.endsWith("[")) {
        bookId = id;
        books.push(heading);
      } else {
        chapterId = id;
        const chapter = { ...heading, ...(bookId ? { bookId } : {}) };
        waiting[waiting.length - 1] = chapter;
        chapters.push(chapter);
      }
    } else if (close) {
      if (close === "]") {
        waiting = waiting.filter((c) => c.bookId !== bookId);
        bookId = null;
      } else chapterId = null;
    } else if (word) {
      for (const heading of waiting) heading.beforeSceneId = word;
      waiting = [];
      story = applyStoryCommands(story, [
        { type: "addScene", id: word, title: word, summary: "" },
      ])._unsafeUnwrap().story;
      const scene = story.scenes.at(-1);
      if (!scene) throw Error("No scene");
      scenes.push({
        ...scene,
        ...(bookId ? { bookId } : {}),
        ...(chapterId ? { chapterId } : {}),
      });
    }
  }
  return { ...story, books, chapters, scenes };
}
function show(story: Story, bookId?: string): string {
  expect(containerProblem(story)).toBeUndefined();
  return siblingsInOrder(story, bookId)
    .map(({ kind, id }) =>
      kind === "scene"
        ? id
        : kind === "book"
          ? `${id}[${show(story, id)}]`
          : `${id}(${story.scenes
              .filter((s) => s.chapterId === id)
              .map((s) => s.id)
              .join(" ")})`,
    )
    .join(" ");
}

const START = "One[I(a b) II() III(c)] Two[V(d) e] Three[]";
const scene = (id: string): Unit => ({ kind: "scene", id });
const chapter = (id: string) => ({ kind: "chapter" as const, id });
const book = (id: string) => ({ kind: "book" as const, id });

test("the outline helper reads back what it builds", () => {
  for (const outline of [START, "x I(a) y", "A[] B[] C[]", "I() II(a) III()"])
    expect(show(build(outline))).toBe(outline);
});

test("a scene steps within its chapter, then into the next heading, empty or not", () => {
  let story = build(START);
  const walk = [
    "One[I(b a) II() III(c)] Two[V(d) e] Three[]",
    "One[I(b) II(a) III(c)] Two[V(d) e] Three[]",
    "One[I(b) II() III(a c)] Two[V(d) e] Three[]",
    "One[I(b) II() III(c a)] Two[V(d) e] Three[]",
    "One[I(b) II() III(c)] Two[V(a d) e] Three[]",
    "One[I(b) II() III(c)] Two[V(d a) e] Three[]",
    "One[I(b) II() III(c)] Two[V(d) a e] Three[]",
    "One[I(b) II() III(c)] Two[V(d) e a] Three[]",
    "One[I(b) II() III(c)] Two[V(d) e] Three[a]",
  ];
  for (const outline of walk) {
    story = run(story, step(story, scene("a"), "down"));
    expect(show(story)).toBe(outline);
  }
  expect(step(story, scene("a"), "down")).toBeNull();
  for (const outline of walk.slice(0, -1).reverse()) {
    story = run(story, step(story, scene("a"), "up"));
    expect(show(story)).toBe(outline);
  }
});

test("a chapter's only scene leaves the chapter where it was", () => {
  const story = build("I(a) II(b)");
  expect(show(run(story, step(story, scene("a"), "down")))).toBe("I() II(a b)");
  expect(show(run(story, step(story, scene("b"), "up")))).toBe("I(a b) II()");
  expect(step(story, scene("b"), "down")).toBeNull();
});

test("a chapter steps past full and empty chapters, then into the next book", () => {
  let story = build(START);
  for (const outline of [
    "One[II() I(a b) III(c)] Two[V(d) e] Three[]",
    "One[II() III(c) I(a b)] Two[V(d) e] Three[]",
    "One[II() III(c)] Two[I(a b) V(d) e] Three[]",
    "One[II() III(c)] Two[V(d) I(a b) e] Three[]",
    "One[II() III(c)] Two[V(d) e I(a b)] Three[]",
    "One[II() III(c)] Two[V(d) e] Three[I(a b)]",
  ]) {
    story = run(story, step(story, chapter("I"), "down"));
    expect(show(story)).toBe(outline);
  }
  expect(step(story, chapter("I"), "down")).toBeNull();
  story = run(build(START), step(build(START), chapter("II"), "up"));
  expect(show(story)).toBe("One[II() I(a b) III(c)] Two[V(d) e] Three[]");
});

test("books step past each other with all they hold", () => {
  let story = build(START);
  story = run(story, step(story, book("One"), "down"));
  expect(show(story)).toBe("Two[V(d) e] One[I(a b) II() III(c)] Three[]");
  story = run(story, step(story, book("Three"), "up"));
  expect(show(story)).toBe("Two[V(d) e] Three[] One[I(a b) II() III(c)]");
  expect(step(story, book("Two"), "up")).toBeNull();
});

test("drops go where the line shows", () => {
  const story = build(START);
  const placed = (
    unit: ReturnType<typeof chapter> | ReturnType<typeof book>,
    target: Unit,
    drop: "before" | "after" | "start" | "end",
  ) => show(run(story, placeContainer(story, unit, target, drop)));
  expect(placed(chapter("III"), chapter("I"), "before")).toBe(
    "One[III(c) I(a b) II()] Two[V(d) e] Three[]",
  );
  expect(placed(chapter("I"), chapter("II"), "after")).toBe(
    "One[II() I(a b) III(c)] Two[V(d) e] Three[]",
  );
  expect(placed(chapter("II"), chapter("V"), "before")).toBe(
    "One[I(a b) III(c)] Two[II() V(d) e] Three[]",
  );
  expect(placed(chapter("I"), book("Three"), "end")).toBe(
    "One[II() III(c)] Two[V(d) e] Three[I(a b)]",
  );
  expect(placed(book("Three"), book("One"), "before")).toBe(
    "Three[] One[I(a b) II() III(c)] Two[V(d) e]",
  );
  // A book never goes in anything, and nothing goes beside itself.
  expect(placeContainer(story, book("One"), book("Two"), "end")).toBeNull();
  expect(placeContainer(story, book("One"), book("One"), "after")).toBeNull();
  expect(
    show(run(story, placeScene(story, "a", { beside: "d", drop: "after" }))),
  ).toBe("One[I(b) II() III(c)] Two[V(d a) e] Three[]");
  expect(
    show(
      run(
        story,
        placeScene(story, "d", {
          home: { bookId: "One", chapterId: "II" },
          drop: "end",
        }),
      ),
    ),
  ).toBe("One[I(a b) II(d) III(c)] Two[V() e] Three[]");
  expect(placeScene(story, "a", { beside: "b", drop: "before" })).toEqual([]);
});

test("new chapters and books go to the end, or directly after another", () => {
  const story = build(START);
  const add = (
    unit: ReturnType<typeof chapter> | ReturnType<typeof book>,
    where: { bookId?: string; after?: string },
  ) => show(run(story, addContainer(story, unit, where)));
  expect(add(chapter("N"), { bookId: "One" })).toBe(
    "One[I(a b) II() III(c) N()] Two[V(d) e] Three[]",
  );
  expect(add(chapter("N"), { bookId: "One", after: "I" })).toBe(
    "One[I(a b) N() II() III(c)] Two[V(d) e] Three[]",
  );
  expect(add(chapter("N"), { bookId: "One", after: "II" })).toBe(
    "One[I(a b) II() N() III(c)] Two[V(d) e] Three[]",
  );
  expect(add(book("N"), {})).toBe(
    "One[I(a b) II() III(c)] Two[V(d) e] Three[] N[]",
  );
  expect(add(book("N"), { after: "One" })).toBe(
    "One[I(a b) II() III(c)] N[] Two[V(d) e] Three[]",
  );
});
