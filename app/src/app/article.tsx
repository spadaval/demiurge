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

import { Plate, PlateContent } from "platejs/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { articleDocument } from "~/story/store";
import type { Ref, Story } from "~/story/story";
import { refLabel } from "~/story/touches";
import type { DocumentSession } from "~/workspace/document-session";
import type { CommandError, Workspace } from "~/workspace/workspace";
import {
  type ArticleSubject,
  articleDraftKey,
  isArticleSubject,
} from "./article-drafts";
import { describeCommandError } from "./environment";
import { useServices, useStore } from "./hooks";
import { mirrorBlocks, SaveProblem, SaveStatusLine } from "./pages";

export { type ArticleSubject, articleDraftKey, isArticleSubject };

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
  const { bible, manuscript, titleDrafts, workspace } = useServices();
  const state = useStore(bible.state);
  const name = state.kind === "ready" ? refLabel(state.story, subject) : "";
  const draft = titleDrafts.of(articleDraftKey(subject));
  const { text, problem } = useStore(draft.state);
  // Each read of the bible, even one showing the same name.
  useEffect(() => draft.observe(state), [draft, state]);
  const commit = () =>
    draft.commit((title) => manuscript.renameArticle(subject, title));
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
    return (
      <div className="article-prose">
        <HeldProse key={documentId} documentId={documentId} live={live} />
        <DraftProblem subject={subject} />
      </div>
    );
  }
  if (workspace.readOnly || !live) {
    return (
      <div className="article-prose">
        <p className="ledger-empty">No article written yet.</p>
      </div>
    );
  }
  return <FirstProse key={articleDraftKey(subject)} subject={subject} />;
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
      <div role="alert">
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
  // Just made from the first draft, which put its writing and caret here:
  // the writer carries on where they left off.
  useEffect(() => {
    if (articleDrafts.takeFocus(session.documentId)) session.editor.tf.focus();
  }, [articleDrafts, session]);
  return (
    <div>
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
    <section className="document-mirror" aria-label="Article mirror">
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

/**
 * Why writing done while the article was first saved isn't in its document
 * yet (its session couldn't be opened, or opened read-only). It is kept, and
 * goes in once the document can be saved.
 */
function DraftProblem({ subject }: { subject: ArticleSubject }) {
  const { articleDrafts } = useServices();
  const problem = useStore(articleDrafts.problem(subject));
  return problem === null ? null : (
    <p className="save-problem article-draft-problem" role="alert">
      {problem}
    </p>
  );
}

/**
 * An article with no document yet: its draft (`ArticleDrafts`), whose first
 * writing stores the document and links it. Once the draft is handed to the
 * document it takes no more typing, and the sheet edits the document.
 */
function FirstProse({ subject }: { subject: ArticleSubject }) {
  const { articleDrafts } = useServices();
  // This draft, as the sheet opened on it: once it is handed to its
  // document, the next one the service would make is not this sheet's.
  const [editor] = useState(() => articleDrafts.editor(subject));
  const [handedStore] = useState(() => articleDrafts.handed(subject));
  const problem = useStore(articleDrafts.problem(subject));
  const handed = useStore(handedStore);
  return (
    <div className="article-prose">
      <Plate editor={editor} readOnly={handed}>
        <PlateContent
          className="prose"
          aria-label="Article text"
          readOnly={handed}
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
