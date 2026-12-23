import type { DocumentSession } from "~/workspace/document-session";
import { createStore, type WritableStore } from "~/workspace/store";
import type { Workspace } from "~/workspace/workspace";

export type WorkAvailability = "available" | "trash" | "missing";
export interface DocumentWorkSlot<T> {
  readonly state: WritableStore<T>;
  readonly documentId: string;
  readonly tool: string;
  /** The tool whose panel shows it, when that has more than one. */
  readonly panel: string;
  readonly title: string;
  readonly availability: WritableStore<WorkAvailability>;
  /** Unsettled work predates removal. Clearing this notice cannot reset revision. */
  readonly invalidated: WritableStore<boolean>;
  /** Captured targets retain this revision even after their slot is discarded. */
  readonly revision: WritableStore<number>;
  pending(): boolean;
  busy(): boolean;
  discard(): void;
  operate<R>(
    run: (session: DocumentSession) => Promise<R>,
  ): Promise<R | undefined>;
}
interface WorkEntry {
  readonly documentId: string;
  readonly tool: string;
  /** The tool whose panel shows it, when that has more than one. */
  readonly panel: string;
  readonly title: string;
  readonly availability: WritableStore<WorkAvailability>;
  readonly invalidated: WritableStore<boolean>;
  readonly revision: WritableStore<number>;
  pending(): boolean;
  busy(): boolean;
  discard(): void;
}

/** One registry per world/version service lifetime. Slots contain data, not
 * editors. Only an operation holds the existing workspace session. Producers
 * own their payload and guard independently. */
export function createDocumentWork(workspace: Workspace, version: string) {
  const entries = new Map<string, WorkEntry>();
  const all = createStore<readonly WorkEntry[]>([]);
  const requested = createStore<{
    documentId: string;
    tool: string;
    /** What to start once the tool is open; the tool itself clears it. */
    action?: string;
    /** The work to put the caret back in, by its slot's tool. */
    resume?: string;
  } | null>(null);
  let blocked = (_documentId: string) => false;
  let departed = false;
  const lifetime = createStore(0);
  const publish = () =>
    all.set([...entries.values()].filter((e) => e.pending()));
  return {
    scope: `${workspace.worldId}:${version}`,
    readOnly: workspace.readOnly,
    lifetime,
    departed: () => departed,
    depart() {
      departed = true;
      lifetime.set(lifetime.get() + 1);
    },
    restore() {
      departed = false;
    },
    setBlocked(check: (documentId: string) => boolean) {
      blocked = check;
    },
    all,
    requested,
    panels: createStore<ReadonlyMap<string, number | null>>(new Map()),
    open(documentId: string, tool: string, action?: string) {
      requested.set({ documentId, tool, ...(action ? { action } : {}) });
    },
    /** Opens work left unfinished, with the caret in it. */
    resume({ documentId, tool, panel }: WorkEntry) {
      requested.set({ documentId, tool: panel, resume: tool });
    },
    slot<T>(
      documentId: string,
      tool: string,
      options: {
        title: string;
        panel?: string;
        initial: (previous?: T) => T;
        pending: (state: T) => boolean;
        busy?: (state: T) => boolean;
      },
    ): DocumentWorkSlot<T> {
      const key = JSON.stringify([documentId, tool]);
      const existing = entries.get(key);
      // A tool key has exactly one producer and payload type in this registry.
      if (existing) return existing as DocumentWorkSlot<T>;
      const state = createStore(options.initial());
      let operations = 0;
      const slot: DocumentWorkSlot<T> = {
        documentId,
        tool,
        panel: options.panel ?? tool,
        title: options.title,
        state,
        availability: createStore<WorkAvailability>("available"),
        invalidated: createStore(false),
        revision: createStore(0),
        pending: () => operations > 0 || options.pending(state.get()),
        busy: () => operations > 0 || (options.busy?.(state.get()) ?? false),
        discard() {
          if (workspace.readOnly || slot.busy()) return;
          state.set(options.initial(state.get()));
          slot.invalidated.set(false);
          publish();
        },
        async operate(run) {
          if (
            workspace.readOnly ||
            blocked(documentId) ||
            slot.availability.get() !== "available"
          )
            return;
          operations++;
          publish();
          const held = workspace.hold(documentId);
          try {
            const loaded = await held.session;
            if (loaded.isErr() || loaded.value.readOnly) return;
            return await loaded.value.whenFree(() => run(loaded.value));
          } finally {
            // A failed sidecar write remains an affected operation until the
            // real session retries it, even with every view closed.
            const loaded = await held.session;
            const finish = () => {
              operations--;
              publish();
            };
            if (loaded.isOk() && loaded.value.hasUnsavedChanges()) {
              const stop = loaded.value.status.subscribe(() => {
                if (!loaded.value.hasUnsavedChanges()) {
                  stop();
                  finish();
                }
              });
            } else finish();
            void held.release();
          }
        },
      };
      state.subscribe(() => {
        if (!slot.pending()) slot.invalidated.set(false);
        publish();
      });
      slot.availability.subscribe(publish);
      slot.invalidated.subscribe(publish);
      entries.set(key, slot);
      return slot;
    },
    busy(documentIds?: ReadonlySet<string>) {
      return [...entries.values()].some(
        (e) => (!documentIds || documentIds.has(e.documentId)) && e.busy(),
      );
    },
    pending: () => [...entries.values()].some((e) => e.pending()),
    /** Called only after removal commits, never while it can roll back. */
    removed(documentIds: ReadonlySet<string>) {
      for (const entry of entries.values())
        if (documentIds.has(entry.documentId)) {
          if (entry.availability.get() === "available")
            entry.revision.set(entry.revision.get() + 1);
          if (entry.pending()) entry.invalidated.set(true);
          entry.availability.set("trash");
        }
    },
    reconcile(
      trashed: ReadonlySet<string>,
      available: ReadonlySet<string>,
      confirmMissing = true,
    ) {
      for (const entry of entries.values()) {
        const status = trashed.has(entry.documentId)
          ? "trash"
          : available.has(entry.documentId)
            ? "available"
            : "missing";
        // Bible notifications can precede the refreshed document list on creation.
        if (status === "missing" && !confirmMissing) continue;
        if (status !== "available") {
          if (entry.availability.get() === "available")
            entry.revision.set(entry.revision.get() + 1);
          if (entry.pending()) entry.invalidated.set(true);
        }
        entry.availability.set(status);
      }
    },
  };
}
export type DocumentWork = ReturnType<typeof createDocumentWork>;
