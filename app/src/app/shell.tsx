import {
  defaultParseSearch,
  Link,
  useNavigate,
  useRouterState,
  useSearch,
} from "@tanstack/react-router";
import {
  ArrowRightLeft,
  ArrowRightToLine,
  ChevronsUpDown,
  CircleX,
  Columns2,
  Download,
  House,
  Layers,
  MessageSquare,
  PanelLeftOpen,
  Pin,
  Search,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  createContext,
  type Dispatch,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type SetStateAction,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { shortcutOf } from "~/generate/shortcuts";
import {
  LAYER_LABELS,
  type LayerId,
  layersForScene,
  speakerTints,
} from "~/layers/model";
import { parseRef } from "~/story/refs";
import { articleOfDocument } from "~/story/store";
import { resolveRef, type Story } from "~/story/story";
import { treeName } from "~/trees/path";
import {
  activeTab,
  dragDivider,
  fitPaneWidths,
  isSheetTab,
  mergePanes,
  openElsewhere,
  type PaneGroup,
  type PanesState,
  panesFit,
  SCRATCHPAD_TAB,
  type TabsState,
} from "~/workspace/tabs";
import type { CommandError } from "~/workspace/workspace";
import { TalkAction } from "./anchored-talk";
import { editorKeyOf } from "./article";
import type { ArticleSubject } from "./article-drafts";
import {
  type Beside,
  BesideContext,
  PaneIdContext,
  useOpenBeside,
} from "./beside";
import { ContainerPage } from "./container-page";
import type { DraftKey } from "./draft-key";
import { useRowDrag } from "./drag";
import { describeCommandError } from "./environment";
import { FindButton, FindControl } from "./find-dialog";
import { FolderPage } from "./folder-page";
import { useGenerateActions } from "./generation-ui";
import { HistoryControl } from "./history-control";
import { useEnvironment, useServices, useStore, useWorkspace } from "./hooks";
import { articleKindLabel, WorldPage, worldTabTitle } from "./inspector";
import { parseAt } from "./inspector-model";
import { useMediaQuery } from "./media";
import { keys, MenuButton, menuItems, SEPARATOR, useMenu } from "./menu";
import { useDocumentName } from "./names";
import { PageFrameContext } from "./page-frame";
import { DocumentPage, HomePage } from "./pages";
import { Rail } from "./rail";
import { SceneCreationProblem } from "./scene-create";
import { ScratchpadPage } from "./scratchpad";
import { SettingsPage } from "./settings";
import { isSettingsSection, type SettingsSection } from "./settings-sections";
import { StoryTreePage } from "./story-tree-page";
import {
  CLOSED_TOPICS_TAB,
  containerOfTab,
  folderOfTab,
  INBOX_TAB,
  OPEN_TOPICS_TAB,
  OVERVIEW_TAB,
  SETTINGS_TAB,
  TRASH_TAB,
  tabOfPath,
  tabRoute,
  talkSubjectOfTab,
  topicOfTab,
  treeOfTab,
  useActiveTab,
  worldTabAt,
} from "./tab-routes";
import { TalkPage, TopicPage, talkPageTitle } from "./topics";
import { TrashPage } from "./trash-page";
import { TabIcon } from "./view-icons";

/** A message for the writer: an error, or a note about what isn't built yet. */
type Message =
  | { readonly kind: "error"; readonly error: CommandError }
  | { readonly kind: "info"; readonly text: string };

type SetMessage = Dispatch<SetStateAction<Message | null>>;

/**
 * The workspace frame, to the Night Edition direction
 * (.impeccable/surfaces/writing-workspace.md) and DESIGN.md's Panes: a
 * 280px left rail beside the main area, which holds one or more panes side
 * by side. Each pane is a tab group: a tab strip, the
 * active sheet's controls and "Open to the side", the notices (in the focused
 * pane), and its page.
 */
export function Shell() {
  const [message, setMessage] = useState<Message | null>(null);
  const { sidebar, appUpdate } = useServices();
  const departing = useStore(appUpdate.state).reloading;
  const { collapsed } = useStore(sidebar);
  // Narrow screens only: the rail opens over the page.
  const railOpen = useStore(sidebar.drawer) === true;
  const setRailOpen = sidebar.drawer.set;
  const narrow = useMediaQuery(DRAWER_QUERY);
  // Any navigation (a document, an inspector view or record) closes it.
  const href = useRouterState({ select: (router) => router.location.href });
  // biome-ignore lint/correctness/useExhaustiveDependencies: following a link closes the rail
  useEffect(() => {
    if (sidebar.drawer.get()) sidebar.drawer.set(false);
  }, [href]);
  useEffect(() => sidebar.drawer.set(narrow ? false : null), [narrow, sidebar]);
  const { section, followSettingsLink } = useUrlSync();
  useSplitShortcut();
  /** `⌘B` and the toggles: collapse on a wide screen, the drawer on a narrow. */
  const toggled = useRef(false);
  const toggleSidebar = () => {
    toggled.current = true;
    if (narrow) setRailOpen(!railOpen);
    else sidebar.setCollapsed(!sidebar.get().collapsed);
  };
  useSidebarShortcut(toggleSidebar);
  const shown = narrow ? railOpen : !collapsed;
  const railToggle = useRef<HTMLButtonElement>(null);
  const focusPage = useRef(false);
  const followRailLink = () => {
    focusPage.current = true;
    setRailOpen(false);
  };
  useEffect(() => {
    if (railOpen || !focusPage.current) return;
    focusPage.current = false;
    document.querySelector<HTMLElement>('.pane[data-focused="true"]')?.focus();
  }, [railOpen]);
  // The button that was pressed goes with what it hid: focus its other half.
  useEffect(() => {
    if (!toggled.current) return;
    toggled.current = false;
    const at = document.activeElement;
    if (shown && at === railToggle.current)
      document.querySelector<HTMLElement>("#sidebar .rail-hide")?.focus();
    else if (!shown && (at === document.body || at?.closest("#sidebar")))
      railToggle.current?.focus();
  }, [shown]);
  useEffect(() => {
    if (!narrow || !railOpen) return;
    const onEscape = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        !e.defaultPrevented &&
        !e.isComposing &&
        !document.querySelector("dialog[open]") &&
        !(e.target instanceof Element && e.target.closest("form, dialog"))
      ) {
        setRailOpen(false);
        railToggle.current?.focus();
      }
    };
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [railOpen, narrow, setRailOpen]);
  return (
    <HistoryControl>
      <div
        className="workspace"
        inert={departing || undefined}
        data-rail-open={narrow && railOpen ? "" : undefined}
        data-rail-collapsed={collapsed ? "" : undefined}
      >
        {narrow && railOpen && (
          <button
            type="button"
            className="drawer-shade"
            aria-label="Close sidebar"
            onClick={toggleSidebar}
          />
        )}
        <SettingsSectionContext value={section}>
          <Panes
            followSettingsLink={followSettingsLink}
            message={message}
            setMessage={setMessage}
            closeDrawer={() => {
              if (sidebar.drawer.get()) setRailOpen(false);
            }}
            rail={
              <Rail
                onCollapse={toggleSidebar}
                onNavigate={narrow ? followRailLink : undefined}
              />
            }
            railToggle={
              <button
                type="button"
                ref={railToggle}
                className="icon-button rail-toggle"
                aria-expanded={shown}
                aria-controls="sidebar"
                aria-label="Story and world"
                title={`Show the sidebar (${keys("⌘B", "Ctrl+B")})`}
                onClick={toggleSidebar}
              >
                <PanelLeftOpen size={16} aria-hidden="true" />
              </button>
            }
          />
        </SettingsSectionContext>
      </div>
    </HistoryControl>
  );
}

