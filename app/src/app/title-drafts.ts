import type { ResultAsync } from "neverthrow";
import { createStore, type Store } from "~/workspace/store";
import type { CommandError } from "~/workspace/workspace";
import type { DraftKey } from "./draft-key";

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
  /** Changes on typing and discard, including drafts begun during preparation. */
  readonly revision: number;
  hasPending(): boolean;
  /** Whether a committed name has yet to be saved or refused. */
  readonly saving: boolean;
  readonly state: Store<TitleDraftState>;
  /** The writer typed `text`. */
  type(text: string): void;
  /**
   * Sends what was typed since the last commit, or a refused name again, to
   * `rename`. Does nothing when there is nothing new: leaving the field and
   * then unmounting it submit once. Every commit goes to `rename`, even one
   * back to the name shown now, which is stale while an earlier rename is
   * still queued.
   */
  commit(rename: (text: string) => ResultAsync<Renamed, CommandError>): void;
  /**
   * The field shows the store as of `reading`, a value that changes with
   * each successful read of it (the bible's state). A saved draft whose save
   * the views had not read back gives way at the next reading.
   */
  observe(reading: unknown): void;
  /**
   * Drops what was typed and any refusal, so the field shows the stored
   * name again. A rename already on its way still lands, unreported.
   */
  discard(): void;
}

/** What a saved rename says about the views. */
export interface Renamed {
  /**
   * Whether every view has read the store since the save, so the name they
   * show is the stored one: the saved name, or a later one.
   */
  readonly seen: boolean;
  /** The reading the views showed when the rename resolved. */
  readonly reading: unknown;
}

export interface TitleDrafts {
  readonly changed: Store<number>;
  peek(key: DraftKey): TitleDraft | undefined;
  hasPending(): boolean;
  /** Captures edits without creating drafts. Checks include drafts begun later. */
  checkpoint(): (key: DraftKey) => boolean;
  /** The draft for `key` (a typed record identity), the same one each time. */
  of(key: DraftKey): TitleDraft;
}

/**
 * Title drafts, kept per document rather than in a mounted field, so a draft,
 * its pending rename and a refusal survive the field going away: moving the
 * editor to another pane mounts a new field for the same document.
 */
export function createTitleDrafts(): TitleDrafts {
  const drafts = new Map<DraftKey, TitleDraft>();
  const changed = createStore(0);
  return {
    changed,
    peek: (key) => drafts.get(key),
    hasPending: () => [...drafts.values()].some((d) => d.hasPending()),
    checkpoint() {
      const revisions = new Map(
        [...drafts].map(([key, d]) => [key, d.revision]),
      );
      return (key) => {
        const draft = drafts.get(key);
        return (
          !draft?.hasPending() &&
          (draft?.revision ?? 0) === (revisions.get(key) ?? 0)
        );
      };
    },
    of(key) {
      let draft = drafts.get(key);
      if (draft === undefined) {
        draft = createTitleDraft();
        drafts.set(key, draft);
        draft.state.subscribe(() => changed.set(changed.get() + 1));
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
  let revision = 0;
  let inFlight = 0;
  // A saved draft the views had not read back: the reading they showed
  // then, which the draft outlasts. Its name may be stale (a failed read
  // keeps the last story), so only a new reading tells.
  let unseen: { readonly reading: unknown } | null = null;
  const giveWay = () => {
    unseen = null;
    state.set({ text: null, problem: null });
  };
  return {
    state,
    get revision() {
      return revision;
    },
    get saving() {
      return inFlight > 0;
    },
    // An unmounted field may still show a saved title until its next reading.
    hasPending: () =>
      inFlight > 0 || (state.get().text !== null && unseen === null),
    type(text) {
      revision++;
      edited = true;
      unseen = null;
      state.set({ ...state.get(), text });
    },
    commit(rename) {
      const { text } = state.get();
      if (!edited || text === null) return;
      edited = false;
      const attempt = ++latest;
      inFlight++;
      void rename(text).then((renamed) => {
        inFlight--;
        // Only the latest commit speaks for the draft.
        if (attempt !== latest) return;
        if (renamed.isErr()) {
          // The refused name stays shown, and the next commit sends it
          // again unless the writer has typed since.
          edited = true;
          state.set({ ...state.get(), problem: renamed.error });
          return;
        }
        // Saved. Typing since stays until it is committed; otherwise the
        // stored name takes over once the views have read it.
        if (edited) state.set({ ...state.get(), problem: null });
        else if (renamed.value.seen) giveWay();
        else {
          unseen = { reading: renamed.value.reading };
          state.set({ ...state.get(), problem: null });
        }
      });
    },
    observe(reading) {
      if (unseen !== null && !Object.is(reading, unseen.reading)) giveWay();
    },
    discard() {
      if (state.get().text === null && state.get().problem === null) return;
      revision++;
      edited = false;
      latest++;
      giveWay();
    },
  };
}
