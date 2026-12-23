import {
  err,
  errAsync,
  ok,
  okAsync,
  type Result,
  type ResultAsync,
} from "neverthrow";
import type { Value } from "platejs";
import { getPassagesController } from "~/app/passages-controller";
import { canonicalize } from "~/content/canonicalize";
import {
  type ContentDocument,
  type ContentError,
  validateDocument,
} from "~/content/schema";
import {
  ChangePlugin,
  createDocumentEditor,
  type DocumentEditor,
} from "~/editor/document-editor";
import { type EditorHold, holdEditor } from "~/editor/outside-write";
import { type ChangeOrigin, newChangeId } from "~/storage/change-log";
import { recordedAs } from "~/storage/origin";
import type {
  AnnotationRecord,
  BatchWrite,
  JsonValue,
  SnapshotReason,
  StorageError,
  StoredDocument,
} from "~/storage/types";
import { isScratchpadId } from "~/story/scratchpad-id";
import {
  assertActiveDocument,
  loadScratchpad,
  saveActiveDocumentWrites,
  saveScratchpadWrites,
} from "~/story/store";
import type { StorageConnection } from "./connection";
import {
  type LiveGeneration,
  type SaveStep,
  withoutGeneration,
} from "./save-steps";
import { createStore, type Store } from "./store";

export type SaveStatus =
  | { readonly kind: "saved" }
  | { readonly kind: "unsaved" }
  | { readonly kind: "saving" }
  /**
   * The content is outside the schema, so it was not saved. It stays in the
   * editor and is checked again on the next change.
   */
  | { readonly kind: "invalid"; readonly error: ContentError }
  /** Storage failed. The save is retried, and again on the next change. */
  | { readonly kind: "failed"; readonly error: StorageError }
  /** This session never saves; `reason` says why. */
  | { readonly kind: "read_only"; readonly reason: ReadOnlyReason };

/**
 * Why a session is read-only.
 * - `other_tab`: another tab holds the world, so this tab never saves.
 * - `no_snapshot`: the snapshot taken before editing couldn't be written
 *   (for example the disk is full). Editing without it would leave the
 *   stored content unrecoverable, so the document opens to read only.
 *   Reopening it tries again.
 */
export type ReadOnlyReason =
  | { readonly kind: "other_tab" }
  | { readonly kind: "no_snapshot"; readonly error: StorageError };

export interface SessionOptions {
  readonly connection: StorageConnection;
  readonly readOnly: boolean;
  readonly now: () => number;
  /** Quiet time after the last change before saving. */
  readonly saveDelayMs: number;
  /** Wait before retrying a failed save. */
  readonly retryDelayMs: number;
  /** Schedules the save loop's delayed saves. Defaults to `setTimeout`. */
  readonly schedule?: Scheduler;
  /** Least time between periodic snapshots. Defaults to five minutes. */
  readonly snapshotIntervalMs?: number;
  readonly onSaved?: (document: StoredDocument) => void;
  /**
   * An editor the writer is already typing in that this document's session
   * takes over, rather than making its own (a World Wiki article's first
   * prose, `Workspace.provideEditor`): its content replaces the stored
   * content and is saved, and its selection, focus and anything typed while
   * the session loaded stay as they are. A read-only session doesn't take
   * it, since it could never save what the editor holds.
   */
  readonly editor?: DocumentEditor;
  /** Only the owned Scratchpad surface may opt in. */
  readonly scratchpad?: boolean;
}

export const SNAPSHOT_INTERVAL_MS = 5 * 60 * 1000;

/** Runs `callback` after `delayMs`; returns a function that cancels it. */
export type Scheduler = (callback: () => void, delayMs: number) => () => void;

export const timeoutScheduler: Scheduler = (callback, delayMs) => {
  const handle = setTimeout(callback, delayMs);
  return () => clearTimeout(handle);
};

