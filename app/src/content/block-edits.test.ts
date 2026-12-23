import { describe, expect, test } from "bun:test";
import {
  type BlockEdits,
  editBlocks,
  shownBlock,
  type TextSplice,
} from "./block-edits";
import { inlinesText } from "./inlines";
import { addressableBlocks, projectAddressable } from "./projections";
import { type ContentDocument, type Inline, validateDocument } from "./schema";
import { generateTrees, p } from "./test-trees";
import { writerNotes } from "./writer-notes";

const NONE: BlockEdits = { replace: [], insert: [], delete: [] };
const ids = () => {
  let n = 0;
  return () => `new_${++n}`;
};
const edit = (document: ContentDocument, edits: Partial<BlockEdits>) =>
  editBlocks(document, { ...NONE, ...edits }, ids());
const edited = (document: ContentDocument, edits: Partial<BlockEdits>) =>
  edit(document, edits)._unsafeUnwrap().document;
/** The paragraph `children` make once their text is replaced with `text`. */
const replaced = (children: Inline[], text: string) => {
  const [block] = edited([p("a", ...children)], {
    replace: [{ block: "a", text }],
  });
  return block?.children;
};
const segment = (
  id: string,
  children: ReturnType<typeof p>[],
  status: "ready" | "generating" = "ready",
) => ({ type: "ai_segment" as const, id, status, children });

const respliced = (text: string, splices: readonly TextSplice[]) =>
  splices.reduceRight(
    (now, { offset, removed, inserted }) =>
      now.slice(0, offset) + inserted + now.slice(offset + removed),
    text,
  );

describe("replacing a block", () => {
  const link = (text: string): Inline => ({
    type: "a",
    url: "old-mill",
    children: [{ text }],
  });

  test("words in both keep their marks and links", () => {
    expect(
      replaced(
        [
          { text: "Mara " },
          { text: "ran", italic: true },
          { text: " to " },
          link("the mill"),
          { text: " at dusk." },
        ],
        "Mara ran fast to the mill at dawn.",
      ),
    ).toEqual([
      { text: "Mara " },
      { text: "ran", italic: true },
      { text: " fast to " },
      link("the mill"),
      { text: " at dawn." },
    ]);
  });

  test("new words take the marks they stand among", () => {
    expect(
      replaced(
        [{ text: "He was " }, { text: "very tired", bold: true }],
        "He was very, very tired",
      ),
    ).toEqual([{ text: "He was " }, { text: "very, very tired", bold: true }]);
    expect(replaced([{ text: "Go away", italic: true }], "Come back")).toEqual([
      { text: "Come back", italic: true },
    ]);
  });

  test("a link whose words all went goes with them", () => {
    expect(
      replaced(
        [{ text: "By " }, link("the mill"), { text: "." }],
        "By lamplight.",
      ),
    ).toEqual([{ text: "By lamplight." }]);
    expect(
      replaced(
        [{ text: "By " }, link("the old mill"), { text: "." }],
        "By the burnt mill.",
      ),
    ).toEqual([{ text: "By " }, link("the burnt mill"), { text: "." }]);
  });

  test("the new text can write emphasis and links", () => {
    expect(replaced([{ text: "It was late." }], "It was *very* late.")).toEqual(
      [{ text: "It was " }, { text: "very", italic: true }, { text: " late." }],
    );
  });

  test("characters the writer typed are not read as formatting", () => {
    expect(
      replaced(
        [{ text: "The sign said *closed* today." }],
        "The sign said *closed* again.",
      ),
    ).toEqual([{ text: "The sign said *closed* again." }]);
  });

  test("its type and place in a list stay, and the marker isn't text", () => {
    const document: ContentDocument = [
      { type: "h2", id: "h", children: [{ text: "Arrival" }] },
      {
        type: "p",
        id: "l",
        listStyleType: "disc",
        indent: 1,
        children: [{ text: "rope" }],
      },
    ];
    expect(
      edited(document, {
        replace: [
          { block: "h", text: "## Departure" },
          { block: "l", text: "- lamp" },
        ],
      }),
    ).toEqual([
      { type: "h2", id: "h", children: [{ text: "Departure" }] },
      {
        type: "p",
        id: "l",
        listStyleType: "disc",
        indent: 1,
        children: [{ text: "lamp" }],
      },
    ]);
  });

  test("a paragraph of thousands of words keeps every mark", () => {
    const words = Array.from({ length: 3000 }, (_, i) => `w${i}`);
    const children = words.flatMap((word, i): Inline[] => [
      { text: word, ...(i % 7 === 0 ? { bold: true as const } : {}) },
      { text: " " },
    ]);
    const text = words.map((word, i) => (i % 5 === 1 ? "new" : word)).join(" ");
    const result = replaced(children, text) as Inline[];
    const bold = result.filter((leaf) => !("type" in leaf) && leaf.bold);
    expect(inlinesText(result)).toBe(text);
    expect(bold.map((leaf) => inlinesText([leaf]))).toContain("w14");
    expect(bold.length).toBeGreaterThan(300);
  });
});