/** The sidebar leaves the grid for a drawer at this width (DESIGN.md). */
const DRAWER_QUERY = "(max-width: 1180px)";

/**
 * `⌘B` or `Ctrl+B` collapses or shows the sidebar, from anywhere. It is
 * heard in the capture phase, before the prose editor or a field sees it,
 * and the editor binds nothing to it (`documentPlugins`).
 */
function useSidebarShortcut(toggle: () => void) {
  const latest = useRef(toggle);
  latest.current = toggle;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if (event.key.toLowerCase() !== "b") return;
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey)
        return;
      event.preventDefault();
      latest.current();
    };
    document.addEventListener("keydown", onKeyDown, { capture: true });
    return () =>
      document.removeEventListener("keydown", onKeyDown, { capture: true });
  }, []);
}

function SettingsSheet() {
  return <SettingsPage inView={useContext(SettingsSectionContext)} />;
}

const SettingsSectionContext = createContext<SettingsSection>("models");

/**
 * Keeps the URL and the focused pane's active tab in step. A new URL (a
 * link, Back, a deep link) opens its tab in the focused pane; a change of
 * focus or a closed tab moves the URL to what the focused pane now shows,
 * replacing the history entry rather than adding one.
 */
function useUrlSync() {
  const workspace = useWorkspace();
  const urlTab = useActiveTab();
  // Preserve the visible section while another pane owns the URL. Focusing
  // Settings again should leave the action under the pointer in place.
  // A link or Back to bare /settings still selects the default section.
  const search: { section?: unknown } = useSearch({ strict: false });
  const [lastSection, setLastSection] = useState<SettingsSection>("models");
  const section =
    urlTab === SETTINGS_TAB
      ? isSettingsSection(search.section)
        ? search.section
        : "models"
      : lastSection;
  useEffect(() => setLastSection(section), [section]);
  const stateTab = activeTab(useStore(workspace.tabs));
  const navigate = useNavigate();
  // What each side said when they last agreed; undefined until the first.
  const last = useRef<{ url?: string | null; state?: string | null }>({});
  useEffect(() => {
    if (urlTab !== last.current.url) {
      last.current.url = urlTab;
      if (urlTab !== null && urlTab !== stateTab) {
        // The shared Slate editor may move into another pane when this tab
        // leaves. Release DOM focus before that handoff: restoring its saved
        // selection must not refocus that pane and overwrite Back's URL.
        const outgoing = document.activeElement;
        if (outgoing instanceof HTMLElement && outgoing.isContentEditable)
          outgoing.blur();
        workspace.commands.showTab(urlTab);
      }
      last.current.state = urlTab ?? stateTab;
      return;
    }
    if (stateTab === last.current.state) return;
    last.current.state = stateTab;
    if (stateTab === urlTab) return;
    void navigate(
      stateTab === SETTINGS_TAB
        ? { to: "/settings", search: { section }, replace: true }
        : stateTab
          ? { ...tabRoute(stateTab), replace: true }
          : { to: "/", replace: true },
    );
  }, [urlTab, stateTab, workspace, navigate, section]);
  // A side-open already selected the tab. Mark that change as handled so
  // the focus effect doesn't replace the link's section with the previous one.
  const followSettingsLink = (target: SettingsSection) => {
    last.current.state = SETTINGS_TAB;
    void navigate({ to: "/settings", search: { section: target } });
  };
  return { section, followSettingsLink };
}

/** `⌘\` or `Ctrl+\` splits the focused pane to the right. */
function useSplitShortcut() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if (event.defaultPrevented || event.key !== "\\") return;
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const split = document.querySelector<HTMLButtonElement>(
        '.pane[data-focused="true"] .split-right',
      );
      if (!split || split.disabled) return;
      event.preventDefault();
      split.click();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);
}

/** An element's width, following resizes; 0 before layout or unsupported. */
function useWidth(ref: { readonly current: HTMLElement | null }): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() =>
      setWidth(element.getBoundingClientRect().width),
    );
    observer.observe(element);
    setWidth(element.getBoundingClientRect().width);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/** One pane, at or below 860px, whatever the saved panes (DESIGN.md). */
const ONE_PANE_QUERY = "(max-width: 860px)";

/**
 * The main area. It shows the saved panes side by side when they fit, each
 * at least 420px; when they don't (or at 860px and below) it shows them
 * merged into one tab group, keeping the saved arrangement for when they
 * fit again (DESIGN.md, "When the saved panes don't fit").
 */
type MovingTab = { id: string; from: string };
const TabDrags = createContext<ReturnType<typeof useRowDrag<MovingTab>> | null>(
  null,
);

