/**
 * A story tree as the rows of an outline, the way a file tree lists folders.
 *
 * A story is mostly one page after another, and indenting each would walk a
 * long one off the side. So only the start of a branch and a fork indent what
 * follows them. The rest of a branch stays in one column, each page joined to
 * the one above by a line (`continues`). Ideas nobody has written yet are not
 * a fork: they sit right under their page, set in, and the branch goes on
 * below them.
 */
import { branchSizes, firstLine, isIdea, nodeName, shownNodes } from "./path";
import type { StoryTree, TreeNode } from "./records";

export interface OutlineRow {
  readonly id: string;
  readonly parent: string | null;
  readonly name: string;
  /** How far in it is drawn. */
  readonly indent: number;
  /** How deep it is in the tree, from 1. */
  readonly level: number;
  /**
   * How many rows up the page it goes on from is, in the same column; 0 when
   * it starts a column of its own.
   */
  readonly continues: number;
  /** Its place among what follows the same page, and how many there are. */
  readonly position: number;
  readonly siblings: number;
  /** How many rows are below it, folded away or not. */
  readonly below: number;
  /** What follows it is set in from it, so it can be folded. */
  readonly foldable: boolean;
  readonly folded: boolean;
}

export function outlineOf(
  tree: StoryTree,
  folds: readonly string[] = [],
): OutlineRow[] {
  const folded = new Set(folds);
  const sizes = branchSizes(tree);
  const children = new Map<string | null, TreeNode[]>();
  for (const node of shownNodes(tree)) {
    const beside = children.get(node.parent);
    if (beside) beside.push(node);
    else children.set(node.parent, [node]);
  }

  const unwritten = (node: TreeNode) => isIdea(node) && !children.has(node.id);
  for (const [of, all] of children)
    children.set(of, [
      ...all.filter(unwritten),
      ...all.filter((node) => !unwritten(node)),
    ]);

  const rows: OutlineRow[] = [];
  const waiting: {
    readonly of: string | null;
    readonly at: number;
    readonly indent: number;
    readonly level: number;
    readonly continues: boolean;
  }[] = [{ of: null, at: 0, indent: 0, level: 1, continues: false }];
  const drawnAt = new Map<string, number>();
  // A stack of its own, so a very long story can't run out of the engine's.
  for (let next = waiting.pop(); next; next = waiting.pop()) {
    const { of, at, indent, level } = next;
    const siblings = children.get(of) ?? [];
    const node = siblings[at];
    if (!node) continue;
    waiting.push({ ...next, at: at + 1 });
    const after = children.get(node.id)?.length ?? 0;
    const pages = (of: string | null) =>
      (children.get(of) ?? []).filter((each) => !unwritten(each)).length;
    // A first page, or one of several ways on, starts a branch.
    const starts = of === null || pages(of) > 1;
    const foldable = pages(node.id) > 1 || (after > 0 && starts);
    const idea = unwritten(node);
    drawnAt.set(node.id, rows.length);
    const row: OutlineRow = {
      id: node.id,
      parent: of,
      name: nodeName(node),
      indent: next.continues && idea ? indent + 1 : indent,
      level,
      continues:
        next.continues && !idea && of !== null
          ? rows.length - (drawnAt.get(of) ?? 0)
          : 0,
      position: at + 1,
      siblings: siblings.length,
      below: (sizes.get(node.id) ?? 1) - 1,
      foldable,
      folded: after > 0 && folded.has(node.id),
    };
    rows.push(row);
    if (after > 0 && !row.folded)
      waiting.push({
        of: node.id,
        at: 0,
        indent: indent + (foldable ? 1 : 0),
        level: level + 1,
        continues: !foldable,
      });
  }
  return named(tree, rows);
}

/**
 * Asking for one thing again gives rows of one name, so those say how their
 * text starts instead.
 */
function named(tree: StoryTree, rows: readonly OutlineRow[]): OutlineRow[] {
  const nodes = new Map(tree.nodes.map((node) => [node.id, node]));
  const key = ({ parent, name }: OutlineRow) => JSON.stringify([parent, name]);
  const times = new Map<string, number>();
  for (const row of rows) times.set(key(row), (times.get(key(row)) ?? 0) + 1);
  return rows.map((row) => {
    if (times.get(key(row)) === 1) return row;
    const node = nodes.get(row.id);
    const start = node?.label ? "" : firstLine(node?.text ?? "");
    return start ? { ...row, name: start } : row;
  });
}
