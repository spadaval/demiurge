/**
 * Which documents and sheets are open as tabs in a world, in which panes,
 * and which was last active (DESIGN.md, Panes).
 * This is workspace UI state: it lives outside the documents and outside the
 * world store, persisted per world in a key-value store (localStorage in the
 * browser). The main area holds one or more panes side by side; each is a
 * tab group with its own open tabs and active tab, and exactly one pane has
 * focus. The URL names the focused pane's active tab while the app runs;
 * `active` is where the app returns when it opens without one.
 */

import { isScratchpadId } from "~/story/scratchpad-id";

/** One tab group: its open tabs, in strip order, and its active tab. */
export interface TabsState {
  readonly open: readonly string[];
  readonly active: string | null;
}

/** A pane: a tab group with an ID and its share of the main area's width. */
export interface PaneGroup extends TabsState {
  readonly id: string;
  /** The one tab the next new page may replace. Older saved tabs are kept. */
  readonly preview?: string | undefined;
  /**
   * The pane's width as a weight: panes share the main area in proportion
   * to their sizes. Any positive number; only the ratios matter.
   */
  readonly size: number;
}

/** Every pane, left to right, and the one with focus. */
export interface PanesState {
  readonly panes: readonly PaneGroup[];
  readonly activePaneId: string;
}

export const SCRATCHPAD_TAB = "sheet:scratchpad";
const safeTab = (id: string) => (isScratchpadId(id) ? SCRATCHPAD_TAB : id);

export const NO_TABS: TabsState = { open: [], active: null };

const FIRST_PANE = "p1";

/** One empty pane. */
export const NO_PANES: PanesState = {
  panes: [{ id: FIRST_PANE, open: [], active: null, size: 1 }],
  activePaneId: FIRST_PANE,
};

/** The narrowest a pane may be while there are two or more (DESIGN.md). */
export const PANE_MIN_WIDTH = 420;
/** The hairline between two panes. */
export const PANE_DIVIDER_WIDTH = 1;

/**
 * A tab that holds a sheet rather than a document (a topic, the World
 * inbox) has an ID starting `sheet:`, which no document ID does: documents
 * are named by nanoid, which never writes a colon.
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

/** Insert after the active tab, or activate a tab already in the strip. */
export function openTab(state: TabsState, id: string): TabsState {
  if (state.open.includes(id)) {
    return state.active === id ? state : { ...state, active: id };
  }
  const at = state.active === null ? -1 : state.open.indexOf(state.active);
  const open =
    at === -1
      ? [...state.open, id]
      : [...state.open.slice(0, at + 1), id, ...state.open.slice(at + 1)];
  return { open, active: id };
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
  return { open, active };
}

// ── Panes ────────────────────────────────────────────────────────────────

/** The pane named `paneId`, or the focused pane when it is omitted. */
export function paneOf(state: PanesState, paneId?: string): PaneGroup {
  const id = paneId ?? state.activePaneId;
  const pane =
    state.panes.find((p) => p.id === id) ??
    state.panes.find((p) => p.id === state.activePaneId) ??
    state.panes[0];
  // A PanesState always has a pane (`normalize` keeps one).
  if (!pane) throw new Error("A pane state with no panes");
  return pane;
}

/** The focused pane's active tab: what the URL shows. */
export const activeTab = (state: PanesState): string | null =>
  paneOf(state).active;

/** Every open tab in any pane, once each, left pane first. */
export const openTabs = (state: PanesState): readonly string[] => [
  ...new Set(state.panes.flatMap((pane) => pane.open)),
];

/** The panes showing `id` as their active tab. */
export const panesShowing = (state: PanesState, id: string) =>
  state.panes.filter((pane) => pane.active === id).map((pane) => pane.id);

/**
 * Every pane's tabs as one tab group, left pane's tabs first, with the
 * focused pane's active tab active: what a single strip shows when the
 * panes don't fit (DESIGN.md, Panes).
 */
export const mergePanes = (state: PanesState): TabsState => ({
  open: openTabs(state),
  active: activeTab(state),
});

const replacePane = (
  state: PanesState,
  paneId: string,
  update: (pane: PaneGroup) => PaneGroup,
): PanesState => {
  const pane = paneOf(state, paneId);
  const next = update(pane);
  if (next === pane) return state;
  return {
    ...state,
    panes: state.panes.map((p) => (p === pane ? next : p)),
  };
};

