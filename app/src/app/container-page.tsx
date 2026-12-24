import { Link, useNavigate } from "@tanstack/react-router";
import { Feather } from "lucide-react";
import { useMemo, useState } from "react";
import { activeStory } from "~/story/trash";
import { useServices, useStore } from "./hooks";
import type { ManuscriptEntry, SceneRow } from "./manuscript";
import { ManuscriptCount } from "./manuscript-count";
import { useManuscriptDownload } from "./manuscript-download";
import {
  BOOK_FIELDS,
  CONTAINER_FIELDS,
  type ContainerField,
  containerValue,
} from "./manuscript-pages";
import { MenuButton } from "./menu";
import { useNewItems, useObjectMenu } from "./object-menus";
import { AddRow, ObjectRow } from "./object-row";
import type { PageField } from "./page-field";
import { PageFieldEditor } from "./page-field-editor";
import {
  type ContainerKind,
  containerTab,
  tabRoute,
  worldTab,
} from "./tab-routes";

/** What each field asks for, and what it offers while typed in. */
const PROMPTS: Partial<
  Record<
    ContainerField,
    { readonly ask: string; readonly suggest?: readonly string[] }
  >
> = {
  synopsis: { ask: "Add a synopsis" },
  status: {
    ask: "No status",
    suggest: ["Planned", "Drafting", "Revising", "Done"],
  },
  wordTarget: { ask: "No target" },
  notes: { ask: "Add notes" },
  summary: { ask: "Add a summary" },
  genre: { ask: "Not set" },
  style: { ask: "Not set" },
  tense: { ask: "Not set", suggest: ["Past", "Present"] },
  pov: {
    ask: "Not set",
    suggest: ["First person", "Close third", "Omniscient"],
  },
  eraNotes: { ask: "Not set" },
};
/** Short settings first, then the ones that grow. */
const BOOK_DETAILS: readonly ContainerField[] = [
  "status",
  "wordTarget",
  "pov",
  "tense",
  "genre",
  "style",
  "eraNotes",
  "summary",
  "notes",
];
const CHAPTER_DETAILS: readonly ContainerField[] = [
  "status",
  "wordTarget",
  "notes",
];
const LABELS = new Map<ContainerField, string>([
  ...CONTAINER_FIELDS,
  ...BOOK_FIELDS,
]);

