import { createPortal } from "react-dom";
import { activeStory, inTrash } from "~/story/trash";
/**
 * A World Wiki article's own parts (architecture §1 and §5 of mission
 * `worldcrafter-ux8o`): its name, which is the record's `name` and renames
 * the record, and its prose, a Plate document the record links by
 * `documentId`. The Article sheet around them, with the Infobox and the
 * backlinks, is in `./article-page.tsx`.
 *
 * Viewing an article creates nothing. Its document is made the first time
 * the writer writes, stored and linked in one batch (`addArticleDocument`),
 * and the sheet then edits it as any document is edited: through a session
 * the sheet holds (`Workspace.hold`), which is the same session a tab of
 * that document has. The session takes over the editor the first writing
 * went into (`ArticleDrafts`), so the sheet shows one editor throughout and
 * the writer's typing never lands between two.
 */

import { Plate, PlateContent } from "platejs/react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { DocumentEditor } from "~/editor/document-editor";
import { SegmentActionsContext } from "~/editor/elements";
import { formatRef } from "~/story/refs";
import { articleDocument } from "~/story/store";
import type { Ref, Story } from "~/story/story";
import { refExists } from "~/story/story";
import { refLabel } from "~/story/touches";
import type { DocumentSession } from "~/workspace/document-session";
import { worldTab } from "~/workspace/tabs";
import type { CommandError, Workspace } from "~/workspace/workspace";
import {
  type ArticleSubject,
  articleDraftKey,
  isArticleSubject,
  pendingArticleDocument,
} from "./article-drafts";
import { articleRecord } from "./articles";
import { DocumentTools } from "./document-tools";
import { type DraftKey, documentDraftKey } from "./draft-key";
import { describeCommandError } from "./environment";
import { RequestSlip, SegmentActions } from "./generation-ui";
import { useServices, useStore } from "./hooks";
import { PageFieldEditor } from "./page-field-editor";
import { OnPageFrame } from "./page-frame";
import { mirrorBlocks, SaveProblem, SaveStatusLine } from "./pages";
import { useSuspended } from "./trash-page";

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
  links: ReadonlyMap<string, ArticleSubject>,
): DraftKey | null {
  if (tab === null) return null;
  if ("documentId" in tab) return documentDraftKey(tab.documentId);
  if (!isArticleSubject(tab.record)) return null;
  const documentId =
    (story === null ? undefined : articleDocument(story, tab.record)) ??
    pendingArticleDocument(links, tab.record);
  return documentId === undefined
    ? articleDraftKey(tab.record)
    : documentDraftKey(documentId);
}

