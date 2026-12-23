import { X } from "lucide-react";
import { type ReactNode, useId, useLayoutEffect, useRef } from "react";

/** A small modal with a title and a way out. Closing gives focus back to
 * whatever opened it, which the browser remembers. */
export function Dialog({
  title,
  onClose,
  wide = false,
  easy = false,
  children,
}: {
  title: string;
  onClose: () => void;
  /** Room for a request's text. */
  wide?: boolean;
  /** Holds nothing unsaved, so a press outside closes it too. */
  easy?: boolean;
  children: ReactNode;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    const dialog = modal.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape is the keyboard's way out
    <dialog
      ref={modal}
      className={wide ? "dialog dialog-wide" : "dialog"}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // A press on the backdrop lands on the dialog itself.
      onClick={(event) =>
        easy && event.target === event.currentTarget && onClose()
      }
    >
      <header className="dialog-head">
        <h2 className="dialog-title" id={id}>
          {title}
        </h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Close"
          title="Close"
          onClick={onClose}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}
