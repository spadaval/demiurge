/**
 * An article's notes as the start of its text. Notes stand in for a text
 * until somebody edits them as one: then their paragraphs become a document,
 * the article links it, and the notes are cleared, all in one write.
 *
 * The document and its blocks are named after the article and never at random.
 * Two devices that do this while apart make the same document, so sync has one
 * text to bring together and not two with one of them unlinked.
 */

import type { ContentDocument, Paragraph } from "../content/schema";
import type { ArticleRef, StoryCommand } from "./commands";
import type { Story } from "./story";

export const articleDocumentId = ({ kind, id }: ArticleRef, attempt = 1) =>
  attempt === 1
    ? `doc:article:${kind}:${id}`
    : `doc:article:${attempt}:${kind}:${id}`;

/**
 * A block ID holds letters, digits, `_` and `-` (`BLOCK_ID_CHARS`), and builds
 * that are out already refuse to save any other. So every other character is
 * written as its code between underscores, and so is an underscore itself, or
 * two documents could come to the same ID.
 */
const inBlockId = (text: string) =>
  text.replace(
    /[^A-Za-z0-9-]/gu,
    (character) => `_${character.codePointAt(0)?.toString(16)}_`,
  );

export const articleBlockId = (documentId: string, index: number) =>
  `blk-${inBlockId(documentId)}-${index}`;

/** One paragraph for each line that says something, as plain text. */
export const notesDocument = (
  documentId: string,
  notes: string,
): ContentDocument =>
  notes
    .split(/\r\n|\r|\n/)
    .filter((line) => line.trim() !== "")
    .map(
      (text, index): Paragraph => ({
        type: "p",
        id: articleBlockId(documentId, index),
        children: [{ text }],
      }),
    );

export function notesCommand(
  { kind, id }: ArticleRef,
  notes: string,
): StoryCommand {
  const type = {
    actor: "updateActor",
    object: "updateObject",
    entity: "updateEntity",
  } as const;
  return { type: type[kind], id, notes };
}

/** What an article's notes say; "" for one that isn't there. */
export function articleNotes(story: Story, { kind, id }: ArticleRef): string {
  const articles =
    kind === "actor"
      ? story.actors
      : kind === "object"
        ? story.objects
        : story.entities;
  return articles.find((article) => article.id === id)?.notes ?? "";
}

/** Links an article to the text made of its notes, and clears them. */
export const linkText = (
  ref: ArticleRef,
  documentId: string,
  notes: string,
): StoryCommand[] => [
  { type: "setArticleDocument", ref, documentId },
  ...(notes === "" ? [] : [notesCommand(ref, "")]),
];
