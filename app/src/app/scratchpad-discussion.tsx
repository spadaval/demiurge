import { MessagesSquare } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { DocumentEditor } from "~/editor/document-editor";
import { useOpenBeside } from "./beside";
import { useServices } from "./hooks";
import { MenuButton, menuItems, SEPARATOR } from "./menu";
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
  function choose(whole: boolean) {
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
    openBeside(talkTab("scratchpad"));
  }
  return (
    <section className="scratchpad-tool" aria-label="Discuss Scratchpad text">
      <MenuButton
        label="Discuss"
        icon={MessagesSquare}
        className="button button-ghost"
        items={() =>
          menuItems(
            boundary.current?.capture(false) && {
              label: "Discuss selection",
              run: () => choose(false),
            },
            { label: "Discuss whole page", run: () => choose(true) },
            SEPARATOR,
            {
              label: "Earlier discussions",
              run: () => openBeside(talkTab("scratchpad")),
            },
          )
        }
      >
        Discuss
      </MenuButton>
      {message && <output className="scratchpad-panel">{message}</output>}
    </section>
  );
}
