import { RangeApi, type SlateEditor } from "platejs";
import { ELEMENT_TO_NODE, IS_NODE_MAP_DIRTY } from "slate-dom";

/** Capture before modal focus or a pending Slate render can reorder the range. */
export function findReturnFocus(
  control: Element | null = document.activeElement,
) {
  const root =
    control instanceof HTMLElement
      ? control.closest<HTMLElement>('[data-slate-editor="true"]')
      : null;
  const node = root ? ELEMENT_TO_NODE.get(root) : undefined;
  // Plate enhances the native Slate editor stored on its root DOM element.
  const editor =
    node && "api" in node ? (node as unknown as SlateEditor) : null;
  const selection = document.getSelection();
  const dirty =
    editor &&
    IS_NODE_MAP_DIRTY.get(
      editor as unknown as Parameters<typeof IS_NODE_MAP_DIRTY.get>[0],
    );
  const domRange =
    editor &&
    !dirty &&
    selection?.rangeCount === 1 &&
    editor.api.hasEditableTarget(selection.anchorNode) &&
    editor.api.hasEditableTarget(selection.focusNode)
      ? editor.api.toSlateRange(selection, {
          exactMatch: false,
          suppressThrow: true,
        })
      : null;
  const range = domRange ?? editor?.selection;
  if (
    editor &&
    range &&
    (!editor.selection || !RangeApi.equals(range, editor.selection))
  )
    editor.tf.select(range);
  const held = editor && range ? editor.api.rangeRef(range) : null;
  root?.blur();
  return {
    release(restore: boolean) {
      const current = held?.unref();
      if (!restore || !(control instanceof HTMLElement) || !control.isConnected)
        return;
      if (control.closest("#sidebar")) {
        const frame = control.closest(".workspace");
        const drawer = window.matchMedia("(max-width: 1180px)").matches;
        if (
          (drawer && !frame?.hasAttribute("data-rail-open")) ||
          (!drawer && frame?.hasAttribute("data-rail-collapsed"))
        ) {
          document.querySelector<HTMLElement>(".rail-toggle")?.focus();
          return;
        }
      }
      if (editor && root && current) {
        const key = editor as unknown as Parameters<
          typeof IS_NODE_MAP_DIRTY.get
        >[0];
        // A selection operation dirties the map too. Only a map already dirty
        // before selection can indicate unrendered text or node changes.
        const dirty = IS_NODE_MAP_DIRTY.get(key);
        editor.tf.select(current);
        // DOMEditor.focus retries pending operations with timers and orders a
        // backwards DOM Range. Focus directly, then restore both endpoints.
        root.focus({ preventScroll: true });
        if (!dirty) {
          const anchor = editor.api.toDOMPoint(current.anchor);
          const focus = editor.api.toDOMPoint(current.focus);
          if (anchor && focus)
            document.getSelection()?.setBaseAndExtent(...anchor, ...focus);
        }
      } else control.focus({ preventScroll: true });
    },
  };
}
