/**
 * What clashes in one version of a set of claims and not in another.
 *
 * Claims put points in order ("this event is before that one", "this one is
 * at 1340"), and some of them can't all hold. Which claims take part in a
 * circle of points doesn't say what clashes: a sound order between two events
 * dated within a clash is drawn into the same circle. So a clash is the claims
 * themselves: a smallest set that can't all hold. The same claims clashing in
 * both versions are one clash, whatever else has changed around them.
 */

/** Two points in order, and the claim that says so. The passing of time on a
 * clock is no one's claim, and always holds. */
export type Ordering = {
  readonly from: number;
  readonly to: number;
  readonly strict: boolean;
  readonly claim: string | null;
};

type Claims = ReadonlySet<string>;

/** For some claims, the sets of them caught in each circle of points that has
 * a strict step in it. None, if all of them can hold together. */
export type Clashes = (among: Claims) => Set<string>[];

export function clashesOf(
  size: number,
  orderings: readonly Ordering[],
): Clashes {
  return (among) => {
    const out: Ordering[][] = Array.from({ length: size }, () => []);
    for (const each of orderings)
      if (each.claim === null || among.has(each.claim))
        out[each.from]?.push(each);
    const component = components(out);
    const inside = (each: Ordering) =>
      component[each.from] === component[each.to];
    const found = new Map<number, Set<string>>();
    for (const edges of out)
      for (const edge of edges)
        if (edge.strict && inside(edge))
          found.set(component[edge.from] ?? -1, new Set());
    if (found.size > 0)
      for (const edges of out)
        for (const edge of edges)
          if (edge.claim !== null && inside(edge))
            found.get(component[edge.from] ?? -1)?.add(edge.claim);
    return [...found.values()];
  };
}

/** A smallest set of `claims` that still clashes: without any one of them, the
 * rest can hold. It leaves out many at a time first, then fewer. */
function smallest(clashes: Clashes, claims: Claims): Claims {
  const least = (sets: Set<string>[]) =>
    sets.reduce((a, b) => (b.size < a.size ? b : a));
  let kept = claims;
  for (let step = Math.ceil(claims.size / 2); ; step = Math.ceil(step / 2)) {
    for (const start of [...kept].filter((_, i) => i % step === 0)) {
      if (!kept.has(start)) continue;
      const list = [...kept];
      const from = list.indexOf(start);
      const rest = clashes(
        new Set([...list.slice(0, from), ...list.slice(from + step)]),
      );
      if (rest.length > 0) kept = least(rest);
    }
    if (step <= 1) return kept;
  }
}

const without = (claims: Claims, one: string): Claims =>
  new Set([...claims].filter((claim) => claim !== one));

/** Many clashes over one another could take very long to tell apart. */
const MOST_TRIES = 300;

export type ClashComparison = {
  /** Whether a clash among these claims in `after` isn't one in `before`. */
  added(claims: Claims): boolean;
  /** Whether a clash among these claims in `before` is still one in `after`. */
  remains(claims: Claims): boolean;
};

/**
 * Compares two versions. `same` says that a claim puts its points in order
 * alike in both, which saves looking further where only such claims clash.
 *
 * Each question is answered by taking claims away: if what clashes is the
 * known clash, any other one lacks at least one claim of it, so it is looked
 * for again without each of them in turn.
 */
export function compareClashes(
  before: Clashes,
  after: Clashes,
  same: (claim: string) => boolean,
): ClashComparison {
  /** With too much to try, the answer that doesn't call the edit harmless or
   * a clash fixed. */
  const search = (
    claims: Claims,
    look: (part: Claims) => boolean | Claims,
    parts: Clashes,
  ): boolean => {
    const tried = new Set<string>();
    const visit = (among: Claims): boolean =>
      parts(among).some((part) => {
        const id = JSON.stringify([...part].sort());
        if (tried.has(id)) return false;
        if (tried.size >= MOST_TRIES) return true;
        tried.add(id);
        const known = look(part);
        return typeof known === "boolean"
          ? known
          : [...known].some((claim) => visit(without(part, claim)));
      });
    return visit(claims);
  };
  return {
    added: (claims) =>
      search(
        claims,
        (part) => {
          if ([...part].every(same)) return false;
          return before(part).length === 0 || smallest(before, part);
        },
        after,
      ),
    remains: (claims) =>
      search(
        claims,
        (part) => {
          if ([...part].every(same)) return true;
          if (after(part).length === 0) return false;
          const clash = smallest(before, part);
          return after(clash).length > 0 || clash;
        },
        before,
      ),
  };
}

/** What is left of two lists once each item is paired with one like it, and
 * the pairs. */
export function unpaired<T>(
  before: readonly T[],
  after: readonly T[],
  by: (item: T) => string,
): [T[], T[], { before: T; after: T }[]] {
  const waiting = new Map<string, T[]>();
  for (const item of before)
    waiting.set(by(item), [...(waiting.get(by(item)) ?? []), item]);
  const pairs: { before: T; after: T }[] = [];
  const come = after.filter((item) => {
    const match = waiting.get(by(item))?.shift();
    if (match !== undefined) pairs.push({ before: match, after: item });
    return match === undefined;
  });
  const left = new Set([...waiting.values()].flat());
  return [before.filter((item) => left.has(item)), come, pairs];
}

/**
 * The strongly connected component of each point. A path from one component to
 * another always leads to the lower number. Tarjan's algorithm, iterative so
 * long chains don't overflow the stack.
 */
export function components(
  out: readonly (readonly { readonly to: number }[])[],
): Int32Array {
  const n = out.length;
  const index = new Int32Array(n).fill(-1);
  const low = new Int32Array(n);
  const component = new Int32Array(n).fill(-1);
  const onStack = new Uint8Array(n);
  const stack: number[] = [];
  let counter = 0;
  let count = 0;
  for (let root = 0; root < n; root++) {
    if ((index[root] ?? 0) !== -1) continue;
    const work: { node: number; edge: number }[] = [{ node: root, edge: 0 }];
    index[root] = counter;
    low[root] = counter;
    counter += 1;
    stack.push(root);
    onStack[root] = 1;
    while (work.length > 0) {
      const frame = work[work.length - 1];
      if (frame === undefined) break;
      const edges = out[frame.node] ?? [];
      const edge = edges[frame.edge];
      if (edge !== undefined) {
        frame.edge += 1;
        const v = edge.to;
        if ((index[v] ?? 0) === -1) {
          index[v] = counter;
          low[v] = counter;
          counter += 1;
          stack.push(v);
          onStack[v] = 1;
          work.push({ node: v, edge: 0 });
        } else if (onStack[v]) {
          low[frame.node] = Math.min(low[frame.node] ?? 0, index[v] ?? 0);
        }
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent !== undefined) {
        low[parent.node] = Math.min(
          low[parent.node] ?? 0,
          low[frame.node] ?? 0,
        );
      }
      if (low[frame.node] === index[frame.node]) {
        for (let v = stack.pop(); v !== undefined; v = stack.pop()) {
          onStack[v] = 0;
          component[v] = count;
          if (v === frame.node) break;
        }
        count += 1;
      }
    }
  }

  return component;
}
