import { useCallback } from "react";
import { sceneOfDocument } from "~/story/scenes";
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
