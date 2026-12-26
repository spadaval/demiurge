/**
 * Where each kind of tab lives in the URL, both ways: a document's tab is
 * `/doc/<id>`, and a sheet's tab (`workspace/tabs.ts`) is its own route.
 * The URL names the active tab.
 */

import { useRouterState } from "@tanstack/react-router";
import { isScratchpadId } from "~/story/scratchpad-id";
import { parseTarget, type TopicTarget } from "~/talk/scope";
import {
  SCRATCHPAD_TAB,
  sheetName,
  sheetTab,
  worldTab,
  worldTabAt,
} from "~/workspace/tabs";

export const OVERVIEW_TAB = sheetTab("overview");
/** The Trash sheet: removed writing, and Restore for each. */
export const TRASH_TAB = sheetTab("trash");
/** Folder IDs stay whole, including legacy slashes and colons. */
export const folderTab = (id: string) => sheetTab(`folder/${id}`);
export function folderOfTab(tab: string): string | null {
  const name = sheetName(tab);
  return name?.startsWith("folder/") ? name.slice("folder/".length) : null;
}
export type ContainerKind = "book" | "chapter";
export const containerTab = (kind: ContainerKind, id: string) =>
  sheetTab(`${kind}/${id}`);
export function containerOfTab(
  tab: string,
): { kind: ContainerKind; id: string } | null {
  const name = sheetName(tab);
  for (const kind of ["book", "chapter"] as const)
    if (name?.startsWith(`${kind}/`))
      return { kind, id: name.slice(kind.length + 1) };
  return null;
}
/** A story tree's page. */
export const treeTab = (id: string) => sheetTab(`tree/${id}`);
export function treeOfTab(tab: string): string | null {
  const name = sheetName(tab);
  return name?.startsWith("tree/") ? name.slice("tree/".length) : null;
}
/** The history of a document, or of one paragraph of it. */
export const historyTab = (documentId: string, block?: string) =>
  sheetTab(
    `history/${[documentId, ...(block === undefined ? [] : [block])]
      .map(encodeURIComponent)
      .join("/")}`,
  );
export function historyOfTab(
  tab: string,
): { readonly documentId: string; readonly block?: string } | null {
  const name = sheetName(tab);
  if (!name?.startsWith("history/")) return null;
  const [documentId = "", block] = name
    .slice("history/".length)
    .split("/")
    .map(decodeURIComponent);
  return { documentId, ...(block === undefined ? {} : { block }) };
}

/** What an address or a tab from before the co-author's sidebar led to. */
export interface OldConversation {
  /** The conversation it showed; null for a list of them. */
  readonly topic: string | null;
  /** What that list was about, when it was about one thing. */
  readonly about: TopicTarget | null;
}

/** The conversations a tab showed before they had the sidebar. */
export function conversationOfTab(tab: string): OldConversation | null {
  const name = sheetName(tab);
  if (name?.startsWith("topic/"))
    return { topic: name.slice("topic/".length), about: null };
  if (name?.startsWith("talk/"))
    return { topic: null, about: parseTarget(name.slice("talk/".length)) };
  return name === "topics" || name === "topics/closed" || name === "inbox"
    ? { topic: null, about: null }
    : null;
}

/** The same for an address: `/topic/<id>`, `/talk?about=<ref>`, `/inbox`. */
export function conversationOfPath(
  path: string,
  search: { readonly about?: unknown } = {},
): OldConversation | null {
  const [, first, second] = path.split("/").map(decodeURIComponent);
  if (first === "topic" && second) return { topic: second, about: null };
  if (first === "talk")
    return {
      topic: null,
      about:
        typeof search.about === "string" ? parseTarget(search.about) : null,
    };
  return first === "topics" || first === "inbox"
    ? { topic: null, about: null }
    : null;
}
export { worldTab, worldTabAt };

/** A tab's route, as `navigate`, `Link` and `redirect` take it. */
export function tabRoute(tab: string) {
  const container = containerOfTab(tab);
  if (container)
    return {
      to: container.kind === "book" ? "/book" : "/chapter",
      search: { id: container.id },
    } as const;
  const folderId = folderOfTab(tab);
  if (folderId !== null)
    return { to: "/folder", search: { id: folderId } } as const;
  const treeId = treeOfTab(tab);
  if (treeId !== null)
    return { to: "/tree/$treeId", params: { treeId } } as const;
  const history = historyOfTab(tab);
  if (history !== null) {
    const { documentId, block } = history;
    return {
      to: "/history/$documentId",
      params: { documentId },
      search: block === undefined ? {} : { block },
    } as const;
  }
  const at = worldTabAt(tab);
  if (at !== null) return { to: "/world", search: { at } } as const;
  if (tab === SCRATCHPAD_TAB || isScratchpadId(tab))
    return { to: "/scratchpad" } as const;
  if (tab === OVERVIEW_TAB) return { to: "/overview" } as const;
  if (tab === TRASH_TAB) return { to: "/trash" } as const;
  return { to: "/doc/$documentId", params: { documentId: tab } } as const;
}

/** The World lens's default view, shown by `/world` with no `at`. */
const WORLD_DEFAULT = "timeline";

/**
 * The tab of a location, or null for one that isn't a tab (`/`). `search`
 * is the location's parsed search, for the World lens's `at`.
 */
export function tabOfPath(
  path: string,
  search: {
    readonly at?: unknown;
    readonly id?: unknown;
    readonly block?: unknown;
  } = {},
): string | null {
  const [, first, second] = path.split("/").map(decodeURIComponent);
  if (first === "scratchpad" || (first === "doc" && isScratchpadId(second)))
    return SCRATCHPAD_TAB;
  if (first === "book" || first === "chapter")
    return containerTab(first, typeof search.id === "string" ? search.id : "");
  if (first === "folder")
    return folderTab(typeof search.id === "string" ? search.id : "");
  if (first === "overview") return OVERVIEW_TAB;
  if (first === "doc" && second) return second;
  if (first === "tree" && second) return treeTab(second);
  if (first === "history" && second)
    return historyTab(
      second,
      typeof search.block === "string" ? search.block : undefined,
    );
  if (first === "trash" && !second) return TRASH_TAB;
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
        state.location.search as {
          readonly at?: unknown;
          readonly id?: unknown;
          readonly block?: unknown;
        },
      ),
  });
