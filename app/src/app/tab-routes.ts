/**
 * Where each kind of tab lives in the URL, both ways: a document's tab is
 * `/doc/<id>`, and a sheet's tab (`workspace/tabs.ts`) is its own route.
 * The URL names the focused pane's active tab.
 */

import { useRouterState } from "@tanstack/react-router";
import { sheetName, sheetTab, worldTab, worldTabAt } from "~/workspace/tabs";

export const INBOX_TAB = sheetTab("inbox");
export const CLOSED_TOPICS_TAB = sheetTab("topics/closed");
/** The Settings sheet. */
export const SETTINGS_TAB = sheetTab("settings");
export const topicTab = (topicId: string) => sheetTab(`topic/${topicId}`);
export { worldTab, worldTabAt };

/** The topic a tab holds, if it holds one. */
export function topicOfTab(tab: string): string | null {
  const name = sheetName(tab);
  return name?.startsWith("topic/") ? name.slice("topic/".length) : null;
}

/** A tab's route, as `navigate`, `Link` and `redirect` take it. */
export function tabRoute(tab: string) {
  const topicId = topicOfTab(tab);
  if (topicId !== null) {
    return { to: "/topic/$topicId", params: { topicId } } as const;
  }
  const at = worldTabAt(tab);
  if (at !== null) return { to: "/world", search: { at } } as const;
  if (tab === INBOX_TAB) return { to: "/inbox" } as const;
  if (tab === CLOSED_TOPICS_TAB) return { to: "/topics/closed" } as const;
  if (tab === SETTINGS_TAB) return { to: "/settings" } as const;
  return { to: "/doc/$documentId", params: { documentId: tab } } as const;
}

/** The World lens's default view, shown by `/world` with no `at`. */
const WORLD_DEFAULT = "cast";

/**
 * The tab of a location, or null for one that isn't a tab (`/`). `search`
 * is the location's parsed search, for the World lens's `at`.
 */
export function tabOfPath(
  path: string,
  search: { readonly at?: unknown } = {},
): string | null {
  const [, first, second] = path.split("/").map(decodeURIComponent);
  if (first === "doc" && second) return second;
  if (first === "topic" && second) return topicTab(second);
  if (first === "inbox") return INBOX_TAB;
  if (first === "topics" && second === "closed") return CLOSED_TOPICS_TAB;
  // `/model` redirects to Settings; it is its tab too while it does.
  if (first === "settings" || first === "model") return SETTINGS_TAB;
  if (first === "world") {
    return worldTab(typeof search.at === "string" ? search.at : WORLD_DEFAULT);
  }
  return null;
}

/** The tab the URL shows. */
export const useActiveTab = (): string | null =>
  useRouterState({
    select: (state) =>
      tabOfPath(
        state.location.pathname,
        state.location.search as { readonly at?: unknown },
      ),
  });
