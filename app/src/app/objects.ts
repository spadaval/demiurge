/**
 * What the writer can do to a thing from any of its menus, its row's keys
 * or a drag: make, rename, move, delete. The menus (object-menus.tsx) and
 * the sidebar's trees both act through here, one change at a time, each
 * worked out on the story as the change before it left it.
 */
import type { ResultAsync } from "neverthrow";
import { nanoid } from "platejs";
import { recordedAs } from "~/storage/origin";
import type { StoryCommand } from "~/story/commands";
import {
  containersInOrder,
  containerToRemove,
  type RemovedContainer,
} from "~/story/containers";
import {
  executeStoryCommand,
  executeStoryCommands,
  restoreRemovedContainer,
  type SceneDestination,
  type StoryStoreError,
} from "~/story/store";
import type { Ref, Story, WikiFolder } from "~/story/story";
import { activeStory } from "~/story/trash";
import { treeName } from "~/trees/path";
import { createStore } from "~/workspace/store";
import type { Workspace } from "~/workspace/workspace";
import { articleRecord } from "./articles";
import type { Bible } from "./bible";
import { describeCommandError, describeStorageError } from "./environment";
import type { Folders } from "./folders";
import type { Manuscript } from "./manuscript";
import {
  addContainer,
  type Direction,
  type Drop,
  lastBook,
  placeContainer,
  placeScene,
  type SceneHome,
  step,
  type Unit,
} from "./manuscript-moves";
import type { ManuscriptPages } from "./manuscript-pages";
import type { Renames } from "./renames";
import { type SidebarStore, treeKey } from "./sidebar";
import type { AppTrees } from "./story-trees";
import { containerTab, folderTab, treeTab } from "./tab-routes";
import type { AppTalk } from "./talk";
import type { RemovalProblem, Trash, TrashIdentity } from "./trash";

export type ObjectTarget =
  | { readonly kind: "book" | "chapter" | "scene"; readonly id: string }
  | { readonly kind: "folder" | "tree" | "topic"; readonly id: string }
  /** A document that is no scene's prose and no article's. */
  | { readonly kind: "draft"; readonly id: string }
  | { readonly kind: "article"; readonly ref: Ref };

/** What names a thing's row in the sidebar. */
export const objectKey = (target: ObjectTarget): string =>
  target.kind === "article"
    ? `${target.ref.kind}:${"id" in target.ref ? target.ref.id : ""}`
    : `${target.kind}:${target.id}`;

export interface ObjectNotice {
  readonly text: string;
  readonly error?: boolean;
  /** Puts it back; resolves to why it couldn't, or null. */
  readonly undo?: () => Promise<string | null>;
}

/** A question only asked when a deletion or removal needs an answer. */
export type ObjectQuestion =
  | {
      readonly kind: "delete";
      readonly noun: "book" | "chapter" | "folder";
      readonly name: string;
      readonly consequence: string;
      readonly confirm: () => void;
    }
  | {
      readonly kind: "blocked";
      readonly target: TrashIdentity;
      readonly name: string;
      readonly problem: RemovalProblem;
    };

export interface ObjectsInput {
  readonly bible: Bible;
  readonly workspace: Workspace;
  readonly manuscript: Manuscript;
  readonly manuscriptPages: ManuscriptPages;
  readonly folders: Folders;
  readonly trash: Trash;
  readonly trees: AppTrees;
  readonly talk: AppTalk;
  readonly sidebar: SidebarStore;
  readonly renames: Renames;
}

const describe = (error: StoryStoreError) =>
  "message" in error ? error.message : describeStorageError(error);

const quoted = (name: string) => `“${name}”`;
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export const untitled = (kind: "book" | "chapter" | "scene" | "folder") =>
  `Untitled ${kind}`;