/** Records saved in the same atomic write as the document (`saveWith`). */
export interface SidecarWrites {
  /**
   * Annotation records about this document. A record waiting to be saved is
   * replaced by a later one with the same ID.
   */
  readonly annotations?: readonly AnnotationRecord[];
  /** Also snapshots the content saved, for this reason. */
  readonly snapshot?: SnapshotReason;
}

/** What something other than this session wrote about its document. */
export interface OutsideWrite {
  /** The document as stored now; null when only its records changed. */
  readonly document: StoredDocument | null;
  readonly annotations: readonly AnnotationRecord[];
  /** The IDs of annotation records that are gone. */
  readonly removed: readonly string[];
}

/** Why a document can't be written from outside its editor now. */
export type HoldRefusal =
  /** What it holds couldn't be saved first. */
  | { readonly kind: "unsaved"; readonly status: SaveStatus }
  | { readonly kind: "read_only"; readonly reason: ReadOnlyReason }
  | { readonly kind: "generating" }
  | { readonly kind: "closed" };

/**
 * A document that is saved and takes no input, so that it can be written in
 * storage. Typing waits, and goes in on `release`.
 */
export interface SessionHold {
  /** Makes the editor, the title and the records in memory what was written. */
  show(write: OutsideWrite): void;
  release(): void;
  /**
   * Ends a session whose document is gone or in Trash, saving nothing. Its
   * editor stays shut, for as long as a view still shows it.
   */
  discard(): void;
}

/**
 * One open document: its editor and the loop that saves it. The session is
 * the only writer of its document record. Every save canonicalises and
 * validates the editor content first; nothing outside the schema is written,
 * and a refused or failed save is reported in `status`, never dropped.
 */
export interface DocumentSession {
  readonly documentId: string;
  readonly editor: DocumentEditor;
  readonly connection: StorageConnection;
  readonly now: () => number;
  readonly title: Store<string>;
  readonly status: Store<SaveStatus>;
  readonly readOnly: boolean;
  /** Why the session is read-only; `null` when it saves. */
  readonly readOnlyReason: ReadOnlyReason | null;
  setTitle(title: string): void;
  /** Saves now if anything is unsaved; resolves with the resulting status. */
  flush(): Promise<SaveStatus>;
  /**
   * Saves the document now with `writes`, as one atomic write
   * (`StorageAdapter.batch`), so the records never land without the content
   * they describe, or the content without them. If that save fails or is
   * refused (`invalid`), the writes wait and go out with the next save that
   * succeeds, retried like any failed save. Resolves with the status after
   * this attempt. Does nothing in a read-only session.
   *
   * `origin` says who made the writes and whatever changed in the document
   * since the last `mark` or save, for the change log; without one, the
   * writer, typing.
   */
  saveWith(writes: SidecarWrites, origin?: ChangeOrigin): Promise<SaveStatus>;
  /**
   * Call before changing the document for a `saveWith` with an origin: what
   * is unsaved so far is typing, and is saved as that, first.
   */
  mark(): void;
  /**
   * Says a generation is writing into the document, so that saves made
   * meanwhile record its segment as its own and the rest as typing. Call the
   * result once, when nothing more will come.
   */
  generating(live: LiveGeneration): () => void;
  /** Capture editor metadata in the same batch as the exact content it describes.
   * Called even if flush runs before Slate's deferred change notification. */
  onSaving(collect: () => AnnotationRecord | null): () => void;
  /** Prepare sidecars before capturing content. A failed read must not save
   * edits whose anchor transitions have not been resolved yet. */
  beforeSaving(prepare: () => Promise<Result<void, StorageError>>): () => void;
  onDispose(cleanup: () => void): () => void;
  /**
   * Saves the document and holds it for a write from outside its editor
   * (docs/rebuild/history.md, "Writing under an open editor"). Until the hold
   * is released, typing waits and nothing here is saved.
   */
  hold(): Promise<Result<SessionHold, HoldRefusal>>;
  /**
   * Runs `work` at once, or as soon as the hold on the document ends: for a
   * command that changes the document or the records about it.
   */
  whenFree<T>(work: () => T | PromiseLike<T>): Promise<T>;
  /** Tells whoever keeps this document's records in memory what replaced them. */
  onOutsideWrite(listener: (write: OutsideWrite) => void): () => void;
  hasUnsavedChanges(): boolean;
  /** Stops saving. Call `flush` first. */
  dispose(): void;
}

