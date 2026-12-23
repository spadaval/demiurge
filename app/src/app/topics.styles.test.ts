/**
 * The Topics styles as the stylesheet sets them. Component tests render
 * without stylesheets, so this loads it into happy-dom and checks the rules
 * the sidebar and topic surfaces depend on: sections that scroll on their
 * own, the collapsed sidebar, and turns set as a record rather than a
 * numbered list.
 */

import { afterAll, beforeAll, expect, test } from "bun:test";

// Every stylesheet `main.tsx` imports, in its order.
const main = await Bun.file(new URL("./main.tsx", import.meta.url)).text();
const css = (
  await Promise.all(
    [...main.matchAll(/^import "(\.\/[\w-]+\.css)";/gm)].map((found) =>
      Bun.file(new URL(found[1] ?? "", import.meta.url)).text(),
    ),
  )
).join("\n");
let style: HTMLStyleElement;

beforeAll(() => {
  style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
});

afterAll(() => style.remove());

/** The declarations of the style rule whose selector is exactly `selector`. */
function rule(selector: string): CSSStyleDeclaration | undefined {
  const sheet = style.sheet;
  if (!sheet) return undefined;
  for (const r of [...sheet.cssRules]) {
    if (r instanceof CSSStyleRule && r.selectorText === selector) {
      return r.style;
    }
  }
  return undefined;
}

function element(tag: string, className: string, parent = document.body) {
  const node = document.createElement(tag);
  node.className = className;
  parent.append(node);
  return node;
}

test("the sidebar has one scroll area for Manuscript and World", () => {
  const sections = rule(".sidebar-sections");
  expect(sections?.getPropertyValue("overflow-y")).toBe("auto");
  expect(sections?.getPropertyValue("min-height")).toBe("0");
  expect(rule(".sidebar-body")?.getPropertyValue("overflow-y")).toBe("");
  expect(
    rule(".sidebar-section + .sidebar-section")?.getPropertyValue("border-top"),
  ).toContain("var(--rule)");
  expect(rule(".rail")?.getPropertyValue("overflow")).toBe("hidden");
});

/** The declarations of `selector` inside the media rule matching `condition`. */
function mediaRule(
  condition: string,
  selector: string,
): CSSStyleDeclaration | undefined {
  for (const r of [...(style.sheet?.cssRules ?? [])]) {
    if (!(r instanceof CSSMediaRule) || !r.conditionText.includes(condition)) {
      continue;
    }
    for (const inner of [...r.cssRules]) {
      if (
        inner instanceof CSSStyleRule &&
        inner.selectorText.replace(/\s+/g, " ") === selector
      ) {
        return inner.style;
      }
    }
  }
  return undefined;
}

test("the manuscript reserves the chart once and gives Edit its own column", () => {
  // Double reservation left no width for the title on phones even though
  // the points still lined up. happy-dom can check the layout rules only.
  const chart = ".reading-order:has(.spark)";
  expect(rule(`${chart} .scene-list`)?.paddingRight).toBe("72px");
  expect(
    rule(".manuscript-item")?.getPropertyValue("grid-template-columns"),
  ).toBe("minmax(0, 1fr) auto");
  for (const device of ["max-width: 860px", "any-pointer: coarse"]) {
    expect(
      mediaRule(device, `${chart} .scene-row .scene-title`)?.getPropertyValue(
        "grid-column",
      ),
    ).toBe("1 / -1");
  }
});

test("a collapsed sidebar gives the panes its width on a wide screen, and leaves the drawer alone", () => {
  const wide = "min-width: 1181px";
  expect(
    mediaRule(wide, ".workspace[data-rail-collapsed]")?.getPropertyValue(
      "grid-template-columns",
    ),
  ).toBe("minmax(0, 1fr)");
  expect(
    mediaRule(wide, ".workspace[data-rail-collapsed] .rail")?.getPropertyValue(
      "display",
    ),
  ).toBe("none");
  expect(
    mediaRule(
      wide,
      ".workspace[data-rail-collapsed] .rail-toggle",
    )?.getPropertyValue("display"),
  ).toBe("inline-grid");
  // Outside the wide query, collapse hides nothing: the drawer still opens.
  expect(rule(".workspace[data-rail-collapsed] .rail")).toBeUndefined();
  expect(rule(".foot-count")?.getPropertyValue("font-variant-numeric")).toBe(
    "tabular-nums",
  );
});

test("turns are a record: no numbers and no indent", () => {
  const turns = element("ol", "turns");
  const computed = getComputedStyle(turns);
  // happy-dom doesn't compute the list-style shorthand; read the rule.
  expect(rule(".turns")?.getPropertyValue("list-style")).toBe("none");
  expect(computed.paddingLeft).toBe("0px");
  expect(computed.marginTop).toBe("0px");
  turns.remove();
});

/**
 * The declarations of `selector` inside the container rule whose condition
 * includes `condition`.
 */
function containerRule(
  condition: string,
  selector: string,
): CSSStyleDeclaration | undefined {
  for (const r of [...(style.sheet?.cssRules ?? [])]) {
    if (
      !(r instanceof CSSContainerRule) ||
      !r.conditionText.includes(condition)
    ) {
      continue;
    }
    for (const inner of [...r.cssRules]) {
      if (
        inner instanceof CSSStyleRule &&
        inner.selectorText.replace(/\s+/g, " ") === selector
      ) {
        return inner.style;
      }
    }
  }
  return undefined;
}

