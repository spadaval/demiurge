/**
 * Names being typed over in place, in the sidebar or a list. The field that
 * shows one can go away while it is unsaved, as when its section folds or its
 * page closes, so its words live here, one draft for each thing: two fields
 * naming the same one show the same words. A manuscript download and Find ask
 * here too: neither may pass off the old name as the current one.
 */
import { createStore } from "~/workspace/store";

/** What names a world among them. */
export const worldKey = (id: string) => `world:${id}`;
export const worldOfKey = (key: string): string | null =>
  key.startsWith("world:") ? key.slice("world:".length) : null;

export interface RenameState {
  /** What is typed; null until something is. */
  readonly to: string | null;
  /**
   * The stored name it is typed over, so that one saved elsewhere meanwhile
   * isn't replaced unseen. Null when that isn't known.
   */
  readonly from: string | null;
  readonly saving: boolean;
  /** Why the last try was refused. */
  readonly problem: string | null;
}

const untouched: RenameState = {
  to: null,
  from: null,
  saving: false,
  problem: null,
};

export function createRename(stored: () => string | null = () => null) {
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
      const now = state.get();
      const from = now.to === null ? stored() : now.from;
      edited({ ...now, to, from, problem: null });
    },
    /** The writer is shown this stored name: saving again replaces it. */
    saw(from: string) {
      state.set({ ...state.get(), from });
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

/** Every rename under way, by `objectKey`; `stored` reads the name it has. */
export function createRenames(
  stored: (key: string) => string | null = () => null,
) {
  const all = new Map<string, Rename>();
  const changed = createStore(0);
  return {
    changed,
    peek: (key: string) => all.get(key),
    of(key: string): Rename {
      let rename = all.get(key);
      if (!rename) {
        rename = createRename(() => stored(key));
        all.set(key, rename);
        rename.state.subscribe(() => changed.set(changed.get() + 1));
      }
      return rename;
    },
    saving: (key: string) => all.get(key)?.state.get().saving ?? false,
    /** A name typed and not saved, or refused. */
    hasPending: () =>
      [...all.values()].some((rename) => rename.state.get().to !== null),
    /** What `hasPending` is about: each thing and what is typed for it. */
    pending: () =>
      [...all].flatMap(([key, rename]) => {
        const { to } = rename.state.get();
        return to === null ? [] : [{ key, to, rename }];
      }),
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
