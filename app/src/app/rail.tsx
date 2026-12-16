import {
  Link,
  useNavigate,
  useRouterState,
  useSearch,
} from "@tanstack/react-router";
import {
  FilePlus2,
  FileText,
  House,
  MessageCircle,
  MessagesSquare,
  PanelLeftClose,
  Settings2,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { storyContradictions } from "~/story/contradictions";
import { worldInbox } from "~/talk/inbox";
import type { CommandError } from "~/workspace/workspace";
import { Chevron } from "./chevron";
import { dropIndex, useRowDrag } from "./drag";
import { HistoryControl } from "./history-control";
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
import { Emblem, viewIcons } from "./view-icons";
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
  const activeHome = useRouterState({
    select: (r) => r.location.pathname === "/",
  });
  return (
    <nav className="rail" id="sidebar" aria-label="Story and world">
      <div className="rail-brand">
        <Emblem />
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
          <PanelLeftClose size={17} aria-hidden="true" />
        </button>
      </div>
      <div className="sidebar-sections">
        <Link
          to="/overview"
          className="overview-link"
          data-current={activeHome || undefined}
        >
          <House size={17} aria-hidden="true" />
          Overview
        </Link>
        <HistoryControl />
        <StorySection active={active} onError={onError} />
        <WorldSection />
        <SidebarSection id="plan" title="Story planning">
          <Lenses
            ids={["reader-order", "timeline", "cast"]}
            label="Story planning"
          />
        </SidebarSection>
        <SidebarSection id="check" title="Continuity">
          <Lenses ids={["questions", "contradictions"]} label="Continuity" />
        </SidebarSection>
      </div>
      <SidebarFoot />
    </nav>
  );
}

/**
 * A project section: its heading folds it (a button, so a
 * click, Enter or Space), and its body folds away. Its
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
  actions?: ReactNode;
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
      </div>
      {open && (
        <div className="sidebar-body" id={bodyId}>
          {children}
        </div>
      )}
      {actions && open && (
        <span
          className="sidebar-actions"
          onClickCapture={() => sidebar.unfold(id)}
        >
          {actions}
        </span>
      )}
    </section>
  );
}

/**
 * The Story: the Manuscript in reading order with its chronology spark,
 * Drafts when there are any, then the action to append a new scene.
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
      title="Manuscript"
      actions={
        workspace.readOnly ? null : (
          <button
            type="button"
            className="rail-action"
            onClick={() => void newScene()}
            disabled={view === null}
          >
            <FilePlus2 size={16} aria-hidden="true" />
            New scene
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
              <FileText size={15} aria-hidden="true" />
              {document.title}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The World: articles and folders. */
function WorldSection() {
  return (
    <WikiTree>
      {({ actions, body }) => (
        <SidebarSection id="world" title="World Wiki" actions={actions}>
          {body}
        </SidebarSection>
      )}
    </WikiTree>
  );
}

/** A row of a book's tree: its title, a chapter's title, or a scene. */
type TreeRow =
  | {
      readonly kind: "fold";
      readonly key: string;
      readonly title: string;
      readonly depth: number;
      readonly open: boolean;
    }
  | {
      readonly kind: "scene";
      readonly scene: SceneRow;
      readonly depth: number;
    };

/** The fold key of a book, or of a chapter within it, kept per world. */
export const treeKey = (book: string | null, chapter?: string) =>
  chapter === undefined
    ? `book:${book ?? ""}`
    : `chapter:${book ?? ""}:${chapter}`;

/**
 * The rows a book shows, in reading order: the book's title when it has one,
 * then each chapter's title when the book has chapters, then its scenes.
 * Books and chapters fold; a folded one hides what is under it.
 */
export function treeRows(
  book: ManuscriptBook,
  folded: ReadonlySet<string>,
): TreeRow[] {
  const rows: TreeRow[] = [];
  const titled = book.title !== null;
  if (titled) {
    const key = treeKey(book.title);
    const open = !folded.has(key);
    rows.push({ kind: "fold", key, title: book.title, depth: 0, open });
    if (!open) return rows;
  }
  const base = titled ? 1 : 0;
  const chaptered = book.scenes.some((scene) => scene.chapterTitle !== "");
  if (!chaptered) {
    for (const scene of book.scenes) {
      rows.push({ kind: "scene", scene, depth: base });
    }
    return rows;
  }
  let chapter: string | null = null;
  let open = true;
  for (const scene of book.scenes) {
    // A scene's position is "chapter.scene" in a book with chapters.
    const number = scene.position.split(".")[0] ?? "";
    if (number !== chapter) {
      chapter = number;
      const title = scene.chapterTitle || `Chapter ${number}`;
      const key = treeKey(book.title, `${number}:${title}`);
      open = !folded.has(key);
      rows.push({ kind: "fold", key, title, depth: base, open });
    }
    if (open) rows.push({ kind: "scene", scene, depth: base + 1 });
  }
  return rows;
}

/** Indents a nested row 14px a level (DESIGN.md, Sidebar, Rows). */
const indent = (depth: number) => ({ paddingLeft: 20 + depth * 14 });

