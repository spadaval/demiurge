/**
 * A World Wiki article's own parts (architecture §1 and §5 of mission
 * `worldcrafter-ux8o`): its name, which is the record's `name` and renames
 * the record, and its prose, a Plate document the record links by
 * `documentId`. The Article sheet around them, with the Infobox and the
 * backlinks, is in `./inspector.tsx`.
 *
 * Viewing an article creates nothing. Its document is made the first time
 * the writer writes, stored and linked in one batch (`addArticleDocument`),
 * and the sheet then edits it as any document is edited: through a session
 * the sheet holds (`Workspace.hold`), which is the same session a tab of
 * that document has.
 */

import { errAsync, ResultAsync } from "neverthrow";
import { nanoid, type Value } from "platejs";
import { Plate, PlateContent } from "platejs/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { canonicalize } from "~/content/canonicalize";
import { validateDocument } from "~/content/schema";
import {
  createDocumentEditor,
  type DocumentEditor,
} from "~/editor/document-editor";
import type { JsonValue, StoredDocument } from "~/storage/types";
import type { StoryCommand } from "~/story/commands";
import { formatRef } from "~/story/refs";
import {
  addArticleDocument,
  articleDocument,
  type StoryStoreError,
} from "~/story/store";
import type { Ref, Story } from "~/story/story";
import { refLabel } from "~/story/touches";
import type { DocumentSession } from "~/workspace/document-session";
import {
  type CommandError,
  UNTITLED,
  type Workspace,
} from "~/workspace/workspace";
import type { Bible } from "./bible";
import { describeCommandError, describeSaveStatus } from "./environment";
import { useServices, useStore } from "./hooks";
import { mirrorBlocks, SaveProblem, SaveStatusLine } from "./pages";
import type { Renamed } from "./title-drafts";

/** An actor, object or entity: a record that is a World Wiki article. */
export type ArticleSubject = {
  readonly kind: "actor" | "object" | "entity";
  readonly id: string;
};

export const isArticleSubject = (ref: Ref): ref is ArticleSubject =>
  ref.kind === "actor" || ref.kind === "object" || ref.kind === "entity";

/** The title draft of an article, kept by its record, not its document. */
export const articleDraftKey = (subject: ArticleSubject) =>
  `article:${formatRef(subject)}`;

/**
 * What edits a pane's sheet in place, for the one-editor rule: the document
 * a document's tab shows, or an article's document, or, for an article with
 * none yet, the article itself (whose first write makes one). Null for a
 * sheet that edits no prose.
 */
export function editorKeyOf(
  story: Story | null,
  tab: { readonly documentId: string } | { readonly record: Ref } | null,
): string | null {
  if (tab === null) return null;
  if ("documentId" in tab) return tab.documentId;
  if (!isArticleSubject(tab.record)) return null;
  const documentId =
    story === null ? undefined : articleDocument(story, tab.record);
  return documentId ?? articleDraftKey(tab.record);
}

/** The article's name, as its title field; it renames the record. */
export function ArticleTitle({ subject }: { subject: ArticleSubject }) {
  const { bible, titleDrafts, workspace } = useServices();
  const state = useStore(bible.state);
  const name = state.kind === "ready" ? refLabel(state.story, subject) : "";
  const draft = titleDrafts.of(articleDraftKey(subject));
  const { text, problem } = useStore(draft.state);
  // Each read of the bible, even one showing the same name.
  useEffect(() => draft.observe(state), [draft, state]);
  const commit = () =>
    draft.commit((title) =>
      renameArticle(bible, workspace.readOnly, subject, title),
    );
  const latestCommit = useRef(commit);
  latestCommit.current = commit;
  useEffect(() => () => latestCommit.current(), []);
  return (
    <>
      <input
        className="title-field sheet-title article-title"
        aria-label="Title"
        value={text ?? name}
        readOnly={workspace.readOnly}
        onChange={(event) => draft.type(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
      {problem !== null && (
        <p className="save-problem" role="alert">
          The name was not saved. {describeCommandError(problem)}
        </p>
      )}
    </>
  );
}

/**
 * Renames an article's record with its bible command, through the story
 * queue. As with a scene (`Manuscript.rename`), every rename is sent, even
 * one to the name shown now, which is stale while an earlier one is queued.
 */
export function renameArticle(
  bible: Bible,
  readOnly: boolean,
  subject: ArticleSubject,
  title: string,
): ResultAsync<Renamed, CommandError> {
  if (readOnly) return errAsync({ kind: "read_only" });
  const name = title.trim() || UNTITLED;
  const command: StoryCommand =
    subject.kind === "actor"
      ? { type: "updateActor", id: subject.id, name }
      : subject.kind === "object"
        ? { type: "updateObject", id: subject.id, name }
        : { type: "updateEntity", id: subject.id, name };
  return bible
    .execute(command)
    .mapErr((error) => storyCommandError(error, "The name"))
    .andThen(() => ResultAsync.fromSafePromise(bible.refresh()))
    .map(() => ({
      seen: bible.error.get() === null,
      reading: bible.state.get(),
    }));
}

function storyCommandError(error: StoryStoreError, what: string): CommandError {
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
        message: `${what} was refused: ${error.message}`,
        cause: error,
      };
  }
}

