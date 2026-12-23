/**
 * What can be done to each thing in a world, as one menu wherever the thing
 * shows: its sidebar row, a row in a page's list, and its own page's "⋯".
 * `useNewItems` is its other half: what a container's "+" makes inside it.
 */
import { useNavigate } from "@tanstack/react-router";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Check,
  Columns2,
  FolderInput,
  Info,
  MessageSquare,
  PenLine,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { createContext, use } from "react";
import { containersInOrder } from "~/story/containers";
import { formatRef } from "~/story/refs";
import type { Ref, Story } from "~/story/story";
import { activeStory } from "~/story/trash";
import { wikiTree } from "~/story/wiki";
import { targetText } from "~/talk/scope";
import { articleRecord } from "./articles";
import { BesideContext, PaneIdContext } from "./beside";
import { useServices } from "./hooks";
import { step } from "./manuscript-moves";
import { keys, type MenuItem, menuItems, SEPARATOR } from "./menu";
import { type ObjectTarget, untitled } from "./objects";
import {
  containerTab,
  folderTab,
  talkTab,
  topicTab,
  treeTab,
  worldTab,
} from "./tab-routes";
import { thingIcons } from "./view-icons";
import { ARTICLE_KINDS, flatFolders, suggestedKind } from "./wiki-model";

export type { ObjectTarget } from "./objects";

/** The sidebar names what it makes in its own row; a page opens it. */
export const InSidebar = createContext(false);

export interface ObjectMenuOptions {
  /** `page` leaves out what the thing's own page already is or does. */
  readonly at: "row" | "page";
  /** Starts renaming where the row stands; without it there is no Rename. */
  readonly rename?: () => void;
  /** What only this place offers, above what deletes. */
  readonly more?: readonly MenuItem[];
}

/** The tab a thing opens in: a written scene opens its prose. */
export function objectTab(target: ObjectTarget, story: Story | null): string {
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
    case "draft":
      return target.id;
    case "scene":
      return (
        story?.scenes.find((s) => s.id === target.id)?.documentId ??
        worldTab(`scene:${target.id}`)
      );
    case "article":
      return worldTab(formatRef(target.ref));
  }
}

const details = (scene: string) => worldTab(`scene:${scene}`);

/** What its Discussion page is about, for the kinds that have one. */
function discussion(target: ObjectTarget): string | null {
  switch (target.kind) {
    case "chapter":
      return targetText({ kind: "chapter", chapter: target.id });
    case "scene":
      return targetText({ kind: "scene", scene: target.id });
    case "article":
      return targetText({ kind: "record", ref: formatRef(target.ref) });
    default:
      return null;
  }
}

const UP = keys("⌥↑", "Alt+↑");
const DOWN = keys("⌥↓", "Alt+↓");
const DELETE = keys("⌫", "Del");