/**
 * Loads a document through the storage connection and opens it in an editor.
 * Loading goes through editor creation, so missing and repeated block IDs are
 * repaired and the tree is normalised into the schema. If that changed the
 * stored content, the session saves the repaired version.
 *
 * Snapshot policy (decision worldcrafter-js76). Storage is last-write-wins, so snapshots are what make an
 * accidental select-all + delete recoverable after it has been saved:
 * - On open, a writer session snapshots the stored content unless the
 *   document's newest snapshot already holds exactly that content. So the
 *   state before every editing session can be recovered. The reason is
 *   `repaired_on_load` when the stored content is outside the schema (the
 *   editor is about to replace it with a repaired tree), else `periodic`.
 *   If that snapshot can't be written (or the snapshots can't be read to
 *   decide), the document opens read-only with reason `no_snapshot`: the
 *   writer can still read it, and nothing replaces the stored content
 *   without a recoverable copy. A failure loading the document itself
 *   still fails the open.
 * - While editing, after a successful save, the saved content is snapshotted
 *   (`periodic`) if it differs from the session's last snapshot and at least
 *   `snapshotIntervalMs` has passed since it. A failed periodic snapshot
 *   doesn't fail the save; the next save tries again.
 * - Accepting an AI segment snapshots the accepted content
 *   (`accepted_ai_change`), in the same write as the document (`saveWith`).
 * Read-only sessions take no snapshots.
 */
export function openDocumentSession(
  documentId: string,
  options: SessionOptions,
): ResultAsync<DocumentSession, StorageError> {
  if (isScratchpadId(documentId) && !options.scratchpad)
    return errAsync({
      kind: "not_found",
      collection: "documents",
      id: documentId,
    });
  return options.connection
    .run((storage) =>
      isScratchpadId(documentId)
        ? loadScratchpad(storage).andThen((doc) =>
            doc === null
              ? errAsync<StoredDocument, StorageError>({
                  kind: "not_found",
                  collection: "documents",
                  id: documentId,
                })
              : okAsync(doc),
          )
        : assertActiveDocument(storage, documentId).andThen(() =>
            storage.documents.load(documentId),
          ),
    )
    .andThen((stored) =>
      (options.readOnly
        ? okAsync<ReadOnlyReason | null, never>({ kind: "other_tab" })
        : snapshotOnOpen(options, stored)
            .map((): ReadOnlyReason | null => null)
            .orElse((error) =>
              okAsync<ReadOnlyReason | null, never>({
                kind: "no_snapshot",
                error,
              }),
            )
      ).andThen((readOnly) =>
        options.connection
          .run((storage) =>
            isScratchpadId(documentId)
              ? okAsync(undefined)
              : assertActiveDocument(storage, documentId),
          )
          .map(() => createSession(stored, options, readOnly)),
      ),
    );
}

function snapshotOnOpen(
  { connection }: SessionOptions,
  stored: StoredDocument,
): ResultAsync<void, StorageError> {
  const content = JSON.stringify(stored.content);
  return connection.run((storage) =>
    storage.snapshots.list(stored.id).andThen((infos) => {
      const newest = infos.at(-1);
      const unchanged: ResultAsync<boolean, StorageError> = newest
        ? storage.snapshots
            .load(newest.id)
            .map((snapshot) => JSON.stringify(snapshot.content) === content)
        : okAsync(false);
      return unchanged.andThen((same) =>
        same
          ? okAsync(undefined)
          : storage.snapshots
              .save({
                documentId: stored.id,
                reason: validateDocument(stored.content).isErr()
                  ? "repaired_on_load"
                  : "periodic",
                content: stored.content,
              })
              .map(() => undefined),
      );
    }),
  );
}

