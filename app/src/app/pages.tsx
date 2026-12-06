import { useParams } from "@tanstack/react-router";
import { Plate } from "platejs/react";
import { useEffect, useRef, useState } from "react";
import { bibleScene } from "~/layers/bible";
import { sceneOfDocument } from "~/story/scenes";
import type { DocumentSession, SaveStatus } from "~/workspace/document-session";
import { type CommandError, UNTITLED } from "~/workspace/workspace";
import { SceneTalkAction } from "./anchored-talk";
import { describeCommandError, describeSaveStatus } from "./environment";
import { Sheet } from "./gloss";
import { useServices, useStore, useWorkspace } from "./hooks";

export function HomePage() {
  const workspace = useWorkspace();
  return (
    <div className="page-empty">
      <p>
        {workspace.readOnly
          ? "Pick a scene or document from the rail to read it."
          : "Pick a scene or document from the rail, or start a new document."}
      </p>
    </div>
  );
}

type Loaded =
  | { readonly kind: "loading" }
  | { readonly kind: "open"; readonly session: DocumentSession }
  | { readonly kind: "error"; readonly error: CommandError };

/** Opens the document in the URL as the active tab. */
export function DocumentPage() {
  const { documentId } = useParams({ from: "/doc/$documentId" });
  const workspace = useWorkspace();
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });

  useEffect(() => {
    let current = true;
    setLoaded({ kind: "loading" });
    void workspace.commands.openDocument(documentId).then((result) => {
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
  }, [workspace, documentId]);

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
  const { manuscript, bible } = useServices();
  const state = useStore(manuscript.state);
  const story = useStore(bible.state);
  // The bible scene whose prose this is, which talk about it is anchored to.
  const bibleSceneId =
    story.kind === "ready"
      ? bibleScene(story.story, session.documentId)?.sceneId
      : undefined;
  const scene =
    state.kind === "ready"
      ? state.view.scenes.get(session.documentId)
      : undefined;
  return (
    <Plate editor={session.editor} readOnly={session.readOnly}>
      <Sheet
        session={session}
        head={
          <div className="document-head">
            <div className="head-margin">
              {scene && (
                <span className="scene-number" aria-hidden="true">
                  {scene.position}
                </span>
              )}
              <SaveStatusLine session={session} />
            </div>
            <TitleField session={session} />
            {bibleSceneId !== undefined && (
              <SceneTalkAction
                scene={bibleSceneId}
                documentId={session.documentId}
              />
            )}
            <SaveProblem session={session} />
          </div>
        }
      />
    </Plate>
  );
}

/**
 * The document's name, committed on Enter or when focus leaves. A scene's
 * prose shows and renames the scene (its name is stored once, on the
 * scene); a loose document, itself. A rename that fails is shown under it.
 */
function TitleField({ session }: { session: DocumentSession }) {
  const { manuscript, bible } = useServices();
  const story = useStore(bible.state);
  const own = useStore(session.title);
  const scene =
    story.kind === "ready"
      ? sceneOfDocument(story.story, session.documentId)
      : undefined;
  const title = scene?.title ?? own;
  const [draft, setDraft] = useState(title);
  const [problem, setProblem] = useState<string | null>(null);
  // Whether the writer has typed since the last commit, the name last
  // committed, and how many renames are still on their way.
  const edited = useRef(false);
  const submitted = useRef<string | null>(null);
  const pending = useRef(0);
  const latest = useRef(0);
  // Take the stored name unless it would replace newer typing, or it is an
  // earlier rename landing while a later one is still on its way.
  useEffect(() => {
    if (edited.current) return;
    if (pending.current > 0 && title !== submitted.current) return;
    setDraft(title);
  }, [title]);
  const commit = () => {
    if (!edited.current) return;
    edited.current = false;
    submitted.current = draft.trim() || UNTITLED;
    pending.current += 1;
    const attempt = ++latest.current;
    void manuscript.rename(session.documentId, draft).then((renamed) => {
      pending.current -= 1;
      // Only the latest commit speaks for the field.
      if (attempt !== latest.current) return;
      if (renamed.isErr()) {
        // The rejected name is still in the box: Enter or leaving the field
        // tries it again, unless the writer has typed since.
        edited.current = true;
        setProblem(
          `The name was not saved. ${describeCommandError(renamed.error)}`,
        );
      } else {
        setProblem(null);
      }
    });
  };
  return (
    <>
      <input
        className="title-field"
        aria-label="Title"
        value={draft}
        readOnly={session.readOnly}
        onChange={(event) => {
          edited.current = true;
          setDraft(event.target.value);
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
      {problem !== null && (
        <p className="save-problem" role="alert">
          {problem}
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
function SaveStatusLine({ session }: { session: DocumentSession }) {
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
function SaveProblem({ session }: { session: DocumentSession }) {
  const status = useStore(session.status);
  if (!isProblem(status)) return null;
  return (
    <p className="save-problem" role="alert">
      {describeSaveStatus(status)}
    </p>
  );
}
