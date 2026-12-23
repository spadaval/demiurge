/**
 * Names being typed over in the sidebar. The field that shows one can go
 * away while it is unsaved, as when its section folds, so its words live
 * here. A manuscript download and Find ask here too: neither may pass off
 * the old name as the current one.
 */
import { createStore } from "~/workspace/store";

export interface RenameState {
  /** What is typed; null until something is. */
  readonly to: string | null;
  readonly saving: boolean;
  /** Why the last try was refused. */
  readonly problem: string | null;
}

const untouched: RenameState = { to: null, saving: false, problem: null };

export function createRename() {
  const state = createStore(untouched);
  let revision = 0;
  const edited = (next: RenameState) => {
    revision++;
    state.set(next);
  };
  return {
    state,
    /** Changes whenever the name in question may have. */
    revision: () => revision,
    type(to: string) {
      edited({ ...state.get(), to, problem: null });
    },
    begin() {
      state.set({ ...state.get(), saving: true, problem: null });
    },
    settle(problem: string | null) {
      edited(
        problem === null
          ? untouched
          : { ...state.get(), saving: false, problem },
      );
    },
    discard() {
      // Closing the field can't call back a write already on its way.
      const now = state.get();
      if (!now.saving && now.to !== null) edited(untouched);
    },
  };
}

export type Rename = ReturnType<typeof createRename>;

/** Every rename under way, by `objectKey`. */
export function createRenames() {
  const all = new Map<string, Rename>();
  const changed = createStore(0);
  return {
    changed,
    peek: (key: string) => all.get(key),
    of(key: string): Rename {
      let rename = all.get(key);
      if (!rename) {
        rename = createRename();
        all.set(key, rename);
        rename.state.subscribe(() => changed.set(changed.get() + 1));
      }
      return rename;
    },
    saving: (key: string) => all.get(key)?.state.get().saving ?? false,
    /** A name typed and not saved, or refused. */
    hasPending: () =>
      [...all.values()].some((rename) => rename.state.get().to !== null),
    /** Remembers now; then says whether a name is settled and the same. */
    checkpoint() {
      const then = new Map([...all].map(([key, r]) => [key, r.revision()]));
      return (key: string) => {
        const rename = all.get(key);
        return (
          !rename ||
          (rename.state.get().to === null &&
            rename.revision() === (then.get(key) ?? 0))
        );
      };
    },
  };
}

export type Renames = ReturnType<typeof createRenames>;
