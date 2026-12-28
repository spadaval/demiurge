import {
  err,
  errAsync,
  ok,
  okAsync,
  type Result,
  ResultAsync,
} from "neverthrow";
import { nanoid } from "platejs";
import type { DocumentEditor } from "~/editor/document-editor";
import type {
  AnnotationRecord,
  StorageError,
  StoredDocument,
} from "~/storage/types";
import { beatsAnnotationId, loadDocumentBeats } from "~/story/beats-migration";
import { isScratchpadId, SCRATCHPAD_ID } from "~/story/scratchpad-id";
import { loadScratchpad } from "~/story/store";
import { assertActiveDocument } from "../story/store";
import type { StorageConnection } from "./connection";
import {
  type DocumentSession,
  type HoldRefusal,
  openDocumentSession,
  type SaveStatus,
  type Scheduler,
  type SessionHold,
} from "./document-session";
import { createStore, type Store } from "./store";
import {
  closeTab,
  isSheetTab,
  type KeyValueStore,
  keepTab,
  loadTabs,
  moveTab,
  openTab,
  quarantineTabs,
  replaceTab,
  restoreTab,
  saveTabs,
  type TabPlace,
  type TabsState,
} from "./tabs";

/** How a command opens a tab. */
export interface OpenOptions {
  /** Leave the page as it is, and add the tab if it isn't open yet. */
  readonly background?: boolean;
}

export interface DocumentSummary {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: number;
}

export type CommandError =
  | StorageError
  /** The document has changes that could not be saved, so it stays open. */
  | {
      readonly kind: "unsaved";
      readonly documentId: string;
      readonly status: SaveStatus;
    }
  /** This tab is read-only (another tab holds the world). */
  | { readonly kind: "read_only" }
  /** The tab was closed while the document was still opening. */
  | { readonly kind: "closed"; readonly documentId: string }
  /**
   * The close saved the document but the tab stays open: it was reopened
   * meanwhile, or an earlier close that failed gave it back its lease.
   */
  | { readonly kind: "still_open"; readonly documentId: string };

/**
 * The typed commands the shell calls. They know nothing about routes or
 * components, so tests (and later an external agent) call the same ones.
 */
export interface WorkspaceCommands {
  /** Creates an empty document, opens it as the active tab. */
  createDocument(input?: {
    readonly title?: string;
  }): ResultAsync<DocumentSession, CommandError>;
  /**
   * Opens a document as the active tab, loading it if needed. With
   * `background`, the page showing it loads it and changes no tab. When it
   * no longer exists its tab closes, or turns into the one `missing` names.
   */
  openDocument(
    documentId: string,
    options?: OpenOptions & { readonly missing?: () => string | null },
  ): ResultAsync<DocumentSession, CommandError>;
  /**
   * Opens a sheet (`sheetTab`) as the active tab. A sheet has no session:
   * what it shows is its own service's.
   */
  openSheet(tab: string): void;
  /**
   * Shows any tab at once, before a document loads: what following the URL
   * does. The page showing a document loads it. With `background`, the tab
   * waits in the strip and the page stays.
   */
  showTab(tab: string, options?: OpenOptions): void;
  /** Keep a preview open after the writer interacts with it. */
  keepTab(tab: string): void;
  moveTab(id: string, index: number): void;
  /**
   * Closes a tab. A document is saved first: the close refuses with
   * `unsaved` if the save fails, so closing never discards writing, and
   * reports `still_open` if the tab was reopened (or kept by an earlier
   * failed close) meanwhile. A sheet's tab just closes. Returns the tabs
   * after closing.
   */
  closeTab(documentId: string): ResultAsync<TabsState, CommandError>;
  /** Puts back tabs something else closed (`restoreTab`). */
  restoreTabs(
    places: readonly TabPlace[],
    options?: { readonly background?: boolean },
  ): void;
  /** Turns a tab into another sheet where it stands (`replaceTab`). */
  replaceTab(from: string, to: string): void;
  renameDocument(
    documentId: string,
    title: string,
  ): ResultAsync<void, CommandError>;
}

