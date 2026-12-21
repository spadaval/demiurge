import { IS_ANDROID, RangeApi, type SlateEditor } from "platejs";
import { createPlatePlugin } from "platejs/react";

/** Home/End can move the browser caret before selectionchange reaches Slate.
 * Slate then inserts at the input target but restores its old selection. Sync
 * ordinary typing before Slate captures that old range. A different target is
 * intentional (spellcheck/replacement), so leave it and composition to Slate. */
export const InputSelectionPlugin = createPlatePlugin({
  key: "inputSelection",
  handlers: {
    onDOMBeforeInput: ({ editor, event }) => {
      const input = "nativeEvent" in event ? event.nativeEvent : event;
      if (
        !(input instanceof InputEvent) ||
        IS_ANDROID ||
        input.defaultPrevented ||
        !input.cancelable ||
        input.inputType !== "insertText" ||
        input.isComposing ||
        editor.api.isComposing() ||
        !input.data ||
        input.dataTransfer ||
        typeof input.getTargetRanges !== "function"
      )
        return;
      const selection = currentSelection(editor);
      if (!selection) return;
      const targets = input.getTargetRanges();
      if (targets.length !== 1) return;
      const target = targets[0];
      const current = selection.getRangeAt(0);
      if (
        !target ||
        target.startContainer !== current.startContainer ||
        target.startOffset !== current.startOffset ||
        target.endContainer !== current.endContainer ||
        target.endOffset !== current.endOffset
      )
        return;
      syncSelection(editor, selection);
      // Keep Slate's input, native insertion, history and link handling.
    },
    onCompositionStart: ({ editor, event }) => {
      // Slate's composing-state render can otherwise restore the old caret
      // before the first IME update, or delete an old expanded selection.
      // Android's input manager runs before this hook and owns its selection.
      if (IS_ANDROID || event.defaultPrevented || editor.api.isComposing())
        return;
      const selection = currentSelection(editor);
      if (selection) syncSelection(editor, selection);
    },
  },
});

function currentSelection(editor: SlateEditor) {
  const selection = editor.api.getWindow()?.getSelection();
  return selection?.rangeCount === 1 &&
    editor.api.hasEditableTarget(selection.anchorNode) &&
    editor.api.hasEditableTarget(selection.focusNode)
    ? selection
    : undefined;
}

function syncSelection(editor: SlateEditor, selection: Selection) {
  // Convert the Selection, rather than its ordered Range, to retain the
  // direction of a backwards selection when replacing selected text.
  const range = editor.api.toSlateRange(selection, {
    exactMatch: false,
    suppressThrow: true,
  });
  if (range && (!editor.selection || !RangeApi.equals(range, editor.selection)))
    editor.tf.select(range);
}
