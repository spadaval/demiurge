import { Link } from "@tanstack/react-router";
import {
  FileText,
  House,
  MessagesSquare,
  PanelLeftClose,
  Search,
  Settings2,
  Trash2,
} from "lucide-react";
import {
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
  use,
  useEffect,
  useMemo,
  useRef,
} from "react";
import { storyContradictions } from "~/story/contradictions";
import { activeStory } from "~/story/trash";
import { isRaised } from "~/talk/inbox";
import { activeTab, SCRATCHPAD_TAB, worldTab } from "~/workspace/tabs";
import { Chevron } from "./chevron";
import { OpenFind } from "./find-dialog";
import { HistoryTrigger } from "./history-control";
import { useServices, useStore } from "./hooks";
import {
  type InspectorView,
  inspectorCounts,
  viewTitle,
} from "./inspector-model";
import { ManuscriptTree } from "./manuscript-tree";
import { keys, type MenuItem } from "./menu";
import { InSidebar, useNewItems } from "./object-menus";
import { ObjectsHost } from "./objects-host";
import { AddButton, useSideClick } from "./rail-tree";
import type { SidebarSectionId } from "./sidebar";
import { StoryTreeList, useStoryTreeRows } from "./story-tree-sidebar";
import {
  isDiscussionsTab,
  OVERVIEW_TAB,
  TRASH_TAB,
  tabRoute,
  WORLD_TALK_TAB,
} from "./tab-routes";
import { viewIcons } from "./view-icons";
import { useWorldTree } from "./wiki-tree";
import { WorldSwitcher } from "./world-chooser";

/**
 * The sidebar (DESIGN.md, Sidebar): the world's name, the places every world
 * has, then its writing in four sections that share one scroll. `onCollapse`
 * hides it: collapsed on a wide screen, the drawer closed on a narrow one.
 */
export function Rail({
  onCollapse,
  onNavigate,
}: {
  onCollapse: () => void;
  onNavigate: (() => void) | undefined;
}) {
  return (
    <InSidebar value={true}>
      <nav
        className="rail"
        id="sidebar"
        aria-label="Story and world"
        onClickCapture={(event) => {
          if (
            event.button === 0 &&
            !event.metaKey &&
            !event.ctrlKey &&
            !event.shiftKey &&
            !event.altKey &&
            event.target instanceof Element &&
            event.target.closest(".rail a[href]")
          )
            onNavigate?.();
        }}
      >
        <header className="rail-head">
          <WorldSwitcher />
          <button
            type="button"
            className="icon-button"
            aria-label="Hide the sidebar"
            title={`Hide the sidebar (${keys("⌘B", "Ctrl+B")})`}
            aria-keyshortcuts="Meta+B Control+B"
            onClick={onCollapse}
          >
            <PanelLeftClose size={16} aria-hidden="true" />
          </button>
        </header>
        <Places />
        <Sections />
        <Foot />
      </nav>
      <ObjectsHost />
    </InSidebar>
  );
}

/** A row that isn't in a tree: an icon where a tree has its chevron. */
function PlaceRow({
  tab,
  current,
  icon,
  label,
  count = 0,
  countLabel,
}: {
  tab: string;
  current: boolean;
  icon: ReactNode;
  label: string;
  count?: number;
  countLabel?: string;
}) {
  const sideClick = useSideClick();
  const state = { "aria-current": current ? ("page" as const) : undefined };
  return (
    <li>
      <Link
        {...tabRoute(tab)}
        className="rail-place"
        aria-label={count > 0 && countLabel ? countLabel : undefined}
        activeOptions={{ exact: true }}
        activeProps={state}
        inactiveProps={state}
        onClick={sideClick(tab)}
      >
        {icon}
        <span className="rail-title">{label}</span>
        {count > 0 && (
          <span className="rail-count" aria-hidden={!!countLabel || undefined}>
            {count}
          </span>
        )}
      </Link>
    </li>
  );
}

