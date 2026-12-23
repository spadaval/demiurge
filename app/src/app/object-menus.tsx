/**
 * What can be done to each thing in a world, as one menu wherever the thing
 * shows: its sidebar row, a row in a page's list, and its own page's "⋯".
 */
import { formatRef } from "~/story/refs";
import type { Ref } from "~/story/story";
import { useOpenBeside } from "./beside";
import { type MenuItem, menuItems } from "./menu";
import {
  containerTab,
  folderTab,
  topicTab,
  treeTab,
  worldTab,
} from "./tab-routes";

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