function BookSection({
  book,
  active,
}: {
  book: ManuscriptBook;
  active: string | null;
}) {
  const { sidebar, bible, workspace } = useServices();
  const [problem, setProblem] = useState("");
  const [pending, setPending] = useState(false);
  const dnd = useRowDrag<string>();
  const writable = !workspace.readOnly && !pending;
  const move = async (source: string, target: string, after: boolean) => {
    if (!writable || source === target) return;
    const data = bible.state.get();
    if (data.kind !== "ready") return;
    const scenes = data.story.scenes;
    const from = scenes.findIndex((s) => s.documentId === source);
    const to = scenes.findIndex((s) => s.documentId === target);
    const scene = scenes[from];
    if (!scene || to === -1) return;
    // Chapters are contiguous runs. Two "Interlude" headings separated
    // by another chapter are distinct, even in the same book.
    const span = scenes.slice(Math.min(from, to), Math.max(from, to) + 1);
    if (
      span.some((s) => s.book !== scene.book || s.chapter !== scene.chapter)
    ) {
      setProblem(
        "Move scenes within their chapter. Scene order shows the full manuscript.",
      );
      return;
    }
    const index = dropIndex(from, to, after);
    if (from === index) return;
    setPending(true);
    const result = await bible.execute({
      type: "moveScene",
      id: scene.id,
      index,
    });
    setPending(false);
    setProblem(
      result.isErr() ? "Could not save the new scene order. Try again." : "",
    );
  };
  const { foldedTree } = useStore(sidebar);
  const nameOf = useDocumentName();
  const rows = treeRows(book, foldedTree);
  return (
    <div className="sidebar-group">
      {problem && (
        <p className="rail-empty" role="alert">
          {problem}
        </p>
      )}
      <div className="reading-order">
        <ul
          className="scene-list"
          aria-label={
            book.title === null
              ? "Scenes in reading order"
              : `${book.title}, in reading order`
          }
        >
          {rows.map((row) =>
            row.kind === "fold" ? (
              <li key={row.key}>
                <button
                  type="button"
                  className="tree-fold"
                  style={indent(row.depth)}
                  title={row.title}
                  aria-expanded={row.open}
                  onClick={() => sidebar.toggleTree(row.key)}
                >
                  <Chevron />
                  <span className="scene-title">{row.title}</span>
                </button>
              </li>
            ) : (
              <li key={row.scene.documentId}>
                <Link
                  to="/doc/$documentId"
                  params={{ documentId: row.scene.documentId }}
                  aria-current={
                    row.scene.documentId === active ? "page" : undefined
                  }
                  className="scene-row"
                  {...(writable
                    ? {
                        ...dnd.drag(row.scene.documentId),
                        ...dnd.drop(
                          "y",
                          (source, after) =>
                            void move(source, row.scene.documentId, after),
                        ),
                        title: `${nameOf(row.scene.documentId) ?? "Untitled"} · Drag to reorder within a chapter, or use Alt + ↑ / ↓`,
                        onKeyDown: (e) => {
                          if (
                            !e.altKey ||
                            (e.key !== "ArrowUp" && e.key !== "ArrowDown")
                          )
                            return;
                          e.preventDefault();
                          const down = e.key === "ArrowDown";
                          const target =
                            book.scenes[
                              book.scenes.indexOf(row.scene) + (down ? 1 : -1)
                            ];
                          if (target)
                            void move(
                              row.scene.documentId,
                              target.documentId,
                              down,
                            );
                        },
                      }
                    : { draggable: false })}
                  style={indent(row.depth)}
                >
                  <FileText size={15} aria-hidden="true" />
                  <span className="scene-position">{row.scene.position}</span>
                  <span className="scene-title">
                    {nameOf(row.scene.documentId) ?? "Untitled"}
                  </span>
                  {row.scene.flashback && row.scene.time && (
                    <span className="scene-year">
                      <span className="visually-hidden">, flashback to </span>
                      {Math.floor(row.scene.time.start)}
                    </span>
                  )}
                </Link>
              </li>
            ),
          )}
        </ul>
        {rows.some((row) => row.kind === "scene") && (
          <ChronologySpark rows={rows} scenes={book.scenes} active={active} />
        )}
      </div>
      {rows.some((row) => row.kind === "scene") && (
        <SparkAxis scenes={book.scenes} />
      )}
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
 * each point on its scene's row, world time left to right, scaled to the
 * whole book so folding never rescales it. A flashback reads as a jump to
 * the left. Scenes the timeline doesn't place break the line; book and
 * chapter rows do not, and folded scenes are not drawn.
 */
function ChronologySpark({
  rows,
  scenes,
  active,
}: {
  rows: readonly TreeRow[];
  scenes: readonly SceneRow[];
  active: string | null;
}) {
  const span = range(scenes);
  if (span === null || rows.length === 0) return null;
  const width = SPARK_WIDTH - SPARK_INSET * 2;
  const x = (start: number) =>
    span.max === span.min
      ? SPARK_WIDTH / 2
      : SPARK_INSET + ((start - span.min) / (span.max - span.min)) * width;
  const height = rows.length * ROW;
  const runs: string[][] = [[]];
  const points: { scene: SceneRow; y: number }[] = [];
  rows.forEach((row, i) => {
    if (row.kind !== "scene") return;
    if (!row.scene.time) {
      runs.push([]);
      return;
    }
    const y = i * ROW + ROW / 2;
    runs.at(-1)?.push(`${x(row.scene.time.start)},${y}`);
    points.push({ scene: row.scene, y });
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
      {points.map(({ scene, y }) =>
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
            cy={y}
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
        const Icon = viewIcons[id];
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
              <span>
                <Icon size={17} aria-hidden="true" />
                {lensTitle(id)}
              </span>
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
        <li className="foot-row-line">
          {/* Only `/talk` itself: a scene's or record's Talk page is
              `/talk?about=…`, which a partial match counts as current. */}
          <Link to="/talk" activeOptions={{ exact: true }} className="foot-row">
            <MessagesSquare size={17} aria-hidden="true" />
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
            <MessageCircle size={17} aria-hidden="true" />
            Open topics
          </Link>
        </li>
        <li>
          <Link to="/settings" className="foot-row">
            <Settings2 size={17} aria-hidden="true" />
            Settings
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
