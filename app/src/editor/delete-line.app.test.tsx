import "../test/happy-dom";
import { expect, test } from "bun:test";
import { Plate, PlateContent } from "platejs/react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { createDocumentEditor } from "./document-editor";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// Slate finds the line in the page, so this needs a mounted editor.
test("Backspace by line at the edge of a placeholder joins nothing", async () => {
  const old = { type: "p", id: "p", children: [{ text: "old" }] };
  const cue = { type: "placeholder", id: "h", children: [{ text: "cue" }] };
  for (const value of [
    [cue, old],
    [old, cue],
  ]) {
    const editor = createDocumentEditor(structuredClone(value));
    const view = document.createElement("div");
    document.body.append(view);
    const root = createRoot(view);
    await act(async () =>
      root.render(
        <Plate editor={editor}>
          <PlateContent />
        </Plate>,
      ),
    );
    const caret = { path: [1, 0], offset: 0 };
    await act(async () => {
      editor.tf.select({ anchor: caret, focus: caret });
      editor.tf.deleteBackward("line");
    });
    expect(editor.children).toEqual(value);
    expect(editor.selection).toEqual({ anchor: caret, focus: caret });
    await act(async () => root.unmount());
    view.remove();
  }
});
