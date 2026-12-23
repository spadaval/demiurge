/**
 * What can be done to each thing in a world, as one menu wherever the thing
 * shows: its sidebar row, a row in a page's list, and its own page's "⋯".
 */
import { nanoid } from "platejs";
import { useContext } from "react";
import { containerPosition } from "~/story/containers";
import { formatRef } from "~/story/refs";
import { executeStoryCommands } from "~/story/store";
import type { Ref } from "~/story/story";
import { PaneIdContext, useOpenBeside } from "./beside";
import { useServices } from "./hooks";
import { type MenuItem, menuItems, SEPARATOR } from "./menu";
import {
  containerTab,
  folderTab,
  topicTab,
  treeTab,
  worldTab,
} from "./tab-routes";
import { ARTICLE_KINDS } from "./wiki-model";

export type ObjectTarget =
  | { readonly kind: "book" | "chapter" | "scene"; readonly id: string }
  | { readonly kind: "folder" | "tree" | "topic"; readonly id: string }
  | { readonly kind: "article"; readonly ref: Ref };

export interface ObjectMenuOptions {
  /** `page` leaves out what the thing's own page already is or does. */
  readonly at: "row" | "page";
  /** Starts renaming where the row stands; without it there is no Rename. */
  readonly rename?: () => void;
}

function tabOf(target: ObjectTarget): string {
  switch (target.kind) {
    case "book":
    case "chapter":
      return containerTab(target.kind, target.id);
    case "folder":
      return folderTab(target.id);
    case "tree":
      return treeTab(target.id);
    case "topic":
      return topicTab(target.id);
    case "scene":
      return worldTab(`scene:${target.id}`);
    case "article":
      return worldTab(formatRef(target.ref));
  }
}

/** Reads the current state as a menu opens: call it from the click. */
export function useObjectMenu(): (
  target: ObjectTarget,
  options: ObjectMenuOptions,
) => readonly MenuItem[] {
  const openBeside = useOpenBeside();
  return (target, { at, rename }) => {
    const tab = tabOf(target);
    return menuItems(
      at === "row" && {
        label: "Open to the side",
        run: () => openBeside(tab),
      },
      rename && { label: "Rename", shortcut: "F2", run: rename },
    );
  };
}

export type NewInside =
  | { readonly kind: "book" | "chapter" | "folder"; readonly id: string }
  | { readonly kind: "manuscript" }
  | { readonly kind: "world" };

/**
 * What a "+" offers inside something. A stub: the sidebar's branch has the
 * full one, with this signature.
 */
export function useNewItems(): (inside: NewInside) => readonly MenuItem[] {
  const { articles, bible, folders, manuscript, workspace } = useServices();
  const paneId = useContext(PaneIdContext);
  const newChapter = async (bookId: string) => {
    const state = bible.state.get();
    const book =
      state.kind === "ready" && state.story.books.find((b) => b.id === bookId);
    if (state.kind !== "ready" || !book) return;
    const { story } = state;
    const last = story.scenes.map((s) => s.bookId).lastIndexOf(bookId);
    const siblings = story.chapters.filter((c) => c.bookId === bookId);
    const id = nanoid(10);
    const saved = await bible.edits.track(
      executeStoryCommands(bible.storage, [
        { type: "addChapter", id, title: "Untitled chapter", bookId },
        {
          type: "moveChapter",
          id,
          bookId,
          index:
            last === -1 ? containerPosition(story, book, "book") : last + 1,
          order: Math.max(-1, ...siblings.map((c) => c.order)) + 1,
        },
      ]),
    );
    if (saved.isOk()) workspace.commands.showTab(containerTab("chapter", id));
  };
  return (inside) => {
    if (workspace.readOnly) return [];
    const kinds = (folder?: string): MenuItem[] =>
      ARTICLE_KINDS.map(({ kind, label }) => ({
        label,
        run: () => void articles.create({ inside: folder, kind }),
      }));
    switch (inside.kind) {
      case "book":
      case "chapter": {
        const destination = { kind: inside.kind, id: inside.id };
        return menuItems(
          {
            label: "New scene",
            run: () => void manuscript.createScene(destination),
          },
          inside.kind === "book" && {
            label: "New chapter",
            run: () => void newChapter(inside.id),
          },
        );
      }
      case "manuscript":
        return [
          { label: "New scene", run: () => void manuscript.createScene() },
        ];
      case "folder":
        return [
          {
            label: "New article",
            run: () => void articles.create({ inside: inside.id }),
          },
          {
            kind: "more",
            label: "New article of kind",
            items: kinds(inside.id),
          },
          {
            label: "New folder",
            run: () => void folders.create(inside.id, paneId),
          },
        ];
      case "world":
        return [
          ...kinds(),
          SEPARATOR,
          { label: "Folder", run: () => void folders.create(null, paneId) },
        ];
    }
  };
}
