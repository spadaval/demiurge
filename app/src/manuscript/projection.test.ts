import { afterEach, describe, expect, test } from "bun:test";
import { exportMarkdown, exportReadableMarkdown } from "~/content/markdown";
import {
  blockText,
  projectAddressable,
  projectPlain,
  projectProse,
} from "~/content/projections";
import type { ContentDocument, Inline } from "~/content/schema";
import { generateTrees, p } from "~/content/test-trees";
import { writerNoteCuts } from "~/content/writer-notes";
import { projectManuscript } from "./projection";
import { countWords } from "./words";

const original = Object.getOwnPropertyDescriptor(Intl, "Segmenter");
afterEach(() => {
  if (original) Object.defineProperty(Intl, "Segmenter", original);
});
const project = (value: unknown, depth: 1 | 2 | 3 = 1) =>
  projectManuscript(value, depth)._unsafeUnwrap();

const baseline: ContentDocument = [
  { type: "h1", id: "heading", children: [{ text: "Storm season" }] },
  { type: "blockquote", id: "quote", children: [{ text: "Hold fast." }] },
  { type: "hr", id: "rule", children: [{ text: "" }] },
  p(
    "light",
    { text: "The " },
    { type: "a", url: "signal-light", children: [{ text: "light" }] },
    { text: " " },
    { text: "flickered", italic: true },
    { text: "." },
  ),
  {
    type: "placeholder",
    id: "placeholder",
    children: [{ text: "INSTRUCTIONS NEVER SHOWN" }],
  },
  {
    type: "ai_segment",
    id: "ready",
    status: "ready",
    children: [p("out", { text: "It went out." })],
  },
];