/**
 * The article's prose. `live` is false in a pane that shows the same prose
 * as a pane being edited (the split shell's one-editor rule): it then reads
 * as a mirror until clicked.
 */
export function ArticleProse({
  subject,
  live,
}: {
  subject: ArticleSubject;
  live: boolean;
}) {
  const { bible, workspace } = useServices();
  const state = useStore(bible.state);
  if (state.kind !== "ready") return null;
  const documentId = articleDocument(state.story, subject);
  if (documentId !== undefined) {
    return <HeldProse key={documentId} documentId={documentId} live={live} />;
  }
  if (workspace.readOnly || !live) {
    return (
      <div className="article-prose">
        <p className="ledger-empty">No article written yet.</p>
      </div>
    );
  }
  return (
    <FirstProse
      key={formatRef(subject)}
      subject={subject}
      name={refLabel(state.story, subject)}
    />
  );
}

type Held =
  | { readonly kind: "loading" }
  | { readonly kind: "open"; readonly session: DocumentSession }
  | { readonly kind: "error"; readonly error: CommandError };

/** A document's session, held while the sheet shows it. */
function useHeld(workspace: Workspace, documentId: string): Held {
  const [held, setHeld] = useState<Held>({ kind: "loading" });
  useEffect(() => {
    let current = true;
    setHeld({ kind: "loading" });
    const hold = workspace.hold(documentId);
    void hold.session.then((result) => {
      if (!current) return;
      setHeld(
        result.isOk()
          ? { kind: "open", session: result.value }
          : { kind: "error", error: result.error },
      );
    });
    return () => {
      current = false;
      hold.release();
    };
  }, [workspace, documentId]);
  return held;
}

/**
 * The editors of articles with no document yet, kept per article rather
 * than in a mounted sheet, so what is typed survives the sheet moving to
 * another pane. Once the first write stores a document, its draft is handed
 * to that document, and the session that edits it carries on from it.
 */
export interface ArticleDrafts {
  /** The draft editor for `key` (`articleDraftKey`), the same one each time. */
  editor(key: string): DocumentEditor;
  /** Calls `listener` after each change to the draft for `key`. */
  listen(key: string, listener: () => void): () => void;
  /** The draft for `key` is now `documentId`'s: a new draft starts empty. */
  handOff(key: string, documentId: string): void;
  /** The draft handed to `documentId`, once. */
  takeOver(documentId: string): DocumentEditor | undefined;
}

export function createArticleDrafts(): ArticleDrafts {
  const editors = new Map<string, DocumentEditor>();
  const listeners = new Map<string, Set<() => void>>();
  const handed = new Map<string, DocumentEditor>();
  return {
    editor(key) {
      let editor = editors.get(key);
      if (editor === undefined) {
        editor = createDocumentEditor(emptyProse(), {
          onChange: () => {
            for (const listener of listeners.get(key) ?? []) listener();
          },
        });
        editors.set(key, editor);
      }
      return editor;
    },
    listen(key, listener) {
      const set = listeners.get(key) ?? new Set();
      set.add(listener);
      listeners.set(key, set);
      return () => {
        set.delete(listener);
      };
    },
    handOff(key, documentId) {
      const editor = editors.get(key);
      if (editor === undefined) return;
      editors.delete(key);
      handed.set(documentId, editor);
    },
    takeOver(documentId) {
      const editor = handed.get(documentId);
      handed.delete(documentId);
      return editor;
    },
  };
}

