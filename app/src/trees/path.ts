/**
 * Finding the way around a story tree. The writer is always at one node, and
 * the path from its first node to there is what the page shows and what a
 * request sends.
 */

import {
  branchOf,
  nodeRecordId,
  type StoryTree,
  type TreeNode,
} from "./records";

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

/**
 * Where to go when `node` and what follows it are deleted: the branch before
 * it, or else after it, or else the node it continued from.
 */
export function nextTo(tree: StoryTree, node: TreeNode): string | null {
  const beside = branchesFrom(tree, node.parent);
  const at = beside.findIndex(({ id }) => id === node.id);
  return (beside[at - 1] ?? beside[at + 1])?.id ?? node.parent;
}

/** What the model is asked for when the writer types nothing. */
export const GO_ON = "Continue.";

const NAME_LENGTH = 60;

/** The start of `text` on one line, cut at a word. */
export function snippet(text: string, length = NAME_LENGTH): string {
  const line = text.replace(/\s+/g, " ").trim();
  const characters = [...line];
  if (characters.length <= length) return line;
  const cut = characters.slice(0, length).join("");
  return `${cut.slice(0, cut.lastIndexOf(" ") + 1).trimEnd() || cut}…`;
}

/** How a text starts, without the marks that set it. */
export const firstLine = (text: string, length = NAME_LENGTH) =>
  snippet(text.slice(0, 400).replace(/[*_#`]+/g, ""), length);

/**
 * What to call a node: the label the writer gave it, or else its direction,
 * or its text when it has none or only says to go on.
 */
export const nodeName = (node: {
  readonly label?: string;
  readonly direction: string;
  readonly text: string;
}): string =>
  snippet(node.label ?? "") ||
  (node.direction === GO_ON ? firstLine(node.text) : "") ||
  snippet(node.direction) ||
  firstLine(node.text) ||
  "Empty piece";

/**
 * Names for nodes listed together. Results of one direction share a name, so
 * those also say how their text begins.
 */
export function namesApart(nodes: readonly TreeNode[]): string[] {
  const names = nodes.map(nodeName);
  return nodes.map((node, index) => {
    const name = names[index] as string;
    const text = firstLine(node.text, 40);
    return text &&
      text !== name &&
      names.indexOf(name) !== names.lastIndexOf(name)
      ? `${name} (${text})`
      : name;
  });
}

/** `count` nodes, in the writer's words. */
export const nodeCount = (count: number): string =>
  count === 1 ? "1 piece" : `${count.toLocaleString("en")} pieces`;

/** How many nodes the writer sees in each branch, its first node included. */
export function branchSizes(tree: StoryTree): ReadonlyMap<string, number> {
  const sizes = new Map<string, number>();
  // Every node comes after its parent, so backwards each is complete.
  for (const { id, parent } of [...shownNodes(tree)].reverse()) {
    const size = (sizes.get(id) ?? 0) + 1;
    sizes.set(id, size);
    if (parent !== null) sizes.set(parent, (sizes.get(parent) ?? 0) + size);
  }
  return sizes;
}

/** A pruned branch, as the writer may bring it back. */
export interface PrunedBranch {
  readonly node: TreeNode;
  /** How many nodes restoring it shows again. */
  readonly count: number;
  /** Branches inside it that were pruned on their own, and stay pruned. */
  readonly inside: number;
  /** Nodes in it with a second device's text waiting for a choice. */
  readonly editedTwice: number;
  /** Nodes another device added to it after it was pruned. */
  readonly added: number;
}

/**
 * The pruned branches that restoring would show. One inside another waits
 * until the outer one is back.
 */
export function prunedBranches(tree: StoryTree): PrunedBranch[] {
  const byId = new Map(tree.nodes.map((node) => [node.id, node]));
  return tree.nodes.flatMap((node) => {
    const above = node.parent === null ? undefined : byId.get(node.parent);
    if (node.prunedBy !== node.id || (above && above.prunedBy !== null))
      return [];
    const branch = branchOf(tree, node.id).map((id) => byId.get(id));
    return [
      {
        node,
        count: branch.filter((each) => each?.prunedBy === node.id).length,
        inside: branch.filter(
          (each) => each?.prunedBy === each?.id && each?.id !== node.id,
        ).length,
        editedTwice: branch.filter(
          (each) => each && keptCopiesOf(tree, each.id).length > 0,
        ).length,
        added: tree.problems.filter(
          (problem) =>
            problem.kind === "added_to_pruned_branch" &&
            problem.prunedBy === node.id,
        ).length,
      },
    ];
  });
}

/**
 * What to call a tree: the title the writer gave it, or else what it was
 * first asked for.
 */
export function treeName(tree: StoryTree): string {
  const title = tree.title?.trim();
  if (title) return title;
  const [first] = tree.nodes;
  return first
    ? nodeName({ direction: first.direction, text: first.text })
    : "New story tree";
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
