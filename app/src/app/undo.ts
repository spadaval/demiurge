/**
 * What each agent run changed, and taking it back (docs/rebuild/history.md,
 * "Undoing a change"). A conversation asks for its runs (`runsOf`) and shows
 * each one that changed something (`run-change.tsx`).
 */
import { err, ok, type Result, ResultAsync } from "neverthrow";
import type { CallSoFar } from "~/agent/doing";
import { loadSessionLog, stepRecordId } from "~/agent/records";
import { runOrigin } from "~/agent/runner";
import type { HistoryEntry } from "~/storage/change-log";
import type { StorageAdapter, StorageError } from "~/storage/types";
import { storyRecordId } from "~/story/store";
import type { Conflict, Text } from "~/sync/conflicts";
import type { ChangeOf } from "~/undo/bring";
import {
  describeChange,
  describeStay,
  type Names,
  type ShownChange,
  type ShownStay,
} from "~/undo/describe";
import type { Merged } from "~/undo/merge";
import {
  isListPart,
  type Stayed,
  type StayedPart,
  type StayReason,
  withOlder,
} from "~/undo/plan";
import {
  canPutBack,
  isBack,
  loadStayed,
  type Moment,
  readKeepers,
  type UndoError,
  type Undone,
  type UndoState,
  undoState,
  type Written,
} from "~/undo/undo";
import {
  bringInWorkspace,
  makeMainInWorkspace,
  mergeInWorkspace,
  type OpenUndoError,
  type OpenUndoOptions,
  putBackInWorkspace,
  restoreInWorkspace,
  restoreWorldInWorkspace,
  settleInWorkspace,
  undoInWorkspace,
} from "~/undo/workspace";
import { countFromHere, type WorldMoment } from "~/undo/world";
import { createStore, type Store } from "~/workspace/store";
import type { Workspace } from "~/workspace/workspace";
import type { ArticleDrafts, ArticleSubject } from "./article-drafts";
import type { Articles } from "./articles";
import type { Bible } from "./bible";
import type { DocumentWork } from "./document-work";
import { articleDraftKey, documentDraftKey } from "./draft-key";
import {
  describeSaveStatus,
  describeStorageError,
  READ_ONLY,
} from "./environment";
import type { Generation } from "./generation";
import type { Manuscript } from "./manuscript";
import { linkedName } from "./names";
import { objectKey } from "./objects";
import type { Renames } from "./renames";
import type { AppTrees } from "./story-trees";
import { SYNC_WORDS } from "./sync-words";
import type { AppTalk } from "./talk";
import type { TitleDrafts } from "./title-drafts";
import type { Trash } from "./trash";

/** Something an undo, or its undo, left as it is, that still differs. */
export interface StayView {
  readonly key: string;
  readonly shown: ShownStay;
  readonly canPutBack: boolean;
  readonly stay: Stayed;
  /** The change whose undoing left it. */
  readonly of: string;
}

export interface RunView {
  /** The run's change ID. */
  readonly change: string;
  readonly shown: ShownChange;
  readonly undone: boolean;
  /** What undoing or redoing it takes back. */
  readonly next: string;
  readonly stays: readonly StayView[];
}

/** The runs of one session: what each stored request belonged to. */
export interface SessionRuns {
  readonly byRequest: ReadonlyMap<string, string>;
  /** The last run's change ID. */
  readonly last: string | null;
  /** What each run called, by its change ID, for what it looked at. */
  readonly calls: ReadonlyMap<string, readonly CallSoFar[]>;
}

