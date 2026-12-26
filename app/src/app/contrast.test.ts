/**
 * The palette's contrast, from the values `styles.css` really has: every ink
 * and every hue that sets words is WCAG AA (4.5:1) on every surface, and the
 * edge that shows a control is 3:1 on the page. A surface or a hue added there
 * has to be named here, so none goes in unmeasured.
 */
import { expect, test } from "bun:test";

const css = await Bun.file(new URL("./styles.css", import.meta.url)).text();
/** The colour tokens of the first `:root`, where all of them are. */
const TOKENS = new Map(
  [
    ...css
      .slice(css.indexOf(":root {"), css.indexOf("--font-prose:"))
      .matchAll(/--([\w-]+):\s*([^;]+);/g),
  ].map((found) => [found[1] ?? "", found[2] ?? ""]),
);

/** Darkest to nearest. */
const SURFACES = [
  "rail",
  "ground",
  "field",
  "raised",
  "popover",
  "selected",
  "hover",
];
const INKS = ["ink", "ink-2", "ink-3"];
const HUES = [
  "accent",
  "brass",
  "good",
  "danger",
  "warn",
  "ai",
  "time",
  "arc",
  "subtext",
  ...[0, 1, 2, 3, 4].map((n) => `say-${n}`),
  ...[
    "person",
    "organization",
    "place",
    "culture",
    "magic",
    "object",
    "history",
  ].map((kind) => `kind-${kind}`),
];
/** Never set words on a surface: fills, washes and hairlines. */
const NOT_TEXT = [
  "scrim",
  "rule",
  "rule-strong",
  "field-rule",
  "tint",
  "danger-fill",
  "warn-fill",
  "warn-rule",
  "ai-wash",
  "time-band",
];

type Rgb = readonly [number, number, number];

/** A token's channels from 0 to 255, and how much of what is under it goes. */
function colour(name: string): { rgb: Rgb; alpha: number } {
  const value = TOKENS.get(name) ?? "";
  const hex = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(value);
  const mixed = /^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/.exec(value);
  const parts = hex ?? mixed;
  if (!parts) throw new Error(`--${name} isn't a colour: "${value}"`);
  const channel = (n: number) => Number.parseInt(parts[n] ?? "", hex ? 16 : 10);
  return {
    rgb: [channel(1), channel(2), channel(3)],
    alpha: mixed ? Number(mixed[4]) : 1,
  };
}

/** What `name` looks like over a surface. */
function over(name: string, surface: string): Rgb {
  const { rgb, alpha } = colour(name);
  const under = colour(surface).rgb;
  const mix = (i: 0 | 1 | 2) => rgb[i] * alpha + under[i] * (1 - alpha);
  return [mix(0), mix(1), mix(2)];
}

/** WCAG 2's relative luminance. */
function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Rgb, b: Rgb): number {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [
    number,
    number,
  ];
  return (light + 0.05) / (dark + 0.05);
}

const WHITE: Rgb = [255, 255, 255];

test("the ratio is WCAG's", () => {
  expect(contrast(WHITE, [0, 0, 0])).toBeCloseTo(21, 5);
  expect(contrast([118, 118, 118], WHITE)).toBeCloseTo(4.54, 2);
});

test("every colour token is measured here or named as no text", () => {
  expect([...TOKENS.keys()].sort()).toEqual(
    [...SURFACES, ...INKS, ...HUES, ...NOT_TEXT].sort(),
  );
});

for (const text of [...INKS, ...HUES])
  test(`--${text} reads on every surface`, () => {
    const faint = SURFACES.flatMap((surface) => {
      const ratio = contrast(colour(text).rgb, colour(surface).rgb);
      return ratio >= 4.5 ? [] : [`${ratio.toFixed(2)}:1 on --${surface}`];
    });
    expect(faint).toEqual([]);
  });

test("a control's edge shows on the page", () => {
  expect(
    contrast(colour("field-rule").rgb, colour("ground").rgb),
  ).toBeGreaterThanOrEqual(3);
});

test("words read on the fills made for them", () => {
  const pairs: [string, Rgb, Rgb][] = [
    ["warn on warn-fill", colour("warn").rgb, colour("warn-fill").rgb],
    ["white on danger-fill", WHITE, colour("danger-fill").rgb],
    ["rail on ink", colour("rail").rgb, colour("ink").rgb],
    // The sidebar's current row and the chosen half of its switch.
    ["ink on tint", colour("ink").rgb, over("tint", "rail")],
    ["accent on tint", colour("accent").rgb, over("tint", "ground")],
    ["ink on ai-wash", colour("ink").rgb, over("ai-wash", "ground")],
    ["ink on time-band", colour("ink").rgb, over("time-band", "ground")],
  ];
  expect(
    pairs.flatMap(([name, text, fill]) =>
      contrast(text, fill) >= 4.5 ? [] : [name],
    ),
  ).toEqual([]);
});

test("DESIGN.md gives the values the stylesheet has", async () => {
  const design = await Bun.file(
    new URL("../../../DESIGN.md", import.meta.url),
  ).text();
  const colours = design.slice(
    design.indexOf("\ncolors:"),
    design.indexOf("\ntypography:"),
  );
  expect(
    [...colours.matchAll(/^ {2}([\w-]+): "(.+)"$/gm)].map((found) => [
      found[1] ?? "",
      found[2] ?? "",
    ]),
  ).toEqual([...TOKENS]);
  // Its tables say them again, some rows two at a time.
  const rows = [...design.matchAll(/^\| (`--[^|]+) \| (`[#r][^|]+) \|/gm)];
  expect(rows.length).toBeGreaterThan(20);
  const ticked = (cell = "") =>
    [...cell.matchAll(/`([^`]+)`/g)].map((found) => found[1] ?? "");
  for (const [, names, values] of rows)
    expect([names, ticked(values)]).toEqual([
      names,
      ticked(names).map((name) => TOKENS.get(name.slice(2)) ?? "no such token"),
    ]);
});
