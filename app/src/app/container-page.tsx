import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { activeStory } from "~/story/trash";
import type { CommandError } from "~/workspace/workspace";
import { describeCommandError } from "./environment";
import { useServices, useStore } from "./hooks";
import type { ManuscriptEntry, SceneRow } from "./manuscript";
import {
  BOOK_FIELDS,
  CONTAINER_FIELDS,
  type ContainerField,
  containerValue,
} from "./manuscript-pages";
import { PageFieldEditor } from "./page-field-editor";
import { useNewScene } from "./rail";
import { type ContainerKind, containerTab, tabRoute } from "./tab-routes";

export function ContainerPage({
  kind,
  id,
}: {
  kind: ContainerKind;
  id: string;
}) {
  const { bible, manuscript, manuscriptPages, sidebar, workspace } =
    useServices();
  const state = useStore(bible.state);
  const manuscriptState = useStore(manuscript.state);
  const readProblem = useStore(bible.error);
  const pending = useStore(manuscriptPages.pendingNames);
  const creating = useStore(manuscript.creation);
  const [creationProblem, setCreationProblem] = useState<CommandError | null>(
    null,
  );
  const newScene = useNewScene(setCreationProblem);
  const drafts = [...CONTAINER_FIELDS, ...(kind === "book" ? BOOK_FIELDS : [])];
  // Observe every field even in the unavailable state, so saving/discard stays live.
  const edits = drafts.map(([key, label]) => ({
    key,
    label,
    draft: manuscriptPages.field(kind, id, key),
  }));
  const story = state.kind === "ready" ? activeStory(state.story) : null;
  const record =
    story &&
    (kind === "book" ? story.books : story.chapters).find((r) => r.id === id);
  const field = (key: ContainerField, label: string) =>
    record && (
      <PageFieldEditor
        key={key}
        draft={manuscriptPages.field(kind, id, key)}
        label={label}
        value={containerValue(record, key)}
        readOnly={workspace.readOnly}
        save={() => manuscriptPages.save(kind, id, key)}
        {...(key === "title" ? { placeholder: `Untitled ${kind}` } : {})}
        title={key === "title"}
        allowEmptyTitle
      />
    );
  const problem =
    readProblem ||
    (manuscriptState.kind === "error" ? manuscriptState.message : null);
  const retry = problem && (
    <p role="alert">
      {problem} Contents are unavailable until the manuscript can be read.{" "}
      <button
        type="button"
        className="button"
        onClick={() => void manuscript.refresh()}
      >
        Try again
      </button>
    </p>
  );
  if (!record || !story)
    return (
      <article className="collection-page" aria-label={`${kind} unavailable`}>
        <h1>
          {state.kind === "loading"
            ? `Reading ${kind}…`
            : `This ${kind} is unavailable.`}
        </h1>
        {retry}
        {pending.has(containerTab(kind, id)) && (
          <>
            <p>
              Copy any unfinished text you want to keep before discarding these
              edits.
            </p>
            {edits.map(({ key, label, draft }) => (
              <UnavailableField key={key} label={label} draft={draft} />
            ))}
            <button
              type="button"
              className="button"
              onClick={() => manuscriptPages.discard(kind, id)}
            >
              Discard {kind} edits
            </button>
          </>
        )}
        <Link to="/overview" className="button">
          Return to World home
        </Link>
      </article>
    );
  const parentId = "bookId" in record ? record.bookId : undefined;
  const parent = story.books.find((b) => b.id === parentId);
  // Use the exact active projection the rail uses, including empty chapter numbers.
  const view = manuscriptState.kind === "ready" ? manuscriptState.view : null;
  const book =
    kind === "book"
      ? view?.books.find((b) => b.title !== null && b.id === id)
      : undefined;
  const chapter =
    kind === "chapter"
      ? view?.books
          .flatMap((b) => b.entries)
          .find((e) => "kind" in e && e.id === id)
      : undefined;
  const entries: readonly ManuscriptEntry[] =
    view && (view.ungrouped || (kind === "chapter" && !chapter))
      ? [...view.allScenes.values()].filter((row) =>
          story.scenes.some(
            (s) =>
              s.id === row.id &&
              (kind === "book" ? s.bookId === id : s.chapterId === id),
          ),
        )
      : kind === "book"
        ? (book?.entries ?? [])
        : chapter && "kind" in chapter
          ? chapter.scenes
          : [];
  const plan = (targetKind: "chapter" | "scene") =>
    sidebar.requestPlan({
      kind: targetKind,
      ...(kind === "book"
        ? { bookId: id }
        : { ...(parentId ? { bookId: parentId } : {}), chapterId: id }),
    });
  return (
    <article
      className="collection-page manuscript-page"
      aria-label={`${kind === "book" ? "Book" : "Chapter"} page`}
    >
      <nav className="collection-breadcrumbs" aria-label="Manuscript path">
        <Link to="/overview">World home</Link>
        {parent && (
          <Link to="/book" search={{ id: parent.id }}>
            {parent.title || "Untitled book"}
          </Link>
        )}
      </nav>
      <p className="home-eyebrow">
        {kind === "book"
          ? "Book"
          : `Chapter${chapter && "kind" in chapter ? ` ${chapter.position}` : ""}`}
      </p>
      {parentId && !parent && (
        <output>
          The parent book is unavailable. This chapter keeps its original
          placement.
        </output>
      )}
      {field("title", `${kind === "book" ? "Book" : "Chapter"} title`)}
      {field("synopsis", "Synopsis")}
      <details className="home-craft">
        <summary>Planning notes &amp; details</summary>
        {CONTAINER_FIELDS.slice(2).map(([key, label]) => field(key, label))}
        {kind === "book" &&
          BOOK_FIELDS.map(([key, label]) => field(key, label))}
      </details>
      {!workspace.readOnly && (
        <div className="collection-actions">
          <button
            type="button"
            className="button"
            disabled={!!parentId && !parent}
            aria-disabled={creating.pending || undefined}
            onClick={() => {
              setCreationProblem(null);
              void newScene({ kind, id });
            }}
          >
            New scene
          </button>
          {kind === "book" && (
            <button
              type="button"
              className="button"
              onClick={() => plan("chapter")}
            >
              Plan chapter
            </button>
          )}
          <button
            type="button"
            className="button"
            disabled={!!parentId && !parent}
            onClick={() => plan("scene")}
          >
            Plan scene
          </button>
          <button
            type="button"
            className="button"
            onClick={() => sidebar.requestPlan({ kind, id })}
          >
            Edit placement
          </button>
        </div>
      )}
      {creationProblem && (
        <p role="alert">{describeCommandError(creationProblem)}</p>
      )}
      {view?.ungrouped && (
        <output>
          Book and chapter assignments conflict. Scenes are shown in manuscript
          reading order without chapter headings. Use Story planning to resolve
          their placement.
        </output>
      )}
      {retry ?? (
        <section aria-label={`${kind} contents`}>
          <h2>In this {kind}</h2>
          {entries.length === 0 ? (
            <p className="home-caption">
              This {kind} is empty. Start a new scene or plan{" "}
              {kind === "book" ? "a chapter or " : ""}a scene to begin.
            </p>
          ) : (
            <ul className="collection-list">
              {entries.map((entry) =>
                "kind" in entry ? (
                  <li key={`chapter:${entry.id}`}>
                    <Link to="/chapter" search={{ id: entry.id }}>
                      <span>{entry.title || "Untitled chapter"}</span>
                      <small>Chapter {entry.position}</small>
                      {story.chapters.find((c) => c.id === entry.id)
                        ?.synopsis && (
                        <p>
                          {
                            story.chapters.find((c) => c.id === entry.id)
                              ?.synopsis
                          }
                        </p>
                      )}
                    </Link>
                    {entry.scenes.length > 0 && (
                      <ul className="collection-list">
                        {entry.scenes.map((scene) => (
                          <SceneItem key={scene.id} scene={scene} />
                        ))}
                      </ul>
                    )}
                  </li>
                ) : (
                  <SceneItem key={entry.id} scene={entry} />
                ),
              )}
            </ul>
          )}
        </section>
      )}
    </article>
  );
}

