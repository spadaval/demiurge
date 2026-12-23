import { expect, test } from "bun:test";
import { createDocumentEditor } from "./document-editor";
import { holdEditor, movedOffset } from "./outside-write";

const p = (id: string, text: string) => ({
  type: "p",
  id,
  children: [{ text }],
});
type Editor = ReturnType<typeof createDocumentEditor>;
const shown = (editor: Editor) =>
  editor.children
    .map(({ id, children }) => `${id}:${children.map((c) => c.text).join("")}`)
    .join(" ");
const at = (editor: Editor, id: string, offset: number) => ({
  path: [editor.children.findIndex((block) => block.id === id), 0],
  offset,
});

test("an offset goes with the text around it", () => {
  expect(movedOffset("one two", "one two", 5)).toBe(5);
  expect(movedOffset("one two", "zero one two", 5)).toBe(10);
  expect(movedOffset("one two", "one two three", 3)).toBe(3);
  expect(movedOffset("one big two", "one two", 9)).toBe(5);
  // In what is gone: where it was.
  expect(movedOffset("one big two", "one two", 6)).toBe(4);
  expect(movedOffset("abc", "", 2)).toBe(0);
});

test("leaves blocks that stay as they are, wherever they end up", () => {
  const editor = createDocumentEditor([p("a", "a"), p("b", "b"), p("c", "c")]);
  const [a, , c] = editor.children;
  const hold = holdEditor(editor);
  hold.replace([p("c", "c"), p("n", "new"), p("b", "B"), p("a", "a")]);
  hold.release();
  expect(shown(editor)).toBe("c:c n:new b:B a:a");
  expect(editor.children[0]).toBe(c as never);
  expect(editor.children[3]).toBe(a as never);
});

test("keeps a selection's two ends", () => {
  const editor = createDocumentEditor([p("a", "first"), p("b", "second")]);
  editor.tf.select({ anchor: at(editor, "b", 6), focus: at(editor, "a", 2) });
  const hold = holdEditor(editor);
  hold.replace([p("n", "new"), p("a", "first"), p("b", "a second")]);
  hold.release();
  expect(editor.selection).toEqual({
    anchor: at(editor, "b", 8),
    focus: at(editor, "a", 2),
  });
});

test("a caret in a paragraph that is gone stays in the document", () => {
  const editor = createDocumentEditor([p("a", "a"), p("b", "b")]);
  editor.tf.select(at(editor, "b", 1));
  const hold = holdEditor(editor);
  editor.tf.insertText("!");
  hold.replace([p("a", "a")]);
  hold.release();
  // What was typed goes where the caret is then, rather than nowhere.
  expect(shown(editor)).toBe("a:a!");
  expect(editor.selection?.focus).toEqual(at(editor, "a", 2));
});

test("typing goes on after what was typed into a block that changed", () => {
  const editor = createDocumentEditor([p("a", "Agent"), p("b", "Two")]);
  editor.tf.select(at(editor, "a", 5));
  const hold = holdEditor(editor);
  editor.tf.insertText("!");
  editor.tf.insertText("?");
  hold.replace([p("a", "One"), p("b", "Two")]);
  // The block is as it will be, and the hold isn't over.
  editor.tf.insertText(";");
  hold.release();
  editor.tf.insertText("NEXT");
  expect(shown(editor)).toBe("a:One!?;NEXT b:Two");
});

test("typing goes on in the paragraph that was begun meanwhile", () => {
  const editor = createDocumentEditor([p("a", "Agent"), p("b", "Two")]);
  editor.tf.select(at(editor, "a", 5));
  const hold = holdEditor(editor);
  editor.tf.insertBreak();
  editor.tf.insertText("Then");
  hold.replace([p("a", "One"), p("b", "Two")]);
  hold.release();
  editor.tf.insertText(" more");
  expect(shown(editor)).toMatch(/^a:One \S+:Then more b:Two$/);
});

test("a caret moved after the last input stays where it was put", () => {
  const editor = createDocumentEditor([p("a", "Agent"), p("b", "Two")]);
  editor.tf.select(at(editor, "a", 5));
  const hold = holdEditor(editor);
  editor.tf.insertText("!");
  editor.tf.select(at(editor, "b", 1));
  hold.replace([p("a", "One"), p("b", "Two")]);
  hold.release();
  expect(shown(editor)).toBe("a:One! b:Two");
  expect(editor.selection?.focus).toEqual(at(editor, "b", 1));
});

test("replacing every block leaves a caret that can type", () => {
  const editor = createDocumentEditor([p("a", "a")]);
  editor.tf.select(at(editor, "a", 1));
  const hold = holdEditor(editor);
  editor.tf.insertText("!");
  hold.replace([p("z", "z")]);
  hold.release();
  expect(shown(editor)).toBe("z:z!");
  expect(editor.selection?.focus).toEqual(at(editor, "z", 2));
});

test("input goes in where the caret was when it was typed", () => {
  const editor = createDocumentEditor([p("a", "one"), p("b", "two")]);
  editor.tf.select(at(editor, "a", 3));
  const hold = holdEditor(editor);
  editor.tf.insertText("1");
  editor.tf.insertText("2");
  editor.tf.select(at(editor, "b", 0));
  editor.tf.insertText("3");
  editor.tf.deleteForward("character");
  hold.replace([p("b", "two"), p("a", "one")]);
  expect(shown(editor)).toBe("b:two a:one");
  hold.release();
  expect(shown(editor)).toBe("b:3wo a:one12");
  expect(editor.selection?.focus).toEqual(at(editor, "b", 1));
});

test("what the browser would type itself waits as well", () => {
  const editor = createDocumentEditor([p("a", "one")]);
  editor.tf.select(at(editor, "a", 3));
  const handler = editor.plugins.heldInput?.handlers.onDOMBeforeInput as (
    context: unknown,
  ) => boolean | undefined;
  const type = (inputType: string, data: string | null = null) => {
    const event = new InputEvent("beforeinput", {
      inputType,
      data,
      cancelable: true,
    });
    return { taken: handler({ editor, event }) === true, event };
  };
  expect(type("insertText", "x").taken).toBe(false);
  const hold = holdEditor(editor);
  const { taken, event } = type("insertText", "!");
  expect(taken && event.defaultPrevented).toBe(true);
  type("insertText", "?");
  type("deleteContentBackward");
  type("insertParagraph");
  type("insertText", "next");
  expect(shown(editor)).toBe("a:one");
  hold.release();
  expect(shown(editor)).toMatch(/^a:one! \S+:next$/);
});