test("the agent slip sits in the topic sheet's gloss column, on a leader", () => {
  const sheet = rule(".topic-sheet");
  expect(sheet?.getPropertyValue("display")).toBe("grid");
  expect(sheet?.getPropertyValue("grid-template-columns")).toContain(
    "var(--gloss-width)",
  );
  // Beside its turn, out of the turns' flow: never a pane or an overlay.
  const slip = rule(".topic-slip");
  expect(slip?.getPropertyValue("position")).toBe("absolute");
  expect(slip?.getPropertyValue("grid-column")).toBe("3");
  expect(rule(".turn-entry")?.getPropertyValue("position")).toBe("relative");
  expect(rule(".composer-entry")?.getPropertyValue("position")).toBe(
    "relative",
  );
  const leader = rule(".topic-slip::before");
  expect(leader?.getPropertyValue("width")).toBe("26px");
  expect(leader?.getPropertyValue("border-top")).toContain(
    "var(--rule-strong)",
  );
});

test("in a pane below 960px the slip opens inline, after its turn, under a hairline", () => {
  const slip = containerRule("max-width: 959px", ".topic-slip");
  expect(slip?.getPropertyValue("position")).toBe("static");
  expect(slip?.getPropertyValue("border-top")).toContain("var(--rule)");
  expect(
    containerRule("max-width: 959px", ".topic-slip::before")?.getPropertyValue(
      "display",
    ),
  ).toBe("none");
  expect(
    containerRule("max-width: 959px", ".topic-sheet")?.getPropertyValue(
      "display",
    ),
  ).toBe("block");
});

test("nothing in a topic's slip is set in vermilion", () => {
  const slipRules = css
    .split("}")
    .filter((block) => /\.(topic-slip|agent-slip|slip-)/.test(block));
  expect(slipRules.length).toBeGreaterThan(0);
  for (const block of slipRules) expect(block).not.toContain("--ai");
});

test("in a pane below 960px a document mirror shares the sheet's one column", () => {
  // The mirror's own rule sets it in the wide grid's prose column.
  expect(rule(".mirror-prose")?.getPropertyValue("grid-column")).toBe("2");
  const narrow = [...(style.sheet?.cssRules ?? [])]
    .filter(
      (r): r is CSSContainerRule =>
        r instanceof CSSContainerRule &&
        r.conditionText.includes("max-width: 959px"),
    )
    .flatMap((r) => [...r.cssRules])
    .find(
      (r): r is CSSStyleRule =>
        r instanceof CSSStyleRule &&
        r.selectorText.split(",").some((s) => s.trim() === ".mirror-prose"),
    );
  expect(narrow?.style.getPropertyValue("grid-column")).toBe("1");
  expect(narrow?.selectorText).toContain(".prose");
});

test("subject composers use the sheet's full grid and retain phone targets", () => {
  expect(
    rule(".talk-page > .topic-sheet")?.getPropertyValue("grid-column"),
  ).toBe("1 / -1");
  expect(rule(".talk-page > .topic-sheet")?.padding).toBe("0px 0px 32px");
  expect(rule(".topic-title-field:focus-visible")?.outlineOffset).toBe("3px");
  const controls =
    ".topic-title-field, .discussion-discard, .talk-page .ledger-action, .composer-sees .text-action, .topic-actions .text-action, .composer-actions .button";
  expect(
    containerRule("max-width: 860px", controls)?.getPropertyValue("min-height"),
  ).toBe("44px");
  expect(
    mediaRule("any-pointer: coarse", controls)?.getPropertyValue("min-height"),
  ).toBe("44px");
});

test("Discussions keeps the composer before wrapping lists with phone targets", () => {
  expect(rule(".talk-page > .ledger")?.getPropertyValue("grid-row")).toBe(
    "auto",
  );
  expect(rule(".talk-page > .ledger")?.getPropertyValue("overflow-wrap")).toBe(
    "anywhere",
  );
  expect(
    rule(".discussion-lists .ledger-meta")?.getPropertyValue("white-space"),
  ).toBe("normal");
  expect(
    containerRule(
      "max-width: 860px",
      ".discussion-lists .ref",
    )?.getPropertyValue("min-height"),
  ).toBe("44px");
  expect(
    mediaRule(
      "any-pointer: coarse",
      ".discussion-lists .ref",
    )?.getPropertyValue("min-height"),
  ).toBe("44px");
});

test("page counts wrap within a narrow pane and reserve status space beside stable document tools", () => {
  expect(rule(".writing-count")?.getPropertyValue("min-width")).toBe("0");
  expect(rule(".writing-count")?.getPropertyValue("overflow-wrap")).toBe(
    "anywhere",
  );
  expect(rule(".writing-count summary")?.getPropertyValue("min-height")).toBe(
    "44px",
  );
  expect(rule(".writing-count .button")?.getPropertyValue("min-height")).toBe(
    "44px",
  );
  expect(
    rule(".writing-count summary small")?.getPropertyValue("min-height"),
  ).toBe("1.4em");
});