/** What a write from outside the editors did to documents. */
export interface OutsideWritten {
  readonly documents: readonly StoredDocument[];
  readonly annotations: readonly AnnotationRecord[];
  readonly removedAnnotations: readonly string[];
  /** Documents that are gone, or are in Trash. */
  readonly closed: readonly string[];
}

/** The write would reach documents that aren't held; it wrote nothing. */
export interface Unheld {
  readonly kind: "unheld";
  readonly documents: readonly string[];
}

export type OutsideError =
  /** A document can't be written now, so nothing was. */
  | {
      readonly kind: "held_open";
      readonly documentId: string;
      readonly refusal: HoldRefusal;
    }
  /** `ready` said no. */
  | { readonly kind: "blocked"; readonly message: string };

export interface OutsideRequest<T, E> {
  /** The documents it will write or remove, as far as is known. */
  readonly documents: ReadonlySet<string>;
  /**
   * Asked in the same step the documents are held in: a reason not to, for
   * work on them that no session knows of.
   */
  readonly ready?: (documents: ReadonlySet<string>) => string | null;
  /**
   * Decides and writes, in one step, with the documents in `held` saved and
   * taking no input. When it finds it has to reach more, it writes nothing
   * and fails with `unheld`: they are held as well and it is asked again.
   */
  write(
    held: ReadonlySet<string>,
  ): ResultAsync<
    { readonly value: T; readonly written: OutsideWritten },
    E | Unheld
  >;
}

export type DocumentChange =
  | {
      readonly kind: "saved";
      readonly document: StoredDocument;
      /** The save also changed its scene's beats, which are the story's. */
      readonly beats?: true;
    }
  | { readonly kind: "refreshed" };

export interface Workspace {
  readonly worldId: string;
  readonly readOnly: boolean;
  readonly connection: StorageConnection;
  /** The open tabs (`workspace/tabs.ts`). */
  readonly tabs: Store<TabsState>;
  /** Every document in the world, most recently changed first. */
  readonly documents: Store<readonly DocumentSummary[]>;
  /** Durable local saves are distinct from an authoritative document-list read. */
  readonly documentChanges: Store<DocumentChange | null>;
  readonly commands: WorkspaceCommands;
  /**
   * The documents whose sessions are loaded, which `session` returns. Views
   * that show a session subscribe to this to see it arrive and go.
   */
  readonly loaded: Store<ReadonlySet<string>>;
  /** The loaded session of an open tab, if it has finished loading. */
  session(documentId: string): DocumentSession | undefined;
  /**
   * Keeps a document's session alive without a tab: what a sheet that edits
   * a document in place holds (a World Wiki article's prose). A document held
   * and open in a tab has one session. `release` saves it and lets it go;
   * when the save fails, the session stays (counted by `hasUnsavedChanges`,
   * and retrying) until a save stores what was written.
   */
  hold(documentId: string): DocumentHold;
  /** Opens only the complete, validated Scratchpad owner. */
  holdScratchpad(): DocumentHold;
  /**
   * Offers an editor the writer is already typing in to the document's next
   * session that can save (`SessionOptions.editor`), so that session edits
   * it instead of replacing it: a World Wiki article's first prose, offered
   * before its document is stored, so no session can load without it. The
   * offer stands until a session takes it or the returned function
   * withdraws it.
   */
  provideEditor(documentId: string, editor: DocumentEditor): () => void;
  /**
   * Writes documents in storage by something other than their editors
   * (docs/rebuild/history.md, "Writing under an open editor"). Open ones are
   * saved first and show what was written after, with what was typed
   * meanwhile. A document that is gone, or in Trash, has its tabs closed.
   */
  writeOutside<T, E>(
    request: OutsideRequest<T, E>,
  ): ResultAsync<T, E | OutsideError>;
  /**
   * Shows the beats of these documents as they are stored now, where one is
   * open: a story edit changed them (`watchBeats` in `story/store.ts`).
   */
  refreshBeats(documentIds: readonly string[]): void;
  refreshDocuments(): ResultAsync<void, StorageError>;
  /** Whether any open document, or any tracked work, has unsaved changes. */
  hasUnsavedChanges(): boolean;
  /** Saves every open document, and every tracked work, now. */
  flushAll(): Promise<void>;
  /**
   * Counts writing that isn't yet in a document session (an article's first
   * prose, before its document is stored) in `hasUnsavedChanges` and
   * `flushAll`, until the returned function is called.
   */
  track(work: UnsavedWork): () => void;
}

