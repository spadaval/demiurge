import { createStore, type Store } from "~/workspace/store";
import type { KeyValueStore } from "~/workspace/tabs";
import type { PlanTarget } from "./manuscript-plan";
import { createPlanDrafts } from "./manuscript-plan-drafts";
import { containerTab } from "./tab-routes";

/**
 * The sidebar's own UI state (DESIGN.md, Sidebar): which of its
 * sections and which of the manuscript's books and chapters are folded, and
 * whether the whole sidebar is collapsed. Per-world
 * workspace UI state, like the open tabs and the layers: kept in a
 * key-value store, never in the world.
 */
export type SidebarSectionId = "story" | "trees" | "world" | "plan" | "check";

export interface SidebarState {
  readonly folded: ReadonlySet<SidebarSectionId>;
  /** Folded books and chapters, by `treeKey`. */
  readonly foldedTree: ReadonlySet<string>;
  readonly collapsed: boolean;
  readonly planTarget: PlanTarget | null;
  readonly folderAction: {
    id: string;
    kind: "move" | "reveal" | "delete";
  } | null;
}

export interface SidebarStore extends Store<SidebarState> {
  readonly planDrafts: ReturnType<typeof createPlanDrafts>;
  requestPlan(target: PlanTarget | null): void;
  toggleSection(section: SidebarSectionId): void;
  /** Folds or unfolds a book or chapter of the manuscript. */
  toggleTree(key: string): void;
  setCollapsed(collapsed: boolean): void;
  requestFolderAction(id: string, kind: "move" | "reveal" | "delete"): void;
}

// Keeps the old product name, as every key of this store does.
const keyFor = (worldId: string) => `worldcrafter:${worldId}:sidebar`;

const isSection = (value: unknown): value is SidebarSectionId =>
  value === "story" ||
  value === "trees" ||
  value === "world" ||
  value === "plan" ||
  value === "check";

export function loadSidebarState(
  store: KeyValueStore,
  worldId: string,
): SidebarState {
  const fallback: SidebarState = {
    folded: new Set(),
    foldedTree: new Set(),
    collapsed: false,
    planTarget: null,
    folderAction: null,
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
    planTarget: null,
    folderAction: null,
  };
}

export function createSidebarStore(
  keyValue: KeyValueStore,
  worldId: string,
): SidebarStore {
  const store = createStore(loadSidebarState(keyValue, worldId));
  const planDrafts = createPlanDrafts();
  let planOpener: HTMLElement | null = null;
  let planOrigin: string | null = null;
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
  return {
    ...store,
    planDrafts,
    requestPlan(target) {
      // Reopen the same keyed form when the writer hid it mid-edit.
      const existing = store.get().planTarget;
      if (!target && existing) planDrafts.of(existing).discard();
      if (target && existing) {
        set({
          ...withFold("story", false),
          collapsed: false,
          planTarget: { ...existing },
        });
        return;
      }
      if (target) {
        planOpener =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        planOrigin =
          target.id && target.kind !== "scene"
            ? containerTab(target.kind, target.id)
            : target.chapterId
              ? containerTab("chapter", target.chapterId)
              : target.bookId
                ? containerTab("book", target.bookId)
                : null;
      }
      set({
        ...withFold("story", false),
        collapsed: false,
        planTarget: target,
      });
      if (!target) {
        const opener = planOpener;
        const origin = planOrigin;
        planOpener = null;
        planOrigin = null;
        queueMicrotask(() => {
          const row =
            document.querySelector(".workspace[data-rail-open]") && origin
              ? [
                  ...document.querySelectorAll<HTMLAnchorElement>(
                    ".container-title",
                  ),
                ].find((link) => link.dataset.containerTab === origin)
              : null;
          if (row) row.focus();
          else if (opener?.isConnected) opener.focus();
        });
      }
    },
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
    requestFolderAction(id, kind) {
      set({
        ...withFold("world", false),
        collapsed: false,
        folderAction: { id, kind },
      });
    },
  };
}
