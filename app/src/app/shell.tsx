import {
  Link,
  useNavigate,
  useParams,
  useRouterState,
} from "@tanstack/react-router";
import {
  type Dispatch,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type SetStateAction,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { shortcutOf } from "~/generate/shortcuts";
import { bibleScene } from "~/layers/bible";
import {
  LAYER_LABELS,
  type LayerId,
  layersForScene,
  speakerTints,
} from "~/layers/model";
import { parseRef } from "~/story/refs";
import { articleOfDocument } from "~/story/store";
import { resolveRef, type Story } from "~/story/story";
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
  type TabsState,
} from "~/workspace/tabs";
import type { CommandError } from "~/workspace/workspace";
import { TalkAction } from "./anchored-talk";
import { editorKeyOf } from "./article";
import { type Beside, BesideContext, PaneIdContext } from "./beside";
import { describeCommandError } from "./environment";
import { useGenerateActions } from "./generation-ui";
import { useEnvironment, useServices, useStore, useWorkspace } from "./hooks";
import { articleKindLabel, WorldPage, worldTabTitle } from "./inspector";
import { parseAt } from "./inspector-model";
import { formatStoryTime } from "./manuscript";
import { useDocumentName } from "./names";
import { DocumentPage, HomePage } from "./pages";
import { Rail } from "./rail";
import { SettingsPage } from "./settings";
import {
  CLOSED_TOPICS_TAB,
  INBOX_TAB,
  OPEN_TOPICS_TAB,
  SETTINGS_TAB,
  tabOfPath,
  tabRoute,
  talkSubjectOfTab,
  topicOfTab,
  useActiveTab,
  worldTabAt,
} from "./tab-routes";
import {
  ClosedTopicsPage,
  InboxPage,
  NextTurnAction,
  OpenTopicsPage,
  TalkPage,
  TopicPage,
  talkPageTitle,
} from "./topics";

/** A message for the writer: an error, or a note about what isn't built yet. */
type Message =
  | { readonly kind: "error"; readonly error: CommandError }
  | { readonly kind: "info"; readonly text: string };

type SetMessage = Dispatch<SetStateAction<Message | null>>;

/**
 * The workspace frame, to the Night Edition direction
 * (.impeccable/surfaces/writing-workspace.md) and DESIGN.md's Panes: a
 * 300px left rail beside the main area, which holds one or more panes side
 * by side. Each pane is a tab group: a 56px head with its tab strip, the
 * active sheet's controls and "Split right", the notices (in the focused
 * pane), and its page.
 */