/** Writing the workspace saves with its documents (`Workspace.track`). */
export interface UnsavedWork {
  hasUnsavedChanges(): boolean;
  /** Saves what it can now; resolves once that is settled. */
  flush(): Promise<void>;
}

export interface DocumentHold {
  readonly session: ResultAsync<DocumentSession, CommandError>;
  /** Resolves after the flush and release, or after scheduling release for
   * a failed save. Releasing twice has no effect. */
  release(): Promise<void>;
}

export interface WorkspaceOptions {
  readonly worldId: string;
  readonly connection: StorageConnection;
  /** Where open tabs are persisted (localStorage in the browser). */
  readonly tabStore: KeyValueStore;
  readonly readOnly: boolean;
  readonly now?: () => number;
  readonly saveDelayMs?: number;
  readonly retryDelayMs?: number;
  /** Timer source for the save loops (tests drive it). */
  readonly schedule?: Scheduler;
  /** Called with every session as it finishes loading (for tests). */
  readonly onSessionLoaded?: (session: DocumentSession) => void;
}

export const UNTITLED = "Untitled";

const summarize = (document: StoredDocument): DocumentSummary => ({
  id: document.id,
  title: document.title,
  updatedAt: document.updatedAt,
});

const byRecent = (a: DocumentSummary, b: DocumentSummary) =>
  b.updatedAt - a.updatedAt || a.id.localeCompare(b.id);

const isUnheld = <E>(error: E | Unheld): error is Unheld =>
  typeof error === "object" &&
  error !== null &&
  "kind" in error &&
  error.kind === "unheld";

