import {
  defaultParseSearch,
  Link,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import {
  ArrowRightToLine,
  ChevronsUpDown,
  CircleX,
  Download,
  House,
  Layers,
  MessageSquare,
  PanelLeftOpen,
  PanelRightOpen,
  Pin,
  Search,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  type Dispatch,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type SetStateAction,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { shortcutOf } from "~/generate/shortcuts";
import {
  LAYER_LABELS,
  type LayerId,
  layersForScene,
  speakerTints,
} from "~/layers/model";
import { isScratchpadId } from "~/story/scratchpad-id";
import { articleOfDocument } from "~/story/store";
import { isRaised } from "~/talk/inbox";
import { treeName } from "~/trees/path";
import { activeTab, isSheetTab, SCRATCHPAD_TAB } from "~/workspace/tabs";
import type { CommandError } from "~/workspace/workspace";
import { TalkAction } from "./anchored-talk";
import {
  CO_AUTHOR_KEY,
  CoAuthor,
  CoAuthorStatus,
  focusThePage,
} from "./co-author-view";
import { ContainerPage } from "./container-page";
import { DocumentHistoryPage } from "./document-history-page";
import { dropIndex, useRowDrag } from "./drag";
import { describeCommandError } from "./environment";
import { FindButton, FindControl } from "./find-dialog";
import { keepFocus } from "./focus-keeper";
import { FolderPage } from "./folder-page";
import { SheetTab } from "./form-drafts";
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
import { holdReadingLine } from "./reading-line";
import { SceneCreationProblem } from "./scene-create";
import { ScratchpadPage } from "./scratchpad";
import { SettingsControl } from "./settings";
import { useStorageAtRisk } from "./storage-notice";
import { StoryTreePage } from "./story-tree-page";
import {
  containerOfTab,
  conversationOfPath,
  folderOfTab,
  historyOfTab,
  OVERVIEW_TAB,
  TRASH_TAB,
  tabOfPath,
  tabRoute,
  treeOfTab,
  useActiveTab,
  worldTabAt,
} from "./tab-routes";
import { TrashPage } from "./trash-page";
import { TabIcon } from "./view-icons";

/** A message for the writer: an error, or a note about what isn't built yet. */
type Message =
  | { readonly kind: "error"; readonly error: CommandError }
  | { readonly kind: "info"; readonly text: string };

type SetMessage = Dispatch<SetStateAction<Message | null>>;

/**
 * The workspace frame (.impeccable/surfaces/writing-workspace.md): the
 * sidebar beside the page. The page has its tab strip, the active sheet's
 * controls, the notices, and the sheet itself.
 */
export function Shell() {
  const [message, setMessage] = useState<Message | null>(null);
  const { sidebar, appUpdate, workspace } = useServices();
  const { worldId } = workspace;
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
  useUrlSync();
  useEffect(keepFocus, []);
  /** `⌘B` and the toggles: collapse on a wide screen, the drawer on a narrow. */
  const toggled = useRef(false);
  const toggleSidebar = () => {
    toggled.current = true;
    if (narrow) setRailOpen(!railOpen);
    else sidebar.setCollapsed(!sidebar.get().collapsed);
  };
  useShortcut("b", toggleSidebar);
  const { open: coAuthorOpen } = useCoAuthorFrame(href);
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
    document.querySelector<HTMLElement>(".pane")?.focus();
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
  const onLink = useNewTabClick();
  const closeDrawer = () => {
    if (sidebar.drawer.get()) setRailOpen(false);
  };
  return (
    <HistoryControl>
      <div
        className="workspace"
        inert={departing || undefined}
        data-rail-open={narrow && railOpen ? "" : undefined}
        data-rail-collapsed={collapsed ? "" : undefined}
        data-co-author={coAuthorOpen ? "" : undefined}
        onClickCapture={onLink}
        onAuxClickCapture={onLink}
      >
        {narrow && railOpen && (
          <button
            type="button"
            className="drawer-shade"
            aria-label="Close sidebar"
            onClick={toggleSidebar}
          />
        )}
        <FindControl key={worldId} closeDrawer={closeDrawer}>
          <Rail
            onCollapse={toggleSidebar}
            onNavigate={narrow ? followRailLink : undefined}
          />
          <PageArea
            message={message}
            setMessage={setMessage}
            railBeside={!narrow && !collapsed}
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
          <CoAuthor />
        </FindControl>
        <CoAuthorStatus />
        <SettingsControl />
      </div>
    </HistoryControl>
  );
}

/** The sidebar leaves the grid for a drawer at this width (DESIGN.md). */
const DRAWER_QUERY = "(max-width: 1180px)";

/** Too narrow for two columns, the co-author covers the page. */
const COVER_QUERY = "(max-width: 699px)";

/**
 * The co-author's place in the frame: its key, the addresses conversations
 * had before the sidebar, and the page beside it, which takes another width
 * when the sidebar opens or closes with the line being read still in sight.
 */
function useCoAuthorFrame(href: string) {
  const { coAuthor, workspace } = useServices();
  const { open } = useStore(coAuthor.state);
  const navigate = useNavigate();
  const settle = useRef<(() => void) | null>(null);
  useEffect(() => {
    let was = coAuthor.state.get().open;
    // Told before React draws, so the page still has its old width.
    return coAuthor.state.subscribe(() => {
      if (coAuthor.state.get().open === was) return;
      was = !was;
      settle.current = holdReadingLine(document.querySelector(".page"));
    });
  }, [coAuthor]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once the frame has its new columns
  useLayoutEffect(() => {
    settle.current?.();
    settle.current = null;
  }, [open]);
  useShortcut("j", () => {
    const inside = document.activeElement?.closest("#co-author");
    if (inside) {
      coAuthor.setOpen(false);
      focusThePage();
      return;
    }
    coAuthor.setOpen(true);
    coAuthor.wantsCaret.set(true);
  });
  const last = useRef(href);
  useEffect(() => {
    if (last.current === href) return;
    const { path, search } = routeOfHref(last.current);
    last.current = href;
    // An old address opened the co-author, and gives way to a page behind it.
    if (conversationOfPath(path, search)) return;
    // The page it covers is the one the writer just asked for.
    if (window.matchMedia?.(COVER_QUERY).matches) coAuthor.setOpen(false);
  }, [href, coAuthor]);
  useEffect(() => {
    const { path, search } = routeOfHref(href);
    const old = conversationOfPath(path, search);
    if (!old) return;
    coAuthor.showOld(old);
    const tab = activeTab(workspace.tabs.get());
    void navigate({
      ...(tab ? tabRoute(tab) : { to: "/" }),
      replace: true,
    });
  }, [href, coAuthor, workspace, navigate]);
  return { open };
}

/** Opens the co-author from the page's head, at the corner it closes from. */
function CoAuthorButton() {
  const { coAuthor, talk } = useServices();
  const { open } = useStore(coAuthor.state);
  const raised = useStore(talk.topics).filter(isRaised).length;
  const works = useStore(talk.running).size > 0;
  if (open) return null;
  const said = [
    "Co-author",
    works && "working",
    raised > 0 && `${raised} raised`,
  ].filter(Boolean);
  return (
    <button
      type="button"
      className="button button-ghost button-small co-author-show"
      aria-label={said.join(", ")}
      aria-expanded={false}
      title={`Open the co-author (${CO_AUTHOR_KEY})`}
      onClick={() => {
        coAuthor.setOpen(true);
        // On glass it would bring the keyboard up over what was opened.
        if (!window.matchMedia?.("(pointer: coarse)").matches)
          coAuthor.wantsCaret.set(true);
      }}
    >
      <PanelRightOpen size={16} aria-hidden="true" />
      <span className="co-author-show-name">Co-author</span>
      {works ? (
        <span className="doing-mark" aria-hidden="true" />
      ) : (
        // The mark the conversation has in the list. A number would read as
        // the one beside Discuss does, which counts something else.
        raised > 0 && <span className="raised-mark" aria-hidden="true" />
      )}
    </button>
  );
}

/**
 * `⌘` or `Ctrl` with `key`, from anywhere. It is heard in the capture phase,
 * before the prose editor or a field sees it, and the editor binds nothing to
 * the keys used here (`documentPlugins`).
 */
function useShortcut(key: string, toggle: () => void) {
  const latest = useRef(toggle);
  latest.current = toggle;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if (event.key.toLowerCase() !== key) return;
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey)
        return;
      event.preventDefault();
      latest.current();
    };
    document.addEventListener("keydown", onKeyDown, { capture: true });
    return () =>
      document.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [key]);
}

