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
  const field = (id: string, key: FolderField) => {
    let fields = drafts.get(id);
    if (!fields) {
      fields = new Map();
      drafts.set(id, fields);
    }
    let draft = fields.get(key);
    if (!draft) {
      draft = createPageField();
      fields.set(key, draft);
    }
    return draft;
  };
  const creation = createStore({
    pending: false,
    problem: null as string | null,
  });
  const titleFocus = createStore<{ id: string; paneId: string } | null>(null);
  const all = () =>
    [...drafts.values()].flatMap((fields) => [...fields.values()]);
  bible.state.subscribe(() => {
    if (bible.state.get().kind === "ready")
      for (const draft of all()) draft.observe();
  });
  return {
    field,
    creation,
    titleFocus,
    discard(id: string) {
      for (const draft of drafts.get(id)?.values() ?? []) draft.discard();
    },
    pending(id: string) {
      return [...(drafts.get(id)?.values() ?? [])].some(
        (d) => d.state.get().dirty || d.state.get().saving,
      );
    },
    hasPending: () =>
      creation.get().pending ||
      all().some((d) => d.state.get().dirty || d.state.get().saving),
    save: (id: string, key: FolderField) =>
      field(id, key).save(async (text) => {
        if (workspace.readOnly) return err("This world is read-only.");
        const kind = ARTICLE_KINDS.find((k) => k === text);
        if (key === "defaultKind" && text !== "" && !kind)
          return err("Choose an article kind.");
        const command: StoryCommand =
          key === "name"
            ? { type: "renameFolder", id, name: text.trim() }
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
