import { createStore, type Store } from "~/workspace/store";
import type { KeyValueStore } from "~/workspace/tabs";

/**
 * The sidebar's own UI state (DESIGN.md, Sidebar): which of its two
 * sections are folded and whether the whole sidebar is collapsed. Per-world
 * workspace UI state, like the open tabs and the layers: kept in a
 * key-value store, never in the world.
 */
export type SidebarSectionId = "story" | "world";

export interface SidebarState {
  readonly folded: ReadonlySet<SidebarSectionId>;
  readonly collapsed: boolean;
  /**
   * Counts the requests to open the Wiki's new-article form from outside
   * the sidebar (Home's "New article"); the tree opens it on each change.
   * Not persisted.
   */
  readonly newArticle: number;
}

export interface SidebarStore extends Store<SidebarState> {
  toggleSection(section: SidebarSectionId): void;
  unfold(section: SidebarSectionId): void;
  setCollapsed(collapsed: boolean): void;
  /** Shows the sidebar's World section with its new-article form open. */
  requestNewArticle(): void;
}

// Keeps the old product name, as every key of this store does.
const keyFor = (worldId: string) => `worldcrafter:${worldId}:sidebar`;

const isSection = (value: unknown): value is SidebarSectionId =>
  value === "story" || value === "world";

export function loadSidebarState(
  store: KeyValueStore,
  worldId: string,
): SidebarState {
  const fallback: SidebarState = {
    folded: new Set(),
    collapsed: false,
    newArticle: 0,
  };
  let parsed: unknown;
  try {
    parsed = JSON.parse(store.getItem(keyFor(worldId)) ?? "null");
  } catch {
    return fallback;
  }
  if (typeof parsed !== "object" || parsed === null) return fallback;
  const { folded, collapsed } = parsed as Record<string, unknown>;
  return {
    folded: new Set(Array.isArray(folded) ? folded.filter(isSection) : []),
    collapsed: collapsed === true,
    newArticle: 0,
  };
}

export function createSidebarStore(
  keyValue: KeyValueStore,
  worldId: string,
): SidebarStore {
  const store = createStore(loadSidebarState(keyValue, worldId));
  const set = (next: SidebarState) => {
    store.set(next);
    try {
      keyValue.setItem(
        keyFor(worldId),
        JSON.stringify({ folded: [...next.folded], collapsed: next.collapsed }),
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
  return {
    ...store,
    toggleSection(section) {
      set(withFold(section, !store.get().folded.has(section)));
    },
    unfold(section) {
      const next = withFold(section, false);
      if (next !== store.get()) set(next);
    },
    setCollapsed(collapsed) {
      if (store.get().collapsed !== collapsed) {
        set({ ...store.get(), collapsed });
      }
    },
    requestNewArticle() {
      const state = withFold("world", false);
      set({
        ...state,
        collapsed: false,
        newArticle: state.newArticle + 1,
      });
    },
  };
}
