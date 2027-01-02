import { describe, expect, test } from "bun:test";
import { toggleList } from "@platejs/list";
import type { Value } from "platejs";
import { canonicalize } from "~/content/canonicalize";
import { type ContentDocument, validateDocument } from "~/content/schema";
import {
  createDocumentEditor,
  type DocumentEditor,
  isEditorSuspended,
  suspendEditor,
} from "./document-editor";

const p = (text: string, id: string, extra: object = {}) => ({
  type: "p",
  id,
  ...extra,
  children: [{ text }],
});
const li = (text: string, id: string, indent = 1, style = "disc") =>
  p(text, id, { listStyleType: style, indent });

/** The editor's content as the save path sees it; fails the test if invalid. */
const content = (editor: DocumentEditor): ContentDocument => {
  const result = validateDocument(canonicalize(editor.children));
  if (result.isErr()) throw new Error(JSON.stringify(result.error));
  return result.value;
};
const ids = (editor: DocumentEditor) => editor.children.map((n) => n.id);

const dataTransfer = (data: Record<string, string>) => {
  const transfer = new DataTransfer();
  for (const [type, value] of Object.entries(data)) {
    transfer.setData(type, value);
  }
  return transfer;
};

/** Types `text` at the cursor one character at a time, as the keyboard does. */
const type = (editor: DocumentEditor, text: string) => {
  for (const char of text) editor.tf.insertText(char);
};

const EVERY_NODE: Value = [
  { type: "h1", id: "h", children: [{ text: "Title" }] },
  {
    type: "p",
    id: "p1",
    children: [
      { text: "Plain " },
      { text: "bold", bold: true },
      { text: " and " },
      { type: "a", url: "old-mill", children: [{ text: "a place" }] },
      { text: "." },
    ],
  },
  li("one", "l1"),
  li("two", "l2", 2, "decimal"),
  { type: "blockquote", id: "q", children: [{ text: "Quoted" }] },
  { type: "hr", id: "r", children: [{ text: "" }] },
  {
    type: "ai_segment",
    id: "s",
    status: "ready",
    children: [p("Generated", "s1"), p("More", "s2")],
  },
  { type: "placeholder", id: "ph", children: [{ text: "Describe the mill" }] },
];

describe("loading", () => {
  test("a valid document loads unchanged", () => {
    const editor = createDocumentEditor(structuredClone(EVERY_NODE));
    expect(content(editor)).toEqual(EVERY_NODE as ContentDocument);
  });

  test("repeated IDs are repaired: the first keeps it, later ones get fresh IDs", () => {
    const editor = createDocumentEditor([
      p("one", "a"),
      p("two", "a"),
      {
        type: "ai_segment",
        id: "s",
        status: "ready",
        children: [p("three", "a"), p("four", "s")],
      },
    ]);
    const tree = content(editor);
    expect(tree[0]?.id).toBe("a");
    expect(tree[1]?.id).not.toBe("a");
    expect(tree[2]?.id).toBe("s");
    const segment = tree[2];
    if (segment?.type !== "ai_segment") throw new Error("expected a segment");
    expect(segment.children.map((b) => b.id)).not.toContain("a");
    expect(segment.children.map((b) => b.id)).not.toContain("s");
    // Repair is not an undoable edit.
    expect(editor.history.undos).toHaveLength(0);
  });

  test("shapes outside the schema are repaired into it", () => {
    const editor = createDocumentEditor([
      {
        type: "h1",
        id: "h",
        listStyleType: "disc",
        indent: 1,
        children: [{ text: "H" }],
      },
      { type: "blockquote", id: "q", indent: 2, children: [{ text: "Q" }] },
      p("indented", "i", { indent: 2 }),
      li("todo", "t", 1, "todo"),
      p("checked", "c", { listStyleType: "disc", indent: 1, checked: true }),
      p("restart", "r", {
        listStyleType: "decimal",
        indent: 1,
        listRestart: 3,
      }),
      p("polite", "rp", {
        listStyleType: "decimal",
        indent: 1,
        listRestartPolite: 2,
      }),
      li("roman", "ro", 1, "upper-roman"),
      li("deep", "d", 40),
      { type: "callout", id: "x", children: [{ text: "callout" }] },
      {
        type: "p",
        id: "a",
        align: "center",
        children: [
          { text: "u", underline: true },
          {
            type: "a",
            url: "https://example.com",
            target: "_blank",
            children: [{ text: "ok" }],
          },
          { type: "a", url: "not a url", children: [{ text: "bad" }] },
          { type: "mention", children: [{ text: "@x" }] },
          { text: "", code: true },
        ],
      },
      {
        type: "placeholder",
        id: "ph",
        children: [{ text: "hint", bold: true }],
      },
    ]);
    const tree = content(editor);
    expect(tree.map((block) => block.type)).toEqual([
      "h1",
      "blockquote",
      "p",
      "p",
      "p",
      "p",
      "p",
      "p",
      "p",
      "p",
      "p",
      "placeholder",
    ]);
    expect(tree[2]).toEqual({
      type: "p",
      id: "i",
      children: [{ text: "indented" }],
    });
    expect(tree[3]).toMatchObject({ listStyleType: "disc", indent: 1 });
    expect(tree[7]).toMatchObject({ listStyleType: "decimal" });
    expect(tree[8]).toMatchObject({ indent: 32 });
    expect(tree[9]).toEqual({
      type: "p",
      id: "x",
      children: [{ text: "callout" }],
    });
  });
});