function Panes({
  followSettingsLink,
  message,
  setMessage,
  railToggle,
  closeDrawer,
  rail,
}: {
  /** Drawn in here so its rows can open to the side and open Find. */
  rail: ReactNode;
  closeDrawer: () => void;
  followSettingsLink: (target: SettingsSection) => void;
  message: Message | null;
  setMessage: SetMessage;
  railToggle: ReactNode;
}) {
  const workspace = useWorkspace();
  const state = useStore(workspace.tabs);
  const main = useRef<HTMLDivElement>(null);
  const [moving, setMoving] = useState<MovingTab | null>(null);
  const tabDrags = useRowDrag<MovingTab>(setMoving);
  const width = useWidth(main);
  const onePane = useMediaQuery(ONE_PANE_QUERY);
  const merged =
    state.panes.length > 1 && (onePane || !panesFit(state.panes.length, width));
  const shown: readonly { pane: PaneGroup; group: TabsState }[] = merged
    ? [{ pane: paneOfState(state), group: mergePanes(state) }]
    : state.panes.map((pane) => ({ pane, group: pane }));
  const canSplit = !onePane && panesFit(state.panes.length + 1, width);
  // What each pane is shown at: its saved weight, held at 420px or more.
  // The saved weights stay as they are, for when the window widens again.
  const sizes = state.panes.map((pane) => pane.size);
  const widths = width > 0 ? fitPaneWidths(sizes, width) : sizes;
  /** Saves sizes that give every pane its minimum, after a new pane. */
  const fit = () => {
    if (width <= 0) return;
    const next = workspace.tabs.get().panes.map((pane) => pane.size);
    workspace.commands.resizePanes(fitPaneWidths(next, width));
  };
  const split = (paneId: string) => {
    workspace.commands.splitRight(paneId);
    fit();
  };
  const beside: Beside = {
    side: !merged && (state.panes.length > 1 || canSplit),
    open(tab, { paneId, same = false }) {
      // One strip (merged, or a narrow window): a tab in that strip.
      if (same || merged || paneId === undefined) {
        if (paneId !== undefined && !merged) {
          workspace.commands.focusPane(paneId);
        }
        workspace.commands.showTab(tab);
        return;
      }
      const before = workspace.tabs.get().panes.length;
      workspace.commands.openToSide(tab, { paneId, canSplit });
      if (workspace.tabs.get().panes.length !== before) fit();
    },
  };
  /**
   * `⌘`-click or `Ctrl`-click on a reference in a pane opens it beside
   * (DESIGN.md, "Following references"). The tab strips' own links are
   * left alone.
   */
  const onClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest("a[href]");
    if (link === null || link.closest(".tab-strip") !== null) return;
    const target = targetOfHref(link.getAttribute("href") ?? "");
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    const pane = link.closest<HTMLElement>("[data-pane-id]")?.dataset.paneId;
    beside.open(
      target.tab,
      merged || pane === undefined ? {} : { paneId: pane },
    );
    if (target.section) followSettingsLink(target.section);
  };
  return (
    <TabDrags value={tabDrags}>
      <BesideContext value={beside}>
        <FindControl key={workspace.worldId} closeDrawer={closeDrawer}>
          {rail}
          <div
            className="panes"
            ref={main}
            data-panes={shown.length}
            data-merged={merged ? "" : undefined}
            onClickCapture={onClickCapture}
          >
            {shown.map(({ pane, group }, index) => (
              <PaneFrame
                key={pane.id}
                pane={pane}
                group={group}
                state={state}
                index={index}
                single={shown.length === 1}
                merged={merged}
                canSplit={canSplit}
                message={message}
                setMessage={setMessage}
                railToggle={index === 0 ? railToggle : null}
                width={width}
                widths={widths}
                onSplit={split}
                edge={
                  moving &&
                  canSplit &&
                  !merged &&
                  (moving.from !== pane.id || group.open.length > 1) ? (
                    <div
                      className="tab-split-drop"
                      {...tabDrags.drop("inside", (item) => {
                        workspace.commands.transferTab({
                          ...item,
                          to: pane.id,
                          slot: "split",
                        });
                        fit();
                      })}
                    >
                      <Columns2 size={19} />
                      Open to the side
                    </div>
                  ) : null
                }
              />
            ))}
          </div>
        </FindControl>
      </BesideContext>
    </TabDrags>
  );
}

/**
 * The tab a link's `href` names: a hash route (`#/doc/a`, `/#/talk?about=…`)
 * or a plain path. Null for a link to anything that isn't a tab.
 */
function targetOfHref(href: string) {
  const hash = href.indexOf("#");
  const route = hash === -1 ? href : href.slice(hash + 1);
  const query = route.indexOf("?");
  const path = query === -1 ? route : route.slice(0, query);
  // Decode exactly as the router does on an ordinary click. It quotes
  // strings that would otherwise parse as JSON (for example, the ID "true").
  const search = defaultParseSearch(query === -1 ? "" : route.slice(query));
  const tab = path.startsWith("/") ? tabOfPath(path, search) : null;
  if (tab === null) return null;
  const section = "section" in search ? search.section : undefined;
  return {
    tab,
    section:
      tab === SETTINGS_TAB && isSettingsSection(section) ? section : null,
  };
}

const paneOfState = (state: PanesState): PaneGroup =>
  state.panes.find((pane) => pane.id === state.activePaneId) ??
  (state.panes[0] as PaneGroup);

/**
 * What a tab edits in place, for the one-editor rule (`editorKeyOf`): a
 * document's tab its document, and a World tab on an article that
 * article's prose.
 */
function tabEditorKey(
  story: Story | null,
  tab: string | null,
  links: ReadonlyMap<string, ArticleSubject>,
): DraftKey | typeof SCRATCHPAD_TAB | null {
  if (tab === null) return null;
  if (tab === SCRATCHPAD_TAB) return SCRATCHPAD_TAB;
  const at = worldTabAt(tab);
  if (at === null)
    return isSheetTab(tab)
      ? null
      : editorKeyOf(story, { documentId: tab }, links);
  const ref = parseRef(at);
  if (ref.isErr()) return null;
  const record = story === null ? ref.value : resolveRef(story, ref.value);
  return editorKeyOf(story, { record }, links);
}

/**
 * The pane that edits prose shown in several (a document's, or an
 * article's, in either kind of tab): focused, else leftmost.
 */
function livePane(
  state: PanesState,
  story: Story | null,
  key: DraftKey | typeof SCRATCHPAD_TAB,
  links: ReadonlyMap<string, ArticleSubject>,
): string | undefined {
  const showing = state.panes
    .filter((pane) => tabEditorKey(story, pane.active, links) === key)
    .map((pane) => pane.id);
  return showing.includes(state.activePaneId) ? state.activePaneId : showing[0];
}

/** A pane and, before every pane but the first, the divider on its left. */
function PaneFrame(props: {
  pane: PaneGroup;
  group: TabsState;
  state: PanesState;
  index: number;
  single: boolean;
  merged: boolean;
  canSplit: boolean;
  message: Message | null;
  setMessage: SetMessage;
  railToggle: ReactNode;
  width: number;
  widths: readonly number[];
  edge: ReactNode;
  onSplit: (paneId: string) => void;
}) {
  const { pane, index, single, width, widths } = props;
  const weight = widths[index] ?? pane.size;
  return (
    <>
      {index > 0 && <Divider index={index - 1} widths={widths} width={width} />}
      <Pane {...props} flex={single ? "1 1 0px" : `${weight} 1 0px`} />
    </>
  );
}

/** How far one arrow key moves a divider. */
const DIVIDER_STEP_PX = 24;