/** The article's name, as its title field; it renames the record. */
export function ArticleTitle({ subject }: { subject: ArticleSubject }) {
  const { bible, manuscript, titleDrafts, workspace, articles } = useServices();
  const title = useRef<HTMLInputElement>(null);
  const focus = useStore(articles.titleFocus);
  const panes = useStore(workspace.tabs);
  useEffect(() => {
    const ownPane =
      title.current?.closest<HTMLElement>("[data-pane-id]")?.dataset.paneId ??
      panes.activePaneId;
    if (
      focus?.tab !== worldTab(formatRef(subject)) ||
      focus.paneId !== ownPane ||
      panes.activePaneId !== ownPane ||
      !title.current
    )
      return;
    title.current.focus();
    title.current.select();
    articles.titleFocus.set(null);
  }, [articles, focus, panes, subject]);
  const state = useStore(bible.state);
  const name = state.kind === "ready" ? refLabel(state.story, subject) : "";
  const draft = titleDrafts.of(articleDraftKey(subject));
  const { text, problem } = useStore(draft.state);
  const suspended = useSuspended([articleDraftKey(subject)]);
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
        ref={title}
        className="page-title sheet-title article-title"
        aria-label="Title"
        value={text ?? name}
        readOnly={workspace.readOnly || suspended}
        onChange={(event) => draft.type(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.blur();
          }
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

/** A summary patch never rewrites notes or other authored metadata. */
export function ArticleSummary({ subject }: { subject: ArticleSubject }) {
  const { articles, bible, workspace } = useServices();
  const state = useStore(bible.state);
  const draft = articles.summary(subject);
  const edit = useStore(draft.state);
  const story = state.kind === "ready" ? state.story : null;
  const record = story ? articleRecord(story, subject) : undefined;
  const available = story !== null && refExists(story, subject);
  const suspended = useSuspended([articleDraftKey(subject)]);
  if (!available && !edit.dirty && !edit.saving) return null;
  return (
    <div className="article-summary">
      <PageFieldEditor
        draft={draft}
        label="Summary"
        value={record?.summary ?? ""}
        readOnly={workspace.readOnly || !available || suspended}
        save={() => articles.saveSummary(subject)}
        placeholder="Add a summary"
      />
      {!available && (
        <>
          <p className="row-note">
            This article is gone. Copy your unfinished summary before you
            discard it.
          </p>
          <button
            type="button"
            className="button"
            disabled={edit.saving}
            onClick={() => draft.discard()}
          >
            Discard summary
          </button>
        </>
      )}
    </div>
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
  meta,
}: {
  subject: ArticleSubject;
  live: boolean;
  /** The page's meta line, which says whether the prose is saved. */
  meta: HTMLElement | null;
}) {
  const { articleDrafts, bible, workspace } = useServices();
  const state = useStore(bible.state);
  const links = useStore(articleDrafts.links);
  if (state.kind !== "ready") return null;
  if (inTrash(state.story, subject))
    return <p className="empty">This article is in Trash.</p>;
  const documentId =
    articleDocument(activeStory(state.story), subject) ??
    pendingArticleDocument(links, subject);
  if (live && !workspace.readOnly) {
    // Keyed by the article, not its document, so the editor stays mounted
    // as the first writing becomes a document.
    return (
      <WritableProse
        key={articleDraftKey(subject)}
        subject={subject}
        documentId={documentId}
        meta={meta}
      />
    );
  }
  if (documentId !== undefined) {
    return (
      <div className="article-prose">
        <HeldProse
          key={documentId}
          documentId={documentId}
          live={live}
          meta={meta}
        />
      </div>
    );
  }
  return (
    <div className="article-prose">
      <p className="empty">Nothing written yet.</p>
    </div>
  );
}

type Held =
  | { readonly kind: "none" }
  | { readonly kind: "loading" }
  | { readonly kind: "open"; readonly session: DocumentSession }
  | { readonly kind: "error"; readonly error: CommandError };

/** A document's session, held while the sheet shows it. */
function useHeld(workspace: Workspace, documentId: string | undefined): Held {
  const [held, setHeld] = useState<Held>(
    documentId === undefined ? { kind: "none" } : { kind: "loading" },
  );
  useEffect(() => {
    if (documentId === undefined) {
      setHeld({ kind: "none" });
      return;
    }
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

/** An article document's prose in a read-only tab, or in a pane that isn't live. */
function HeldProse({
  documentId,
  live,
  meta,
}: {
  documentId: string;
  live: boolean;
  meta: HTMLElement | null;
}) {
  const { workspace } = useServices();
  const held = useHeld(workspace, documentId);
  if (held.kind === "none" || held.kind === "loading") return null;
  if (held.kind === "error") return <HoldProblem error={held.error} />;
  return live ? (
    <>
      <ArticleStatus session={held.session} meta={meta} />
      <ProseEditor editor={held.session.editor} readOnly />
    </>
  ) : (
    <ProseMirror session={held.session} />
  );
}

/** The prose's save state, in the page's meta line. */
function ArticleStatus({
  session,
  meta,
}: {
  session: DocumentSession | null;
  meta: HTMLElement | null;
}) {
  return (
    meta &&
    createPortal(
      <span className="article-status">
        {session !== null && <SaveStatusLine session={session} />}
      </span>,
      meta,
    )
  );
}

function HoldProblem({ error }: { error: CommandError }) {
  return (
    <div role="alert">
      <p className="save-problem">{describeCommandError(error)}</p>
    </div>
  );
}

/**
 * The prose the writer edits, from the first keystroke of an article with
 * no document on. Its first writing goes into the article's draft
 * (`ArticleDrafts`), which stores the document; the document's session then
 * takes over that same editor, so the editor here never changes and keeps
 * the caret and every key typed while the document was stored and its
 * session loaded. An article with a document and no draft shows its
 * session's editor once it loads.
 *
 * The session shows a different editor only when it couldn't take the
 * draft's (it opened read-only): the draft keeps what was typed, unsaved,
 * and its problem says why.
 */
function WritableProse({
  subject,
  documentId,
  meta,
}: {
  subject: ArticleSubject;
  documentId: string | undefined;
  meta: HTMLElement | null;
}) {
  const { articleDrafts, workspace } = useServices();
  /**
   * The draft this sheet shows until the document's session is open: the
   * article's own while it has no document, else the one waiting for that
   * document's session, if any.
   */
  const draftFor = (linked: string | undefined) =>
    linked === undefined
      ? articleDrafts.editor(subject)
      : articleDrafts.pending(linked);
  const [shown, setShown] = useState(() => ({
    documentId,
    draft: draftFor(documentId),
  }));
  if (shown.documentId !== documentId) {
    // The draft's own first write linking its document keeps the editor the
    // writer is typing in. Any other change of link (the document unlinked,
    // or another linked) shows that link's prose instead: later writing must
    // not go into a document the article no longer links.
    const own =
      shown.draft !== undefined &&
      documentId !== undefined &&
      articleDrafts.documentOf(shown.draft) === documentId;
    setShown({
      documentId,
      draft: own ? shown.draft : draftFor(documentId),
    });
  }
  const { draft } = shown;
  useEffect(
    () => (draft === undefined ? undefined : articleDrafts.show(draft)),
    [articleDrafts, draft],
  );
  const problem = useStore(articleDrafts.problem(subject));
  const held = useHeld(workspace, documentId);
  // Held by a removal to Trash: nothing more may be written here.
  const suspended = useSuspended([
    articleDraftKey(subject),
    ...(documentId === undefined ? [] : [documentDraftKey(documentId)]),
  ]);
  // Until the hold follows a change of link, the last one's session isn't
  // this article's prose.
  const session =
    held.kind === "open" && held.session.documentId === documentId
      ? held.session
      : null;
  const editor = session?.editor ?? draft;
  return (
    <div className="article-prose">
      <ArticleStatus session={session} meta={meta} />
      {editor !== undefined && (
        <ProseEditor
          key={editor.id}
          session={session}
          editor={editor}
          readOnly={(session?.readOnly ?? false) || suspended}
        />
      )}
      {suspended && (
        <output className="trash-held">
          Moving to Trash. Nothing more can be written here.
        </output>
      )}
      {session !== null && <SaveProblem session={session} />}
      {/* With a draft, its problem says why its session isn't open. */}
      {held.kind === "error" && draft === undefined && (
        <HoldProblem error={held.error} />
      )}
      {problem !== null && (
        <p className="save-problem article-draft-problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}

function ProseEditor({
  session,
  editor,
  readOnly,
}: {
  session?: DocumentSession | null;
  editor: DocumentEditor;
  readOnly: boolean;
}) {
  return (
    <Plate editor={editor} readOnly={readOnly}>
      {!readOnly && <DocumentTools session={session ?? null} />}
      {session && <ArticleRequest session={session} />}
      <SegmentActionsContext
        value={(segment) =>
          session && !readOnly ? (
            <SegmentActions documentId={session.documentId} {...segment} />
          ) : null
        }
      >
        <PlateContent
          className="prose"
          aria-label="Article text"
          readOnly={readOnly}
          placeholder="Write the article…"
        />
      </SegmentActionsContext>
    </Plate>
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

function ArticleRequest({ session }: { session: DocumentSession }) {
  const { generation } = useServices();
  const slip = useStore(generation.slip);
  const ref = useRef<HTMLElement>(null);
  const visible = slip?.documentId === session.documentId;
  useEffect(() => {
    if (visible) ref.current?.focus();
  }, [visible]);
  return visible ? (
    <OnPageFrame>
      <RequestSlip
        slip={slip}
        docked
        ref={ref}
        onClose={generation.closeSlip}
      />
    </OnPageFrame>
  ) : null;
}
