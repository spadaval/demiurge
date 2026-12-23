import { Trash2 } from "lucide-react";
import { Plate } from "platejs/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { bibleScene } from "~/layers/bible";
import { sceneOfDocument } from "~/story/scenes";
import { isScratchpadId } from "~/story/scratchpad-id";
import { articleOfDocument } from "~/story/store";
import { ownedDocuments, trashedDocuments } from "~/story/trash";
import type { DocumentSession, SaveStatus } from "~/workspace/document-session";
import type { CommandError } from "~/workspace/workspace";
import { articleDraftKey } from "./article-drafts";
import { DocumentTools } from "./document-tools";
import { documentDraftKey } from "./draft-key";
import { describeCommandError, describeSaveStatus } from "./environment";
import { Sheet } from "./gloss";
import { useServices, useStore, useWorkspace } from "./hooks";
import { formatStoryTime } from "./manuscript";
import { MenuButton, type MenuItem } from "./menu";
import { useArticleOwner, useSessionName } from "./names";
import { useObjectMenu } from "./object-menus";
import { SceneCheckLink } from "./scene-check";
import type { TrashIdentity } from "./trash";
import { InTrash, TrashConfirm, useSuspended } from "./trash-page";
import { SceneWritingCount } from "./writing-count";

export { HomePage } from "./world-home-page";

type Loaded =
  | { readonly kind: "loading" }
  | { readonly kind: "open"; readonly session: DocumentSession }
  | { readonly kind: "error"; readonly error: CommandError };

/**
 * A document tab's sheet in a pane: loads the document (its tab already in
 * the pane) and shows it. A document open in two panes has one session and
 * one editor, which only one pane may mount (Slate keeps one DOM per
 * editor): the `live` pane edits it, and the others show a mirror that
 * follows its saves and edits here once clicked.
 */
export function DocumentPage({
  documentId,
  paneId,
  live = true,
}: {
  documentId: string;
  paneId?: string;
  live?: boolean;
}) {
  const workspace = useWorkspace();
  const { bible } = useServices();
  const reading = useStore(bible.state);
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });

  // Writing in Trash is never opened: a stale link says where it went.
  const trashed =
    reading.kind === "ready" && trashedDocuments(reading.story).has(documentId);
  useEffect(() => {
    if (trashed) return;
    let current = true;
    setLoaded({ kind: "loading" });
    void workspace.commands
      .openDocument(documentId, {
        ...(paneId !== undefined ? { paneId } : {}),
        background: true,
      })
      .then((result) => {
        if (!current) return;
        setLoaded(
          result.isOk()
            ? { kind: "open", session: result.value }
            : { kind: "error", error: result.error },
        );
      });
    return () => {
      current = false;
    };
  }, [workspace, documentId, paneId, trashed]);

  if (trashed) return <InTrash what="writing" />;
  if (loaded.kind === "loading") return null;
  if (loaded.kind === "error") {
    return (
      <div className="page-empty" role="alert">
        <p>{describeCommandError(loaded.error)}</p>
      </div>
    );
  }
  if (!live) return <DocumentMirror session={loaded.session} />;
  return <DocumentView key={documentId} session={loaded.session} />;
}

/** One paragraph of a mirror: a block's text, by its ID. */
export interface MirrorBlock {
  readonly id: string;
  readonly text: string;
}

export function mirrorBlocks(children: readonly unknown[]): MirrorBlock[] {
  const blocks: MirrorBlock[] = [];
  const textOf = (node: unknown): string => {
    if (typeof node !== "object" || node === null) return "";
    const record = node as { text?: unknown; children?: unknown };
    if (typeof record.text === "string") return record.text;
    return Array.isArray(record.children)
      ? record.children.map(textOf).join("")
      : "";
  };
  children.forEach((node, i) => {
    const id =
      typeof node === "object" && node !== null && "id" in node
        ? String((node as { id: unknown }).id)
        : `block-${i}`;
    blocks.push({ id, text: textOf(node) });
  });
  return blocks;
}

/**
 * A second view of a document being edited in another pane: its title and
 * prose as of its last save, read-only. Clicking the pane focuses it, which
 * moves the editor here.
 */
