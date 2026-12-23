import { expect, test } from "bun:test";
import {
  branchesFrom,
  branchSizes,
  keptCopiesOf,
  namesApart,
  newestIn,
  newestNode,
  nodeName,
  pathTo,
  prunedBranches,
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
  label: "",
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
  expect(nodeName({ direction: "", text: "" })).toBe("Empty piece");
  expect(nodeName(node("a", null, 1, { label: " Bells " }))).toBe("Bells");
  // Naming its first node doesn't rename the tree.
  const [first, ...rest] = TREE.nodes;
  const named = { ...(first as TreeNode), label: "Bells" };
  expect(treeName({ ...TREE, nodes: [named, ...rest] })).toBe("Ask a");
  expect(snippet("one two three", 9)).toBe("one two…");
  expect(snippet("🌊".repeat(5), 3)).toBe("🌊🌊🌊…");
});

test("results of one direction are told apart by how their text begins", () => {
  expect(
    namesApart([
      node("a", null, 1),
      node("b", null, 2, { direction: "Ask a" }),
      node("c", null, 3),
      node("d", null, 4, { direction: "Ask a", text: "" }),
    ]),
  ).toEqual(["Ask a (Text a)", "Ask a (Text b)", "Ask c", "Ask a"]);
});

test("a branch's size counts what the writer sees in it", () => {
  expect(Object.fromEntries(branchSizes(TREE))).toEqual({
    a: 4,
    b: 2,
    c: 1,
    d: 1,
    f: 1,
  });
});

test("pruned branches say what restoring brings back and what waits inside", () => {
  const tree: StoryTree = {
    ...TREE,
    nodes: [
      node("a", null, 1),
      node("b", "a", 2, { prunedBy: "b" }),
      node("c", "b", 3, { prunedBy: "b" }),
      node("d", "b", 4, { prunedBy: "d" }),
      node("e", "d", 5, { prunedBy: "d" }),
      node("f", null, 6, { prunedBy: "f" }),
    ],
    problems: [
      {
        kind: "edited_twice",
        record: "t/node/c",
        copy: "t/copy/1",
        kept: { kind: "node", node: "c", direction: "", text: "Else" },
      },
      { kind: "added_to_pruned_branch", node: "c", prunedBy: "b" },
    ],
  };
  expect(
    prunedBranches(tree).map(({ node: { id }, ...rest }) => [id, rest]),
  ).toEqual([
    ["b", { count: 2, inside: 1, editedTwice: 1, added: 1 }],
    ["f", { count: 1, inside: 0, editedTwice: 0, added: 0 }],
  ]);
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