/**
 * The hairline between two panes. Dragging it, or its arrow keys, resizes
 * the panes on either side; neither goes below 420px.
 */
function Divider({
  index,
  widths,
  width,
}: {
  index: number;
  /** The panes' widths as shown, which a drag starts from. */
  widths: readonly number[];
  width: number;
}) {
  const workspace = useWorkspace();
  const drag = useRef<{ x: number; sizes: number[] } | null>(null);
  const [dragging, setDragging] = useState(false);
  const sizes = [...widths];
  const total = sizes.reduce((sum, size) => sum + size, 0);
  const left = sizes[index];
  const share =
    left !== undefined && total > 0 ? Math.round((left / total) * 100) : 50;
  const move = (fromSizes: number[], deltaPx: number) =>
    workspace.commands.resizePanes(
      dragDivider(fromSizes, index, deltaPx, width),
    );
  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable separator is the ARIA pattern for a pane divider; <hr> can't take focus or keys
    <div
      className="pane-divider"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize panes"
      aria-valuenow={share}
      aria-valuemin={0}
      aria-valuemax={100}
      tabIndex={0}
      data-dragging={dragging ? "" : undefined}
      onPointerDown={(event: ReactPointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        drag.current = { x: event.clientX, sizes };
        setDragging(true);
      }}
      onPointerMove={(event) => {
        if (!drag.current) return;
        move(drag.current.sizes, event.clientX - drag.current.x);
      }}
      onPointerUp={() => {
        drag.current = null;
        setDragging(false);
      }}
      onPointerCancel={() => {
        drag.current = null;
        setDragging(false);
      }}
      onKeyDown={(event: ReactKeyboardEvent<HTMLDivElement>) => {
        const step =
          event.key === "ArrowLeft"
            ? -DIVIDER_STEP_PX
            : event.key === "ArrowRight"
              ? DIVIDER_STEP_PX
              : 0;
        if (step === 0) return;
        event.preventDefault();
        move(sizes, step);
      }}
    />
  );
}

/** One tab group: its head, the notices when focused, and its sheet. */
function Pane({
  pane,
  group,
  state,
  single,
  merged,
  canSplit,
  message,
  setMessage,
  railToggle,
  flex,
  edge,
  onSplit,
}: {
  pane: PaneGroup;
  group: TabsState;
  state: PanesState;
  single: boolean;
  merged: boolean;
  canSplit: boolean;
  message: Message | null;
  setMessage: SetMessage;
  railToggle: ReactNode;
  flex: string;
  edge: ReactNode;
  onSplit: (paneId: string) => void;
}) {
  const workspace = useWorkspace();
  const { articleDrafts, bible } = useServices();
  const bibleState = useStore(bible.state);
  const links = useStore(articleDrafts.links);
  const story = bibleState.kind === "ready" ? bibleState.story : null;
  const focused = merged || pane.id === state.activePaneId;
  const tab = group.active;
  const documentId = tab !== null && !isSheetTab(tab) ? tab : null;
  const editorKey = tabEditorKey(story, tab, links);
  const live =
    editorKey === null ||
    merged ||
    livePane(state, story, editorKey, links) === pane.id;
  const keep = () => {
    if (tab !== null && (merged || pane.preview === tab))
      workspace.commands.keepTab(tab, merged ? undefined : pane.id);
  };
  // A link can be inside editable prose. Following it is still browsing,
  // as are Overview's buttons. Keyboard activation also dispatches a click.
  const interact = (event: ReactMouseEvent) => {
    const target = event.target;
    if (
      tab === OVERVIEW_TAB ||
      !(target instanceof Element) ||
      target.closest("a[href]")
    )
      return;
    if (
      target.closest(
        "input, textarea, select, [contenteditable=true], .prose, .mirror-prose",
      ) ||
      (event.type === "click" &&
        target.closest("button, summary, [role=button]"))
    )
      keep();
  };
  const info = (text: string) => setMessage({ kind: "info", text });
  const focus = (event: { target: EventTarget }) => {
    // A mirror's counts and their actions can be inspected without
    // transferring the editor.
    if (
      event.target instanceof Element &&
      event.target.closest(".document-mirror .writing-count")
    )
      return;
    if (!merged) workspace.commands.focusPane(pane.id);
  };
  const [frame, setFrame] = useState<HTMLElement | null>(null);
  return (
    <PaneIdContext value={merged ? undefined : pane.id}>
      <section
        className="pane"
        tabIndex={-1}
        aria-label={single ? "Sheets" : `Pane ${state.panes.indexOf(pane) + 1}`}
        data-pane-id={pane.id}
        data-focused={focused}
        style={{ flex }}
        onPointerDownCapture={focus}
        onFocusCapture={focus}
      >
        {edge}
        <header className="masthead">
          {railToggle}
          <TabStrip
            paneId={merged ? undefined : pane.id}
            group={group}
            focused={focused}
            onMessage={setMessage}
          />
          <div className="masthead-controls" onClickCapture={keep}>
            <TalkAction tab={tab} />
            {documentId && live && <LayersControl documentId={documentId} />}
            {documentId && live && focused && (
              <GenerationShortcuts active={documentId} onInfo={info} />
            )}
            <FindButton />
            <PaneMenu />
            {!merged && (
              <button
                type="button"
                className="icon-button split-right"
                aria-keyshortcuts="Meta+\ Control+\"
                title={
                  tab === null
                    ? "Open a sheet to split it"
                    : canSplit
                      ? `Open to the side (${keys("⌘\\", "Ctrl+\\")})`
                      : "There isn't room for another pane"
                }
                disabled={tab === null || !canSplit}
                onClick={() => onSplit(pane.id)}
              >
                <Columns2 size={16} aria-hidden="true" />
                <span className="visually-hidden">Open to the side</span>
              </button>
            )}
          </div>
        </header>
        {focused && (
          <div className="notices" aria-live="polite">
            <SceneCreationProblem />
            <UpdateNotice />
            <Notices />
            {tab !== OVERVIEW_TAB && tab !== null && <BibleNotice />}
            <GenerationNotice />
            {message && (
              <p
                className={
                  message.kind === "error" ? "notice notice-error" : "notice"
                }
                role={message.kind === "error" ? "alert" : "status"}
              >
                {message.kind === "error"
                  ? describeCommandError(message.error)
                  : message.text}{" "}
                <button
                  type="button"
                  className="notice-dismiss"
                  onClick={() => setMessage(null)}
                >
                  Dismiss
                </button>
              </p>
            )}
          </div>
        )}
        {/* The page scrolls inside a frame that doesn't: the document tools
            and the request sheet are placed on the frame, so opening one
            can't move the prose. */}
        <div className="page-frame" ref={setFrame}>
          <PageFrameContext value={frame}>
            <div
              className="page"
              onPointerDownCapture={(event) => {
                // A touch may turn into a scroll. Wait for a tap's click.
                if (event.pointerType !== "touch") interact(event);
              }}
              onClickCapture={interact}
              // A capture-phase tab update can re-render a controlled input
              // before React reads its new value, dropping the first edit.
              onInput={keep}
              onChange={keep}
            >
              <SheetView
                tab={tab}
                paneId={merged ? undefined : pane.id}
                live={live}
              />
            </div>
          </PageFrameContext>
        </div>
      </section>
    </PaneIdContext>
  );
}