const clearPreview = (pane: PaneGroup, id: string): PaneGroup =>
  pane.preview === id ? { ...pane, preview: undefined } : pane;

/** Keep a preview in its pane, or in every pane for a shared document edit. */
export function keepTab(
  state: PanesState,
  id: string,
  paneId?: string,
): PanesState {
  let next = state;
  for (const pane of state.panes) {
    if (pane.preview === id && (paneId === undefined || paneId === pane.id)) {
      next = replacePane(next, pane.id, (p) => clearPreview(p, id));
    }
  }
  return next;
}

/** Reordering never closes a document, changes focus or mounts another editor. */
export function moveTab(
  state: PanesState,
  paneId: string,
  id: string,
  index: number,
): PanesState {
  const pane = state.panes.find((p) => p.id === paneId);
  if (
    !pane ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= pane.open.length
  )
    return state;
  const from = pane.open.indexOf(id);
  if (from < 0 || from === index) return state;
  const open = [...pane.open];
  open.splice(from, 1);
  open.splice(index, 0, id);
  return replacePane(state, paneId, (p) => ({
    ...clearPreview(p, id),
    open,
  }));
}

/** Gives focus to `paneId`. */
export function focusPane(state: PanesState, paneId: string): PanesState {
  if (state.activePaneId === paneId) return state;
  if (!state.panes.some((pane) => pane.id === paneId)) return state;
  return { ...state, activePaneId: paneId };
}

/**
 * Opens `id` in a pane (the focused one by default) and makes it that
 * pane's active tab. A new page replaces its preview. With `background`,
 * leave an existing tab alone and add a missing one without selecting it.
 */
export function openTabInPane(
  state: PanesState,
  id: string,
  options: { readonly paneId?: string; readonly background?: boolean } = {},
): PanesState {
  return replacePane(state, paneOf(state, options.paneId).id, (pane) => {
    if (pane.open.includes(id)) {
      return options.background || pane.active === id
        ? pane
        : { ...pane, active: id };
    }
    if (options.background) {
      return { ...pane, ...openTab(pane, id), active: pane.active ?? id };
    }
    // Reuse the slot even when the writer switched to a kept tab meanwhile.
    const open =
      pane.preview === undefined
        ? openTab(pane, id).open
        : pane.open.map((tab) => (tab === pane.preview ? id : tab));
    return { ...pane, open, active: id, preview: id };
  });
}

/**
 * Makes `id` the active tab of the pane that holds it (the focused pane if
 * it does, else the leftmost that does) and focuses that pane. A tab open
 * nowhere opens in the focused pane.
 */
export function selectTab(state: PanesState, id: string): PanesState {
  const holder = paneOf(state).open.includes(id)
    ? paneOf(state)
    : state.panes.find((pane) => pane.open.includes(id));
  if (!holder) return openTabInPane(state, id);
  return focusPane(openTabInPane(state, id, { paneId: holder.id }), holder.id);
}

/**
 * Removes a pane: its width goes to its left neighbour (its right, for the
 * leftmost), and focus moves there if it was the focused pane. The last pane
 * is never removed.
 */
export function closePane(state: PanesState, paneId: string): PanesState {
  const at = state.panes.findIndex((pane) => pane.id === paneId);
  const closing = state.panes[at];
  if (at === -1 || !closing || state.panes.length === 1) return state;
  const heir = at > 0 ? at - 1 : 1;
  const heirId = state.panes[heir]?.id ?? FIRST_PANE;
  const panes = state.panes
    .map((pane, i) =>
      i === heir ? { ...pane, size: pane.size + closing.size } : pane,
    )
    .filter((pane) => pane.id !== paneId);
  return {
    panes,
    activePaneId: state.activePaneId === paneId ? heirId : state.activePaneId,
  };
}

/**
 * Closes `id` in one pane, or with no pane given, in every pane that has
 * it. A pane left with no tabs closes, unless it is the only one.
 */
export function closeTabInPanes(
  state: PanesState,
  id: string,
  paneId?: string,
): PanesState {
  let next = state;
  for (const pane of state.panes) {
    if (paneId !== undefined && pane.id !== paneId) continue;
    if (!pane.open.includes(id)) continue;
    next = replacePane(next, pane.id, (p) => ({
      ...clearPreview(p, id),
      ...closeTab(p, id),
    }));
    if (paneOf(next, pane.id).open.length === 0)
      next = closePane(next, pane.id);
  }
  return next;
}

