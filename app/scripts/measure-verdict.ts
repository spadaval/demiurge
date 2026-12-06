/**
 * Judges the prose-movement samples `measure-layers.ts` reads back from the
 * page. Only a finite 0 is "the prose didn't move": a null (the boxes
 * couldn't be compared), a missing value or any other number is movement.
 * `Math.max` alone can't judge them, since it reads null as 0.
 */

export interface MovementSample {
  readonly step: string;
  readonly maxShiftPx: unknown;
}

/** The steps whose prose moved, or whose movement couldn't be measured. */
export function stepsThatMoved(results: readonly MovementSample[]): string[] {
  return results
    .filter((r) => !(typeof r.maxShiftPx === "number" && r.maxShiftPx === 0))
    .map((r) => r.step);
}

/** The largest movement, for the summary line: a number, or why there's none. */
export function largestMovement(results: readonly MovementSample[]): string {
  if (results.some((r) => typeof r.maxShiftPx !== "number"))
    return "not measurable (the line boxes changed)";
  const moved = Math.max(0, ...results.map((r) => r.maxShiftPx as number));
  return `${moved} px`;
}
