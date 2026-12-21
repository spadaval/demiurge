import { expect, test } from "bun:test";
import assert from "node:assert/strict";
import { FindText, fold } from "./text";

for (const [text, query, expected] of [
  ["First Café sails. Café again.", "CAFE\u0301", "Café"],
  ["First Cafe\u0301 sails.", "CAFÉ", "Cafe\u0301"],
  ["İstanbul Café", "café", "Café"],
  ["AB İZ", "i\u0307", "İ"],
  ["🌧️ 👩‍🚀 𐐀 rain", "𐐨", "𐐀"],
  ["Read .* and [a-z]? literally", ".*", ".*"],
  ["Read .* and [a-z]? literally", "[a-z]?", "[a-z]?"],
  ["ΟΣ ος οσ", "οσ", "ΟΣ"],
  ["a\u0315\u0300 rain", "à\u0315", "a\u0315\u0300"],
] as const) {
  test(`literal Unicode offsets: ${JSON.stringify(text)} / ${JSON.stringify(query)}`, () => {
    const source = new FindText(text);
    const match = source.first(fold(query));
    expect(match).not.toBeNull();
    if (!match) throw Error("Missing match");
    expect(text.slice(match.start, match.end)).toBe(expected);
    const extract = source.extract(match, fold(query));
    expect(text.slice(extract.start, extract.start + extract.text.length)).toBe(
      extract.text,
    );
    const first = extract.matches[0];
    expect(first).toBeDefined();
    if (first)
      expect(extract.text.slice(first.start, first.end)).toBe(expected);
  });
}

test("repeated hits and long queries have bounded extracts and correct original highlights", () => {
  const original = `${"👩‍🚀 ".repeat(35)}Café Café ${"x".repeat(400)}`;
  const source = new FindText(original);
  const match = source.first(fold("CAFÉ"));
  if (!match) throw Error("Missing match");
  const extract = source.extract(match, fold("CAFÉ"));
  expect(extract.text.length).toBeLessThanOrEqual(240);
  expect(extract.before).toBe(true);
  expect(extract.after).toBe(true);
  expect(
    extract.matches.map((m) => extract.text.slice(m.start, m.end)),
  ).toEqual(["Café", "Café"]);
  expect(extract.text.startsWith("🚀")).toBe(false);
  const long = new FindText("x".repeat(1000));
  const longMatch = long.first("x".repeat(600));
  if (!longMatch) throw Error("Missing long match");
  expect(long.extract(longMatch, "x".repeat(600)).matches).toEqual([
    { start: 0, end: 240 },
  ]);
  const repeated = new FindText("ha ".repeat(1000));
  expect(repeated.extract({ start: 0, end: 2 }, "ha").matches).toHaveLength(16);
  const cluster = new FindText(`a${"\u0301".repeat(1000)}`);
  const clusterMatch = cluster.first(fold("á"));
  if (!clusterMatch) throw Error("Missing oversized grapheme");
  expect(cluster.extract(clusterMatch, fold("á")).text).toBe("");
});

test("a rare normalized match at the end of a large field maps back without a character index", () => {
  const original = `${"word ".repeat(200000)}Cafe\u0301`;
  const source = new FindText(original);
  const match = source.first(fold("CAFÉ"));
  if (!match) throw Error("Missing normalized match");
  expect(original.slice(match.start, match.end)).toBe("Cafe\u0301");
  expect(source.extract(match, fold("CAFÉ")).text.endsWith("Cafe\u0301")).toBe(
    true,
  );
});

// Expansion and contraction can cancel in total length in either order.
for (const pair of ["H\u0331", "J\u030c", "T\u0308", "W\u030a", "Y\u030a"]) {
  for (const original of [`İ abc ${pair}`, `${pair} abc İ`]) {
    for (const [query, expected] of [
      ["abc", "abc"],
      ["i\u0307", "İ"],
      [fold(pair), pair],
    ] as const) {
      test(`balanced case mapping: ${original} / ${query}`, () => {
        const source = new FindText(original);
        const match = source.first(fold(query));
        if (!match) throw Error("Missing match");
        expect(original.slice(match.start, match.end)).toBe(expected);
        const extract = source.extract(match, fold(query));
        const highlight = extract.matches[0];
        assert(highlight);
        expect(extract.text.slice(highlight.start, highlight.end)).toBe(
          expected,
        );
        expect(extract.start + highlight.start).toBe(match.start);
      });
    }
  }
}
for (const [token, query] of [
  ["👋🏽", "👋"],
  ["❤️‍🔥", "🔥"],
  ["👩‍🚀", "🚀"],
  ["x\u0301", "x"],
  ["à\u0315", "à"],
] as const) {
  test(`NFC matches preserve graphemes: ${token}`, () => {
    const original = `Here ${token} now`;
    const source = new FindText(original);
    const match = source.first(fold(query));
    expect(match).toEqual({ start: 5, end: 5 + token.length });
    assert(match);
    const extract = source.extract(match, fold(query));
    expect(
      extract.matches.map((m) => extract.text.slice(m.start, m.end)),
    ).toEqual([token]);
  });
}
test("a long preceding grapheme cannot crowd a short match out of its extract", () => {
  const original = `a${"\u0301".repeat(200)}${" ".repeat(38)}𐐀`;
  const source = new FindText(original);
  const match = source.first(fold("𐐨"));
  expect(match).toEqual({ start: 239, end: 241 });
  assert(match);
  const extract = source.extract(match, fold("𐐨"));
  expect(extract.text.length).toBeLessThanOrEqual(240);
  expect(
    extract.matches.map((m) => extract.text.slice(m.start, m.end)),
  ).toEqual(["𐐀"]);
  const highlight = extract.matches[0];
  assert(highlight);
  expect(extract.start + highlight.start).toBe(239);
});