/** Where a tab stood in a pane, so that it can go back there. */
export interface TabPlace {
  readonly id: string;
  readonly paneId: string;
  readonly index: number;
  /** Whether it was what the pane showed. */
  readonly active: boolean;
}

/** Every place `id` is open. */
export const placesOf = (state: PanesState, id: string): TabPlace[] =>
  state.panes.flatMap((pane) => {
    const index = pane.open.indexOf(id);
    return index < 0
      ? []
      : [{ id, paneId: pane.id, index, active: pane.active === id }];
  });

/** Which of these tabs have closed since, and where each one stood. */
export const closedSince = (
  before: PanesState,
  after: PanesState,
  tabs: Iterable<string>,
): TabPlace[] =>
  [...tabs].flatMap((id) =>
    placesOf(before, id).filter(
      ({ paneId }) =>
        !after.panes.some((p) => p.id === paneId && p.open.includes(id)),
    ),
  );

/**
 * Puts a closed tab back where it stood, in the focused pane if its own is
 * gone. It shows again if it did then, unless `background` leaves what the
 * writer is looking at alone. One opened again meanwhile stays as it is.
 */
export function restoreTab(
  state: PanesState,
  { id, paneId, index, active }: TabPlace,
  background = false,
): PanesState {
  const pane = paneOf(state, paneId);
  const open = pane.open.includes(id)
    ? pane.open
    : [...pane.open.slice(0, index), id, ...pane.open.slice(index)];
  const show = (active && !background) || pane.active === null;
  return replacePane(state, pane.id, (p) => ({
    ...p,
    open,
    active: show ? id : p.active,
  }));
}

/** Turns one tab of a pane into another page, in the same place. */
export function replaceTab(
  state: PanesState,
  from: string,
  to: string,
  paneId?: string,
): PanesState {
  const pane = paneOf(state, paneId);
  if (from === to || !pane.open.includes(from) || pane.open.includes(to))
    return keepTab(openTabInPane(state, to, { paneId: pane.id }), to, pane.id);
  return replacePane(state, pane.id, (p) => ({
    ...clearPreview(p, from),
    open: p.open.map((tab) => (tab === from ? to : tab)),
    active: p.active === from ? to : p.active,
  }));
}

/** True if some pane other than `paneId` has `id` open. */
export const openElsewhere = (state: PanesState, id: string, paneId: string) =>
  state.panes.some((pane) => pane.id !== paneId && pane.open.includes(id));

const newPaneId = (state: PanesState) => {
  const taken = new Set(state.panes.map((pane) => pane.id));
  let n = state.panes.length + 1;
  while (taken.has(`p${n}`)) n++;
  return `p${n}`;
};

/**
 * A new pane to the right of `paneId` holding `tab`, taking half that
 * pane's width and the focus.
 */
function paneRightOf(
  state: PanesState,
  paneId: string,
  tab: string,
  preview = false,
) {
  const source = paneOf(state, paneId);
  const id = newPaneId(state);
  const half = source.size / 2;
  const panes = state.panes.flatMap((pane) =>
    pane.id === source.id
      ? [
          { ...pane, size: half },
          {
            id,
            open: [tab],
            active: tab,
            size: half,
            preview: preview ? tab : undefined,
          },
        ]
      : [pane],
  );
  return { panes, activePaneId: id };
}

export interface TabTransfer {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  /** Insert before this slot, or open a new pane to the right. */
  readonly slot: number | "split";
}

/** Move the tab in a single state update. Never release its document,
 * discard a draft topic or leave a duplicate tab in the receiving pane. */
export function transferTab(
  state: PanesState,
  { from, to, id, slot }: TabTransfer,
): PanesState {
  const source = state.panes.find((p) => p.id === from);
  const dest = state.panes.find((p) => p.id === to);
  if (!source?.open.includes(id) || !dest) return state;
  if (slot === "split") {
    if (from === to && source.open.length === 1) return state;
    return closeTabInPanes(paneRightOf(state, to, id), id, from);
  }
  if (!Number.isInteger(slot) || slot < 0 || slot > dest.open.length)
    return state;
  const existing = dest.open.indexOf(id);
  const index = existing !== -1 && existing < slot ? slot - 1 : slot;
  if (from === to) return moveTab(state, from, id, index);
  const open = dest.open.filter((t) => t !== id);
  open.splice(index, 0, id);
  const next = replacePane(state, to, (p) => ({
    ...clearPreview(p, id),
    open,
    active: id,
  }));
  return focusPane(closeTabInPanes(next, id, from), to);
}