describe("links", () => {
  test("internal link targets are put in canonical-name form", () => {
    const editor = createDocumentEditor([
      {
        type: "p",
        id: "a",
        children: [
          { text: "" },
          { type: "a", url: "Old-Mill", children: [{ text: "mill" }] },
          { text: " " },
          { type: "a", url: "cafe\u0301 Noir", children: [{ text: "cafe" }] },
          { text: "" },
        ],
      },
    ]);
    const json = JSON.stringify(content(editor));
    expect(json).toContain('"url":"old-mill"');
    expect(json).toContain('"url":"caf\u00e9-noir"');
  });

  test("link URLs are kept in canonical (NFC) form", () => {
    const editor = createDocumentEditor([
      {
        type: "p",
        id: "a",
        children: [
          { text: "" },
          {
            type: "a",
            url: "https://example.com/cafe\u0301",
            children: [{ text: "cafe" }],
          },
          { text: "" },
        ],
      },
    ]);
    expect(JSON.stringify(content(editor))).toContain(
      '"url":"https://example.com/caf\u00e9"',
    );
  });
});

describe("editing stays inside the schema", () => {
  test("lists only apply to paragraphs, not headings or quotes", () => {
    const editor = createDocumentEditor([
      { type: "h2", id: "h", children: [{ text: "Heading" }] },
      { type: "blockquote", id: "q", children: [{ text: "Quote" }] },
    ]);
    editor.tf.select([]);
    toggleList(editor, { listStyleType: "disc" });
    expect(content(editor).map((b) => Object.keys(b).sort())).toEqual([
      ["children", "id", "type"],
      ["children", "id", "type"],
    ]);
  });

  test("a heading shortcut on a list item drops the list props", () => {
    const editor = createDocumentEditor([li("", "a")]);
    editor.tf.select({ path: [0, 0], offset: 0 });
    type(editor, "# Title");
    expect(content(editor)).toEqual([
      { type: "h1", id: "a", children: [{ text: "Title" }] },
    ]);
  });

  test("the bullet shortcut makes a disc list item", () => {
    const editor = createDocumentEditor([p("", "a")]);
    editor.tf.select({ path: [0, 0], offset: 0 });
    type(editor, "- item");
    expect(content(editor)).toEqual([li("item", "a")] as ContentDocument);
  });

  test("the rule shortcut inserts a horizontal rule", () => {
    const editor = createDocumentEditor([p("", "a")]);
    editor.tf.select({ path: [0, 0], offset: 0 });
    type(editor, "---");
    expect(content(editor).map((b) => b.type)).toEqual(["hr", "p"]);
  });

  test("the numbered-list shortcut does not record a restart", () => {
    const editor = createDocumentEditor([p("", "a")]);
    editor.tf.select({ path: [0, 0], offset: 0 });
    type(editor, "1. first");
    expect(content(editor)).toEqual([
      li("first", "a", 1, "decimal"),
    ] as ContentDocument);
  });

  test("Tab indents list items up to the schema's maximum and Shift+Tab ends the list", () => {
    const editor = createDocumentEditor([li("item", "a", 31), p("plain", "b")]);
    editor.tf.select({ path: [0, 0], offset: 0 });
    expect(editor.tf.tab({ reverse: false })).toBe(true);
    expect(editor.tf.tab({ reverse: false })).toBe(true);
    expect(content(editor)[0]).toMatchObject({ indent: 32 });

    const shallow = createDocumentEditor([li("item", "a", 1)]);
    shallow.tf.select({ path: [0, 0], offset: 0 });
    shallow.tf.tab({ reverse: true });
    expect(content(shallow)).toEqual([p("item", "a")] as ContentDocument);

    // A plain paragraph is not indented (no Indent-plugin paragraphs).
    editor.tf.select({ path: [1, 0], offset: 0 });
    editor.tf.tab({ reverse: false });
    expect(content(editor)[1]).toEqual(
      p("plain", "b") as ContentDocument[number],
    );
  });

  test("pasted h4–h6 become separate h3 blocks", () => {
    const paste = (editor: DocumentEditor) => {
      editor.tf.select(editor.api.end([editor.children.length - 1]) ?? []);
      editor.tf.insertData(
        dataTransfer({
          "text/html": "<h4>four</h4><h5>five</h5><h6>six</h6>",
          "text/plain": "four\nfive\nsix",
        }),
      );
      content(editor);
      return editor.children.map((block, i) => [
        block.type,
        editor.api.string([i]),
      ]);
    };
    expect(paste(createDocumentEditor([p("start", "a"), p("", "b")]))).toEqual([
      ["p", "start"],
      ["h3", "four"],
      ["h3", "five"],
      ["h3", "six"],
    ]);
    // Into non-empty text, the first block joins it, as any paste does.
    expect(paste(createDocumentEditor([p("start", "a")]))).toEqual([
      ["p", "startfour"],
      ["h3", "five"],
      ["h3", "six"],
    ]);
  });

  test("pasted HTML outside the schema is brought into it", () => {
    const editor = createDocumentEditor([p("start", "a")]);
    editor.tf.select({ path: [0, 0], offset: 5 });
    editor.tf.insertData(
      dataTransfer({
        "text/html": [
          '<ol start="3"><li>three</li><li>four<ol type="i"><li>roman</li></ol></li></ol>',
          '<ul><li><input type="checkbox" checked>task</li></ul>',
          '<h1 style="text-align:center">Heading</h1>',
          "<blockquote><p>q1</p><p>q2</p></blockquote>",
          '<p><a href="javascript:alert(1)">js</a> <a href="https://example.com" target="_blank">ok</a> <u>under</u></p>',
          "<table><tr><td>cell</td></tr></table>",
        ].join(""),
        "text/plain": "ignored",
      }),
    );
    const tree = content(editor);
    const json = JSON.stringify(tree);
    expect(json).not.toContain("javascript:");
    expect(json).not.toContain("listRestart");
    expect(json).toContain('"url":"https://example.com"');
  });
});