export interface AppUndo {
  readonly readOnly: boolean;
  /** Each run asked for; null when it changed nothing a reader would see. */
  readonly runs: Store<ReadonlyMap<string, RunView | null>>;
  /** What the last command on a run came to, when it needs saying. */
  readonly notes: Store<ReadonlyMap<string, RunNote>>;
  /** The run being undone or put back, which nothing else can start on. */
  readonly working: Store<string | null>;
  runsOf(session: string): Promise<Result<SessionRuns, string>>;
  load(change: string): Promise<void>;
  /** Takes the run back, or brings it again once it is undone. */
  toggle(change: string): Promise<void>;
  putBack(change: string, stay: StayView): Promise<void>;
  /** Why these documents can't be written from outside now; null when they can. */
  ready(documents: ReadonlySet<string>): string | null;
  /**
   * Takes a document or a paragraph back to a moment. Like the two below, it
   * gives the change it made, or null, and leaves its note under
   * `historyKey` of the document.
   */
  restore(moment: Moment): Promise<string | null>;
  /** Puts back a paragraph as it was before `change`, removed ones included. */
  restoreBefore(
    document: string,
    block: string,
    change: string,
  ): Promise<string | null>;
  /**
   * Takes the whole world back to a moment, or makes a version Main's text.
   * Gives the change it made, or null, and leaves its note under `WORLD_KEY`.
   */
  restoreWorld(moment: WorldMoment): Promise<string | null>;
  makeMain(id: string): Promise<string | null>;
  /** Brings a version's changes into the open one. The same way. */
  merge(id: string): Promise<string | null>;
  /** Brings one change of another version into the open one. The same way. */
  bring(from: ChangeOf): Promise<string | null>;
  /**
   * Puts a conflict's other text in place, or keeps what is there when it is
   * null (`sync/conflicts.ts`). Gives the change it made, or null, and leaves
   * its note under `CONFLICTS_KEY`.
   */
  settle(conflict: Conflict, text: Text | null): Promise<string | null>;
  /** Undoes that, which lists the text again, or does it again. */
  toggleSettled(change: string): Promise<string | null>;
  /** Drops the note kept under `key`. */
  forget(key: string): void;
  /** Takes back what one of the two above did, or does it again. */
  toggleRestore(document: string, change: string): Promise<string | null>;
}

/** Where `notes` has what History last did to a document. */
export const historyKey = (document: string) => `history/${document}`;

/** Where `notes` has what Versions last did to the whole world. */
export const WORLD_KEY = "world";

/** Where `notes` has what the list of conflicts last did. */
export const CONFLICTS_KEY = "conflicts";

export interface RunNote {
  readonly kind: "done" | "problem";
  readonly text: string;
}

export interface AppUndoInput {
  readonly workspace: Workspace;
  readonly bible: Bible;
  readonly trees: AppTrees;
  readonly talk: AppTalk;
  readonly manuscript: Manuscript;
  readonly generation: Generation;
  readonly documentWork: DocumentWork;
  readonly articles: Articles;
  readonly articleDrafts: ArticleDrafts;
  readonly titleDrafts: TitleDrafts;
  readonly renames: Renames;
  readonly trash: Trash;
}

const REFUSED: Readonly<Record<StayReason, string>> = {
  changed: "It was changed again since.",
  removed: "What held it has been removed.",
  needed: "Something written since uses what is there now.",
  missing: "It needs something that is gone.",
  trashed: "Its writing is in Trash. Restore that first.",
  unreadable: "The story couldn't be read with it.",
};