export function ContainerPage({
  kind,
  id,
}: {
  kind: ContainerKind;
  id: string;
}) {
  const { bible, manuscript, manuscriptPages, workspace } = useServices();
  const state = useStore(bible.state);
  const manuscriptState = useStore(manuscript.state);
  const readProblem = useStore(bible.error);
  const pending = useStore(manuscriptPages.pendingNames);
  const menuOf = useObjectMenu();
  const newItems = useNewItems();
  const download = useManuscriptDownload();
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
  const problem =
    readProblem ||
    (manuscriptState.kind === "error" ? manuscriptState.message : null);
  const retry = problem && (
    <p className="save-problem" role="alert">
      {problem} The contents can’t be shown until the manuscript is read.{" "}
      <button
        type="button"
        className="text-action"
        onClick={() => void manuscript.refresh()}
      >
        Try again
      </button>
    </p>
  );
  if (!record || !story)
    return (
      <article
        className="page-sheet collection-page"
        aria-label={`${kind} unavailable`}
        aria-busy={state.kind === "loading"}
      >
        <header className="page-head">
          <h1 className="page-title">
            {state.kind === "loading" ? "" : `This ${kind} is unavailable.`}
          </h1>
        </header>
        {retry}
        {pending.has(containerTab(kind, id)) && (
          <div className="page-kept">
            <p>Copy any unfinished text you want to keep, then discard it.</p>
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
          </div>
        )}
        {state.kind !== "loading" && (
          <Link to="/overview" className="ref">
            World home
          </Link>
        )}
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
  const chapters = entries.filter((e) => "kind" in e).length;
  const name = record.title || `Untitled ${kind}`;
  const homeless = parentId !== undefined && !parent;
  const actions = () =>
    menuOf(
      { kind, id },
      { at: "page", more: kind === "book" ? [download.item] : [] },
    );
  const field = (key: ContainerField) => (
    <PageFieldEditor
      key={key}
      draft={manuscriptPages.field(kind, id, key)}
      label={LABELS.get(key) ?? key}
      value={containerValue(record, key)}
      readOnly={workspace.readOnly}
      save={() => manuscriptPages.save(kind, id, key)}
      placeholder={PROMPTS[key]?.ask ?? ""}
      property={key !== "synopsis"}
      numeric={key === "wordTarget"}
      {...(PROMPTS[key]?.suggest ? { suggestions: PROMPTS[key].suggest } : {})}
    />
  );
  return (
    <article
      className="page-sheet collection-page manuscript-page"
      aria-label={`${kind === "book" ? "Book" : "Chapter"} page`}
    >
      <header className="page-head">
        <PageFieldEditor
          draft={manuscriptPages.field(kind, id, "title")}
          label={`${kind === "book" ? "Book" : "Chapter"} title`}
          value={record.title}
          readOnly={workspace.readOnly}
          save={() => manuscriptPages.save(kind, id, "title")}
          placeholder={`Untitled ${kind}`}
          title
        />
        {actions().length > 0 && (
          <MenuButton label={`Actions for ${name}`} items={actions} />
        )}
        <div className="page-meta">
          {parent && (
            <nav aria-label="Manuscript path">
              <Link to="/book" search={{ id: parent.id }}>
                {parent.title || "Untitled book"}
              </Link>{" "}
              ·{" "}
            </nav>
          )}
          <ManuscriptCount
            key={`${kind}:${id}`}
            scope={{ kind, id }}
            target={record.wordTarget}
          />
          {chapters > 0 && (
            <span>
              {" "}
              · {chapters} {chapters === 1 ? "chapter" : "chapters"}
            </span>
          )}
        </div>
      </header>
      {download.node}
      {homeless && (
        <p className="page-note">
          This chapter’s book is missing. Move the chapter to another book to
          add scenes to it.
        </p>
      )}
      {field("synopsis")}
      {retry || (
        <section aria-label={`${kind} contents`}>
          <h2 className="section-title">
            {kind === "book" ? "Contents" : "Scenes"}
          </h2>
          {view?.ungrouped && (
            <p className="page-note">
              Book and chapter assignments conflict, so scenes are listed in
              reading order without their chapters. Move a scene to settle it.
            </p>
          )}
          {entries.length === 0 ? (
            <p className="empty">
              {kind === "book"
                ? "No chapters or scenes yet."
                : "No scenes yet."}
            </p>
          ) : (
            <Contents entries={entries} />
          )}
          {!homeless && (
            <AddRow
              place={name}
              text="New scene or chapter"
              items={() => newItems({ kind, id })}
            />
          )}
        </section>
      )}
      <Details
        key={`details:${kind}:${id}`}
        filled={(kind === "book" ? BOOK_DETAILS : CHAPTER_DETAILS).some(
          (key) => containerValue(record, key) !== "",
        )}
      >
        {(kind === "book" ? BOOK_DETAILS : CHAPTER_DETAILS).map(field)}
      </Details>
    </article>
  );
}

/** Open when there is something to see; folded, not hidden, when there isn't. */
function Details({
  filled,
  children,
}: {
  filled: boolean;
  children: React.ReactNode;
}) {
  const { workspace } = useServices();
  const [open] = useState(filled);
  if (workspace.readOnly && !filled) return null;
  return (
    <details className="page-details" open={open}>
      <summary>Details</summary>
      <div className="properties">{children}</div>
    </details>
  );
}

function UnavailableField({
  label,
  draft,
}: {
  label: string;
  draft: PageField;
}) {
  const state = useStore(draft.state);
  return state.text !== null ? (
    <label className="field">
      {label}
      <textarea readOnly value={state.text} />
    </label>
  ) : null;
}

function Contents({ entries }: { entries: readonly ManuscriptEntry[] }) {
  const { bible, writing } = useServices();
  const state = useStore(bible.state);
  const counting = useStore(writing.state);
  /** Words by scene, only where the count can be trusted. */
  const words = useMemo(
    () =>
      new Map(
        counting.kind === "ready"
          ? counting.scenes.flatMap((s) =>
              s.page.kind === "scene" && !s.incomplete
                ? [[s.page.id, s.projection?.count.words ?? 0] as const]
                : [],
            )
          : [],
      ),
    [counting],
  );
  const story = state.kind === "ready" ? state.story : null;
  const sceneRow = (scene: SceneRow) => (
    <li key={scene.id}>
      <SceneItem
        scene={scene}
        summary={story?.scenes.find((s) => s.id === scene.id)?.summary}
        words={words.get(scene.id)}
      />
    </li>
  );
  return (
    <ul className="rows contents">
      {entries.map((entry) => {
        if (!("kind" in entry)) return sceneRow(entry);
        const { scenes } = entry;
        return (
          <li key={`chapter:${entry.id}`}>
            <ObjectRow
              strong
              tab={containerTab("chapter", entry.id)}
              target={{ kind: "chapter", id: entry.id }}
              name={entry.title || "Untitled chapter"}
              note={story?.chapters.find((c) => c.id === entry.id)?.synopsis}
              detail={
                scenes.length === 0
                  ? "Empty"
                  : wordsText(
                      scenes.reduce(
                        (sum, s) => sum + (words.get(s.id) ?? 0),
                        0,
                      ),
                    )
              }
            />
            {scenes.length > 0 && (
              <ul className="rows">{scenes.map(sceneRow)}</ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** A bare number in a list could be a page or a chapter. */
const wordsText = (words: number | undefined) =>
  words === undefined
    ? undefined
    : `${words.toLocaleString()} ${words === 1 ? "word" : "words"}`;

function SceneItem({
  scene,
  summary,
  words,
}: {
  scene: SceneRow;
  summary: string | undefined;
  words: number | undefined;
}) {
  const { manuscript, workspace } = useServices();
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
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
  const planned = !scene.documentId;
  const startable = planned && !workspace.readOnly;
  return (
    <ObjectRow
      tab={scene.documentId ?? worldTab(`scene:${scene.id}`)}
      target={{ kind: "scene", id: scene.id }}
      name={scene.title || "Untitled scene"}
      lead={<span className="scene-position">{scene.position}</span>}
      note={summary}
      detail={planned ? "Planned" : wordsText(words)}
      quiet={planned}
      problem={problem}
      items={
        startable
          ? [{ label: "Start writing", icon: Feather, run: () => void start() }]
          : []
      }
      action={
        startable ? (
          <button
            type="button"
            className="button button-small"
            disabled={pending}
            onClick={() => void start()}
          >
            {pending ? "Opening…" : "Start writing"}
          </button>
        ) : undefined
      }
    />
  );
}
