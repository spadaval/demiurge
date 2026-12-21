import { NodeApi, RangeApi, TextApi, type TRange } from "platejs";
import type { DocumentEditor } from "~/editor/document-editor";
import { subscribeEditor } from "./sources-model";

export type ScratchpadChoice = {
  kind: "Scratchpad selection" | "Scratchpad whole page";
  text: string;
  valid: () => boolean;
};
const content = (editor: DocumentEditor) => JSON.stringify(editor.children);
const sameRange = (a: TRange, b: TRange) =>
  JSON.stringify(a) === JSON.stringify(b);

/** An explicit disclosure boundary, also usable by Scratchpad discussions.
 * Blur may remove Slate's range. Keep its exact copy across toolbar focus,
 * but invalidate it on content edits or a deliberate collapsed selection.
 * Never search for matching text or fall back to the entire document. */
export function scratchpadSelection(editor: DocumentEditor) {
  let baseline = content(editor);
  let chosen: TRange | null = null;
  let disposed = false;
  function observe() {
    const next = content(editor);
    if (next !== baseline) {
      baseline = next;
      // An edit and a new selection can arrive in the same batch.
      chosen = null;
    }
    if (editor.selection)
      chosen = RangeApi.isCollapsed(editor.selection)
        ? null
        : structuredClone(editor.selection);
  }
  observe();
  const unsubscribe = subscribeEditor(editor, observe);
  function capture(whole: boolean): ScratchpadChoice | null {
    if (disposed) return null;
    // A toolbar activation may precede the editor's batched notification.
    observe();
    const before = content(editor);
    const range = chosen && structuredClone(chosen);
    if (
      !whole &&
      range &&
      [range.anchor, range.focus].some((point) => {
        const leaf = editor.api.node(point.path)?.[0];
        return (
          !TextApi.isText(leaf) ||
          !Number.isInteger(point.offset) ||
          point.offset < 0 ||
          point.offset > leaf.text.length
        );
      })
    )
      return null;
    let text: string;
    try {
      text = whole
        ? editor.children.map((n) => NodeApi.string(n)).join("\n")
        : range
          ? editor.api
              .fragment(range)
              .map((n) => NodeApi.string(n))
              .join("\n")
          : "";
    } catch {
      return null;
    }
    if (!text.trim()) return null;
    return {
      kind: whole ? "Scratchpad whole page" : "Scratchpad selection",
      text,
      valid: () =>
        !disposed &&
        content(editor) === before &&
        (whole ||
          (chosen !== null &&
            range !== null &&
            sameRange(chosen, range) &&
            (editor.selection === null || sameRange(editor.selection, range)))),
    };
  }
  return {
    capture,
    dispose: () => {
      disposed = true;
      unsubscribe();
    },
  };
}
