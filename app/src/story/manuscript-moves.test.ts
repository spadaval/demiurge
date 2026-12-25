import { expect, test } from "bun:test";
import {
  type ManuscriptNode,
  manuscriptTree,
  withoutScenes,
  withTree,
} from "~/story/arrangement";
import { applyStoryCommands, type StoryCommand } from "~/story/commands";
import { containerProblem, siblingsInOrder } from "~/story/containers";
import { newStory, type Story } from "~/story/story";
import { activeStory, canonicalStory } from "~/story/trash";
import {
  addContainer,
  type Direction,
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
  // IDs are only unique among records of one kind.
  const twins = build("One[I(a) One(b)]");
  expect(
    placeContainer(twins, chapter("One"), book("One"), "start"),
  ).toHaveLength(1);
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

test("a scene leaving a chapter goes above its heading, and on to the top", () => {
  let story = build("a X(b) c");
  for (const outline of ["a b X() c", "b a X() c"]) {
    story = run(story, step(story, scene("b"), "up"));
    expect(show(story)).toBe(outline);
  }
  expect(step(story, scene("b"), "up")).toBeNull();
  for (const outline of ["a b X() c", "a X(b) c", "a X() b c", "a X() c b"]) {
    story = run(story, step(story, scene("b"), "down"));
    expect(show(story)).toBe(outline);
  }
  expect(step(story, scene("b"), "down")).toBeNull();
  // The headings of a book emptied with it are left behind too.
  story = build("a One[X(b)] c");
  expect(show(run(story, step(story, scene("b"), "up")))).toBe(
    "a b One[X()] c",
  );
});

test("a move is refused on a manuscript other than the one it was planned on", () => {
  const story = build("a X(b) c");
  const planned = step(story, scene("b"), "up") ?? [];
  const meanwhile = run(story, step(story, scene("c"), "up"));
  expect(applyStoryCommands(meanwhile, planned).isErr()).toBe(true);
});

/** The same numbers for a seed on every run (mulberry32). */
function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A story of random shape, and the units in it. Odd seeds trash some scenes. */
function randomStory(seed: number) {
  const next = random(seed);
  const upTo = (n: number) => Math.floor(next() * n);
  const units: Unit[] = [];
  const made = (
    kind: Unit["kind"],
    children: () => ManuscriptNode[] = () => [],
  ): ManuscriptNode => {
    const unit = { kind, id: `${kind[0]}${units.length}` };
    units.push(unit);
    return { ...unit, children: children() };
  };
  const several = (n: number, one: () => ManuscriptNode) =>
    Array.from({ length: upTo(n) }, one);
  const newScene = () => made("scene");
  const newChapter = () => made("chapter", () => several(4, newScene));
  const tree = several(6, () => {
    const which = next();
    if (which < 0.35) return newScene();
    if (which < 0.65) return newChapter();
    return made("book", () =>
      several(4, () => (next() < 0.35 ? newScene() : newChapter())),
    );
  });
  const loose = run(
    newStory(""),
    units.map(
      ({ kind, id }): StoryCommand =>
        kind === "scene"
          ? { type: "addScene", id, title: id, summary: "" }
          : kind === "book"
            ? { type: "addBook", id, title: id }
            : { type: "addChapter", id, title: id, bookId: null },
    ),
  );
  const story = withTree(loose, tree);
  if (!story) throw Error(`No story for seed ${seed}`);
  const trashed = units.filter(
    ({ kind }) => kind === "scene" && seed % 2 === 1 && next() < 0.4,
  );
  return {
    story: run(
      story,
      trashed.map(({ id }) => ({ type: "removeScene", id })),
    ),
    units: units.filter((unit) => !trashed.includes(unit)),
  };
}

/** The order the writer sees; checked to be the stored one without Trash. */
function seen(story: Story): string {
  const active = activeStory(story);
  const text = show(active);
  expect(JSON.stringify(manuscriptTree(active))).toBe(
    JSON.stringify(
      withoutScenes(
        manuscriptTree(story),
        new Set(active.scenes.map((s) => s.id)),
      ),
    ),
  );
  return text;
}

/** Scenes, headings and their ends in reading order; a book's own scene too. */
const tokens = (text: string) => text.match(/\w+[[(]?|[\])]/g) ?? [];

test("over random manuscripts, half with scenes in Trash, a key held down reaches the end and loses nothing", () => {
  for (let seed = 0; seed < 80; seed++) {
    const { story, units } = randomStory(seed);
    const ids = story.scenes.map((s) => s.id).sort();
    for (const unit of units)
      for (const direction of ["up", "down"] as Direction[]) {
        const where = `seed ${seed}, ${unit.id} ${direction}, ${seen(story)}`;
        const name = (text: string) =>
          tokens(text).findIndex((t) => t.replace(/[[(]$/, "") === unit.id);
        let now = story;
        let steps = 0;
        for (;;) {
          // The sidebar plans on what it shows; that must not matter.
          const planned = step(activeStory(now), unit, direction);
          if (planned === null) break;
          expect(planned.length, where).toBe(1);
          const [command] = planned;
          if (command?.type !== "arrangeManuscript") throw Error(where);
          const before = seen(now);
          const next = run(now, planned);
          const after = seen(next);
          // Planned is stored, canonically and as shown.
          expect(
            next.scenes.map((s) => s.id),
            where,
          ).toEqual(command.to.scenes.map((s) => s.id));
          expect(next.scenes.map((s) => s.id).sort(), where).toEqual(ids);
          expect(containerProblem(next), where).toBeUndefined();
          expect(next.trash, where).toEqual(story.trash);
          // Always onward, so no state can come round again.
          if (direction === "down")
            expect(name(after), where).toBeGreaterThan(name(before));
          else expect(name(after), where).toBeLessThan(name(before));
          // And back, unless the loose run it left had nothing else in it.
          const back = step(next, unit, direction === "up" ? "down" : "up");
          const returned = back === null ? null : seen(run(next, back));
          if (returned !== before)
            expect(leftNothing(now, unit), where).toBe(true);
          now = next;
          if (++steps > 100) throw Error(`Never ends: ${where}`);
        }
        expect(atEnd(now, unit, direction), `${where} → ${seen(now)}`).toBe(
          true,
        );
      }
  }
});

/** Whether a scene stands alone between headings, so its place goes with it. */
function leftNothing(story: Story, unit: Unit): boolean {
  if (unit.kind !== "scene") return false;
  const active = activeStory(story);
  const at = active.scenes.find((s) => s.id === unit.id);
  if (!at || at.chapterId !== undefined) return false;
  const list = siblingsInOrder(active, at.bookId);
  const i = list.findIndex((s) => s.id === unit.id);
  return list[i - 1]?.kind !== "scene" && list[i + 1]?.kind !== "scene";
}

/** No place is left that way: nothing beyond it but what holds it. */
function atEnd(story: Story, unit: Unit, direction: Direction): boolean {
  const active = activeStory(canonicalStory(story));
  const edge = direction === "up" ? 0 : -1;
  const isEdge = (list: readonly { id: string }[], id: string | undefined) =>
    list.at(edge)?.id === id;
  if (unit.kind === "book") return isEdge(siblingsInOrder(active), unit.id);
  if (unit.kind === "chapter") {
    const bookId = active.chapters.find((c) => c.id === unit.id)?.bookId;
    return (
      isEdge(siblingsInOrder(active, bookId), unit.id) &&
      (bookId === undefined ||
        isEdge(
          siblingsInOrder(active).filter((u) => u.kind === "book"),
          bookId,
        ))
    );
  }
  const beyond = tokens(show(active)).filter((t) => !/^[\])]$/.test(t));
  const at = beyond.indexOf(unit.id);
  // Only headings that hold it can come before it, and nothing after it.
  return direction === "down"
    ? at === beyond.length - 1
    : beyond.slice(0, at).every((t) => /[[(]$/.test(t)) &&
        active.scenes[0]?.id === unit.id;
}

test("over random manuscripts, a drop puts a unit where the line shows or refuses", () => {
  for (let seed = 0; seed < 80; seed++) {
    const { story, units } = randomStory(seed);
    for (const unit of units)
      for (const target of units)
        for (const drop of ["before", "after"] as const) {
          const planned =
            unit.kind === "scene"
              ? target.kind === "scene"
                ? placeScene(story, unit.id, { beside: target.id, drop })
                : null
              : placeContainer(
                  story,
                  { ...unit, kind: unit.kind },
                  target,
                  drop,
                );
          if (planned === null) continue;
          const next = run(story, planned);
          const text = seen(next);
          const parent = (id: string) =>
            [undefined, ...activeStory(next).books.map((b) => b.id)]
              .map((b) => siblingsInOrder(activeStory(next), b))
              .concat([
                ...activeStory(next).chapters.map((c) =>
                  activeStory(next)
                    .scenes.filter((s) => s.chapterId === c.id)
                    .map((s) => ({
                      kind: "scene" as const,
                      id: s.id,
                      position: 0,
                      order: 0,
                      empty: false,
                    })),
                ),
              ])
              .find((list) => list.some((u) => u.id === id)) ?? [];
          const list = parent(target.id).map((u) => u.id);
          expect(
            list[list.indexOf(target.id) + (drop === "after" ? 1 : -1)],
            `seed ${seed}: ${unit.id} ${drop} ${target.id} → ${text}`,
          ).toBe(unit.id);
        }
  }
});
