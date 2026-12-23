/** Giving the focus to a document's prose, and saying where the caret goes. */
import type { Point } from "platejs";
import type { DocumentEditor } from "~/editor/document-editor";

/**
 * Slate skips a focus it believes it has already, as when what held it has
 * just left the page, so the element is asked as well.
 */
function focusAt(editor: DocumentEditor, at: Point | undefined) {
  if (at) editor.tf.focus({ at });
  else editor.tf.focus();
  const element = editor.api.toDOMNode(editor);
  if (element && !element.contains(document.activeElement))
    element.focus({ preventScroll: true });
}

/** Puts the caret at the start of the prose. False when there is none. */
export function toProse(editor: DocumentEditor | undefined): boolean {
  const start = editor?.api.start([]);
  if (!editor || !start) return false;
  focusAt(editor, start);
  return true;
}

/** Back to the prose: to `at`, else to where the caret was. */
export function backToProse(editor: DocumentEditor | undefined, at?: Point) {
  if (editor)
    focusAt(
      editor,
      at ?? (editor.selection === null ? editor.api.start([]) : undefined),
    );
}
