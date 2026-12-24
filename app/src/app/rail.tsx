import { Link } from "@tanstack/react-router";
import {
  House,
  type LucideIcon,
  MessagesSquare,
  PanelLeftClose,
  Search,
  Settings2,
  Trash2,
} from "lucide-react";
import {
  type ReactNode,
  use,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import { storyContradictions } from "~/story/contradictions";
import { activeStory } from "~/story/trash";
import { isRaised } from "~/talk/inbox";
import { activeTab, SCRATCHPAD_TAB, worldTab } from "~/workspace/tabs";
import { ArticleCreationProblem } from "./article-create";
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
import { keys } from "./menu";
import { InSidebar } from "./object-menus";
import { ObjectsHost } from "./objects-host";
import { LENSES, placeOfTab } from "./rail-place";
import { AddButton } from "./rail-tree";
import { Segmented } from "./segmented";
import type { SidebarMode } from "./sidebar";
import { StoryTreeList, useStoryTreeRows } from "./story-tree-sidebar";
import { SyncIcon } from "./sync-settings";
import {
  isDiscussionsTab,
  OVERVIEW_TAB,
  TRASH_TAB,
  tabRoute,
  WORLD_TALK_TAB,
} from "./tab-routes";
import { Emblem, thingIcons, viewIcons } from "./view-icons";
import { WorldTree } from "./wiki-tree";
import { WorldSwitcher } from "./world-chooser";

const MODES = [
  { value: "manuscript", label: "Manuscript" },
  { value: "world", label: "World" },
] as const satisfies readonly { value: SidebarMode; label: string }[];

/**
 * The sidebar (DESIGN.md, Sidebar): the world's name, a switch between its
 * two halves, the half that is chosen with its planning pages, and one row of
 * icons for the places that belong to neither. `onCollapse` hides it:
 * collapsed on a wide screen, the drawer closed on a narrow one.
 */
export function Rail({
  onCollapse,
  onNavigate,
}: {
  onCollapse: () => void;
  onNavigate: (() => void) | undefined;
}) {
  const { bible, sidebar } = useServices();
  const openFind = use(OpenFind);
  const { mode } = useStore(sidebar);
  useFollow();
  // The counts and names follow the bible as it is now.
  useEffect(() => {
    void bible.refresh();
  }, [bible]);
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
          <Emblem size={26} />
          <WorldSwitcher />
          <button
            type="button"
            className="icon-button"
            aria-label="Find"
            title={`Find (${keys("⌘K", "Ctrl+K")})`}
            aria-haspopup="dialog"
            aria-keyshortcuts="Meta+K Control+K"
            onClick={(event) => openFind(event.currentTarget)}
          >
            <Search size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-button rail-hide"
            aria-label="Hide the sidebar"
            title={`Hide the sidebar (${keys("⌘B", "Ctrl+B")})`}
            aria-keyshortcuts="Meta+B Control+B"
            onClick={onCollapse}
          >
            <PanelLeftClose size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="rail-mode">
          <Segmented
            label="Show in the sidebar"
            options={MODES}
            value={mode}
            onChange={sidebar.setMode}
          />
        </div>
        {/* Each half starts at its own top, or at its current row. */}
        <div
          key={mode}
          className="rail-scroll"
          id={mode === "manuscript" ? "sidebar-story" : "sidebar-world"}
        >
          {mode === "manuscript" ? (
            <>
              <ManuscriptTree />
              <StoryTrees />
            </>
          ) : (
            <WorldTree />
          )}
        </div>
        <CreationProblems />
        <Lenses mode={mode} />
        <Foot />
      </nav>
      <ObjectsHost />
    </InSidebar>
  );
}

/** Shows the half the open page lives in, each time another page opens. */
function useFollow() {
  const { bible, sidebar, workspace } = useServices();
  const tabs = useStore(workspace.tabs);
  const tab = activeTab(tabs) ?? "";
  const before = useRef<{ tab: string; open: readonly string[] }>({
    tab: "",
    open: [],
  });
  /** The page a closed one left in its place. The writer didn't open it. */
  const left = useRef<string | null>(null);
  const state = useStore(bible.state);
  const place = useMemo(
    () =>
      tab === ""
        ? null
        : placeOfTab(
            tab,
            state.kind === "ready" ? activeStory(state.story) : null,
          ),
    [tab, state],
  );
  useLayoutEffect(() => {
    const was = before.current;
    const { open } = tabs;
    before.current = { tab, open };
    // Deleting scenes down the list must not turn it into the World's.
    if (was.tab !== tab)
      left.current =
        was.tab !== "" && was.open.includes(tab) && !open.includes(was.tab)
          ? tab
          : null;
    if (place !== undefined) sidebar.follow(tab, place, left.current === tab);
  }, [sidebar, tabs, tab, place]);
}

/** Why something new isn't there, whichever half it would have been in. */
function CreationProblems() {
  const { folders } = useServices();
  const creating = useStore(folders.creation);
  return (
    <div className="rail-problems">
      <ArticleCreationProblem />
      {creating.problem && (
        <p className="rail-note" role="alert">
          Folder not created. {creating.problem}
        </p>
      )}
    </div>
  );
}

