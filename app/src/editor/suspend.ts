import { createSlatePlugin } from "platejs";

/** How many holds suspend each editor (`suspendEditor`). */
const suspensions = new WeakMap<object, { count: number }>();

/** Whether an editor is suspended: it takes selection changes only. */
export const isEditorSuspended = (editor: object) =>
  (suspensions.get(editor)?.count ?? 0) > 0;

/**
 * Stops an editor taking any change but a selection until the returned
 * function is called: what a removal to Trash holds over every editor of
 * the writing it removes, so no stale editor accepts words whatever a view
 * shows. Holds count, and releasing one twice has no effect.
 */
export function suspendEditor(editor: object): () => void {
  // A removal can outlive its closed editor. Keep only a counter in the
  // release callback, so the editor and its prose can be collected.
  const counter = suspensions.get(editor) ?? { count: 0 };
  suspensions.set(editor, counter);
  counter.count++;
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    counter.count--;
  };
}

const passing = new WeakSet<object>();
/** Runs `change` on a suspended editor: what it was suspended for. */
export function whileSuspended(editor: object, change: () => void): void {
  passing.add(editor);
  try {
    change();
  } finally {
    passing.delete(editor);
  }
}

/** Drops every operation but a selection while the editor is suspended. */
export const SuspendPlugin = createSlatePlugin({
  key: "suspend",
}).overrideEditor(({ editor, tf: { apply } }) => ({
  transforms: {
    apply(operation) {
      if (
        operation.type !== "set_selection" &&
        isEditorSuspended(editor) &&
        !passing.has(editor)
      )
        return;
      apply(operation);
    },
  },
}));
