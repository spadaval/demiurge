import { expect, test } from "bun:test";
import {
  type Clashes,
  clashesOf,
  compareClashes,
  type Ordering,
  unpaired,
} from "./clashes";

/** Every smallest set of claims that can't all hold, found by trying all. */
function everyClash(clashes: Clashes, claims: readonly string[]): string[][] {
  const found: string[][] = [];
  const sets = Array.from({ length: 2 ** claims.length }, (_, bits) =>
    claims.filter((_, i) => bits & (1 << i)),
  ).sort((a, b) => a.length - b.length);
  for (const set of sets)
    if (
      !found.some((clash) => clash.every((claim) => set.includes(claim))) &&
      clashes(new Set(set)).length > 0
    )
      found.push(set);
  return found;
}

test("finds what trying every set of claims finds, on 400 pairs of versions", () => {
  let seed = 7;
  const random = (below: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
  const names = ["a", "b", "c", "d", "e", "f", "g", "h", "i"];
  const points = 6;
  // Points 0 to 3 are a clock, which no claim can stop.
  const clock: Ordering[] = [0, 1, 2].map((from) => ({
    from,
    to: from + 1,
    strict: true,
    claim: null,
  }));
  const version = (more: readonly Ordering[]) =>
    clashesOf(points, [...clock, ...more]);
  const claimed = (claim: string): Ordering => ({
    from: random(points),
    to: random(points),
    strict: random(2) === 0,
    claim,
  });
  const seen = { added: 0, remains: 0, neither: 0 };
  for (let round = 0; round < 400; round++) {
    const was = new Map(names.slice(0, 7).map((n) => [n, claimed(n)]));
    const now = new Map(was);
    for (let edits = 1 + random(3); edits > 0; edits--) {
      const name = names[random(names.length)] ?? "a";
      if (random(3) === 0) now.delete(name);
      else now.set(name, claimed(name));
    }
    const [before, after] = [
      version([...was.values()]),
      version([...now.values()]),
    ];
    const [old, next] = [everyClash(before, names), everyClash(after, names)];
    const holds = (clashes: Clashes, claims: string[]) =>
      clashes(new Set(claims)).length === 0;
    const added = next.some((clash) => holds(before, clash));
    const remains = old.some((clash) => !holds(after, clash));
    const comparison = compareClashes(
      before,
      after,
      (claim) => was.get(claim) === now.get(claim) && was.has(claim),
    );
    const all = new Set(names);
    expect([comparison.added(all), comparison.remains(all)]).toEqual([
      added,
      remains,
    ]);
    seen[added ? "added" : remains ? "remains" : "neither"]++;
  }
  expect(Math.min(...Object.values(seen))).toBeGreaterThan(20);
});

test("two that are alike are paired once each", () => {
  expect(unpaired(["a1", "a2", "b1"], ["a3", "c1"], (x) => x[0] ?? "")).toEqual(
    [["a2", "b1"], ["c1"], [{ before: "a1", after: "a3" }]],
  );
});