describe("nested blocks: split and merge", () => {
  test("splitting a list item keeps the ID above and the list props on both", () => {
    const editor = createDocumentEditor([li("hello world", "a", 2, "decimal")]);
    editor.tf.select({ path: [0, 0], offset: 5 });
    editor.tf.insertBreak();
    const tree = content(editor);
    expect(tree[0]).toEqual(
      li("hello", "a", 2, "decimal") as ContentDocument[number],
    );
    expect(tree[1]).toMatchObject({ listStyleType: "decimal", indent: 2 });
    expect(tree[1]?.id).not.toBe("a");
  });

  test("Enter in an empty list item ends the list instead of adding an item", () => {
    const editor = createDocumentEditor([li("one", "a"), li("", "b")]);
    editor.tf.select({ path: [1, 0], offset: 0 });
    editor.tf.insertBreak();
    expect(content(editor)).toEqual([
      li("one", "a"),
      p("", "b"),
    ] as ContentDocument);
  });

  test("merging a list item into the one above keeps the upper ID", () => {
    const editor = createDocumentEditor([li("one", "a"), li("two", "b", 2)]);
    editor.tf.select({ path: [1, 0], offset: 0 });
    // Backspace at the start of an item first outdents it out of the list…
    editor.tf.deleteBackward("character");
    editor.tf.deleteBackward("character");
    editor.tf.deleteBackward("character");
    expect(content(editor)).toEqual([li("onetwo", "a")] as ContentDocument);
    editor.tf.undo();
    editor.tf.undo();
    editor.tf.undo();
    expect(ids(editor)).toEqual(["a", "b"]);
  });

  test("Enter in a quote breaks the line inside it; Enter on an empty last line leaves it", () => {
    const editor = createDocumentEditor([
      { type: "blockquote", id: "q", children: [{ text: "first second" }] },
    ]);
    editor.tf.select({ path: [0, 0], offset: 5 });
    editor.tf.insertBreak();
    expect(content(editor)).toEqual([
      { type: "blockquote", id: "q", children: [{ text: "first\n second" }] },
    ]);
    editor.tf.select(editor.api.end([0]) ?? []);
    editor.tf.insertBreak();
    editor.tf.insertBreak();
    const exited = content(editor);
    expect(exited.map((b) => b.type)).toEqual(["blockquote", "p"]);
    expect(exited[0]?.id).toBe("q");
    expect(exited[1]?.id).not.toBe("q");
  });

  test("a paragraph merged into a quote takes the quote's ID and type", () => {
    const editor = createDocumentEditor([
      { type: "blockquote", id: "q", children: [{ text: "quote" }] },
      p(" after", "a"),
    ]);
    editor.tf.select({ path: [1, 0], offset: 0 });
    editor.tf.deleteBackward("character");
    expect(content(editor)).toEqual([
      { type: "blockquote", id: "q", children: [{ text: "quote after" }] },
    ]);
  });

  test("blocks inside an AI segment split and merge inside it", () => {
    const editor = createDocumentEditor([
      p("before", "b"),
      {
        type: "ai_segment",
        id: "s",
        status: "ready",
        children: [p("one two", "s1")],
      },
    ]);
    editor.tf.select({ path: [1, 0, 0], offset: 3 });
    editor.tf.insertBreak();
    const split = content(editor)[1];
    if (split?.type !== "ai_segment") throw new Error("expected a segment");
    expect(split.children.map((b) => b.id)[0]).toBe("s1");
    expect(split.children).toHaveLength(2);
    editor.tf.select({ path: [1, 1, 0], offset: 0 });
    editor.tf.deleteBackward("character");
    expect(content(editor)[1]).toEqual({
      type: "ai_segment",
      id: "s",
      status: "ready",
      children: [p("one two", "s1")],
    } as ContentDocument[number]);
  });
});

