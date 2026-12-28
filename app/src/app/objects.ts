/**
 * What the writer can do to a thing from any of its menus, its row's keys
 * or a drag: make, rename, move, delete. The menus (object-menus.tsx) and
 * the sidebar's trees both act through here, one change at a time, each
 * worked out on the story as the change before it left it.
 */
import { okAsync, type ResultAsync } from "neverthrow";
import { nanoid } from "platejs";
import { recordedAs } from "~/storage/origin";
import { type Arrangement, MOVED_SINCE } from "~/story/arrangement";
import type { StoryCommand } from "~/story/commands";
import {
  containersInOrder,
  containerToRemove,
  type RemovedContainer,
} from "~/story/containers";
import {
  addContainer,
  type Direction,
  type Drop,
  lastBook,
  placeContainer,
  placeScene,
  step,
  type Unit,
} from "~/story/manuscript-moves";
import { formatRef } from "~/story/refs";
import {
  executeStoryCommand,
  executeStoryCommandIf,
  executeStoryCommands,
  restoreRemovedContainer,
  type SceneDestination,
  type StoryStoreError,
  transactStory,
} from "~/story/store";
import type { Ref, Story, StoryRule, WikiFolder } from "~/story/story";
import {
  activeStory,
  canonicalStory,
  inTrash,
  trashedDocuments,
} from "~/story/trash";
import { treeName } from "~/trees/path";
import { createStore } from "~/workspace/store";
import { closedSince, type TabPlace } from "~/workspace/tabs";
import type { Workspace } from "~/workspace/workspace";
import { articleRecord } from "./articles";
import type { Bible } from "./bible";
import { describeCommandError, describeRefusal } from "./environment";
import type { Folders } from "./folders";
import type { Manuscript } from "./manuscript";
import {
  BOOK_FIELDS,
  CONTAINER_FIELDS,
  containerValue,
  type ManuscriptPages,
} from "./manuscript-pages";
import type { Renames } from "./renames";
import { type SidebarStore, treeKey } from "./sidebar";
import type { AppTrees } from "./story-trees";
import { containerTab, folderTab, treeTab } from "./tab-routes";
import type { AppTalk } from "./talk";
import type { RemovalProblem, Trash, TrashIdentity } from "./trash";

export type ObjectTarget =
  | { readonly kind: "book" | "chapter" | "scene"; readonly id: string }
  | { readonly kind: "folder" | "tree"; readonly id: string }
  /** A conversation. It has no page: the co-author's sidebar shows it. */
  | { readonly kind: "topic"; readonly id: string }
  /** A document that is no scene's prose and no article's. */
  | { readonly kind: "draft"; readonly id: string }
  /** One of the world's rules, a row of the World rules page. */
  | { readonly kind: "rule"; readonly id: string }
  | { readonly kind: "article"; readonly ref: Ref };

/** What names a thing's row in the sidebar. */
export const objectKey = (target: ObjectTarget): string =>
  target.kind === "article"
    ? `${target.ref.kind}:${"id" in target.ref ? target.ref.id : ""}`
    : `${target.kind}:${target.id}`;

/** The thing a key names; null for a key of some other kind, as a world's. */
export function objectOfKey(key: string): ObjectTarget | null {
  const at = key.indexOf(":");
  const kind = key.slice(0, at);
  const id = key.slice(at + 1);
  switch (kind) {
    case "book":
    case "chapter":
    case "scene":
    case "folder":
    case "tree":
    case "topic":
    case "draft":
      return { kind, id };
    case "actor":
    case "object":
    case "entity":
      return { kind: "article", ref: { kind, id } };
    default:
      return null;
  }
}

export type RuleCommand = Extract<
  StoryCommand,
  { type: "addRule" | "updateRule" | "removeRule" }
>;

export interface ObjectNotice {
  readonly text: string;
  readonly error?: boolean;
}

/** Why an Undo didn't happen, and whether trying again could ever help. */
export interface Refusal {
  readonly text: string;
  readonly final: boolean;
}
/** A story command's refusal stands; the storage's may pass. */
const refusal = (error: StoryStoreError): Refusal => ({
  text: describe(error),
  final: "command" in error,
});
const passing = (text: string | null): Refusal | null =>
  text === null ? null : { text, final: false };

