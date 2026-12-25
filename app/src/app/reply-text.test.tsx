import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { blocksOfReply, ReplyText, withNames } from "./reply-text";

const names: Record<string, string> = {
  "actor:mara": "Mara Vance",
  "scene:arrival": "1.1 Arrival",
  "open-question:who": "Who lit it?",
};
const nameOf = (ref: string) => names[ref] ?? null;
const html = (text: string) =>
  renderToStaticMarkup(<ReplyText text={text} story={null} />);

test("a ref becomes the name of what it names", () => {
  expect(withNames("I changed `actor:mara` in scene:arrival.", nameOf)).toBe(
    "I changed Mara Vance in 1.1 Arrival.",
  );
  expect(withNames("Mara Vance (actor:mara) waits.", nameOf)).toBe(
    "Mara Vance waits.",
  );
  expect(withNames("The keeper (`actor:mara`) waits.", nameOf)).toBe(
    "The keeper (Mara Vance) waits.",
  );
  // What it can't name stays as it was said.
  expect(withNames("actor:nobody, note: this (really)", nameOf)).toBe(
    "actor:nobody, note: this (really)",
  );
});

test("lists, headings and marks become type", () => {
  expect(
    html("## Two *ways*\nOne line\n\n1. **Mara** goes\n2. She stays\n\nEnd"),
  ).toBe(
    '<div class="said"><h4>Two <em>ways</em></h4><p>One line</p><ol start="1"><li><strong>Mara</strong> goes</li><li>She stays</li></ol><p>End</p></div>',
  );
  expect(blocksOfReply("- a\n\n- b\n  more\nafter")).toEqual([
    { kind: "ul", items: ["a", "b\nmore"], start: 1 },
    { kind: "p", text: "after" },
  ]);
});

test("what isn't Markdown is shown as it was written", () => {
  expect(html("2 * 3 * 4 = snake_case_name <b>")).toBe(
    '<div class="said"><p>2 * 3 * 4 = snake_case_name &lt;b&gt;</p></div>',
  );
  // Still streaming in: the other half may come.
  expect(html("He **ran")).toContain("He **ran");
});