describe("writer notes", () => {
  const note = "[[check the tide]]";
  test("stay where they were among the words", () => {
    expect(
      replaced(
        [{ text: `He waited. ${note} The boat came.` }],
        "He waited an hour. The boat left.",
      ),
    ).toEqual([{ text: `He waited an hour. ${note} The boat left.` }]);
    expect(
      replaced([{ text: `He waited. ${note}` }], "He waited. Nobody came."),
    ).toEqual([{ text: `He waited. ${note} Nobody came.` }]);
  });

  test("a deleted block leaves its notes", () => {
    const { document, removed, changed } = edit(
      [p("a", { text: `One ${note} two [[b]].` }), p("b", { text: "x" })],
      { delete: ["a", "b"] },
    )._unsafeUnwrap();
    expect(document).toEqual([p("a", { text: `${note} [[b]]` })]);
    expect([...removed]).toEqual(["b"]);
    expect(respliced(`One ${note} two [[b]].`, changed.get("a") ?? [])).toBe(
      `${note} [[b]]`,
    );
  });

  test("a model can't write or see one", () => {
    expect(
      edit([p("a", { text: "x" })], {
        replace: [{ block: "a", text: "y [[mine]]" }],
      }).isErr(),
    ).toBe(true);
    const [shown] = addressableBlocks([p("a", { text: `x ${note}` })]);
    const [without] = addressableBlocks([p("a", { text: "x" })]);
    if (!shown || !without) throw new Error("not listed");
    expect(shownBlock(shown)).toBe(shownBlock(without));
  });
});

describe("inserting and deleting", () => {
  const document: ContentDocument = [
    p("a", { text: "A" }),
    segment("s", [p("s1", { text: "S1" }), p("s2", { text: "S2" })]),
    p("b", { text: "B" }),
  ];
  const shape = (result: ContentDocument) =>
    result.map((block) =>
      block.type === "ai_segment"
        ? block.children.map(({ children }) => inlinesText(children))
        : inlinesText(block.children),
    );

  test("new paragraphs go after the block named", () => {
    expect(
      shape(
        edited(document, {
          insert: [
            { after: null, text: "first" },
            { after: "a", text: "one\n\ntwo" },
            { after: "s1", text: "inside" },
            { after: "s2", text: "outside" },
          ],
        }),
      ),
    ).toEqual([
      "first",
      "A",
      "one",
      "two",
      ["S1", "inside", "S2"],
      "outside",
      "B",
    ]);
  });

  test("a delete across a segment's edge takes only what it names", () => {
    expect(shape(edited(document, { delete: ["a", "s1"] }))).toEqual([
      ["S2"],
      "B",
    ]);
    expect(shape(edited(document, { delete: ["s2", "b"] }))).toEqual([
      "A",
      ["S1"],
    ]);
    const whole = edit(document, {
      delete: ["s1", "s2"],
      insert: [{ after: "s1", text: "new" }],
    })._unsafeUnwrap();
    expect(shape(whole.document)).toEqual(["A", ["new"], "B"]);
    const { document: rest, removed } = edit(document, {
      delete: ["a", "s1", "s2"],
    })._unsafeUnwrap();
    expect(shape(rest)).toEqual(["B"]);
    expect(removed.has("s")).toBe(true);
  });

  test("a document always has a block to type in", () => {
    expect(edited([p("a", { text: "A" })], { delete: ["a"] })).toEqual([
      p("new_1", { text: "" }),
    ]);
  });

  test("refuses what it can't do, and does none of it", () => {
    const hold: ContentDocument = [
      { type: "placeholder", id: "ph", children: [{ text: "Hint" }] },
      { type: "hr", id: "r", children: [{ text: "" }] },
      segment("g", [p("g1", { text: "…" })], "generating"),
      p("a", { text: "A" }),
    ];
    for (const edits of [
      { delete: ["gone"] },
      { delete: ["g"] },
      { delete: ["ph"] },
      { replace: [{ block: "r", text: "x" }] },
      { replace: [{ block: "g1", text: "x" }] },
      { insert: [{ after: "g1", text: "x" }] },
      { insert: [{ after: "a", text: "  " }] },
      { replace: [{ block: "a", text: "one\n\ntwo" }] },
      { replace: [{ block: "a", text: " " }] },
      { replace: [{ block: "a", text: "x" }], delete: ["a"] },
    ])
      expect(edit(hold, edits).isErr()).toBe(true);
  });
});

test("any edit gives a valid document with the words asked for", () => {
  const samples = [
    "",
    "A new line.",
    "Something **bold** and [linked](old-mill), then more.",
    "one two three",
  ];
  let edits = 0;
  for (const tree of generateTrees(300)) {
    const blocks = addressableBlocks(tree).filter(
      ({ block }) => block.type !== "placeholder",
    );
    const within = new Set(
      tree.flatMap((block) =>
        block.type === "ai_segment" && block.status === "generating"
          ? block.children.map(({ id }) => id)
          : [],
      ),
    );
    for (const [i, { block, text }] of blocks.entries()) {
      if (within.has(block.id) || block.type === "hr") continue;
      const said = projectAddressable([{ ...block }] as ContentDocument)
        ._unsafeUnwrap()
        .text.replace(/^\[[^\]]*\] /, "");
      const words = said.split(" ");
      const wanted =
        i % 2 === 0
          ? (samples[(i % 6) >> 1] ?? "") || "Changed."
          : [...words.slice(0, 1), "changed", ...words.slice(2)].join(" ");
      const result = edit(tree, {
        replace: [{ block: block.id, text: wanted }],
      });
      // Only a refusal may leave it as it was.
      if (result.isErr()) continue;
      edits += 1;
      const { document, changed } = result.value;
      expect(validateDocument(document).isOk()).toBe(true);
      const after = addressableBlocks(document).find(
        (entry) => entry.block.id === block.id,
      );
      expect(writerNotes(after?.text ?? "").map(({ note }) => note)).toEqual(
        writerNotes(text).map(({ note }) => note),
      );
      const splices = changed.get(block.id);
      if (splices) expect(respliced(text, splices)).toBe(after?.text ?? "");
    }
  }
  expect(edits).toBeGreaterThan(100);
});