/** Reads the current state as a menu opens: call it from the click. */
export function useObjectMenu(): (
  target: ObjectTarget,
  options: ObjectMenuOptions,
) => readonly MenuItem[] {
  const { bible, talk, workspace, objects } = useServices();
  const beside = use(BesideContext);
  const paneId = use(PaneIdContext);
  const newItems = useNewItems();
  const navigate = useNavigate();
  return (target, { at, rename, more = [] }) => {
    const state = bible.state.get();
    const story = state.kind === "ready" ? activeStory(state.story) : null;
    const side = beside?.side ?? false;
    const paneTab = () => {
      const { panes, activePaneId } = workspace.tabs.get();
      return panes.find((p) => p.id === (paneId ?? activePaneId))?.active;
    };
    const openBeside = (tab: string) =>
      beside
        ? beside.open(tab, {
            paneId: paneId ?? workspace.tabs.get().activePaneId,
          })
        : workspace.commands.showTab(tab);
    const about = discussion(target);
    const tab = objectTab(target, story);
    // A page's menu leaves the keys to the rows, where they work.
    const shortcut = (shown: string) =>
      at === "row" ? { shortcut: shown } : {};
    const open = [
      at === "row" &&
        side && {
          label: "Open to the side",
          icon: Columns2,
          run: () => openBeside(tab),
        },
      // A scene with no prose is its details already.
      target.kind === "scene" &&
        tab !== details(target.id) &&
        !(at === "page" && paneTab() === details(target.id)) && {
          label: "Scene details",
          icon: Info,
          run: () =>
            void navigate({
              to: "/world",
              search: { at: `scene:${target.id}` },
            }),
        },
    ] as const;
    if (workspace.readOnly || story === null)
      return menuItems(...open, SEPARATOR, ...more);

    const make =
      target.kind === "book" ||
      target.kind === "chapter" ||
      target.kind === "folder"
        ? newItems({ kind: target.kind, id: target.id })
        : [];
    const moves =
      target.kind === "book" ||
      target.kind === "chapter" ||
      target.kind === "scene"
        ? (["up", "down"] as const).map(
            (direction): MenuItem => ({
              label: direction === "up" ? "Move up" : "Move down",
              icon: direction === "up" ? ArrowUp : ArrowDown,
              ...shortcut(direction === "up" ? UP : DOWN),
              disabled: !step(story, target, direction)?.length,
              run: () => void objects.step(target, direction),
            }),
          )
        : [];
    const topic =
      target.kind === "topic"
        ? talk.topics.get().find((t) => t.id === target.id)
        : undefined;
    return menuItems(
      ...make,
      target.kind === "chapter" && {
        label: "New chapter below",
        icon: thingIcons.chapter,
        run: () => {
          const chapter = story.chapters.find((c) => c.id === target.id);
          void objects.addContainer("chapter", {
            after: target.id,
            ...(chapter?.bookId === undefined
              ? {}
              : { bookId: chapter.bookId }),
          });
        },
      },
      target.kind === "scene" && {
        label: "New scene below",
        icon: thingIcons.scene,
        run: () => void objects.addScene({ kind: "after", id: target.id }),
      },
      SEPARATOR,
      ...open,
      // A page has it at its head already.
      about !== null &&
        at !== "page" && {
          label: "Discuss",
          icon: MessageSquare,
          run: () => openBeside(talkTab(about)),
        },
      SEPARATOR,
      rename && {
        label: "Rename",
        icon: PenLine,
        ...shortcut("F2"),
        run: rename,
      },
      ...moves,
      destinations(target, story, objects),
      SEPARATOR,
      ...more,
      SEPARATOR,
      // On its page these are buttons.
      topic &&
        at === "row" &&
        (topic.status === "open"
          ? {
              label: "Resolve",
              icon: Check,
              run: () => void talk.setStatus(topic.id, "resolved"),
            }
          : {
              label: "Reopen",
              icon: RotateCcw,
              run: () => void talk.setStatus(topic.id, "open"),
            }),
      topic !== undefined &&
        topic.status !== "archived" && {
          label: "Archive",
          icon: Archive,
          run: () => void talk.setStatus(topic.id, "archived"),
        },
      target.kind !== "topic" && {
        label:
          target.kind === "book" ||
          target.kind === "chapter" ||
          target.kind === "folder"
            ? `Delete ${target.kind}…`
            : "Move to Trash",
        icon: Trash2,
        ...shortcut(DELETE),
        danger: true,
        run: () => void objects.remove(target),
      },
    );
  };
}

/** "Move to…": every place it could go, with where it is now checked. */
function destinations(
  target: ObjectTarget,
  story: Story,
  objects: ReturnType<typeof useServices>["objects"],
): MenuItem | null {
  const books = containersInOrder(story, "book");
  const bookName = (title: string) => title.trim() || untitled("book");
  if (target.kind === "chapter") {
    if (books.length === 0) return null;
    const now = story.chapters.find((c) => c.id === target.id)?.bookId;
    return {
      kind: "more",
      label: "Move to book",
      icon: FolderInput,
      items: [
        ...books.map((book) => ({ id: book.id, label: bookName(book.title) })),
        null,
        { id: undefined, label: "Outside every book" },
      ].map((place) =>
        place === null
          ? SEPARATOR
          : {
              label: place.label,
              checked: place.id === now,
              run: () => {
                if (place.id !== now)
                  void objects.placeContainer(
                    { kind: "chapter", id: target.id },
                    place.id === undefined
                      ? null
                      : { kind: "book", id: place.id },
                    "end",
                  );
              },
            },
      ),
    };
  }
  if (target.kind === "scene") {
    const scene = story.scenes.find((s) => s.id === target.id);
    const go = (bookId: string | null, chapterId: string | null) => {
      const here =
        (scene?.bookId ?? null) === bookId &&
        (scene?.chapterId ?? null) === chapterId;
      return {
        checked: here,
        run: () => {
          if (!here)
            void objects.placeScene(target.id, {
              home: { bookId, chapterId },
              drop: "end",
            });
        },
      };
    };
    const inside = (bookId: string | null) =>
      containersInOrder(story, "chapter", bookId ?? undefined).map(
        (c): MenuItem => ({
          label: c.title.trim() || untitled("chapter"),
          ...go(bookId, c.id),
        }),
      );
    const loose = inside(null);
    const items = menuItems(
      ...books.flatMap((book): MenuItem[] => [
        { kind: "heading", label: bookName(book.title) },
        ...inside(book.id),
        { label: "No chapter", ...go(book.id, null) },
      ]),
      books.length > 0 && SEPARATOR,
      ...loose,
      (books.length > 0 || loose.length > 0) && {
        label: books.length > 0 ? "Outside every book" : "No chapter",
        ...go(null, null),
      },
    );
    return items.length === 0
      ? null
      : { kind: "more", label: "Move to chapter", icon: FolderInput, items };
  }
  if (isFiled(target)) {
    const now = folderOf(target, story);
    const file = (to: string | null) => ({
      checked: now === to,
      run: () => {
        if (now !== to) void objects.file(target, to);
      },
    });
    const folders = flatFolders(wikiTree(story).folders).filter(
      ({ folder, ancestors }) =>
        target.kind !== "folder" ||
        (folder.id !== target.id && !ancestors.includes(target.id)),
    );
    return {
      kind: "more",
      label: "Move to folder",
      icon: FolderInput,
      items: [
        ...folders.map(({ folder, path }) => ({
          label: path,
          ...file(folder.id),
        })),
        ...(folders.length > 0 ? [SEPARATOR] : []),
        { label: "No folder", ...file(null) },
      ],
    };
  }
  return null;
}

