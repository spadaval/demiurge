import { useNavigate } from "@tanstack/react-router";
import {
  ArrowUpRight,
  BookOpen,
  Feather,
  FilePlus2,
  MessagesSquare,
  SlidersHorizontal,
} from "lucide-react";
import { Plate } from "platejs/react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { DocumentSession, SaveStatus } from "~/workspace/document-session";
import type { CommandError } from "~/workspace/workspace";
import { articleDraftKey } from "./article-drafts";
import { DocumentTools } from "./document-tools";
import { describeCommandError, describeSaveStatus } from "./environment";
import { Sheet } from "./gloss";
import { useServices, useStore, useWorkspace } from "./hooks";
import { useArticleOwner, useDocumentName, useSessionName } from "./names";
import { useNewScene } from "./rail";
import { useNewTopic } from "./topics";

/**
 * The sheet a world opens on while no tab is open (DESIGN.md, Home): the
 * world's name, one line of state, and the one next step for that state as
 * the primary button, with the other ways in beneath as text actions.
 */
export function HomePage() {
  const { environment, generation, manuscript, workspace, sidebar, models } =
    useServices();
  const profile = useStore(generation.profile);
  const state = useStore(manuscript.state);
  const documents = useStore(workspace.documents);
  const nameOf = useDocumentName();
  const navigate = useNavigate();
  const [problem, setProblem] = useState<CommandError | null>(null);
  const newScene = useNewScene(setProblem);
  const newTopic = useNewTopic();
  const view = state.kind === "ready" ? state.view : null;
  const scenes = view?.scenes.size ?? 0;
  // The documents are newest first, so the first scene is the last edited.
  const last = documents.find((document) => view?.scenes.has(document.id));
  const lastRow = last ? view?.scenes.get(last.id) : undefined;
  const writable = !workspace.readOnly;

  const resume = last && lastRow ? last : null;
  return (
    <article className="home" aria-label="Home">
      <header className="home-head">
        <div className="nightscape" aria-hidden="true" />
        <h1 className="home-title">
          {environment.worldName ?? "Untitled world"}
        </h1>
        <p className="home-state">
          {scenes
            ? `${plural(scenes, "scene")} in the manuscript.`
            : "Begin with a scene or build the world around it."}
        </p>
        {state.kind === "error" && (
          <p className="home-state" role="alert">
            {state.message}
          </p>
        )}
        <div className="home-next">
          {resume && lastRow && (
            <button
              type="button"
              className="button button-primary"
              onClick={() =>
                void navigate({
                  to: "/doc/$documentId",
                  params: { documentId: resume.id },
                })
              }
            >
              <Feather size={17} />
              <span>
                Continue {lastRow.position} {nameOf(resume.id) ?? "Untitled"}
              </span>
            </button>
          )}
          {writable && (
            <>
              <button
                type="button"
                className={resume ? "button" : "button button-primary"}
                disabled={view === null}
                onClick={() => void newScene()}
              >
                <FilePlus2 size={17} />
                New scene
              </button>
              <button
                type="button"
                className="button"
                onClick={() => sidebar.requestNewArticle()}
              >
                <BookOpen size={17} />
                New article
              </button>
            </>
          )}
        </div>
        {writable && (
          <div className="home-ways">
            <button type="button" onClick={() => void newTopic()}>
              <MessagesSquare size={17} />
              Start World Talk
              <ArrowUpRight size={14} />
            </button>
            <button
              type="button"
              onClick={() =>
                void navigate({
                  to: "/settings",
                  search: {
                    section: models.providers.get().providers.length
                      ? "writing"
                      : "models",
                  },
                })
              }
            >
              <SlidersHorizontal size={17} />
              {profile ? "Model settings" : "Set up a model"}
              <ArrowUpRight size={14} />
            </button>
          </div>
        )}
        {problem && (
          <p className="save-problem" role="alert">
            {describeCommandError(problem)}
          </p>
        )}
      </header>
    </article>
  );
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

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
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });

  useEffect(() => {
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
  }, [workspace, documentId, paneId]);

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
            <DocumentTools session={session} />
            <SaveProblem session={session} />
          </div>
        }
      />
    </Plate>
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
function TitleField({ session }: { session: DocumentSession }) {
  const { manuscript, bible, titleDrafts } = useServices();
  const name = useSessionName(session);
  // An article's document shares its Article sheet's draft.
  const article = useArticleOwner(session.documentId);
  const draft = titleDrafts.of(
    article === undefined ? session.documentId : articleDraftKey(article),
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
        className="title-field"
        aria-label="Title"
        value={text ?? name}
        readOnly={session.readOnly}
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