export function createAppUndo(input: AppUndoInput): AppUndo {
  const { workspace, bible, documentWork, generation } = input;
  const { storage } = bible;
  const runs = createStore<ReadonlyMap<string, RunView | null>>(new Map());
  const notes = createStore<ReadonlyMap<string, RunNote>>(new Map());
  const working = createStore<string | null>(null);
  /**
   * What the last Undo or Redo of a run left when it could change nothing, so
   * no report of it was stored, and the change it tried to take back.
   */
  const untouched = new Map<
    string,
    { readonly of: string; readonly stayed: readonly StayedPart[] }
  >();
  const reads = new Map<string, number>();

  const setNote = (change: string, note: RunNote | null) => {
    const next = new Map(notes.get());
    if (note === null) next.delete(change);
    else next.set(change, note);
    notes.set(next);
  };

  /** What the last Undo or Redo of a run left, and the change it was of. */
  const leftBy = async (
    change: string,
    state: UndoState,
    next: string,
  ): Promise<{ of: string; stayed: readonly StayedPart[] }> => {
    // It says what the button would still run into, so it goes first.
    const nothing = untouched.get(change);
    if (nothing?.of === next) return nothing;
    if (state.latest === null) return { of: change, stayed: [] };
    if (state.undone)
      return {
        of: change,
        stayed: unwrap(await loadStayed(storage, state.latest)),
      };
    // An undo that was itself undone left what couldn't be brought again.
    const again = unwrap(await undoState(storage, state.latest)).latest;
    return {
      of: state.latest,
      stayed: again === null ? [] : unwrap(await loadStayed(storage, again)),
    };
  };

  const read = async (change: string): Promise<RunView | null> => {
    const entries = unwrap(await storage.history.entries(change));
    const state = unwrap(await undoState(storage, change));
    const names: Names = {
      rows: new Map(
        unwrap(await storage.storyRecords.list()).map((row) => [row.id, row]),
      ),
      documents: new Map(workspace.documents.get().map((d) => [d.id, d])),
      keepers: unwrap(await readKeepers(storage, entries)),
    };
    const annotated = await loadAnnotated(storage, entries);
    const shown = describeChange(entries, names, annotated);
    if (shown === null) return null;
    const next = state.undone && state.latest !== null ? state.latest : change;
    const { of, stayed } = await leftBy(change, state, next);
    // An undo can touch records its run didn't, so its own entries name them.
    const undoneEntries =
      of === change ? entries : unwrap(await storage.history.entries(of));
    const undoneAnnotated =
      of === change ? annotated : await loadAnnotated(storage, undoneEntries);
    const keepers =
      of === change
        ? (names.keepers ?? new Map())
        : unwrap(await readKeepers(storage, undoneEntries));
    const undoneNames = { ...names, keepers };
    const stays: StayView[] = [];
    for (const stay of withOlder(
      undoneEntries,
      stayed,
      names.rows.values(),
      keepers,
    )) {
      const current = unwrap(await loadCurrent(storage, stay));
      if (isBack(stay, current)) continue;
      stays.push({
        key: `${stay.collection}/${stay.key}/${stay.part ?? ""}`,
        shown: describeStay(stay, undoneEntries, undoneNames, undoneAnnotated),
        canPutBack: canPutBack(stay, current),
        stay,
        of,
      });
    }
    return {
      change,
      shown,
      undone: state.undone,
      next,
      stays,
    };
  };

  const load = async (change: string) => {
    const turn = (reads.get(change) ?? 0) + 1;
    reads.set(change, turn);
    let view: RunView | null;
    try {
      view = await read(change);
    } catch (cause) {
      if (!(cause instanceof ReadProblem)) throw cause;
      if (reads.get(change) === turn)
        setNote(change, {
          kind: "problem",
          text: `What this changed couldn't be read. ${describeStorageError(cause.error)}`,
        });
      return;
    }
    if (reads.get(change) !== turn) return;
    runs.set(new Map(runs.get()).set(change, view));
  };

  /** Work on these documents that no session knows of. */
  const ready = (documents: ReadonlySet<string>): string | null => {
    if (input.trash.removing.get().size || input.trash.restoring.get().size)
      return "A Trash operation is still saving. Try again once it finishes.";
    for (const id of documents)
      if (generation.active(id).get() !== null)
        return `Text is being written in “${titleOf(id)}”. Stop it or let it finish, then try again.`;
    return documentWork.busy(documents)
      ? "Finish or stop the work on one of these documents first."
      : null;
  };

  /** Whether a name is typed over in the sidebar or a list, and not saved. */
  const renaming = (key: string) =>
    typeof input.renames.peek(key)?.state.get().to === "string";

  /** The writer's unsaved words about what would be gone. */
  const unsavedAbout = ({ closed, removedRecords }: Written) => {
    const state = bible.state.get();
    if (state.kind !== "ready") return null;
    const { story } = state;
    const gone = new Set(removedRecords);
    const articles = [
      ...story.actors.map(({ id, name }) => ({ kind: "actor", id, name })),
      ...story.objects.map(({ id, name }) => ({ kind: "object", id, name })),
      ...story.entities.map(({ id, name }) => ({ kind: "entity", id, name })),
    ] as readonly (ArticleSubject & { readonly name: string })[];
    for (const { name, ...subject } of articles) {
      if (!gone.has(storyRecordId(subject.kind, subject.id))) continue;
      const { dirty, saving } = input.articles.summary(subject).state.get();
      if (
        dirty ||
        saving ||
        input.articleDrafts.unsaved(subject) ||
        renaming(objectKey({ kind: "article", ref: subject })) ||
        input.titleDrafts.of(articleDraftKey(subject)).hasPending()
      )
        return `“${name}” has unsaved changes. Save or discard them first.`;
    }
    for (const id of closed)
      if (input.titleDrafts.of(documentDraftKey(id)).hasPending())
        return `Save or discard the edited title of “${titleOf(id)}” first.`;
    for (const { id } of story.scenes)
      if (
        gone.has(storyRecordId("scene", id)) &&
        renaming(objectKey({ kind: "scene", id }))
      )
        return "Save or cancel the scene's new name first.";
    return null;
  };

  const titleOf = (id: string) => {
    const state = bible.state.get();
    return (
      (state.kind === "ready" ? linkedName(state.story, id) : undefined) ||
      workspace.documents.get().find((document) => document.id === id)?.title ||
      "Untitled"
    );
  };

  const options: OpenUndoOptions = {
    ready,
    beforeCommit: (written) => {
      const message =
        ready(
          new Set([
            ...written.documents.map(({ id }) => id),
            ...written.closed,
          ]),
        ) ??
        unsavedAbout(written) ??
        (written.collections.has("treeRecords") && input.trees.isBusy()
          ? "Stop the text being written in the story tree first."
          : null);
      return message === null ? ok(undefined) : errBlocked(message);
    },
  };

  const describe = (error: OpenUndoError | StorageError): string => {
    switch (error.kind) {
      case "blocked":
        return error.message;
      case "no_change":
        return "This worldline has no record of that change.";
      case "invalid_story":
        return `The story couldn't be read, so nothing was changed. ${error.message}`;
      case "refused":
        return REFUSED[error.reason];
      case "held_open": {
        const name = `“${titleOf(error.documentId)}”`;
        switch (error.refusal.kind) {
          case "generating":
            return `Text is being written in ${name}. Stop it or let it finish, then try again.`;
          case "read_only":
            return `Nothing was changed. ${name}: ${READ_ONLY}`;
          case "unsaved":
            return `Nothing was changed, because ${name} has writing that isn't saved. ${describeSaveStatus(error.refusal.status)}`;
          case "closed":
            return `${name} was closed. Try again.`;
        }
        break;
      }
      default:
        return `Nothing was changed. ${describeStorageError(error)}`;
    }
  };

  /**
   * One command at a time, with every view that reads the world told after.
   * `reload` reads again what the screen says about `change`.
   */
  const run = async <Done extends Undone>(
    change: string,
    command: () => ResultAsync<Done, OpenUndoError>,
    done: (result: Done) => string | null,
    reload: () => Promise<void> = () => load(change),
  ): Promise<string | null> => {
    if (workspace.readOnly || working.get() !== null) return null;
    working.set(change);
    setNote(change, null);
    const release = bible.edits.hold();
    try {
      const result = await command();
      if (result.isErr()) {
        setNote(change, { kind: "problem", text: describe(result.error) });
        // Whatever failed, the line says what the world is like now.
        await reload();
        return null;
      }
      const { written } = result.value;
      const text = done(result.value);
      await refreshViews(input, written);
      await reload();
      if (text !== null) setNote(change, { kind: "done", text });
      return result.value.change;
    } finally {
      release();
      working.set(null);
    }
  };

  /** A command from History, which reads the log again by itself. */
  const fromHistory = (
    document: string,
    command: () => ResultAsync<Undone, OpenUndoError>,
    said: string,
  ) =>
    run(
      historyKey(document),
      command,
      ({ outcome, stayed }) =>
        outcome === "already"
          ? "It already says that."
          : outcome === "nothing"
            ? "Nothing was changed: all of it has changed since."
            : stayed.length > 0
              ? "Done, except for what has changed since, which stayed as it is."
              : said,
      async () => {},
    );

  /** Undoes a change of the writer's, or brings it again once undone. */
  const toggled = (change: string) =>
    new ResultAsync<UndoState, OpenUndoError>(
      undoState(storage, change),
    ).andThen(({ undone, latest }) =>
      undoInWorkspace(
        workspace,
        storage,
        undone && latest !== null ? latest : change,
        options,
      ),
    );

  return {
    readOnly: workspace.readOnly,
    runs,
    notes,
    working,
    ready,
    async runsOf(session) {
      const log = await loadSessionLog(storage, session);
      return log
        .map(({ session: { runs: all }, steps }): SessionRuns => {
          const byRequest = new Map<string, string>();
          const calls = new Map<string, CallSoFar[]>();
          for (const step of steps) {
            const change = changeOf(session, step.run);
            byRequest.set(stepRecordId(session, step.index), change);
            const made = step.calls.flatMap(({ call, result }) =>
              result.ok ? [call.function] : [],
            );
            calls.set(change, [...(calls.get(change) ?? []), ...made]);
          }
          return {
            byRequest,
            calls,
            last: all.length === 0 ? null : changeOf(session, all.length),
          };
        })
        .mapErr((error) =>
          "message" in error ? error.message : "The session can't be read.",
        );
    },
    load,
    async toggle(change) {
      const view = runs.get().get(change);
      if (!view) return;
      await run(
        change,
        () => undoInWorkspace(workspace, storage, view.next, options),
        ({ outcome, stayed }) => {
          if (outcome === "nothing")
            untouched.set(change, {
              of: view.next,
              stayed: stayed.map(({ older: _, ...part }) => part),
            });
          else untouched.delete(change);
          return outcome === "nothing"
            ? view.undone
              ? "Nothing could be brought back: all of it has changed since."
              : "Nothing was undone: all of it has changed since."
            : outcome === "already"
              ? "This was already done."
              : null;
        },
      );
    },
    async putBack(change, { stay, of }) {
      await run(
        change,
        () => putBackInWorkspace(workspace, storage, of, stay, options),
        ({ outcome }) =>
          outcome === "already"
            ? "It already says that."
            : isOrder(stay)
              ? "The older order is back."
              : "The older text is back.",
      );
    },
    restore: (moment) =>
      fromHistory(
        moment.document,
        () => restoreInWorkspace(workspace, storage, moment, options),
        moment.block === undefined
          ? "The older text is back. Undo is beside this change."
          : "The older paragraph is back.",
      ),
    restoreBefore: (document, block, change) =>
      fromHistory(
        document,
        () =>
          putBackInWorkspace(
            workspace,
            storage,
            change,
            {
              collection: "documents",
              key: document,
              part: `block:${block}`,
              reason: "changed",
            },
            options,
          ),
        "The older paragraph is back.",
      ),
    toggleRestore: (document, change) =>
      fromHistory(
        document,
        () => toggled(change),
        "Done. The text is as it was before.",
      ),
    settle: (conflict, text) =>
      run(
        CONFLICTS_KEY,
        () => settleInWorkspace(workspace, storage, conflict, text, options),
        ({ outcome }) =>
          outcome === "already"
            ? SYNC_WORDS.settledAlready
            : text
              ? SYNC_WORDS.taken
              : SYNC_WORDS.kept,
        async () => {},
      ),
    async toggleSettled(change) {
      const state = await undoState(storage, change);
      const undone = state.isOk() && state.value.undone;
      return run(
        CONFLICTS_KEY,
        () => toggled(change),
        () => (undone ? SYNC_WORDS.settledAgain : SYNC_WORDS.takenBack),
        async () => {},
      );
    },
    restoreWorld: (moment) =>
      run(
        WORLD_KEY,
        () => restoreWorldInWorkspace(workspace, storage, moment, options),
        ({ outcome }) =>
          outcome === "already"
            ? "The world already says that."
            : "The world is as it was then. Undo is beside this change.",
        async () => {},
      ),
    async makeMain(id) {
      const change = await run(
        WORLD_KEY,
        () => makeMainInWorkspace(workspace, storage, id, options),
        ({ outcome }) =>
          outcome === "already"
            ? "Prime says the same as that worldline already."
            : "Prime now says what that worldline does. Undo is beside this change.",
        async () => {},
      );
      // Only what the next one says it counts depends on this.
      if (change !== null) await countFromHere(storage, id);
      return change;
    },
    merge: (id) =>
      run(
        WORLD_KEY,
        () => mergeInWorkspace(workspace, storage, id, options),
        (done) => broughtIn(done, "Its changes are in."),
        async () => {},
      ),
    bring: (from) =>
      run(
        WORLD_KEY,
        () => bringInWorkspace(workspace, storage, from, options),
        (done) => broughtIn(done, "That change is in."),
        async () => {},
      ),
    forget: (key) => {
      if (working.get() !== key) setNote(key, null);
    },
  };
}