describe("placeholders", () => {
  test("typing into a placeholder replaces it with a paragraph under the same ID", () => {
    const editor = createDocumentEditor([
      {
        type: "placeholder",
        id: "ph",
        children: [{ text: "Describe the mill" }],
      },
    ]);
    editor.tf.select({ path: [0, 0], offset: 3 });
    type(editor, "Dusty");
    expect(content(editor)).toEqual([p("Dusty", "ph")] as ContentDocument);
  });

  test("pasting into a placeholder replaces it too", () => {
    const editor = createDocumentEditor([
      { type: "placeholder", id: "ph", children: [{ text: "hint" }] },
    ]);
    editor.tf.select({ path: [0, 0], offset: 0 });
    editor.tf.insertData(dataTransfer({ "text/plain": "pasted" }));
    expect(content(editor)).toEqual([p("pasted", "ph")] as ContentDocument);
  });
});

describe("a selection that spans a placeholder", () => {
  const hint = (text: string, id: string) => ({
    type: "placeholder",
    id,
    children: [{ text }],
  });
  const ORDERS = {
    "a paragraph, then a placeholder": [p("old", "a"), hint("cue", "b")],
    "a placeholder, then a paragraph": [hint("cue", "a"), p("old", "b")],
  };
  /** The same document with its hints as ordinary writing. */
  const asProse = (blocks: Value): Value =>
    blocks.map((block) => ({ ...block, type: "p" }));
  const range = (from: number, to: number, backward: boolean) => {
    const start = { path: [0, 0], offset: from };
    const end = { path: [1, 0], offset: to };
    return backward
      ? { anchor: end, focus: start }
      : { anchor: start, focus: end };
  };
  const caret = (offset: number) => {
    const point = { path: [0, 0], offset };
    return { anchor: point, focus: point };
  };

  for (const [order, blocks] of Object.entries(ORDERS))
    for (const backward of [false, true])
      describe(`${order}, selected ${backward ? "backward" : "forward"}`, () => {
        const open = (from = 0, to = 3, value: Value = blocks) => {
          const editor = createDocumentEditor(structuredClone(value));
          editor.tf.select(range(from, to, backward));
          return editor;
        };

        test("typing keeps every letter, and what is saved opens the same", () => {
          const editor = open();
          // The block that stays is the one that would between paragraphs.
          const ordinary = open(0, 3, asProse(blocks));
          ordinary.tf.insertText("O");
          const id = String(ids(ordinary)[0]);

          editor.tf.insertText("O");
          expect(content(editor)).toEqual([p("O", id)] as ContentDocument);
          expect(editor.selection).toEqual(caret(1));
          editor.tf.insertText("n");
          expect(content(editor)).toEqual([p("On", id)] as ContentDocument);
          expect(editor.selection).toEqual(caret(2));

          const saved = JSON.parse(JSON.stringify(content(editor)));
          expect(content(createDocumentEditor(saved))).toEqual([
            p("On", id),
          ] as ContentDocument);
        });

        test("a whole string or a paste replaces it too", () => {
          const typed = open();
          typed.tf.insertText("One storm");
          expect(content(typed)).toMatchObject([
            { type: "p", children: [{ text: "One storm" }] },
          ]);
          const pasted = open();
          pasted.tf.insertData(dataTransfer({ "text/plain": "One storm" }));
          type(pasted, "s");
          expect(content(pasted)).toMatchObject([
            { type: "p", children: [{ text: "One storms" }] },
          ]);
        });

        test("writing outside the selection stays, and none of the hint does", () => {
          const editor = open(1, 2);
          type(editor, "On");
          const text = blocks[0]?.type === "p" ? "oOn" : "Ond";
          expect(content(editor)).toMatchObject([
            { type: "p", children: [{ text }] },
          ]);
        });

        test("deleting it first, as an input method does, keeps the writing", () => {
          const editor = open(1, 2);
          editor.tf.deleteFragment();
          type(editor, "On");
          const text = blocks[0]?.type === "p" ? "oOn" : "Ond";
          expect(content(editor)).toMatchObject([
            { type: "p", children: [{ text }] },
          ]);
        });

        test("undo brings both blocks back, and redo the typing", async () => {
          const editor = open();
          // Undo steps are split where the editor has reported a change.
          await Promise.resolve();
          type(editor, "On");
          const typed = content(editor);
          while (editor.history.undos.length > 0) editor.tf.undo();
          expect(content(editor)).toEqual(blocks as ContentDocument);
          while (editor.history.redos.length > 0) editor.tf.redo();
          expect(content(editor)).toEqual(typed);
          type(editor, "e");
          expect(editor.api.string([])).toBe("One");
        });
      });

  test("a selection that ends where the placeholder starts leaves its hint", () => {
    const editor = createDocumentEditor([p("old", "a"), hint("cue", "b")]);
    editor.tf.select(range(0, 0, false));
    type(editor, "On");
    expect(content(editor)).toEqual([
      p("On", "a"),
      hint("cue", "b"),
    ] as ContentDocument);
  });

  test("an empty placeholder at the end of the document is replaced", () => {
    const editor = createDocumentEditor([p("old", "a"), hint("", "b")]);
    editor.tf.select(range(0, 0, false));
    type(editor, "On");
    expect(content(editor)).toMatchObject([
      { type: "p", children: [{ text: "On" }] },
    ]);
  });

  test("a placeholder between two paragraphs, and two placeholders", () => {
    for (const blocks of [
      [p("one", "a"), hint("cue", "b"), p("two", "c")],
      [hint("one", "a"), hint("two", "b")],
    ]) {
      const editor = createDocumentEditor(blocks);
      editor.tf.select({
        anchor: { path: [0, 0], offset: 0 },
        focus: { path: [blocks.length - 1, 0], offset: 3 },
      });
      type(editor, "On");
      expect(content(editor)).toMatchObject([
        { type: "p", children: [{ text: "On" }] },
      ]);
    }
  });
});

