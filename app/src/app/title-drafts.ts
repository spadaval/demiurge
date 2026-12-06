import type { ResultAsync } from "neverthrow";
import { createStore, type Store } from "~/workspace/store";
import type { CommandError } from "~/workspace/workspace";

/** What a title field shows over the stored name. */
export interface TitleDraftState {
  /**
   * What the writer typed, while it differs in standing from the stored
   * name: being typed, on its way, or refused. Null when the field shows
   * the stored name.
   */
  readonly text: string | null;
  /** Why the last rename was refused, until one is saved. */
  readonly problem: CommandError | null;
}

/** One name being edited: a scene's, a loose document's, an article's. */
export interface TitleDraft {
  readonly state: Store<TitleDraftState>;
  /** The writer typed `text`. */
  type(text: string): void;
  /**
   * Sends what was typed since the last commit, or a refused name again, to
   * `rename`. Does nothing when there is nothing new: leaving the field and
   * then unmounting it submit once. Every commit goes to `rename`, even one
   * back to the name shown now, which is stale while an earlier rename is
   * still queued. `rename` resolves once the new name is what every view
   * reads.
   */
  commit(rename: (text: string) => ResultAsync<void, CommandError>): void;
}

export interface TitleDrafts {
  /** The draft for `key` (a document ID), the same one each time. */
  of(key: string): TitleDraft;
}

/**
 * Title drafts, kept per document rather than in a mounted field, so a draft,
 * its pending rename and a refusal survive the field going away: moving the
 * editor to another pane mounts a new field for the same document.
 */
export function createTitleDrafts(): TitleDrafts {
  const drafts = new Map<string, TitleDraft>();
  return {
    of(key) {
      let draft = drafts.get(key);
      if (draft === undefined) {
        draft = createTitleDraft();
        drafts.set(key, draft);
      }
      return draft;
    },
  };
}

function createTitleDraft(): TitleDraft {
  const state = createStore<TitleDraftState>({ text: null, problem: null });
  // Whether there is something to send (typed since the last commit, or
  // refused), and which commit is the latest.
  let edited = false;
  let latest = 0;
  return {
    state,
    type(text) {
      edited = true;
      state.set({ ...state.get(), text });
    },
    commit(rename) {
      const { text } = state.get();
      if (!edited || text === null) return;
      edited = false;
      const attempt = ++latest;
      void rename(text).then((renamed) => {
        // Only the latest commit speaks for the draft.
        if (attempt !== latest) return;
        if (renamed.isErr()) {
          // The refused name stays shown, and the next commit sends it
          // again unless the writer has typed since.
          edited = true;
          state.set({ ...state.get(), problem: renamed.error });
        } else {
          // Saved: show the stored name again, unless the writer has typed
          // since, which stays until it is committed.
          state.set({ text: edited ? state.get().text : null, problem: null });
        }
      });
    },
  };
}
