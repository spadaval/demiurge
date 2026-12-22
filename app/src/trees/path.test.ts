import { expect, test } from "bun:test";
import {
  branchesFrom,
  keptCopiesOf,
  newestIn,
  newestNode,
  nodeName,
  pathTo,
  snippet,
  treeName,
} from "./path";
import type { StoryTree, TreeNode } from "./records";

const node = (
  id: string,
  parent: string | null,
  createdAt: number,
  more: Partial<TreeNode> = {},
): TreeNode => ({
  id,
  parent,
  recovered: false,
  direction: `Ask ${id}`,
  text: `Text ${id}`,
  createdAt,
  updatedAt: createdAt,
  prunedBy: null,
  ...more,
});

/** a (b (d), c (e, pruned)) and f. */
const TREE: StoryTree = {
  id: "t",
  title: "",
  createdAt: 1,
  removed: false,
  nodes: [
    node("a", null, 1),
    node("b", "a", 2),
    node("d", "b", 9),
    node("c", "a", 3),
    node("e", "c", 20, { prunedBy: "e" }),
    node("f", null, 4),
  ],
  problems: [],
};
const ids = (nodes: readonly TreeNode[]) => nodes.map(({ id }) => id);

test("a path holds a node and its ancestors, and never a pruned node", () => {
  expect(ids(pathTo(TREE, "d"))).toEqual(["a", "b", "d"]);
  expect(ids(pathTo(TREE, "c"))).toEqual(["a", "c"]);
  expect(pathTo(TREE, "e")).toEqual([]);
  expect(pathTo(TREE, "gone")).toEqual([]);
  expect(pathTo(TREE, null)).toEqual([]);
});

test("branches are listed oldest first, and moving to one lands on its newest node", () => {
  expect(ids(branchesFrom(TREE, "a"))).toEqual(["b", "c"]);
  expect(ids(branchesFrom(TREE, null))).toEqual(["a", "f"]);
  expect(newestIn(TREE, "b")).toBe("d");
  expect(newestIn(TREE, "c")).toBe("c");
  expect(newestNode(TREE)).toBe("d");
  expect(newestNode({ ...TREE, nodes: [] })).toBeNull();
});

test("trees and nodes without a name of their own are called by their words", () => {
  expect(treeName({ ...TREE, title: " Salt " })).toBe("Salt");
  expect(treeName(TREE)).toBe("Ask a");
  expect(treeName({ ...TREE, title: null, nodes: [] })).toBe("New story tree");
  expect(nodeName({ direction: "  ", text: "By\nhand" })).toBe("By hand");
  expect(nodeName({ direction: "", text: "" })).toBe("Empty node");
  expect(snippet("one two three", 9)).toBe("one two…");
  expect(snippet("🌊".repeat(5), 3)).toBe("🌊🌊🌊…");
});

test("a node's kept copies are its own", () => {
  const kept = {
    kind: "node",
    node: "b",
    direction: "",
    text: "Else",
  } as const;
  const tree: StoryTree = {
    ...TREE,
    problems: [
      { kind: "edited_twice", record: "t/node/b", copy: "t/copy/1", kept },
    ],
  };
  expect(keptCopiesOf(tree, "b")).toEqual([
    { copy: "t/copy/1", writing: kept },
  ]);
  expect(keptCopiesOf(tree, "a")).toEqual([]);
});
