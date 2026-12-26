import { Link, useNavigate } from "@tanstack/react-router";
import { Feather, Settings2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { sceneOfDocument } from "~/story/scenes";
import type { Story } from "~/story/story";
import { activeStory } from "~/story/trash";
import { ArticleCreationProblem } from "./article-create";
import { homeRecents, type RecentWriting } from "./home-recents";
import { useServices, useStore } from "./hooks";
import { InlineRename } from "./inline-rename";
import type { SceneRow } from "./manuscript";
import { ManuscriptCount } from "./manuscript-count";
import { useManuscriptDownload } from "./manuscript-download";
import { MenuButton, menuItems } from "./menu";
import { peopleTab, SharedMotivations } from "./motivations";
import { ObjectRow } from "./object-row";
import { objectOfKey } from "./objects";
import { PageFieldEditor } from "./page-field-editor";
import { type Rename, worldOfKey } from "./renames";
import { WaitingReviews } from "./story-review";
import { StorySheet } from "./story-sheet";
import { folderTab, OVERVIEW_TAB, tabRoute, worldTab } from "./tab-routes";
import { TabIcon } from "./view-icons";
import { when } from "./when";
import { ARTICLE_KINDS } from "./wiki-model";
import { HOME_FIELDS, type HomeField, homeValue } from "./world-home";
import { describeWorldError } from "./world-management";

/** The world's front page: where the writing was left, and what it is about. */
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
    articleDrafts,
    records,
    forms,
  } = useServices();
  const name = useStore(home.name) ?? "Untitled world";
  const profile = useStore(generation.profile);
  const unfinishedManuscript = useStore(manuscriptPages.pendingNames);
  const unfinishedFolders = useStore(folders.pendingNames);
  const unfinishedArticles = useStore(articles.pendingNames);
  const unfinishedRecords = useStore(records.pending);
  const unfinishedForms = [...useStore(forms.all)].filter(
    ([, { dirty }]) => dirty,
  );
  const reading = useStore(bible.state);
  const readProblem = useStore(bible.error);
  const state = useStore(manuscript.state);
  const creating = useStore(manuscript.creation);
  const creatingArticle = useStore(articles.creation);
  const documents = useStore(workspace.documents);
  const links = useStore(articleDrafts.links);
  const navigate = useNavigate();
  const download = useManuscriptDownload();
  const story = reading.kind === "ready" ? reading.story : null;
  const recent =
    story && readProblem === null
      ? homeRecents(story, documents, links, manuscript.storedProseId).writing
      : [];
  const resume = recent.find((w) => w.kind === "Scene");
  const others = recent.filter((w) => w !== resume).slice(0, 6);
  const scenes = state.kind === "ready" ? state.view.scenes : null;
  const writable = !workspace.readOnly;
  const empty = story !== null && readProblem === null && recent.length === 0;
  const problem =
    readProblem ?? (state.kind === "error" ? state.message : null);
  return (
    <article className="home" aria-label="World home">
      <div className="home-sky" aria-hidden="true" />
      <div className="page-sheet">
        <header className="page-head home-head">
          {home.canRename ? (
            <HomeFieldEditor
              field="name"
              label="World name"
              value={name}
              title
            />
          ) : (
            <h1 className="page-title home-title">{name}</h1>
          )}
          <MenuButton
            label="World actions"
            items={() =>
              menuItems(
                download.item,
                writable && {
                  label: profile ? "Model settings" : "Set up a model",
                  icon: Settings2,
                  run: () =>
                    void navigate({
                      to: "/settings",
                      search: { section: profile ? "writing" : "models" },
                    }),
                },
              )
            }
          />
          {!(empty && story.scenes.length === 0) && (
            <div className="page-meta">
              <ManuscriptCount scope={{ kind: "world" }} />
            </div>
          )}
        </header>
        {download.node}
        {story && <HomeLede story={story} />}
        {resume && (
          <div className="home-next">
            <Link
              className="button button-primary"
              to="/doc/$documentId"
              params={{ documentId: resume.id }}
            >
              <Feather size={16} aria-hidden="true" />
              <span>Continue {resume.title}</span>
            </Link>
            <p className="home-state">
              {[placeOf(scenes?.get(resume.id)), when(resume.updatedAt)]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
        )}
        {!resume && writable && (
          <div className="home-first">
            {empty && (
              <p>
                {story.scenes.length > 0
                  ? "Your scenes are planned. Open one to write it, or start another."
                  : "Nothing is written yet. Begin with a scene, or with someone who will be in it."}
              </p>
            )}
            <div className="actions">
              <button
                type="button"
                className="button button-primary"
                disabled={state.kind !== "ready"}
                aria-disabled={creating.pending || undefined}
                onClick={(event) =>
                  void manuscript.createScene(undefined, event.currentTarget)
                }
              >
                <Feather size={16} aria-hidden="true" />
                New scene
              </button>
              <button
                type="button"
                className="button"
                disabled={story === null}
                aria-disabled={creatingArticle.pending || undefined}
                onClick={() => {
                  if (!creatingArticle.pending) void articles.create();
                }}
              >
                New article
              </button>
            </div>
          </div>
        )}
        <ArticleCreationProblem />
        {problem && (
          <p className="save-problem" role="alert">
            {problem} {readProblem && "Recent writing is hidden until it can. "}
            <button
              type="button"
              className="text-action"
              onClick={() =>
                void (readProblem ? bible.refresh() : manuscript.refresh())
              }
            >
              Try again
            </button>
          </p>
        )}
        <Unfinished
          writing={recent}
          edits={[
            ...[...unfinishedManuscript].map(([tab, name]) => ({
              tab,
              name,
            })),
            ...[...unfinishedArticles].map(([at, name]) => ({
              tab: worldTab(at),
              name,
            })),
            ...[...unfinishedFolders].map(([id, name]) => ({
              tab: folderTab(id),
              name,
            })),
            ...[...unfinishedRecords].map(([key, { tab, name }]) => ({
              key,
              tab,
              name,
            })),
            ...unfinishedForms.map(([key, { tab, name, text }]) => ({
              key,
              tab: tab ?? OVERVIEW_TAB,
              name,
              text,
              discard: () => forms.drop(key),
            })),
          ]}
        />
        {others.length > 0 && (
          <section aria-label="Recent writing">
            <h2 className="section-title">Recent writing</h2>
            <ul className="rows">
              {others.map((w) => (
                <li key={w.id}>
                  <RecentRow
                    writing={w}
                    story={story}
                    scene={scenes?.get(w.id)}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}
        <WaitingReviews />
        {/* The People folder has them, unless the world has none. */}
        {story && peopleTab(story) === OVERVIEW_TAB && (
          <StorySheet story={activeStory(story)} sheet={OVERVIEW_TAB}>
            <SharedMotivations />
          </StorySheet>
        )}
        {story && <HomeDetails story={story} />}
        {writable && !profile && (
          <p className="home-model">
            Demiurge can draft and discuss with you.{" "}
            <button
              type="button"
              className="text-action"
              onClick={() =>
                void navigate({
                  to: "/settings",
                  search: { section: "models" },
                })
              }
            >
              Set up a model
            </button>
          </p>
        )}
      </div>
    </article>
  );
}

/** "Book One, Chapter IV": where a scene stands, without repeating itself. */
const placeOf = (scene: SceneRow | undefined) =>
  scene
    ? [scene.bookTitle, scene.chapterTitle].filter(Boolean).join(", ") ||
      `Scene ${scene.position}`
    : "";

function RecentRow({
  writing,
  story,
  scene,
}: {
  writing: RecentWriting;
  story: Story | null;
  scene: SceneRow | undefined;
}) {
  const { article } = writing;
  const owner = story ? sceneOfDocument(story, writing.id) : undefined;
  const tab = article ? worldTab(`${article.kind}:${article.id}`) : writing.id;
  return (
    <ObjectRow
      tab={tab}
      target={
        article
          ? { kind: "article", ref: article }
          : owner
            ? { kind: "scene", id: owner.id }
            : undefined
      }
      name={writing.title || "Untitled"}
      lead={<TabIcon tab={tab} />}
      detail={
        <>
          <span className="recent-place">
            {article && story
              ? kindOf(story, article)
              : placeOf(scene) || writing.kind}
          </span>
          <time dateTime={new Date(writing.updatedAt).toISOString()}>
            {when(writing.updatedAt)}
          </time>
        </>
      }
    />
  );
}

function kindOf(story: Story, ref: NonNullable<RecentWriting["article"]>) {
  const kind =
    ref.kind === "object"
      ? "object"
      : (ref.kind === "actor" ? story.actors : story.entities).find(
          (r) => r.id === ref.id,
        )?.kind;
  return ARTICLE_KINDS.find((k) => k.kind === kind)?.label ?? "Article";
}

/** The one line under the name: the summary, or the premise where only that
 * is written. The other waits in Details, and neither moves while typed in. */
const ledeOf = (story: Story): "summary" | "premise" =>
  !homeValue(story, "summary") && homeValue(story, "premise")
    ? "premise"
    : "summary";

function HomeLede({ story }: { story: Story }) {
  const [key] = useState(() => ledeOf(story));
  return <WorldField field={key} story={story} />;
}

const SUGGESTED: Partial<Record<HomeField, readonly string[]>> = {
  tense: ["Past", "Present"],
  pov: ["First person", "Close third", "Omniscient"],
};

function HomeDetails({ story }: { story: Story }) {
  const { workspace } = useServices();
  const [lede] = useState(() => ledeOf(story));
  const keys = HOME_FIELDS.map(([key]) => key).filter((key) => key !== lede);
  const [open] = useState(() => keys.some((key) => homeValue(story, key)));
  if (workspace.readOnly && !keys.some((key) => homeValue(story, key)))
    return null;
  return (
    <details className="page-details" open={open}>
      <summary>Details</summary>
      <div className="properties">
        {keys.map((key) => (
          <WorldField key={key} field={key} story={story} property />
        ))}
      </div>
    </details>
  );
}

function WorldField({
  field,
  story,
  property = false,
}: {
  field: Exclude<HomeField, "name">;
  story: Story;
  property?: boolean;
}) {
  const [, label = "", placeholder = ""] =
    HOME_FIELDS.find(([key]) => key === field) ?? [];
  return (
    <HomeFieldEditor
      field={field}
      label={label}
      placeholder={placeholder}
      value={homeValue(story, field)}
      property={property}
      {...(property && SUGGESTED[field]
        ? { suggestions: SUGGESTED[field] }
        : {})}
    />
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
  property?: boolean;
  suggestions?: readonly string[];
}) {
  const { home, workspace } = useServices();
  return (
    <PageFieldEditor
      {...props}
      display
      draft={home.field(field)}
      readOnly={workspace.readOnly}
      save={() => home.save(field)}
    />
  );
}

/** A name typed somewhere and not saved, finished or let go of here. */
function UnfinishedName({ id, rename }: { id: string; rename: Rename }) {
  const { objects, worlds } = useServices();
  const { to, from, problem } = useStore(rename.state);
  const [editing, setEditing] = useState(false);
  const target = objectOfKey(id);
  const save = async (text: string): Promise<string | null> => {
    if (target) return objects.saveName(target, text, () => true);
    const world = worldOfKey(id);
    if (world === null || !worlds) return "This can’t be renamed here.";
    const saved = await worlds.rename(world, text);
    return saved.isErr() ? describeWorldError(saved.error) : null;
  };
  const old = target ? objects.name(target) : (from ?? "a world");
  return editing ? (
    <InlineRename
      name={from ?? ""}
      label={`Name of ${old}`}
      rename={rename}
      onSave={save}
      onClose={() => setEditing(false)}
    />
  ) : (
    <>
      <span className="unfinished-name">
        “{to}”, a new name for {old}
        {problem && <p>{problem}</p>}
      </span>
      <button
        type="button"
        className="text-action"
        onClick={() => setEditing(true)}
      >
        Finish
      </button>
      <button type="button" className="text-action" onClick={rename.discard}>
        Discard
      </button>
    </>
  );
}

/** Everything begun and not yet saved or decided, wherever it was left. */
function Unfinished({
  writing,
  edits,
}: {
  writing: readonly RecentWriting[];
  edits: readonly {
    /** Tells apart two edits on one page. */
    readonly key?: string;
    readonly tab: string;
    readonly name: string;
    /** What a form holds, and the way to let it go: its record may have. */
    readonly text?: string;
    readonly discard?: () => void;
  }[];
}) {
  const { documentWork, objects, workspace } = useServices();
  useStore(objects.renames.changed);
  const names = objects.renames.pending();
  const all = useStore(documentWork.all);
  const work = workspace.readOnly ? [] : all;
  const navigate = useNavigate();
  if (work.length + edits.length + names.length === 0) return null;
  const row = (key: string, name: ReactNode, rest?: ReactNode) => (
    <li key={key} className="row unfinished-row">
      <span className="unfinished-name">{name}</span>
      {rest}
    </li>
  );
  return (
    <section aria-label="Unfinished">
      <h2 className="section-title">Unfinished</h2>
      <ul className="rows">
        {names.map(({ key, rename }) => (
          <li key={key} className="row unfinished-row">
            <UnfinishedName id={key} rename={rename} />
          </li>
        ))}
        {edits.map(({ key, tab, name, text, discard }) =>
          row(
            key ?? tab,
            <>
              <Link {...tabRoute(tab)}>{name}</Link>
              {text && <p>{text}</p>}
            </>,
            discard ? (
              <button
                type="button"
                className="button button-ghost button-small"
                aria-label={`Discard ${name}`}
                onClick={discard}
              >
                Discard
              </button>
            ) : (
              <span className="object-detail">Unsaved edits</span>
            ),
          ),
        )}
        {work.map((entry) => {
          const source = writing.find((w) => w.id === entry.documentId);
          const availability = entry.availability.get();
          return row(
            `${entry.documentId}:${entry.tool}`,
            <>
              {source?.title || "Source document"} · {entry.title}
              {availability !== "available" && (
                <p>
                  {availability === "trash"
                    ? "Its source is in Trash. Restore that to get this back."
                    : "Its source is gone."}
                </p>
              )}
            </>,
            <span className="actions">
              {availability === "available" && (
                <button
                  type="button"
                  className="button button-small"
                  aria-label={`Return to ${entry.title}${entry.busy() ? ", running" : ""}`}
                  onClick={() => {
                    documentWork.resume(entry);
                    void navigate(
                      tabRoute(
                        source?.article
                          ? worldTab(
                              `${source.article.kind}:${source.article.id}`,
                            )
                          : entry.documentId,
                      ),
                    );
                  }}
                >
                  {entry.busy() ? "Running…" : "Return"}
                </button>
              )}
              <button
                type="button"
                className="button button-ghost button-small"
                aria-label={`Discard ${entry.title}`}
                disabled={entry.busy()}
                onClick={() => entry.discard()}
              >
                Discard
              </button>
            </span>,
          );
        })}
      </ul>
    </section>
  );
}