function HeldProse({
  documentId,
  live,
}: {
  documentId: string;
  live: boolean;
}) {
  const { workspace } = useServices();
  const held = useHeld(workspace, documentId);
  if (held.kind === "loading") return null;
  if (held.kind === "error") {
    return (
      <div className="article-prose" role="alert">
        <p className="save-problem">{describeCommandError(held.error)}</p>
      </div>
    );
  }
  return live ? (
    <ProseEditor session={held.session} />
  ) : (
    <ProseMirror session={held.session} />
  );
}

function ProseEditor({ session }: { session: DocumentSession }) {
  const { articleDrafts } = useServices();
  // Typing that landed in the first editor after its write was taken: carry
  // it on here, where the writer left off.
  useEffect(() => {
    const first = articleDrafts.takeOver(session.documentId);
    if (first === undefined) return;
    const editor = session.editor;
    if (
      JSON.stringify(canonicalize(first.children)) !==
      JSON.stringify(canonicalize(editor.children))
    ) {
      editor.tf.setValue(structuredClone(first.children) as Value);
    }
    if (first.selection) editor.tf.select(first.selection);
    editor.tf.focus();
  }, [articleDrafts, session]);
  return (
    <div className="article-prose">
      <p className="article-status">
        <SaveStatusLine session={session} />
      </p>
      <Plate editor={session.editor} readOnly={session.readOnly}>
        <PlateContent
          className="prose"
          aria-label="Article text"
          readOnly={session.readOnly}
          placeholder="Write the article…"
        />
      </Plate>
      <SaveProblem session={session} />
    </div>
  );
}

/** The prose as of its last save, while another pane edits it. */
function ProseMirror({ session }: { session: DocumentSession }) {
  const status = useStore(session.status);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the status marks a change in the editor's content
  const blocks = useMemo(
    () => mirrorBlocks(session.editor.children),
    [session, status],
  );
  return (
    <section
      className="article-prose document-mirror"
      aria-label="Article mirror"
    >
      <p className="mirror-note">
        Open in another pane too. Click here to edit it in this pane.
      </p>
      <div className="mirror-prose">
        {blocks.map((block) => (
          <p key={block.id}>{block.text || " "}</p>
        ))}
      </div>
    </section>
  );
}

const emptyProse = (): Value => [
  { type: "p", id: nanoid(), children: [{ text: "" }] },
];

const hasText = (editor: DocumentEditor) => editor.api.string([]).trim() !== "";

/**
 * An article with no document yet: an empty editor whose first writing
 * stores the document and links it, in one batch. Until that write is
 * stored, nothing is; a failed write is shown and tried again on the next
 * change.
 */
function FirstProse({
  subject,
  name,
}: {
  subject: ArticleSubject;
  name: string;
}) {
  const { bible, workspace, articleDrafts } = useServices();
  const key = articleDraftKey(subject);
  const editor = articleDrafts.editor(key);
  const [problem, setProblem] = useState<string | null>(null);
  const writing = useRef(false);
  const create = () => {
    if (writing.current || !hasText(editor)) return;
    const content = validateDocument(canonicalize(editor.children));
    if (content.isErr()) {
      setProblem(
        `The article was not saved. ${describeSaveStatus({ kind: "invalid", error: content.error })}`,
      );
      return;
    }
    writing.current = true;
    const document: StoredDocument = {
      id: nanoid(),
      // A linked document's name is its record's; this is only what a
      // loose copy would show if the record ever let it go.
      title: name,
      content: content.value as JsonValue,
      updatedAt: Date.now(),
    };
    // The bible reads itself again after the write (`Bible.storage`), and
    // the sheet then holds the new document's session.
    void addArticleDocument(
      bible.storage,
      subject,
      document,
      document.updatedAt,
    ).then((added) => {
      if (added.isOk()) {
        articleDrafts.handOff(key, document.id);
        void workspace.refreshDocuments();
        return;
      }
      writing.current = false;
      const error = storyCommandError(added.error, "The article");
      setProblem(`The article was not saved. ${describeCommandError(error)}`);
    });
  };
  const latest = useRef(create);
  latest.current = create;
  useEffect(
    () => articleDrafts.listen(key, () => latest.current()),
    [articleDrafts, key],
  );
  return (
    <div className="article-prose">
      <Plate editor={editor}>
        <PlateContent
          className="prose"
          aria-label="Article text"
          placeholder="Write the article…"
        />
      </Plate>
      {problem !== null && (
        <p className="save-problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
