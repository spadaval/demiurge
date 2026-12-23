import { createStore, type Store, type WritableStore } from "~/workspace/store";
import type { KeyValueStore } from "~/workspace/tabs";

/**
 * The sidebar's own UI state (DESIGN.md, Sidebar): which of its
 * sections and which of the manuscript's books and chapters are folded, and
 * whether the whole sidebar is collapsed. Per-world
 * workspace UI state, like the open tabs and the layers: kept in a
 * key-value store, never in the world.
 */
export type SidebarSectionId = "story" | "trees" | "world" | "plan";

export interface SidebarState {
  readonly folded: ReadonlySet<SidebarSectionId>;
  /** Folded books, chapters and folders, by `treeKey`. */
  readonly foldedTree: ReadonlySet<string>;
  readonly collapsed: boolean;
}

export interface SidebarStore extends Store<SidebarState> {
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
}

/** Versioned ID keys deliberately drop ambiguous old title keys. */
export const treeKey = (kind: "book" | "chapter" | "folder", id: string) =>
  `container:${kind}:${id}`;

/** The section a row is in, from its `objectKey`. */
const sectionOf = (key: string): SidebarSectionId =>
  /^(book|chapter|scene|draft):/.test(key)
    ? "story"
    : key.startsWith("tree:")
      ? "trees"
      : "world";

// Keeps the old product name, as every key of this store does.
const keyFor = (worldId: string) => `worldcrafter:${worldId}:sidebar`;

const isSection = (value: unknown): value is SidebarSectionId =>
  value === "story" ||
  value === "trees" ||
  value === "world" ||
  value === "plan";

export function loadSidebarState(
  store: KeyValueStore,
  worldId: string,
): SidebarState {
  const fallback: SidebarState = {
    folded: new Set(),
    foldedTree: new Set(),
    collapsed: false,
  };
  let parsed: unknown;
  try {
    parsed = JSON.parse(store.getItem(keyFor(worldId)) ?? "null");
  } catch {
    return fallback;
  }
  if (typeof parsed !== "object" || parsed === null) return fallback;
  const { folded, tree, collapsed } = parsed as Record<string, unknown>;
  return {
    folded: new Set(Array.isArray(folded) ? folded.filter(isSection) : []),
    foldedTree: new Set(
      Array.isArray(tree)
        ? tree.filter(
            (key): key is string =>
              typeof key === "string" && key.startsWith("container:"),
          )
        : [],
    ),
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
  const withFold = (section: SidebarSectionId, fold: boolean) => {
    const state = store.get();
    if (state.folded.has(section) === fold) return state;
    const folded = new Set(state.folded);
    if (fold) folded.add(section);
    else folded.delete(section);
    return { ...state, folded };
  };
  const reveal = (key: string) => {
    set({
      ...withFold(sectionOf(key), false),
      collapsed: false,
    });
    revealed.set(key);
    if (drawer.get() !== null) drawer.set(true);
  };
  return {
    ...store,
    toggleSection(section) {
      set(withFold(section, !store.get().folded.has(section)));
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
      if (!keys.some((key) => state.foldedTree.has(key))) return;
      const foldedTree = new Set(state.foldedTree);
      for (const key of keys) foldedTree.delete(key);
      set({ ...state, foldedTree });
    },
    reveal,
    drawer,
    revealed,
    shown: () => drawer.get() ?? !store.get().collapsed,
  };
}
