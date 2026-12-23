/**
 * Trash (decision 4 of mission `worldcrafter-ncx2`): moving writing to
 * Trash and restoring it, one identity at a time, through the typed
 * commands against current storage. A scene, an article or a loose draft
 * keeps its record, prose, references and placement while it is in Trash;
 * only its marker comes and goes.
 *
 * The list is derived on demand from the stored graph and the document
 * titles the workspace already lists: marker identity, kind, title and
 * whether it can be restored here. It never opens an editor, and
 * `Bible.state` stays the active view for everything else.
 *
 * A removal goes through the store's removal guard (`prepareRemoval`),
 * whoever asks for it: a Move to Trash action or a story agent's tool. The
 * guard refuses while the writer still has unsaved work on what is being
 * removed, suspends every editor of it across panes and held sessions,
 * saves, and only then lets the marker be written. A failed write releases
 * the editors exactly as they were: tabs, selection and focus never moved.
 * After a write the editors stay suspended until the bible has read the
 * removal back, so a stalled or failed refresh leaves no stale editor that
 * accepts writing. Competing work (generation, Talk turns and writes, other
 * bible edits) is checked by `remove` before the command is queued, so the
 * removal never counts itself as its own blocker.
 */

import {
  err,
  errAsync,
  ok,
  okAsync,
  type Result,
  ResultAsync,
} from "neverthrow";
import { suspendEditor } from "~/editor/document-editor";
import type { StoryCommand } from "~/story/commands";
import {
  loadStory,
  type PreparedRemoval,
  type StoryStoreError,
} from "~/story/store";
import { type Story, WORLD_ENTITY_KIND_WORDS } from "~/story/story";
import { inTrash, type TrashTarget, trashedDocuments } from "~/story/trash";
import { createStore, type Store } from "~/workspace/store";
import type { DocumentSummary, Workspace } from "~/workspace/workspace";
import {
  type ArticleDrafts,
  type ArticleSubject,
  articleDraftKey,
  pendingArticleDocument,
} from "./article-drafts";
import type { Articles } from "./articles";
import type { Bible } from "./bible";
import type { DocumentWork } from "./document-work";
import { type DraftKey, documentDraftKey } from "./draft-key";
import { describeStorageError } from "./environment";
import type { Generation } from "./generation";
import type { SidebarStore } from "./sidebar";
import type { AppTalk } from "./talk";
import type { TitleDrafts } from "./title-drafts";

export type TrashKind = TrashTarget["kind"];

/** One identity: what is moved to Trash or restored. */
export interface TrashIdentity {
  readonly kind: TrashKind;
  readonly id: string;
}

export const trashKey = (target: TrashIdentity) =>
  `${target.kind}:${target.id}`;

/** One marker as the Trash sheet lists it. */
export interface TrashEntry {
  readonly target: TrashIdentity;
  readonly key: string;
  /** "Scene", "Planned scene", "Character", "Place", "Draft"… */
  readonly kindLabel: string;
  readonly title: string;
  /** Where Restore puts it back: its book and chapter, or its folder. */
  readonly place: string;
  /** Whether Restore can run here now. */
  readonly restorable: boolean;
  /** What the writer should know about it, if anything. */
  readonly note: string | null;
}

export type TrashView =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly entries: readonly TrashEntry[] }
  | { readonly kind: "error"; readonly message: string };

/** Unsaved work on what a removal would hide, which the writer settles first. */
export type RemovalBlocker =
  | {
      readonly kind: "summary";
      readonly subject: ArticleSubject;
      readonly saving: boolean;
    }
  | { readonly kind: "title"; readonly key: DraftKey }
  | { readonly kind: "plan" };

export interface RemovalProblem {
  readonly message: string;
  readonly blockers: readonly RemovalBlocker[];
}

export type RemovalResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly problem: RemovalProblem };

export type RestoreResult =
  | { readonly ok: true; readonly already: boolean }
  | { readonly ok: false; readonly message: string };

/** The last removal, for the notice that offers to undo it. */
export interface RemovalNotice {
  readonly target: TrashIdentity;
  readonly name: string;
}

const NOT_HERE = "Not on this device yet. It can be restored once it arrives.";
const PROSE_LATE =
  "You can restore this record now. Its prose will appear when it reaches this device.";

const message = (error: StoryStoreError) =>
  "message" in error ? error.message : describeStorageError(error);