/** A change to what the world holds that can be taken back. */
export interface Undoable {
  readonly id: string;
  /** What it happened to, whose row gets focus once it is back. */
  readonly target: ObjectTarget;
  readonly text: string;
  /** Whether its toast stands, with its Undo. Only the latest one's does. */
  readonly shown: boolean;
  /** Changes nothing that is hard to find again, so its toast may leave. */
  readonly brief: boolean;
  /** Set while Undo runs. */
  readonly undoing: boolean;
  /** Why Undo was refused. */
  readonly problem: string | null;
  /** Whether it can never work. The keyboard's Undo goes past it. */
  readonly final: boolean;
  /** The tabs it closed, which open again with it. */
  readonly closed: readonly TabPlace[];
  /** For moves in the manuscript, which one toast sums up while it stands. */
  readonly moved?: { readonly from: Arrangement; readonly to: Arrangement };
  /** False once it was taken back some other way. */
  readonly still?: () => boolean;
  /** Puts it back; resolves to why it couldn't, or null. */
  readonly undo: () => Promise<Refusal | null>;
}
/** More than anyone takes back by hand, so a long session doesn't pile up. */
const KEPT_UNDOS = 50;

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

/** The row of something in Trash, or that was. */
const trashed = ({ kind, id }: TrashIdentity): ObjectTarget =>
  kind === "scene"
    ? { kind, id }
    : kind === "document"
      ? { kind: "draft", id }
      : { kind: "article", ref: { kind, id } };

const describe = (error: StoryStoreError) => describeRefusal(error);

const listed = (words: readonly string[]) =>
  words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
const quoted = (name: string) => `“${name}”`;
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export const untitled = (kind: "book" | "chapter" | "scene" | "folder") =>
  `Untitled ${kind}`;

/** Where names are kept, one kind of thing here and another there. */
type Named = { readonly story: Story | null } & Pick<
  ObjectsInput,
  "trees" | "talk" | "workspace"
>;

function namedIn(story: Story, target: ObjectTarget): string | null {
  const list =
    target.kind === "book"
      ? story.books
      : target.kind === "chapter"
        ? story.chapters
        : target.kind === "scene"
          ? story.scenes
          : null;
  if (list) return list.find((x) => x.id === objectId(target))?.title ?? null;
  if (target.kind === "folder")
    return story.folders.find((f) => f.id === target.id)?.name ?? null;
  if (target.kind === "rule") return ruleIn(story, target.id)?.name ?? null;
  if (target.kind !== "article") return null;
  const { ref } = target;
  return ref.kind === "actor" || ref.kind === "object" || ref.kind === "entity"
    ? (articleRecord(story, { kind: ref.kind, id: ref.id })?.name ?? null)
    : null;
}
const ruleIn = (story: Story, id: string) =>
  story.rules.find((rule) => rule.id === id);
const objectId = (target: ObjectTarget) =>
  target.kind === "article" ? target.ref.id : target.id;

/** The name as it is stored, "" for none; null when the thing isn't there. */
export function storedName(
  target: ObjectTarget,
  { story, trees, talk, workspace }: Named,
): string | null {
  switch (target.kind) {
    case "tree": {
      const state = trees.state.get();
      const tree =
        state.kind === "ready"
          ? state.trees.trees.find((t) => t.id === target.id && !t.removed)
          : undefined;
      return tree ? (tree.title ?? "") : null;
    }
    case "topic":
      return talk.topics.get().find((t) => t.id === target.id)?.title ?? null;
    case "draft":
      return story && trashedDocuments(story).has(target.id)
        ? null
        : (workspace.documents.get().find((d) => d.id === target.id)?.title ??
            null);
    default:
      return story && namedIn(story, target);
  }
}

/** What the writer calls a thing, as its row shows it. */
export function objectName(
  target: ObjectTarget,
  { story, trees, talk, workspace }: Named,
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
    case "rule":
      return (
        (story && ruleIn(story, target.id)?.name.trim()) || "Untitled rule"
      );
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
        talk.topics.get().find((t) => t.id === target.id)?.title ??
        "Conversation"
      );
    case "draft":
      return (
        workspace.documents.get().find((d) => d.id === target.id)?.title ||
        "Untitled"
      );
  }
}

type Filed =
  | { readonly kind: "folder"; readonly id: string }
  | { readonly kind: "article"; readonly ref: Ref };
/** `order` is a folder's place among its new siblings, or else the last. */
const filing = (
  target: Filed,
  folderId: string | null,
  order?: number,
): StoryCommand =>
  target.kind === "folder"
    ? {
        type: "moveFolder",
        id: target.id,
        parentId: folderId,
        ...(order === undefined ? {} : { order }),
      }
    : { type: "fileArticle", ref: target.ref, folderId };
