import { expect, test } from "bun:test";
import {
  COMPARISON_LIMITS,
  compareText,
  visibleWhitespace,
} from "./compare-text";

const pairs = [
  ["", ""],
  ["", "New words."],
  ["Removed.", ""],
  ["Same", "Same"],
  ["Wait, here?", "Wait; here!"],
  ["a  b\t\r\n", "a b \n"],
  ["cafe\u0301", "café"],
  ["नदी बहती है।", "नदी धीरे बहती है।"],
  ["海辺で待つ。", "海辺で読む。"],
  ["👩🏽‍🚀 waits", "👩🏽‍🚀 runs"],
  ["go go stop go", "go stop go go"],
  ["x\u00a0y", "x y"],
];
for (const [before = "", after = ""] of pairs)
  test(`comparison preserves exact input ${JSON.stringify([before, after])}`, () => {
    const result = compareText(before, after);
    expect(result.before.map((p) => p.text).join("")).toBe(before);
    expect(result.after.map((p) => p.text).join("")).toBe(after);
    expect(
      result.before
        .filter((p) => !p.changed)
        .map((p) => p.text)
        .join(""),
    ).toBe(
      result.after
        .filter((p) => !p.changed)
        .map((p) => p.text)
        .join(""),
    );
    expect(result.limited).toBe(false);
    if (before === after)
      expect(result.before.some((p) => p.changed)).toBe(false);
  });

test("local words, punctuation and repeated spaces are changed without swallowing the sentence", () => {
  const result = compareText("The old  oak, here.", "The new oak; here.");
  expect(result.before.filter((p) => p.changed).map((p) => p.text)).toEqual([
    "old  ",
    ",",
  ]);
  expect(result.after.filter((p) => p.changed).map((p) => p.text)).toEqual([
    "new ",
    ";",
  ]);
});

for (const [name, before, after] of [
  ["characters", "a".repeat(COMPARISON_LIMITS.characters), "b"],
  ["tokens", "a ".repeat(COMPARISON_LIMITS.tokens), "b"],
  ["matrix", "a ".repeat(450), "b ".repeat(450)],
] as const)
  test(`the ${name} bound preserves both full versions`, () => {
    const result = compareText(before ?? "", after ?? "");
    expect(result.limited).toBe(true);
    expect(result.before).toEqual([{ text: before, changed: true }]);
    expect(result.after).toEqual([{ text: after, changed: true }]);
  });

test("whitespace display names every code point without confusing line endings", () => {
  expect(visibleWhitespace("a  b\t\r\n\u00a0\u2028\u0085")).toBe(
    "a··b[TAB][CR][LF]\n[U+00A0][U+2028][U+0085]",
  );
});

test("many repeated words still align the unchanged runs", () => {
  const before = `${"oak ".repeat(300)}old ${"oak ".repeat(300)}`;
  const after = `${"oak ".repeat(300)}new ${"oak ".repeat(300)}`;
  const result = compareText(before, after);
  expect(result.limited).toBe(false);
  expect(result.before.filter((p) => p.changed)).toEqual([
    { text: "old", changed: true },
  ]);
  expect(result.after.filter((p) => p.changed)).toEqual([
    { text: "new", changed: true },
  ]);
});