const broughtIn = ({ outcome, listed }: Merged, said: string) =>
  outcome === "already"
    ? "There is nothing new to bring in."
    : [
        said,
        listed === 0
          ? null
          : `${listed === 1 ? "One thing was" : `${listed} things were`} changed in both worldlines: choose under Settings, Worlds.`,
        "Undo is beside this change.",
      ]
        .filter(Boolean)
        .join(" ");

/** Tells every view that reads the world what a write from outside did. */
export async function refreshViews(
  views: Pick<
    AppUndoInput,
    "workspace" | "documentWork" | "manuscript" | "talk" | "trash" | "trees"
  >,
  { closed, collections }: Written,
): Promise<void> {
  if (closed.length > 0) views.documentWork.removed(new Set(closed));
  await Promise.all([
    views.workspace.refreshDocuments(),
    views.manuscript.refresh(),
    views.talk.refresh(),
    views.trash.refresh(),
    ...(collections.has("treeRecords") ? [views.trees.refresh()] : []),
    ...(collections.has("talkRecords") || collections.has("agentRecords")
      ? [...views.talk.views.get().keys()].map((id) => views.talk.open(id))
      : []),
  ]);
}

const changeOf = (session: string, run: number) =>
  runOrigin(session, run).change as string;

const errBlocked = (message: string): Result<void, UndoError> =>
  err({ kind: "blocked", message });

