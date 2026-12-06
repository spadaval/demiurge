/**
 * The prose of World Wiki articles that have no document yet. An article's
 * first writing goes into a draft editor kept here, per article, rather than
 * in a mounted sheet, so it outlives the sheet: moving the sheet to another
 * pane, or leaving it while the first write is stored, loses nothing.
 *
 * The first change with text stores a document and links it to the article
 * in one batch (`addArticleDocument`). Once stored, the draft is handed to
 * that document's session: whatever was typed meanwhile is put into the
 * session's editor and saved, whether or not a sheet shows the article. Until
 * then the draft counts as unsaved writing in the workspace
 * (`Workspace.track`), so closing the tab warns and `flushAll` waits for it.
 */

import { nanoid, type Value } from "platejs";
import { canonicalize } from "~/content/canonicalize";
import { validateDocument } from "~/content/schema";
import {
  createDocumentEditor,
  type DocumentEditor,
} from "~/editor/document-editor";
import type { JsonValue, StoredDocument } from "~/storage/types";
import type { ArticleRef } from "~/story/commands";
import { formatRef } from "~/story/refs";
import { addArticleDocument, type StoryStoreError } from "~/story/store";
import type { Ref } from "~/story/story";
import { refLabel } from "~/story/touches";
import { createStore, type Store, type WritableStore } from "~/workspace/store";
import type { CommandError, Workspace } from "~/workspace/workspace";
import type { Bible } from "./bible";
import { describeCommandError, describeSaveStatus } from "./environment";

/** An actor, object or entity: a record that is a World Wiki article. */
export type ArticleSubject = ArticleRef;

export const isArticleSubject = (ref: Ref): ref is ArticleSubject =>
  ref.kind === "actor" || ref.kind === "object" || ref.kind === "entity";

/**
 * An article's key for what is kept per article across panes: its title
 * draft and its first prose. It is the record's, not its document's, which
 * the article may not have yet.
 */
export const articleDraftKey = (subject: ArticleSubject) =>
  `article:${formatRef(subject)}`;

export interface ArticleDrafts {
  /** The draft editor of an article with no document, the same one each time. */
  editor(subject: ArticleSubject): DocumentEditor;
  /** Why the article's first write failed, until one succeeds. */
  problem(subject: ArticleSubject): Store<string | null>;
  /**
   * True once the draft has been put into its document's session: from then
   * on the writer writes there, and the draft takes no more typing.
   */
  handed(subject: ArticleSubject): Store<boolean>;
  /**
   * Whether `documentId` was just made from a draft, once: the sheet that
   * shows it then puts the writer's caret back in it.
   */
  takeFocus(documentId: string): boolean;
}

interface Draft {
  readonly subject: ArticleSubject;
  readonly editor: DocumentEditor;
  readonly problem: WritableStore<string | null>;
  readonly handed: WritableStore<boolean>;
  /** The first write and its hand-off, while they run. */
  writing: Promise<void> | null;
}

const emptyProse = (): Value => [
  { type: "p", id: nanoid(), children: [{ text: "" }] },
];

const hasText = (editor: DocumentEditor) => editor.api.string([]).trim() !== "";

const sameContent = (a: DocumentEditor, b: DocumentEditor) =>
  JSON.stringify(canonicalize(a.children)) ===
  JSON.stringify(canonicalize(b.children));

export function createArticleDrafts(
  bible: Bible,
  workspace: Workspace,
): ArticleDrafts {
  const drafts = new Map<string, Draft>();
  const focus = new Set<string>();

  const write = (draft: Draft): Promise<void> => {
    if (draft.writing !== null) return draft.writing;
    if (draft.handed.get() || workspace.readOnly || !hasText(draft.editor)) {
      return Promise.resolve();
    }
    const content = validateDocument(canonicalize(draft.editor.children));
    if (content.isErr()) {
      draft.problem.set(
        `The article was not saved. ${describeSaveStatus({ kind: "invalid", error: content.error })}`,
      );
      return Promise.resolve();
    }
    const story = bible.state.get();
    const document: StoredDocument = {
      id: nanoid(),
      // A linked document's name is its record's; this is only what a
      // loose copy would show if the record ever let it go.
      title: story.kind === "ready" ? refLabel(story.story, draft.subject) : "",
      content: content.value as JsonValue,
      updatedAt: Date.now(),
    };
    const key = articleDraftKey(draft.subject);
    const writing = (async () => {
      // The bible reads itself again after the write (`Bible.storage`), and
      // a sheet showing the article then holds the document's session.
      const added = await addArticleDocument(
        bible.storage,
        draft.subject,
        document,
        document.updatedAt,
      );
      if (added.isErr()) {
        draft.problem.set(
          `The article was not saved. ${describeCommandError(storyError(added.error))}`,
        );
        return;
      }
      draft.problem.set(null);
      void workspace.refreshDocuments();
      await handOff(draft, document.id);
      // A new draft for the article starts empty, should it ever lose its
      // document again.
      if (drafts.get(key) === draft) drafts.delete(key);
    })().finally(() => {
      draft.writing = null;
    });
    draft.writing = writing;
    return writing;
  };

  /**
   * Puts what was typed since the write was taken into the document's
   * session, and saves it.
   */
  const handOff = async (draft: Draft, documentId: string) => {
    focus.add(documentId);
    const hold = workspace.hold(documentId);
    const loaded = await hold.session;
    if (loaded.isErr()) {
      // The document is stored; only typing during the write is lost, and
      // the sheet that opens it will say why.
      hold.release();
      return;
    }
    const session = loaded.value;
    // Taken in the same step as the copy below, so no typing falls between.
    draft.handed.set(true);
    if (!sameContent(draft.editor, session.editor)) {
      session.editor.tf.setValue(structuredClone(draft.editor.children));
    }
    if (draft.editor.selection)
      session.editor.tf.select(draft.editor.selection);
    await session.flush();
    // Release saves again, and keeps the session until a save stores it.
    hold.release();
  };

  const draftOf = (subject: ArticleSubject): Draft => {
    const key = articleDraftKey(subject);
    let draft = drafts.get(key);
    if (draft === undefined) {
      const created: Draft = {
        subject,
        editor: createDocumentEditor(emptyProse(), {
          onChange: () => void write(created),
        }),
        problem: createStore<string | null>(null),
        handed: createStore(false),
        writing: null,
      };
      draft = created;
      drafts.set(key, draft);
    }
    return draft;
  };

  workspace.track({
    hasUnsavedChanges: () =>
      [...drafts.values()].some(
        // A write runs until its hand-off has saved the session.
        (draft) =>
          draft.writing !== null ||
          (!draft.handed.get() && hasText(draft.editor)),
      ),
    flush: async () => {
      // A write in flight finishes and hands off; a failed one is tried again.
      await Promise.all([...drafts.values()].map((draft) => write(draft)));
    },
  });

  return {
    editor: (subject) => draftOf(subject).editor,
    problem: (subject) => draftOf(subject).problem,
    handed: (subject) => draftOf(subject).handed,
    takeFocus(documentId) {
      return focus.delete(documentId);
    },
  };
}

/** A failed first write, as the workspace's errors say it. */
export function storyError(error: StoryStoreError): CommandError {
  switch (error.kind) {
    case "failure":
    case "not_found":
    case "read_only":
      return error;
    default:
      return {
        kind: "failure",
        operation: "save",
        collection: "storyRecords",
        message: `It was refused: ${error.message}`,
        cause: error,
      };
  }
}
