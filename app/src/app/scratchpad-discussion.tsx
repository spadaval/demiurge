import { useEffect, useRef, useState } from "react";
import type { DocumentEditor } from "~/editor/document-editor";
import { useOpenBeside } from "./beside";
import { useServices } from "./hooks";
import { scratchpadSelection } from "./scratchpad-selection";
import { talkTab } from "./tab-routes";

/** Only an explicit editor capture can start a Scratchpad draft. */
export function ScratchpadDiscussion({ editor }: { editor: DocumentEditor }) {
  const { talk } = useServices();
  const openBeside = useOpenBeside();
  const boundary = useRef<ReturnType<typeof scratchpadSelection> | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    const selection = scratchpadSelection(editor);
    boundary.current = selection;
    return () => {
      selection.dispose();
      boundary.current = null;
    };
  }, [editor]);
  function choose(whole: boolean, same: boolean) {
    const choice = boundary.current?.capture(whole);
    if (!choice || !choice.valid()) {
      setMessage(
        whole
          ? "Write some ideas before discussing the whole page."
          : "Select the words again, then choose Discuss selection. Nothing was sent.",
      );
      return;
    }
    setMessage(null);
    talk.anchor({
      kind: "scratchpad",
      choice: whole ? "whole-page" : "selection",
      excerpt: choice.text,
    });
    openBeside(talkTab("scratchpad"), same);
  }
  return (
    <section
      className="scratchpad-process"
      aria-label="Discuss Scratchpad text"
    >
      <div className="review-actions">
        <button
          type="button"
          className="button"
          onClick={(e) => choose(false, e.metaKey || e.ctrlKey)}
        >
          Discuss selection
        </button>
        <button
          type="button"
          className="button"
          onClick={(e) => choose(true, e.metaKey || e.ctrlKey)}
        >
          Discuss whole page
        </button>
        <button
          type="button"
          className="button"
          onClick={(e) =>
            openBeside(talkTab("scratchpad"), e.metaKey || e.ctrlKey)
          }
        >
          Saved Scratchpad discussions
        </button>
      </div>
      {message && <output>{message}</output>}
    </section>
  );
}