/** The sheet a tab holds, as a pane shows it. */
function SheetView({
  tab,
  paneId,
  live,
}: {
  tab: string | null;
  paneId: string | undefined;
  live: boolean;
}) {
  if (tab === null) return <HomePage />;
  if (tab === SCRATCHPAD_TAB) return <ScratchpadPage live={live} />;
  const container = containerOfTab(tab);
  if (container) return <ContainerPage key={tab} {...container} />;
  const folderId = folderOfTab(tab);
  if (folderId !== null)
    return <FolderPage key={folderId} id={folderId} paneId={paneId} />;
  const tree = treeOfTab(tab);
  if (tree !== null) return <StoryTreePage key={tree} id={tree} />;
  const topic = topicOfTab(tab);
  if (topic !== null) return <TopicPage key={topic} topicId={topic} />;
  const at = worldTabAt(tab);
  if (at !== null) return <WorldPage at={at} live={live} />;
  if (tab === INBOX_TAB || tab === CLOSED_TOPICS_TAB || tab === OPEN_TOPICS_TAB)
    return <TalkPage subject="world" />;
  const about = talkSubjectOfTab(tab);
  if (about !== null) return <TalkPage key={about} subject={about} />;
  if (tab === SETTINGS_TAB) return <SettingsSheet />;
  if (tab === TRASH_TAB) return <TrashPage />;
  if (isSheetTab(tab)) return <HomePage />;
  return (
    <DocumentPage
      key={tab}
      documentId={tab}
      {...(paneId !== undefined ? { paneId } : {})}
      live={live}
    />
  );
}

/** True for the error of a close of `id` that failed with unsaved changes. */
const isFailedClose = (message: Message | null, id: string) =>
  message?.kind === "error" &&
  message.error.kind === "unsaved" &&
  message.error.documentId === id;

/**
 * A pane's tab strip. `paneId` is the pane whose tabs these are; with none
 * (the merged strip), closing a tab closes it in every pane.
 */
