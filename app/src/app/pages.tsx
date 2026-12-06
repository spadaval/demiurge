import { Plate } from "platejs/react";
import { useEffect, useMemo, useRef, useState } from "react";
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
interface MirrorBlock {
  readonly id: string;
  readonly text: string;
}

function mirrorBlocks(children: readonly unknown[]): MirrorBlock[] {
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
  const title = useStore(session.title);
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
 * The document's name, committed on Enter, when focus leaves, or when the
 * field goes away before either (focusing another pane moves the editor
 * there, which unmounts this field before the browser blurs it). A scene's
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
  const latestCommit = useRef(commit);
  latestCommit.current = commit;
  useEffect(() => () => latestCommit.current(), []);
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
