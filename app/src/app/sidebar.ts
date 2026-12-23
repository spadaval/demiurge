import { createStore, type Store, type WritableStore } from "~/workspace/store";
import type { KeyValueStore } from "~/workspace/tabs";
import { treeTab } from "./tab-routes";

/**
 * The sidebar's own UI state (DESIGN.md, Sidebar): which of its two halves
 * shows, what is folded in them, and whether the whole sidebar is collapsed.
 * Per-world workspace UI state, like the open tabs and the layers: kept in a
 * key-value store, never in the world.
 */
export type SidebarMode = "manuscript" | "world";
export type SidebarSectionId = "trees";

export interface SidebarState {
  readonly mode: SidebarMode;
  /** The page `mode` last followed, so a switch by hand outlasts it. */
  readonly followed: string;
  readonly folded: ReadonlySet<SidebarSectionId>;
  /** Folded books, chapters, folders and groups, by `treeKey` or `GROUPS`. */
  readonly foldedTree: ReadonlySet<string>;
  readonly collapsed: boolean;
}

/** Where a page stands in the sidebar; null for one that has no place in it. */
export type SidebarPlace = {
  readonly mode: SidebarMode;
  /** What must be open for its row to show. */
  readonly folds: readonly string[];
} | null;

export interface SidebarStore extends Store<SidebarState> {
  setMode(mode: SidebarMode): void;
  /**
   * Shows the half a page lives in, once each time the writer comes to it.
   * Until they go to another page, the half they choose by hand stays. With
   * `stay` they didn't come to it: it is only what a closed page left.
   */
  follow(tab: string, place: SidebarPlace, stay?: boolean): void;
  toggleSection(section: SidebarSectionId): void;
  /** Folds or unfolds a book, a chapter or a folder. */
  toggleTree(key: string): void;
  unfoldTree(keys: readonly string[]): void;
  setCollapsed(collapsed: boolean): void;
  /** Shows a row, opening the sidebar and whatever is folded over it. */
  reveal(key: string): void;
  /**
   * Whether the drawer is open on a narrow screen. Null on a wide one, where
   * only `collapsed` hides the sidebar.
   */
  readonly drawer: WritableStore<boolean | null>;
  /** The row to show next, by `objectKey`; its tree clears it once shown. */
  readonly revealed: WritableStore<string | null>;
  /** Whether the writer can see it now. */
  shown(): boolean;
  /** Whether the half that shows is the one this row is in. */
  holds(key: string): boolean;
}

/** Versioned ID keys deliberately drop ambiguous old title keys. */
export const treeKey = (kind: "book" | "chapter" | "folder", id: string) =>
  `container:${kind}:${id}`;

/** Headings that stand for no record, by what folds them. */
export const GROUPS = {
  drafts: "container:drafts",
  noFolder: "container:no-folder",
  /** The starter folders nobody has used yet. Folded until it is opened. */
  emptyFolders: "container:empty-folders",
} as const;

/** The half a row is in, from its `objectKey`; null when it has no row. */
const modeOf = (key: string): SidebarMode | null =>
  /^(book|chapter|scene|draft|tree):/.test(key)
    ? "manuscript"
    : /^(folder|actor|object|entity):/.test(key)
      ? "world"
      : null;

// Keeps the old product name, as every key of this store does.
const keyFor = (worldId: string) => `worldcrafter:${worldId}:sidebar`;

const isSection = (value: unknown): value is SidebarSectionId =>
  value === "trees";

export function loadSidebarState(
  store: KeyValueStore,
  worldId: string,
): SidebarState {
  const fallback: SidebarState = {
    mode: "manuscript",
    followed: "",
    folded: new Set(),
    foldedTree: new Set([GROUPS.emptyFolders]),
    collapsed: false,
  };
  let parsed: unknown;
  try {
    parsed = JSON.parse(store.getItem(keyFor(worldId)) ?? "null");
  } catch {
    return fallback;
  }
  if (typeof parsed !== "object" || parsed === null) return fallback;
  const { mode, followed, folded, tree, collapsed } = parsed as Record<
    string,
    unknown
  >;
  return {
    mode: mode === "world" ? "world" : "manuscript",
    followed: typeof followed === "string" ? followed : "",
    folded: new Set(Array.isArray(folded) ? folded.filter(isSection) : []),
    foldedTree: new Set([
      ...(Array.isArray(tree)
        ? tree.filter(
            (key): key is string =>
              typeof key === "string" && key.startsWith("container:"),
          )
        : []),
      // Saved before there were two halves, or this group.
      ...(mode === undefined ? [GROUPS.emptyFolders] : []),
    ]),
    collapsed: collapsed === true,
  };
}

export function createSidebarStore(
  keyValue: KeyValueStore,
  worldId: string,
): SidebarStore {
  const store = createStore(loadSidebarState(keyValue, worldId));
  const drawer = createStore<boolean | null>(null);
  const revealed = createStore<string | null>(null);
  const set = (next: SidebarState) => {
    store.set(next);
    try {
      keyValue.setItem(
        keyFor(worldId),
        JSON.stringify({
          mode: next.mode,
          followed: next.followed,
          folded: [...next.folded],
          tree: [...next.foldedTree],
          collapsed: next.collapsed,
        }),
      );
    } catch (cause) {
      // Losing the fold state loses no writing.
      console.warn(`Could not save the sidebar state for ${worldId}`, cause);
    }
  };
  const without = <T>(all: ReadonlySet<T>, some: readonly T[]) =>
    some.some((each) => all.has(each))
      ? new Set([...all].filter((each) => !some.includes(each)))
      : all;
  const reveal = (key: string) => {
    const state = store.get();
    set({
      ...state,
      mode: modeOf(key) ?? state.mode,
      folded: key.startsWith("tree:")
        ? without(state.folded, ["trees"])
        : state.folded,
      collapsed: false,
    });
    revealed.set(key);
    if (drawer.get() !== null) drawer.set(true);
  };
  return {
    ...store,
    setMode(mode) {
      if (store.get().mode !== mode) set({ ...store.get(), mode });
    },
    follow(tab, place, stay = false) {
      const state = store.get();
      const followed = `${place?.mode ?? ""} ${tab}`;
      if (state.followed === followed) return;
      if (!place || stay) return set({ ...state, followed });
      set({
        ...state,
        followed,
        mode: place.mode,
        folded: tab.startsWith(treeTab(""))
          ? without(state.folded, ["trees"])
          : state.folded,
        foldedTree: without(state.foldedTree, place.folds),
      });
    },
    toggleSection(section) {
      const folded = new Set(store.get().folded);
      if (!folded.delete(section)) folded.add(section);
      set({ ...store.get(), folded });
    },
    toggleTree(key) {
      const foldedTree = new Set(store.get().foldedTree);
      if (!foldedTree.delete(key)) foldedTree.add(key);
      set({ ...store.get(), foldedTree });
    },
    setCollapsed(collapsed) {
      if (store.get().collapsed !== collapsed) {
        set({ ...store.get(), collapsed });
      }
    },
    unfoldTree(keys) {
      const state = store.get();
      const foldedTree = without(state.foldedTree, keys);
      if (foldedTree !== state.foldedTree) set({ ...state, foldedTree });
    },
    reveal,
    drawer,
    revealed,
    shown: () => drawer.get() ?? !store.get().collapsed,
    holds: (key) => (modeOf(key) ?? store.get().mode) === store.get().mode,
  };
}
