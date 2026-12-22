import { expect, test } from "bun:test";
import { type LayoutNode, layoutTree, type Placed } from "./layout";

const SIZE = { width: 100, height: 40, gap: 10, drop: 20 };

/** Nodes from `child: parent` pairs, each listed depth first. */
const nodes = (parents: { [id: string]: string | null }): LayoutNode[] =>
  Object.entries(parents).map(([id, parent]) => ({ id, parent }));

/** Depth-first nodes of a random tree, the same for a given seed. */
function random(count: number, seed: number): LayoutNode[] {
  let state = seed;
  const next = (below: number) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state % below;
  };
  const below = new Map<string | null, string[]>();
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    // Mostly go on from a recent node, as a writer does.
    const parent =
      i === 0 || next(30) === 0
        ? null
        : (ids[Math.max(0, ids.length - 1 - next(8))] as string);
    const id = `n${i}`;
    ids.push(id);
    below.set(parent, [...(below.get(parent) ?? []), id]);
  }
  const ordered: LayoutNode[] = [];
  const visit = (parent: string | null) => {
    for (const id of below.get(parent) ?? []) {
      ordered.push({ id, parent });
      visit(id);
    }
  };
  visit(null);
  return ordered;
}

test("a parent sits in the middle of what is below it, and siblings keep their order", () => {
  const { at, width, height } = layoutTree(
    nodes({ a: null, b: "a", c: "a", d: "a" }),
    SIZE,
  );
  expect(Object.fromEntries(at)).toEqual({
    a: { x: 110, y: 0, depth: 0 },
    b: { x: 0, y: 60, depth: 1 },
    c: { x: 110, y: 60, depth: 1 },
    d: { x: 220, y: 60, depth: 1 },
  });
  expect({ width, height }).toEqual({ width: 320, height: 100 });
});

test("several first nodes stand side by side, and no nodes need no room", () => {
  const { at, width } = layoutTree(nodes({ a: null, b: null }), SIZE);
  expect([at.get("a")?.x, at.get("b")?.x, width]).toEqual([0, 110, 210]);
  expect(layoutTree([], SIZE)).toEqual({ at: new Map(), width: 0, height: 0 });
});

test("a short branch tucks in beside a deep one that spreads lower down", () => {
  const { at } = layoutTree(
    nodes({ a: null, b: "a", c: "b", d: "c", e: "c", f: "c", g: "a" }),
    SIZE,
  );
  // d, e and f spread two rows below g, which stays beside b.
  expect((at.get("g") as Placed).x - (at.get("b") as Placed).x).toBe(110);
});

test("whatever the tree, no boxes overlap and all are inside the drawing", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const tree = random(150, seed);
    const { at, width, height } = layoutTree(tree, SIZE);
    const rows = new Map<number, number[]>();
    for (const { id, parent } of tree) {
      const { x, y } = at.get(id) as Placed;
      expect(x).toBeGreaterThanOrEqual(-1e-6);
      expect(x + SIZE.width).toBeLessThanOrEqual(width + 1e-6);
      expect(y + SIZE.height).toBeLessThanOrEqual(height);
      if (parent !== null) expect(y).toBe((at.get(parent) as Placed).y + 60);
      // Depth first, each row fills from left to right.
      const row = rows.get(y) ?? [];
      const before = row.at(-1);
      if (before !== undefined)
        expect(x - before).toBeGreaterThanOrEqual(110 - 1e-6);
      rows.set(y, [...row, x]);
    }
  }
});

test("a path of 20,000 nodes is placed without copying it at every step", () => {
  const path = Array.from({ length: 20_000 }, (_, i) => ({
    id: `n${i}`,
    parent: i === 0 ? null : `n${i - 1}`,
  }));
  const started = performance.now();
  const { at, height } = layoutTree(path, SIZE);
  expect(performance.now() - started).toBeLessThan(1000);
  expect(at.get("n19999")).toEqual({ x: 0, y: 19_999 * 60, depth: 19_999 });
  expect(height).toBe(20_000 * 60 - 20);
});