function TabStrip({
  paneId,
  group,
  focused,
  onMessage,
}: {
  paneId: string | undefined;
  group: TabsState;
  focused: boolean;
  onMessage: SetMessage;
}) {
  const { workspace, manuscript, generation, talk, bible, home, trees } =
    useServices();
  const storyTrees = useStore(trees.state);
  const worldName = useStore(home.name) ?? "World home";
  const topics = useStore(talk.topics);
  const panes = useStore(workspace.tabs).panes;
  const nameOf = useDocumentName();
  const state = useStore(manuscript.state);
  const story = useStore(bible.state);
  // Documents whose last close failed with unsaved changes.
  const failedCloses = useRef(new Set<string>());
  const titleOf = (id: string) => {
    if (id === SCRATCHPAD_TAB) return "World Scratchpad";
    if (id === OVERVIEW_TAB) return worldName;
    if (id === INBOX_TAB) return "Discussions";
    if (id === CLOSED_TOPICS_TAB) return "Discussions";
    if (id === OPEN_TOPICS_TAB) return "Discussions";
    const about = talkSubjectOfTab(id);
    if (about !== null) {
      return talkPageTitle(story.kind === "ready" ? story.story : null, about);
    }
    if (id === SETTINGS_TAB) return "Settings";
    if (id === TRASH_TAB) return "Trash";
    const treeId = treeOfTab(id);
    if (treeId !== null) {
      const tree =
        storyTrees.kind === "ready"
          ? storyTrees.trees.trees.find((each) => each.id === treeId)
          : undefined;
      return tree ? treeName(tree) : "Story tree";
    }
    const topic = topicOfTab(id);
    if (topic !== null) {
      return topics.find((t) => t.id === topic)?.title ?? "New discussion";
    }
    const container = containerOfTab(id);
    if (container) {
      if (story.kind !== "ready")
        return container.kind === "book" ? "Book" : "Chapter";
      const records =
        container.kind === "book" ? story.story.books : story.story.chapters;
      const record = records.find((r) => r.id === container.id);
      if (!record) return `Missing ${container.kind}`;
      return record.title || `Untitled ${container.kind}`;
    }
    const folderId = folderOfTab(id);
    if (folderId !== null)
      return story.kind === "ready"
        ? (story.story.folders.find((f) => f.id === folderId)?.name ??
            "Missing folder")
        : "Folder";
    const at = worldTabAt(id);
    if (at !== null) {
      return worldTabTitle(
        story.kind === "ready" ? story.story : null,
        parseAt(at),
      );
    }
    return nameOf(id) ?? "…";
  };
  const sceneOf = (id: string) =>
    state.kind === "ready" ? state.view.scenes.get(id) : undefined;
  const scope = paneId !== undefined ? { paneId } : {};

  const closeSheet = async (id: string) => {
    const topic = topicOfTab(id);
    const elsewhere =
      paneId !== undefined && openElsewhere(workspace.tabs.get(), id, paneId);
    if (topic !== null && !elsewhere) {
      // Only an explicit close discards a draft. After a preview is replaced,
      // Back and Talk about the same subject can still return to it.
      talk.stop(topic);
      talk.discardDraft(topic);
    }
    await workspace.commands.closeTab(id, scope);
  };

  const close = async (id: string, retried = false): Promise<void> => {
    if (isSheetTab(id)) return closeSheet(id);
    if (
      paneId !== undefined &&
      openElsewhere(workspace.tabs.get(), id, paneId)
    ) {
      // Still open in another pane: only this pane's tab goes.
      await workspace.commands.closeTab(id, scope);
      return;
    }
    // A generation writes into the document until it ends: end it first,
    // keeping what arrived, so closing saves all of it.
    await generation.stop(id);
    if (generation.slip.get()?.documentId === id) generation.closeSlip();
    const closed = await workspace.commands.closeTab(id, scope);
    if (closed.isErr() && closed.error.kind === "still_open") {
      // Saved, but an earlier failed close gave the tab its lease back: its
      // error is stale now, and this close can finish. Reopened by the
      // writer meanwhile: nothing to tell them.
      // Known edge: if the writer reopens the document while this close is
      // saving after a failed one, the retry closes the tab they reopened.
      // Nothing is lost (closing saves first); they reopen it from the rail.
      if (failedCloses.current.delete(id)) {
        onMessage((current) => (isFailedClose(current, id) ? null : current));
        if (!retried) return close(id, true);
      }
      return;
    }
    if (closed.isErr()) {
      if (closed.error.kind === "unsaved") failedCloses.current.add(id);
      onMessage({ kind: "error", error: closed.error });
      return;
    }
    failedCloses.current.delete(id);
    onMessage((current) => (isFailedClose(current, id) ? null : current));
  };

  /** Closes tabs one at a time, stopping at the first that can't be saved. */
  const closeAll = async (ids: readonly string[]) => {
    for (const id of ids) {
      await close(id);
      if (failedCloses.current.has(id)) return;
    }
  };
  const menu = useMenu();
  const openBeside = useOpenBeside();
  const side = useContext(BesideContext)?.side ?? false;
  /** What a tab's right-click offers; closing always goes through `close`. */
  const tabMenu = (id: string, index: number, preview: boolean) => {
    const other = panes.find((p) => p.id !== paneId);
    return menuItems(
      preview && {
        label: "Keep open",
        icon: Pin,
        run: () => workspace.commands.keepTab(id, paneId),
      },
      paneId !== undefined &&
        panes.length === 1 &&
        side && {
          label: "Open to the side",
          icon: Columns2,
          run: () => openBeside(id),
        },
      paneId !== undefined &&
        other !== undefined && {
          label: "Move to the other pane",
          icon: ArrowRightLeft,
          run: () =>
            workspace.commands.transferTab({
              from: paneId,
              id,
              to: other.id,
              slot: other.open.length,
            }),
        },
      SEPARATOR,
      { label: "Close", icon: X, run: () => void close(id) },
      {
        label: "Close others",
        icon: CircleX,
        disabled: group.open.length < 2,
        run: () => void closeAll(group.open.filter((other) => other !== id)),
      },
      {
        label: "Close to the right",
        icon: ArrowRightToLine,
        disabled: index === group.open.length - 1,
        run: () => void closeAll(group.open.slice(index + 1)),
      },
    );
  };

  const dnd = useContext(TabDrags);
  const strip = useRef<HTMLElement>(null);
  useEffect(() => {
    const bar = strip.current;
    if (!group.active || !bar) return;
    const reveal = () =>
      bar
        .querySelector<HTMLElement>(".tab[data-active=true]")
        ?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
    reveal();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(reveal);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [group.active]);
  return (
    <>
      <nav
        className="tab-strip"
        aria-label="Open tabs"
        ref={strip}
        {...(dnd && paneId
          ? dnd.drop("inside", (item) =>
              workspace.commands.transferTab({
                ...item,
                to: paneId,
                slot: group.open.length,
              }),
            )
          : {})}
        onWheel={(e) => {
          const bar = e.currentTarget;
          if (
            !e.ctrlKey &&
            !e.shiftKey &&
            Math.abs(e.deltaY) > Math.abs(e.deltaX) &&
            bar.scrollWidth > bar.clientWidth
          )
            bar.scrollLeft += e.deltaY;
        }}
      >
        {!group.open.length && (
          <span className="overview-tab">
            <House size={16} aria-hidden="true" />
            <span className="tab-title" title={worldName}>
              {worldName}
            </span>
          </span>
        )}
        {group.open.map((id, index) => {
          const scene = sceneOf(id);
          const isActive = id === group.active;
          const article =
            story.kind === "ready"
              ? articleOfDocument(story.story, id)
              : undefined;
          const crumb = containerOfTab(id)
            ? "Manuscript"
            : treeOfTab(id) !== null
              ? "Story trees"
              : worldTabAt(id) !== null || folderOfTab(id) !== null
                ? "World"
                : id === SETTINGS_TAB ||
                    id === TRASH_TAB ||
                    id === OVERVIEW_TAB ||
                    talkSubjectOfTab(id) !== null
                  ? ""
                  : isSheetTab(id)
                    ? "Discussions"
                    : scene
                      ? scene.chapterTitle
                      : article && story.kind === "ready"
                        ? `World › ${articleKindLabel(story.story, article.ref)}`
                        : "";
          const current = isActive && focused;
          const preview = panes.some(
            (p) =>
              p.preview === id && (paneId === undefined || p.id === paneId),
          );
          const keep = () => workspace.commands.keepTab(id, paneId);
          const hint = preview
            ? "Preview. Double-click or press Enter on the active tab to keep open."
            : undefined;
          return (
            <div
              key={id}
              className="tab"
              {...menu.context(titleOf(id), () => tabMenu(id, index, preview))}
              onAuxClick={(event) => {
                if (event.button !== 1) return;
                event.preventDefault();
                void close(id);
              }}
              {...(dnd && paneId
                ? dnd.drop("x", (item, after) =>
                    workspace.commands.transferTab({
                      ...item,
                      to: paneId,
                      slot: index + Number(after),
                    }),
                  )
                : {})}
              data-active={isActive}
              data-preview={preview ? "" : undefined}
              data-current={current ? "" : undefined}
            >
              <Link
                {...tabRoute(id)}
                {...(!paneId || !dnd
                  ? { draggable: false }
                  : dnd.drag({ id, from: paneId }))}
                onDoubleClick={preview ? keep : undefined}
                aria-description={hint}
                title={
                  [crumb, titleOf(id)].filter(Boolean).join(" › ") +
                  (hint ? ` · ${hint}` : "") +
                  (paneId
                    ? " · Drag or use Alt + ← / → to reorder. Add Shift to move between panes."
                    : "")
                }
                onKeyDown={(e) => {
                  if (preview && isActive && e.key === "Enter" && !e.repeat)
                    keep();
                  if (
                    !paneId ||
                    !e.altKey ||
                    (e.key !== "ArrowLeft" && e.key !== "ArrowRight")
                  )
                    return;
                  e.preventDefault();
                  if (e.shiftKey) {
                    const panes = workspace.tabs.get().panes;
                    const dest =
                      panes[
                        panes.findIndex((p) => p.id === paneId) +
                          (e.key === "ArrowLeft" ? -1 : 1)
                      ];
                    if (!dest) return;
                    // The source link (or its entire pane) unmounts. Focus the
                    // new link once React has committed the move.
                    const area = e.currentTarget.closest(".panes");
                    flushSync(() => {
                      workspace.commands.transferTab({
                        from: paneId,
                        id,
                        to: dest.id,
                        slot: dest.open.length,
                      });
                    });
                    area
                      ?.querySelector<HTMLElement>(".tab[data-current] > a")
                      ?.focus();
                    return;
                  }
                  workspace.commands.moveTab(
                    paneId,
                    id,
                    index + (e.key === "ArrowLeft" ? -1 : 1),
                  );
                  const link = e.currentTarget;
                  requestAnimationFrame(() =>
                    link.scrollIntoView?.({
                      inline: "nearest",
                      block: "nearest",
                    }),
                  );
                }}
                aria-current={current ? "page" : undefined}
                onClick={() => workspace.commands.selectTab(id)}
              >
                <TabIcon tab={id} />
                <span className="tab-title">
                  {scene ? `${scene.position} ` : ""}
                  {titleOf(id)}
                </span>
              </Link>
              <button
                type="button"
                className="tab-close"
                aria-label={`Close ${titleOf(id)}`}
                onClick={() => void close(id)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          );
        })}
        {menu.node}
      </nav>
      {/* A phone's or a narrow pane's strip shows the active tab alone. */}
      {group.open.length > 1 && (
        <MenuButton
          label={`Open tabs (${group.open.length})`}
          className="button button-ghost button-small tabs-button"
          icon={ChevronsUpDown}
          items={() =>
            group.open.map((id, i) => ({
              label: titleOf(id),
              checked: id === group.active,
              // The tab's own link, so a choice here is that tab's click.
              run: () =>
                strip.current
                  ?.querySelectorAll<HTMLElement>(".tab > a")
                  [i]?.click(),
            }))
          }
        >
          <span className="count">{group.open.length}</span>
        </MenuButton>
      )}
    </>
  );
}

/**
 * The head's controls as one "⋯", where a pane is too narrow to show them.
 * Each item presses the control it stands for, which stays in the page:
 * its state, its shortcut and what it may do are its own.
 */
function PaneMenu() {
  const wrap = useRef<HTMLSpanElement>(null);
  const press = (selector: string) => {
    const control = wrap.current
      ?.closest(".masthead-controls")
      ?.querySelector<HTMLButtonElement>(selector);
    return control && !control.disabled ? () => control.click() : null;
  };
  const item = (
    label: string,
    icon: typeof Layers,
    selector: string,
    shortcut?: string,
  ) => {
    const run = press(selector);
    return run && { label, icon, run, ...(shortcut ? { shortcut } : {}) };
  };
  return (
    <span className="pane-menu" ref={wrap}>
      <MenuButton
        label="Page actions"
        items={() =>
          menuItems(
            item("Discuss", MessageSquare, ".talk-action"),
            item("Layers", Layers, ".layers-button", "L"),
            item("Find", Search, "[aria-label=Find]", keys("⌘K", "Ctrl+K")),
            item(
              "Open to the side",
              Columns2,
              ".split-right",
              keys("⌘\\", "Ctrl+\\"),
            ),
          )
        }
      />
    </span>
  );
}

/** The layers in the popover's order (DESIGN.md, Layers). */
const LAYER_ORDER: readonly LayerId[] = [
  "speakers",
  "time",
  "subtext",
  "world",
  "notes",
];

/**
 * The Layers control in a document's head row: a button that says which
 * layers are on and opens the layer legend as a popover, out of flow, so
 * neither opening it nor toggling a layer moves the prose. `L` opens it
 * from anywhere in the pane but the prose and its fields.
 */
function LayersControl({ documentId }: { documentId: string }) {
  const { layers, layerSource } = useServices();
  const state = useStore(layers);
  const { speakers } = layerSource.scene(documentId);
  const scene = { documentId, hasSpeakers: speakers.length > 0 };
  const on = layersForScene(
    state.on,
    state.subtextScenes,
    documentId,
    scene.hasSpeakers,
  );
  const active = LAYER_ORDER.filter((layer) => on.has(layer));
  const tints = speakerTints(speakers);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();

  const rows = () => [
    ...(wrapRef.current?.querySelectorAll<HTMLButtonElement>(
      ".layers-popover button",
    ) ?? []),
  ];
  const close = (refocus: boolean) => {
    setOpen(false);
    if (!refocus) return;
    buttonRef.current?.focus();
    // In a narrow pane the button is folded into the head's "⋯".
    if (document.activeElement !== buttonRef.current)
      wrapRef.current
        ?.closest(".masthead-controls")
        ?.querySelector<HTMLElement>(".pane-menu button")
        ?.focus();
  };

  // Opened: focus goes to the first row.
  useEffect(() => {
    if (!open) return;
    wrapRef.current
      ?.querySelector<HTMLButtonElement>(".layers-popover button")
      ?.focus();
  }, [open]);

  // A click outside closes it.
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !wrapRef.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  // `L` in this pane, outside the prose and any field, opens it.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key.toLowerCase() !== "l") return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const pane = wrapRef.current?.closest(".pane");
      if (!pane || target.closest(".pane") !== pane) return;
      if (
        target.closest(".prose, input, textarea, select, [contenteditable]")
      ) {
        return;
      }
      event.preventDefault();
      setOpen(true);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const toggle = (layer: LayerId) => {
    performance.mark(`layer-toggle:${layer}`);
    layers.toggle(layer, scene);
  };

  return (
    <div className="layers" ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className="button button-ghost button-small layers-button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        aria-keyshortcuts="L"
        onClick={() => setOpen((current) => !current)}
      >
        <Layers size={16} aria-hidden="true" />
        {active.length > 0 ? `Layers · ${active.length}` : "Layers"}
        {active.map((layer) => (
          <span
            key={layer}
            className="layers-dot"
            data-layer={layer}
            aria-hidden="true"
          />
        ))}
      </button>
      {open && (
        <fieldset
          id={popoverId}
          className="layers-popover"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              close(true);
              return;
            }
            const step =
              event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
            if (step === 0) return;
            event.preventDefault();
            const all = rows();
            const at = all.indexOf(document.activeElement as HTMLButtonElement);
            all[(at + step + all.length) % all.length]?.focus();
          }}
          onBlur={(event) => {
            const next = event.relatedTarget;
            if (next instanceof Node && wrapRef.current?.contains(next)) return;
            // Focus left for somewhere else on the page.
            if (next !== null) setOpen(false);
          }}
        >
          <legend className="visually-hidden">Layers</legend>
          {LAYER_ORDER.map((layer) => (
            <div key={layer} className="layers-row">
              <button
                type="button"
                aria-pressed={on.has(layer)}
                data-layer={layer}
                title={
                  layer === "subtext"
                    ? "Subtext is turned on for this scene only"
                    : undefined
                }
                onClick={() => toggle(layer)}
              >
                {LAYER_LABELS[layer]}
              </button>
              {layer === "speakers" && speakers.length > 0 && (
                <ul className="layers-speakers">
                  {speakers.map((speaker) => (
                    <li key={speaker.id}>
                      <span
                        className="speaker-swatch"
                        data-say={tints.get(speaker.id)}
                      />
                      {speaker.name}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
          {active.length > 0 && (
            <div className="layers-foot">
              <button
                type="button"
                onClick={() => {
                  for (const layer of active) toggle(layer);
                  // The rows stay; focus mustn't fall to the page.
                  rows()[0]?.focus();
                }}
              >
                Turn all off
              </button>
            </div>
          )}
        </fieldset>
      )}
    </div>
  );
}

/**
 * Generation's shortcuts (`generate/shortcuts.ts`) in the open document:
 * keys pressed in its prose or its request slip. Renders nothing.
 */
function GenerationShortcuts({
  active,
  onInfo,
}: {
  active: string;
  onInfo: (text: string) => void;
}) {
  const { generation, workspace, documentWork } = useServices();
  const { fire, unavailable } = useGenerateActions(active);
  // The listener stays; what it acts on is read when a key is pressed.
  const latest = useRef({ fire, unavailable, onInfo });
  latest.current = { fire, unavailable, onInfo };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const shortcut = shortcutOf(event);
      // The page, or a tool or request placed over it.
      const sheet =
        event.target instanceof Element
          ? event.target.closest(".page-frame")
          : null;
      if (!shortcut || !sheet) return;
      const { fire, unavailable, onInfo } = latest.current;
      const slip = generation.slip.get();
      const slipShown = slip?.documentId === active;
      switch (shortcut) {
        case "generate": {
          event.preventDefault();
          if (slipShown && documentWork.panels.get().get(active) != null) {
            // A tool covers the request. Show it: nothing is sent unseen.
            documentWork.panels.set(
              new Map(documentWork.panels.get()).set(active, null),
            );
            return;
          }
          if (slipShown) {
            // Send it as shown, edits included, as Send would.
            if (!slip.sending) {
              sheet
                .querySelector<HTMLFormElement>(
                  ".request-slip form.context-viewer-form",
                )
                ?.requestSubmit();
            }
            return;
          }
          if (unavailable) return onInfo(unavailable);
          workspace.commands.keepTab(active, workspace.tabs.get().activePaneId);
          void fire();
          return;
        }
        case "stop": {
          if (generation.active(active).get() === null) return;
          event.preventDefault();
          void generation.stop(active);
          return;
        }
        case "accept": {
          event.preventDefault();
          if (generation.active(active).get() !== null) {
            return onInfo(
              "A generation is running. Stop it or let it finish first.",
            );
          }
          void generation.acceptAtCaret(active);
          return;
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [generation, active, workspace, documentWork]);
  return null;
}

/**
 * Quiet notice when a newer installed release is ready for this tab.
 * Uses the neutral hairline notice until a reload attempt is blocked.
 */
function UpdateNotice() {
  const { appUpdate } = useServices();
  const state = useStore(appUpdate.state);
  if (
    state.availableBuild === null ||
    state.availableBuild === state.dismissedBuild
  ) {
    return null;
  }
  const blocked = state.blockedReason !== null;
  return (
    <div
      className={
        blocked ? "notice notice-error update-notice" : "notice update-notice"
      }
      role={blocked ? "alert" : "status"}
    >
      <span>
        {blocked
          ? state.blockedReason
          : "A newer version of Demiurge is ready for this tab."}
      </span>
      <span className="update-notice-actions">
        <button
          type="button"
          className="notice-action"
          disabled={state.reloading}
          onClick={() => void appUpdate.reload()}
        >
          {state.reloading ? "Saving…" : "Reload this tab"}
        </button>
        <button
          type="button"
          className="notice-dismiss"
          disabled={state.reloading}
          onClick={appUpdate.dismiss}
        >
          Later
        </button>
      </span>
    </div>
  );
}

/**
 * Why the story bible could not be read, while it can't. After a good read
 * the inspector keeps showing that, so this says it may be out of date.
 */
function BibleNotice() {
  const { bible } = useServices();
  const error = useStore(bible.error);
  const state = useStore(bible.state);
  if (error === null) return null;
  return (
    <p className="notice notice-error" role="alert">
      {error}
      {state.kind === "ready" && " Showing the world as last read."}{" "}
      <button
        type="button"
        className="notice-dismiss"
        onClick={() => void bible.refresh()}
      >
        Try again
      </button>
    </p>
  );
}

/** What the last generation command came to, when there is something to say. */
function GenerationNotice() {
  const { generation } = useServices();
  const notice = useStore(generation.notice);
  if (!notice) return null;
  if (notice.kind === "announce") {
    return <output className="visually-hidden">{notice.text}</output>;
  }
  return (
    <p
      className={notice.kind === "error" ? "notice notice-error" : "notice"}
      role={notice.kind === "error" ? "alert" : "status"}
    >
      {notice.text}{" "}
      <button
        type="button"
        className="notice-dismiss"
        onClick={generation.dismissNotice}
      >
        Dismiss
      </button>
    </p>
  );
}

/** Conditions the writer must know about: they affect whether work is kept. */
function Notices() {
  const workspace = useWorkspace();
  const { role, persistence, storage } = useEnvironment();
  const connection = useStore(workspace.connection.status);
  return (
    <>
      {role === "reader" && (
        <p className="notice caution">
          <TriangleAlert size={17} aria-hidden="true" />
          Demiurge is open in another tab, so this tab is read-only. Close the
          other tab and reload to edit here.
        </p>
      )}
      {role === "unguarded" && (
        <p className="notice caution">
          <TriangleAlert size={17} aria-hidden="true" />
          This browser can't stop two tabs editing at once. Keep Demiurge open
          in one tab only, or one tab's changes will overwrite the other's.
        </p>
      )}
      {storage === "indexeddb" && persistence !== "granted" && (
        <div className="notice storage-notice">
          <TriangleAlert size={18} aria-hidden="true" />
          <span>
            <strong>Storage isn’t guaranteed.</strong>{" "}
            <span className="visually-hidden">
              {persistence === "refused"
                ? "The browser refused persistent storage."
                : "This browser doesn't offer persistent storage."}{" "}
            </span>
            <span className="storage-why">
              Your browser may remove this world if disk space runs low.
            </span>
          </span>
          <Link to="/settings" search={{ section: "file" }}>
            <Download size={15} aria-hidden="true" />
            Back up world
          </Link>
        </div>
      )}
      {connection.kind === "lost" && (
        <p className="notice notice-error" role="alert">
          Storage is unavailable ({connection.error.message}). Your changes are
          kept in this tab and retried; don't close it. Reloading may help once
          other Demiurge tabs are closed.
        </p>
      )}
    </>
  );
}