/** The folder it is in, null at the top; undefined when it isn't there. */
function filedIn(
  story: Story | null,
  target: Filed,
): string | null | undefined {
  if (!story) return undefined;
  if (target.kind === "folder")
    return story.folders.find((f) => f.id === target.id)?.parentId;
  const { ref } = target;
  const record =
    ref.kind === "actor" || ref.kind === "object" || ref.kind === "entity"
      ? articleRecord(story, { kind: ref.kind, id: ref.id })
      : undefined;
  return record && (record.folderId ?? null);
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

/**
 * Brings back a removed folder and refiles what stood in it, articles in
 * Trash included, but only what nobody has filed elsewhere since.
 */
function restoreFolder(
  story: Story,
  { folder, folders, articles }: RemovedFolder,
): Story {
  if (story.folders.some((f) => f.id === folder.id)) return story;
  const parentId = story.folders.some((f) => f.id === folder.parentId)
    ? folder.parentId
    : null;
  const inside = new Map(folders.map((f) => [f.id, f.order]));
  const held = new Set(articles.map(formatRef));
  const refile =
    (kind: "actor" | "object" | "entity") =>
    <T extends { id: string; folderId?: string }>(record: T): T =>
      held.has(formatRef({ kind, id: record.id })) &&
      (record.folderId ?? null) === folder.parentId
        ? { ...record, folderId: folder.id }
        : record;
  return {
    ...story,
    folders: [
      ...story.folders.map((f) => {
        const order = inside.get(f.id);
        return order === undefined || f.parentId !== folder.parentId
          ? f
          : { ...f, parentId: folder.id, order };
      }),
      { ...folder, parentId },
    ],
    actors: story.actors.map(refile("actor")),
    objects: story.objects.map(refile("object")),
    entities: story.entities.map(refile("entity")),
  };
}

/** Every move rearranges the manuscript; the change log says what moved. */
const MOVE_LABELS = {
  book: "moveBook",
  chapter: "moveChapter",
  scene: "moveScene",
} as const satisfies Record<Unit["kind"], StoryCommand["type"]>;

const RULE_GONE = "The rule is no longer here.";
const RULE_CHANGED = "The rule was changed again since.";

const ruleParts = ({
  name,
  description,
  code,
  enabled,
  tags = [],
}: StoryRule) => ({
  name,
  description,
  code,
  enabled,
  tags,
});
type RuleParts = Partial<ReturnType<typeof ruleParts>>;
/** Those of `from` that differ between the two others. */
const changedParts = (
  was: StoryRule,
  made: StoryRule,
  from: StoryRule = was,
): RuleParts => {
  const [a, b, parts] = [ruleParts(was), ruleParts(made), ruleParts(from)];
  return Object.fromEntries(
    Object.entries(parts).filter(
      ([key]) =>
        JSON.stringify(Reflect.get(a, key)) !==
        JSON.stringify(Reflect.get(b, key)),
    ),
  );
};
const sameParts = (a: RuleParts, b: RuleParts) =>
  JSON.stringify(a) === JSON.stringify(b);
const sameRule = (a: StoryRule, b: StoryRule) =>
  sameParts(ruleParts(a), ruleParts(b));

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
  /** What can be taken back, the latest last. Nothing else replaces it. */
  const undos = createStore<readonly Undoable[]>([]);
  /** Those whose change has been read back, so that its end can be told. */
  const seen = new Set<string>();
  /** A new one takes over the toast from the one before it. */
  const canUndo = (
    entry: Pick<Undoable, "target" | "text" | "undo"> &
      Partial<Pick<Undoable, "id" | "brief" | "closed" | "still" | "moved">>,
  ) => {
    const id = entry.id ?? nanoid();
    undos.set([
      ...undos
        .get()
        .filter((u) => u.id !== id)
        .slice(1 - KEPT_UNDOS)
        .filter((u) => !u.final)
        .map((u) => (u.shown ? { ...u, shown: false } : u)),
      {
        brief: false,
        closed: [],
        ...entry,
        id,
        shown: true,
        undoing: false,
        problem: null,
        final: false,
      },
    ]);
    settleUndos();
  };
  const editUndo = (id: string, change: Partial<Undoable>) =>
    undos.set(undos.get().map((u) => (u.id === id ? { ...u, ...change } : u)));
  /**
   * Drops what was taken back elsewhere, as from Trash or another tab. The
   * bible is read in turn with its writes, so a new reading always tells.
   */
  const settleUndos = (read = false) => {
    const gone = undos.get().filter((u) => {
      if (!u.still || u.undoing) return false;
      if (!u.still()) return read || seen.has(u.id);
      seen.add(u.id);
      return false;
    });
    if (gone.length === 0) return;
    undos.set(undos.get().filter((u) => !gone.includes(u)));
    // Behind what the writer is reading: they are busy somewhere else.
    for (const { closed } of gone)
      workspace.commands.restoreTabs(closed, { background: true });
  };
  /** The thing an action or its Undo left somewhere, to put focus on. */
  const landed = createStore<ObjectTarget | null>(null);
  const stored = (target: ObjectTarget) =>
    storedName(target, { story: story(), trees, talk, workspace });
  /** Whether what a name is for has gone; false while that can't be told. */
  const gone = (target: ObjectTarget) =>
    target.kind !== "topic" &&
    (target.kind === "tree"
      ? trees.state.get().kind === "ready"
      : story() !== null) &&
    stored(target) === null;
  // What was being named can go elsewhere, as when the agent removes it. Its
  // field goes with its row, so nothing may wait for it; the words are said
  // once more, where they can still be read.
  const letGo = () => {
    for (const { key, to, rename } of input.renames.pending()) {
      const target = objectOfKey(key);
      const { from, saving } = rename.state.get();
      if (!target || saving || !gone(target)) continue;
      rename.discard();
      if (to.trim() !== "" && to.trim() !== from)
        notice.set({
          text: `${from ? quoted(from) : "What you were naming"} is no longer here, so its new name ${quoted(to.trim())} was not saved.`,
          error: true,
        });
    }
    const open = renaming.get();
    const target = open === null ? null : objectOfKey(open);
    if (open !== null && target && gone(target) && !input.renames.saving(open))
      renaming.set(null);
  };
  bible.state.subscribe(letGo);
  trees.state.subscribe(letGo);
  workspace.documents.subscribe(letGo);
  // One refused after its thing had gone, too.
  input.renames.changed.subscribe(letGo);
  bible.state.subscribe(() => settleUndos(true));
  trees.state.subscribe(() => settleUndos());
  /** What no toast says: a screen reader can't see that something is back. */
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

  let lastUndo: Promise<boolean> | null = null;
  /**
   * Undoes one at a time, the latest first. Each picks its change once the
   * one before is done; when that one failed they stop, because what they
   * would take back lies under it.
   */
  const undoInTurn = async (undo: () => Promise<boolean>): Promise<void> => {
    const before = lastUndo;
    const run = (async () => {
      if (before && !(await before)) return false;
      return undo();
    })();
    lastUndo = run;
    await run.finally(() => {
      if (lastUndo === run) lastUndo = null;
    });
  };

  /** The storage, for a write the change log records as the writer's. */
  const doing = (label: string) =>
    recordedAs(bible.storage, { who: "writer", label });

  /** Applies what `plan` makes of the story now. True when it was saved. */
  const change = (
    plan: (story: Story) => readonly StoryCommand[] | null,
    done: (commands: readonly StoryCommand[]) => void = () => {},
    /** What the change log calls it, when the command says too little. */
    label?: string,
  ): Promise<boolean> =>
    inTurn(async () => {
      if (workspace.readOnly) return fail("This tab is read-only.");
      const now = story();
      const commands = now && plan(now);
      if (!commands) return fail("That can’t go there.");
      const [first] = commands;
      if (!first) return true;
      const saved = await bible.edits.track(
        executeStoryCommands(doing(label ?? first.type), commands),
      );
      if (saved.isErr()) return fail(`Not saved. ${describe(saved.error)}`);
      await bible.refresh();
      done(commands);
      return true;
    });

  /** The heading a thing stands under; null outside every one. */
  const headingOf = (
    { scenes, chapters }: Arrangement,
    unit: Unit,
  ): Unit | null => {
    const scene =
      unit.kind === "scene" ? scenes.find((s) => s.id === unit.id) : undefined;
    if (scene?.chapterId) return { kind: "chapter", id: scene.chapterId };
    const bookId =
      scene?.bookId ??
      (unit.kind === "chapter"
        ? chapters.find((c) => c.id === unit.id)?.bookId
        : null);
    return bookId ? { kind: "book", id: bookId } : null;
  };

  /**
   * Moves something in the manuscript. Moving the same thing on while its
   * toast still stands is one move from where it began, and one Undo.
   */
  const arrange = (
    unit: Unit,
    plan: (story: Story) => readonly StoryCommand[] | null,
    direction?: Direction,
  ) =>
    change(
      plan,
      ([command]) => {
        if (command?.type !== "arrangeManuscript") return;
        const last = undos.get().at(-1);
        const same = (a: Arrangement, b: Arrangement) =>
          JSON.stringify(a) === JSON.stringify(b);
        const goesOn =
          last?.moved &&
          last.shown &&
          !last.undoing &&
          objectKey(last.target) === objectKey(unit) &&
          same(last.moved.to, command.from);
        const from = goesOn && last.moved ? last.moved.from : command.from;
        const { to } = command;
        landed.set({ ...unit });
        if (goesOn && same(from, to)) {
          undos.set(undos.get().filter((u) => u !== last));
          said.set(`${quoted(name(unit))} is back where it was.`);
          return;
        }
        const heading = headingOf(to, unit);
        const left = headingOf(from, unit);
        const where =
          heading?.id === left?.id
            ? direction
              ? ` ${direction}`
              : ""
            : heading
              ? ` to ${name(heading)}`
              : left
                ? ` out of ${name(left)}`
                : "";
        canUndo({
          ...(goesOn ? { id: last.id } : {}),
          target: unit,
          text: `Moved ${quoted(name(unit))}${where}.`,
          brief: true,
          moved: { from, to },
          undo: () =>
            inTurn(() =>
              settled(
                executeStoryCommand(doing(MOVE_LABELS[unit.kind]), {
                  type: "arrangeManuscript",
                  from: to,
                  to: from,
                }),
              ),
            ).then((refused) =>
              refused?.text === MOVED_SINCE
                ? { text: "The manuscript has changed since.", final: true }
                : refused,
            ),
        });
      },
      MOVE_LABELS[unit.kind],
    );

  /** Closes a removed thing's page. */
  const closePage = async (tab: string) => {
    if (workspace.tabs.get().open.includes(tab))
      await workspace.commands.closeTab(tab);
  };

  const removeWith = <T>(
    command: StoryCommand,
    remember: (before: Story) => T | undefined,
    undo: (was: T) => Promise<Refusal | null>,
    text: string,
    target: ObjectTarget & { kind: "book" | "chapter" | "folder" },
  ) =>
    inTurn(async () => {
      const tab =
        target.kind === "folder"
          ? folderTab(target.id)
          : containerTab(target.kind, target.id);
      const removed = await bible.edits.track(
        executeStoryCommand(doing(command.type), command),
      );
      if (removed.isErr())
        return fail(`Not deleted. ${describe(removed.error)}`);
      const was = remember(removed.value.before);
      const tabs = workspace.tabs.get();
      await closePage(tab);
      const closed = closedSince(tabs, workspace.tabs.get(), [tab]);
      await bible.refresh();
      if (was === undefined) notice.set({ text });
      else
        canUndo({
          target,
          text,
          closed,
          still: () => gone(target) || story() === null,
          undo: () => inTurn(() => undo(was)),
        });
      return true;
    });

  const settled = async (
    work: ResultAsync<unknown, StoryStoreError>,
  ): Promise<Refusal | null> => {
    const result = await bible.edits.track(work);
    if (result.isErr()) return refusal(result.error);
    await bible.refresh();
    return null;
  };

  /** The words on a rule's toast. */
  const ruleSaid = (command: RuleCommand, was: StoryRule): string => {
    const called = quoted(was.name.trim() || "Untitled rule");
    if (command.type !== "updateRule")
      return command.type === "addRule"
        ? `Added ${called}.`
        : `Removed ${called}.`;
    if (command.name !== undefined)
      return `Renamed ${called} to ${quoted(command.name)}.`;
    if (command.enabled !== undefined)
      return `Turned ${called} ${command.enabled ? "on" : "off"}.`;
    return `Changed the ${command.code === undefined ? "description" : "code"} of ${called}.`;
  };
  /**
   * Adds, changes or removes a rule, and offers the command that takes it
   * back, for as long as the rule is what this made of it.
   */
  const changeRule = (command: RuleCommand): Promise<string | null> =>
    inTurn(async () => {
      if (workspace.readOnly) return "This tab is read-only.";
      const { id } = command;
      const done = await bible.edits.track(
        executeStoryCommand(doing(command.type), command),
      );
      if (done.isErr()) return describe(done.error);
      await bible.refresh();
      const was = ruleIn(done.value.before, id);
      const made = ruleIn(done.value.story, id);
      const known = made ?? was;
      if (!known || (was && made && sameRule(was, made))) return null;
      const back: RuleCommand = !was
        ? { type: "removeRule", id }
        : !made
          ? { ...ruleParts(was), type: "addRule", id }
          : { ...changedParts(was, made), type: "updateRule", id };
      canUndo({
        target: { kind: "rule", id },
        text: ruleSaid(command, was ?? known),
        // Nothing else brings back a rule that is gone.
        brief: made !== undefined,
        ...(was && made
          ? {}
          : { still: () => gone({ kind: "rule", id }) === !made }),
        undo: async () => {
          const refused = await inTurn(() =>
            settled(
              executeStoryCommandIf(doing(back.type), back, (before) => {
                const now = ruleIn(before, id);
                if (!made) return null;
                if (!now) return RULE_GONE;
                return was
                  ? sameParts(
                      changedParts(was, made, now),
                      changedParts(was, made, made),
                    )
                    ? null
                    : RULE_CHANGED
                  : sameRule(now, made)
                    ? null
                    : RULE_CHANGED;
              }),
            ),
          );
          return refused && [RULE_GONE, RULE_CHANGED].includes(refused.text)
            ? { ...refused, final: true }
            : refused;
        },
      });
      return null;
    });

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
        if (result.isErr()) return refusal(result.error);
        await bible.refresh();
        if (!result.value.whole)
          notice.set({
            text: `${quoted(title)} is back, but empty: its scenes have moved since.`,
          });
        return null;
      },
      `Deleted ${quoted(title)}.`,
      { kind, id },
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
      (was) =>
        settled(
          transactStory<null, StoryStoreError>(doing("restoreFolder"), (now) =>
            okAsync({
              story: restoreFolder(now, was),
              alongside: [],
              value: null,
            }),
          ),
        ),
      `Deleted ${quoted(title)}.`,
      { kind: "folder", id },
    );
  };

  /** What is written on a book, chapter or folder itself, by its labels. */
  const written = (
    now: Story,
    kind: "book" | "chapter" | "folder",
    id: string,
  ): string[] => {
    if (kind === "folder")
      return now.folders.find((f) => f.id === id)?.description?.trim()
        ? ["description"]
        : [];
    const record = (kind === "book" ? now.books : now.chapters).find(
      (c) => c.id === id,
    );
    if (!record) return [];
    return [...CONTAINER_FIELDS, ...(kind === "book" ? BOOK_FIELDS : [])]
      .filter(
        ([key]) => key !== "title" && containerValue(record, key).trim() !== "",
      )
      .map(([, label]) => label.toLowerCase());
  };

  /**
   * What a deletion leaves behind and where, and what is written on the thing
   * itself and goes with it. Null when it holds nothing and says nothing.
   */
  const consequence = (
    kind: "book" | "chapter" | "folder",
    id: string,
  ): string | null => {
    const now = story();
    if (!now) return null;
    const scenes = now.scenes.filter(
      (s) => (kind === "book" ? s.bookId : s.chapterId) === id,
    ).length;
    const parts: readonly (readonly [number, string])[] =
      kind === "folder"
        ? [
            [now.folders.filter((f) => f.parentId === id).length, "folder"],
            [articleRefs(now, id).length, "article"],
          ]
        : kind === "book"
          ? [
              [containersInOrder(now, "chapter", id).length, "chapter"],
              [scenes, "scene"],
            ]
          : [[scenes, "scene"]];
    const total = parts.reduce((sum, [n]) => sum + n, 0);
    const held = parts
      .filter(([n]) => n > 0)
      .map(([n, word]) => count(n, word))
      .join(" and ");
    const parent =
      kind === "folder"
        ? now.folders.find((f) => f.id === id)?.parentId
        : kind === "chapter"
          ? now.chapters.find((c) => c.id === id)?.bookId
          : undefined;
    const to =
      kind === "folder"
        ? parent
          ? `into ${name({ kind: "folder", id: parent })}`
          : "to the top of World"
        : parent
          ? name({ kind: "book", id: parent })
          : "the manuscript";
    const lost = written(now, kind, id);
    const one = lost.length === 1 && lost[0] !== "notes";
    const said = [
      ...(total === 0
        ? []
        : kind === "folder"
          ? [`Its ${held} ${total === 1 ? "moves" : "move"} up ${to}.`]
          : [`Its ${held} ${total === 1 ? "stays" : "stay"} in ${to}.`]),
      ...(lost.length === 0
        ? []
        : [`Its ${listed(lost)} ${one ? "is" : "are"} deleted.`]),
    ];
    return said.length === 0 ? null : said.join(" ");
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

  // However the writer moved it there, from a menu or the question over it.
  trash.removed.subscribe(() => {
    const removed = trash.removed.get();
    if (!removed) return;
    const { target, closed } = removed;
    canUndo({
      target: trashed(target),
      text: `Moved ${quoted(removed.name)} to Trash.`,
      closed,
      still: () => {
        const now = story();
        return now === null || inTrash(canonicalStory(now), target);
      },
      // In turn, or the save of the Undo before it would have it refused.
      undo: () =>
        inTurn(async () => {
          const back = await trash.restore(target);
          return passing(back.ok ? null : back.message);
        }),
    });
  });

  /** The command that names a record of the bible; null for other things. */
  const nameCommand = (
    target: ObjectTarget,
    text: string,
  ): StoryCommand | null => {
    switch (target.kind) {
      case "book":
        return { type: "updateBook", id: target.id, title: text };
      case "chapter":
        return { type: "updateChapter", id: target.id, title: text };
      case "scene":
        return { type: "updateScene", id: target.id, title: text };
      case "folder":
        return { type: "renameFolder", id: target.id, name: text };
      case "article": {
        const { ref } = target;
        switch (ref.kind) {
          case "actor":
            return { type: "updateActor", id: ref.id, name: text };
          case "object":
            return { type: "updateObject", id: ref.id, name: text };
          case "entity":
            return { type: "updateEntity", id: ref.id, name: text };
          default:
            return null;
        }
      }
      default:
        return null;
    }
  };

  /**
   * Saves a new name; resolves to why it was refused, or null. With `over`,
   * the name it was typed over, one stored by someone else since is not
   * replaced: `onChanged` is told that one, and the writer chooses.
   */
  const rename = async (
    target: ObjectTarget,
    text: string,
    over: string | null = null,
    onChanged: (now: string) => void = () => {},
  ): Promise<string | null> => {
    if (workspace.readOnly) return "This tab is read-only.";
    const changed = (now: string | null): string | null => {
      if (over === null || now === null || now === over || now === text)
        return null;
      onChanged(now);
      return `This was renamed to ${now ? quoted(now) : "nothing"} since you began. Press Enter to name it ${quoted(text)}, or Escape to keep ${now ? quoted(now) : "it unnamed"}.`;
    };
    const command = nameCommand(target, text);
    if (command) {
      const refused = await settled(
        executeStoryCommandIf(doing(command.type), command, (before) =>
          changed(namedIn(before, target)),
        ),
      );
      // The new name elsewhere is shown beside the one typed.
      if (refused !== null) await bible.refresh();
      return refused?.text ?? null;
    }
    const elsewhere = changed(stored(target));
    if (elsewhere !== null) return elsewhere;
    switch (target.kind) {
      case "tree": {
        const refused = await trees.rename(
          target.id,
          text,
          // An unnamed tree keeps no title or an empty one; the store knows.
          over || undefined,
        );
        return refused === null ? null : (changed(stored(target)) ?? refused);
      }
      case "topic":
        return talk.rename(target.id, text);
      case "draft": {
        const renamed = await workspace.commands.renameDocument(
          target.id,
          text,
        );
        return renamed.isErr() ? describeCommandError(renamed.error) : null;
      }
      default:
        return "This can’t be renamed.";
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
    changeRule,
    /**
     * The same from a field over the name, which a refusal must be shown on:
     * the sidebar's, or one that says whether it is still `shown`. Without
     * one the words stay in their draft, listed on Home, and a toast says so.
     */
    async saveName(
      target: ObjectTarget,
      text: string,
      shown?: () => boolean,
    ): Promise<string | null> {
      const key = objectKey(target);
      const draft = input.renames.of(key);
      const refused = await rename(
        target,
        text,
        draft.state.get().from,
        draft.saw,
      );
      // Its field shows only in the half of the sidebar its row is in.
      if (
        refused === null ||
        (shown ? shown() : renaming.get() === key && sidebar.holds(key))
      )
        return refused;
      if (
        renaming.get() === null &&
        target.kind !== "topic" &&
        sidebar.shown() &&
        sidebar.holds(key)
      ) {
        renaming.set(key);
        return refused;
      }
      fail(
        `Not renamed to ${quoted(text)}. ${refused} The name is kept on Home, under Unfinished.`,
      );
      return refused;
    },
    undos,
    landed,

    step: (unit: Unit, direction: Direction) =>
      arrange(unit, (now) => step(now, unit, direction) ?? [], direction),
    placeContainer: (
      unit: Unit & { kind: "book" | "chapter" },
      target: Unit | null,
      drop: Drop,
    ) => arrange(unit, (now) => placeContainer(now, unit, target, drop)),
    placeScene: (id: string, to: Parameters<typeof placeScene>[2]) =>
      arrange({ kind: "scene", id }, (now) => placeScene(now, id, to)),
    /** Files a folder or article in a folder, or at the top for null. */
    file: (target: Filed, folderId: string | null) => {
      // Read in turn: another move of the same thing may still be saving.
      let was: string | null | undefined;
      let order: number | undefined;
      return change((now) => {
        was = filedIn(now, target);
        if (target.kind === "folder")
          order = now.folders.find((f) => f.id === target.id)?.order;
        return [filing(target, folderId)];
      }).then((saved) => {
        const from = was;
        if (saved && from !== undefined) {
          landed.set({ ...target });
          canUndo({
            target,
            text: `Moved ${quoted(name(target))} to ${
              folderId === null
                ? "the top of World"
                : name({ kind: "folder", id: folderId })
            }.`,
            brief: true,
            undo: () =>
              inTurn(async () => {
                const now = filedIn(story(), target);
                if (now !== folderId)
                  return {
                    text:
                      now === undefined
                        ? "It is no longer here."
                        : "It was moved somewhere else since.",
                    final: true,
                  };
                const back = filing(target, from, order);
                return settled(executeStoryCommand(doing(back.type), back));
              }),
          });
        }
        // A move shouldn't make the thing vanish into a folded folder.
        if (saved && folderId !== null)
          sidebar.unfoldTree([treeKey("folder", folderId)]);
        return saved;
      });
    },

    /**
     * Makes an untitled book or chapter. From the sidebar its row is named
     * where it stands; from a page, its own page opens.
     */
    async addContainer(
      kind: "book" | "chapter",
      where: { readonly bookId?: string; readonly after?: string } = {},
      onPage = false,
    ) {
      const origin = workspace.tabs.get().active;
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
      if (!onPage && sidebar.shown()) {
        sidebar.reveal(key);
        renaming.set(key);
        return;
      }
      const tab = containerTab(kind, id);
      // A writer who has gone on to another page stays there.
      const background = workspace.tabs.get().active !== origin;
      workspace.commands.showTab(tab, { background });
      workspace.commands.keepTab(tab);
    },

    /** A new folder, named the same way. */
    async addFolder(parentId: string | null, onPage = false) {
      if (onPage || !sidebar.shown()) return input.folders.create(parentId);
      const id = nanoid(10);
      const saved = await change(() => [
        { type: "addFolder", id, name: untitled("folder"), parentId },
      ]);
      if (!saved) return;
      sidebar.reveal(`folder:${id}`);
      renaming.set(`folder:${id}`);
    },

    /**
     * A new scene opens on the page. Its problem shows there too, so
     * the drawer gets out of the way of it.
     */
    async addScene(destination?: SceneDestination) {
      const made = await input.manuscript.createScene(destination);
      if (made.isErr() && sidebar.drawer.get()) sidebar.drawer.set(false);
    },

    /** Any recorded change that says itself how it is taken back. */
    changed(
      entry: Pick<Undoable, "id" | "target" | "text"> & {
        readonly still: () => boolean;
        /** Resolves to why it couldn't, or null. */
        readonly undo: () => Promise<string | null>;
      },
    ) {
      canUndo({
        ...entry,
        brief: true,
        undo: () => inTurn(async () => passing(await entry.undo())),
      });
    },

    /**
     * A scene written from the end of `after` can be taken back, even while
     * its text is still arriving, and the writer is back where they were.
     */
    sceneAdded(
      id: string,
      title: string,
      after: string,
      stop: () => Promise<void>,
    ) {
      canUndo({
        target: { kind: "scene", id },
        text: `Added ${quoted(title)}.`,
        brief: true,
        undo: () =>
          inTurn(async () => {
            await stop();
            const shown = workspace.tabs.get().active === id;
            const gone = await trash.remove({ kind: "scene", id }, title);
            if (!gone.ok) return passing(gone.problem.message);
            if (shown) workspace.commands.showTab(after);
            return null;
          }),
      });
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
      const typed = input.renames.peek(objectKey(target))?.state.get().to;
      if (typed != null && typed.trim() !== "" && typed.trim() !== title) {
        fail(
          `Save or discard the new name ${quoted(typed.trim())} of ${quoted(title)} first.`,
        );
        return;
      }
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
            canUndo({
              target,
              text: `Moved ${quoted(title)} to Trash.`,
              undo: () =>
                inTurn(async () => passing(await trees.restore(target.id))),
              still: () => gone(target),
            });
          return;
        }
        // A discussion is resolved or archived, never removed, and a rule
        // goes from its own page (`rule-edits.ts`).
        case "topic":
        case "rule":
          return;
      }
    },

    /** Takes back one change, or the latest that can still be. */
    undo: (id?: string) =>
      undoInTurn(async () => {
        settleUndos();
        const taken =
          id === undefined
            ? undos
                .get()
                .filter((u) => !u.final)
                .at(-1)
            : undos.get().find((u) => u.id === id);
        if (!taken) return true;
        editUndo(taken.id, { undoing: true, problem: null });
        const problem = await taken.undo();
        if (problem === null) {
          undos.set(undos.get().filter((u) => u.id !== taken.id));
          workspace.commands.restoreTabs(taken.closed);
          said.set(`Undone: ${taken.text}`);
          landed.set({ ...taken.target });
          return true;
        }
        // It may be the only way back to what it holds, so it stays, in
        // sight, and says why. One put away that can never work goes.
        const stands = undos.get().some((u) => u.id === taken.id && u.shown);
        if (problem.final && !stands) {
          undos.set(undos.get().filter((u) => u.id !== taken.id));
          fail(`Not undone. ${problem.text}`);
          return false;
        }
        undos.set(
          undos.get().map((u) =>
            u.id === taken.id
              ? {
                  ...u,
                  shown: true,
                  undoing: false,
                  problem: problem.text,
                  final: problem.final,
                }
              : u.shown
                ? { ...u, shown: false }
                : u,
          ),
        );
        return false;
      }),
    /** Puts its toast away. The keyboard's Undo still reaches it. */
    dismissUndo: (id: string) =>
      undos.set(
        undos
          .get()
          .filter((u) => u.id !== id || !u.final)
          .map((u) => (u.id === id ? { ...u, shown: false } : u)),
      ),
  };
}

export type Objects = ReturnType<typeof createObjects>;
