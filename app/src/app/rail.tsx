import { Link, useRouterState, useSearch } from "@tanstack/react-router";
import {
  File,
  FilePlus2,
  FileText,
  MessageCircle,
  MessagesSquare,
  PanelLeftClose,
  Pencil,
  Plus,
  Settings2,
  Trash2,
} from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { storyContradictions } from "~/story/contradictions";
import { isScratchpadId } from "~/story/scratchpad-id";
import { activeStory, ownedDocuments, trashedDocuments } from "~/story/trash";
import { worldInbox } from "~/talk/inbox";
import { activeTab, SCRATCHPAD_TAB } from "~/workspace/tabs";
import { Chevron } from "./chevron";
import { dropIndex, useRowDrag } from "./drag";
import { HistoryTrigger } from "./history-control";
import { useServices, useStore } from "./hooks";
import {
  INSPECTOR_VIEWS,
  type InspectorView,
  inspectorCounts,
  parseAt,
} from "./inspector-model";
import type { ManuscriptBook, SceneRow } from "./manuscript";
import { ManuscriptPlan, type PlanTarget } from "./manuscript-plan";
import { useMediaQuery } from "./media";
import { useDocumentName } from "./names";
import type { SidebarSectionId } from "./sidebar";
import { containerTab, OVERVIEW_TAB, tabRoute } from "./tab-routes";
import { Emblem, viewIcons } from "./view-icons";
import { WikiTree } from "./wiki-tree";
import { WorldSwitcher } from "./world-chooser";

/**
 * The sidebar (DESIGN.md, Sidebar): an IDE's file tree for the book, with
 * the Story and the World stacked, both visible at once, each folding from
 * its heading, and a quiet foot. `onCollapse` hides it: collapsed on a wide
 * screen, the drawer closed on a narrow one.
 */
