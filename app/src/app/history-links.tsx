/** The way into History from an open document (DESIGN.md, History). */
import { History } from "lucide-react";
import { ElementApi } from "platejs";
import type { DocumentSession } from "~/workspace/document-session";
import { useWorkspace } from "./hooks";
import { MenuButton } from "./menu";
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

export function HistoryMenu({
  session,
  className,
}: {
  session: DocumentSession;
  className?: string;
}) {
  const { commands } = useWorkspace();
  const { documentId } = session;
  return (
    <MenuButton
      label="History"
      title="History"
      icon={History}
      {...(className === undefined ? {} : { className })}
      items={() => {
        // Read when it is pressed: following the caret would render the
        // toolbar with every key.
        const block = blockAtCaret(session);
        return [
          {
            label: "The whole text",
            run: () => commands.showTab(historyTab(documentId)),
          },
          {
            label: "The paragraph at the caret",
            disabled: block === null,
            run: () => {
              if (block !== null)
                commands.showTab(historyTab(documentId, block));
            },
          },
        ];
      }}
    >
      <span className="document-tool-name">History</span>
    </MenuButton>
  );
}