/**
 * Opens a pane's active tab again in a new pane to its right, which takes
 * half the pane's width and the focus (DESIGN.md, "Open to the side"). A pane
 * with no active tab doesn't split.
 */
export function splitRight(state: PanesState, paneId?: string): PanesState {
  const source = paneOf(state, paneId);
  if (source.active === null) return state;
  return paneRightOf(
    keepTab(state, source.active, source.id),
    source.id,
    source.active,
  );
}

/**
 * The pane "Open to the side" opens into from `paneId` (DESIGN.md, Sheets,
 * "Following references"): the pane to its right, or, from the rightmost
 * pane, the pane to its left. Null when there is only one pane.
 */
export function paneBeside(state: PanesState, paneId?: string): string | null {
  const at = state.panes.indexOf(paneOf(state, paneId));
  return (state.panes[at + 1] ?? state.panes[at - 1])?.id ?? null;
}

/**
 * Opens `tab` beside pane `paneId` (the focused pane by default) and
 * focuses it there: in the pane to the right, or from the rightmost pane
 * the pane to the left; with one pane, in a new pane to its right when
 * `canSplit` (there is room for two), and otherwise in the same pane. A
 * pane already holding `tab` brings it forward.
 */
export function openToSide(
  state: PanesState,
  tab: string,
  options: { readonly paneId?: string; readonly canSplit: boolean },
): PanesState {
  const source = paneOf(state, options.paneId).id;
  const beside = paneBeside(state, source);
  if (beside === null && options.canSplit) {
    return paneRightOf(state, source, tab, true);
  }
  const target = beside ?? source;
  return focusPane(openTabInPane(state, tab, { paneId: target }), target);
}

/**
 * Sets every pane's width weight, left to right. Refuses (returns `state`)
 * unless there is one positive, finite size per pane.
 */
export function resizePanes(
  state: PanesState,
  sizes: readonly number[],
): PanesState {
  if (sizes.length !== state.panes.length) return state;
  if (!sizes.every((size) => Number.isFinite(size) && size > 0)) return state;
  return {
    ...state,
    panes: state.panes.map((pane, i) => ({ ...pane, size: sizes[i] ?? 1 })),
  };
}

/**
 * The pixel widths of panes sized `sizes` in a main area `width` wide, after
 * the dividers between them.
 */
export function paneWidths(sizes: readonly number[], width: number): number[] {
  const total = sizes.reduce((sum, size) => sum + size, 0);
  const free = Math.max(0, width - PANE_DIVIDER_WIDTH * (sizes.length - 1));
  return sizes.map((size) => (total > 0 ? (free * size) / total : 0));
}

/**
 * The pixel widths panes sized `sizes` take in a main area `width` wide,
 * none narrower than `PANE_MIN_WIDTH`: a pane its weight would make
 * narrower is held at the minimum, and the others share what is left by
 * weight. When the panes can't all have the minimum (they show merged
 * then), or the width is unknown, the widths are by weight alone.
 */
export function fitPaneWidths(
  sizes: readonly number[],
  width: number,
): number[] {
  const free = width - PANE_DIVIDER_WIDTH * (sizes.length - 1);
  if (sizes.length <= 1 || width <= 0 || free < sizes.length * PANE_MIN_WIDTH) {
    return paneWidths(sizes, width);
  }
  const held = new Set<number>();
  for (;;) {
    const rest = free - held.size * PANE_MIN_WIDTH;
    const weight = sizes.reduce(
      (sum, size, i) => (held.has(i) ? sum : sum + size),
      0,
    );
    const widths = sizes.map((size, i) =>
      held.has(i) ? PANE_MIN_WIDTH : (rest * size) / weight,
    );
    const under = widths
      .map((w, i) => (!held.has(i) && w < PANE_MIN_WIDTH ? i : -1))
      .filter((i) => i !== -1);
    if (under.length === 0) return widths;
    for (const i of under) held.add(i);
  }
}

/**
 * The sizes after dragging the divider right of pane `index` by `deltaPx`
 * in a main area `width` wide: only the two panes beside it change, and
 * neither gets narrower than `PANE_MIN_WIDTH` (the drag stops there).
 * Sizes come back as pixel widths, which `resizePanes` takes as weights.
 */