function Places() {
  const { talk, workspace } = useServices();
  const openFind = use(OpenFind);
  const waiting = useStore(talk.topics).filter(isRaised).length;
  const tab = activeTab(useStore(workspace.tabs));
  return (
    <ul className="rail-places">
      <PlaceRow
        tab={OVERVIEW_TAB}
        current={tab === null || tab === OVERVIEW_TAB}
        icon={<House size={16} aria-hidden="true" />}
        label="Home"
      />
      <li>
        <button
          type="button"
          className="rail-place"
          aria-haspopup="dialog"
          aria-keyshortcuts="Meta+K Control+K"
          onClick={(event) => openFind(undefined, event.currentTarget)}
        >
          <Search size={16} aria-hidden="true" />
          <span className="rail-title">Find</span>
          <span className="rail-key" aria-hidden="true">
            {keys("⌘K", "Ctrl K")}
          </span>
        </button>
      </li>
      <PlaceRow
        tab={WORLD_TALK_TAB}
        current={isDiscussionsTab(tab)}
        icon={<MessagesSquare size={16} aria-hidden="true" />}
        label="Discussions"
        count={waiting}
        countLabel={`Discussions, ${waiting} raised by model`}
      />
    </ul>
  );
}

const SECTIONS = 4;

function Sections() {
  const { bible, manuscript, objects, trees, workspace } = useServices();
  const newItems = useNewItems();
  const world = useWorldTree();
  const treeRows = useStoryTreeRows();
  const treesState = useStore(trees.state);
  const story = useStore(manuscript.state);
  // The counts and names follow the bible as it is now.
  useEffect(() => {
    void bible.refresh();
  }, [bible]);
  const writable = !workspace.readOnly;
  return (
    <div
      className="rail-sections"
      style={{ "--sections": SECTIONS } as CSSProperties}
    >
      <Section
        id="story"
        index={0}
        title="Manuscript"
        empty={
          story.kind === "ready" &&
          story.view.allScenes.size === 0 &&
          story.view.books.length === 0
        }
        {...(writable
          ? {
              addLabel: "New in Manuscript",
              add: () => newItems({ kind: "manuscript" }),
            }
          : {})}
      >
        <ManuscriptTree />
      </Section>
      <Section
        id="world"
        index={1}
        title="World"
        empty={world.empty}
        heading={world.heading}
        {...(writable
          ? {
              addLabel: "New in World",
              add: () => newItems({ kind: "world" }),
            }
          : {})}
      >
        {world.body}
      </Section>
      <Section
        id="trees"
        index={2}
        title="Story trees"
        empty={treeRows.length === 0}
        {...(!trees.readOnly && treesState.kind === "ready"
          ? {
              addLabel: "New story tree",
              one: true,
              add: () => [
                {
                  label: "New story tree",
                  run: () => void objects.addTree(),
                },
              ],
            }
          : {})}
      >
        <StoryTreeList rows={treeRows} />
      </Section>
      <Section id="plan" index={3} title="Planning">
        <Planning />
      </Section>
    </div>
  );
}

/**
 * A heading that folds what is under it. The four headings stay in sight at
 * the top and bottom of the scroll, so every section is one click away: a
 * click on one held at an edge brings its section into view.
 */
