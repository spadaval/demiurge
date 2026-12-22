/**
 * Where each node of a story tree goes when the whole tree is drawn: first
 * nodes in a row at the top, what continues from a node below it, and every
 * branch as close to its neighbour as their shapes allow. It places boxes of
 * one size and knows nothing else about them, so another arrangement can
 * replace it without touching what draws the tree.
 */

export interface LayoutNode {
  readonly id: string;
  readonly parent: string | null;
}

export interface LayoutSize {
  readonly width: number;
  readonly height: number;
  /** Between neighbours in a row. */
  readonly gap: number;
  /** Between a node and what is below it. */
  readonly drop: number;
}

export interface Placed {
  readonly x: number;
  readonly y: number;
  /** 0 for a first node. */
  readonly depth: number;
}

export interface TreeLayout {
  /** The top left corner of each node. */
  readonly at: ReadonlyMap<string, Placed>;
  readonly width: number;
  readonly height: number;
}

/**
 * The outline of a branch: how far left and right it reaches at each depth.
 * The rows are kept deepest first, so putting a node on top is a push, and
 * `shift` moves the whole outline, so neither copies it. That keeps a long
 * path from costing the square of its length.
 */
interface Outline {
  readonly left: number[];
  readonly right: number[];
  shift: number;
}

/** `rows[depth]`, for rows kept deepest first. */
const row = (rows: number[], depth: number) =>
  rows[rows.length - 1 - depth] as number;

/** Puts `next` to the right of `outline`, and answers how far it moved. */
function beside(
  outline: Outline,
  next: Outline,
  space: number,
): { readonly outline: Outline; readonly moved: number } {
  const shared = Math.min(outline.left.length, next.left.length);
  let moved = Number.NEGATIVE_INFINITY;
  for (let depth = 0; depth < shared; depth++) {
    moved = Math.max(
      moved,
      row(outline.right, depth) +
        outline.shift +
        space -
        (row(next.left, depth) + next.shift),
    );
  }
  next.shift += moved;
  // Keep the deeper one, and write the other's side over the shared rows.
  const deeper = outline.left.length >= next.left.length ? outline : next;
  const [from, to] =
    deeper === outline
      ? [next.right, outline.right]
      : [outline.left, next.left];
  const by = (deeper === outline ? next : outline).shift - deeper.shift;
  for (let depth = 0; depth < shared; depth++) {
    to[to.length - 1 - depth] = row(from, depth) + by;
  }
  return { outline: deeper, moved };
}

/** `nodes` must hold each node after its parent, with siblings in order. */
export function layoutTree(
  nodes: readonly LayoutNode[],
  size: LayoutSize,
): TreeLayout {
  const space = size.width + size.gap;
  const below = new Map<string | null, string[]>();
  for (const { id, parent } of nodes) {
    const siblings = below.get(parent);
    if (siblings) siblings.push(id);
    else below.set(parent, [id]);
  }

  /** How far each node is to the right of its parent. */
  const offset = new Map<string, number>();
  const outlines = new Map<string, Outline>();
  /** Sets a row of branches side by side, and answers their middle. */
  const settle = (ids: readonly string[]) => {
    let whole: Outline | undefined;
    const middles: number[] = [];
    for (const id of ids) {
      const next = outlines.get(id) as Outline;
      outlines.delete(id);
      const middle = row(next.left, 0) + next.shift;
      if (whole === undefined) {
        whole = next;
        middles.push(middle);
      } else {
        const placed = beside(whole, next, space);
        whole = placed.outline;
        middles.push(middle + placed.moved);
      }
    }
    const centre = ((middles[0] ?? 0) + (middles.at(-1) ?? 0)) / 2;
    ids.forEach((id, index) => {
      offset.set(id, (middles[index] as number) - centre);
    });
    return { whole, centre };
  };
  // Backwards, so what is below a node is settled before it is.
  for (let index = nodes.length - 1; index >= 0; index--) {
    const { id } = nodes[index] as LayoutNode;
    const { whole, centre } = settle(below.get(id) ?? []);
    const outline = whole ?? { left: [], right: [], shift: 0 };
    outline.left.push(centre - outline.shift);
    outline.right.push(centre - outline.shift);
    outlines.set(id, outline);
  }
  const { whole, centre } = settle(below.get(null) ?? []);
  if (whole === undefined) return { at: new Map(), width: 0, height: 0 };

  const least = (
    rows: readonly number[],
    pick: (a: number, b: number) => number,
  ) => rows.reduce((a, b) => pick(a, b)) + whole.shift - centre;
  const left = least(whole.left, Math.min);
  const at = new Map<string, Placed>();
  for (const { id, parent } of nodes) {
    const above = parent === null ? undefined : at.get(parent);
    const depth = above ? above.depth + 1 : 0;
    at.set(id, {
      x: (above ? above.x : -left) + (offset.get(id) ?? 0),
      y: depth * (size.height + size.drop),
      depth,
    });
  }
  return {
    at,
    width: least(whole.right, Math.max) - left + size.width,
    height: whole.left.length * (size.height + size.drop) - size.drop,
  };
}