export function createWorkspace(options: WorkspaceOptions): Workspace {
  const { worldId, connection, tabStore, readOnly } = options;
  const now = options.now ?? Date.now;
  const tabs = createStore(loadTabs(tabStore, worldId));
  const documents = createStore<readonly DocumentSummary[]>([]);
  const documentChanges = createStore<DocumentChange | null>(null);
  const sessions = new Map<string, DocumentSession>();
  const loaded = createStore<ReadonlySet<string>>(new Set());
  const syncLoaded = () => loaded.set(new Set(sessions.keys()));
  const loading = new Map<string, ResultAsync<DocumentSession, StorageError>>();
  /** Documents being written from outside, until that is done. */
  const gates = new Map<string, Promise<void>>();
  /** Editors offered to a document's next session (`provideEditor`). */
  const provided = new Map<string, DocumentEditor>();

  const setTabs = (next: TabsState) => {
    if (next.open.some(isScratchpadId)) next = quarantineTabs(next);
    if (next === tabs.get()) return;
    // A preview can disappear before its editor finishes loading. Detach
    // its hold now so the stale load cannot put it back. An explicit close
    // already took the hold and handles its own save and release.
    const { preview } = tabs.get();
    const held = preview === undefined ? undefined : tabHolds.get(preview);
    if (preview !== undefined && held && !next.open.includes(preview)) {
      tabHolds.delete(preview);
      held.release();
    }
    tabs.set(next);
    // The tab list in storage is the writer tab's; a read-only tab keeps its
    // own in memory only.
    if (!readOnly) saveTabs(tabStore, worldId, next);
  };

  const upsertSummary = (document: StoredDocument) => {
    if (isScratchpadId(document.id)) return;
    const summary = summarize(document);
    documents.set(
      [...documents.get().filter((d) => d.id !== summary.id), summary].sort(
        byRecent,
      ),
    );
  };

  const sessionOptions = {
    connection,
    readOnly,
    now,
    saveDelayMs: options.saveDelayMs ?? 600,
    retryDelayMs: options.retryDelayMs ?? 3000,
    ...(options.schedule ? { schedule: options.schedule } : {}),
    onSaved: (document: StoredDocument, beats: boolean) => {
      if (isScratchpadId(document.id)) return;
      upsertSummary(document);
      documentChanges.set({
        kind: "saved",
        document,
        ...(beats ? { beats } : {}),
      });
      if (staleBeats.has(document.id)) refreshBeats([document.id]);
    },
  };

  const loadSession = (documentId: string, scratchpad = false) => {
    if (isScratchpadId(documentId) && !scratchpad)
      return errAsync<DocumentSession, StorageError>({
        kind: "not_found",
        collection: "documents",
        id: documentId,
      });
    if (scratchpad)
      return connection
        .run((storage) => loadScratchpad(storage))
        .andThen((doc) =>
          doc === null
            ? errAsync<DocumentSession, StorageError>({
                kind: "not_found",
                collection: "documents",
                id: documentId,
              })
            : loadSessionNow(documentId, true),
        );
    return loadSessionNow(documentId, false);
  };

  const loadSessionNow = (documentId: string, scratchpad: boolean) => {
    const open = sessions.get(documentId);
    if (open)
      return connection
        .run((storage) =>
          scratchpad
            ? okAsync(undefined)
            : assertActiveDocument(storage, documentId),
        )
        .map(() => open);
    const pending = loading.get(documentId);
    if (pending) return pending;
    let editor: DocumentEditor | undefined;
    const openIt = () => {
      editor = provided.get(documentId);
      return openDocumentSession(documentId, {
        ...sessionOptions,
        scratchpad,
        ...(editor ? { editor } : {}),
      });
    };
    // A document being written from outside is read once that is done.
    const gate = gates.get(documentId);
    const load = (
      gate ? ResultAsync.fromSafePromise(gate).andThen(openIt) : openIt()
    ).map((session) => {
      // Taken: a later session of the document loads what this one saves.
      if (session.editor === editor) provided.delete(documentId);
      // Includes edits outside the page, such as a rename from the sidebar.
      session.status.subscribe(() => {
        if (session.hasUnsavedChanges()) commands.keepTab(documentId);
      });
      sessions.set(documentId, session);
      syncLoaded();
      options.onSessionLoaded?.(session);
      return session;
    });
    loading.set(documentId, load);
    void load.then(() => loading.delete(documentId));
    return load;
  };

  /**
   * A claim that keeps a document's session alive. A document's tab holds
   * one, and each command using the session holds one while it runs. Leases
   * are counted from the moment they are taken, before the load finishes,
   * and releasing one twice has no effect. When a document's last lease is
   * released its session is disposed.
   */
  interface Lease {
    release(): void;
  }
  const holds = new Map<string, number>();
  /**
   * The lease of each open tab. Closing takes it away before saving, so an
   * open during the close's save takes a lease of its own, and the close then
   * leaves the tab alone.
   */
  const tabHolds = new Map<string, ReturnType<typeof hold>>();

  const takeLease = (documentId: string): Lease => {
    holds.set(documentId, (holds.get(documentId) ?? 0) + 1);
    let released = false;
    return {
      release() {
        if (released) return;
        released = true;
        const held = holds.get(documentId);
        // Every lease is counted when taken, so this can't happen; never let
        // a miscount dispose a session someone else holds.
        if (held === undefined) return;
        const count = held - 1;
        if (count > 0) {
          holds.set(documentId, count);
          return;
        }
        holds.delete(documentId);
        sessions.get(documentId)?.dispose();
        sessions.delete(documentId);
        syncLoaded();
      },
    };
  };

  /** Takes a lease and loads the session; a failed load gives the lease back. */
  const acquire = (documentId: string, scratchpad = false) => {
    const lease = takeLease(documentId);
    const session = loadSession(documentId, scratchpad).mapErr((error) => {
      lease.release();
      return error;
    });
    return { lease, session };
  };

  /**
   * Releases `lease` once `session` has nothing unsaved: at once, or after
   * the save that stores the rest.
   */
  const releaseOnceSaved = (session: DocumentSession, lease: Lease) => {
    const done = () => {
      if (session.hasUnsavedChanges()) return false;
      lease.release();
      return true;
    };
    if (!done()) {
      const stop = session.status.subscribe(() => {
        if (done()) stop();
      });
    }
  };

  const hold = (documentId: string, scratchpad = false) => {
    const { lease, session } = acquire(documentId, scratchpad);
    let releasing: Promise<void> | undefined;
    const release = async () => {
      const loaded = await session;
      if (loaded.isErr()) return;
      await loaded.value.flush();
      releaseOnceSaved(loaded.value, lease);
    };
    return {
      lease,
      session,
      release() {
        releasing ??= release();
        return releasing;
      },
    };
  };

  /** Saves now; fails with `unsaved` if changes remain. */
  const flushed = (session: DocumentSession): ResultAsync<void, CommandError> =>
    ResultAsync.fromSafePromise(session.flush()).andThen(() =>
      session.hasUnsavedChanges()
        ? errAsync({
            kind: "unsaved" as const,
            documentId: session.documentId,
            status: session.status.get(),
          })
        : okAsync(undefined),
    );

  const tracked = new Set<UnsavedWork>();

  /** One attempt at a write from outside, with `documents` held for it. */
  const writeHeld = async <T, E>(
    { ready, write }: OutsideRequest<T, E>,
    documents: ReadonlySet<string>,
  ): Promise<Result<T, E | Unheld | OutsideError>> => {
    let open = () => {};
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    for (const id of documents) gates.set(id, gate);
    const taken: {
      readonly session: DocumentSession;
      readonly lease: Lease;
      readonly hold: SessionHold;
    }[] = [];
    try {
      // One that is loading may have read the document as it was.
      await Promise.all([...documents].map((id) => loading.get(id)));
      const message = ready?.(documents) ?? null;
      if (message !== null) return err({ kind: "blocked", message });
      const refusals = await Promise.all(
        [...documents].map(async (documentId) => {
          const session = sessions.get(documentId);
          if (session === undefined) return null;
          const lease = takeLease(documentId);
          const hold = await session.hold();
          if (hold.isOk()) {
            taken.push({ session, lease, hold: hold.value });
            return null;
          }
          releaseOnceSaved(session, lease);
          return hold.error.kind === "closed"
            ? null
            : { documentId, refusal: hold.error };
        }),
      );
      const refused = refusals.find((refusal) => refusal !== null);
      if (refused) return err({ kind: "held_open", ...refused });
      const result = await write(documents);
      if (result.isErr()) return err(result.error);
      const { value, written } = result.value;
      for (const documentId of written.closed) {
        taken.find((t) => t.session.documentId === documentId)?.hold.discard();
        sessions.delete(documentId);
        tabHolds.get(documentId)?.lease.release();
        tabHolds.delete(documentId);
        setTabs(closeTab(tabs.get(), documentId));
      }
      syncLoaded();
      const shown = new Set<string>();
      // Their beats are in the story, which may be all that was written. An
      // editor keeps those it had if they can't be read, and is told later.
      const outlines = await Promise.all(
        taken.map(({ session }) =>
          written.closed.includes(session.documentId)
            ? null
            : connection
                .run((storage) =>
                  loadDocumentBeats(storage, session.documentId),
                )
                .unwrapOr(null),
        ),
      );
      for (const [index, { session, hold }] of taken.entries()) {
        const { documentId } = session;
        const beats = outlines[index];
        if (beats === null && !written.closed.includes(documentId))
          staleBeats.add(documentId);
        shown.add(documentId);
        hold.show({
          document: written.documents.find((d) => d.id === documentId) ?? null,
          annotations: written.annotations.filter(
            (record) => record.documentId === documentId,
          ),
          removed: written.removedAnnotations,
          ...(beats ? { beats } : {}),
        });
      }
      for (const document of written.documents)
        if (!shown.has(document.id)) sessionOptions.onSaved(document, false);
      return ok(value);
    } finally {
      for (const { session, lease, hold } of taken) {
        hold.release();
        releaseOnceSaved(session, lease);
      }
      for (const id of documents) if (gates.get(id) === gate) gates.delete(id);
      open();
    }
  };

  /**
   * Open documents whose beats were changed by a story edit while they
   * couldn't be held, as while text is generated into one. Their next save
   * tries again; until then a save changes only what the editor changed.
   */
  const staleBeats = new Set<string>();
  const refreshBeats = (documentIds: readonly string[]) => {
    if (readOnly) return;
    for (const id of documentIds) {
      staleBeats.delete(id);
      if (!sessions.has(id) && !loading.has(id)) continue;
      const key = beatsAnnotationId(id);
      void writeOutside({
        documents: new Set([id]),
        // It is written already: this only shows it.
        write: () =>
          connection
            .run((storage) => storage.annotations.listForDocument(id))
            .map((records) => {
              const annotations = records.filter((record) => record.id === key);
              return {
                value: undefined,
                written: {
                  documents: [],
                  annotations,
                  removedAnnotations: annotations.length > 0 ? [] : [key],
                  closed: [],
                },
              };
            }),
      }).mapErr(() => staleBeats.add(id));
    }
  };

  let outsideWrites: Promise<unknown> = Promise.resolve();
  const writeOutside = <T, E>(
    request: OutsideRequest<T, E>,
  ): ResultAsync<T, E | OutsideError> => {
    const work = async (): Promise<Result<T, E | OutsideError>> => {
      const documents = new Set(request.documents);
      for (;;) {
        const result = await writeHeld(request, documents);
        if (result.isOk()) return ok(result.value);
        const { error } = result;
        if (!isUnheld(error)) return err(error);
        const known = documents.size;
        for (const id of error.documents) documents.add(id);
        if (documents.size === known)
          throw new Error("A write asked for documents that were held.");
      }
    };
    // One at a time: two could each hold what the other needs.
    const running = outsideWrites.then(work, work);
    outsideWrites = running;
    return new ResultAsync(running);
  };

  const commands: WorkspaceCommands = {
    createDocument(input = {}) {
      if (readOnly) return errAsync({ kind: "read_only" as const });
      const document: StoredDocument = {
        id: nanoid(),
        title: input.title ?? UNTITLED,
        content: [{ type: "p", id: nanoid(), children: [{ text: "" }] }],
        updatedAt: now(),
      };
      return connection
        .run((storage) =>
          storage.documents.save(document, {
            who: "writer",
            label: "createDocument",
          }),
        )
        .andThen(() => {
          upsertSummary(document);
          documentChanges.set({ kind: "refreshed" });
          return commands.openDocument(document.id);
        });
    },

    openDocument(documentId, { background = false, missing } = {}) {
      const loadingTab = background && tabs.get().open.includes(documentId);
      const held = tabHolds.get(documentId) ?? hold(documentId);
      tabHolds.set(documentId, held);
      const current = () => tabHolds.get(documentId) === held;
      return held.session
        .mapErr((error): CommandError => {
          if (current()) tabHolds.delete(documentId);
          // A tab whose document is gone is dropped rather than kept broken.
          if (error.kind === "not_found") {
            // Listed, it would be linked to again.
            if (documents.get().some((d) => d.id === documentId))
              documents.set(documents.get().filter((d) => d.id !== documentId));
            const instead = missing?.() ?? null;
            if (tabs.get().open.includes(documentId))
              setTabs(
                instead === null
                  ? closeTab(tabs.get(), documentId)
                  : replaceTab(tabs.get(), documentId, instead),
              );
          }
          return error;
        })
        .andThen((session) => {
          // Closed while loading: the close releases the lease.
          if (!current()) {
            return errAsync({ kind: "closed" as const, documentId });
          }
          // A tab being loaded may have been replaced meanwhile.
          if (!loadingTab)
            setTabs(openTab(tabs.get(), documentId, { background }));
          return okAsync(session);
        });
    },

    openSheet(tab) {
      if (!isSheetTab(tab)) throw new Error(`${tab} is not a sheet tab`);
      setTabs(openTab(tabs.get(), tab));
    },

    showTab(tab, options) {
      setTabs(openTab(tabs.get(), tab, options));
    },

    keepTab(tab) {
      setTabs(keepTab(tabs.get(), tab));
    },

    moveTab(id, index) {
      setTabs(moveTab(tabs.get(), id, index));
    },

    restoreTabs(places, { background = false } = {}) {
      setTabs(
        places.reduce(
          (state, place) => restoreTab(state, place, background),
          tabs.get(),
        ),
      );
    },

    replaceTab(from, to) {
      setTabs(replaceTab(tabs.get(), from, to));
    },

    closeTab(documentId) {
      if (isSheetTab(documentId)) {
        setTabs(closeTab(tabs.get(), documentId));
        return okAsync(tabs.get());
      }
      const held = tabHolds.get(documentId);
      tabHolds.delete(documentId);
      // Let a load in progress finish first, so its session is released too.
      const loaded = (loading.get(documentId) ?? okAsync(undefined))
        .map(() => undefined)
        .orElse(() => okAsync(undefined));
      return loaded
        .andThen(() => {
          const session = sessions.get(documentId);
          return session ? flushed(session) : okAsync(undefined);
        })
        .andThen(() => {
          held?.lease.release();
          if (tabHolds.has(documentId)) {
            return errAsync({ kind: "still_open" as const, documentId });
          }
          setTabs(closeTab(tabs.get(), documentId));
          return okAsync(tabs.get());
        })
        .mapErr((error) => {
          if (error.kind === "still_open") return error;
          // Not closed: give the tab its lease back, unless it was reopened
          // meanwhile with a lease of its own.
          if (held) {
            if (tabHolds.has(documentId)) held.lease.release();
            else tabHolds.set(documentId, held);
          }
          return error;
        });
    },

    renameDocument(documentId, title) {
      if (readOnly) return errAsync({ kind: "read_only" as const });
      const { lease, session: loaded } = acquire(documentId);
      return loaded.andThen((session) => {
        session.setTitle(title.trim() || UNTITLED);
        return flushed(session)
          .map(() => lease.release())
          .mapErr((error) => {
            // Keep the session alive (retrying, and counted by
            // hasUnsavedChanges) until a save stores the new title. Another
            // save may already have done so.
            releaseOnceSaved(session, lease);
            return error;
          });
      });
    },
  };

  return {
    worldId,
    readOnly,
    connection,
    tabs,
    documents,
    documentChanges,
    commands,
    loaded,
    session: (documentId) => sessions.get(documentId),
    hold,
    holdScratchpad: () => hold(SCRATCHPAD_ID, true),
    provideEditor(documentId, editor) {
      provided.set(documentId, editor);
      return () => {
        if (provided.get(documentId) === editor) provided.delete(documentId);
      };
    },
    writeOutside,
    refreshBeats,
    refreshDocuments: () =>
      connection
        .run((storage) => storage.documents.list())
        .map((all) => {
          documents.set(
            all
              .filter((d) => !isScratchpadId(d.id))
              .map(summarize)
              .sort(byRecent),
          );
          return documentChanges.set({ kind: "refreshed" });
        }),
    hasUnsavedChanges: () =>
      [...sessions.values()].some((session) => session.hasUnsavedChanges()) ||
      [...tracked].some((work) => work.hasUnsavedChanges()),
    flushAll: async () => {
      // Tracked work first: it may hand its writing to a session.
      await Promise.all([...tracked].map((work) => work.flush()));
      await Promise.all(
        [...sessions.values()].map((session) => session.flush()),
      );
    },
    track(work) {
      tracked.add(work);
      return () => {
        tracked.delete(work);
      };
    },
  };
}
