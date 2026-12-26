/**
 * The prose of World Wiki articles that have no document yet. An article's
 * first writing goes into a draft editor kept here, per article, rather than
 * in a mounted sheet, so it outlives the sheet: leaving the sheet, even while
 * the first write is stored, loses nothing.
 *
 * The first change with text stores a document and links it to the article
 * in one batch (`addArticleDocument`). Before that write the draft's editor
 * is offered to the document's session (`Workspace.provideEditor`), and
 * whoever loads the session (this service, or the Article sheet) gets the
 * draft's own editor: the writer goes on typing in the same editor, with the
 * same caret, and whatever was typed meanwhile is saved, whether or not a
 * sheet shows the article. Until then the draft counts as unsaved writing in
 * the workspace (`Workspace.track`), so closing the tab warns and `flushAll`
 * waits for it.
 *
 * An article whose text is still its notes (`story/article-text.ts`) starts
 * with their paragraphs in the draft. Looking at them stores nothing. The
 * first edit does, under IDs named after the article, and clears the notes in
 * the same batch.
 */

import { ok } from "neverthrow";
import { nanoid, type Value } from "platejs";
import { canonicalize } from "~/content/canonicalize";
import { validateDocument } from "~/content/schema";
import {
  createDocumentEditor,
  type DocumentEditor,
} from "~/editor/document-editor";
import { recordedAs } from "~/storage/origin";
import type { JsonValue, StoredDocument } from "~/storage/types";
import {
  articleDocumentId,
  articleNotes,
  notesDocument,
} from "~/story/article-text";
import type { ArticleRef } from "~/story/commands";
import {
  addArticleDocument,
  articleDocument,
  freeArticleDocumentId,
  type StoryStoreError,
} from "~/story/store";
import type { Ref } from "~/story/story";
import { refLabel } from "~/story/touches";
import type { DocumentSession } from "~/workspace/document-session";
import { createStore, type Store, type WritableStore } from "~/workspace/store";
import type { CommandError, Workspace } from "~/workspace/workspace";
import type { Bible } from "./bible";
import { articleDraftKey } from "./draft-key";
import { describeCommandError, describeSaveStatus } from "./environment";

export { articleDraftKey } from "./draft-key";

/** An actor, object or entity: a record that is a World Wiki article. */
export type ArticleSubject = ArticleRef;

export const isArticleSubject = (ref: Ref): ref is ArticleSubject =>
  ref.kind === "actor" || ref.kind === "object" || ref.kind === "entity";

export interface ArticleDrafts {
  /** In-memory first prose, including the gap before session adoption. */
  readonly changed: Store<number>;
  writing(): readonly {
    subject: ArticleSubject;
    editor: DocumentEditor;
    documentId: string | null;
    problem: string | null;
  }[];
  hasUnsavedChanges(): boolean;
  /**
   * The draft editor of an article with no document: the same one each time,
   * until the notes it began as change and nothing was written in it.
   */
  editor(subject: ArticleSubject): DocumentEditor;
  /** Look up a first-prose editor without creating one during removal. */
  existing(subject: ArticleSubject): DocumentEditor | undefined;
  /** Why the article's first write failed, until one succeeds. */
  problem(subject: ArticleSubject): Store<string | null>;
  /**
   * The draft editor whose first writing stored `documentId` and that the
   * document's session hasn't taken yet, or undefined: what a sheet opening
   * on that document shows until its session loads.
   */
  pending(documentId: string): DocumentEditor | undefined;
  /** First links not read back by the bible yet, by document, including its owner. */
  readonly links: Store<ReadonlyMap<string, ArticleSubject>>;
  /**
   * The document a draft editor's first write stored, or undefined: a sheet
   * showing that editor goes on showing it once the article links that
   * document, and drops it when the article links anything else.
   */
  documentOf(editor: DocumentEditor): string | undefined;
  /**
   * Marks a draft's editor as shown by a sheet until the returned function
   * is called. While it is shown, the session that took it is kept open, so
   * the writer's keys there are saved even before the sheet holds that
   * session itself (or if the sheet couldn't).
   */
  show(editor: DocumentEditor): () => void;
  /**
   * Whether the article's first writing isn't in a session that saves yet:
   * typed and not stored, being stored, or stored and not handed over.
   */
  unsaved(subject: ArticleSubject): boolean;
}

interface Draft {
  readonly key: string;
  readonly subject: ArticleSubject;
  readonly editor: DocumentEditor;
  /** The notes its text began as; "" when it began empty. */
  readonly notes: string;
  /** What those notes came to in the editor, before anybody edited them. */
  readonly began: string | null;
  readonly problem: WritableStore<string | null>;
  /** True once the document's session has taken the draft's editor. */
  handed: boolean;
  /**
   * The document the first write stored, once it is stored: the draft
   * belongs to it from then on, and waits for a session that can take it.
   */
  documentId: string | null;
  /** The first write or a hand-off, while it runs. */
  writing: Promise<void> | null;
  /** How many sheets show the draft's editor (`show`). */
  viewers: number;
  /** Releases the session that took the editor, once no sheet shows it. */
  keep: (() => void) | null;
}