describe("Backspace and Delete between a placeholder and writing", () => {
  const hint = (text: string, id: string) => ({
    type: "placeholder",
    id,
    children: [{ text }],
  });
  const at = (path: number[], offset: number) => ({
    anchor: { path, offset },
    focus: { path, offset },
  });
  const open = (value: Value, path: number[], offset: number) => {
    const editor = createDocumentEditor(structuredClone(value));
    editor.tf.select(at(path, offset));
    return editor;
  };
  const press = (
    editor: DocumentEditor,
    key: "Backspace" | "Delete",
    unit: "character" | "word" | "line" = "character",
  ) =>
    key === "Backspace"
      ? editor.tf.deleteBackward(unit)
      : editor.tf.deleteForward(unit);

  const old = p("old words", "p");
  const cue = hint("the cue", "h");
  // The block, offset and key that join the two, and the caret after.
  const EDGES = [
    ["Backspace", "the writing after a hint", [cue, old], [1, 0], 0, 0],
    ["Delete", "a hint before writing", [cue, old], [0, 0], 7, 0],
    ["Backspace", "a hint after writing", [old, cue], [1, 0], 0, 9],
    ["Delete", "the writing before a hint", [old, cue], [0, 0], 9, 9],
  ] as const;

  // Backspace by line needs the page (delete-line.app.test.tsx).
  for (const [key, where, blocks, path, offset, caret] of EDGES)
    for (const unit of key === "Delete"
      ? (["character", "word", "line"] as const)
      : (["character", "word"] as const))
      test(`${key} by ${unit} in ${where} keeps the writing alone`, async () => {
        const value: Value = structuredClone([...blocks]);
        const editor = open(value, [...path], offset);
        await Promise.resolve();
        press(editor, key, unit);
        expect(content(editor)).toEqual([old] as ContentDocument);
        expect(editor.selection).toEqual(at([0, 0], caret));

        await Promise.resolve();
        type(editor, "On");
        const typed = `${"old words".slice(0, caret)}On${"old words".slice(caret)}`;
        expect(content(editor)).toEqual([p(typed, "p")] as ContentDocument);
        expect(editor.selection).toEqual(at([0, 0], caret + 2));

        while (editor.history.undos.length > 0) editor.tf.undo();
        expect(content(editor)).toEqual(value as ContentDocument);
        while (editor.history.redos.length > 0) editor.tf.redo();
        expect(content(editor)).toEqual([p(typed, "p")] as ContentDocument);
      });

  test("one undo brings the hint back", async () => {
    const editor = open([cue, old], [1, 0], 0);
    await Promise.resolve();
    press(editor, "Backspace");
    editor.tf.undo();
    expect(content(editor)).toEqual([cue, old] as ContentDocument);
    expect(editor.selection).toEqual(at([1, 0], 0));
  });

  test("headings, quotes, list items, marked text and AI text stay whole", () => {
    const blocks: Value = [
      { type: "h2", id: "p", children: [{ text: "old" }] },
      { type: "blockquote", id: "p", children: [{ text: "old" }] },
      li("old", "p"),
      {
        type: "p",
        id: "p",
        children: [{ text: "o" }, { text: "ld", bold: true }],
      },
      {
        type: "ai_segment",
        id: "s",
        status: "ready",
        children: [p("old", "p"), p("more", "q")],
      },
    ];
    for (const block of blocks) {
      const before = createDocumentEditor([structuredClone(block), cue]);
      before.tf.select(at([1, 0], 0));
      press(before, "Backspace");
      expect(content(before)).toEqual([block] as ContentDocument);
      const after = open([cue, block], [0, 0], 7);
      press(after, "Delete");
      expect(content(after)).toEqual([block] as ContentDocument);
    }
  });

  test("an empty hint goes, and the writing keeps its block", () => {
    const empty = hint("", "h");
    const after = open([empty, old], [1, 0], 0);
    press(after, "Backspace");
    expect(content(after)).toEqual([old] as ContentDocument);
    const before = open([old, empty], [0, 0], 9);
    press(before, "Delete");
    expect(content(before)).toEqual([old] as ContentDocument);
  });

  test("an empty paragraph goes, and the hint stays", () => {
    for (const [key, value, path, offset] of [
      ["Backspace", [cue, p("", "p")], [1, 0], 0],
      ["Delete", [cue, p("", "p")], [0, 0], 7],
      ["Backspace", [p("", "p"), cue], [1, 0], 0],
      ["Delete", [p("", "p"), cue], [0, 0], 0],
    ] as const) {
      const editor = open(structuredClone([...value]), [...path], offset);
      press(editor, key);
      expect(content(editor)).toEqual([cue] as ContentDocument);
    }
  });

  test("any other empty block goes too, and the hint stays", () => {
    const segment = (...children: Value) => ({
      type: "ai_segment",
      id: "s",
      status: "ready",
      children,
    });
    const full = segment(p("more", "q"));
    for (const [block, left] of [
      [{ type: "h2", id: "p", children: [{ text: "" }] }, []],
      [{ type: "blockquote", id: "p", children: [{ text: "" }] }, []],
      [li("", "p"), []],
      [segment(p("", "p")), []],
      [segment(p("more", "q"), p("", "p")), [full]],
    ] as [Value[number], Value][])
      for (const unit of ["character", "word"] as const)
        for (const key of ["Backspace", "Delete"] as const) {
          const editor = createDocumentEditor(structuredClone([block, cue]));
          const edge =
            key === "Backspace" ? editor.api.start([1]) : editor.api.end([0]);
          if (!edge) throw new Error("no edge");
          editor.tf.select(edge);
          press(editor, key, unit);
          expect(content(editor)).toEqual([...left, cue] as ContentDocument);
          // The caret is in the hint, so the next key replaces it.
          if (key === "Backspace") {
            type(editor, "On");
            expect(content(editor)).toEqual([
              ...left,
              p("On", "h"),
            ] as ContentDocument);
          }
        }
  });

  test("an empty block after a hint goes too, with the caret in the hint", () => {
    for (const block of [
      { type: "blockquote", id: "p", children: [{ text: "" }] },
      li("", "p"),
      {
        type: "ai_segment",
        id: "s",
        status: "ready",
        children: [p("", "p")],
      },
    ]) {
      const editor = open([cue, block], [0, 0], 7);
      press(editor, "Delete");
      expect(content(editor)).toEqual([cue] as ContentDocument);
      expect(editor.selection).toEqual(at([0, 0], 7));
    }
  });

  test("deleting inside a hint edits it, and paragraphs still join", () => {
    const inside = open([cue, old], [0, 0], 7);
    press(inside, "Backspace");
    expect(content(inside)).toEqual([
      hint("the cu", "h"),
      old,
    ] as ContentDocument);
    press(inside, "Backspace", "word");
    expect(content(inside)).toEqual([
      hint("the ", "h"),
      old,
    ] as ContentDocument);
    const paragraphs = open([p("one", "a"), p("two", "b")], [1, 0], 0);
    press(paragraphs, "Backspace");
    expect(content(paragraphs)).toEqual([p("onetwo", "a")] as ContentDocument);
  });
});

test("a suspended editor takes selections but no writing until released", () => {
  const editor = createDocumentEditor([p("Kept", "a")]);
  editor.tf.select({ path: [0, 0], offset: 4 });
  const release = suspendEditor(editor);
  const second = suspendEditor(editor);
  expect(isEditorSuspended(editor)).toBe(true);
  editor.tf.insertText(" lost");
  editor.tf.insertNodes(p("Also lost", "b"));
  editor.tf.select({ path: [0, 0], offset: 0 });
  expect(editor.api.string([])).toBe("Kept");
  expect(editor.selection?.anchor.offset).toBe(0);
  release();
  release();
  expect(isEditorSuspended(editor)).toBe(true);
  second();
  expect(isEditorSuspended(editor)).toBe(false);
  editor.tf.insertText("Now ");
  expect(editor.api.string([])).toBe("Now Kept");
});