export const removeCommand = (target: TrashIdentity): StoryCommand => {
  switch (target.kind) {
    case "scene":
      return { type: "removeScene", id: target.id };
    case "actor":
      return { type: "removeActor", id: target.id };
    case "object":
      return { type: "removeObject", id: target.id };
    case "entity":
      return { type: "removeEntity", id: target.id };
    case "document":
      return { type: "removeDocument", id: target.id };
  }
};

export const restoreCommand = (target: TrashIdentity): StoryCommand => {
  switch (target.kind) {
    case "scene":
      return { type: "restoreScene", id: target.id };
    case "actor":
      return { type: "restoreActor", id: target.id };
    case "object":
      return { type: "restoreObject", id: target.id };
    case "entity":
      return { type: "restoreEntity", id: target.id };
    case "document":
      return { type: "restoreDocument", id: target.id };
  }
};

/** The identity a removal command names, or null for any other command. */
export function removalTarget(command: StoryCommand): TrashIdentity | null {
  switch (command.type) {
    case "removeScene":
      return { kind: "scene", id: command.id };
    case "removeActor":
      return { kind: "actor", id: command.id };
    case "removeObject":
      return { kind: "object", id: command.id };
    case "removeEntity":
      return { kind: "entity", id: command.id };
    case "removeDocument":
      return { kind: "document", id: command.id };
    default:
      return null;
  }
}

const articleOf = (target: TrashIdentity): ArticleSubject | null =>
  target.kind === "actor" ||
  target.kind === "object" ||
  target.kind === "entity"
    ? { kind: target.kind, id: target.id }
    : null;

/** The documents a removal of `target` hides, from the complete graph. */
export function removedDocuments(
  story: Story,
  target: TrashIdentity,
): Set<string> {
  return trashedDocuments({ ...story, trash: [{ ...target }] });
}

/**
 * The keys of every editor and field a removal of `target` suspends: its
 * documents, and an article's own key (its title, summary and first prose).
 */
export function removalKeys(
  story: Story,
  target: TrashIdentity,
): Set<DraftKey> {
  const keys = new Set(
    [...removedDocuments(story, target)].map(documentDraftKey),
  );
  const article = articleOf(target);
  if (article) keys.add(articleDraftKey(article));
  return keys;
}

/** The Trash sheet's list, by title: markers carry no time of removal. */
export function trashEntries(
  story: Story,
  documents: readonly DocumentSummary[],
): TrashEntry[] {
  const titleOf = (id: string | undefined) =>
    id === undefined ? undefined : documents.find((d) => d.id === id);
  const entries = (story.trash ?? []).map((marker): TrashEntry => {
    const target = { kind: marker.kind, id: marker.id };
    const base = { target, key: trashKey(target), place: "" };
    const prose = (documentId: string | undefined) =>
      documentId === undefined || titleOf(documentId) ? null : PROSE_LATE;
    switch (marker.kind) {
      case "scene": {
        const scene = story.scenes.find((s) => s.id === marker.id);
        if (!scene)
          return {
            ...base,
            kindLabel: "Scene",
            title: "Unknown scene",
            restorable: false,
            note: NOT_HERE,
          };
        return {
          ...base,
          kindLabel: scene.documentId === undefined ? "Planned scene" : "Scene",
          title:
            scene.title || titleOf(scene.documentId)?.title || "Untitled scene",
          place: [
            story.books.find((b) => b.id === scene.bookId)?.title,
            story.chapters.find((c) => c.id === scene.chapterId)?.title,
          ]
            .filter(Boolean)
            .join(", "),
          restorable: true,
          note: prose(scene.documentId),
        };
      }
      case "actor":
      case "object":
      case "entity": {
        const record = (
          marker.kind === "actor"
            ? story.actors
            : marker.kind === "object"
              ? story.objects
              : story.entities
        ).find((r) => r.id === marker.id);
        if (!record)
          return {
            ...base,
            kindLabel: "Article",
            title: "Unknown article",
            restorable: false,
            note: NOT_HERE,
          };
        const actor = story.actors.find((a) => a.id === marker.id);
        const entity = story.entities.find((e) => e.id === marker.id);
        return {
          ...base,
          kindLabel:
            marker.kind === "actor"
              ? actor?.kind === "organization"
                ? "Organization"
                : "Character"
              : marker.kind === "object"
                ? "Object"
                : entity
                  ? WORLD_ENTITY_KIND_WORDS[entity.kind]
                  : "Article",
          title: record.name || "Untitled article",
          place:
            story.folders.find((f) => f.id === record.folderId)?.name ?? "",
          restorable: true,
          note: prose(record.documentId),
        };
      }
      default: {
        const document = titleOf(marker.id);
        return document
          ? {
              ...base,
              kindLabel: "Draft",
              title: document.title || "Untitled",
              restorable: true,
              note: null,
            }
          : {
              ...base,
              kindLabel: "Draft",
              title: "Unknown draft",
              restorable: false,
              note: NOT_HERE,
            };
      }
    }
  });
  return entries.sort(
    (a, b) => a.title.localeCompare(b.title) || a.key.localeCompare(b.key),
  );
}