function Section({
  id,
  index,
  title,
  empty = false,
  add,
  addLabel = "",
  one = false,
  heading,
  children,
}: {
  id: SidebarSectionId;
  index: number;
  title: string;
  /** Nothing in it yet, so its "+" doesn't wait for a hover. */
  empty?: boolean;
  add?: () => readonly MenuItem[];
  addLabel?: string;
  one?: boolean;
  /** What the heading accepts from a drag. */
  heading?: HTMLAttributes<HTMLElement>;
  children: ReactNode;
}) {
  const { sidebar } = useServices();
  const open = !useStore(sidebar).folded.has(id);
  const place = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const bodyId = `sidebar-${id}`;
  /** Scrolls to the section when an edge holds its heading. */
  const comeBack = () => {
    const scroller = head.current?.parentElement?.parentElement;
    if (!scroller || !place.current || !head.current) return false;
    const stands = place.current.getBoundingClientRect().top;
    const held = head.current.getBoundingClientRect();
    if (Math.abs(stands - held.top) <= 1) return false;
    scroller.scrollBy({
      top: stands - scroller.getBoundingClientRect().top - index * held.height,
    });
    return true;
  };
  return (
    <section className="rail-section" aria-labelledby={`${bodyId}-heading`}>
      <div ref={place} />
      <div
        ref={head}
        className="rail-heading"
        data-empty={empty || undefined}
        style={{ "--index": index } as CSSProperties}
        {...heading}
      >
        <h2>
          <button
            type="button"
            id={`${bodyId}-heading`}
            aria-expanded={open}
            aria-controls={open ? bodyId : undefined}
            onClick={(event) => {
              // The keyboard only folds: focus already brought it here.
              if (open && event.detail > 0 && comeBack()) return;
              sidebar.toggleSection(id);
            }}
          >
            {title}
            <Chevron />
          </button>
        </h2>
        {add && <AddButton label={addLabel} items={add} one={one} />}
      </div>
      {open && (
        <div className="rail-body" id={bodyId}>
          {children}
        </div>
      )}
    </section>
  );
}

const LENSES: readonly InspectorView[] = [
  "reader-order",
  "timeline",
  "cast",
  "questions",
  "contradictions",
];
/** Only what waits for an answer is worth a number. */
const COUNTED: ReadonlySet<InspectorView> = new Set([
  "questions",
  "contradictions",
]);

function Planning() {
  const { bible, workspace } = useServices();
  const state = useStore(bible.state);
  const tab = activeTab(useStore(workspace.tabs));
  const counts = useMemo(() => {
    if (state.kind !== "ready") return null;
    const story = activeStory(state.story);
    return inspectorCounts(story, storyContradictions(story));
  }, [state]);
  return (
    <ul className="rail-places">
      {LENSES.map((id) => {
        const Icon = viewIcons[id];
        const lens = worldTab(id);
        return (
          <PlaceRow
            key={id}
            tab={lens}
            current={tab === lens}
            icon={<Icon size={16} aria-hidden="true" />}
            label={id === "cast" ? "Cast" : viewTitle(id)}
            count={COUNTED.has(id) ? (counts?.[id] ?? 0) : 0}
          />
        );
      })}
      <PlaceRow
        tab={SCRATCHPAD_TAB}
        current={tab === SCRATCHPAD_TAB}
        icon={<FileText size={16} aria-hidden="true" />}
        label="Scratchpad"
      />
    </ul>
  );
}

/** Versions, or in the demo what becomes of the writing; Trash, Settings. */
function Foot() {
  const { environment, history, workspace } = useServices();
  const sideClick = useSideClick();
  const tab = activeTab(useStore(workspace.tabs));
  return (
    <footer className="rail-foot">
      {history && <HistoryTrigger />}
      {environment.storage === "memory" && (
        <p className="rail-demo">Demo world. Nothing is saved.</p>
      )}
      <Link
        {...tabRoute(TRASH_TAB)}
        className="icon-button"
        aria-label="Trash"
        title="Trash"
        aria-current={tab === TRASH_TAB ? "page" : undefined}
        onClick={sideClick(TRASH_TAB)}
      >
        <Trash2 size={16} aria-hidden="true" />
      </Link>
      <Link
        to="/settings"
        className="icon-button"
        aria-label="Settings"
        title={`Settings (${keys("⌘,", "Ctrl+,")})`}
      >
        <Settings2 size={16} aria-hidden="true" />
      </Link>
    </footer>
  );
}
