import { expect, test } from "bun:test";
import { createDocumentEditor } from "~/editor/document-editor";
import { scratchpadSelection } from "./scratchpad-selection";

const fixture = () =>
  createDocumentEditor([
    { type: "p", id: "a", children: [{ text: "UNSELECTED Choose this" }] },
    { type: "p", id: "b", children: [{ text: "and this OUTSIDE" }] },
  ]);
const range = {
  anchor: { path: [0, 0], offset: 11 },
  focus: { path: [1, 0], offset: 8 },
};
test("an exact cross-block choice survives pointer or keyboard toolbar blur", async () => {
  const editor = fixture();
  const boundary = scratchpadSelection(editor);
  editor.tf.select(range);
  await Promise.resolve();
  editor.tf.deselect();
  await Promise.resolve();
  const choice = boundary.capture(false);
  expect(choice?.text).toBe("Choose this\nand this");
  expect(choice?.valid()).toBe(true);
  const whole = boundary.capture(true);
  expect(whole?.text).toContain("UNSELECTED");
  expect(boundary.capture(false)?.text).toBe(choice?.text);
  boundary.dispose();
  expect(choice?.valid()).toBe(false);
});
test("collapsed, absent and stale ranges never become whole-page choices", async () => {
  const editor = fixture();
  const boundary = scratchpadSelection(editor);
  expect(boundary.capture(false)).toBeNull();
  editor.tf.select(range);
  await Promise.resolve();
  const choice = boundary.capture(false);
  editor.tf.select({ path: [0, 0], offset: 0 });
  await Promise.resolve();
  expect(choice?.valid()).toBe(false);
  expect(boundary.capture(false)).toBeNull();
  editor.tf.select(range);
  await Promise.resolve();
  const second = boundary.capture(false);
  editor.tf.insertText("changed", { at: { path: [0, 0], offset: 0 } });
  await Promise.resolve();
  expect(second?.valid()).toBe(false);
  boundary.dispose();
});

test("a selection made in the same batch as an edit survives toolbar blur", async () => {
  const editor = fixture();
  const boundary = scratchpadSelection(editor);
  editor.tf.withoutNormalizing(() => {
    editor.tf.insertText("new ", { at: { path: [0, 0], offset: 11 } });
    editor.tf.select(range);
  });
  await Promise.resolve();
  editor.tf.deselect();
  await Promise.resolve();
  expect(boundary.capture(false)?.text).toBe("new Choose this\nand this");
  boundary.dispose();
});
