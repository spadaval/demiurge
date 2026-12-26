import { parseHref } from "@tanstack/history";
import {
  createBrowserHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  type RouterHistory,
  redirect,
} from "@tanstack/react-router";
import { isScratchpadId } from "~/story/scratchpad-id";
import { activeTab } from "~/workspace/tabs";
import type { Workspace } from "~/workspace/workspace";
import { isSettingsSection, type SettingsSection } from "./settings-sections";
import { Shell } from "./shell";
import { tabRoute } from "./tab-routes";

interface RouterContext {
  readonly workspace: Workspace;
}

/**
 * The URL names the active tab (`tab-routes.ts`). The shell
 * renders the page from the tabs and keeps the two in step, so the
 * routes below render nothing themselves: they are the addresses of tabs,
 * for links, deep links, Back and Forward.
 */
const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Shell,
});

/** With no tab in the URL, return to the active tab, if any. */
const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: ({ context }) => {
    const active = activeTab(context.workspace.tabs.get());
    if (active) throw redirect(tabRoute(active));
  },
});

/** A document. */
const documentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/doc/$documentId",
  beforeLoad: ({ params }) => {
    if (isScratchpadId(params.documentId))
      throw redirect({ to: "/scratchpad" });
  },
});

/*
 * Conversations had pages of their own before the co-author's sidebar. Their
 * addresses are kept for old links and bookmarks: the frame opens the
 * conversation in the sidebar and goes on to a page (`useCoAuthorFrame`).
 */

/** One conversation, before the sidebar. */
const topicRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/topic/$topicId",
});

/** A story tree. */
const treeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/tree/$treeId",
});

/** How a document got here, or with `block`, one paragraph of it. */
const historyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/history/$documentId",
  validateSearch: (search: Record<string, unknown>): { block?: string } =>
    typeof search.block === "string" ? { block: search.block } : {},
});

/** The conversations a model raised, before the sidebar. */
const inboxRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/inbox",
});

/** Resolved and archived conversations, before the sidebar. */
const closedTopicsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/topics/closed",
});

/** Settings, opened at `section` when one is named. */
const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings",
  validateSearch: (
    search: Record<string, unknown>,
  ): { section?: SettingsSection } =>
    isSettingsSection(search.section) ? { section: search.section } : {},
});

/** The open conversations, before the sidebar. */
const openTopicsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/topics",
});

/** Those about one thing, named by `about` as a ref, before the sidebar. */
const talkRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/talk",
  validateSearch: (search: Record<string, unknown>): { about?: string } =>
    typeof search.about === "string" ? { about: search.about } : {},
});

/** The model settings' old address: Settings at Providers. */
const modelRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/model",
  beforeLoad: () => {
    throw redirect({ to: "/settings", search: { section: "models" } });
  },
});

/**
 * The World tab: an inspector view or a bible record, named by `at` (a
 * view's ID, such as `timeline` or `etudes`, or a ref, such as `drive:keep-light`).
 */
const worldRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/world",
  validateSearch: (search: Record<string, unknown>): { at?: string } =>
    typeof search.at === "string" ? { at: search.at } : {},
});

const routeTree = rootRoute.addChildren([
  ...(["/book", "/chapter"] as const).map((path) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path,
      validateSearch: (search: Record<string, unknown>): { id?: string } =>
        typeof search.id === "string" ? { id: search.id } : {},
    }),
  ),
  homeRoute,
  createRoute({ getParentRoute: () => rootRoute, path: "/overview" }),
  createRoute({ getParentRoute: () => rootRoute, path: "/scratchpad" }),
  createRoute({ getParentRoute: () => rootRoute, path: "/trash" }),
  documentRoute,
  topicRoute,
  treeRoute,
  historyRoute,
  inboxRoute,
  closedTopicsRoute,
  settingsRoute,
  openTopicsRoute,
  talkRoute,
  modelRoute,
  worldRoute,
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/folder",
    validateSearch: (search: Record<string, unknown>): { id?: string } =>
      typeof search.id === "string" ? { id: search.id } : {},
  }),
]);

// The outer query selects the world and launch mode. TanStack's default
// hash history appends it to the route query, changing e.g. a Talk subject.
function createTabHistory() {
  return createBrowserHistory({
    parseLocation: () =>
      parseHref(window.location.hash.slice(1) || "/", window.history.state),
    createHref: (href) =>
      `${window.location.pathname}${window.location.search}#${href}`,
  });
}

export function createAppRouter(
  workspace: Workspace,
  history: RouterHistory = createTabHistory(),
) {
  return createRouter({ routeTree, history, context: { workspace } });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