export function Shell() {
  const [message, setMessage] = useState<Message | null>(null);
  const { sidebar } = useServices();
  const { collapsed, newArticle } = useStore(sidebar);
  // Narrow screens only: the rail opens over the page.
  const [railOpen, setRailOpen] = useState(false);
  const narrow = useMediaQuery(DRAWER_QUERY);
  const active = useActiveDocumentId();
  // Any navigation (a document, an inspector view or record) closes it.
  const href = useRouterState({ select: (router) => router.location.href });
  // biome-ignore lint/correctness/useExhaustiveDependencies: following a link closes the rail
  useEffect(() => setRailOpen(false), [href]);
  // Home's "New article" opens the drawer at the Wiki's form.
  const firstRequest = useRef(newArticle);
  useEffect(() => {
    if (newArticle !== firstRequest.current) setRailOpen(true);
  }, [newArticle]);
  useUrlSync();
  useSplitShortcut();
  /** `⌘B` and the toggles: collapse on a wide screen, the drawer on a narrow. */
  const toggleSidebar = () => {
    if (narrow) setRailOpen((open) => !open);
    else sidebar.setCollapsed(!sidebar.get().collapsed);
  };
  useSidebarShortcut(toggleSidebar);
  const shown = narrow ? railOpen : !collapsed;
  const onError = (error: CommandError) => setMessage({ kind: "error", error });
  return (
    <div
      className="workspace"
      data-rail-open={railOpen ? "" : undefined}
      data-rail-collapsed={collapsed ? "" : undefined}
    >
      <Rail active={active} onError={onError} onCollapse={toggleSidebar} />
      <Panes
        message={message}
        setMessage={setMessage}
        railToggle={
          <button
            type="button"
            className="rail-toggle"
            aria-expanded={shown}
            aria-controls="sidebar"
            aria-label="Story and world"
            title="Show the sidebar (⌘B)"
            onClick={toggleSidebar}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path
                d="M1 3h12M1 7h12M1 11h7"
                stroke="currentColor"
                strokeWidth="1.25"
              />
            </svg>
          </button>
        }
      />
    </div>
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

const useActiveDocumentId = () =>
  useParams({ strict: false }).documentId ?? null;

/**
 * Keeps the URL and the focused pane's active tab in step. A new URL (a
 * link, Back, a deep link) opens its tab in the focused pane; a change of
 * focus or a closed tab moves the URL to what the focused pane now shows,
 * replacing the history entry rather than adding one.
 */
function useUrlSync() {
  const workspace = useWorkspace();
  const urlTab = useActiveTab();
  const stateTab = activeTab(useStore(workspace.tabs));
  const navigate = useNavigate();
  // What each side said when they last agreed; undefined until the first.
  const last = useRef<{ url?: string | null; state?: string | null }>({});
  useEffect(() => {
    if (urlTab !== last.current.url) {
      last.current.url = urlTab;
      if (urlTab !== null && urlTab !== stateTab) {
        workspace.commands.showTab(urlTab);
      }
      last.current.state = urlTab ?? stateTab;
      return;
    }
    if (stateTab === last.current.state) return;
    last.current.state = stateTab;
    if (stateTab === urlTab) return;
    void navigate(
      stateTab
        ? { ...tabRoute(stateTab), replace: true }
        : { to: "/", replace: true },
    );
  }, [urlTab, stateTab, workspace, navigate]);
}

/** `⌘\` or `Ctrl+\` splits the focused pane to the right. */
function useSplitShortcut() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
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

const subscribeNothing = () => () => {};

/** Whether `query` matches, following changes. False where unsupported. */
function useMediaQuery(query: string): boolean {
  const list = useMemo(
    () =>
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia(query)
        : null,
    [query],
  );
  return useSyncExternalStore(
    list
      ? (listener) => {
          list.addEventListener("change", listener);
          return () => list.removeEventListener("change", listener);
        }
      : subscribeNothing,
    () => list?.matches ?? false,
  );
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
function Panes({
  message,
  setMessage,
  railToggle,
}: {
  message: Message | null;
  setMessage: SetMessage;
  railToggle: ReactNode;
}) {
  const workspace = useWorkspace();
  const state = useStore(workspace.tabs);
  const main = useRef<HTMLDivElement>(null);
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
    const tab = tabOfHref(link.getAttribute("href") ?? "");
    if (tab === null) return;
    event.preventDefault();
    event.stopPropagation();
    const pane = link.closest<HTMLElement>("[data-pane-id]")?.dataset.paneId;
    beside.open(tab, merged || pane === undefined ? {} : { paneId: pane });
  };
  return (
    <BesideContext value={beside}>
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
          />
        ))}
      </div>
    </BesideContext>
  );
}

/**
 * The tab a link's `href` names: a hash route (`#/doc/a`, `/#/talk?about=…`)
 * or a plain path. Null for a link to anything that isn't a tab.
 */
export function tabOfHref(href: string): string | null {
  const hash = href.indexOf("#");
  const route = hash === -1 ? href : href.slice(hash + 1);
  const query = route.indexOf("?");
  const path = query === -1 ? route : route.slice(0, query);
  const params = new URLSearchParams(query === -1 ? "" : route.slice(query));
  const search: { at?: string; about?: string } = {};
  const at = params.get("at");
  const about = params.get("about");
  if (at !== null) search.at = at;
  if (about !== null) search.about = about;
  return path.startsWith("/") ? tabOfPath(path, search) : null;
}

const paneOfState = (state: PanesState): PaneGroup =>
  state.panes.find((pane) => pane.id === state.activePaneId) ??
  (state.panes[0] as PaneGroup);

/**
 * What a tab edits in place, for the one-editor rule (`editorKeyOf`): a
 * document's tab its document, and a World tab on an article that
 * article's prose.
 */
function tabEditorKey(story: Story | null, tab: string | null): string | null {
  if (tab === null) return null;
  const at = worldTabAt(tab);
  if (at === null) return isSheetTab(tab) ? null : tab;
  const ref = parseRef(at);
  if (ref.isErr()) return null;
  const record = story === null ? ref.value : resolveRef(story, ref.value);
  return editorKeyOf(story, { record });
}

/**
 * The pane that edits prose shown in several (a document's, or an
 * article's, in either kind of tab): focused, else leftmost.
 */