function StoryTrees() {
  const { objects, sidebar, trees } = useServices();
  const rows = useStoryTreeRows();
  const state = useStore(trees.state);
  const open = !useStore(sidebar).folded.has("trees");
  return (
    <section className="rail-section" aria-labelledby="sidebar-trees-heading">
      <div className="rail-heading" data-empty={rows.length === 0 || undefined}>
        <h2>
          <button
            type="button"
            id="sidebar-trees-heading"
            aria-expanded={open}
            aria-controls={open ? "sidebar-trees" : undefined}
            onClick={() => sidebar.toggleSection("trees")}
          >
            Story trees
            <Chevron />
          </button>
        </h2>
        {!trees.readOnly && state.kind === "ready" && (
          <AddButton
            label="New story tree"
            one
            items={() => [
              { label: "New story tree", run: () => void objects.addTree() },
            ]}
          />
        )}
      </div>
      {open && (
        <div id="sidebar-trees">
          <StoryTreeList rows={rows} />
        </div>
      )}
    </section>
  );
}

function LensRow({
  tab,
  label,
  icon: Icon,
  count = 0,
}: {
  tab: string;
  label: string;
  icon: LucideIcon;
  count?: number;
}) {
  const { workspace } = useServices();
  const current = activeTab(useStore(workspace.tabs)) === tab;
  const state = { "aria-current": current ? ("page" as const) : undefined };
  return (
    <li>
      <Link
        {...tabRoute(tab)}
        className="rail-place"
        activeOptions={{ exact: true }}
        activeProps={state}
        inactiveProps={state}
      >
        <Icon size={16} className="rail-icon" aria-hidden="true" />
        <span className="rail-title">{label}</span>
        {count > 0 && <span className="rail-count">{count}</span>}
      </Link>
    </li>
  );
}

/** Only what waits for an answer is worth a number. */
const COUNTED: ReadonlySet<InspectorView> = new Set([
  "questions",
  "contradictions",
]);

/** The half's planning pages, which stay in sight under its list. */
function Lenses({ mode }: { mode: SidebarMode }) {
  const { bible } = useServices();
  const state = useStore(bible.state);
  const counts = useMemo(() => {
    if (state.kind !== "ready") return null;
    const story = activeStory(state.story);
    return inspectorCounts(story, storyContradictions(story));
  }, [state]);
  return (
    <ul className="rail-places" id="sidebar-plan">
      {LENSES[mode].map((id) => (
        <LensRow
          key={id}
          tab={worldTab(id)}
          icon={viewIcons[id]}
          label={id === "cast" ? "Cast" : viewTitle(id)}
          count={COUNTED.has(id) ? (counts?.[id] ?? 0) : 0}
        />
      ))}
      {mode === "manuscript" && (
        <LensRow
          tab={SCRATCHPAD_TAB}
          icon={thingIcons.scratchpad}
          label="Scratchpad"
        />
      )}
    </ul>
  );
}

function PlaceIcon({
  tab,
  current,
  label,
  name = label,
  icon: Icon,
  children,
}: {
  tab: string;
  current: boolean;
  label: string;
  /** What a screen reader says, when it is more than the label. */
  name?: string;
  icon: LucideIcon;
  children?: ReactNode;
}) {
  const state = { "aria-current": current ? ("page" as const) : undefined };
  return (
    <Link
      {...tabRoute(tab)}
      className="icon-button"
      aria-label={name}
      title={label}
      activeOptions={{ exact: true }}
      activeProps={state}
      inactiveProps={state}
    >
      <Icon size={16} aria-hidden="true" />
      {children}
    </Link>
  );
}

/** The places in neither half, and what becomes of the writing in the demo. */
function Foot() {
  const { environment, history, talk, workspace } = useServices();
  const waiting = useStore(talk.topics).filter(isRaised).length;
  const tab = activeTab(useStore(workspace.tabs));
  return (
    <footer className="rail-foot">
      {environment.storage === "memory" && (
        <p className="rail-demo">Demo world. Nothing is saved.</p>
      )}
      <PlaceIcon
        tab={OVERVIEW_TAB}
        current={tab === null || tab === OVERVIEW_TAB}
        icon={House}
        label="Home"
      />
      <PlaceIcon
        tab={WORLD_TALK_TAB}
        current={isDiscussionsTab(tab)}
        icon={MessagesSquare}
        label="Discussions"
        {...(waiting > 0
          ? { name: `Discussions, ${waiting} raised by model` }
          : {})}
      >
        {waiting > 0 && (
          <span className="rail-count" aria-hidden="true">
            {waiting}
          </span>
        )}
      </PlaceIcon>
      {history && <HistoryTrigger />}
      <PlaceIcon
        tab={TRASH_TAB}
        current={tab === TRASH_TAB}
        icon={Trash2}
        label="Trash"
      />
      <SyncIcon />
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
