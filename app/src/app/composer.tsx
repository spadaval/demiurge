/**
 * The one box for writing to a model, in discussions and in story trees: the
 * words, what goes with them at the bottom left, and Send in the corner. It
 * draws the box; the form around it owns what sending means.
 */
import { ArrowUp } from "lucide-react";
import { type ComponentType, type ReactNode, useState } from "react";
import "./composer.css";
import { focusOnOpen } from "./focus-keeper";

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
  named,
  instead,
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
  /** Send's own icon, and its word beside it, where the word changes. */
  named?: ComponentType<{ size?: number; "aria-hidden"?: "true" }>;
  /** What stands in Send's place while there is something to stop. */
  instead?: ReactNode;
  /** What goes with the words, at the bottom left. */
  children?: ReactNode;
}) {
  const Icon = named ?? ArrowUp;
  // As it opens only: one that is there already never takes the caret.
  const [first] = useState(autoFocus);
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
        ref={first ? focusOnOpen : null}
        onChange={(event) => onChange(event.target.value)}
      />
      <div className="composer-foot">
        <div className="composer-with">{children}</div>
        {actions}
        {instead ?? (
          <button
            type="submit"
            className="button button-primary composer-send"
            data-named={named !== undefined || undefined}
            disabled={blocked !== null}
            title={blocked ?? `${send} (${shortcut})`}
            aria-keyshortcuts={ariaShortcut}
          >
            <span className={named ? undefined : "visually-hidden"}>
              {send}
            </span>
            <Icon size={16} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
