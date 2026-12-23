import { expect, test } from "bun:test";

const css = await Bun.file(`${import.meta.dir}/document.css`).text();
const style = document.createElement("style");
style.textContent = css;
document.head.append(style);
const rules = [...(style.sheet?.cssRules ?? [])];
style.remove();

/** What the rules naming `selector`, alone or in a list, make `property`. */
const declared = (
  list: readonly CSSRule[],
  selector: string,
  property: string,
) =>
  list
    .filter(
      (r): r is CSSStyleRule =>
        r instanceof CSSStyleRule &&
        r.selectorText.split(",").some((s) => s.trim() === selector),
    )
    .map((r) => r.style.getPropertyValue(property))
    .filter(Boolean)
    .at(-1);
const inPane = (condition: string) =>
  rules
    .filter(
      (r): r is CSSContainerRule =>
        r instanceof CSSContainerRule && r.conditionText.includes(condition),
    )
    .flatMap((r) => [...r.cssRules]);

test("the text is the sheet's middle column, and its only one in a pane below 1080px", () => {
  expect(declared(rules, ".prose", "grid-column")).toBe("2");
  const narrow = inPane("max-width: 1079px");
  for (const part of [".sheet-head", ".prose", ".gloss-column"])
    expect([part, declared(narrow, part, "grid-column")]).toEqual([part, "1"]);
  expect(declared(narrow, ".sheet", "grid-template-columns")).toBe(
    "minmax(0, var(--prose-width))",
  );
});

test("a speaker's cue is above the paragraph, out of the flow, so showing it moves nothing", () => {
  expect(declared(rules, ".cue", "position")).toBe("absolute");
  expect(declared(rules, ".cue", "left")).toMatch(/^0/);
  expect(declared(rules, ".cue", "top")).toStartWith("-");
});
