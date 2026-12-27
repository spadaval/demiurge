import { IS_ANDROID, RangeApi, type SlateEditor } from "platejs";
import { createPlatePlugin } from "platejs/react";
import { EDITOR_TO_PENDING_DIFFS, Hotkeys, IS_NODE_MAP_DIRTY } from "slate-dom";

/** A click, Home or End can move the browser caret up to 100 ms before Slate
 * reads it. Slate then moves an arrow from its old selection, and inserts at
 * the input target but restores that old selection. Sync before either. A
 * different target is intentional (spellcheck/replacement), so leave it and
 * composition to Slate. */
export const InputSelectionPlugin = createPlatePlugin({
  key: "inputSelection",
  handlers: {
    onKeyDown: ({ editor, event }) => {
      const key = event.nativeEvent;
      if (
        event.defaultPrevented ||
        key.isComposing ||
        editor.api.isComposing() ||
        !movedBySlate(key) ||
        // Android's input manager has typed text that Slate has not.
        EDITOR_TO_PENDING_DIFFS.get(slateKey(editor))?.length
      )
        return;
      const selection = currentSelection(editor);
      if (selection) syncSelection(editor, selection);
    },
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

/** The arrows Slate moves itself. The browser moves the caret for the others,
 * and rendering a sync after that would put it back. */
const movedBySlate = (event: KeyboardEvent) =>
  Hotkeys.isMoveBackward(event) ||
  Hotkeys.isMoveForward(event) ||
  Hotkeys.isMoveWordBackward(event) ||
  Hotkeys.isMoveWordForward(event) ||
  Hotkeys.isMoveLineBackward(event) ||
  Hotkeys.isMoveLineForward(event);

/** Plate wraps the editor type but uses the same object as Slate's map key. */
const slateKey = (editor: SlateEditor) =>
  editor as unknown as Parameters<typeof IS_NODE_MAP_DIRTY.get>[0];

function currentSelection(editor: SlateEditor) {
  // Until React renders Slate's last edit or move, the DOM still points at the
  // previous text and caret, as while an arrow is held down. Use Slate's own
  // guard for every path; despite its name, a move of the caret sets it too.
  if (IS_NODE_MAP_DIRTY.get(slateKey(editor))) return;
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
