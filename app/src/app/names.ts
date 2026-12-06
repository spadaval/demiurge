import { useCallback } from "react";
import { sceneOfDocument } from "~/story/scenes";
import { articleOfDocument } from "~/story/store";
import type { Story } from "~/story/story";
import type { DocumentSession } from "~/workspace/document-session";
import { articleDraftKey } from "./article-drafts";
import type { BibleState } from "./bible";
import { useServices, useStore } from "./hooks";

/**
 * The name of the record whose document this is: the scene whose prose it
 * is, or the actor, object or entity whose article it is. A linked
 * document's name is stored once, on its record. Undefined for a loose
 * document.
 */
export function linkedName(
  story: Story,
  documentId: string,
): string | undefined {
  return (
    sceneOfDocument(story, documentId)?.title ??
    articleOfDocument(story, documentId)?.name
  );
}

const readyLinkedName = (state: BibleState, documentId: string) =>
  state.kind === "ready" ? linkedName(state.story, documentId) : undefined;

/**
 * A document's name as the app shows it: its record's (`linkedName`) while
 * a record links it, else the document's own title. Undefined for a
 * document the world doesn't have.
 */
export function useDocumentName(): (documentId: string) => string | undefined {
  const { bible, workspace } = useServices();
  const story = useStore(bible.state);
  const documents = useStore(workspace.documents);
  return useCallback(
    (documentId) =>
      readyLinkedName(story, documentId) ??
      documents.find((d) => d.id === documentId)?.title,
    [story, documents],
  );
}

/**
 * An open document's name, by the same resolution as `useDocumentName`: its
 * record's while one links it, else the session's own title, which follows
 * a rename before the document list is read again.
 */
export function useSessionName(session: DocumentSession): string {
  const { bible } = useServices();
  const story = useStore(bible.state);
  const own = useStore(session.title);
  return readyLinkedName(story, session.documentId) ?? own;
}

/**
 * Which title draft a document's title field shares (`TitleDrafts`): an
 * article's is its record's, the one its Article sheet uses, so a draft,
 * a pending rename and a refusal follow the name between the two. Any other
 * document's is its own.
 */
export function useTitleKey(documentId: string): string {
  const { bible } = useServices();
  const story = useStore(bible.state);
  const article =
    story.kind === "ready"
      ? articleOfDocument(story.story, documentId)
      : undefined;
  return article === undefined ? documentId : articleDraftKey(article.ref);
}