function UnavailableField({
  label,
  draft,
}: {
  label: string;
  draft: import("./page-field").PageField;
}) {
  const state = useStore(draft.state);
  return state.text !== null ? (
    <label>
      {label}
      <textarea readOnly value={state.text} />
    </label>
  ) : null;
}

function SceneItem({ scene }: { scene: SceneRow }) {
  const { manuscript, workspace, bible } = useServices();
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const state = useStore(bible.state);
  const summary =
    state.kind === "ready"
      ? state.story.scenes.find((s) => s.id === scene.id)?.summary
      : "";
  const start = async () => {
    if (pending || workspace.readOnly) return;
    setPending(true);
    setProblem(null);
    const result = await manuscript.startProse(scene.id);
    setPending(false);
    if (result.isErr()) {
      setProblem("Writing could not be opened. Try Start writing again.");
      return;
    }
    await navigate(tabRoute(result.value.documentId));
  };
  return (
    <li>
      <Link
        {...(scene.documentId
          ? tabRoute(scene.documentId)
          : ({ to: "/world", search: { at: `scene:${scene.id}` } } as const))}
      >
        <span>{scene.title || "Untitled scene"}</span>
        <small>
          Scene {scene.position} · {scene.documentId ? "Written" : "Planned"}
        </small>
        {summary && <p>{summary}</p>}
      </Link>
      {!scene.documentId && !workspace.readOnly && (
        <button
          type="button"
          className="button"
          disabled={pending}
          onClick={() => void start()}
        >
          {pending ? "Opening…" : "Start writing"}
        </button>
      )}
      {problem && <p role="alert">{problem}</p>}
    </li>
  );
}