function DocumentMirror({ session }: { session: DocumentSession }) {
  // A scene's prose shows by the scene's name, as its tab and title field do.
  const title = useSessionName(session);
  // Each save (and each change of status) is a moment to read it again.
  const status = useStore(session.status);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the status marks a change in the editor's content
  const blocks = useMemo(
    () => mirrorBlocks(session.editor.children),
    [session, status],
  );
  return (
    <article className="sheet document-mirror" aria-label={`${title}, mirror`}>
      <div className="sheet-head">
        <div className="document-head">
          <p className="title-field mirror-title">{title}</p>
          <div className="page-meta document-meta">
            <StoryTimeStamp active={session.documentId} />
            <SceneWritingCount documentId={session.documentId} />
            <SceneCheckLink documentId={session.documentId} />
          </div>
          <p className="mirror-note">
            Open in another pane too. Click here to edit it in this pane.
          </p>
        </div>
      </div>
      <div className="mirror-prose">
        {blocks.map((block) => (
          <p key={block.id}>{block.text || "\u00a0"}</p>
        ))}
      </div>
    </article>
  );
}

function DocumentView({ session }: { session: DocumentSession }) {
  const { manuscript } = useServices();
  const state = useStore(manuscript.state);
  const scene =
    state.kind === "ready"
      ? state.view.scenes.get(session.documentId)
      : undefined;
  const article = useArticleOwner(session.documentId);
  // Held by a removal to Trash: nothing more may be written here.
  const suspended = useSuspended([
    documentDraftKey(session.documentId),
    ...(article === undefined ? [] : [articleDraftKey(article)]),
  ]);
  const readOnly = session.readOnly || suspended;
  return (
    <Plate editor={session.editor} readOnly={readOnly}>
      <Sheet
        session={session}
        readOnly={readOnly}
        head={
          <div className="document-head">
            <div className="document-title">
              <TitleField session={session} readOnly={readOnly} />
              {/* Kept while held, so its confirmation can report a rollback. */}
              {!session.readOnly && (
                <DocumentMenu documentId={session.documentId} />
              )}
            </div>
            <div className="page-meta document-meta">
              {scene && (
                <span
                  className="scene-number"
                  title={`Scene ${scene.position}`}
                >
                  {scene.position}
                </span>
              )}
              <StoryTimeStamp active={session.documentId} />
              <SceneWritingCount documentId={session.documentId} />
              <SaveStatusLine session={session} />
              <SceneCheckLink documentId={session.documentId} />
            </div>
            <SaveProblem session={session} />
            {suspended && (
              <output className="trash-held">
                Moving to Trash. Nothing more can be written here.
              </output>
            )}
          </div>
        }
        tools={<DocumentTools session={session} />}
      />
    </Plate>
  );
}

/**
 * When the scene is: from the story bible when the document is a bible
 * scene's prose and the bible places it, else from the outline's timeline.
 */
export function StoryTimeStamp({ active }: { active: string | null }) {
  const { manuscript, bible } = useServices();
  const state = useStore(manuscript.state);
  const bibleState = useStore(bible.state);
  const fromBible = useMemo(
    () =>
      active !== null && bibleState.kind === "ready"
        ? bibleScene(bibleState.story, active)
        : null,
    [bibleState, active],
  );
  if (!active) return null;
  const scene =
    state.kind === "ready" ? state.view.scenes.get(active) : undefined;
  const time = fromBible?.stamp ?? null;
  if (!time && !fromBible && !scene) return null;
  const placed = time
    ? { text: time.text, inferred: time.inferred }
    : scene?.time
      ? {
          text: formatStoryTime(scene.time),
          inferred: scene.time.authority.level === "inferred",
        }
      : null;
  if (!placed)
    return (
      <p className="stamp stamp-undated">
        <span className="visually-hidden">Story time: </span>No date
      </p>
    );
  return (
    <p className="stamp">
      <span className="visually-hidden">Story time: </span>
      {placed.text}
      {placed.inferred && <span className="stamp-inferred">inferred</span>}
    </p>
  );
}

/**
 * The "⋯" at the title: what can be done to the scene or the article this
 * document is, or Move to Trash for a loose draft, which has no other home
 * for it. The Scratchpad has none.
 */