describe("manuscript body", () => {
  test("ten-word plan fixture: complete plain and formatted outputs", () => {
    const result = project(baseline);
    expect(result.plain.text).toBe(
      "Storm season\nHold fast.\nThe light flickered.\nIt went out.",
    );
    expect(result.markdown).toBe(
      "## Storm season\n\n> Hold fast.\n\n---\n\nThe [light](signal-light) *flickered*.\n\nIt went out.\n",
    );
    expect(result.count).toEqual({ words: 10, approximate: false });
    expect(result.complete).toBe(true);
    expect(result.incompleteSegmentIds).toEqual([]);
  });

  test("marks, lists, code and URLs add no words", () => {
    const result = project([
      {
        type: "p",
        id: "a",
        listStyleType: "disc",
        indent: 1,
        children: [{ text: "One", bold: true }],
      },
      {
        type: "p",
        id: "b",
        listStyleType: "decimal",
        indent: 2,
        children: [{ text: "two", code: true }],
      },
      {
        type: "p",
        id: "c",
        listStyleType: "decimal",
        indent: 2,
        children: [{ text: "three", strikethrough: true }],
      },
      p(
        "d",
        { text: "" },
        {
          type: "a",
          url: "https://example.com/many/more/words",
          children: [{ text: "four", italic: true }],
        },
        { text: "" },
      ),
    ]);
    expect(result.plain.text).toBe("One\ntwo\nthree\nfour");
    expect(result.markdown).toBe(
      "- **One**\n  1. `two`\n  2. ~~three~~\n\n[*four*](https://example.com/many/more/words)\n",
    );
    expect(result.count.words).toBe(4);
  });

  test("closed notes across marks and links are omitted on both counting paths", () => {
    const tree = [
      p(
        "a",
        { text: "He stopped. [[check " },
        { text: "the", bold: true },
        { text: " " },
        {
          type: "a",
          url: "private-destination",
          children: [{ text: "date]]" }],
        },
        { text: " Rain fell." },
      ),
    ];
    for (const fallback of [false, true]) {
      if (fallback)
        Object.defineProperty(Intl, "Segmenter", {
          configurable: true,
          value: undefined,
        });
      const result = project(tree);
      expect(result.plain.text).toBe("He stopped. Rain fell.");
      expect(result.markdown).toBe("He stopped. Rain fell.\n");
      expect(result.count).toEqual({ words: 4, approximate: fallback });
      const unclosed = project([
        p("b", { text: "He stopped. [[check the date" }),
      ]);
      expect(unclosed.plain.text).toBe("He stopped. [[check the date");
      expect(unclosed.markdown).toBe("He stopped. \\[\\[check the date\n");
      expect(unclosed.count).toEqual({ words: 5, approximate: fallback });
      const only = project([p("c", { text: " [[check the date]] " })]);
      expect(only.plain.text).toBe("");
      expect(only.markdown).toBe("");
      expect(only.count.words).toBe(0);
    }
  });

  test("cuts crossing either link edge preserve surviving label marks and destination", () => {
    const cases: [Inline[], string, string][] = [
      [
        [
          { text: "He [[private " },
          {
            type: "a",
            url: "signal-light",
            children: [{ text: "reminder]] Rain", bold: true }],
          },
          { text: " fell." },
        ],
        "He Rain fell.",
        "He[ **Rain**](signal-light) fell.\n",
      ],
      [
        [
          { text: "He " },
          {
            type: "a",
            url: "signal-light",
            children: [{ text: "Rain [[private", italic: true }],
          },
          { text: " reminder]] fell." },
        ],
        "He Rain fell.",
        "He [*Rain*](signal-light) fell.\n",
      ],
      [
        [
          { text: "He " },
          {
            type: "a",
            url: "signal-light",
            children: [
              { text: "Rain", bold: true },
              { text: " [[private]] " },
              { text: "fell", italic: true },
            ],
          },
          { text: "." },
        ],
        "He Rain fell.",
        "He [**Rain** *fell*](signal-light).\n",
      ],
      [
        [
          { text: "He [[private" },
          {
            type: "a",
            url: "private-destination",
            children: [{ text: " reminder]] ", italic: true }],
          },
          { text: "stopped." },
        ],
        "He stopped.",
        "He stopped.\n",
      ],
    ];
    for (const [children, text, markdown] of cases) {
      const result = project([p("a", ...children)]);
      expect(result.plain.text).toBe(text);
      expect(result.markdown).toBe(markdown);
    }
  });

  test("code marks stay on surviving link labels and leave no empty code span", () => {
    const tree = (label: string) => [
      p(
        "a",
        { text: "He [[private" },
        {
          type: "a",
          url: "signal-light",
          children: [{ text: ` reminder]]${label}`, code: true }],
        },
        { text: "stopped." },
      ),
    ];
    const spaces = project(tree(" "));
    expect(spaces.markdown).toBe("He stopped.\n");
    expect(spaces.plain.text).toBe("He stopped.");
    expect(spaces.count.words).toBe(2);
    expect(project(tree(" almost ")).markdown).toBe(
      "He[`  almost  `](signal-light)stopped.\n",
    );
  });

  test("rules survive at zero words; placeholders, generating segments and metadata do not", () => {
    const tree: ContentDocument = [
      {
        type: "placeholder",
        id: "ph",
        children: [{ text: "HIDDEN INSTRUCTION" }],
      },
      { type: "hr", id: "divider", children: [{ text: "" }] },
      {
        type: "ai_segment",
        id: "stream",
        status: "generating",
        children: [p("unfinished", { text: "HIDDEN partialwor" })],
      },
      {
        type: "ai_segment",
        id: "empty-stream",
        status: "generating",
        children: [p("empty", { text: "" })],
      },
    ];
    const snapshot = structuredClone(tree);
    const result = project(tree);
    expect(result.markdown).toBe("---\n");
    expect(result.plain.text).toBe("");
    expect(result.count.words).toBe(0);
    expect(result.complete).toBe(false);
    expect(result.incompleteSegmentIds).toEqual(["stream", "empty-stream"]);
    expect(tree).toEqual(snapshot);
    const ready = project([
      ...tree,
      {
        type: "ai_segment",
        id: "stopped",
        status: "ready",
        children: [p("kept", { text: "Stopped text stays." })],
      },
    ]);
    expect(ready.plain.text).toBe("Stopped text stays.");
    expect(ready.markdown).toBe("---\n\nStopped text stays.\n");
    expect(ready.count.words).toBe(3);
    expect(ready.complete).toBe(false);
  });

  test("numbering resets across omitted generation and placeholders", () => {
    const item = (id: string, text: string) => ({
      type: "p",
      id,
      listStyleType: "decimal",
      indent: 1,
      children: [{ text }],
    });
    expect(
      project([
        item("a", "One"),
        {
          type: "ai_segment",
          id: "gen",
          status: "generating",
          children: [item("hidden", "Private")],
        },
        item("b", "Two"),
        { type: "placeholder", id: "ph", children: [{ text: "Instruction" }] },
        item("c", "Three"),
      ]).markdown,
    ).toBe("1. One\n\n1. Two\n\n1. Three\n");
  });

  test("real body headings shift below scene depths 1, 2 and 3; text and rules stay literal", () => {
    const tree: ContentDocument = [
      { type: "h1", id: "a", children: [{ text: "One #" }] },
      { type: "h2", id: "b", children: [{ text: "Two\nlines" }] },
      { type: "h3", id: "c", children: [{ text: "Three", bold: true }] },
      p("d", { text: "# ordinary\n---" }),
      { type: "hr", id: "e", children: [{ text: "" }] },
    ];
    for (const depth of [1, 2, 3] as const) {
      expect(project(tree, depth).markdown).toBe(
        `${"#".repeat(1 + depth)} One \\#\n\n${"#".repeat(2 + depth)} Two lines\n\n${"#".repeat(3 + depth)} **Three**\n\n\\# ordinary\\\n\\---\n\n---\n`,
      );
    }
    expect(exportReadableMarkdown(tree)._unsafeUnwrap()).toStartWith(
      "# One \\#\n\n## Two lines\n\n### **Three**",
    );
  });

  test("invalid content is an error, never an apparently complete empty body", () => {
    for (const tree of [
      null,
      [{ type: "table", id: "t", children: [] }],
      [
        {
          type: "ai_segment",
          id: "s",
          status: "stopped",
          children: [p("a", { text: "x" })],
        },
      ],
    ]) {
      expect(projectManuscript(tree)._unsafeUnwrapErr().kind).toBe(
        "invalid_content",
      );
    }
  });

  test("source offsets track exact shown text across Unicode and note cuts", () => {
    const source = "Café cafe\u0301 👩‍🚀 [[private]] rain fell.";
    const result = project([
      p("a", { text: source }),
      p("b", { text: "Next." }),
    ]);
    const shown = "Café cafe\u0301 👩‍🚀 rain fell.";
    expect(result.plain.text).toBe(`${shown}\nNext.`);
    const cuts = writerNoteCuts(source);
    const indices = Array.from({ length: source.length }, (_, i) => i).filter(
      (i) => !cuts.some((cut) => i >= cut.start && i < cut.end),
    );
    for (const [i, offset] of indices.entries()) {
      expect(result.plain.map.toBlock(i)).toEqual({ blockId: "a", offset });
      expect(result.plain.map.toText("a", offset)).toBe(i);
    }
    const start = result.plain.text.indexOf("rain");
    expect(result.plain.map.toBlockRange(start, start + 4)).toEqual({
      blockId: "a",
      start: source.indexOf("rain"),
      end: source.indexOf("rain") + 4,
    });
    expect(result.plain.map.toBlock(shown.length)).toBeNull();
    expect(result.plain.map.toText("a", source.indexOf("private"))).toBe(
      start - 1,
    );
  });

  test("standalone, plain, model and lossless projections retain their existing treatment", () => {
    const tree = [
      p("a", { text: "He stopped. [[private reminder]] Rain fell." }),
    ];
    expect(exportReadableMarkdown(tree)._unsafeUnwrap()).toBe(
      "He stopped. \\[\\[private reminder\\]\\] Rain fell.\n",
    );
    expect(projectPlain(tree)._unsafeUnwrap().text).toBe(
      "He stopped. [[private reminder]] Rain fell.",
    );
    expect(projectProse(tree)._unsafeUnwrap().text).toBe(
      "He stopped. Rain fell.",
    );
    expect(projectAddressable(tree)._unsafeUnwrap().text).toBe(
      "[a] He stopped. [[private reminder]] Rain fell.",
    );
    const exact = exportMarkdown(tree)._unsafeUnwrap();
    project(tree);
    expect(exportMarkdown(tree)._unsafeUnwrap()).toBe(exact);
  });
});

