import { expect, test } from "bun:test";
import { outlineOf } from "./outline";
import type { StoryTree, TreeNode } from "./records";

const node = (
  id: string,
  parent: string | null,
  more: Partial<TreeNode> = {},
): TreeNode => ({
  id,
  parent,
  direction: `Ask ${id}`,
  text: `Text ${id}.`,
  label: "",
  createdAt: 1,
  updatedAt: 1,
  prunedBy: null,
  recovered: false,
  ...more,
});
const tree = (...nodes: TreeNode[]): StoryTree => ({
  id: "t",
  title: "",
  createdAt: 1,
  removed: false,
  nodes,
  problems: [],
});
const drawn = (of: StoryTree, folds?: string[]) =>
  outlineOf(of, folds).map(
    ({ id, indent, continues, foldable }) =>
      `${"  ".repeat(indent)}${continues ? "|" : ""}${id}${foldable ? "+" : ""}`,
  );

test("a branch's start and a fork indent what follows, and the rest stays in one column", () => {
  const forked = tree(
    node("a", null),
    node("b", "a"),
    node("c", "b"),
    node("z", null),
    node("d", "b"),
    node("e", "c"),
    node("f", "e"),
  );
  expect(drawn(forked)).toEqual([
    "a+",
    "  b+",
    "    c+",
    "      e",
    "      |f",
    "    d",
    "z",
  ]);
  expect(outlineOf(forked).map(({ id, level }) => `${id}${level}`)).toEqual([
    "a1",
    "b2",
    "c3",
    "e4",
    "f5",
    "d3",
    "z1",
  ]);
});

test("a fold hides everything below it and still counts it", () => {
  const forked = tree(node("a", null), node("b", "a"), node("c", "b"));
  const rows = outlineOf(forked, ["a", "gone"]);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ folded: true, below: 2 });
});

test("a deleted branch has no rows, and a long story has them all", () => {
  expect(
    drawn(tree(node("a", null), node("b", "a", { prunedBy: "b" }))),
  ).toEqual(["a"]);
  const long = Array.from({ length: 20_000 }, (_, i) =>
    node(`n${i}`, i === 0 ? null : `n${i - 1}`),
  );
  const rows = outlineOf(tree(...long));
  expect(rows).toHaveLength(20_000);
  expect(rows.at(-1)).toMatchObject({ indent: 1, level: 20_000 });
});

test("versions of one idea, and pages that only go on, go by their text", () => {
  const versions = tree(
    node("a", null),
    node("b", "a", { direction: "A storm", text: "**Rain** came." }),
    node("c", "a", { direction: "A storm", text: "Wind first." }),
    node("d", "a", { direction: "A storm", text: "Hail.", label: "Mine" }),
    node("e", "c", { direction: "Continue.", text: "It blew all night." }),
  );
  expect(outlineOf(versions).map(({ name }) => name)).toEqual([
    "Ask a",
    "Rain came.",
    "Wind first.",
    "It blew all night.",
    "Mine",
  ]);
});

test("an idea nobody wrote sits under its page without making a fork", () => {
  const idea = (id: string, parent: string) => node(id, parent, { text: "" });
  const story = tree(
    node("a", null),
    node("b", "a"),
    node("c", "b"),
    idea("x", "b"),
    idea("y", "b"),
    node("d", "c"),
  );
  expect(drawn(story)).toEqual(["a+", "  b", "    x", "    y", "  |c", "  |d"]);
  // The line to the page above passes the ideas between them.
  expect(outlineOf(story).map(({ continues }) => continues)).toEqual([
    0, 0, 0, 0, 3, 1,
  ]);
  // One with something under it is a page of the story like any other.
  expect(drawn(tree(node("a", null), idea("b", "a"), node("c", "b")))).toEqual([
    "a+",
    "  b",
    "  |c",
  ]);
});
