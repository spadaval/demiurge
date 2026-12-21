import { afterEach, expect, test } from "bun:test";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { TextComparison } from "./text-comparison";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const clean of cleanups.splice(0)) clean();
});
async function view(before: string | null, after: string, stale = false) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  await act(() =>
    root.render(<TextComparison before={before} after={after} stale={stale} />),
  );
  return host;
}
test("complete versions retain whitespace; changes have semantics and explicit text descriptions", async () => {
  const host = await view("old  oak!", "new oak?");
  const sides = host.querySelectorAll(".comparison-text");
  expect(sides[0]?.textContent).toBe("old  oak!");
  expect(sides[1]?.textContent).toBe("new oak?");
  expect(host.querySelector("del")?.textContent).toBe("old  ");
  expect(host.querySelector("ins")?.textContent).toBe("new ");
  expect(host.querySelector(".comparison-descriptions")?.textContent).toContain(
    "Removed: old  ",
  );
  expect(host.querySelector(".comparison-descriptions")?.textContent).toContain(
    "Added: new ",
  );
  const check = host.querySelector<HTMLInputElement>("input");
  check?.focus();
  expect(document.activeElement).toBe(check);
  await act(() => check?.click());
  expect(sides[0]?.textContent).toBe("old··oak!");
  expect(sides[1]?.textContent).toBe("new·oak?");
  await act(() => check?.click());
  expect(sides[0]?.textContent).toBe("old  oak!");
});
test("missing sources are not described as additions; an empty source is", async () => {
  const missing = await view(null, "New material");
  expect(missing.textContent).toContain("Source unavailable");
  expect(missing.querySelector("ins")).toBeNull();
  const added = await view("", "New material");
  expect(added.querySelector("ins")?.textContent).toBe("New material");
});
test("unchanged empty and stale versions are explained without hiding either side", async () => {
  const empty = await view("", "");
  expect(empty.textContent).toContain("No text changes");
  expect(empty.querySelectorAll(".comparison-text em")).toHaveLength(2);
  const stale = await view("before", "after", true);
  expect(stale.textContent).toContain("Stale source");
  expect(stale.querySelector("del")?.textContent).toBe("before");
  expect(stale.querySelector("ins")?.textContent).toBe("after");
});
test("a large replacement keeps complete versions with a clear comparison limit", async () => {
  const before = "past ".repeat(10_000),
    after = "future ".repeat(10_000);
  const host = await view(before, after);
  expect(host.textContent).toContain("Detailed comparison omitted");
  expect(host.querySelectorAll(".comparison-text")[0]?.textContent).toBe(
    before,
  );
  expect(host.querySelectorAll(".comparison-text")[1]?.textContent).toBe(after);
});
