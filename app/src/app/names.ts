import { useCallback } from "react";
import { sceneOfDocument } from "~/story/scenes";
import type { DocumentSession } from "~/workspace/document-session";
import { useServices, useStore } from "./hooks";

/**
 * A document's name as the app shows it: the title of the scene whose prose
 * it is, while one is (the name is stored once, on the scene), else the
 * document's own title. Undefined for a document the world doesn't have.
 */
export function useDocumentName(): (documentId: string) => string | undefined {
  const { bible, workspace } = useServices();
  const story = useStore(bible.state);
  const documents = useStore(workspace.documents);
  return useCallback(
    (documentId) =>
      (story.kind === "ready"
        ? sceneOfDocument(story.story, documentId)?.title
        : undefined) ?? documents.find((d) => d.id === documentId)?.title,
    [story, documents],
  );
}

/**
 * An open document's name, by the same resolution as `useDocumentName`: its
 * scene's title while it is a scene's prose, else the session's own title,
 * which follows a rename before the document list is read again.
 */
export function useSessionName(session: DocumentSession): string {
  const { bible } = useServices();
  const story = useStore(bible.state);
  const own = useStore(session.title);
  return (
    (story.kind === "ready"
      ? sceneOfDocument(story.story, session.documentId)?.title
      : undefined) ?? own
  );
}
