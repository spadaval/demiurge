import type { Result, ResultAsync } from "neverthrow";
import { recordedAs } from "~/storage/origin";
import type {
  BatchWrite,
  CollectionName,
  StorageAdapter,
  StorageError,
} from "~/storage/types";
import type { StoryCommand } from "~/story/commands";
import {
  executeStoryCommand,
  executeStoryPlan,
  loadStory,
  type StoryExecuted,
  type StoryStoreError,
} from "~/story/store";
import type { Story, StoryError } from "~/story/story";
import {
  type PlannedCommand,
  runStoryCommand,
  type StoryToolResult,
} from "~/story/tools";
import { createStore, type Store } from "~/workspace/store";
import { activeStory } from "../story/trash";
import { describeRefusal } from "./environment";
import { createPendingEdits } from "./pending-edits";

export type BibleState =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly story: Story }
  | { readonly kind: "error"; readonly message: string };

/**
 * The world's story bible as the app reads it (`src/story/store.ts`), kept
 * live: every write of a story record through `storage` reads it again,
 * whoever makes the write (a command, an agent's tool call, a restore), so
 * the inspector, the scene apparatus and the stamp follow the bible as it
 * changes.
 */
export interface Bible {
  /** Direct record, scene and citation changes outside document autosave. */
  readonly edits: ReturnType<typeof createPendingEdits>;
  /** Invalidates writing immediately after a commit, even if the bible refresh fails. */
  readonly committed: Store<number>;
  /** The active view only. Commands load and edit the complete stored graph. */
  readonly state: Store<BibleState>;
  /**
   * Reads the bible again. A failed read keeps the last story shown, if
   * there was one, so a passing storage error doesn't blank the inspector;
   * the error is in `error` until a read succeeds. Calls made while a read
   * runs share one more read after it.
   */
  refresh(): Promise<void>;
  /** Why the last read failed, or null. */
  readonly error: Store<string | null>;
  /**
   * The adapter every writer of the bible in this app uses: give it to an
   * agent runner, `executeStoryTool` or `executeStoryCommand`. A write that
   * goes around it is not seen until the next `refresh`.
   */
  readonly storage: StorageAdapter;
  /** Applies a story command to the stored bible. */
  execute(
    command: StoryCommand,
    now?: number,
  ): ResultAsync<StoryExecuted, StoryStoreError>;
  /**
   * Applies a story command as the story agent's tool call of the same name
   * does (`runStoryCommand`), and gives its result: a refusal, or what the
   * edit kept and what may still state what it changed. A direct edit in
   * the inspector goes through here. One that depends on what the bible
   * holds is planned from it just before the save (`PlannedCommand`).
   */
  edit(
    command: StoryCommand | PlannedCommand,
    now?: number,
  ): ResultAsync<StoryToolResult, StoryStoreError>;
  /**
   * Several commands saved as one change, called `label` in History. They are
   * worked out from the bible as it is just before the save, and a refusal
   * saves none of them. They may take nothing away that has an editor.
   */
  editTogether(
    label: string,
    plan: (story: Story) => Result<readonly StoryCommand[], StoryError>,
  ): ResultAsync<StoryExecuted, StoryStoreError>;
}

/**
 * The bible over `base`, which in the app is the workspace's connected
 * storage, so a read follows reconnects.
 */
