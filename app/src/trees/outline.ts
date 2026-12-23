/**
 * A story tree as the rows of an outline, the way a file tree lists folders.
 *
 * A story is mostly one piece after another, and indenting each would walk a
 * long one off the side. So only the start of a branch and a fork indent what
 * follows them. The rest of a branch stays in one column, each piece joined
 * to the one above by a line (`continues`).
 */
import { branchSizes, firstLine, nodeName, shownNodes } from "./path";
import type { StoryTree, TreeNode } from "./records";

export interface OutlineRow {
  readonly id: string;
  readonly parent: string | null;
  readonly name: string;
  /** How far in it is drawn. */
  readonly indent: number;
  /** How deep it is in the tree, from 1. */
  readonly level: number;
  /** It follows the row right above it, in the same column. */
  readonly continues: boolean;
  /** Its place among the pieces that follow the same one, and how many. */
  readonly position: number;
  readonly siblings: number;
  /** How many pieces are below it, folded away or not. */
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

  const rows: OutlineRow[] = [];
  const waiting: {
    readonly of: string | null;
    readonly at: number;
    readonly indent: number;
    readonly level: number;
    readonly continues: boolean;
  }[] = [{ of: null, at: 0, indent: 0, level: 1, continues: false }];
  // A stack of its own, so a very long story can't run out of the engine's.
  for (let next = waiting.pop(); next; next = waiting.pop()) {
    const { of, at, indent, level } = next;
    const siblings = children.get(of) ?? [];
    const node = siblings[at];
    if (!node) continue;
    waiting.push({ ...next, at: at + 1 });
    const after = children.get(node.id)?.length ?? 0;
    // A first piece, or one of several ways on, starts a branch.
    const starts = of === null || siblings.length > 1;
    const foldable = after > 1 || (after > 0 && starts);
    const row: OutlineRow = {
      id: node.id,
      parent: of,
      name: nodeName(node),
      indent,
      level,
      continues: next.continues,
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
