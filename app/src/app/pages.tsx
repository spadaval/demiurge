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
import { DraftTitle } from "./draft-title";
import { describeCommandError, describeSaveStatus } from "./environment";
import { Sheet } from "./gloss";
import { useServices, useStore, useWorkspace } from "./hooks";
import { formatStoryTime } from "./manuscript";
import { MenuButton } from "./menu";
import { useArticleOwner, useSessionName } from "./names";
import { useObjectMenu } from "./object-menus";
import { InTrash, useSuspended } from "./trash-page";
import { SceneWritingCount } from "./writing-count";

export { HomePage } from "./world-home-page";

type Loaded =
  | { readonly kind: "loading" }
  | { readonly kind: "open"; readonly session: DocumentSession }
  | { readonly kind: "error"; readonly error: CommandError };

/** A document tab's sheet: loads the document and shows it. */
export function DocumentPage({ documentId }: { documentId: string }) {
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
      .openDocument(documentId, { background: true })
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
  }, [workspace, documentId, trashed]);

  if (trashed) return <InTrash what="writing" />;
  if (loaded.kind === "loading") return null;
  if (loaded.kind === "error") {
    return (
      <div className="page-empty" role="alert">
        <p>{describeCommandError(loaded.error)}</p>
      </div>
    );
  }
  return <DocumentView key={documentId} session={loaded.session} />;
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
              {scene && (
                <span
                  className="scene-number"
                  title={`Scene ${scene.position}`}
                >
                  {scene.position}
                </span>
              )}
              <TitleField session={session} readOnly={readOnly} />
              {/* Kept while held, so its confirmation can report a rollback. */}
              <DocumentMenu documentId={session.documentId} />
            </div>
            <div className="page-meta document-meta">
              <StoryTimeStamp active={session.documentId} />
              <SceneWritingCount documentId={session.documentId} />
              <SaveStatusLine session={session} />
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
 * document is, or to a loose draft. The Scratchpad has none.
 */
function DocumentMenu({ documentId }: { documentId: string }) {
  const { bible, articleDrafts, manuscript, workspace } = useServices();
  const problem = useStore(bible.error);
  const reading = useStore(bible.state);
  const links = useStore(articleDrafts.links);
  const objectMenu = useObjectMenu();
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
  // A reader has only the way to a scene's details.
  if (workspace.readOnly && !scene) return null;
  const [label, target] = scene
    ? ["Scene actions", { kind: "scene", id: scene.id } as const]
    : article
      ? ["Article actions", { kind: "article", ref: article.ref } as const]
      : ["Draft actions", { kind: "draft", id: documentId } as const];
  return (
    <div className="document-menu">
      <MenuButton
        label={label}
        items={() => objectMenu(target, { at: "page" })}
      />
    </div>
  );
}

/**
 * The document's name. A scene's prose shows and renames the scene (its name
 * is stored once, on the scene); a loose document, itself.
 */
function TitleField({
  session,
  readOnly,
}: {
  session: DocumentSession;
  readOnly: boolean;
}) {
  const { manuscript, titleDrafts } = useServices();
  const title = useRef<HTMLInputElement>(null);
  const focus = useStore(manuscript.titleFocus);
  useEffect(() => {
    if (focus !== session.documentId || !title.current) return;
    title.current.focus();
    title.current.select();
    manuscript.titleFocus.set(null);
  }, [manuscript, focus, session.documentId]);
  const name = useSessionName(session);
  // An article's document shares its Article sheet's draft.
  const article = useArticleOwner(session.documentId);
  const draft = titleDrafts.of(
    article === undefined
      ? documentDraftKey(session.documentId)
      : articleDraftKey(article),
  );
  return (
    <DraftTitle
      ref={title}
      draft={draft}
      name={name}
      className="title-field"
      readOnly={readOnly}
      rename={(title) =>
        article === undefined
          ? manuscript.rename(session.documentId, title)
          : manuscript.renameArticle(article, title)
      }
      prose={() => session.editor}
    />
  );
}

/** A status the writer must act on: shown as an alert under the title. */
const isProblem = (status: SaveStatus) =>
  status.kind === "invalid" || status.kind === "failed";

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
