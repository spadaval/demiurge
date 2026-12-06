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
import type { DocumentSession } from "~/workspace/document-session";
import { createStore, type Store, type WritableStore } from "~/workspace/store";
import type { CommandError, Workspace } from "~/workspace/workspace";
import type { Bible } from "./bible";
import {
  describeCommandError,
  describeReadOnly,
  describeSaveStatus,
} from "./environment";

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
  readonly key: string;
  readonly subject: ArticleSubject;
  readonly editor: DocumentEditor;
  readonly problem: WritableStore<string | null>;
  readonly handed: WritableStore<boolean>;
  /**
   * The document the first write stored, once it is stored: the draft
   * belongs to it from then on, and waits for a session that can take it.
   */
  documentId: string | null;
  /** The first write or a hand-off, while it runs. */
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
  const problems = new Map<string, WritableStore<string | null>>();
  const focus = new Set<string>();

  const problemOf = (key: string) => {
    let problem = problems.get(key);
    if (problem === undefined) {
      problem = createStore<string | null>(null);
      problems.set(key, problem);
    }
    return problem;
  };

  /** The draft waiting for `documentId`'s session, if any. */
  const pendingFor = (documentId: string) =>
    [...drafts.values()].find(
      (draft) => draft.documentId === documentId && !draft.handed.get(),
    );

  /**
   * Puts the draft into its document's session, if that session is loaded
   * and can save: what was typed since the write was taken goes in, and the
   * session saves it from then on. A read-only session can't, so the draft
   * keeps it, as unsaved writing, until one can.
   */
  const adopt = (draft: Draft, session: DocumentSession): boolean => {
    if (draft.handed.get()) return true;
    if (session.readOnlyReason !== null) {
      draft.problem.set(
        `What was typed while the article was first saved is not in it yet. ${describeReadOnly(session.readOnlyReason)}`,
      );
      return false;
    }
    // Taken in the same step as the copy, so no typing falls between.
    draft.handed.set(true);
    if (!sameContent(draft.editor, session.editor)) {
      session.editor.tf.setValue(structuredClone(draft.editor.children));
    }
    if (draft.editor.selection) {
      session.editor.tf.select(draft.editor.selection);
    }
    draft.problem.set(null);
    focus.add(session.documentId);
    // The session holds the writing now; a new draft for the article starts
    // empty, should it ever lose its document again.
    if (drafts.get(draft.key) === draft) drafts.delete(draft.key);
    return true;
  };

  // Whoever loads the document's session first (this service, the Article
  // sheet, a document tab), the draft goes in before anyone can type there.
  workspace.loaded.subscribe(() => {
    for (const documentId of workspace.loaded.get()) {
      const draft = pendingFor(documentId);
      const session = workspace.session(documentId);
      if (draft && session) adopt(draft, session);
    }
  });

  const run = (draft: Draft, work: () => Promise<void>): Promise<void> => {
    if (draft.writing !== null) return draft.writing;
    const writing = work().finally(() => {
      draft.writing = null;
    });
    draft.writing = writing;
    return writing;
  };

  /** Stores the first writing, or hands a stored draft to its session. */
  const write = (draft: Draft): Promise<void> => {
    if (draft.writing !== null) return draft.writing;
    if (draft.handed.get() || workspace.readOnly) return Promise.resolve();
    const { documentId } = draft;
    if (documentId !== null)
      return run(draft, () => handOff(draft, documentId));
    if (!hasText(draft.editor)) return Promise.resolve();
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
    return run(draft, async () => {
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
      draft.documentId = document.id;
      void workspace.refreshDocuments();
      await handOff(draft, document.id);
    });
  };

  /**
   * Opens the document's session (which adopts the draft as it loads) and
   * saves it. If the session can't be opened or can't save, the draft stays
   * with its document, unsaved, and `flushAll` tries again.
   */
  const handOff = async (draft: Draft, documentId: string) => {
    const hold = workspace.hold(documentId);
    const loaded = await hold.session;
    if (loaded.isErr()) {
      draft.problem.set(
        `What was typed while the article was first saved is not in it yet. ${describeCommandError(loaded.error)}`,
      );
      hold.release();
      return;
    }
    // Loaded earlier by someone else: adopt it now.
    if (adopt(draft, loaded.value)) await loaded.value.flush();
    // Release saves again, and keeps the session until a save stores it.
    hold.release();
  };

  const draftOf = (subject: ArticleSubject): Draft => {
    const key = articleDraftKey(subject);
    let draft = drafts.get(key);
    if (draft === undefined) {
      const created: Draft = {
        key,
        subject,
        editor: createDocumentEditor(emptyProse(), {
          onChange: () => {
            // Once stored, the draft waits for its session to take it.
            if (created.documentId === null) void write(created);
          },
        }),
        problem: problemOf(key),
        handed: createStore(false),
        documentId: null,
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
        (draft) =>
          draft.writing !== null ||
          (!draft.handed.get() &&
            (draft.documentId !== null || hasText(draft.editor))),
      ),
    flush: async () => {
      // A write in flight finishes and hands off; a failed write or
      // hand-off is tried again.
      await Promise.all([...drafts.values()].map((draft) => write(draft)));
    },
  });

  return {
    editor: (subject) => draftOf(subject).editor,
    problem: (subject) => problemOf(articleDraftKey(subject)),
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