/**
 * Keeps the URL and the active tab in step. A new URL (a link, Back, a deep
 * link) opens its tab; a closed tab moves the URL to what the page now
 * shows, replacing the history entry rather than adding one.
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
      if (urlTab !== null && urlTab !== stateTab)
        workspace.commands.showTab(urlTab);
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

/**
 * `⌘`-click, `Ctrl`-click or middle click on a link to a page of this world
 * opens it in a new tab and leaves the page as it is, as a browser would.
 * Left to the browser, it would open a second copy of the app, which can only
 * read. Settings is no tab, so its links open it as an ordinary click does.
 */
function useNewTabClick() {
  const workspace = useWorkspace();
  const navigate = useNavigate();
  return (event: ReactMouseEvent) => {
    const middle = event.type === "auxclick";
    if (middle ? event.button !== 1 : !(event.metaKey || event.ctrlKey)) return;
    if (event.altKey || !(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>("a[href]");
    // A middle click on a tab closes it.
    if (!link || link.target === "_blank") return;
    if (middle && link.closest(".tab-strip")) return;
    const { path, search } = routeOfHref(link.getAttribute("href") ?? "");
    const tab = path.startsWith("/") ? tabOfPath(path, search) : null;
    if (tab === null && path !== "/settings") return;
    event.preventDefault();
    event.stopPropagation();
    if (tab === null) {
      void navigate({ to: "/settings", search });
      return;
    }
    const { showTab, keepTab } = workspace.commands;
    if (activeTab(workspace.tabs.get()) === null) {
      // The home page of a world with no tabs open: it needs one to stay on.
      showTab(OVERVIEW_TAB);
      keepTab(OVERVIEW_TAB);
    }
    showTab(tab, { background: true });
    keepTab(tab);
  };
}

/** The route a link's `href` names: a hash route (`#/doc/a`) or a plain path. */
function routeOfHref(href: string) {
  const hash = href.indexOf("#");
  const route = hash === -1 ? href : href.slice(hash + 1);
  const query = route.indexOf("?");
  const path = query === -1 ? route : route.slice(0, query);
  // Decode exactly as the router does on an ordinary click. It quotes
  // strings that would otherwise parse as JSON (for example, the ID "true").
  const search = defaultParseSearch(query === -1 ? "" : route.slice(query));
  return { path, search };
}

/** The page: its head with the tabs, the notices, and the active tab's sheet. */
function PageArea({
  message,
  setMessage,
  railToggle,
  railBeside,
}: {
  message: Message | null;
  setMessage: SetMessage;
  railToggle: ReactNode;
  /** The sidebar stands beside the page, with a Find of its own. */
  railBeside: boolean;
}) {
  const workspace = useWorkspace();
  const tab = activeTab(useStore(workspace.tabs));
  const documentId = tab !== null && !isSheetTab(tab) ? tab : null;
  const keep = () => {
    if (tab !== null) workspace.commands.keepTab(tab);
  };
  // A link can be inside editable prose. Following it is still browsing,
  // as are Overview's buttons. Keyboard activation also dispatches a click.
  const interact = (event: ReactMouseEvent) => {
    const target = event.target;
    if (
      tab === OVERVIEW_TAB ||
      !(target instanceof Element) ||
      target.closest("a[href]") ||
      // Its change keeps the tab. See `onChange` below.
      (event.type === "click" &&
        target.matches("input[type=radio], input[type=checkbox]"))
    )
      return;
    if (
      target.closest(
        "input, textarea, select, [contenteditable=true], .prose",
      ) ||
      (event.type === "click" &&
        target.closest("button, summary, [role=button]"))
    )
      keep();
  };
  const info = (text: string) => setMessage({ kind: "info", text });
  const [frame, setFrame] = useState<HTMLElement | null>(null);
  return (
    <section className="pane" tabIndex={-1} aria-label="Sheets">
      <header className="masthead">
        {railToggle}
        <TabStrip onMessage={setMessage} />
        <div className="masthead-controls" onClickCapture={keep}>
          <TalkAction tab={tab} />
          {documentId && <LayersControl documentId={documentId} />}
          {documentId && (
            <GenerationShortcuts active={documentId} onInfo={info} />
          )}
          {!railBeside && <FindButton />}
          <PaneMenu />
        </div>
        <CoAuthorButton />
      </header>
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
            <SheetTab value={tab}>
              <SheetView tab={tab} />
            </SheetTab>
          </div>
        </PageFrameContext>
      </div>
    </section>
  );
}

/** The sheet a tab holds. */
function SheetView({ tab }: { tab: string | null }) {
  if (tab === null) return <HomePage />;
  if (tab === SCRATCHPAD_TAB) return <ScratchpadPage />;
  const container = containerOfTab(tab);
  if (container) return <ContainerPage key={tab} {...container} />;
  const folderId = folderOfTab(tab);
  if (folderId !== null) return <FolderPage key={folderId} id={folderId} />;
  const tree = treeOfTab(tab);
  if (tree !== null) return <StoryTreePage key={tree} id={tree} />;
  const at = worldTabAt(tab);
  if (at !== null) return <WorldPage at={at} />;
  if (tab === TRASH_TAB) return <TrashPage />;
  const history = historyOfTab(tab);
  if (history !== null) return <DocumentHistoryPage key={tab} {...history} />;
  if (isSheetTab(tab)) return <HomePage />;
  return <DocumentPage key={tab} documentId={tab} />;
}

/** True for the error of a close of `id` that failed with unsaved changes. */
const isFailedClose = (message: Message | null, id: string) =>
  message?.kind === "error" &&
  message.error.kind === "unsaved" &&
  message.error.documentId === id;

/** The open tabs. */
function TabStrip({ onMessage }: { onMessage: SetMessage }) {
  const { workspace, manuscript, generation, bible, home, trees } =
    useServices();
  const storyTrees = useStore(trees.state);
  const worldName = useStore(home.name) ?? "World home";
  const tabs = useStore(workspace.tabs);
  const nameOf = useDocumentName();
  const state = useStore(manuscript.state);
  const story = useStore(bible.state);
  // Documents whose last close failed with unsaved changes.
  const failedCloses = useRef(new Set<string>());
  const titleOf = (id: string) => {
    if (id === SCRATCHPAD_TAB) return "Scratchpad";
    if (id === OVERVIEW_TAB) return worldName;
    if (id === TRASH_TAB) return "Trash";
    const history = historyOfTab(id);
    if (history !== null) {
      const name = isScratchpadId(history.documentId)
        ? "Scratchpad"
        : nameOf(history.documentId);
      const what = history.block === undefined ? "History" : "Paragraph";
      return name === undefined ? what : `${what}: ${name || "Untitled"}`;
    }
    const treeId = treeOfTab(id);
    if (treeId !== null) {
      const tree =
        storyTrees.kind === "ready"
          ? storyTrees.trees.trees.find((each) => each.id === treeId)
          : undefined;
      return tree ? treeName(tree) : "Story tree";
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

  const close = async (id: string, retried = false): Promise<void> => {
    if (isSheetTab(id)) {
      await workspace.commands.closeTab(id);
      return;
    }
    // A generation writes into the document until it ends: end it first,
    // keeping what arrived, so closing saves all of it.
    await generation.stop(id);
    if (generation.slip.get()?.documentId === id) generation.closeSlip();
    const closed = await workspace.commands.closeTab(id);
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
  /** What a tab's right-click offers; closing always goes through `close`. */
  const tabMenu = (id: string, index: number, preview: boolean) =>
    menuItems(
      preview && {
        label: "Keep open",
        icon: Pin,
        run: () => workspace.commands.keepTab(id),
      },
      SEPARATOR,
      { label: "Close", icon: X, run: () => void close(id) },
      {
        label: "Close others",
        icon: CircleX,
        disabled: tabs.open.length < 2,
        run: () => void closeAll(tabs.open.filter((other) => other !== id)),
      },
      {
        label: "Close to the right",
        icon: ArrowRightToLine,
        disabled: index === tabs.open.length - 1,
        run: () => void closeAll(tabs.open.slice(index + 1)),
      },
    );

  const dnd = useRowDrag<string>();
  const strip = useRef<HTMLElement>(null);
  useEffect(() => {
    const bar = strip.current;
    if (!tabs.active || !bar) return;
    const reveal = () =>
      bar
        .querySelector<HTMLElement>(".tab[data-active=true]")
        ?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
    reveal();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(reveal);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [tabs.active]);
  return (
    <>
      <nav
        className="tab-strip"
        aria-label="Open tabs"
        ref={strip}
        {...dnd.drop("inside", (id) =>
          workspace.commands.moveTab(id, tabs.open.length - 1),
        )}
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
        {!tabs.open.length && (
          <span className="overview-tab">
            <House size={16} aria-hidden="true" />
            <span className="tab-title" title={worldName}>
              {worldName}
            </span>
          </span>
        )}
        {tabs.open.map((id, index) => {
          const scene = sceneOf(id);
          const isActive = id === tabs.active;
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
                : isSheetTab(id)
                  ? ""
                  : scene
                    ? scene.chapterTitle
                    : article && story.kind === "ready"
                      ? `World › ${articleKindLabel(story.story, article.ref)}`
                      : "";
          const preview = tabs.preview === id;
          const keep = () => workspace.commands.keepTab(id);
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
              {...dnd.drop("x", (moved, after) =>
                workspace.commands.moveTab(
                  moved,
                  dropIndex(tabs.open.indexOf(moved), index, after),
                ),
              )}
              data-active={isActive}
              data-preview={preview ? "" : undefined}
            >
              <Link
                {...tabRoute(id)}
                {...dnd.drag(id)}
                onDoubleClick={preview ? keep : undefined}
                aria-description={hint}
                title={
                  [crumb, titleOf(id)].filter(Boolean).join(" › ") +
                  (hint ? ` · ${hint}` : "") +
                  " · Drag or use Alt + ← / → to reorder."
                }
                onKeyDown={(e) => {
                  if (preview && isActive && e.key === "Enter" && !e.repeat)
                    keep();
                  if (
                    !e.altKey ||
                    e.shiftKey ||
                    (e.key !== "ArrowLeft" && e.key !== "ArrowRight")
                  )
                    return;
                  e.preventDefault();
                  workspace.commands.moveTab(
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
                aria-current={isActive ? "page" : undefined}
                onClick={() => workspace.commands.showTab(id)}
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
      {/* A narrow page's strip shows the active tab alone. */}
      {tabs.open.length > 1 && (
        <MenuButton
          label={`Open tabs (${tabs.open.length})`}
          className="button button-ghost button-small tabs-button"
          icon={ChevronsUpDown}
          items={() =>
            tabs.open.map((id, i) => ({
              label: titleOf(id),
              checked: id === tabs.active,
              // The tab's own link, so a choice here is that tab's click.
              run: () =>
                strip.current
                  ?.querySelectorAll<HTMLElement>(".tab > a")
                  [i]?.click(),
            }))
          }
        >
          <span className="count">{tabs.open.length}</span>
        </MenuButton>
      )}
    </>
  );
}

/**
 * The head's controls as one "⋯", where the page is too narrow to show them.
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
 * from anywhere in the page but the prose and its fields.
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
    // On a narrow page the button is folded into the head's "⋯".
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

  // `L` in the page, outside the prose and any field, opens it.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key.toLowerCase() !== "l") return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (!target.closest(".pane")) return;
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
          workspace.commands.keepTab(active);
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
  const { role, persistence } = useEnvironment();
  const connection = useStore(workspace.connection.status);
  const { storageNotice } = useServices();
  const atRisk = useStorageAtRisk();
  const away = useStore(storageNotice);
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
      {atRisk && !away && (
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
          <Link to="/settings" search={{ section: "worlds" }}>
            <Download size={15} aria-hidden="true" />
            Back up world
          </Link>
          <button
            type="button"
            className="notice-dismiss"
            title="Settings, Worlds still says it"
            onClick={storageNotice.putAway}
          >
            Dismiss
          </button>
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