function DocumentMenu({ documentId }: { documentId: string }) {
  const { bible, articleDrafts, workspace, manuscript } = useServices();
  const problem = useStore(bible.error);
  const reading = useStore(bible.state);
  const links = useStore(articleDrafts.links);
  const documents = useStore(workspace.documents);
  const objectMenu = useObjectMenu();
  const head = useRef<HTMLDivElement>(null);
  const [removing, setRemoving] = useState(false);
  if (reading.kind !== "ready" || isScratchpadId(documentId)) return null;
  const story = reading.story;
  const scene = sceneOfDocument(story, documentId);
  const article = articleOfDocument(story, documentId);
  const loose =
    !scene &&
    !article &&
    // Its owner's first link isn't read back yet: no loose action on it.
    !problem &&
    !links.get(documentId) &&
    manuscript.pendingSceneId(documentId) === undefined &&
    !ownedDocuments(story).has(documentId);
  if (!scene && !article && !loose) return null;
  const target: TrashIdentity = { kind: "document", id: documentId };
  const name = documents.find((d) => d.id === documentId)?.title || "Untitled";
  const items = (): readonly MenuItem[] =>
    scene
      ? objectMenu({ kind: "scene", id: scene.id }, { at: "page" })
      : article
        ? objectMenu({ kind: "article", ref: article.ref }, { at: "page" })
        : [
            {
              label: "Move to Trash",
              icon: Trash2,
              danger: true,
              run: () => setRemoving(true),
            },
          ];
  return (
    <div className="document-menu" ref={head}>
      <MenuButton
        label={
          scene
            ? "Scene actions"
            : article
              ? "Article actions"
              : "Draft actions"
        }
        items={items}
      />
      {loose && removing && (
        <TrashConfirm
          target={target}
          name={name}
          onCancel={() => {
            setRemoving(false);
            head.current?.querySelector("button")?.focus();
          }}
          onRemoved={() => setRemoving(false)}
        />
      )}
    </div>
  );
}

/**
 * The document's name, committed on Enter, when focus leaves, or when the
 * field goes away before either (focusing another pane moves the editor
 * there, which unmounts this field before the browser blurs it). A scene's
 * prose shows and renames the scene (its name is stored once, on the
 * scene); a loose document, itself. What was typed, a rename on its way and
 * a refused one are kept per document (`TitleDrafts`), so the field that
 * mounts in the other pane carries on with them. A refusal is shown under it.
 */
function TitleField({
  session,
  readOnly,
}: {
  session: DocumentSession;
  readOnly: boolean;
}) {
  const { manuscript, bible, titleDrafts, workspace } = useServices();
  const title = useRef<HTMLInputElement>(null);
  const focus = useStore(manuscript.titleFocus);
  const panes = useStore(workspace.tabs);
  useEffect(() => {
    const ownPane =
      title.current?.closest<HTMLElement>("[data-pane-id]")?.dataset.paneId ??
      panes.activePaneId;
    if (
      focus?.tab !== session.documentId ||
      focus.paneId !== ownPane ||
      panes.activePaneId !== ownPane ||
      !title.current
    )
      return;
    title.current.focus();
    title.current.select();
    manuscript.titleFocus.set(null);
  }, [manuscript, focus, panes, session.documentId]);
  const name = useSessionName(session);
  // An article's document shares its Article sheet's draft.
  const article = useArticleOwner(session.documentId);
  const draft = titleDrafts.of(
    article === undefined
      ? documentDraftKey(session.documentId)
      : articleDraftKey(article),
  );
  const { text, problem } = useStore(draft.state);
  // Each read of the bible, even one showing the same name.
  const reading = useStore(bible.state);
  useEffect(() => draft.observe(reading), [draft, reading]);
  const commit = () =>
    draft.commit((title) =>
      article === undefined
        ? manuscript.rename(session.documentId, title)
        : manuscript.renameArticle(article, title),
    );
  const latestCommit = useRef(commit);
  latestCommit.current = commit;
  useEffect(() => () => latestCommit.current(), []);
  return (
    <>
      <input
        ref={title}
        className="title-field"
        aria-label="Title"
        value={text ?? name}
        readOnly={readOnly}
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

/** A status the writer must act on: shown as an alert under the title. */
const isProblem = (status: SaveStatus) =>
  status.kind === "invalid" ||
  status.kind === "failed" ||
  (status.kind === "read_only" && status.reason.kind === "no_snapshot");

/** The short status, in the margin beside the title. */
export function SaveStatusLine({ session }: { session: DocumentSession }) {
  const status = useStore(session.status);
  return (
    <output
      className={
        isProblem(status) ? "save-status save-status-problem" : "save-status"
      }
    >
      {status.kind === "read_only"
        ? "Read-only"
        : isProblem(status)
          ? "Not saved"
          : describeSaveStatus(status)}
    </output>
  );
}

/** What went wrong and what happens next, under the title, when a save fails. */
export function SaveProblem({ session }: { session: DocumentSession }) {
  const status = useStore(session.status);
  if (!isProblem(status)) return null;
  return (
    <p className="save-problem" role="alert">
      {describeSaveStatus(status)}
    </p>
  );
}
