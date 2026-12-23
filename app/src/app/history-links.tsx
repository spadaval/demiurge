/** The ways into History from an open document (DESIGN.md, History): two
 * icons, as the tools' four words fill the room there is for a line. */
import { History, Pilcrow } from "lucide-react";
import { ElementApi } from "platejs";
import { useState } from "react";
import type { DocumentSession } from "~/workspace/document-session";
import { useWorkspace } from "./hooks";
import { historyTab } from "./tab-routes";

/** The paragraph the caret is in, inside an AI segment or not. */
export function blockAtCaret({
  editor,
}: Pick<DocumentSession, "editor">): string | null {
  const path = editor.selection?.focus.path;
  const top = path && editor.children[path[0] ?? -1];
  if (!top) return null;
  const block = top.type === "ai_segment" ? top.children[path[1] ?? -1] : top;
  return ElementApi.isElement(block) && typeof block.id === "string"
    ? block.id
    : null;
}

export function HistoryLinks({ session }: { session: DocumentSession }) {
  const { commands } = useWorkspace();
  const [asked, setAsked] = useState(false);
  return (
    <span className="history-ways">
      <button
        type="button"
        className="icon-button"
        aria-label="History"
        title="History"
        onClick={() => commands.showTab(historyTab(session.documentId))}
      >
        <History size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label="Paragraph history"
        title="Paragraph history"
        onBlur={() => setAsked(false)}
        onClick={() => {
          // Read when it is pressed: following the caret would render the
          // toolbar with every key.
          const block = blockAtCaret(session);
          setAsked(block === null);
          if (block !== null)
            commands.showTab(historyTab(session.documentId, block));
        }}
      >
        <Pilcrow size={16} aria-hidden="true" />
      </button>
      {asked && (
        <output className="history-asked">
          Put the caret in a paragraph first.
        </output>
      )}
    </span>
  );
}