/** What the writer calls a thing, as its row shows it. */
export function objectName(
  target: ObjectTarget,
  {
    story,
    trees,
    talk,
    workspace,
  }: { story: Story | null } & Pick<
    ObjectsInput,
    "trees" | "talk" | "workspace"
  >,
): string {
  switch (target.kind) {
    case "book":
    case "chapter":
    case "scene": {
      const list =
        target.kind === "book"
          ? story?.books
          : target.kind === "chapter"
            ? story?.chapters
            : story?.scenes;
      const found = list?.find((x) => x.id === target.id);
      return found?.title.trim() || untitled(target.kind);
    }
    case "folder":
      return (
        story?.folders.find((f) => f.id === target.id)?.name.trim() ||
        untitled("folder")
      );
    case "article": {
      const { ref } = target;
      const record =
        story &&
        (ref.kind === "actor" || ref.kind === "object" || ref.kind === "entity")
          ? articleRecord(story, { kind: ref.kind, id: ref.id })
          : undefined;
      return record?.name.trim() || "Untitled";
    }
    case "tree": {
      const state = trees.state.get();
      const tree =
        state.kind === "ready"
          ? state.trees.trees.find((t) => t.id === target.id)
          : undefined;
      return tree ? treeName(tree) : "Story tree";
    }
    case "topic":
      return (
        talk.topics.get().find((t) => t.id === target.id)?.title ?? "Discussion"
      );
    case "draft":
      return (
        workspace.documents.get().find((d) => d.id === target.id)?.title ||
        "Untitled"
      );
  }
}

/** The folder and what stood in it, for Undo. */
interface RemovedFolder {
  readonly folder: WikiFolder;
  readonly folders: readonly WikiFolder[];
  readonly articles: readonly Ref[];
}

const articleRefs = (story: Story, folderId: string): Ref[] => [
  ...story.actors
    .filter((a) => a.folderId === folderId)
    .map((a): Ref => ({ kind: "actor", id: a.id })),
  ...story.objects
    .filter((o) => o.folderId === folderId)
    .map((o): Ref => ({ kind: "object", id: o.id })),
  ...story.entities
    .filter((e) => e.folderId === folderId)
    .map((e): Ref => ({ kind: "entity", id: e.id })),
];

function restoreFolder(
  story: Story,
  { folder, folders, articles }: RemovedFolder,
): StoryCommand[] {
  if (story.folders.some((f) => f.id === folder.id)) return [];
  const parentId = story.folders.some((f) => f.id === folder.parentId)
    ? folder.parentId
    : null;
  return [
    { type: "addFolder", id: folder.id, name: folder.name, parentId },
    { type: "moveFolder", id: folder.id, parentId, order: folder.order },
    {
      type: "setFolderMetadata",
      id: folder.id,
      description: folder.description ?? null,
      defaultKind: folder.defaultKind ?? null,
    },
    // Only what nobody has filed elsewhere since.
    ...folders
      .filter((was) =>
        story.folders.some(
          (f) => f.id === was.id && f.parentId === folder.parentId,
        ),
      )
      .map(
        (was): StoryCommand => ({
          type: "moveFolder",
          id: was.id,
          parentId: folder.id,
          order: was.order,
        }),
      ),
    ...articles
      .filter((ref) =>
        folder.parentId === null
          ? unfiled(story, ref)
          : articleRefs(story, folder.parentId).some(
              (r) => objectKeyOf(r) === objectKeyOf(ref),
            ),
      )
      .map(
        (ref): StoryCommand => ({
          type: "fileArticle",
          ref,
          folderId: folder.id,
        }),
      ),
  ];
}
const objectKeyOf = (ref: Ref) => objectKey({ kind: "article", ref });
const unfiled = (story: Story, ref: Ref) => {
  const record =
    ref.kind === "actor" || ref.kind === "object" || ref.kind === "entity"
      ? articleRecord(story, { kind: ref.kind, id: ref.id })
      : undefined;
  return record !== undefined && record.folderId === undefined;
};

