/**
 * The one box for writing to a model, in discussions and in story trees: the
 * words, what goes with them at the bottom left, and Send in the corner. It
 * draws the box; the form around it owns what sending means.
 */
import { ArrowUp } from "lucide-react";
import type { ReactNode } from "react";
import "./composer.css";

export function ComposerBox({
  label,
  placeholder = label,
  labelledBy,
  fieldId,
  value,
  onChange,
  readOnly = false,
  autoFocus = false,
  send,
  blocked,
  shortcut,
  ariaShortcut,
  actions,
  children,
}: {
  /** The field's name, which is also its prompt unless told otherwise. */
  label: string;
  placeholder?: string;
  /** The ID of a visible label, which then names the field instead. */
  labelledBy?: string | undefined;
  fieldId?: string;
  value: string;
  onChange: (value: string) => void;
  readOnly?: boolean;
  autoFocus?: boolean;
  /** What the corner button does, in a word. */
  send: string;
  /** Why it can't be sent now, or null. */
  blocked: string | null;
  shortcut: string;
  ariaShortcut: string;
  /** Quiet actions beside Send. */
  actions?: ReactNode;
  /** What goes with the words, at the bottom left. */
  children?: ReactNode;
}) {
  return (
    <div className="composer">
      <textarea
        id={fieldId}
        className="composer-text"
        aria-label={labelledBy ? undefined : label}
        aria-labelledby={labelledBy}
        placeholder={placeholder}
        rows={2}
        value={value}
        readOnly={readOnly}
        // biome-ignore lint/a11y/noAutofocus: the page is opened to write here
        autoFocus={autoFocus}
        onChange={(event) => onChange(event.target.value)}
      />
      <div className="composer-foot">
        <div className="composer-with">{children}</div>
        {actions}
        <button
          type="submit"
          className="button button-primary composer-send"
          disabled={blocked !== null}
          title={blocked ?? `${send} (${shortcut})`}
          aria-keyshortcuts={ariaShortcut}
        >
          <ArrowUp size={16} aria-hidden="true" />
          <span className="visually-hidden">{send}</span>
        </button>
      </div>
    </div>
  );
}
