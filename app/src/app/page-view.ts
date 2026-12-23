/**
 * What a scene's page shows: its text, its beats, or the two side by side.
 * One choice for the world, kept as workspace UI state like the layers.
 */
import { createStore, type Store } from "~/workspace/store";
import type { KeyValueStore } from "~/workspace/tabs";

export const PAGE_VIEWS = ["beats", "both", "text"] as const;
export type PageView = (typeof PAGE_VIEWS)[number];

export interface PageViewStore extends Store<PageView> {
  show(view: PageView): void;
}

// Under the old product name, like every key beside it.
const keyFor = (worldId: string) => `worldcrafter:${worldId}:page-view`;

export function createPageViewStore(
  keyValue: KeyValueStore,
  worldId: string,
): PageViewStore {
  const read = keyValue.getItem(keyFor(worldId));
  const store = createStore<PageView>(
    PAGE_VIEWS.find((view) => view === read) ?? "both",
  );
  return {
    ...store,
    show(view) {
      store.set(view);
      try {
        keyValue.setItem(keyFor(worldId), view);
      } catch (cause) {
        // Losing the choice loses no writing.
        console.warn(`Could not save the page view for ${worldId}`, cause);
      }
    },
  };
}
