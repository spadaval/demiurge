/**
 * How every name on a page is edited, as in the sidebar (inline-rename.tsx):
 * Enter or leaving the field saves, a cleared name keeps the old one, and
 * Escape puts back the name as it was when editing began. A refused name
 * stays, with its reason, and either one sends it again.
 */
import { type KeyboardEvent, useRef } from "react";

export function useTitleKeys({
  text,
  stored,
  saving,
  type,
  discard,
  save,
  next,
}: {
  /** What is typed; null while the stored name shows. */
  text: string | null;
  stored: string;
  /**
   * Whether an earlier name is still on its way. The stored name is then
   * about to change, so typing it back is a rename like any other.
   */
  saving(): boolean;
  type(text: string): void;
  /** Shows the stored name again. */
  discard(): void;
  save(): void;
  /** Where Enter goes on to; false when there is nowhere. */
  next?: () => boolean;
}) {
  const began = useRef<string | null>(null);
  const finish = () => {
    if (text === null) return;
    if (text.trim() === "" || (text === stored && !saving())) discard();
    else save();
  };
  return {
    onFocus() {
      began.current = text;
    },
    onBlur: finish,
    onKeyDown(event: KeyboardEvent<HTMLElement>) {
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Enter") {
        event.preventDefault();
        finish();
        next?.();
      }
      // With nothing to put back, Escape is for whatever is around the field.
      if (event.key === "Escape" && text !== null) {
        event.preventDefault();
        // Once more lets a refused name go as well.
        if (began.current === null || began.current === text) discard();
        else type(began.current);
      }
    },
  };
}
