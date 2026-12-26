/**
 * How the World Timeline is shown: as a spine or a table, which events are
 * open to what is inside them, which one is being edited beside it, and the
 * Etude it is narrowed to. Kept
 * for each world as workspace UI state, like the sidebar's folds, so coming
 * back from an event finds the page as it was left.
 */
import { createStore, type Store } from "~/workspace/store";
import type { KeyValueStore } from "~/workspace/tabs";

export const TIMELINE_VIEWS = ["spine", "table"] as const;
export type TimelineView = (typeof TIMELINE_VIEWS)[number];

export interface TimelineViewState {
  /** The one asked for. A page too narrow for the table shows the spine. */
  readonly view: TimelineView;
  readonly open: ReadonlySet<string>;
  /** The event in the panel. A page too narrow for the panel leaves it. */
  readonly beside: string | null;
  /** The Etude whose events alone are shown. One that is gone is no filter. */
  readonly etude: string | null;
}

export interface TimelineViewStore extends Store<TimelineViewState> {
  show(view: TimelineView): void;
  toggle(event: string): void;
  /** Opens these, whichever were open. */
  unfold(events: readonly string[]): void;
  /** Puts an event in the panel, or with null puts the panel away. */
  showBeside(event: string | null): void;
  /** Shows only an Etude's events, or with null every event. */
  narrow(etude: string | null): void;
}

// Under the old product name, like every key beside it.
const keyFor = (worldId: string) => `worldcrafter:${worldId}:timeline`;

function load(keyValue: KeyValueStore, worldId: string): TimelineViewState {
  let stored: unknown;
  try {
    stored = JSON.parse(keyValue.getItem(keyFor(worldId)) ?? "null");
  } catch {
    stored = null;
  }
  const { view, open, beside, etude } = (stored ?? {}) as Partial<
    Record<keyof TimelineViewState, unknown>
  >;
  return {
    view: TIMELINE_VIEWS.find((each) => each === view) ?? "spine",
    open: new Set(
      Array.isArray(open) ? open.filter((id) => typeof id === "string") : [],
    ),
    beside: typeof beside === "string" ? beside : null,
    etude: typeof etude === "string" ? etude : null,
  };
}

export function createTimelineViewStore(
  keyValue: KeyValueStore,
  worldId: string,
): TimelineViewStore {
  const store = createStore(load(keyValue, worldId));
  const set = (next: TimelineViewState) => {
    store.set(next);
    try {
      keyValue.setItem(
        keyFor(worldId),
        JSON.stringify({ ...next, open: [...next.open] }),
      );
    } catch (cause) {
      // Losing it loses no writing.
      console.warn(`Could not save the timeline's view for ${worldId}`, cause);
    }
  };
  return {
    ...store,
    show: (view) => set({ ...store.get(), view }),
    narrow: (etude) => set({ ...store.get(), etude }),
    showBeside: (beside) => set({ ...store.get(), beside }),
    toggle(event) {
      const open = new Set(store.get().open);
      if (!open.delete(event)) open.add(event);
      set({ ...store.get(), open });
    },
    unfold(events) {
      const { open } = store.get();
      if (events.some((event) => !open.has(event)))
        set({ ...store.get(), open: new Set([...open, ...events]) });
    },
  };
}