export function Rail({
  active,
  onCollapse,
  onNavigate,
}: {
  active: string | null;
  onCollapse: () => void;
  onNavigate: (() => void) | undefined;
}) {
  const { workspace } = useServices();
  const focusedTab = activeTab(useStore(workspace.tabs));
  const activeHome = focusedTab === null || focusedTab === OVERVIEW_TAB;
  return (
    <nav
      className="rail"
      id="sidebar"
      aria-label="Story and world"
      onClickCapture={(event) => {
        if (
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        if (event.target instanceof Element && event.target.closest("a[href]"))
          onNavigate?.();
      }}
    >
      <div className="rail-brand">
        <Emblem />
        <div className="rail-brand-text">
          <span className="wordmark">Demiurge</span>
          <WorldSwitcher />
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
        <StorySection active={active} onNavigate={onNavigate} />
        <WorldSection active={active} activeHome={activeHome} />
      </div>
      <SidebarFoot />
    </nav>
  );
}

/**
 * A project section: its heading folds it (a button, so a
 * click, Enter or Space), and its body folds away.
 */
function SidebarSection({
  id,
  title,
  children,
  locked = false,
  home,
  nested = false,
}: {
  id: SidebarSectionId;
  title: string;
  children: ReactNode;
  locked?: boolean;
  home?: boolean;
  nested?: boolean;
}) {
  const { sidebar } = useServices();
  const folded = useStore(sidebar).folded.has(id);
  const open = locked || !folded;
  const bodyId = `sidebar-${id}`;
  return (
    <section
      className={nested ? "sidebar-section sidebar-nested" : "sidebar-section"}
      data-open={open}
      aria-labelledby={`${bodyId}-heading`}
    >
      <div className="rail-label sidebar-heading">
        {home !== undefined ? (
          <div className="sidebar-place-heading">
            <button
              type="button"
              className="sidebar-fold sidebar-place-fold"
              aria-label="Fold World"
              aria-expanded={open}
              aria-controls={bodyId}
              onClick={() => sidebar.toggleSection(id)}
            >
              <Chevron />
            </button>
            <h2>
              <Link
                to="/overview"
                id={`${bodyId}-heading`}
                className="sidebar-home"
                data-current={home || undefined}
                aria-current={home ? "page" : undefined}
                activeProps={{ "aria-current": home ? "page" : undefined }}
              >
                {title}
              </Link>
            </h2>
          </div>
        ) : nested ? (
          <h3>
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
          </h3>
        ) : (
          <h2>
            <button
              type="button"
              id={`${bodyId}-heading`}
              className="sidebar-fold"
              disabled={locked}
              aria-expanded={open}
              aria-controls={bodyId}
              onClick={() => sidebar.toggleSection(id)}
            >
              <Chevron />
              {title}
            </button>
          </h2>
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

/**
 * The Story: the Manuscript in reading order with its chronology spark,
 * Drafts when there are any, then the action to append a new scene.
 */
function StorySection({
  active,
  onNavigate,
}: {
  active: string | null;
  onNavigate: (() => void) | undefined;
}) {
  const { bible, manuscript, workspace, sidebar } = useServices();
  const readProblem = useStore(bible.error);
  const state = useStore(manuscript.state);
  const creating = useStore(manuscript.creation);
  const view = state.kind === "ready" ? state.view : null;
  const editing = useStore(sidebar).planTarget;
  const setEditing = (target: PlanTarget | null) => sidebar.requestPlan(target);
  const returnFocus = useRef<HTMLElement | null>(null);
  const edit = (target: PlanTarget) => {
    if (editing) return;
    returnFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setEditing(target);
  };
  useEffect(() => {
    if (!editing && returnFocus.current?.isConnected) {
      returnFocus.current.focus();
      returnFocus.current = null;
    }
  }, [editing]);
  return (
    <SidebarSection id="story" title="Manuscript" locked={editing !== null}>
      {state.kind === "error" && (
        // The focused page already announces a shared bible read error.
        <p
          className="rail-empty"
          role={state.message === readProblem ? undefined : "alert"}
        >
          {state.message}
        </p>
      )}
      {editing && (
        <ManuscriptPlan
          key={`${editing.kind}:${editing.id ?? "new"}`}
          target={editing}
          onClose={() => setEditing(null)}
        />
      )}
      {view?.ungrouped && (
        <output className="rail-empty">
          Book and chapter assignments conflict. Showing scenes in reading order
          without headings.
        </output>
      )}
      {view?.books.map((book) => (
        <BookSection key={book.id} book={book} active={active} onEdit={edit} />
      ))}
      <Drafts active={active} />
      {!workspace.readOnly && (
        <div className="sidebar-actions">
          <button
            type="button"
            className="rail-action"
            disabled={view === null}
            onClick={() => edit({ kind: "book" })}
          >
            <Plus size={16} aria-hidden="true" />
            Plan
          </button>
          <button
            type="button"
            className="rail-action"
            onClick={async (event) => {
              const trigger = event.currentTarget;
              const initialFocus = document.activeElement;
              const result = await manuscript.createScene(undefined, trigger);
              // Errors do not change the URL. Reveal the pane notice unless
              // the writer has already moved on to another drawer control.
              if (
                result.isErr() &&
                trigger.closest("[data-rail-open]") &&
                (document.activeElement === initialFocus ||
                  document.activeElement === trigger ||
                  document.activeElement === document.body)
              )
                onNavigate?.();
            }}
            disabled={view === null}
            aria-disabled={creating.pending || undefined}
          >
            <FilePlus2 size={16} aria-hidden="true" />
            New scene
          </button>
        </div>
      )}
      <SidebarSection id="plan" title="Story planning" nested>
        <Lenses
          ids={["reader-order", "timeline", "cast"]}
          label="Story planning"
        />
      </SidebarSection>
    </SidebarSection>
  );
}

/** Documents that are no scene's prose and no Wiki article's. */
function Drafts({ active }: { active: string | null }) {
  const { articleDrafts, manuscript, workspace, bible } = useServices();
  const state = useStore(manuscript.state);
  const documents = useStore(workspace.documents);
  const bibleState = useStore(bible.state);
  const links = useStore(articleDrafts.links);
  const ownershipProblem = useStore(bible.error);
  const story = bibleState.kind === "ready" ? bibleState.story : null;
  const owners = useMemo(
    () => (story === null ? new Set<string>() : ownedDocuments(story)),
    [story],
  );
  const removed = useMemo(
    () => (story === null ? new Set<string>() : trashedDocuments(story)),
    [story],
  );
  const view = state.kind === "ready" ? state.view : null;
  const loose =
    story === null || view === null || ownershipProblem !== null
      ? []
      : documents.filter(
          (document) =>
            !isScratchpadId(document.id) &&
            !owners.has(document.id) &&
            !links.has(document.id) &&
            !removed.has(document.id) &&
            !view.scenes.has(document.id),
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
function WorldSection({
  active,
  activeHome,
}: {
  active: string | null;
  activeHome: boolean;
}) {
  return (
    <WikiTree>
      {(body) => (
        <SidebarSection id="world" title="World" home={activeHome}>
          <div className="sidebar-group">
            <h3 className="sidebar-group-label">Wiki</h3>
            {body}
          </div>
          <Link
            to="/scratchpad"
            className="overview-link scratchpad-link"
            data-current={active === SCRATCHPAD_TAB || undefined}
          >
            <FileText size={17} aria-hidden="true" />
            World Scratchpad
          </Link>
          <SidebarSection id="check" title="Continuity" nested>
            <Lenses ids={["questions", "contradictions"]} label="Continuity" />
          </SidebarSection>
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
      readonly target: PlanTarget;
      readonly title: string;
      readonly depth: number;
      readonly open: boolean;
    }
  | {
      readonly kind: "scene";
      readonly scene: SceneRow;
      readonly depth: number;
    };

/** Versioned ID keys deliberately drop ambiguous old title keys. */
export const treeKey = (kind: "book" | "chapter", id: string) =>
  `container:${kind}:${id}`;

export function treeRows(
  book: ManuscriptBook,
  folded: ReadonlySet<string>,
): TreeRow[] {
  const rows: TreeRow[] = [];
  const titled = book.title !== null;
  if (titled) {
    const key = treeKey("book", book.id);
    const open = !folded.has(key);
    rows.push({
      kind: "fold",
      key,
      target: { kind: "book", id: book.id },
      title: book.title || "Untitled book",
      depth: 0,
      open,
    });
    if (!open) return rows;
  }
  const base = titled ? 1 : 0;
  for (const entry of book.entries) {
    if ("kind" in entry) {
      const key = treeKey("chapter", entry.id);
      const open = !folded.has(key);
      rows.push({
        kind: "fold",
        key,
        target: { kind: "chapter", id: entry.id },
        title: entry.title || "Untitled chapter",
        depth: base,
        open,
      });
      if (open)
        for (const scene of entry.scenes)
          rows.push({ kind: "scene", scene, depth: base + 1 });
    } else rows.push({ kind: "scene", scene: entry, depth: base });
  }
  return rows;
}

const indent = (depth: number) => ({ "--depth": depth }) as CSSProperties;

function BookSection({
  book,
  active,
  onEdit,
}: {
  book: ManuscriptBook;
  active: string | null;
  onEdit: (target: PlanTarget) => void;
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
    const scenes = activeStory(data.story).scenes;
    const from = scenes.findIndex((s) => s.id === source);
    const to = scenes.findIndex((s) => s.id === target);
    const scene = scenes[from];
    if (!scene || to === -1) return;
    // Chapters are contiguous runs. Two "Interlude" headings separated
    // by another chapter are distinct, even in the same book.
    const span = scenes.slice(Math.min(from, to), Math.max(from, to) + 1);
    if (
      span.some(
        (s) => s.bookId !== scene.bookId || s.chapterId !== scene.chapterId,
      )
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
              <li key={row.key} className="manuscript-item">
                <div className="container-row" style={indent(row.depth)}>
                  <button
                    type="button"
                    className="tree-fold"
                    aria-label={`Show contents of ${row.title}`}
                    aria-expanded={row.open}
                    onClick={() => sidebar.toggleTree(row.key)}
                  >
                    <Chevron />
                  </button>
                  <Link
                    {...tabRoute(
                      containerTab(
                        row.target.kind as "book" | "chapter",
                        row.target.id ?? "",
                      ),
                    )}
                    data-container-tab={containerTab(
                      row.target.kind as "book" | "chapter",
                      row.target.id ?? "",
                    )}
                    className="container-title"
                    title={row.title}
                  >
                    <span className="scene-title">{row.title}</span>
                  </Link>
                </div>
                {!workspace.readOnly && (
                  <button
                    type="button"
                    className="manuscript-edit"
                    aria-label={`Edit ${row.target.kind} ${row.title}`}
                    onClick={() => onEdit(row.target)}
                  >
                    <Pencil size={13} aria-hidden="true" />
                  </button>
                )}
              </li>
            ) : (
              <li key={row.scene.id} className="manuscript-item">
                <Link
                  {...(row.scene.documentId
                    ? {
                        to: "/doc/$documentId" as const,
                        params: { documentId: row.scene.documentId },
                      }
                    : {
                        to: "/world" as const,
                        search: { at: `scene:${row.scene.id}` },
                      })}
                  aria-current={
                    row.scene.documentId === active ? "page" : undefined
                  }
                  className={
                    row.scene.documentId
                      ? "scene-row"
                      : "scene-row scene-planned"
                  }
                  {...(writable
                    ? {
                        ...dnd.drag(row.scene.id),
                        ...dnd.drop(
                          "y",
                          (source, after) =>
                            void move(source, row.scene.id, after),
                        ),
                        title: `${(row.scene.documentId ? nameOf(row.scene.documentId) : row.scene.title) || "Untitled"} · Drag to reorder within a chapter, or use Alt + ↑ / ↓`,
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
                          if (target) void move(row.scene.id, target.id, down);
                        },
                      }
                    : { draggable: false })}
                  style={indent(row.depth)}
                >
                  {row.scene.documentId ? (
                    <FileText size={15} aria-hidden="true" />
                  ) : (
                    <File size={15} aria-hidden="true" />
                  )}
                  <span className="scene-position">{row.scene.position}</span>
                  <span className="scene-title">
                    {(row.scene.documentId
                      ? nameOf(row.scene.documentId)
                      : row.scene.title) || "Untitled"}
                  </span>
                  {!row.scene.documentId && (
                    <span className="visually-hidden">, planned</span>
                  )}
                  {row.scene.flashback && row.scene.time && (
                    <span className="scene-year">
                      <span className="visually-hidden">, flashback to </span>
                      {Math.floor(row.scene.time.start)}
                    </span>
                  )}
                </Link>
                {!workspace.readOnly && (
                  <button
                    type="button"
                    className="manuscript-edit"
                    aria-label={`Edit scene ${row.scene.title || "Untitled"}`}
                    onClick={() => onEdit({ kind: "scene", id: row.scene.id })}
                  >
                    <Pencil size={13} aria-hidden="true" />
                  </button>
                )}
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
  // Match the rail’s touch row heights in styles.css without stretching points.
  const phone = useMediaQuery("(max-width: 860px)");
  const coarse = useMediaQuery("(any-pointer: coarse)");
  const ROW = phone || coarse ? 44 : 32;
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
            key={scene.id}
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
  const story = state.kind === "ready" ? activeStory(state.story) : null;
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
 * The foot: World Talk and the open topics, then the workspace controls:
 * Versions, Trash and Settings, there even while Trash is empty.
 * World Talk carries the World inbox's count, a reference to its sheet,
 * only while something there needs the writer.
 */
function SidebarFoot() {
  const { talk, environment, history } = useServices();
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
      </ul>
      <ul
        className="foot-list workspace-controls"
        aria-label="Workspace controls"
      >
        {history && (
          <li>
            <HistoryTrigger />
          </li>
        )}
        <li>
          <Link to="/trash" className="foot-row">
            <Trash2 size={17} aria-hidden="true" />
            Trash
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