export function createBible(base: StorageAdapter): Bible {
  const state = createStore<BibleState>({ kind: "loading" });
  const error = createStore<string | null>(null);
  let running: Promise<void> | null = null;
  let stale = false;

  const read = async () => {
    do {
      stale = false;
      const loaded = await loadStory(storage);
      if (loaded.isOk()) {
        error.set(null);
        state.set({ kind: "ready", story: activeStory(loaded.value) });
        continue;
      }
      const message = describeBibleError(loaded.error);
      error.set(message);
      if (state.get().kind !== "ready") state.set({ kind: "error", message });
    } while (stale);
  };

  function refresh(): Promise<void> {
    if (running !== null) {
      stale = true;
      return running;
    }
    running = read().finally(() => {
      running = null;
    });
    return running;
  }

  const edits = createPendingEdits();
  const committed = createStore(0);
  const storage = watchStoryWrites(
    base,
    () => {
      committed.set(committed.get() + 1);
      void refresh();
    },
    () => error.get() !== null,
  );
  const writing = (label: string) =>
    recordedAs(storage, { who: "writer", label });
  return {
    state,
    committed,
    error,
    refresh,
    storage,
    edits,
    execute: (command, now) =>
      edits.track(executeStoryCommand(writing(command.type), command, now)),
    edit: (command, now) =>
      edits.track(
        runStoryCommand(writing(command.type), command, now).map(
          ({ result }) => result,
        ),
      ),
    editTogether: (label, plan) =>
      edits.track(
        executeStoryPlan<StoryError>(writing(label), {
          removals: [],
          plan,
          now: Date.now(),
        }),
      ),
  };
}

const writesStory = (write: BatchWrite) =>
  write.kind === "saveStoryRecord" || write.kind === "deleteStoryRecord";

/**
 * `storage`, calling `onWrite` after each write that changes story records
 * succeeds: a save or delete in `storyRecords`, a batch with a story write,
 * a restore. A settled guarded attempt also retries a failed visible read,
 * even when it reconciles an earlier commit without writing again.
 */
export function watchStoryWrites(
  storage: StorageAdapter,
  onWrite: () => void,
  refreshNeeded: () => boolean = () => false,
): StorageAdapter {
  const after = <T>(written: T): T => {
    onWrite();
    return written;
  };
  const records = storage.storyRecords;
  const guardedWrite = storage.guardedWrite?.bind(storage);
  return {
    documents: storage.documents,
    worldEntries: storage.worldEntries,
    annotations: storage.annotations,
    requests: storage.requests,
    outlines: storage.outlines,
    timelines: storage.timelines,
    storyRecords: {
      save: (record, origin) => records.save(record, origin).map(after),
      load: (key) => records.load(key),
      list: () => records.list(),
      listOfKind: (kind) => records.listOfKind(kind),
      delete: (key, origin) => records.delete(key, origin).map(after),
      listTombstones: () => records.listTombstones(),
    },
    agentRecords: storage.agentRecords,
    talkRecords: storage.talkRecords,
    treeRecords: storage.treeRecords,
    readWriting: () => storage.readWriting(),
    ...(guardedWrite
      ? {
          guardedWrite: <T, E extends { readonly kind: string }>(
            attempt: (
              storage: StorageAdapter,
            ) => ResultAsync<T, E | StorageError>,
            collection?: CollectionName,
          ) => {
            let touched = false;
            const settled = () => {
              if (touched || refreshNeeded()) onWrite();
            };
            return guardedWrite<T, E>(
              (current) =>
                attempt({
                  ...watchStoryWrites(current, () => {
                    touched = true;
                  }),
                  batch: (writes, origin) => {
                    // A failure can be a lost acknowledgement of a real commit.
                    // Refresh after settlement even when recovery refuses a retry.
                    touched ||= writes.some(writesStory);
                    return current.batch(writes, origin);
                  },
                }),
              collection,
            )
              .map((value) => {
                settled();
                return value;
              })
              .mapErr((error) => {
                settled();
                return error;
              });
          },
        }
      : {}),
    batch: (writes, origin) =>
      writes.some(writesStory)
        ? storage.batch(writes, origin).map(after)
        : storage.batch(writes, origin),
    dump: () => storage.dump(),
    restore: (records, options, origin) =>
      storage.restore(records, options, origin).map(after),
    history: storage.history,
    versions: storage.versions,
    removeOldHistory: () => storage.removeOldHistory(),
    sync: {
      ...storage.sync,
      write: (write) =>
        write.live?.records.some((r) => r.collection === "storyRecords")
          ? storage.sync.write(write).map(after)
          : storage.sync.write(write),
    },
    close: () => storage.close(),
  };
}

const describeBibleError = (error: StoryStoreError): string =>
  error.kind === "not_found"
    ? "The world could not be read: part of it is missing."
    : `The world could not be read. ${describeRefusal(error)}`;
