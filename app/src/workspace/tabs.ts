/**
 * Which documents and sheets are open as tabs in a world, and which one the
 * page shows (DESIGN.md, Tabs).
 * This is workspace UI state: it lives outside the documents and outside the
 * world store, persisted per world in a key-value store (localStorage in the
 * browser). The URL names the active tab while the app runs; `active` is
 * where the app returns when it opens without one.
 */

import { isScratchpadId } from "~/story/scratchpad-id";

/** The open tabs, in strip order, and the one the page shows. */
export interface TabsState {
  readonly open: readonly string[];
  readonly active: string | null;
  /** The one tab the next new page may replace. */
  readonly preview?: string | undefined;
}

export const SCRATCHPAD_TAB = "sheet:scratchpad";
const safeTab = (id: string) => (isScratchpadId(id) ? SCRATCHPAD_TAB : id);

export const NO_TABS: TabsState = { open: [], active: null };

/**
 * A tab that holds a sheet rather than a document (a topic, the World
 * inbox) has an ID starting `sheet:`, which no document ID does: documents
 * are named by nanoid, which never writes a colon, or start `doc:` or are
 * made of a hash.
 */
const SHEET_PREFIX = "sheet:";

export const isSheetTab = (id: string) => id.startsWith(SHEET_PREFIX);

/** The tab of a sheet named `name`: `topic/<id>`, `inbox`. */
export const sheetTab = (name: string) => `${SHEET_PREFIX}${name}`;

/** The name of a sheet tab, or null for a document's tab. */
export const sheetName = (id: string) =>
  isSheetTab(id) ? id.slice(SHEET_PREFIX.length) : null;

/**
 * Each inspector view and bible record has its own tab: `sheet:world/<at>`.
 */
const WORLD_PREFIX = sheetTab("world/");

export const worldTab = (at: string) => `${WORLD_PREFIX}${at}`;

/** The `at` of a World lens tab, or null for any other tab. */
export const worldTabAt = (id: string) =>
  id.startsWith(WORLD_PREFIX) ? id.slice(WORLD_PREFIX.length) : null;

/** The active tab: what the URL names. */
export const activeTab = (state: TabsState): string | null => state.active;

/** `id` just right of the active tab, or at the end with none active. */
function insertTab({ open, active }: TabsState, id: string): string[] {
  const at = active === null ? open.length : open.indexOf(active) + 1;
  return [...open.slice(0, at), id, ...open.slice(at)];
}

/**
 * Opens `id` and shows it. A new page replaces the preview, and is one
 * itself. With `background`, a missing tab is added, kept open, and the page
 * stays as it is.
 */
export function openTab(
  state: TabsState,
  id: string,
  { background = false }: { readonly background?: boolean } = {},
): TabsState {
  const { open, active, preview } = state;
  if (background) {
    if (open.includes(id)) return state;
    return { ...state, open: insertTab(state, id), active: active ?? id };
  }
  if (open.includes(id)) {
    return active === id ? state : { ...state, active: id };
  }
  return {
    // Reuse the slot even when the writer switched to a kept tab meanwhile.
    open:
      preview === undefined
        ? insertTab(state, id)
        : open.map((tab) => (tab === preview ? id : tab)),
    active: id,
    preview: id,
  };
}

/** Keeps a preview open. */
export function keepTab(state: TabsState, id: string): TabsState {
  return state.preview === id ? { ...state, preview: undefined } : state;
}

/**
 * Closes `id`. If it was active, its right neighbour (else its left) becomes
 * active.
 */
export function closeTab(state: TabsState, id: string): TabsState {
  const at = state.open.indexOf(id);
  if (at === -1) return state;
  const open = state.open.filter((tab) => tab !== id);
  const active =
    state.active === id ? (open[at] ?? open[at - 1] ?? null) : state.active;
  return { ...keepTab(state, id), open, active };
}

/** Reordering never closes a document or changes what the page shows. */
export function moveTab(
  state: TabsState,
  id: string,
  index: number,
): TabsState {
  if (!Number.isInteger(index) || index < 0 || index >= state.open.length)
    return state;
  const from = state.open.indexOf(id);
  if (from < 0 || from === index) return state;
  const open = [...state.open];
  open.splice(from, 1);
  open.splice(index, 0, id);
  return { ...keepTab(state, id), open };
}

/** Where a tab stood, so that it can go back there. */
export interface TabPlace {
  readonly id: string;
  readonly index: number;
  /** Whether it was what the page showed. */
  readonly active: boolean;
}

