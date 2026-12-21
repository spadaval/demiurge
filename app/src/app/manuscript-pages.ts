import { err, ok } from "neverthrow";
import type { StoryCommand } from "~/story/commands";
import type { Book, Chapter } from "~/story/containers";
import type { CraftMetadata } from "~/story/metadata";
import { createStore } from "~/workspace/store";
import type { Workspace } from "~/workspace/workspace";
import type { Bible } from "./bible";
import { describeStorageError } from "./environment";
import { createPageField } from "./page-field";
import { type ContainerKind, containerTab } from "./tab-routes";

export const CONTAINER_FIELDS = [
  ["title", "Title"],
  ["synopsis", "Synopsis"],
  ["notes", "Notes"],
  ["status", "Status"],
  ["wordTarget", "Word target"],
] as const;
export const BOOK_FIELDS = [
  ["summary", "Summary"],
  ["genre", "Genre"],
  ["style", "Style & voice"],
  ["tense", "Default tense"],
  ["pov", "Default point of view"],
  ["eraNotes", "Calendar & era"],
] as const;
export type ContainerField =
  | (typeof CONTAINER_FIELDS)[number][0]
  | keyof CraftMetadata;
export const containerValue = (
  record: Book | Chapter,
  key: ContainerField,
): string => {
  const value = key in record ? Reflect.get(record, key) : undefined;
  return value === undefined ? "" : String(value);
};

/** Draft ownership follows the durable sheet, including after its last tab closes. */
export function createManuscriptPages(bible: Bible, workspace: Workspace) {
  const drafts = new Map<
    string,
    Map<ContainerField, ReturnType<typeof createPageField>>
  >();
  const changed = createStore(0);
  const pendingNames = createStore<ReadonlyMap<string, string>>(new Map());
  const record = (kind: ContainerKind, id: string) => {
    const state = bible.state.get();
    return state.kind === "ready"
      ? (kind === "book" ? state.story.books : state.story.chapters).find(
          (r) => r.id === id,
        )
      : undefined;
  };
  const field = (kind: ContainerKind, id: string, key: ContainerField) => {
    const tab = containerTab(kind, id);
    let fields = drafts.get(tab);
    if (!fields) {
      fields = new Map();
      drafts.set(tab, fields);
    }
    let draft = fields.get(key);
    if (!draft) {
      draft = createPageField((text) => {
        if (key !== "wordTarget") return text;
        const trimmed = text.trim();
        return trimmed === ""
          ? ""
          : /^\d+$/.test(trimmed) && Number.isSafeInteger(Number(trimmed))
            ? String(Number(trimmed))
            : text;
      });
      fields.set(key, draft);
      draft.state.subscribe(() => {
        changed.set(changed.get() + 1);
        const pending = [...(drafts.get(tab)?.values() ?? [])].some(
          (d) => d.state.get().dirty || d.state.get().saving,
        );
        if (pending === pendingNames.get().has(tab)) return;
        const next = new Map(pendingNames.get());
        if (pending)
          next.set(tab, record(kind, id)?.title || `Untitled ${kind}`);
        else next.delete(tab);
        pendingNames.set(next);
      });
      bible.state.subscribe(() => {
        const current = record(kind, id);
        if (current) draft?.observe(containerValue(current, key));
      });
    }
    return draft;
  };
  return {
    changed,
    peek: (kind: ContainerKind, id: string, key: ContainerField) =>
      drafts.get(containerTab(kind, id))?.get(key),
    field,
    /** Only headings, without creating fields or submitting explicit saves. */
    titleCheckpoint() {
      const revisions = new Map(
        [...drafts].map(([tab, fields]) => [
          tab,
          fields.get("title")?.revision ?? 0,
        ]),
      );
      return (kind: ContainerKind, id: string) => {
        const tab = containerTab(kind, id);
        const draft = drafts.get(tab)?.get("title");
        const state = draft?.state.get();
        return (
          !state?.dirty &&
          !state?.saving &&
          !state?.problem &&
          (draft?.revision ?? 0) === (revisions.get(tab) ?? 0)
        );
      };
    },
    pendingNames,
    hasPending: () => pendingNames.get().size > 0,
    discard(kind: ContainerKind, id: string) {
      for (const draft of drafts.get(containerTab(kind, id))?.values() ?? [])
        draft.discard();
    },
    save: (kind: ContainerKind, id: string, key: ContainerField) =>
      field(kind, id, key).save(async (text) => {
        if (workspace.readOnly) return err("This world is read-only.");
        let command: StoryCommand;
        if (key === "wordTarget") {
          const target = text.trim() === "" ? null : Number(text);
          if (
            target !== null &&
            (!/^\d+$/.test(text.trim()) || !Number.isSafeInteger(target))
          )
            return err("Use a nonnegative whole number, or clear the target.");
          command = {
            type: kind === "book" ? "updateBook" : "updateChapter",
            id,
            wordTarget: target,
          };
        } else if (BOOK_FIELDS.some(([field]) => field === key)) {
          if (kind !== "book") return err("Craft fields belong to a book.");
          command = {
            type: "setBookMetadata",
            id,
            [key]: text === "" ? null : text,
          };
        } else {
          command = {
            type: kind === "book" ? "updateBook" : "updateChapter",
            id,
            [key]: key === "status" && text === "" ? null : text,
          };
        }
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
  };
}
export type ManuscriptPages = ReturnType<typeof createManuscriptPages>;
