/**
 * Where each kind of tab lives in the URL, both ways: a document's tab is
 * `/doc/<id>`, and a sheet's tab (`workspace/tabs.ts`) is its own route.
 * The URL names the focused pane's active tab.
 */

import { useRouterState } from "@tanstack/react-router";
import { isScratchpadId } from "~/story/scratchpad-id";
import {
  SCRATCHPAD_TAB,
  sheetName,
  sheetTab,
  worldTab,
  worldTabAt,
} from "~/workspace/tabs";

export const OVERVIEW_TAB = sheetTab("overview");
export const INBOX_TAB = sheetTab("inbox");
export const CLOSED_TOPICS_TAB = sheetTab("topics/closed");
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
export const topicTab = (topicId: string) => sheetTab(`topic/${topicId}`);
/** The cross-story index of open topics (DESIGN.md, Talk pages). */
export const OPEN_TOPICS_TAB = sheetTab("topics");

/**
 * A subject's Talk page (DESIGN.md, Talk pages), named by its subject:
 * `world` for Discussions, or the ref of a scene or
 * record, such as `scene:storm-night` or `actor:ardelia`.
 */
export const talkTab = (subject: string) => sheetTab(`talk/${subject}`);
export const WORLD_TALK_TAB = talkTab("world");

/** Existing addresses and saved identities share the Discussions destination. */
export const isDiscussionsTab = (tab: string | null) =>
  tab === WORLD_TALK_TAB ||
  tab === OPEN_TOPICS_TAB ||
  tab === CLOSED_TOPICS_TAB ||
  tab === INBOX_TAB;

/** The subject of a Talk page's tab, if it is one. */
export function talkSubjectOfTab(tab: string): string | null {
  const name = sheetName(tab);
  return name?.startsWith("talk/") ? name.slice("talk/".length) : null;
}
export { worldTab, worldTabAt };

/** The topic a tab holds, if it holds one. */
export function topicOfTab(tab: string): string | null {
  const name = sheetName(tab);
  return name?.startsWith("topic/") ? name.slice("topic/".length) : null;
}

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
  const topicId = topicOfTab(tab);
  if (topicId !== null) {
    return { to: "/topic/$topicId", params: { topicId } } as const;
  }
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
  const about = talkSubjectOfTab(tab);
  if (about !== null) {
    return about === "world"
      ? ({ to: "/talk", search: {} } as const)
      : ({ to: "/talk", search: { about } } as const);
  }
  if (tab === SCRATCHPAD_TAB || isScratchpadId(tab))
    return { to: "/scratchpad" } as const;
  if (tab === OVERVIEW_TAB) return { to: "/overview" } as const;
  if (tab === OPEN_TOPICS_TAB) return { to: "/topics" } as const;
  if (tab === INBOX_TAB) return { to: "/inbox" } as const;
  if (tab === CLOSED_TOPICS_TAB) return { to: "/topics/closed" } as const;
  if (tab === TRASH_TAB) return { to: "/trash" } as const;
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
  search: {
    readonly at?: unknown;
    readonly about?: unknown;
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
  if (first === "topic" && second) return topicTab(second);
  if (first === "tree" && second) return treeTab(second);
  if (first === "history" && second)
    return historyTab(
      second,
      typeof search.block === "string" ? search.block : undefined,
    );
  if (first === "inbox") return INBOX_TAB;
  if (first === "topics" && second === "closed") return CLOSED_TOPICS_TAB;
  if (first === "topics" && !second) return OPEN_TOPICS_TAB;
  if (first === "talk") {
    return talkTab(typeof search.about === "string" ? search.about : "world");
  }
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
          readonly about?: unknown;
          readonly id?: unknown;
          readonly block?: unknown;
        },
      ),
  });