function createSession(
  stored: StoredDocument,
  options: SessionOptions,
  readOnlyReason: ReadOnlyReason | null,
): DocumentSession {
  const { connection } = options;
  const readOnly = readOnlyReason !== null;
  const original = stored.content;
  // Content changed when Slate replaced the root array; selection-only
  // batches keep it.
  let seen: unknown;
  const editor =
    options.editor !== undefined && !readOnly
      ? adoptEditor(options.editor, () => noticeChanges())
      : createDocumentEditor(
          Array.isArray(original) ? (structuredClone(original) as Value) : [],
          {
            readOnly,
            onChange: () => noticeChanges(),
          },
        );
  seen = editor.children;
  const title = createStore(stored.title);
  const status = createStore<SaveStatus>(
    readOnlyReason
      ? { kind: "read_only", reason: readOnlyReason }
      : { kind: "saved" },
  );

  /** Bumped on every change; a save records the version it wrote. */
  let version = 0;
  let savedVersion = 0;
  /** What the newest snapshot holds (as JSON), and when this session knew it. */
  let lastSnapshot = { content: JSON.stringify(original), at: options.now() };
  const snapshotInterval = options.snapshotIntervalMs ?? SNAPSHOT_INTERVAL_MS;
  const scheduleTimer = options.schedule ?? timeoutScheduler;
  let cancelTimer = () => {};
  let inFlight: Promise<SaveStatus> | null = null;
  let disposed = false;

  const collectors = new Set<() => AnnotationRecord | null>();
  const preparations = new Set<() => Promise<Result<void, StorageError>>>();
  const cleanups = new Set<() => void>();
  const outsideListeners = new Set<(write: OutsideWrite) => void>();
  /** Set while the document is held: `saved` once everything has been. */
  let held: {
    readonly over: Promise<void>;
    saved: boolean;
    /** Whether the writer changed the title since then. */
    titled: boolean;
  } | null = null;

  /** One for as long as the document is open: closing it ends the burst. */
  const typing: ChangeOrigin = {
    who: "writer",
    burst: { id: newChangeId(), document: stored.id },
  };
  let live: LiveGeneration | null = null;
  /** What the next saves write, oldest first; a failed save leaves it here. */
  const steps: SaveStep[] = [];
  /**
   * How many of them, from the first, the save under way writes. Its content
   * is settled, so those can take in no more: what they took in would be
   * dropped here and saved later as the writer's typing.
   */
  let settling = 0;
  /** The document as the newest step has it. */
  let taken = {
    children: editor.children as readonly unknown[],
    title: stored.title,
  };
  /** The document as storage has it. */
  let saved = { content: original, title: stored.title };

  /** Adds what changed since the last step as `origin`'s. */
  const take = (origin: ChangeOrigin, writes: SidecarWrites = {}) => {
    taken = { children: editor.children, title: title.get() };
    const added = (writes.annotations ?? []).map(
      (record) => [record.id, record] as const,
    );
    const last = steps.at(-1);
    const joins =
      last !== undefined &&
      steps.length > settling &&
      last.origin === origin &&
      last.live === live;
    if (joins) steps.pop();
    steps.push({
      ...taken,
      origin,
      live,
      annotations: new Map([...(joins ? last.annotations : []), ...added]),
      snapshot: writes.snapshot ?? (joins ? last.snapshot : null),
    });
  };
  const mark = () => {
    if (readOnly || disposed || held?.saved) return;
    noticeChanges();
    if (taken.children !== editor.children || taken.title !== title.get())
      take(typing);
  };

  const hasUnsavedChanges = () =>
    !readOnly && (version !== savedVersion || steps.length > 0);

  const schedule = (delay: number) => {
    cancelTimer();
    if (disposed || readOnly) return;
    cancelTimer = scheduleTimer(() => void flush(), delay);
  };

  /**
   * Counts a content change. Slate reports changes a microtask after they
   * happen, so saving also checks first: a save right after an edit then
   * knows the content it writes is the newest version.
   */
  const noticeChanges = () => {
    if (editor.children === seen) return;
    seen = editor.children;
    changed();
  };

  const changed = () => {
    if (readOnly || disposed) return;
    version++;
    if (status.get().kind !== "invalid") status.set({ kind: "unsaved" });
    schedule(options.saveDelayMs);
  };

  const saveOnce = async (): Promise<SaveStatus> => {
    for (const prepare of preparations) {
      const prepared = await prepare();
      if (disposed) return status.get();
      if (prepared.isErr()) {
        const result: SaveStatus = { kind: "failed", error: prepared.error };
        status.set(result);
        schedule(options.retryDelayMs);
        return result;
      }
    }
    noticeChanges();
    const writing = version;
    const content = validateDocument(canonicalize(editor.children));
    if (content.isErr()) {
      const result: SaveStatus = { kind: "invalid", error: content.error };
      status.set(result);
      return result;
    }
    mark();
    // Only a change taken back can leave nothing: save the document anyway.
    if (steps.length === 0) take(typing);
    const collected = [...collectors].flatMap((collect) => collect() ?? []);
    // They describe the newest content, so they go out with the last step.
    const newest = steps.pop() as SaveStep;
    steps.push({
      ...newest,
      annotations: new Map([
        ...newest.annotations,
        ...collected.map((record) => [record.id, record] as const),
      ]),
    });
    status.set({ kind: "saving" });
    for (let left = steps.length; left > 0; left--) {
      const step = steps[0] as SaveStep;
      settling = left;
      const wrote = await writeStep(step, left === 1 ? content.value : null);
      settling = 0;
      if (wrote.isErr()) {
        const result: SaveStatus = { kind: "failed", error: wrote.error };
        status.set(result);
        schedule(options.retryDelayMs);
        return result;
      }
      steps.shift();
      if (left > 1) continue;
      savedVersion = writing;
      if (wrote.value) await snapshotIfDue(wrote.value);
    }
    const settled = version === writing && steps.length === 0;
    const result: SaveStatus = settled
      ? { kind: "saved" }
      : { kind: "unsaved" };
    status.set(result);
    if (!settled) schedule(options.saveDelayMs);
    return result;
  };

  /**
   * Writes one step, in one transaction for each of those who made it.
   * Resolves with the document written, or null when the step was no document
   * that can be stored: then its records go out with the next step.
   */
  const writeStep = async (
    step: SaveStep,
    checked: ContentDocument | null,
  ): Promise<Result<StoredDocument | null, StorageError>> => {
    let content = checked as JsonValue;
    if (checked === null) {
      const valid = validateDocument(canonicalize(step.children));
      if (valid.isErr()) {
        const next = steps[1] as SaveStep;
        steps[1] = {
          ...next,
          annotations: new Map([...step.annotations, ...next.annotations]),
        };
        return ok(null);
      }
      content = valid.value as JsonValue;
    }
    const all = {
      content,
      title: step.title,
      annotations: [...step.annotations.values()],
      snapshot: step.snapshot,
    };
    const { live: generation } = step;
    const theirs =
      generation &&
      withoutGeneration(
        content as JsonValue[],
        Array.isArray(saved.content) ? saved.content : [],
        generation,
      );
    if (!generation || !theirs || validateDocument(theirs).isErr())
      return write({ ...all, origin: step.origin });
    // Both the writer and the generation may have written since the last
    // save. The writer's part goes first, with the records of their command.
    const command =
      step.origin === typing || step.origin === generation.origin
        ? null
        : step.origin;
    if (command) {
      const wrote = await write({ ...all, content: theirs, origin: command });
      if (wrote.isErr() || same(all, saved)) return wrote;
      return write({ ...all, annotations: [], origin: generation.origin });
    }
    if (!same({ ...all, content: theirs }, saved)) {
      const wrote = await write({
        content: theirs,
        title: step.title,
        origin: typing,
      });
      if (wrote.isErr()) return wrote;
      // The generation added nothing since, and has nothing to go with it.
      if (same(all, saved) && !all.annotations.length && !all.snapshot)
        return wrote;
    }
    return write({
      ...all,
      origin: same(all, saved) ? step.origin : generation.origin,
    });
  };

  const write = async (next: {
    readonly content: JsonValue;
    readonly title: string;
    readonly origin: ChangeOrigin;
    readonly annotations?: readonly AnnotationRecord[];
    readonly snapshot?: SnapshotReason | null;
  }): Promise<Result<StoredDocument, StorageError>> => {
    const record: StoredDocument = {
      ...stored,
      id: stored.id,
      title: next.title,
      content: next.content,
      updatedAt: options.now(),
    };
    const writes: BatchWrite[] = [
      { kind: "saveDocument", record },
      ...(next.annotations ?? []).map(
        (annotation): BatchWrite => ({
          kind: "saveAnnotation",
          record: annotation,
        }),
      ),
      ...(next.snapshot
        ? [
            {
              kind: "saveSnapshot" as const,
              snapshot: {
                documentId: record.id,
                reason: next.snapshot,
                content: record.content,
              },
            },
          ]
        : []),
    ];
    const done = await connection.run((storage) => {
      const recorded = recordedAs(storage, next.origin);
      return isScratchpadId(stored.id)
        ? saveScratchpadWrites(recorded, writes)
        : saveActiveDocumentWrites(recorded, stored.id, writes);
    });
    if (done.isErr()) return err(done.error);
    saved = { content: record.content, title: record.title };
    if (next.snapshot)
      lastSnapshot = {
        content: JSON.stringify(record.content),
        at: record.updatedAt,
      };
    options.onSaved?.(record);
    return ok(record);
  };

  const snapshotIfDue = async (record: StoredDocument) => {
    const content = JSON.stringify(record.content);
    if (
      record.updatedAt - lastSnapshot.at < snapshotInterval ||
      content === lastSnapshot.content
    ) {
      return;
    }
    const snapshot = await connection.run((storage) =>
      storage.snapshots.save({
        documentId: record.id,
        reason: "periodic",
        content: record.content,
      }),
    );
    if (snapshot.isOk()) lastSnapshot = { content, at: record.updatedAt };
  };

  const flush = async (): Promise<SaveStatus> => {
    // What is unsaved then is what was typed meanwhile.
    while (held?.saved) await held.over;
    noticeChanges();
    cancelTimer();
    while (inFlight) await inFlight;
    if (!hasUnsavedChanges() || disposed) return status.get();
    inFlight = saveOnce();
    try {
      return await inFlight;
    } finally {
      inFlight = null;
    }
  };

  const whenFree = async <T>(work: () => T | PromiseLike<T>): Promise<T> => {
    while (held) await held.over;
    return work();
  };

  const repaired: ChangeOrigin = { who: "app", label: "repairDocument" };
  const differs = (content: JsonValue) =>
    JSON.stringify(canonicalize(editor.children)) !== JSON.stringify(content);

  const show = (write: OutsideWrite, editorHold: EditorHold) => {
    const { document } = write;
    if (document) {
      editorHold.replace(
        Array.isArray(document.content) ? document.content : [],
      );
      seen = editor.children;
      if (!held?.titled) title.set(document.title);
      saved = { content: document.content, title: document.title };
      taken = { children: editor.children, title: document.title };
      steps.length = 0;
      savedVersion = version;
      // The editor holds only what its schema allows, as when it opens one.
      if (differs(document.content)) {
        version++;
        taken = { children: editor.children, title: document.title };
        steps.push({
          ...taken,
          origin: repaired,
          live: null,
          annotations: new Map(),
          snapshot: null,
        });
      }
      status.set({ kind: "saved" });
      options.onSaved?.(document);
    }
    for (const listener of outsideListeners) listener(write);
  };

  const hold = async (): Promise<Result<SessionHold, HoldRefusal>> => {
    while (held) await held.over;
    if (disposed) return err({ kind: "closed" });
    if (readOnlyReason)
      return err({ kind: "read_only", reason: readOnlyReason });
    if (live) return err({ kind: "generating" });
    let end = () => {};
    const current = {
      over: new Promise<void>((resolve) => {
        end = resolve;
      }),
      saved: false,
      titled: false,
    };
    held = current;
    const editorHold = holdEditor(editor);
    const release = () => {
      if (held !== current) return;
      held = null;
      editorHold.release();
      end();
      if (disposed) return;
      if (current.titled && title.get() !== saved.title) changed();
      noticeChanges();
      if (hasUnsavedChanges()) {
        status.set({ kind: "unsaved" });
        schedule(options.saveDelayMs);
      }
    };
    const refuse = (refusal: HoldRefusal) => {
      release();
      return err(refusal);
    };
    // Records still being read would otherwise arrive as they were before.
    for (const prepare of preparations) {
      const prepared = await prepare();
      if (prepared.isErr())
        return refuse({
          kind: "unsaved",
          status: { kind: "failed", error: prepared.error },
        });
    }
    for (;;) {
      const result = await flush();
      if (disposed) return refuse({ kind: "closed" });
      if (!hasUnsavedChanges()) break;
      if (result.kind === "failed" || result.kind === "invalid")
        return refuse({ kind: "unsaved", status: result });
    }
    current.saved = true;
    return ok({
      show: (write) => {
        if (held === current && !disposed) show(write, editorHold);
      },
      release,
      discard() {
        if (held !== current) return;
        steps.length = 0;
        savedVersion = version;
        dispose();
        held = null;
        end();
      },
    });
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cancelTimer();
    for (const cleanup of cleanups) cleanup();
    cleanups.clear();
    preparations.clear();
    collectors.clear();
    outsideListeners.clear();
    editor.setOption(ChangePlugin, "onChange", () => {});
  };

  // Loading repaired or normalised the stored tree, or the editor taken over
  // holds more than was stored: save the result.
  if (differs(original)) {
    changed();
    // What the editor repaired is nobody's writing.
    if (options.editor === undefined) take(repaired);
  }

  const session: DocumentSession = {
    documentId: stored.id,
    editor,
    connection,
    now: options.now,
    title,
    status,
    readOnly,
    readOnlyReason,
    setTitle(next) {
      if (readOnly || next === title.get()) return;
      title.set(next);
      if (held?.saved) held.titled = true;
      else changed();
    },
    flush,
    hold,
    whenFree,
    onOutsideWrite(listener) {
      outsideListeners.add(listener);
      return () => outsideListeners.delete(listener);
    },
    onSaving(collect) {
      collectors.add(collect);
      return () => collectors.delete(collect);
    },
    beforeSaving(prepare) {
      preparations.add(prepare);
      return () => preparations.delete(prepare);
    },
    onDispose(cleanup) {
      cleanups.add(cleanup);
      return () => cleanups.delete(cleanup);
    },
    saveWith(writes, origin = typing) {
      if (held?.saved) return whenFree(() => session.saveWith(writes, origin));
      if (readOnly || disposed) return Promise.resolve(status.get());
      noticeChanges();
      take(origin, writes);
      if (status.get().kind !== "invalid") status.set({ kind: "unsaved" });
      return flush();
    },
    mark,
    generating(generation) {
      mark();
      live = generation;
      return () => {
        if (live === generation) live = null;
      };
    },
    hasUnsavedChanges,
    dispose,
  };
  // Tracking belongs to the writer's lifetime, including a first article's
  // adopted editor. Scratchpad has its own tools and never owns passages.
  if (!readOnly && !isScratchpadId(stored.id)) getPassagesController(session);
  return session;
}

const same = (
  a: { readonly content: JsonValue; readonly title: string },
  b: { readonly content: JsonValue; readonly title: string },
) =>
  a.title === b.title &&
  JSON.stringify(a.content) === JSON.stringify(b.content);

/** Reports `editor`'s changes to the session taking it over, and no one else. */
function adoptEditor(
  editor: DocumentEditor,
  onChange: () => void,
): DocumentEditor {
  editor.setOption(ChangePlugin, "onChange", onChange);
  return editor;
}