const emptyProse = (): Value => [
  { type: "p", id: nanoid(), children: [{ text: "" }] },
];

const contentOf = (editor: DocumentEditor) =>
  JSON.stringify(canonicalize(editor.children));

/** Whether the writer has written in it. Taking all the notes out counts. */
const isWritten = ({ editor, began }: Draft) =>
  began === null
    ? editor.api.string([]).trim() !== ""
    : contentOf(editor) !== began;

export function createArticleDrafts(
  bible: Bible,
  workspace: Workspace,
): ArticleDrafts {
  /** Drafts not stored yet, by article: an article's next writing. */
  const changed = createStore(0);
  const notify = () => changed.set(changed.get() + 1);
  const drafts = new Map<string, Draft>();
  /**
   * Drafts stored and waiting for their document's session to take them, by
   * document. They belong to that document, whatever the article links next.
   */
  const waiting = new Map<string, Draft>();
  const links = createStore<ReadonlyMap<string, ArticleSubject>>(new Map());
  const allDrafts = () => [...drafts.values(), ...waiting.values()];
  /** Every draft by its editor, including those a session has taken. */
  const byEditor = new WeakMap<DocumentEditor, Draft>();
  const problems = new Map<string, WritableStore<string | null>>();

  const problemOf = (key: string) => {
    let problem = problems.get(key);
    if (problem === undefined) {
      problem = createStore<string | null>(null);
      problems.set(key, problem);
    }
    return problem;
  };

  /** The draft waiting for `documentId`'s session, if any. */
  const pendingFor = (documentId: string) => waiting.get(documentId);

  /**
   * The document's loaded session has the draft's editor, which it always
   * takes (`Workspace.provideEditor`), and saves the writing from then on. A
   * tab that can't save has no drafts.
   */
  const adopt = (draft: Draft, session: DocumentSession): void => {
    if (draft.handed) return;
    if (session.editor !== draft.editor)
      throw new Error(
        `${session.documentId} loaded without the draft offered to it`,
      );
    draft.handed = true;
    draft.problem.set(null);
    // The session holds the writing now.
    if (draft.documentId !== null) waiting.delete(draft.documentId);
  };

  // Whoever loads the document's session first (this service, the Article
  // sheet, a document tab), it takes the draft's editor as it loads.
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
      notify();
    });
    draft.writing = writing;
    return writing;
  };

  /** Stores the first writing, or hands a stored draft to its session. */
  const write = (draft: Draft): Promise<void> => {
    if (draft.writing !== null) return draft.writing;
    if (draft.handed || workspace.readOnly) return Promise.resolve();
    const { documentId } = draft;
    if (documentId !== null)
      return run(draft, () => handOff(draft, documentId));
    if (!isWritten(draft)) return Promise.resolve();
    const content = validateDocument(canonicalize(draft.editor.children));
    if (content.isErr()) {
      draft.problem.set(
        `The article was not saved. ${describeSaveStatus({ kind: "invalid", error: content.error })}`,
      );
      return Promise.resolve();
    }
    const story = bible.state.get();
    const written = {
      // A linked document's name is its record's; this is only what a
      // loose copy would show if the record ever let it go.
      title: story.kind === "ready" ? refLabel(story.story, draft.subject) : "",
      content: content.value as JsonValue,
      updatedAt: Date.now(),
    };
    return run(draft, async () => {
      const id =
        draft.notes === ""
          ? ok(nanoid())
          : await freeArticleDocumentId(bible.storage, draft.subject);
      if (id.isErr()) {
        draft.problem.set(
          `The article was not saved. ${describeCommandError(id.error)}`,
        );
        return;
      }
      const document: StoredDocument = { ...written, id: id.value };
      // Offered before the document exists, so no session of it can load
      // without the draft's editor.
      const withdraw = workspace.provideEditor(document.id, draft.editor);
      // The bible reads itself again after the write (`Bible.storage`), and
      // a sheet showing the article then holds the document's session.
      const added = await addArticleDocument(
        recordedAs(bible.storage, { who: "writer", label: "addArticle" }),
        draft.subject,
        document,
        document.updatedAt,
        draft.notes,
      );
      if (added.isErr()) {
        withdraw();
        draft.problem.set(
          `The article was not saved. ${describeCommandError(storyError(added.error))}`,
        );
        return;
      }
      draft.problem.set(null);
      draft.documentId = document.id;
      // The article's next draft, should it lose this document, starts empty.
      if (drafts.get(draft.key) === draft) drafts.delete(draft.key);
      waiting.set(document.id, draft);
      // Opening a document session and observing its link are independent.
      // A second mount during that gap must take a hold on the same session.
      const observed = bible.state.get();
      if (
        observed.kind !== "ready" ||
        !articleDocument(observed.story, draft.subject)
      ) {
        links.set(new Map(links.get()).set(document.id, draft.subject));
        const unsubscribe = bible.state.subscribe(() => {
          if (bible.state.get().kind !== "ready") return;
          const next = new Map(links.get());
          next.delete(document.id);
          links.set(next);
          unsubscribe();
        });
      }
      void workspace.refreshDocuments();
      await handOff(draft, document.id);
    });
  };

  /**
   * Opens the document's session (which adopts the draft as it loads) and
   * saves it. If the session can't be opened, the draft stays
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
    adopt(draft, loaded.value);
    await loaded.value.flush();
    // A sheet showing the editor may not hold the session yet.
    if (draft.viewers > 0) {
      draft.keep = hold.release;
      return;
    }
    // Release saves again, and keeps the session until a save stores it.
    hold.release();
  };

  /** The notes that stand in for the article's text; "" when none do. */
  const standIn = (subject: ArticleSubject): string => {
    const state = bible.state.get();
    if (state.kind !== "ready") return "";
    const notes = articleNotes(state.story, subject);
    return notes.trim() === "" ? "" : notes;
  };

  const draftOf = (subject: ArticleSubject): Draft => {
    const key = articleDraftKey(subject);
    const notes = standIn(subject);
    let draft = drafts.get(key);
    // The notes changed elsewhere, and nobody has written in the old ones.
    if (
      draft !== undefined &&
      draft.notes !== notes &&
      draft.writing === null &&
      !isWritten(draft)
    )
      draft = undefined;
    if (draft === undefined) {
      const editor = createDocumentEditor(
        notes === ""
          ? emptyProse()
          : (notesDocument(articleDocumentId(subject), notes) as Value),
        {
          onChange: () => {
            // Once stored, the draft waits for its session to take it.
            if (created.documentId === null) void write(created);
            notify();
          },
        },
      );
      const created: Draft = {
        key,
        subject,
        editor,
        notes,
        began: notes === "" ? null : contentOf(editor),
        problem: problemOf(key),
        handed: false,
        documentId: null,
        writing: null,
        viewers: 0,
        keep: null,
      };
      draft = created;
      drafts.set(key, draft);
      byEditor.set(created.editor, created);
      notify();
    }
    return draft;
  };

  const unsavedDraft = (draft: Draft) =>
    draft.writing !== null ||
    (!draft.handed && (draft.documentId !== null || isWritten(draft)));

  workspace.track({
    hasUnsavedChanges: () => allDrafts().some(unsavedDraft),
    flush: async () => {
      // A write in flight finishes and hands off; a failed write or
      // hand-off is tried again.
      await Promise.all(allDrafts().map((draft) => write(draft)));
    },
  });

  return {
    changed,
    writing: () =>
      allDrafts()
        // Notes nobody edited are the record's, and are read from there.
        .filter(
          (draft) =>
            !draft.handed &&
            (draft.began === null ||
              draft.documentId !== null ||
              isWritten(draft)),
        )
        .map((draft) => ({
          subject: draft.subject,
          editor: draft.editor,
          documentId: draft.documentId,
          problem: draft.problem.get(),
        })),
    hasUnsavedChanges: () => allDrafts().some(unsavedDraft),
    unsaved: (subject) =>
      allDrafts().some(
        (draft) =>
          draft.key === articleDraftKey(subject) && unsavedDraft(draft),
      ),
    editor: (subject) => draftOf(subject).editor,
    existing: (subject) => drafts.get(articleDraftKey(subject))?.editor,
    problem: (subject) => problemOf(articleDraftKey(subject)),
    links,
    pending: (documentId) => waiting.get(documentId)?.editor,
    documentOf: (editor) => byEditor.get(editor)?.documentId ?? undefined,
    show(editor) {
      const draft = byEditor.get(editor);
      if (draft === undefined) return () => {};
      draft.viewers++;
      let shown = true;
      return () => {
        if (!shown) return;
        shown = false;
        draft.viewers--;
        if (draft.viewers === 0 && draft.keep !== null) {
          draft.keep();
          draft.keep = null;
        }
      };
    },
  };
}

/** A stored first document while the bible still shows its owner without a link. */
export function pendingArticleDocument(
  links: ReadonlyMap<string, ArticleSubject>,
  subject: ArticleSubject,
): string | undefined {
  const key = articleDraftKey(subject);
  for (const [documentId, owner] of links) {
    if (articleDraftKey(owner) === key) return documentId;
  }
  return undefined;
}

/** A failed first write, as the workspace's errors say it. */
export function storyError(error: StoryStoreError): CommandError {
  switch (error.kind) {
    case "ownership_conflict":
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