type Filed =
  | { readonly kind: "folder"; readonly id: string }
  | { readonly kind: "article"; readonly ref: Ref };
export const isFiled = (target: ObjectTarget): target is Filed =>
  target.kind === "folder" || target.kind === "article";

/** The folder a folder or article is in; null at the top of World. */
export function folderOf(target: Filed, story: Story): string | null {
  if (target.kind === "folder")
    return story.folders.find((f) => f.id === target.id)?.parentId ?? null;
  const { ref } = target;
  return ref.kind === "actor" || ref.kind === "object" || ref.kind === "entity"
    ? (articleRecord(story, { kind: ref.kind, id: ref.id })?.folderId ?? null)
    : null;
}

export type NewItemPlace =
  | { readonly kind: "book" | "chapter" | "folder"; readonly id: string }
  | { readonly kind: "manuscript" }
  | { readonly kind: "world" };

/** What can be made inside a container, for its "+" and its own menu. */
export function useNewItems(): (inside: NewItemPlace) => readonly MenuItem[] {
  const { articles, bible, workspace, objects } = useServices();
  const paneId = use(PaneIdContext);
  const inSidebar = use(InSidebar);
  return (inside) => {
    const state = bible.state.get();
    if (workspace.readOnly || state.kind !== "ready") return [];
    const story = activeStory(state.story);
    const pane = () =>
      inSidebar ? undefined : (paneId ?? workspace.tabs.get().activePaneId);
    const where = paneId === undefined ? {} : { paneId };
    const article = (
      kind: (typeof ARTICLE_KINDS)[number],
      folder?: string,
    ) => ({
      label: `New ${kind.label.toLowerCase()}`,
      icon: thingIcons.article,
      run: () =>
        void articles.create({ inside: folder, kind: kind.kind, ...where }),
    });
    const folder = (parentId: string | null): MenuItem => ({
      label: "New folder",
      icon: thingIcons.folder,
      run: () => void objects.addFolder(parentId, pane()),
    });
    switch (inside.kind) {
      case "manuscript":
        return [
          {
            label: "New scene",
            icon: thingIcons.scene,
            run: () => void objects.addScene(),
          },
          {
            label: "New chapter",
            icon: thingIcons.chapter,
            run: () => void objects.addContainer("chapter", {}, pane()),
          },
          {
            label: "New book",
            icon: thingIcons.book,
            run: () => void objects.addContainer("book", {}, pane()),
          },
        ];
      case "book":
        return [
          {
            label: "New chapter",
            icon: thingIcons.chapter,
            run: () =>
              void objects.addContainer(
                "chapter",
                { bookId: inside.id },
                pane(),
              ),
          },
          {
            label: "New scene",
            icon: thingIcons.scene,
            run: () => void objects.addScene({ kind: "book", id: inside.id }),
          },
        ];
      case "chapter":
        return [
          {
            label: "New scene",
            icon: thingIcons.scene,
            run: () =>
              void objects.addScene({ kind: "chapter", id: inside.id }),
          },
        ];
      case "world":
        return [
          ...ARTICLE_KINDS.map((kind) => article(kind)),
          SEPARATOR,
          folder(null),
        ];
      case "folder": {
        const usual = suggestedKind(
          story,
          flatFolders(wikiTree(story).folders),
          inside.id,
        );
        const first = ARTICLE_KINDS.find((k) => k.kind === usual);
        return menuItems(
          first && article(first, inside.id),
          {
            kind: "more",
            label: "New article of another kind",
            icon: thingIcons.article,
            items: ARTICLE_KINDS.filter((k) => k.kind !== usual).map((kind) =>
              article(kind, inside.id),
            ),
          },
          folder(inside.id),
        );
      }
    }
  };
}
