/**
 * How the World rules and Continuity pages were left: which rule is open, and
 * whether the Pacing fold is. Kept for each world as workspace UI state.
 */
import { createStore, type Store, type WritableStore } from "~/workspace/store";
import type { KeyValueStore } from "~/workspace/tabs";

export interface RulesViewState {
  /** The rule that shows its code. One that is gone opens none. */
  readonly open: string | null;
  readonly pacing: boolean;
}

export interface RulesViewStore extends Store<RulesViewState> {
  open(rule: string | null): void;
  /** Opens a rule and has the page go to it. */
  seek(rule: string): void;
  /** The one to go to, until the page has. */
  readonly sought: WritableStore<string | null>;
  foldPacing(open: boolean): void;
}

// Under the old product name, like every key beside it.
const keyFor = (worldId: string) => `worldcrafter:${worldId}:rules`;

function load(keyValue: KeyValueStore, worldId: string): RulesViewState {
  let stored: unknown;
  try {
    stored = JSON.parse(keyValue.getItem(keyFor(worldId)) ?? "null");
  } catch {
    stored = null;
  }
  const { open, pacing } = (stored ?? {}) as Partial<
    Record<keyof RulesViewState, unknown>
  >;
  return {
    open: typeof open === "string" ? open : null,
    pacing: pacing === true,
  };
}

export function createRulesViewStore(
  keyValue: KeyValueStore,
  worldId: string,
): RulesViewStore {
  const store = createStore(load(keyValue, worldId));
  const sought = createStore<string | null>(null);
  const set = (change: Partial<RulesViewState>) => {
    const next = { ...store.get(), ...change };
    store.set(next);
    try {
      keyValue.setItem(keyFor(worldId), JSON.stringify(next));
    } catch (cause) {
      // Losing it loses no writing.
      console.warn(`Could not save the rules' view for ${worldId}`, cause);
    }
  };
  return {
    ...store,
    sought,
    open: (open) => set({ open }),
    seek(rule) {
      set({ open: rule });
      sought.set(rule);
    },
    foldPacing: (pacing) => set({ pacing }),
  };
}
