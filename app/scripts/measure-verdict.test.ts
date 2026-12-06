import { expect, test } from "bun:test";
import { largestMovement, stepsThatMoved } from "./measure-verdict";

test("only a finite 0 counts as no movement", () => {
  const results = [
    { step: "steady", maxShiftPx: 0 },
    // What a page's `Infinity` becomes after CDP's returnByValue.
    { step: "rewrapped", maxShiftPx: JSON.parse(JSON.stringify(Infinity)) },
    { step: "missing", maxShiftPx: undefined },
    { step: "moved", maxShiftPx: 3 },
  ];
  expect(stepsThatMoved(results)).toEqual(["rewrapped", "missing", "moved"]);
  expect(largestMovement(results)).toBe(
    "not measurable (the line boxes changed)",
  );
});

test("all zeros pass and report 0 px", () => {
  const results = [
    { step: "a", maxShiftPx: 0 },
    { step: "b", maxShiftPx: 0 },
  ];
  expect(stepsThatMoved(results)).toEqual([]);
  expect(largestMovement(results)).toBe("0 px");
});
