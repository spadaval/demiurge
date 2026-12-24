import { useLayoutEffect, useRef } from "react";
import type { DocumentEditor } from "~/editor/document-editor";
import { OnPageFrame } from "./page-frame";
import { backToProse } from "./prose-focus";
import "./scratchpad-process.css";

export interface Notice {
  readonly text: string;
  /** The model's or storage's own words, for whoever wants them. */
  readonly details?: string | null;
  readonly failed?: boolean;
  /** The one thing to do about it. */
  readonly action?: { readonly label: string; readonly run: () => void };
  readonly dismiss?: () => void;
}

/**
 * The one line at the foot of the Scratchpad. The page above it gets shorter,
 * so no line of the writing moves, and pressing what is in it leaves the
 * caret where it is.
 */
export function ScratchpadNotice({
  notice,
  editor,
}: {
  notice: Notice | null;
  editor: DocumentEditor | null;
}) {
  const held = useRef(false);
  // A notice that goes while the keyboard is in it gives it back to the
  // writing. Whatever its action opened has taken it by then.
  useLayoutEffect(() => {
    if (!held.current || document.activeElement !== document.body) return;
    held.current = false;
    if (editor) backToProse(editor);
  });
  return (
    <OnPageFrame>
      {/* Always there: a reader only hears a region it already knew. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: watches where focus is, and offers nothing to do itself */}
      <div
        className="scratchpad-foot"
        aria-live="polite"
        onFocus={() => {
          held.current = true;
        }}
        onBlur={() => {
          held.current = false;
        }}
        onMouseDown={(event) => {
          // The caret stays in the writing. The words stay selectable.
          if ((event.target as Element).closest("button, summary"))
            event.preventDefault();
        }}
      >
        {notice && <NoticeLine {...notice} />}
      </div>
    </OnPageFrame>
  );
}

function NoticeLine({ text, details, failed, action, dismiss }: Notice) {
  return (
    <div className={failed ? "notice notice-error" : "notice"}>
      <p>{text}</p>
      {action && (
        <button type="button" className="notice-action" onClick={action.run}>
          {action.label}
        </button>
      )}
      {dismiss && (
        <button type="button" className="notice-dismiss" onClick={dismiss}>
          Dismiss
        </button>
      )}
      {details && (
        <details>
          <summary>Details</summary>
          <p>{details}</p>
        </details>
      )}
    </div>
  );
}