function livePane(
  state: PanesState,
  story: Story | null,
  key: string,
): string | undefined {
  const showing = state.panes
    .filter((pane) => tabEditorKey(story, pane.active) === key)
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
  onSplit: (paneId: string) => void;
}) {
  const workspace = useWorkspace();
  const { bible } = useServices();
  const bibleState = useStore(bible.state);
  const story = bibleState.kind === "ready" ? bibleState.story : null;
  const focused = merged || pane.id === state.activePaneId;
  const tab = group.active;
  const documentId = tab !== null && !isSheetTab(tab) ? tab : null;
  const topic = tab !== null ? topicOfTab(tab) : null;
  const editorKey = tabEditorKey(story, tab);
  const live =
    editorKey === null ||
    merged ||
    livePane(state, story, editorKey) === pane.id;
  const info = (text: string) => setMessage({ kind: "info", text });
  const focus = () => {
    if (!merged) workspace.commands.focusPane(pane.id);
  };
  return (
    <PaneIdContext value={merged ? undefined : pane.id}>
      <section
        className="pane"
        aria-label={single ? "Sheets" : `Pane ${state.panes.indexOf(pane) + 1}`}
        data-pane-id={pane.id}
        data-focused={focused}
        style={{ flex }}
        onPointerDownCapture={focus}
        onFocusCapture={focus}
      >
        <header className="masthead">
          {railToggle}
          <TabStrip
            paneId={merged ? undefined : pane.id}
            group={group}
            focused={focused}
            onMessage={setMessage}
          />
          {documentId && <StoryTimeStamp active={documentId} />}
          <div className="masthead-controls">
            {topic && <NextTurnAction id={topic} className="button" />}
            <TalkAction tab={tab} />
            {documentId && live && <LayersControl documentId={documentId} />}
            {documentId && live && focused && (
              <GenerationShortcuts active={documentId} onInfo={info} />
            )}
            {!merged && (
              <button
                type="button"
                className="split-right"
                aria-keyshortcuts="Meta+\ Control+\"
                title={
                  tab === null
                    ? "Open a sheet to split it"
                    : canSplit
                      ? "Open this sheet again in a new pane to the right (⌘\\)"
                      : "There isn't room for another pane"
                }
                disabled={tab === null || !canSplit}
                onClick={() => onSplit(pane.id)}
              >
                Split right
              </button>
            )}
          </div>
        </header>
        {focused && (
          <div className="notices" aria-live="polite">
            <Notices />
            <BibleNotice />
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
        <div className="page">
          <SheetView
            tab={tab}
            paneId={merged ? undefined : pane.id}
            live={live}
          />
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
  const topic = topicOfTab(tab);
  if (topic !== null) return <TopicPage key={topic} topicId={topic} />;
  const at = worldTabAt(tab);
  if (at !== null) return <WorldPage at={at} live={live} />;
  if (tab === INBOX_TAB) return <InboxPage />;
  if (tab === CLOSED_TOPICS_TAB) return <ClosedTopicsPage />;
  if (tab === OPEN_TOPICS_TAB) return <OpenTopicsPage />;
  const about = talkSubjectOfTab(tab);
  if (about !== null) return <TalkPage key={about} subject={about} />;
  if (tab === SETTINGS_TAB) return <SettingsPage />;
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

function CloseIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M2 2l6 6M8 2L2 8" stroke="currentColor" strokeWidth="1.25" />
    </svg>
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
  const { workspace, manuscript, generation, talk, bible } = useServices();
  const topics = useStore(talk.topics);
  const nameOf = useDocumentName();
  const state = useStore(manuscript.state);
  const story = useStore(bible.state);
  // Documents whose last close failed with unsaved changes.
  const failedCloses = useRef(new Set<string>());
  const titleOf = (id: string) => {
    if (id === INBOX_TAB) return "World inbox";
    if (id === CLOSED_TOPICS_TAB) return "Resolved and archived";
    if (id === OPEN_TOPICS_TAB) return "Open topics";
    const about = talkSubjectOfTab(id);
    if (about !== null) {
      return talkPageTitle(story.kind === "ready" ? story.story : null, about);
    }
    if (id === SETTINGS_TAB) return "Settings";
    const topic = topicOfTab(id);
    if (topic !== null) {
      return topics.find((t) => t.id === topic)?.title ?? "New topic";
    }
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
      // A topic never sent is discarded with its tab; a running turn stops.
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

  return (
    <nav className="tab-strip" aria-label="Open tabs">
      {group.open.map((id) => {
        const scene = sceneOf(id);
        const isActive = id === group.active;
        const article =
          story.kind === "ready"
            ? articleOfDocument(story.story, id)
            : undefined;
        const crumb =
          worldTabAt(id) !== null
            ? "World"
            : id === SETTINGS_TAB || talkSubjectOfTab(id) !== null
              ? ""
              : isSheetTab(id)
                ? "Talk"
                : scene
                  ? scene.chapterTitle
                  : article && story.kind === "ready"
                    ? `World › ${articleKindLabel(story.story, article.ref)}`
                    : "";
        const current = isActive && focused;
        return (
          <div
            key={id}
            className="tab"
            data-active={isActive}
            data-current={current ? "" : undefined}
          >
            <Link
              {...tabRoute(id)}
              aria-current={current ? "page" : undefined}
              onClick={() => workspace.commands.selectTab(id)}
            >
              {isActive && crumb && <span className="crumb">{crumb} › </span>}
              <span className="tab-title">
                {scene && isActive ? `${scene.position} ` : ""}
                {titleOf(id)}
              </span>
            </Link>
            <button
              type="button"
              className="tab-close"
              aria-label={`Close ${titleOf(id)}`}
              onClick={() => void close(id)}
            >
              <CloseIcon />
            </button>
          </div>
        );
      })}
    </nav>
  );
}

/**
 * When the scene is: from the story bible when the document is a bible
 * scene's prose and the bible places it, else from the outline's timeline.
 */
function StoryTimeStamp({ active }: { active: string | null }) {
  const { manuscript, bible } = useServices();
  const state = useStore(manuscript.state);
  const bibleState = useStore(bible.state);
  const fromBible = useMemo(
    () =>
      active !== null && bibleState.kind === "ready"
        ? bibleScene(bibleState.story, active)
        : null,
    [bibleState, active],
  );
  if (!active) return null;
  const scene =
    state.kind === "ready" ? state.view.scenes.get(active) : undefined;
  if (fromBible?.stamp) {
    return (
      <p className="stamp">
        <span className="visually-hidden">Story time: </span>
        {fromBible.stamp.text}
        {fromBible.stamp.inferred && (
          <span className="stamp-inferred">inferred</span>
        )}
      </p>
    );
  }
  if (!fromBible && !scene) return null;
  if (!scene?.time) {
    return (
      <p className="stamp stamp-undated">
        <span className="visually-hidden">Story time: </span>Not yet placed in
        time
      </p>
    );
  }
  return (
    <p className="stamp">
      <span className="visually-hidden">Story time: </span>
      {formatStoryTime(scene.time)}
      {scene.time.authority.level === "inferred" && (
        <span className="stamp-inferred">inferred</span>
      )}
    </p>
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
    if (refocus) buttonRef.current?.focus();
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
        className="layers-button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        aria-keyshortcuts="L"
        onClick={() => setOpen((current) => !current)}
      >
        {active.length > 0 ? `Layers · ${active.length}` : "Layers"}
        {active.map((layer) => (
          <span
            key={layer}
            className="layers-dot"
            data-layer={layer}
            aria-hidden="true"
          />
        ))}
        <span className="layers-caret" aria-hidden="true">
          ▾
        </span>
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
  const { generation } = useServices();
  const { fire, unavailable } = useGenerateActions(active);
  // The listener stays; what it acts on is read when a key is pressed.
  const latest = useRef({ fire, unavailable, onInfo });
  latest.current = { fire, unavailable, onInfo };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const shortcut = shortcutOf(event);
      const sheet =
        event.target instanceof Element ? event.target.closest(".sheet") : null;
      if (!shortcut || !sheet) return;
      const { fire, unavailable, onInfo } = latest.current;
      const slip = generation.slip.get();
      const slipShown = slip?.documentId === active;
      switch (shortcut) {
        case "generate": {
          event.preventDefault();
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
  }, [generation, active]);
  return null;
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
      {state.kind === "ready" &&
        " The World inspector shows the bible as last read."}{" "}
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
        <p className="notice">
          Demiurge is open in another tab, so this tab is read-only. Close the
          other tab and reload to edit here.
        </p>
      )}
      {role === "unguarded" && (
        <p className="notice">
          This browser can't stop two tabs editing at once. Keep Demiurge open
          in one tab only, or one tab's changes will overwrite the other's.
        </p>
      )}
      {storage === "indexeddb" && persistence !== "granted" && (
        <p className="notice">
          {persistence === "refused"
            ? "The browser refused persistent storage."
            : "This browser doesn't offer persistent storage."}{" "}
          It may delete this world when the disk is low.
        </p>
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
