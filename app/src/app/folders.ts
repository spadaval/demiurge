import { err, ok } from "neverthrow";
import { nanoid } from "platejs";
import type { StoryCommand } from "~/story/commands";
import { ARTICLE_KINDS } from "~/story/metadata";
import { createStore } from "~/workspace/store";
import { paneOf } from "~/workspace/tabs";
import type { Workspace } from "~/workspace/workspace";
import type { Bible } from "./bible";
import { describeStorageError } from "./environment";
import { createPageField } from "./page-field";
import { folderTab } from "./tab-routes";

export type FolderField = "name" | "description" | "defaultKind";

/** Per-record drafts shared by panes, including a draft whose folder was deleted. */
export function createFolders(bible: Bible, workspace: Workspace) {
  const drafts = new Map<
    string,
    Map<FolderField, ReturnType<typeof createPageField>>
  >();
  const changed = createStore(0);
  // Keep a route back to an unfinished edit even if another writer removes
  // the folder and its original tab has been closed.
  const pendingNames = createStore<ReadonlyMap<string, string>>(new Map());
  const track = (id: string) => {
    const pending = [...(drafts.get(id)?.values() ?? [])].some(
      (d) => d.state.get().dirty || d.state.get().saving,
    );
    if (pending === pendingNames.get().has(id)) return;
    const next = new Map(pendingNames.get());
    const state = bible.state.get();
    if (pending) {
      const folder =
        state.kind === "ready"
          ? state.story.folders.find((f) => f.id === id)
          : undefined;
      next.set(id, folder?.name ?? "Unavailable folder");
    } else next.delete(id);
    pendingNames.set(next);
  };
  const field = (id: string, key: FolderField) => {
    let fields = drafts.get(id);
    if (!fields) {
      fields = new Map();
      drafts.set(id, fields);
    }
    let draft = fields.get(key);
    if (!draft) {
      draft = createPageField(
        key === "name" ? (text) => text.trim() : undefined,
      );
      fields.set(key, draft);
      draft.state.subscribe(() => {
        changed.set(changed.get() + 1);
        track(id);
      });
    }
    return draft;
  };
  const creation = createStore({
    pending: false,
    problem: null as string | null,
  });
  const titleFocus = createStore<{ id: string; paneId: string } | null>(null);
  bible.state.subscribe(() => {
    const state = bible.state.get();
    if (state.kind !== "ready") return;
    for (const id of pendingNames.get().keys()) {
      const folder = state.story.folders.find((f) => f.id === id);
      if (folder)
        for (const [key, draft] of drafts.get(id) ?? [])
          draft.observe(folder[key] ?? "");
    }
  });
  return {
    changed,
    peek: (id: string, key: FolderField) => drafts.get(id)?.get(key),
    field,
    creation,
    titleFocus,
    discard(id: string) {
      for (const draft of drafts.get(id)?.values() ?? []) draft.discard();
    },
    pendingNames,
    pending: (id: string) => pendingNames.get().has(id),
    hasPending: () => creation.get().pending || pendingNames.get().size > 0,
    save: (id: string, key: FolderField) =>
      field(id, key).save(async (text) => {
        if (workspace.readOnly) return err("This world is read-only.");
        const kind = ARTICLE_KINDS.find((k) => k === text);
        if (key === "defaultKind" && text !== "" && !kind)
          return err("Choose an article kind.");
        const command: StoryCommand =
          key === "name"
            ? { type: "renameFolder", id, name: text }
            : key === "description"
              ? {
                  type: "setFolderMetadata",
                  id,
                  description: text === "" ? null : text,
                }
              : { type: "setFolderMetadata", id, defaultKind: kind ?? null };
        const result = await bible.execute(command);
        if (result.isErr())
          return err(
            "message" in result.error
              ? result.error.message
              : describeStorageError(result.error),
          );
        await bible.refresh();
        return ok(bible.error.get() === null);
      }),
    async create(parentId: string | null, paneId?: string) {
      if (workspace.readOnly || creation.get().pending) return;
      const origin = paneOf(workspace.tabs.get(), paneId).id;
      creation.set({ pending: true, problem: null });
      const id = nanoid(10);
      const result = await bible.execute({
        type: "addFolder",
        id,
        name: "Untitled folder",
        parentId,
      });
      if (result.isErr()) {
        creation.set({
          pending: false,
          problem:
            "message" in result.error
              ? result.error.message
              : describeStorageError(result.error),
        });
        return;
      }
      await bible.refresh();
      creation.set({ pending: false, problem: null });
      // A held write belongs to the initiating pane even if focus has moved.
      if (!workspace.tabs.get().panes.some((p) => p.id === origin)) return;
      titleFocus.set({ id, paneId: origin });
      workspace.commands.openSheet(folderTab(id), { paneId: origin });
      workspace.commands.keepTab(folderTab(id), origin);
    },
  };
}
export type Folders = ReturnType<typeof createFolders>;
