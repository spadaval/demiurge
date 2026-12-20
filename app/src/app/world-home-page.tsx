import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowUpRight,
  BookOpen,
  Feather,
  FilePlus2,
  FileText,
  MessagesSquare,
  SlidersHorizontal,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { CommandError } from "~/workspace/workspace";
import { describeCommandError } from "./environment";
import { homeRecents } from "./home-recents";
import { useServices, useStore } from "./hooks";
import { useNewScene } from "./rail";
import { useNewTopic } from "./topics";
import { HOME_FIELDS, type HomeField, homeValue } from "./world-home";

export function HomePage() {
  const {
    home,
    bible,
    generation,
    manuscript,
    workspace,
    sidebar,
    models,
    articleDrafts,
  } = useServices();
  const name = useStore(home.name) ?? "Untitled world";
  const profile = useStore(generation.profile);
  const reading = useStore(bible.state);
  const readProblem = useStore(bible.error);
  const state = useStore(manuscript.state);
  const documents = useStore(workspace.documents);
  const links = useStore(articleDrafts.links);
  const navigate = useNavigate();
  const [problem, setProblem] = useState<CommandError | null>(null);
  const newScene = useNewScene(setProblem);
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
  label,
  value,
  placeholder,
  title = false,
}: {
  field: HomeField;
  label: string;
  value: string;
  placeholder?: string;
  title?: boolean;
}) {
  const { home, workspace } = useServices();
  const draft = home.field(field);
  const state = useStore(draft.state);
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    // A recovered craft draft must not return inside a closed disclosure.
    if (state.dirty || state.problem) {
      const details = form.current?.closest("details");
      if (details) details.open = true;
    }
  }, [state.dirty, state.problem]);
  const text = state.text ?? value;
  const input = {
    id,
    value: text,
    readOnly: workspace.readOnly,
    placeholder,
    "aria-describedby": state.problem ? `${id}-problem` : undefined,
    onChange: (
      event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => draft.type(event.target.value),
  };
  return (
    <form
      ref={form}
      className={`home-field${title ? " home-name" : ""}`}
      onSubmit={(event) => {
        event.preventDefault();
        // Save actions disappear when clean. Keep keyboard focus on the
        // field, including while a held save still permits more typing.
        event.currentTarget
          .querySelector<HTMLElement>("input, textarea")
          ?.focus();
        void home.save(field);
      }}
    >
      <label className={title ? "visually-hidden" : undefined} htmlFor={id}>
        {label}
      </label>
      {title ? (
        <h1 className="home-title">
          <input {...input} aria-label={label} />
        </h1>
      ) : (
        <textarea
          {...input}
          rows={
            field === "summary" || field === "premise" || field === "eraNotes"
              ? 3
              : 2
          }
        />
      )}
      {(state.dirty || state.saving) && (
        <div className="home-field-actions">
          <button
            type="submit"
            className="button"
            disabled={state.saving || (title && !text.trim())}
          >
            {state.saving ? "Saving…" : `Save ${label.toLowerCase()}`}
          </button>
          <button
            type="button"
            className="button"
            disabled={state.saving}
            onClick={() => {
              form.current
                ?.querySelector<HTMLElement>("input, textarea")
                ?.focus();
              draft.discard();
            }}
          >
            Discard {label.toLowerCase()}
          </button>
        </div>
      )}
      {state.problem && (
        <p id={`${id}-problem`} className="save-problem" role="alert">
          Not saved. {state.problem} Your input is kept here; save again or
          discard it.
        </p>
      )}
    </form>
  );
}
