import {
  Link,
  useNavigate,
  useRouterState,
  useSearch,
} from "@tanstack/react-router";
import { type ReactNode, useEffect, useMemo } from "react";
import { storyContradictions } from "~/story/contradictions";
import { worldInbox } from "~/talk/inbox";
import type { CommandError } from "~/workspace/workspace";
import { useServices, useStore } from "./hooks";
import {
  INSPECTOR_VIEWS,
  type InspectorView,
  inspectorCounts,
  parseAt,
} from "./inspector-model";
import type { ManuscriptBook, SceneRow } from "./manuscript";
import { useDocumentName } from "./names";
import type { SidebarSectionId } from "./sidebar";
import { WikiTree } from "./wiki-tree";

/** Rows of the reading-order list, and of the chronology spark beside it. */
const ROW = 32;

/**
 * The sidebar (DESIGN.md, Sidebar): an IDE's file tree for the book, with
 * the Story and the World stacked, both visible at once, each folding from
 * its heading, and a quiet foot. `onCollapse` hides it: collapsed on a wide
 * screen, the drawer closed on a narrow one.
 */
export function Rail({
  active,
  onError,
  onCollapse,
}: {
  active: string | null;
  onError: (error: CommandError) => void;
  onCollapse: () => void;
}) {
  const { environment } = useServices();
  return (
    <nav className="rail" id="sidebar" aria-label="Story and world">
      <div className="rail-brand">
        <div className="rail-brand-text">
          <span className="wordmark">Demiurge</span>
          {environment.worldName && (
            <span className="world-name">{environment.worldName}</span>
          )}
        </div>
        <button
          type="button"
          className="sidebar-collapse"
          aria-label="Hide the sidebar"
          title="Hide the sidebar (⌘B)"
          aria-keyshortcuts="Meta+B Control+B"
          onClick={onCollapse}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <path
              d="M1.5 1.5h11v11h-11zM5 1.5v11"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.25"
            />
          </svg>
        </button>
      </div>
      <div className="sidebar-sections">
        <StorySection active={active} onError={onError} />
        <WorldSection />
      </div>
      <SidebarFoot />
    </nav>
  );
}

/**
 * One of the sidebar's two sections: its heading folds it (a button, so a
 * click, Enter or Space), and its body scrolls on its own. The heading's
 * actions unfold it, so what they open shows.
 */
function SidebarSection({
  id,
  title,
  actions,
  children,
}: {
  id: SidebarSectionId;
  title: string;
  actions: ReactNode;
  children: ReactNode;
}) {
  const { sidebar } = useServices();
  const open = !useStore(sidebar).folded.has(id);
  const bodyId = `sidebar-${id}`;
  return (
    <section
      className="sidebar-section"
      data-open={open}
      aria-labelledby={`${bodyId}-heading`}
    >
      <div className="rail-label sidebar-heading">
        <h2>
          <button
            type="button"
            id={`${bodyId}-heading`}
            className="sidebar-fold"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => sidebar.toggleSection(id)}
          >
            <Chevron />
            {title}
          </button>
        </h2>
        {actions && (
          <span
            className="sidebar-actions"
            onClickCapture={() => sidebar.unfold(id)}
          >
            {actions}
          </span>
        )}
      </div>
      {open && (
        <div className="sidebar-body" id={bodyId}>
          {children}
        </div>
      )}
    </section>
  );
}

export function Chevron() {
  return (
    <svg
      className="sidebar-chevron"
      width="10"
      height="10"
      viewBox="0 0 10 10"
      aria-hidden="true"
    >
      <path
        d="M3 2l3.5 3L3 8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
      />
    </svg>
  );
}

/**
 * The Story: the Manuscript in reading order with its chronology spark,
 * Drafts when there are any, then the four Story lenses.
 */
function StorySection({
  active,
  onError,
}: {
  active: string | null;
  onError: (error: CommandError) => void;
}) {
  const { manuscript, workspace } = useServices();
  const state = useStore(manuscript.state);
  const view = state.kind === "ready" ? state.view : null;
  const newScene = useNewScene(onError);
  return (
    <SidebarSection
      id="story"
      title="Story"
      actions={
        workspace.readOnly ? null : (
          <button
            type="button"
            className="rail-action"
            onClick={() => void newScene()}
            disabled={view === null}
          >
            + Scene
          </button>
        )
      }
    >
      {state.kind === "error" && (
        <p className="rail-empty" role="alert">
          {state.message}
        </p>
      )}
      {view?.books.map((book) => (
        <BookSection key={book.id} book={book} active={active} />
      ))}
      <Drafts active={active} />
      <Lenses ids={STORY_LENSES} label="Story lenses" />
    </SidebarSection>
  );
}

