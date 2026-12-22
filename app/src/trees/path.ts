/**
 * Finding the way around a story tree. The writer is always at one node, and
 * the path from its first node to there is what the page shows and what a
 * request sends.
 */

import { nodeRecordId, type StoryTree, type TreeNode } from "./records";

/** The nodes the writer can see: everything but pruned branches. */
export const shownNodes = (tree: StoryTree): readonly TreeNode[] =>
  tree.nodes.filter((node) => node.prunedBy === null);

/** From the first node to `node`; empty for null or a node that isn't shown. */
export function pathTo(tree: StoryTree, node: string | null): TreeNode[] {
  const byId = new Map(shownNodes(tree).map((each) => [each.id, each]));
  const path: TreeNode[] = [];
  for (
    let at = node === null ? undefined : byId.get(node);
    at !== undefined;
    at = at.parent === null ? undefined : byId.get(at.parent)
  ) {
    path.push(at);
  }
  return path.reverse();
}

/** The nodes that continue from `node` (null: the first nodes), oldest first. */
export const branchesFrom = (tree: StoryTree, node: string | null) =>
  shownNodes(tree).filter(({ parent }) => parent === node);

/**
 * Where to go for the branch that starts at `node`: its newest node, so
 * moving between branches lands at the end of each.
 */
export function newestIn(tree: StoryTree, node: string): string {
  const inside = new Set([node]);
  let newest: TreeNode | undefined;
  // Every node comes after its parent.
  for (const each of shownNodes(tree)) {
    if (each.parent !== null && inside.has(each.parent)) inside.add(each.id);
    if (
      inside.has(each.id) &&
      (newest === undefined || each.createdAt >= newest.createdAt)
    ) {
      newest = each;
    }
  }
  return newest?.id ?? node;
}

/** Where a tree opens when the writer hasn't been in it: its newest node. */
export function newestNode(tree: StoryTree): string | null {
  const newest = shownNodes(tree).reduce<TreeNode | null>(
    (best, node) =>
      best === null || node.createdAt >= best.createdAt ? node : best,
    null,
  );
  return newest?.id ?? null;
}

const NAME_LENGTH = 60;

/** The start of `text` on one line, cut at a word. */
export function snippet(text: string, length = NAME_LENGTH): string {
  const line = text.replace(/\s+/g, " ").trim();
  const characters = [...line];
  if (characters.length <= length) return line;
  const cut = characters.slice(0, length).join("");
  return `${cut.slice(0, cut.lastIndexOf(" ") + 1).trimEnd() || cut}…`;
}

/** What to call a node: its direction, or its text when it has none. */
export const nodeName = (node: {
  readonly direction: string;
  readonly text: string;
}): string => snippet(node.direction) || snippet(node.text) || "Empty node";

/**
 * What to call a tree: the title the writer gave it, or else what it was
 * first asked for.
 */
export function treeName(tree: StoryTree): string {
  const title = tree.title?.trim();
  if (title) return title;
  const [first] = tree.nodes;
  return first ? nodeName(first) : "New story tree";
}

/** The edits another device made to the same record as `node`. */
export const keptCopiesOf = (tree: StoryTree, node: string) =>
  tree.problems.flatMap((problem) =>
    problem.kind === "edited_twice" &&
    problem.kept.kind === "node" &&
    problem.record === nodeRecordId(tree.id, node)
      ? [{ copy: problem.copy, writing: problem.kept }]
      : [],
  );