export function createObjects(input: ObjectsInput) {
  const { bible, workspace, trash, trees, talk, sidebar } = input;
  const notice = createStore<ObjectNotice | null>(null);
  const question = createStore<ObjectQuestion | null>(null);
  /** The row whose name is being edited in place, by `objectKey`. */
  const renaming = createStore<string | null>(null);
  const story = (): Story | null => {
    const state = bible.state.get();
    return state.kind === "ready" ? activeStory(state.story) : null;
  };
  // One name at a time: a refused one left behind for another is let go,
  // rather than kept where nobody can see it.
  let edited: string | null = null;
  renaming.subscribe(() => {
    const now = renaming.get();
    if (edited !== null && now !== null && now !== edited)
      input.renames.peek(edited)?.discard();
    edited = now ?? edited;
  });
  // What was being named can go elsewhere, as when the agent removes it. Its
  // field goes with its row, so nothing may wait for it.
  bible.state.subscribe(() => {
    const now = story();
    if (now === null || edited === null || input.renames.saving(edited)) return;
    const [kind, ...rest] = edited.split(":");
    const id = rest.join(":");
    const lists: Record<string, readonly { id: string }[]> = {
      book: now.books,
      chapter: now.chapters,
      scene: now.scenes,
      folder: now.folders,
      actor: now.actors,
      object: now.objects,
      entity: now.entities,
    };
    const list = lists[kind ?? ""];
    if (!list || list.some((record) => record.id === id)) return;
    input.renames.peek(edited)?.discard();
    if (renaming.get() === edited) renaming.set(null);
    edited = null;
  });
  /** The last move, said aloud: the tree shows it, a screen reader can't. */
  const said = createStore("");

  const name = (target: ObjectTarget) =>
    objectName(target, { story: story(), trees, talk, workspace });
  const fail = (text: string) => {
    notice.set({ text, error: true });
    return false;
  };

  // Alt+↓ held down asks faster than a write finishes. Each waits for the
  // one before and reads what it left.
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const next = last.then(work, work);
    last = next.catch(() => undefined);
    return next;
  };

  /** The storage, for a write the change log records as the writer's. */
  const doing = (label: string) =>
    recordedAs(bible.storage, { who: "writer", label });

  /** Applies what `plan` makes of the story now. True when it was saved. */
  const change = (
    plan: (story: Story) => readonly StoryCommand[] | null,
    done?: string,
  ): Promise<boolean> =>
    inTurn(async () => {
      if (workspace.readOnly) return fail("This tab is read-only.");
      const now = story();
      const commands = now && plan(now);
      if (!commands) return fail("That can’t go there.");
      const [first] = commands;
      if (!first) return true;
      const saved = await bible.edits.track(
        executeStoryCommands(doing(first.type), commands),
      );
      if (saved.isErr()) return fail(`Not saved. ${describe(saved.error)}`);
      await bible.refresh();
      if (done) said.set(done);
      return true;
    });

  const homeName = (home: SceneHome) =>
    home.chapterId
      ? name({ kind: "chapter", id: home.chapterId })
      : home.bookId
        ? name({ kind: "book", id: home.bookId })
        : "the manuscript, in no chapter";

  /** Closes a removed thing's page wherever it is open. */
  const closeTabs = async (tab: string) => {
    for (const pane of workspace.tabs.get().panes)
      if (pane.open.includes(tab)) await workspace.commands.closeTab(tab);
  };

  const removeWith = <T>(
    command: StoryCommand,
    remember: (before: Story) => T | undefined,
    undo: (was: T) => Promise<string | null>,
    text: string,
    tab: string,
  ) =>
    inTurn(async () => {
      const removed = await bible.edits.track(
        executeStoryCommand(doing(command.type), command),
      );
      if (removed.isErr())
        return fail(`Not deleted. ${describe(removed.error)}`);
      const was = remember(removed.value.before);
      await closeTabs(tab);
      await bible.refresh();
      notice.set({
        text,
        ...(was === undefined ? {} : { undo: () => inTurn(() => undo(was)) }),
      });
      return true;
    });

  const settled = async (
    work: ResultAsync<unknown, StoryStoreError>,
  ): Promise<string | null> => {
    const result = await bible.edits.track(work);
    if (result.isErr()) return describe(result.error);
    await bible.refresh();
    return null;
  };

  const removeContainer = (kind: "book" | "chapter", id: string) => {
    const title = name({ kind, id });
    return removeWith<RemovedContainer>(
      { type: kind === "book" ? "removeBook" : "removeChapter", id },
      (before) => containerToRemove(before, kind, id),
      async (was) => {
        const result = await bible.edits.track(
          restoreRemovedContainer(
            doing(kind === "book" ? "restoreBook" : "restoreChapter"),
            was,
          ),
        );
        if (result.isErr()) return describe(result.error);
        await bible.refresh();
        if (!result.value.whole)
          notice.set({
            text: `${quoted(title)} is back, but empty: its scenes have moved since.`,
          });
        return null;
      },
      `Deleted ${quoted(title)}.`,
      containerTab(kind, id),
    );
  };

  const removeFolder = (id: string) => {
    const title = name({ kind: "folder", id });
    return removeWith<RemovedFolder>(
      { type: "removeFolder", id },
      (before) => {
        const folder = before.folders.find((f) => f.id === id);
        return (
          folder && {
            folder,
            folders: before.folders.filter((f) => f.parentId === id),
            articles: articleRefs(before, id),
          }
        );
      },
      async (was) => {
        const now = story();
        if (!now) return "The world can’t be read.";
        return settled(
          executeStoryCommands(doing("restoreFolder"), restoreFolder(now, was)),
        );
      },
      `Deleted ${quoted(title)}.`,
      folderTab(id),
    );
  };

  /** What a deletion leaves behind and where, or null when it holds nothing. */
  const consequence = (
    kind: "book" | "chapter" | "folder",
    id: string,
  ): string | null => {
    const now = story();
    if (!now) return null;
    const held = (parts: readonly (readonly [number, string])[]) =>
      parts
        .filter(([n]) => n > 0)
        .map(([n, word]) => count(n, word))
        .join(" and ");
    const verb = (
      parts: readonly (readonly [number, string])[],
      one: string,
      many: string,
    ) => (parts.reduce((sum, [n]) => sum + n, 0) === 1 ? one : many);
    if (kind === "folder") {
      const folder = now.folders.find((f) => f.id === id);
      const parts = [
        [now.folders.filter((f) => f.parentId === id).length, "folder"],
        [articleRefs(now, id).length, "article"],
      ] as const;
      if (!held(parts)) return null;
      const to = folder?.parentId
        ? `into ${name({ kind: "folder", id: folder.parentId })}`
        : "to the top of World";
      return `Its ${held(parts)} ${verb(parts, "moves", "move")} up ${to}.`;
    }
    const scenes = now.scenes.filter(
      (s) => (kind === "book" ? s.bookId : s.chapterId) === id,
    ).length;
    const parts =
      kind === "book"
        ? ([
            [containersInOrder(now, "chapter", id).length, "chapter"],
            [scenes, "scene"],
          ] as const)
        : ([[scenes, "scene"]] as const);
    if (!held(parts)) return null;
    const bookId =
      kind === "chapter"
        ? now.chapters.find((c) => c.id === id)?.bookId
        : undefined;
    const record = (kind === "book" ? now.books : now.chapters).find(
      (c) => c.id === id,
    );
    const lost = [
      record?.synopsis.trim() && "synopsis",
      record?.notes.trim() && "notes",
    ].filter(Boolean);
    return `Its ${held(parts)} ${verb(parts, "stays", "stay")} in ${
      bookId ? name({ kind: "book", id: bookId }) : "the manuscript"
    }.${lost.length ? ` Its ${lost.join(" and ")} ${lost[0] === "synopsis" && lost.length === 1 ? "is" : "are"} deleted.` : ""}`;
  };

  const askToDelete = (kind: "book" | "chapter" | "folder", id: string) => {
    if (workspace.readOnly) return;
    const pending =
      kind === "folder"
        ? input.folders.pending(id)
        : input.manuscriptPages.pendingNames.get().has(containerTab(kind, id));
    if (pending) {
      fail(
        `Save or discard the unfinished fields of ${quoted(name({ kind, id }))} before deleting it.`,
      );
      return;
    }
    const confirm = () =>
      void (kind === "folder" ? removeFolder(id) : removeContainer(kind, id));
    const what = consequence(kind, id);
    if (what === null) confirm();
    else
      question.set({
        kind: "delete",
        noun: kind,
        name: name({ kind, id }),
        consequence: what,
        confirm,
      });
  };

  const moveToTrash = async (target: TrashIdentity, title: string) => {
    const result = await trash.remove(target, title);
    if (result.ok) return;
    if (result.problem.blockers.length > 0)
      question.set({
        kind: "blocked",
        target,
        name: title,
        problem: result.problem,
      });
    else fail(`${quoted(title)} was not moved. ${result.problem.message}`);
  };

  /** Saves a new name; resolves to why it was refused, or null. */
  const rename = async (
    target: ObjectTarget,
    text: string,
  ): Promise<string | null> => {
    if (workspace.readOnly) return "This tab is read-only.";
    const save = (command: StoryCommand) =>
      settled(executeStoryCommand(doing(command.type), command));
    switch (target.kind) {
      case "tree":
        return trees.rename(target.id, text);
      case "topic":
        await talk.rename(target.id, text);
        return null;
      case "draft": {
        const renamed = await workspace.commands.renameDocument(
          target.id,
          text,
        );
        return renamed.isErr() ? describeCommandError(renamed.error) : null;
      }
      case "book":
        return save({ type: "updateBook", id: target.id, title: text });
      case "chapter":
        return save({ type: "updateChapter", id: target.id, title: text });
      case "scene":
        return save({ type: "updateScene", id: target.id, title: text });
      case "folder":
        return save({ type: "renameFolder", id: target.id, name: text });
      case "article": {
        const { ref } = target;
        switch (ref.kind) {
          case "actor":
            return save({ type: "updateActor", id: ref.id, name: text });
          case "object":
            return save({ type: "updateObject", id: ref.id, name: text });
          case "entity":
            return save({ type: "updateEntity", id: ref.id, name: text });
          default:
            return "This can’t be renamed.";
        }
      }
    }
  };

  return {
    notice,
    question,
    renaming,
    renames: input.renames,
    said,
    name,

    rename,
    /** The same from the name's row, which a refusal must be shown on. */
    async saveName(target: ObjectTarget, text: string) {
      const key = objectKey(target);
      const refused = await rename(target, text);
      if (refused === null || renaming.get() === key) return refused;
      if (renaming.get() === null) {
        renaming.set(key);
        return refused;
      }
      fail(`Not renamed to ${quoted(text)}. ${refused}`);
      return null;
    },

    step: (unit: Unit, direction: Direction) =>
      change(
        (now) => step(now, unit, direction) ?? [],
        `Moved ${quoted(name(unit))} ${direction}.`,
      ),
    placeContainer: (
      unit: Unit & { kind: "book" | "chapter" },
      target: Unit | null,
      drop: Drop,
    ) =>
      change(
        (now) => placeContainer(now, unit, target, drop),
        `Moved ${quoted(name(unit))}.`,
      ),
    placeScene: (id: string, to: Parameters<typeof placeScene>[2]) =>
      change(
        (now) => placeScene(now, id, to),
        "home" in to
          ? `Moved ${quoted(name({ kind: "scene", id }))} to ${homeName(to.home)}.`
          : `Moved ${quoted(name({ kind: "scene", id }))}.`,
      ),
    /** Files a folder or article in a folder, or at the top for null. */
    file: (
      target:
        | { readonly kind: "folder"; readonly id: string }
        | { readonly kind: "article"; readonly ref: Ref },
      folderId: string | null,
    ) =>
      change(
        () => [
          target.kind === "folder"
            ? { type: "moveFolder", id: target.id, parentId: folderId }
            : { type: "fileArticle", ref: target.ref, folderId },
        ],
        `Moved ${quoted(name(target))} to ${
          folderId === null
            ? "the top of World"
            : name({ kind: "folder", id: folderId })
        }.`,
      ).then((saved) => {
        // A move shouldn't make the thing vanish into a folded folder.
        if (saved && folderId !== null)
          sidebar.unfoldTree([treeKey("folder", folderId)]);
        return saved;
      }),

    /**
     * Makes an untitled book or chapter. From the sidebar its row is named
     * where it stands; from a page, its own page opens.
     */
    async addContainer(
      kind: "book" | "chapter",
      where: { readonly bookId?: string; readonly after?: string } = {},
      inPane?: string,
    ) {
      const id = nanoid();
      const saved = await change((now) => {
        const bookId =
          kind === "book"
            ? undefined
            : (where.bookId ??
              (where.after === undefined
                ? lastBook(now)
                : now.chapters.find((c) => c.id === where.after)?.bookId));
        return addContainer(
          now,
          { kind, id },
          {
            ...(bookId === undefined ? {} : { bookId }),
            ...(where.after === undefined ? {} : { after: where.after }),
          },
        );
      });
      if (!saved) return;
      const key = `${kind}:${id}`;
      if (inPane === undefined && sidebar.shown()) {
        sidebar.reveal(key);
        renaming.set(key);
        return;
      }
      const tab = containerTab(kind, id);
      const paneId = inPane ?? workspace.tabs.get().activePaneId;
      if (!workspace.tabs.get().panes.some((p) => p.id === paneId)) return;
      workspace.commands.openSheet(tab, { paneId });
      workspace.commands.keepTab(tab, paneId);
    },

    /** A new folder, named the same way. */
    async addFolder(parentId: string | null, inPane?: string) {
      if (inPane !== undefined || !sidebar.shown())
        return input.folders.create(parentId, inPane);
      const id = nanoid(10);
      const saved = await change(() => [
        { type: "addFolder", id, name: untitled("folder"), parentId },
      ]);
      if (!saved) return;
      sidebar.reveal(`folder:${id}`);
      renaming.set(`folder:${id}`);
    },

    /**
     * A new scene opens in the focused pane. Its problem shows there too, so
     * the drawer gets out of the way of it.
     */
    async addScene(destination?: SceneDestination) {
      const made = await input.manuscript.createScene(destination);
      if (made.isErr() && sidebar.drawer.get()) sidebar.drawer.set(false);
    },

    async addTree() {
      const id = await trees.create();
      if (id === null) {
        fail("The story tree couldn’t be saved. Try again.");
        return;
      }
      workspace.commands.showTab(treeTab(id));
    },

    /** Deletes a heading or folder, or moves writing to Trash. */
    async remove(target: ObjectTarget) {
      if (workspace.readOnly) return;
      const title = name(target);
      switch (target.kind) {
        case "book":
        case "chapter":
        case "folder":
          askToDelete(target.kind, target.id);
          return;
        case "scene":
          return moveToTrash({ kind: "scene", id: target.id }, title);
        case "draft":
          return moveToTrash({ kind: "document", id: target.id }, title);
        case "article": {
          const { ref } = target;
          if (
            ref.kind === "actor" ||
            ref.kind === "object" ||
            ref.kind === "entity"
          )
            return moveToTrash({ kind: ref.kind, id: ref.id }, title);
          return;
        }
        case "tree": {
          const refused = await trees.remove(target.id);
          if (refused !== null)
            fail(`${quoted(title)} was not moved. ${refused}`);
          else
            notice.set({
              text: `Moved ${quoted(title)} to Trash.`,
              undo: () => trees.restore(target.id),
            });
          return;
        }
        // A discussion is resolved or archived, never removed.
        case "topic":
          return;
      }
    },

    async undo() {
      const shown = notice.get();
      if (!shown?.undo) return;
      const { undo, ...rest } = shown;
      notice.set(rest);
      const refused = await undo();
      if (refused !== null)
        notice.set({ ...shown, text: refused, error: true });
      else if (notice.get() === rest) notice.set(null);
    },
  };
}

export type Objects = ReturnType<typeof createObjects>;
