/**
 * The frame's styles as the stylesheets set them. Component tests render
 * without them, so this loads them into happy-dom and checks the rules the
 * sidebar, the page and the co-author depend on: parts that scroll on their
 * own, the collapsed sidebar, and a message box that stays in sight.
 */

import { afterAll, beforeAll, expect, test } from "bun:test";

// Every stylesheet `main.tsx` imports, in its order.
const main = await Bun.file(new URL("./main.tsx", import.meta.url)).text();
const css = (
  await Promise.all(
    [
      ...[...main.matchAll(/^import "(\.\/[\w-]+\.css)";/gm)].map(
        (found) => found[1] ?? "",
      ),
      // Its component imports it.
      "./co-author.css",
    ].map((file) => Bun.file(new URL(file, import.meta.url)).text()),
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
    if (
      r instanceof CSSStyleRule &&
      r.selectorText.replace(/\s+/g, " ") === selector
    ) {
      return r.style;
    }
  }
  return undefined;
}

test("the sidebar has one scroll area, and its planning pages and foot stay in sight under it", () => {
  const list = rule(".rail-scroll");
  expect(list?.getPropertyValue("overflow-y")).toBe("auto");
  expect(list?.getPropertyValue("min-height")).toBe("0");
  for (const fixed of [
    ".rail-head",
    ".rail-mode",
    ".rail-places",
    ".rail-foot",
  ])
    expect(rule(fixed)?.getPropertyValue("flex-shrink")).toBe("0");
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

test("a collapsed sidebar gives the page its width on a wide screen, and leaves the drawer alone", () => {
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
});

test("the co-author is a column of the frame, and covers a page too narrow for two", () => {
  expect(rule(".workspace[data-co-author]")?.gridTemplateAreas).toBe(
    '"rail page side"',
  );
  expect(
    mediaRule("max-width: 699px", ".co-author")?.getPropertyValue("grid-area"),
  ).toBe("page");
});

test("a conversation scrolls, and its message box stays in sight under it", () => {
  expect(rule(".co-author-scroll")?.getPropertyValue("overflow-y")).toBe(
    "auto",
  );
  expect(rule(".co-author-body")?.getPropertyValue("min-height")).toBe("0");
  expect(rule(".co-author-foot")?.getPropertyValue("flex-shrink")).toBe("0");
});

/** What touch rules naming `selector`, alone or in a list, make `property`. */
function coarse(selector: string, property: string): string | undefined {
  for (const r of [...(style.sheet?.cssRules ?? [])]) {
    if (!(r instanceof CSSMediaRule) || !/coarse/.test(r.conditionText))
      continue;
    for (const inner of [...r.cssRules])
      if (
        inner instanceof CSSStyleRule &&
        inner.selectorText.split(",").some((s) => s.trim() === selector) &&
        inner.style.getPropertyValue(property)
      )
        return inner.style.getPropertyValue(property);
  }
  return undefined;
}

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

test("what a turn sent opens in the side column, off the page's flow", () => {
  expect(rule(".side-panel")?.getPropertyValue("position")).toBe("absolute");
  // Narrower, it is a sheet at the page's foot.
  const sheet = containerRule("max-width: 1059px", ".side-panel");
  expect(sheet?.getPropertyValue("top")).toBe("auto");
});

test("nothing in what a turn sent is set in vermilion", () => {
  const slipRules = css
    .split("}")
    .filter((block) => /\.(co-author-slip|agent-slip|slip-)/.test(block));
  expect(slipRules.length).toBeGreaterThan(0);
  for (const block of slipRules) expect(block).not.toContain("--ai");
});

test("conversations wrap long names, and a finger always has a row's menu", () => {
  expect(coarse(".button", "min-height")).toBe("44px");
  expect(coarse(".conversation-end > .icon-button", "opacity")).toBe("1");
  expect(rule(".conversation-title")?.getPropertyValue("overflow-wrap")).toBe(
    "anywhere",
  );
});

test("page counts wrap within a narrow pane and keep touch targets", () => {
  expect(rule(".writing-count")?.getPropertyValue("min-width")).toBe("0");
  expect(rule(".writing-count")?.getPropertyValue("overflow-wrap")).toBe(
    "anywhere",
  );
  expect(css).toMatch(
    /\.writing-count > summary::after[^{]*\{[^}]*\sheight: 44px;/,
  );
});