/** Which of these tabs have closed since, and where each one stood. */
export const closedSince = (
  before: TabsState,
  after: TabsState,
  tabs: Iterable<string>,
): TabPlace[] =>
  [...tabs].flatMap((id) => {
    const index = before.open.indexOf(id);
    return index < 0 || after.open.includes(id)
      ? []
      : [{ id, index, active: before.active === id }];
  });

/**
 * Puts a closed tab back where it stood. It shows again if it did then,
 * unless `background` leaves what the writer is looking at alone. One opened
 * again meanwhile stays where it is.
 */
export function restoreTab(
  state: TabsState,
  { id, index, active }: TabPlace,
  background = false,
): TabsState {
  const open = state.open.includes(id)
    ? state.open
    : [...state.open.slice(0, index), id, ...state.open.slice(index)];
  const show = (active && !background) || state.active === null;
  return { ...state, open, active: show ? id : state.active };
}

/**
 * Turns one tab into another page, in the same place. When that page has a tab
 * already, it goes there and the first one closes.
 */
export function replaceTab(
  state: TabsState,
  from: string,
  to: string,
): TabsState {
  if (from === to || !state.open.includes(from))
    return keepTab(openTab(state, to), to);
  if (state.open.includes(to))
    return closeTab(
      state.active === from ? keepTab(openTab(state, to), to) : state,
      from,
    );
  return {
    ...keepTab(state, from),
    open: state.open.map((tab) => (tab === from ? to : tab)),
    active: state.active === from ? to : state.active,
  };
}

// ── Persistence ──────────────────────────────────────────────────────────

/** The subset of `Storage` (localStorage) used to persist tabs. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

// Keeps the old product name: renaming it would strand existing data.
const keyFor = (worldId: string) => `worldcrafter:${worldId}:tabs`;

/** Settings was a tab until it became a dialog over the page. */
const RETIRED = sheetTab("settings");

type Saved = Readonly<Record<string, unknown>>;

const isSaved = (value: unknown): value is Saved =>
  typeof value === "object" && value !== null;

/** Tabs read from storage: unknown values dropped, IDs once each. */
function readGroup(value: Saved): TabsState {
  const open = Array.isArray(value.open)
    ? [
        ...new Set(
          value.open.filter(
            (id): id is string => typeof id === "string" && id !== RETIRED,
          ),
        ),
      ]
    : [];
  const known = (id: unknown) =>
    typeof id === "string" && open.includes(id) ? id : undefined;
  return {
    open,
    active: known(value.active) ?? null,
    preview: known(value.preview),
  };
}

/**
 * The tabs of a layout saved when the app could show several panes side by
 * side: every pane's, left to right, once each, with what the focused pane
 * showed active. Only one tab can be the preview, so the focused pane's
 * stays one if no other pane kept it, and the others' are kept open.
 */
function joinPanes(
  saved: readonly unknown[],
  activePaneId: unknown,
): TabsState | null {
  const panes = saved
    .filter(isSaved)
    .map((pane) => ({ id: pane.id, ...readGroup(pane) }))
    .filter((pane) => pane.open.length > 0);
  const focused = panes.find((pane) => pane.id === activePaneId) ?? panes[0];
  if (focused === undefined) return null;
  const { preview } = focused;
  const kept = panes.some(
    (pane) =>
      preview !== undefined &&
      pane.open.includes(preview) &&
      pane.preview !== preview,
  );
  return {
    open: [...new Set(panes.flatMap((pane) => pane.open))],
    active: focused.active ?? focused.open[0] ?? null,
    preview: kept ? undefined : preview,
  };
}

/** Reads a world's tabs. Anything unreadable counts as none. */
export function loadTabs(store: KeyValueStore, worldId: string): TabsState {
  let saved: unknown;
  try {
    saved = JSON.parse(store.getItem(keyFor(worldId)) ?? "null");
  } catch {
    return NO_TABS;
  }
  if (!isSaved(saved)) return NO_TABS;
  const joined = Array.isArray(saved.panes)
    ? joinPanes(saved.panes, saved.activePaneId)
    : null;
  return quarantineTabs(joined ?? readGroup(saved));
}

export function quarantineTabs(state: TabsState): TabsState {
  const { open, active, preview } = state;
  return {
    open: [...new Set(open.map(safeTab))],
    active: active === null ? null : safeTab(active),
    preview: preview === undefined ? undefined : safeTab(preview),
  };
}

/** Losing tab state loses no writing, so a failed write is only logged. */
export function saveTabs(
  store: KeyValueStore,
  worldId: string,
  state: TabsState,
): void {
  try {
    store.setItem(keyFor(worldId), JSON.stringify(state));
  } catch (cause) {
    console.warn(`Could not save open tabs for world ${worldId}`, cause);
  }
}
