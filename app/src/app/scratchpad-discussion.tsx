import { MessagesSquare } from "lucide-react";
import { useEffect, useRef } from "react";
import type { DocumentEditor } from "~/editor/document-editor";
import { useServices } from "./hooks";
import { MenuButton, menuItems, SEPARATOR } from "./menu";
import { scratchpadSelection } from "./scratchpad-selection";
import { talkTab } from "./tab-routes";

/** Only an explicit editor capture can start a Scratchpad draft. */
export function ScratchpadDiscussion({
  editor,
  say,
}: {
  editor: DocumentEditor;
  /** Says it at the foot of the page. */
  say: (message: string | null) => void;
}) {
  const { talk, workspace } = useServices();
  const boundary = useRef<ReturnType<typeof scratchpadSelection> | null>(null);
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
      say(
        whole
          ? "Write some ideas before discussing the whole page."
          : "Select the words again, then choose Discuss selection. Nothing was sent.",
      );
      return;
    }
    say(null);
    talk.anchor({
      kind: "scratchpad",
      choice: whole ? "whole-page" : "selection",
      excerpt: choice.text,
    });
    workspace.commands.showTab(talkTab("scratchpad"));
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
              run: () => workspace.commands.showTab(talkTab("scratchpad")),
            },
          )
        }
      >
        Discuss
      </MenuButton>
    </section>
  );
}