/** Makes a scene at the end of the manuscript and opens it. */
export function useNewScene(onError: (error: CommandError) => void) {
  const { manuscript } = useServices();
  const navigate = useNavigate();
  return async () => {
    const created = await manuscript.createScene();
    if (created.isErr()) return onError(created.error);
    await navigate({
      to: "/doc/$documentId",
      params: { documentId: created.value.documentId },
    });
  };
}

/** Documents that are no scene's prose and no Wiki article's. */
function Drafts({ active }: { active: string | null }) {
  const { manuscript, workspace, bible } = useServices();
  const state = useStore(manuscript.state);
  const documents = useStore(workspace.documents);
  const bibleState = useStore(bible.state);
  const story = bibleState.kind === "ready" ? bibleState.story : null;
  const articles = useMemo(
    () =>
      new Set(
        story === null
          ? []
          : [...story.actors, ...story.objects, ...story.entities].flatMap(
              (record) =>
                record.documentId === undefined ? [] : [record.documentId],
            ),
      ),
    [story],
  );
  const view = state.kind === "ready" ? state.view : null;
  const loose = documents.filter(
    (document) => !view?.scenes.has(document.id) && !articles.has(document.id),
  );
  if (loose.length === 0) return null;
  return (
    <div className="sidebar-group">
      <h3 className="sidebar-group-label" id="sidebar-drafts">
        Drafts
      </h3>
      <ul className="document-list">
        {loose.map((document) => (
          <li key={document.id}>
            <Link
              to="/doc/$documentId"
              params={{ documentId: document.id }}
              aria-current={document.id === active ? "page" : undefined}
            >
              {document.title}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The World: Cast & Drives, then the Wiki's folder tree. */
function WorldSection() {
  return (
    <WikiTree>
      {({ actions, body }) => (
        <SidebarSection id="world" title="World" actions={actions}>
          <Lenses ids={WORLD_LENSES} label="World lenses" />
          {body}
        </SidebarSection>
      )}
    </WikiTree>
  );
}

function BookSection({
  book,
  active,
}: {
  book: ManuscriptBook;
  active: string | null;
}) {
  const nameOf = useDocumentName();
  return (
    <div className="sidebar-group">
      {book.title !== null && (
        <h3 className="sidebar-group-label">{book.title}</h3>
      )}
      <div className="reading-order">
        <ol className="scene-list" aria-label="Scenes in reading order">
          {book.scenes.map((scene) => (
            <li key={scene.documentId}>
              <Link
                to="/doc/$documentId"
                params={{ documentId: scene.documentId }}
                aria-current={scene.documentId === active ? "page" : undefined}
                className="scene-row"
              >
                <span className="scene-position">{scene.position}</span>
                <span className="scene-title">
                  {nameOf(scene.documentId) ?? "Untitled"}
                </span>
                {scene.flashback && scene.time && (
                  <span className="scene-year">
                    <span className="visually-hidden">, flashback to </span>
                    {Math.floor(scene.time.start)}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ol>
        <ChronologySpark scenes={book.scenes} active={active} />
      </div>
      <SparkAxis scenes={book.scenes} />
    </div>
  );
}

function range(scenes: readonly SceneRow[]) {
  const placed = scenes.flatMap((scene) => (scene.time ? [scene.time] : []));
  if (placed.length === 0) return null;
  return {
    min: Math.min(...placed.map((time) => time.start)),
    max: Math.max(...placed.map((time) => time.start)),
  };
}

const SPARK_WIDTH = 64;
const SPARK_INSET = 6;

/**
 * Where each scene lies in world time, beside the scenes in reading order:
 * one row per scene, world time left to right. A flashback reads as a jump
 * to the left. Scenes the timeline doesn't place break the line.
 */
function ChronologySpark({
  scenes,
  active,
}: {
  scenes: readonly SceneRow[];
  active: string | null;
}) {
  const span = range(scenes);
  if (span === null) return null;
  const width = SPARK_WIDTH - SPARK_INSET * 2;
  const x = (start: number) =>
    span.max === span.min
      ? SPARK_WIDTH / 2
      : SPARK_INSET + ((start - span.min) / (span.max - span.min)) * width;
  const height = scenes.length * ROW;
  const runs: string[][] = [[]];
  scenes.forEach((scene, i) => {
    if (!scene.time) {
      runs.push([]);
      return;
    }
    runs.at(-1)?.push(`${x(scene.time.start)},${i * ROW + ROW / 2}`);
  });
  return (
    <svg
      className="spark"
      width={SPARK_WIDTH}
      height={height}
      viewBox={`0 0 ${SPARK_WIDTH} ${height}`}
      role="img"
      aria-label="Chronology: where each scene falls in world time, in reading order"
    >
      <line
        className="spark-rule"
        x1={SPARK_INSET}
        x2={SPARK_INSET}
        y1={2}
        y2={height - 2}
      />
      <line
        className="spark-rule"
        x1={SPARK_WIDTH - SPARK_INSET}
        x2={SPARK_WIDTH - SPARK_INSET}
        y1={2}
        y2={height - 2}
      />
      {runs
        .filter((run) => run.length > 1)
        .map((run) => (
          <polyline
            key={run.join(" ")}
            className="spark-line"
            points={run.join(" ")}
          />
        ))}
      {scenes.map((scene, i) =>
        scene.time ? (
          <circle
            key={scene.documentId}
            className={
              scene.documentId === active
                ? "spark-point spark-current"
                : scene.flashback
                  ? "spark-point spark-flashback"
                  : "spark-point"
            }
            cx={x(scene.time.start)}
            cy={i * ROW + ROW / 2}
            r={scene.documentId === active ? 4.5 : scene.flashback ? 3.5 : 2.5}
          />
        ) : null,
      )}
    </svg>
  );
}

function SparkAxis({ scenes }: { scenes: readonly SceneRow[] }) {
  const span = range(scenes);
  if (span === null) return null;
  const [from, to] = [Math.floor(span.min), Math.floor(span.max)];
  return (
    <div className="spark-axis" aria-hidden="true">
      <span>{from}</span>
      {to !== from && <span>{to}</span>}
    </div>
  );
}

const STORY_LENSES = [
  "reader-order",
  "questions",
  "timeline",
  "contradictions",
] as const satisfies readonly InspectorView[];
const WORLD_LENSES = ["cast"] as const satisfies readonly InspectorView[];

/**
 * Lens rows (DESIGN.md, World Inspector), each opening its sheet, with its
 * count only when it is not zero (the Zero-Noise Rule). The lens showing in
 * the active tab is current.
 */
function Lenses({
  ids,
  label,
}: {
  ids: readonly InspectorView[];
  label: string;
}) {
  const { bible } = useServices();
  const state = useStore(bible.state);
  const onWorld = useRouterState({
    select: (router) => router.location.pathname === "/world",
  });
  const { at } = useSearch({ strict: false });
  const showing = onWorld ? parseAt(at) : null;
  // The counts follow the bible as it is now.
  useEffect(() => {
    void bible.refresh();
  }, [bible]);
  const story = state.kind === "ready" ? state.story : null;
  const counts = useMemo(
    () => (story ? inspectorCounts(story, storyContradictions(story)) : null),
    [story],
  );
  return (
    <ul className="inspect-list" aria-label={label}>
      {ids.map((id) => {
        const count = counts?.[id] ?? 0;
        return (
          <li key={id}>
            <Link
              to="/world"
              search={{ at: id }}
              className="inspect-row"
              aria-current={
                showing?.kind === "view" && showing.view === id
                  ? "page"
                  : undefined
              }
            >
              <span>{lensTitle(id)}</span>
              {count > 0 && <span className="inspect-count">{count}</span>}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

const lensTitle = (id: InspectorView) =>
  INSPECTOR_VIEWS.find((view) => view.id === id)?.title ?? id;

/**
 * The foot: Settings, World Talk and the open topics, three quiet rows.
 * World Talk carries the World inbox's count, a reference to its sheet,
 * only while something there needs the writer.
 */
function SidebarFoot() {
  const { talk, environment } = useServices();
  const topics = useStore(talk.topics);
  const story = useStore(talk.story);
  const waiting = useMemo(
    () =>
      worldInbox(topics, story === null ? [] : storyContradictions(story))
        .length,
    [topics, story],
  );
  return (
    <footer className="rail-foot">
      <ul className="foot-list">
        <li>
          <Link to="/settings" className="foot-row">
            Settings
          </Link>
        </li>
        <li className="foot-row-line">
          <Link to="/talk" className="foot-row">
            World Talk
          </Link>
          {waiting > 0 && (
            <Link
              to="/inbox"
              className="foot-count"
              aria-label={`World inbox, ${waiting} waiting`}
            >
              · {waiting}
            </Link>
          )}
        </li>
        <li>
          <Link to="/topics" className="foot-row">
            Open topics
          </Link>
        </li>
      </ul>
      {environment.storage === "memory" && (
        <p className="rail-demo">
          Synthetic demo world, held in memory. Nothing is saved.
        </p>
      )}
    </footer>
  );
}