export interface TrashInput {
  readonly documentWork: DocumentWork;
  readonly bible: Bible;
  readonly workspace: Workspace;
  readonly articles: Articles;
  readonly articleDrafts: ArticleDrafts;
  readonly titleDrafts: TitleDrafts;
  readonly generation: Generation;
  readonly talk: AppTalk;
  readonly sidebar: SidebarStore;
}

/** A removal's hold on the editors and fields of what it removes. */
interface Hold {
  readonly target: TrashIdentity;
  add(keys: Iterable<string>): void;
  committed(): void;
  /** Releases the views' keys; editors stay suspended. */
  releaseViews(): void;
  /** Releases everything. */
  release(): void;
}

export function createTrash(input: TrashInput) {
  const { bible, workspace, articles, articleDrafts, titleDrafts } = input;
  const view = createStore<TrashView>({ kind: "loading" });
  const restoring = createStore<ReadonlySet<string>>(new Set());
  const removing = createStore<ReadonlySet<string>>(new Set());
  const notice = createStore<RemovalNotice | null>(null);
  /** Keys of editors and fields a removal holds, counted. */
  const counts = new Map<DraftKey, number>();
  const suspended = createStore<ReadonlySet<DraftKey>>(new Set());
  const holds = new Set<Hold>();
  let reads = 0;

  const publish = () => suspended.set(new Set(counts.keys()));
  const clearNotice = (target: TrashIdentity) => {
    const shown = notice.get();
    if (shown && trashKey(shown.target) === trashKey(target)) notice.set(null);
  };

  const hold = (target: TrashIdentity): Hold => {
    const documents = new Set<string>();
    const keys = new Set<DraftKey>();
    const editors = new WeakSet<object>();
    const releases: (() => void)[] = [];
    let views = true;
    const suspend = (editor: object | undefined) => {
      if (editor === undefined || editors.has(editor)) return;
      editors.add(editor);
      releases.push(suspendEditor(editor));
    };
    const article = articleOf(target);
    const sweep = () => {
      for (const id of documents) {
        suspend(workspace.session(id)?.editor);
        suspend(articleDrafts.pending(id));
      }
      if (article) suspend(articleDrafts.existing(article));
    };
    // A session that loads during the hold is held as well.
    const stop = workspace.loaded.subscribe(sweep);
    let stopReading = () => {};
    const self: Hold = {
      target,
      add(more) {
        for (const id of more) documents.add(id);
        const fieldKeys = [...documents].map(documentDraftKey);
        if (article) fieldKeys.push(articleDraftKey(article));
        for (const key of fieldKeys) {
          if (keys.has(key)) continue;
          keys.add(key);
          if (views) counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        sweep();
        publish();
      },
      committed() {
        // The current reading can predate the commit. Only a new successful
        // read (serialized with the write) can establish that a restore took
        // place, even when the read of the removal itself failed.
        const current = bible.state.get();
        if (current.kind === "ready" && inTrash(current.story, target))
          self.releaseViews();
        stopReading = bible.state.subscribe(() => {
          const state = bible.state.get();
          if (state.kind !== "ready") return;
          if (inTrash(state.story, target)) self.releaseViews();
          else {
            self.release();
            clearNotice(target);
          }
        });
      },
      releaseViews() {
        if (!views) return;
        views = false;
        stop();
        for (const key of keys) {
          const count = (counts.get(key) ?? 1) - 1;
          if (count > 0) counts.set(key, count);
          else counts.delete(key);
        }
        publish();
      },
      release() {
        self.releaseViews();
        stopReading();
        for (const release of releases) release();
        holds.delete(self);
      },
    };
    holds.add(self);
    return self;
  };

  const releaseTarget = (target: TrashIdentity) => {
    for (const held of [...holds])
      if (trashKey(held.target) === trashKey(target)) held.release();
  };

  /** Unsaved work on what removing `target` hides, from the complete graph. */
  const blockers = (story: Story, target: TrashIdentity): RemovalBlocker[] => {
    const found: RemovalBlocker[] = [];
    const article = articleOf(target);
    if (article) {
      const { dirty, saving } = articles.summary(article).state.get();
      if (dirty || saving)
        found.push({ kind: "summary", subject: article, saving });
    }
    for (const key of removalKeys(story, target))
      if (titleDrafts.of(key).hasPending()) found.push({ kind: "title", key });
    const plan = input.sidebar.get().planTarget;
    if (
      target.kind === "scene" &&
      plan?.kind === "scene" &&
      plan.id === target.id
    )
      found.push({ kind: "plan" });
    return found;
  };

  const describeBlockers = (found: readonly RemovalBlocker[]) => {
    const first = found[0];
    if (!first) return "";
    switch (first.kind) {
      case "summary":
        return first.saving
          ? "Its summary is still saving. Try again once it finishes."
          : "Save or discard its unfinished summary first.";
      case "title":
        return "Save or discard its edited title first.";
      case "plan":
        return "Save or cancel the scene's plan in the sidebar first.";
    }
  };

  const refuse = (command: StoryCommand, text: string) =>
    errAsync<PreparedRemoval, StoryStoreError>({
      kind: "invalid_command",
      command: command.type,
      message: text,
    });

  // loadStory joins the serialized writer queue. Refuse a click made during
  // an affected operation now, even if that operation settles before the read.
  // The complete graph is checked again by prepare after the queue drains.
  const activeDocumentOperation = (target: TrashIdentity) => {
    const state = bible.state.get();
    const documents =
      target.kind === "document"
        ? new Set([target.id])
        : state.kind === "ready"
          ? removedDocuments(state.story, target)
          : new Set<string>();
    const article = articleOf(target);
    const pendingDocument = article
      ? pendingArticleDocument(articleDrafts.links.get(), article)
      : undefined;
    if (pendingDocument) documents.add(pendingDocument);
    return input.documentWork.busy(documents)
      ? "Finish or stop this document's operation before moving it to Trash."
      : null;
  };

  /**
   * The store's removal guard (`registerTrashGuard`), for every removal
   * through the bible's storage, the writer's or an agent's.
   */
  const prepare = (
    command: StoryCommand,
  ): ResultAsync<PreparedRemoval, StoryStoreError> => {
    const target = removalTarget(command);
    if (target === null)
      return okAsync({ async afterCommit() {}, async rollback() {} });
    const active = activeDocumentOperation(target);
    if (active) return refuse(command, active);
    if (input.generation.isBusy())
      return refuse(
        command,
        "Finish generation before moving writing to Trash.",
      );
    return loadStory(bible.storage).andThen((before) => {
      if (input.documentWork.busy(removedDocuments(before, target)))
        return refuse(
          command,
          "Finish or stop this document's operation before moving it to Trash.",
        );
      const found = blockers(before, target);
      if (found.length > 0) return refuse(command, describeBlockers(found));
      const held = hold(target);
      held.add(removedDocuments(before, target));
      const settled = async (): Promise<
        Result<PreparedRemoval, StoryStoreError>
      > => {
        // An article's first prose may store its document now: hold it too.
        await workspace.flushAll();
        const after = await loadStory(bible.storage);
        if (after.isErr()) {
          held.release();
          return err(after.error);
        }
        const documents = removedDocuments(after.value, target);
        held.add(documents);
        const late = blockers(after.value, target);
        const busy = competing("guard");
        if (
          late.length ||
          busy ||
          input.documentWork.busy(removedDocuments(after.value, target))
        ) {
          held.release();
          return err({
            kind: "invalid_command",
            command: command.type,
            message:
              busy ??
              (late.length
                ? describeBlockers(late)
                : "Finish the document operation before moving it to Trash."),
          });
        }
        const article = articleOf(target);
        const unsaved =
          [...documents].some((id) =>
            workspace.session(id)?.hasUnsavedChanges(),
          ) ||
          (article !== null && articleDrafts.unsaved(article));
        if (unsaved) {
          held.release();
          return err({
            kind: "invalid_command",
            command: command.type,
            message:
              "Writing could not be saved. The editor and original record were kept.",
          });
        }
        return ok({
          rollback: async () => held.release(),
          afterCommit: async () => {
            input.documentWork.removed(removedDocuments(after.value, target));
            held.committed();
            // Its tabs close in every pane; a sheet holding the prose shows
            // it in Trash once the bible reads the removal.
            for (const id of removedDocuments(after.value, target))
              await workspace.commands.closeTab(id);
            await workspace.refreshDocuments();
          },
        });
      };
      return new ResultAsync(settled());
    });
  };

  /** What `remove` and `restore` refuse while other work runs. */
  const competing = (
    operation: "remove" | "guard" | "restore" = "remove",
  ): string | null => {
    if (workspace.readOnly)
      return "This tab is read-only. Use the tab that holds this world.";
    if (input.generation.isBusy())
      return operation === "restore"
        ? "Finish or stop generation before restoring writing."
        : "Finish or stop generation before moving writing to Trash.";
    // Only a writer-initiated removal must wait for Talk. A tool can be
    // running inside that very turn. Both already count as an edit here.
    if (operation === "guard" && !removing.get().size) return null;
    if (input.talk.running.get().size > 0)
      return "Wait for the Talk turn to finish, or stop it, first.";
    if (
      (operation !== "guard" && bible.edits.pending()) ||
      input.talk.hasPendingEdits()
    )
      return "An edit is still saving. Try again once it finishes.";
    return null;
  };

  const refresh = async () => {
    const read = ++reads;
    const loaded = await loadStory(bible.storage);
    if (read !== reads) return;
    if (loaded.isErr()) {
      view.set({
        kind: "error",
        message: `Trash could not be read. ${message(loaded.error)}`,
      });
      return;
    }
    view.set({
      kind: "ready",
      entries: trashEntries(loaded.value, workspace.documents.get()),
    });
  };

  const mark = (
    store: typeof restoring,
    target: TrashIdentity,
    on: boolean,
  ) => {
    const next = new Set(store.get());
    if (on) next.add(trashKey(target));
    else next.delete(trashKey(target));
    store.set(next);
  };

  const restores = new Map<string, Promise<RestoreResult>>();
  const restoreOne = async (target: TrashIdentity): Promise<RestoreResult> => {
    const busy = competing("restore");
    if (busy) return { ok: false, message: busy };
    const loaded = await loadStory(bible.storage);
    if (loaded.isErr()) return { ok: false, message: message(loaded.error) };
    const already = !inTrash(loaded.value, target);
    if (already) {
      // Another tab or device restored it since the list was last read.
      await bible.refresh();
    } else {
      const conflict = competing("restore");
      if (conflict) return { ok: false, message: conflict };
      const result = await bible.execute(restoreCommand(target));
      if (result.isErr()) return { ok: false, message: message(result.error) };
    }
    releaseTarget(target);
    clearNotice(target);
    if (already || target.kind === "document")
      await workspace.refreshDocuments();
    await refresh();
    return { ok: true, already };
  };

  return {
    view,
    refresh,
    /** Editor and field keys held by a removal in progress or settling. */
    suspended: suspended as Store<ReadonlySet<DraftKey>>,
    restoring: restoring as Store<ReadonlySet<string>>,
    removing: removing as Store<ReadonlySet<string>>,
    notice,
    prepare,
    /** Moves one identity to Trash, as the writer asked. */
    async remove(target: TrashIdentity, name: string): Promise<RemovalResult> {
      const active = activeDocumentOperation(target);
      if (active)
        return { ok: false, problem: { message: active, blockers: [] } };
      const busy = competing();
      if (busy) return { ok: false, problem: { message: busy, blockers: [] } };
      if (removing.get().size > 0)
        return {
          ok: false,
          problem: {
            message:
              "Another removal is still running. Try again once it finishes.",
            blockers: [],
          },
        };
      mark(removing, target, true);
      try {
        const loaded = await loadStory(bible.storage);
        if (loaded.isErr())
          return {
            ok: false,
            problem: { message: message(loaded.error), blockers: [] },
          };
        const found = blockers(loaded.value, target);
        if (found.length > 0)
          return {
            ok: false,
            problem: { message: describeBlockers(found), blockers: found },
          };
        // The initial read yielded to other commands. Check again before
        // the removal itself enters the bible edit queue.
        const conflict = competing();
        if (conflict)
          return { ok: false, problem: { message: conflict, blockers: [] } };
        const result = await bible.execute(removeCommand(target));
        if (result.isErr())
          return {
            ok: false,
            problem: { message: message(result.error), blockers: [] },
          };
        notice.set({ target, name });
        void refresh();
        return { ok: true };
      } finally {
        mark(removing, target, false);
      }
    },
    /** Both panes receive the same outcome, including a failed write. */
    restore(target: TrashIdentity): Promise<RestoreResult> {
      const key = trashKey(target);
      const current = restores.get(key);
      if (current) return current;
      const operation = restoreOne(target).finally(() => {
        restores.delete(key);
        mark(restoring, target, false);
      });
      restores.set(key, operation);
      mark(restoring, target, true);
      return operation;
    },
  };
}

export type Trash = ReturnType<typeof createTrash>;
