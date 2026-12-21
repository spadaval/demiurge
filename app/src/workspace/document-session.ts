import { errAsync, okAsync, type Result, type ResultAsync } from "neverthrow";
import type { Value } from "platejs";
import { getPassagesController } from "~/app/passages-controller";
import { canonicalize } from "~/content/canonicalize";
import { type ContentError, validateDocument } from "~/content/schema";
import {
  ChangePlugin,
  createDocumentEditor,
  type DocumentEditor,
} from "~/editor/document-editor";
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
   */
  saveWith(writes: SidecarWrites): Promise<SaveStatus>;
  /** Capture editor metadata in the same batch as the exact content it describes.
   * Called even if flush runs before Slate's deferred change notification. */
  onSaving(collect: () => AnnotationRecord | null): () => void;
  /** Prepare sidecars before capturing content. A failed read must not save
   * edits whose anchor transitions have not been resolved yet. */
  beforeSaving(prepare: () => Promise<Result<void, StorageError>>): () => void;
  onDispose(cleanup: () => void): () => void;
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

  /** Sidecar writes waiting for the next successful save. */
  const collectors = new Set<() => AnnotationRecord | null>();
  const preparations = new Set<() => Promise<Result<void, StorageError>>>();
  const cleanups = new Set<() => void>();
  const pendingAnnotations = new Map<string, AnnotationRecord>();
  /** Compared by identity, so a request made during a save isn't lost. */
  let pendingSnapshot: { reason: SnapshotReason } | null = null;

  const hasUnsavedChanges = () =>
    !readOnly &&
    (version !== savedVersion ||
      pendingAnnotations.size > 0 ||
      pendingSnapshot !== null);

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
    status.set({ kind: "saving" });
    const record: StoredDocument = {
      ...stored,
      id: stored.id,
      title: title.get(),
      content: content.value as JsonValue,
      updatedAt: options.now(),
    };
    for (const collect of collectors) {
      const record = collect();
      if (record) pendingAnnotations.set(record.id, record);
    }
    const annotations = [...pendingAnnotations.values()];
    const snapshot = pendingSnapshot;
    const writes: BatchWrite[] = [
      { kind: "saveDocument", record },
      ...annotations.map(
        (annotation): BatchWrite => ({
          kind: "saveAnnotation",
          record: annotation,
        }),
      ),
      ...(snapshot
        ? [
            {
              kind: "saveSnapshot" as const,
              snapshot: {
                documentId: record.id,
                reason: snapshot.reason,
                content: record.content,
              },
            },
          ]
        : []),
    ];
    const saved = await connection.run((storage) =>
      isScratchpadId(stored.id)
        ? saveScratchpadWrites(storage, writes)
        : saveActiveDocumentWrites(storage, stored.id, writes),
    );
    if (saved.isErr()) {
      const result: SaveStatus = { kind: "failed", error: saved.error };
      status.set(result);
      schedule(options.retryDelayMs);
      return result;
    }
    savedVersion = writing;
    for (const annotation of annotations) {
      if (pendingAnnotations.get(annotation.id) === annotation) {
        pendingAnnotations.delete(annotation.id);
      }
    }
    if (snapshot) {
      if (pendingSnapshot === snapshot) pendingSnapshot = null;
      lastSnapshot = {
        content: JSON.stringify(record.content),
        at: record.updatedAt,
      };
    }
    options.onSaved?.(record);
    await snapshotIfDue(record);
    const result: SaveStatus =
      version === writing ? { kind: "saved" } : { kind: "unsaved" };
    status.set(result);
    if (version !== writing) schedule(options.saveDelayMs);
    return result;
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

  // Loading repaired or normalised the stored tree, or the editor taken over
  // holds more than was stored: save the result.
  if (
    JSON.stringify(canonicalize(editor.children)) !== JSON.stringify(original)
  ) {
    changed();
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
      changed();
    },
    flush,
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
    saveWith(writes) {
      if (readOnly || disposed) return Promise.resolve(status.get());
      for (const annotation of writes.annotations ?? []) {
        pendingAnnotations.set(annotation.id, annotation);
      }
      if (writes.snapshot) pendingSnapshot = { reason: writes.snapshot };
      if (status.get().kind !== "invalid") status.set({ kind: "unsaved" });
      return flush();
    },
    hasUnsavedChanges,
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelTimer();
      for (const cleanup of cleanups) cleanup();
      cleanups.clear();
      preparations.clear();
      collectors.clear();
      editor.setOption(ChangePlugin, "onChange", () => {});
    },
  };
  // Tracking belongs to the writer's lifetime, including a first article's
  // adopted editor. Scratchpad has its own tools and never owns passages.
  if (!readOnly && !isScratchpadId(stored.id)) getPassagesController(session);
  return session;
}

/** Reports `editor`'s changes to the session taking it over, and no one else. */
function adoptEditor(
  editor: DocumentEditor,
  onChange: () => void,
): DocumentEditor {
  editor.setOption(ChangePlugin, "onChange", onChange);
  return editor;
}