const isOrder = ({ collection, key, part }: Stayed) =>
  part !== null && isListPart(collection, key, part);

export class ReadProblem extends Error {
  constructor(readonly error: StorageError) {
    super(error.kind);
  }
}
export const unwrap = <T>(result: Result<T, StorageError>): T => {
  if (result.isErr()) throw new ReadProblem(result.error);
  return result.value;
};

/** The document each annotation in a change is about, while it exists. */
export async function loadAnnotated(
  storage: Pick<StorageAdapter, "annotations">,
  entries: readonly HistoryEntry[],
): Promise<ReadonlyMap<string, string>> {
  const found = new Map<string, string>();
  for (const { records } of entries)
    for (const { collection, key } of records) {
      if (collection !== "annotations" || found.has(key)) continue;
      const record = await storage.annotations.load(key);
      if (record.isOk()) found.set(key, record.value.documentId);
      else if (record.error.kind !== "not_found")
        throw new ReadProblem(record.error);
    }
  return found;
}

async function loadCurrent(
  storage: StorageAdapter,
  { collection, key }: Stayed,
): Promise<Result<unknown, StorageError>> {
  const read = async <T>(from: ResultAsync<T, StorageError>) => {
    const record = await from;
    return record.isErr() && record.error.kind === "not_found"
      ? ok(undefined)
      : record;
  };
  switch (collection) {
    case "documents":
      return read(storage.documents.load(key));
    case "annotations":
      return read(storage.annotations.load(key));
    case "worldEntries":
      return read(storage.worldEntries.load(key));
    case "outlines":
      return read(storage.outlines.load(key));
    case "timelines":
      return read(storage.timelines.load(key));
    case "storyRecords":
      return read(storage.storyRecords.load(key));
    case "treeRecords":
      return read(storage.treeRecords.load(key));
    // Undo never touches these (`undoable`).
    case "talkRecords":
    case "agentRecords":
      return ok(undefined);
  }
}
