import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowUpRight,
  Feather,
  FilePlus2,
  FileText,
  MessagesSquare,
  SlidersHorizontal,
} from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { wikiTree } from "~/story/wiki";
import { ArticleCreateActions, ArticleCreationProblem } from "./article-create";
import { homeRecents, type RecentWriting } from "./home-recents";
import { useServices, useStore } from "./hooks";
import { PageFieldEditor } from "./page-field-editor";
import { SavedStoryReviews } from "./story-review";
import { tabRoute } from "./tab-routes";
import { useNewTopic } from "./topics";
import { HOME_FIELDS, type HomeField, homeValue } from "./world-home";

export function HomePage() {
  const {
    home,
    folders,
    manuscriptPages,
    bible,
    generation,
    manuscript,
    workspace,
    articles,
    models,
    articleDrafts,
  } = useServices();
  const name = useStore(home.name) ?? "Untitled world";
  const profile = useStore(generation.profile);
  const unfinishedManuscript = useStore(manuscriptPages.pendingNames);
  const unfinished = useStore(folders.pendingNames);
  const unfinishedArticles = useStore(articles.pendingNames);
  const reading = useStore(bible.state);
  const readProblem = useStore(bible.error);
  const state = useStore(manuscript.state);
  const creating = useStore(manuscript.creation);
  const documents = useStore(workspace.documents);
  const links = useStore(articleDrafts.links);
  const navigate = useNavigate();
  const newTopic = useNewTopic();
  const story = reading.kind === "ready" ? reading.story : null;
  const recent =
    story && readProblem === null
      ? homeRecents(story, documents, links, manuscript.storedProseId)
      : null;
  const resume = recent?.writing.find((w) => w.kind === "Scene");
  const lastScene =
    resume && state.kind === "ready"
      ? state.view.scenes.get(resume.id)
      : undefined;
  const writable = !workspace.readOnly;
  return (
    <article className="home" aria-label="World home">
      <header className="home-head">
        <div className="nightscape" aria-hidden="true" />
        <p className="home-eyebrow">World home</p>
        {home.canRename ? (
          <HomeFieldEditor field="name" label="World name" value={name} title />
        ) : (
          <h1 className="home-title">{name}</h1>
        )}
        <p className="home-state">
          {lastScene
            ? [
                lastScene.bookTitle,
                lastScene.chapterTitle,
                `Scene ${lastScene.position}`,
              ]
                .filter(Boolean)
                .join(" › ")
            : resume
              ? "Return to your most recently edited scene."
              : "Begin with a scene or build the world around it."}
        </p>
        <div className="home-next">
          {resume && (
            <Link
              className="button button-primary"
              to="/doc/$documentId"
              params={{ documentId: resume.id }}
            >
              <Feather size={17} />
              <span>Continue {resume.title}</span>
            </Link>
          )}
          {writable && (
            <>
              <button
                type="button"
                className={resume ? "button" : "button button-primary"}
                disabled={state.kind !== "ready"}
                aria-disabled={creating.pending || undefined}
                onClick={(event) =>
                  void manuscript.createScene(undefined, event.currentTarget)
                }
              >
                <FilePlus2 size={17} />
                New scene
              </button>
              <ArticleCreateActions />
            </>
          )}
        </div>
        <ArticleCreationProblem />
        {writable && (
          <div className="home-ways">
            <button type="button" onClick={() => void newTopic()}>
              <MessagesSquare size={17} />
              Discussions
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
      </header>
      <ManuscriptTotal />
      <PendingDocumentWork writing={recent?.writing ?? []} />
      <SavedStoryReviews />
      {readProblem && (
        <p className="notice notice-error" role="alert">
          {readProblem} Recent writing is unavailable until ownership can be
          read.{" "}
          <button
            type="button"
            className="button"
            onClick={() => void bible.refresh()}
          >
            Try again
          </button>
        </p>
      )}
      {state.kind === "error" && state.message !== readProblem && (
        <p className="save-problem" role="alert">
          {state.message}{" "}
          <button
            type="button"
            className="button"
            onClick={() => void manuscript.refresh()}
          >
            Try again
          </button>
        </p>
      )}
      {unfinishedManuscript.size > 0 && (
        <section
          className="home-unfinished"
          aria-label="Unfinished manuscript edits"
        >
          <h2>Unfinished manuscript edits</h2>
          {[...unfinishedManuscript].map(([tab, name]) => (
            <p key={tab}>
              <Link {...tabRoute(tab)}>{name}</Link>
            </p>
          ))}
        </section>
      )}
      {unfinishedArticles.size > 0 && (
        <section
          className="home-unfinished"
          aria-label="Unfinished article edits"
        >
          <h2>Unfinished article edits</h2>
          {[...unfinishedArticles].map(([at, name]) => (
            <p key={at}>
              <Link to="/world" search={{ at }}>
                {name}
              </Link>
            </p>
          ))}
        </section>
      )}
      <div className="home-body">
        <section className="home-about" aria-label="About this world">
          <h2>About this world</h2>
          {story ? (
            <>
              {HOME_FIELDS.slice(0, 2).map(([key, label, placeholder]) => (
                <HomeFieldEditor
                  key={key}
                  field={key}
                  label={label}
                  placeholder={placeholder}
                  value={homeValue(story, key)}
                />
              ))}
              <details className="home-craft">
                <summary>
                  Craft defaults <span>Genre, style, voice & era</span>
                </summary>
                <p className="home-caption">
                  Notes for the writing. Each field saves independently.
                </p>
                <div className="home-fields">
                  {HOME_FIELDS.slice(2).map(([key, label, placeholder]) => (
                    <HomeFieldEditor
                      key={key}
                      field={key}
                      label={label}
                      placeholder={placeholder}
                      value={homeValue(story, key)}
                    />
                  ))}
                </div>
              </details>
            </>
          ) : (
            <p className="home-caption">
              {reading.kind === "loading"
                ? "Reading this world…"
                : "World notes are unavailable. Try reading again above."}
            </p>
          )}
        </section>
        <aside className="home-return" aria-label="Return to your work">
          <section>
            <h2>Close at hand</h2>
            <Link className="home-scratchpad" to="/scratchpad">
              <FileText size={18} />
              <span>
                World Scratchpad
                <small>A place for thoughts before they find a home.</small>
              </span>
              <ArrowUpRight size={16} />
            </Link>
          </section>
          <section aria-label="Recent writing">
            <h2>Recent writing</h2>
            {recent ? (
              recent.writing.length ? (
                <ul className="home-list">
                  {recent.writing.slice(0, 5).map((w) => (
                    <li key={w.id}>
                      {w.article ? (
                        <Link
                          to="/world"
                          search={{ at: `${w.article.kind}:${w.article.id}` }}
                        >
                          <span>{w.title}</span>
                          <small>{w.kind}</small>
                        </Link>
                      ) : (
                        <Link
                          to="/doc/$documentId"
                          params={{ documentId: w.id }}
                        >
                          <span>{w.title}</span>
                          <small>{w.kind}</small>
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="home-caption">
                  {story?.scenes.length
                    ? "Your scenes are planned. Start writing from the manuscript."
                    : "Your writing will find its way here."}
                </p>
              )
            ) : (
              <p className="home-caption">
                Recent writing is unavailable while the world is being read.
              </p>
            )}
          </section>
          {unfinished.size > 0 && (
            <section aria-label="Unfinished folder edits">
              <h2>Unfinished folder edits</h2>
              <ul className="home-list">
                {[...unfinished].map(([id, name]) => (
                  <li key={id}>
                    <Link to="/folder" search={{ id }}>
                      <span>{name}</span>
                      <small>Review edits</small>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {story && story.folders.length > 0 && readProblem === null && (
            <section aria-label="Wiki folders">
              <h2>Wiki folders</h2>
              <ul className="home-list">
                {wikiTree(story).folders.map(({ folder }) => (
                  <li key={folder.id}>
                    <Link to="/folder" search={{ id: folder.id }}>
                      <span>{folder.name}</span>
                      <small>Folder</small>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section aria-label="World Wiki entries">
            <h2>From the Wiki</h2>
            {recent ? (
              recent.articles.length ? (
                <ul className="home-list">
                  {recent.articles.slice(0, 5).map((a) => (
                    <li key={`${a.kind}:${a.record.id}`}>
                      <Link
                        to="/world"
                        search={{ at: `${a.kind}:${a.record.id}` }}
                      >
                        <span>{a.record.name}</span>
                        <small>
                          {a.kind === "object"
                            ? "object"
                            : a.record.kind.replaceAll("_", " ")}
                        </small>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="home-caption">
                  People, places and the things that matter. Add an article to
                  begin.
                </p>
              )
            ) : (
              <p className="home-caption">
                Wiki entries are unavailable while the world is being read.
              </p>
            )}
          </section>
        </aside>
      </div>
    </article>
  );
}

function HomeFieldEditor({
  field,
  ...props
}: {
  field: HomeField;
  label: string;
  value: string;
  placeholder?: string;
  title?: boolean;
}) {
  const { home, workspace } = useServices();
  return (
    <PageFieldEditor
      {...props}
      draft={home.field(field)}
      readOnly={workspace.readOnly}
      save={() => home.save(field)}
      rows={
        field === "summary" || field === "premise" || field === "eraNotes"
          ? 3
          : 2
      }
    />
  );
}

function PendingDocumentWork({
  writing,
}: {
  writing: readonly RecentWriting[];
}) {
  const { documentWork, workspace } = useServices();
  const entries = useStore(documentWork.all);
  const navigate = useNavigate();
  if (!entries.length || workspace.readOnly) return null;
  return (
    <section aria-label="Pending document work">
      <h2>Unfinished writing</h2>
      {entries.map((entry) => (
        <article key={`${entry.documentId}:${entry.tool}`}>
          <p>
            {writing.find((d) => d.id === entry.documentId)?.title ||
              "Source document"}{" "}
            · {entry.title}
          </p>
          {entry.availability.get() === "available" ? (
            <button
              type="button"
              className="button"
              onClick={() => {
                documentWork.open(entry.documentId, entry.tool);
                const source = writing.find((w) => w.id === entry.documentId);
                void navigate(
                  source?.article
                    ? {
                        to: "/world",
                        search: {
                          at: `${source.article.kind}:${source.article.id}`,
                        },
                      }
                    : {
                        to: "/doc/$documentId",
                        params: { documentId: entry.documentId },
                      },
                );
              }}
            >
              Return to {entry.title}
              {entry.busy() ? " · Running" : ""}
            </button>
          ) : (
            <p>
              {entry.availability.get() === "trash"
                ? "Restore the source from Trash to recover this work. After restoration, copy or discard it and make a fresh request."
                : "The source is unavailable. Discard this orphaned work."}
            </p>
          )}
          <button
            type="button"
            className="button"
            disabled={entry.busy()}
            onClick={() => entry.discard()}
          >
            Discard {entry.title}
          </button>
        </article>
      ))}
    </section>
  );
}

/** A failed/incomplete read cannot masquerade as a current manuscript total. */
function ManuscriptTotal() {
  const { writing, workspace } = useServices();
  const state = useStore(writing.state);
  const label = workspace.readOnly ? "Saved manuscript" : "Current manuscript";
  const [busy, setBusy] = useState<"refresh" | "retry" | null>(null);
  const [retryOffered, setRetryOffered] = useState(false);
  const running = useRef(false);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (state.kind === "ready" && state.status === "failed") {
      setRetryOffered(true);
    } else if (
      busy === null &&
      state.kind === "ready" &&
      state.status !== "failed" &&
      retryOffered &&
      ![...workspace.loaded.get()].some(
        (id) => workspace.session(id)?.status.get().kind === "saving",
      )
    ) {
      // Recovery can come from autosave, another pane or a later refresh.
      // Keep the button mounted until focus can be handed to its local action.
      if (document.activeElement === retryButton.current)
        refreshButton.current?.focus();
      setRetryOffered(false);
    }
  }, [state, busy, retryOffered, workspace]);
  const run = async (action: "refresh" | "retry") => {
    if (running.current || state.kind === "loading") return;
    running.current = true;
    setBusy(action);
    try {
      if (action === "retry") {
        setRetryOffered(true);
        await workspace.flushAll();
      }
      await writing.refresh();
    } finally {
      running.current = false;
      setBusy(null);
    }
  };
  return (
    <section className="home-manuscript" aria-label={label}>
      <h2>{label}</h2>
      {state.kind === "loading" ? (
        <output>Reading manuscript…</output>
      ) : state.kind === "error" ? (
        <p role="alert">{state.message}</p>
      ) : (
        <>
          <p className="home-word-total">
            {state.manuscriptComplete
              ? `${state.approximate ? "Approximately " : ""}${state.words.toLocaleString()} ${state.words === 1 ? "word" : "words"}`
              : "Manuscript total incomplete"}
          </p>
          {!state.manuscriptComplete && (
            <>
              <p>
                Some scene writing could not be included. Refresh to read it
                again.
              </p>
              <ul>
                {state.scenes
                  .filter((scene) => scene.incomplete)
                  .map(
                    ({ page, projection }) =>
                      page.kind === "scene" && (
                        <li key={page.id}>
                          {page.title || "Untitled scene"} (position{" "}
                          {page.index + 1} in reading order):{" "}
                          {page.body.kind === "problem"
                            ? page.body.problem.reason === "missing"
                              ? "Saved writing is missing."
                              : page.body.problem.reason === "invalid_content"
                                ? "Saved writing could not be read."
                                : "Ownership could not be confirmed."
                            : projection?.complete === false
                              ? workspace.readOnly
                                ? "Unfinished generation. Ask the writer to reopen and save it, then refresh."
                                : "Unfinished generation. Reopen and save it, then refresh."
                              : "Writing could not be read."}
                        </li>
                      ),
                  )}
              </ul>
            </>
          )}
          {state.status !== "saved" && (
            <output>
              {state.status === "failed"
                ? "Some writing could not be saved. This view includes unsaved edits. Retry its save before leaving."
                : "Includes unsaved writing."}
            </output>
          )}
          {state.status === "failed" && (
            <ul>
              {state.pages
                .filter((p) => p.status === "failed")
                .map(({ page }) => (
                  <li
                    key={
                      page.kind === "article"
                        ? `${page.ref.kind}:${page.ref.id}`
                        : `${page.kind}:${page.id}`
                    }
                  >
                    {page.kind === "article"
                      ? page.ref.title || "Untitled article"
                      : page.title || "Untitled page"}
                  </li>
                ))}
            </ul>
          )}
        </>
      )}
      <div className="home-manuscript-actions">
        {!workspace.readOnly &&
          ((state.kind === "ready" && state.status === "failed") ||
            retryOffered) && (
            <button
              key="retry"
              ref={retryButton}
              type="button"
              className="button"
              aria-disabled={busy !== null || state.kind === "loading"}
              onClick={() => void run("retry")}
            >
              Retry saves
            </button>
          )}
        <button
          key="refresh"
          ref={refreshButton}
          type="button"
          className="button"
          aria-disabled={busy !== null || state.kind === "loading"}
          onClick={() => void run("refresh")}
        >
          Refresh
        </button>
      </div>
    </section>
  );
}
