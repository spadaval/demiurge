import type { KeyboardEvent, SyntheticEvent } from "react";

/**
 * How a modal dialog answers Escape, and a phone's Back. The page decides
 * whether it closes, but a browser lets a page refuse its own closing only
 * once between two presses or clicks: the next Escape closes the dialog, or
 * several at once, and leaves the app thinking they are open. So the key is
 * taken before the browser acts on it, and a dialog closed some other way
 * comes back up and is asked again.
 */

/** Dialogs the app is closing, whose `close` is no news to it. */
const ours = new WeakSet<HTMLDialogElement>();

/** Closes a dialog that uses `modalEscape`. */
export function closeModal(dialog: HTMLDialogElement | null | undefined) {
  if (!dialog?.open) return;
  ours.add(dialog);
  dialog.close();
}

/** `ask` closes the dialog, or says why it stays. */
export const modalEscape = (ask: () => void) => ({
  onKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    // What is open inside it, a menu or a field, answers first.
    if (
      event.key !== "Escape" ||
      event.defaultPrevented ||
      event.nativeEvent.isComposing
    )
      return;
    event.preventDefault();
    ask();
  },
  onCancel(event: SyntheticEvent<HTMLDialogElement>) {
    // A file field inside, given up on, says "cancel" too.
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    ask();
  },
  onClose(event: SyntheticEvent<HTMLDialogElement>) {
    const dialog = event.currentTarget;
    if (event.target !== dialog || ours.delete(dialog)) return;
    if (dialog.open || !dialog.isConnected) return;
    dialog.showModal();
    ask();
  },
});