export function dragDivider(
  sizes: readonly number[],
  index: number,
  deltaPx: number,
  width: number,
): number[] {
  const widths = paneWidths(sizes, width);
  const left = widths[index];
  const right = widths[index + 1];
  if (left === undefined || right === undefined) return widths;
  const pair = left + right;
  const min = Math.min(PANE_MIN_WIDTH, pair / 2);
  const nextLeft = Math.min(pair - min, Math.max(min, left + deltaPx));
  return widths.map((w, i) =>
    i === index ? nextLeft : i === index + 1 ? pair - nextLeft : w,
  );
}

/**
 * Whether `count` panes fit side by side in a main area `width` wide, each
 * at least `PANE_MIN_WIDTH`. One pane always fits. An unknown width (0, as
 * before layout) counts as fitting.
 */
export function panesFit(count: number, width: number): boolean {
  if (count <= 1 || width <= 0) return true;
  return width >= count * PANE_MIN_WIDTH + (count - 1) * PANE_DIVIDER_WIDTH;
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

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? [...new Set(value.filter((id): id is string => typeof id === "string"))]
    : [];

/** A tab group read from storage: unknown values dropped, IDs once each. */
function readGroup(value: Record<string, unknown>): TabsState {
  const open = strings(value.open).filter((id) => id !== RETIRED);
  const { active } = value;
  return {
    open,
    active: typeof active === "string" && open.includes(active) ? active : null,
  };
}

/** Reads a world's panes. Anything unreadable counts as one empty pane. */
export function loadTabs(store: KeyValueStore, worldId: string): PanesState {
  return quarantineTabs(readTabs(store, worldId));
}

export function quarantineTabs(state: PanesState): PanesState {
  return {
    ...state,
    panes: state.panes.map((pane) => ({
      ...pane,
      open: [...new Set(pane.open.map(safeTab))],
      active: pane.active === null ? null : safeTab(pane.active),
      ...(pane.preview === undefined ? {} : { preview: safeTab(pane.preview) }),
    })),
  };
}

function readTabs(store: KeyValueStore, worldId: string): PanesState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(store.getItem(keyFor(worldId)) ?? "null");
  } catch {
    return NO_PANES;
  }
  if (typeof parsed !== "object" || parsed === null) return NO_PANES;
  const record = parsed as Record<string, unknown>;
  if (!Array.isArray(record.panes)) {
    // Saved before panes: one tab group, which becomes the one pane.
    const group = readGroup(record);
    return { ...NO_PANES, panes: [{ id: FIRST_PANE, ...group, size: 1 }] };
  }
  const ids = new Set<string>();
  const panes: PaneGroup[] = [];
  for (const value of record.panes) {
    if (typeof value !== "object" || value === null) continue;
    const pane = value as Record<string, unknown>;
    const group = readGroup(pane);
    if (group.open.length === 0) continue;
    const id =
      typeof pane.id === "string" && pane.id && !ids.has(pane.id)
        ? pane.id
        : `p${panes.length + 1}-${ids.size}`;
    ids.add(id);
    const size =
      typeof pane.size === "number" &&
      Number.isFinite(pane.size) &&
      pane.size > 0
        ? pane.size
        : 1;
    panes.push({
      id,
      open: group.open,
      ...(typeof pane.preview === "string" && group.open.includes(pane.preview)
        ? { preview: pane.preview }
        : {}),
      active: group.active ?? group.open[0] ?? null,
      size,
    });
  }
  if (panes.length === 0) return NO_PANES;
  const activePaneId =
    typeof record.activePaneId === "string" && ids.has(record.activePaneId)
      ? record.activePaneId
      : (panes[0]?.id ?? FIRST_PANE);
  return { panes, activePaneId };
}

/**
 * Losing tab state loses no writing, so a failed write is only logged. The
 * merged tab group is written too, as `open` and `active`, so a tab still
 * running a build from before panes reads the tabs it knows.
 */
export function saveTabs(
  store: KeyValueStore,
  worldId: string,
  state: PanesState,
): void {
  try {
    store.setItem(
      keyFor(worldId),
      JSON.stringify({ ...state, ...mergePanes(state) }),
    );
  } catch (cause) {
    console.warn(`Could not save open tabs for world ${worldId}`, cause);
  }
}