test("all 2,460 link placements obey note cuts, including whitespace-only remnants", () => {
  let total = 0;
  let dropped = 0;
  let whitespaceOnly = 0;
  for (const [source, expected] of [
    ["Ship [[hide this]] sailed.", "Ship sailed."],
    ["[[hide this]] Ship sailed.", "Ship sailed."],
    ["Ship sailed. [[hide this]]", "Ship sailed."],
    ["Sh[[hide this]]ip sailed.", "Ship sailed."],
    ["Ship [[hide this]] [[other]] sailed.", "Ship sailed."],
    ["Ship [[hide this]]sailed.", "Ship sailed."],
    ["[[hide this]]", ""],
  ] as const) {
    const cuts = writerNoteCuts(source);
    for (let start = 0; start < source.length; start++) {
      for (let end = start + 1; end <= source.length; end++) {
        const label = source.slice(start, end);
        const visibleLabel = [...label]
          .filter(
            (_, i) =>
              !cuts.some(
                (cut) => start + i >= cut.start && start + i < cut.end,
              ),
          )
          .join("");
        const tree = [
          p(
            "a",
            { text: source.slice(0, start) },
            {
              type: "a",
              url: "signal-light",
              children: [{ text: label, italic: true }],
            },
            { text: source.slice(end) },
          ),
        ];
        const result = project(tree);
        expect(result.plain.text).toBe(expected);
        expect(result.count.words).toBe(expected ? 2 : 0);
        expect(result.markdown.includes("signal-light")).toBe(
          !!visibleLabel.trim(),
        );
        expect(result.markdown).not.toContain("hide this");
        expect(result.markdown).not.toContain("other");
        if (!visibleLabel.trim()) {
          dropped++;
          if (visibleLabel) whitespaceOnly++;
        }
        total++;
      }
    }
  }
  expect({ total, dropped, whitespaceOnly }).toEqual({
    total: 2460,
    dropped: 945,
    whitespaceOnly: 57,
  });
});

test("seeded valid trees project without mutation or synthesized content", () => {
  for (const tree of generateTrees(300, 71)) {
    const before = structuredClone(tree);
    const result = project(tree);
    expect(result.count).toEqual(countWords(result.plain.text));
    for (const span of result.plain.map.spans) {
      const blocks = tree.flatMap((block) =>
        block.type === "ai_segment"
          ? block.children
          : block.type === "placeholder"
            ? []
            : [block],
      );
      const block = blocks.find((block) => block.id === span.blockId);
      expect(block).toBeDefined();
      if (!block) continue;
      const source = blockText(block);
      let expected = "";
      let from = 0;
      for (const cut of span.cuts ?? []) {
        expected += source.slice(from, cut.start);
        from = cut.end;
      }
      expected += source.slice(from);
      expect(result.plain.text.slice(span.start, span.end)).toBe(expected);
    }
    expect(tree).toEqual(before);
  }
});
