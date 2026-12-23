/**
 * Story trees as the app uses them (docs/rebuild/story-trees.md): the trees
 * of this world, where the writer is in each, what they are typing, and the
 * nodes being written. Nothing here knows how the page is arranged.
 *
 * Asking for a node saves the direction first, as a node with no text, and
 * then sends. So a failure, a Stop or a reload can lose what the model was
 * saying but never what the writer asked. Text is saved while it arrives.
 */

import { err, ok, type Result } from "neverthrow";
import { llmReason } from "~/generate/describe";
import { labelOf, type ProfileStore } from "~/generate/profile";
import { send } from "~/llm/client";
import type { BackendProfile, Fetch } from "~/llm/types";
import { type ChangeOrigin, newChangeId } from "~/storage/change-log";
import { recordedAs } from "~/storage/origin";
import type { StorageAdapter } from "~/storage/types";
import {
  branchSizes,
  GO_ON,
  newestNode,
  nextTo,
  nodeCount,
  nodeName,
  pathTo,
  snippet,
  treeName,
} from "~/trees/path";
import { branchOf, type StoryTree, type StoryTrees } from "~/trees/records";
import {
  buildTreeRequest,
  DEFAULT_TREE_PROMPT,
  readTreeRequest,
  type StoredTreeRequest,
  storeTreeRequest,
  type TreeRequest,
  treeRequestId,
} from "~/trees/request";
import {
  loadTrees,
  type NodeWriting,
  newTreeId,
  type RecordWriting,
  runTreeCommand,
  type TreeCommand,
  type TreeStoreError,
} from "~/trees/store";
import { createStore, type Store, type WritableStore } from "~/workspace/store";
import type { KeyValueStore } from "~/workspace/tabs";
import { describeStorageError } from "./environment";
import { createPendingEdits } from "./pending-edits";

export type TreesState =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly trees: StoryTrees }
  | { readonly kind: "error"; readonly message: string };

/** What the writer is typing to go on from where they are. */
export interface TreeDraft {
  readonly text: string;
  /** It is the piece itself, and not what the model is asked for. */
  readonly own: boolean;
}

/** A node the model is writing, or was. A finished one has none. */
export interface NodeRun {
  readonly tree: string;
  readonly state:
    | "writing"
    /** It ended badly; what arrived is saved. */
    | "failed"
    /** `text` arrived and couldn't be saved: only this tab has it. */
    | "unsaved";
  readonly text: string;
  readonly problem: string | null;
  /** Its request is stored, so it can be read. */
  readonly requested: boolean;
}

/** A node being edited by hand. */
export interface NodeEdit extends NodeWriting {
  readonly tree: string;
  /** The writing it started from. */
  readonly from: NodeWriting;
  readonly saving: boolean;
  readonly problem: string | null;
}

/** A direction about to be asked for again, beside the node it wrote. */
export interface AskAgain {
  readonly tree: string;
  /** The node's own direction, which it starts as. */
  readonly from: string;
  readonly direction: string;
}

export interface TreeNotice {
  readonly kind: "error" | "info";
  readonly text: string;
  /** The writer needs to choose a model first. */
  readonly settings?: boolean;
  /** What it tells of is the last change, which Undo takes back. */
  readonly undo?: boolean;
}

/** A change the writer can take back until they close the tab. */
interface Undoable {
  /** What Undo would do, as its button's label. */
  readonly label: string;
  /** The first node of the branch it deleted, if that is what it did. */
  readonly pruned?: string;
  /** The node whose text it puts back, if that is what it does. */
  readonly edited?: string;
  readonly run: () => Promise<Result<unknown, TreeStoreError>>;
  /** Where the writer was; none for a change to the tree itself. */
  readonly place?: string | null;
}

/** Errors that trying the same undo again can't get past. */
const PASSED: readonly TreeStoreError["kind"][] = [
  "stale_edit",
  "node_not_found",
  "tree_not_found",
  "missing_parent",
  "branch_pruned",
  "tree_removed",
];

const EDIT_UNSAVED: TreeNotice = {
  kind: "info",
  text: "Your edit isn't saved yet. Save it again first.",
};

export const EMPTY_DRAFT: TreeDraft = { text: "", own: false };

export interface AppTrees {
  readonly readOnly: boolean;
  readonly state: Store<TreesState>;
  refresh(): Promise<void>;

  /** Where the writer chose to be in each tree; null is before any node. */
  readonly places: Store<ReadonlyMap<string, string | null>>;
  /** The node the writer is at: the one they chose, or else the newest. */
  placeIn(tree: StoryTree): string | null;
  /** Goes to a node, opening any fold above it. */
  go(tree: string, node: string | null): void;
  /** The nodes in each tree whose branches are folded away in its map. */
  readonly folds: Store<ReadonlyMap<string, readonly string[]>>;
  fold(tree: string, node: string, folded: boolean): void;

  /** Makes an empty tree and answers its ID, or null when it can't be saved. */
  create(): Promise<string | null>;
  /** These answer null once done, or why not. */
  /** `over` is the title the writer saw; another one now is refused. */
  rename(
    tree: string,
    title: string,
    over?: string | null,
  ): Promise<string | null>;
  remove(tree: string): Promise<string | null>;
  restore(tree: string): Promise<string | null>;
  /** Names a node; empty goes back to the name it has by itself. */
  label(tree: string, node: string, label: string): Promise<string | null>;
  /**
   * Hides a node and everything below it, and offers to undo it. A writer who
   * was inside goes to the branch beside it, or else to the node above.
   * Answers whether it did; the tree's notice says why not.
   */
  prune(tree: string, node: string): Promise<boolean>;
  /** What Undo would take back in each tree, as a label; none for nothing. */
  readonly undoable: Store<ReadonlyMap<string, string>>;
  /** Takes back the last delete, edit or rename made in this tab. */
  undo(tree: string): Promise<void>;
  /** Brings a pruned branch back and goes to it. */
  restoreBranch(tree: string, node: string): Promise<string | null>;
  /** Keeps `wanted` of the two texts and dismisses the copy. */
  settle(
    tree: string,
    copy: string,
    expected: RecordWriting | null,
    wanted: RecordWriting,
  ): Promise<string | null>;

  readonly drafts: Store<ReadonlyMap<string, TreeDraft>>;
  setDraft(tree: string, draft: TreeDraft): void;
  /**
   * Asks the model for what the draft says, after the current node. With
   * nothing typed it asks it to go on.
   */
  send(tree: string): Promise<void>;
  /** Adds the draft's own text as a node, without a model. */
  addOwn(tree: string): Promise<void>;

  readonly runs: Store<ReadonlyMap<string, NodeRun>>;
  /**
   * Asks again for a node, at once. One with no text is written in place; one
   * with some keeps it, and the new text is a branch beside it.
   */
  regenerate(tree: string, node: string): Promise<void>;
  /** Nodes whose direction the writer is changing, to ask for it again. */
  readonly again: Store<ReadonlyMap<string, AskAgain>>;
  startAgain(tree: string, node: string): void;
  changeAgain(node: string, direction: string): void;
  cancelAgain(node: string): void;
  /**
   * Asks for a node's direction, as changed, in a new branch beside it. The
   * node and everything below it stay as they are.
   */
  sendAgain(node: string): Promise<void>;
  /** Stops a node being written, keeping what arrived. */
  stop(node: string): Promise<void>;
  /** Saves text that arrived but couldn't be saved. */
  saveRun(node: string): Promise<void>;
  /** Forgets how a node's writing ended, and any text not saved. */
  dismissRun(node: string): void;

  readonly edits: Store<ReadonlyMap<string, NodeEdit>>;
  edit(tree: string, node: string): void;
  changeEdit(node: string, change: Partial<NodeWriting>): void;
  /** Saves an edit and closes it; one that changed nothing just closes. */
  saveEdit(node: string): Promise<void>;
  discardEdit(node: string): void;

  /** What to say on each tree's page. */
  readonly notices: Store<ReadonlyMap<string, TreeNotice>>;
  dismissNotice(tree: string): void;

  /** The instructions sent with every request, for this world and browser. */
  readonly prompt: Store<string>;
  setPrompt(prompt: string): void;
  /** What sending `direction` after the current node would send. */
  preview(tree: StoryTree, direction: string): Result<TreeRequest, string>;
  /** The request that wrote a node; null when none was sent. */
  requestOf(
    tree: string,
    node: string,
  ): Promise<Result<StoredTreeRequest | null, string>>;

  /** A node is being asked for or written. */
  isBusy(): boolean;
  /** A change is being saved. */
  isSaving(): boolean;
  /** Typed or arrived writing that leaving would lose, as an instruction. */
  unfinished(): string | null;
}

export interface AppTreesOptions {
  /** The bible's storage, which follows the workspace's connection. */
  readonly storage: StorageAdapter;
  /** The Writing model. */
  readonly profile: ProfileStore;
  readonly keyValue: KeyValueStore;
  readonly worldId: string;
  readonly readOnly: boolean;
  readonly fetch?: Fetch;
  /** How often arriving text is saved. */
  readonly saveEveryMs?: number;
}

// These keep the old product name, as every other key does.
const placesKey = (worldId: string) => `worldcrafter:${worldId}:tree-places`;
const foldsKey = (worldId: string) => `worldcrafter:${worldId}:tree-folds`;
const promptKey = (worldId: string) => `worldcrafter:${worldId}:tree-prompt`;

const NO_MODEL: TreeNotice = {
  kind: "info",
  text: "Choose a Writing model first. What you typed is kept.",
  settings: true,
};

export function createAppTrees(options: AppTreesOptions): AppTrees {
  const { storage, profile, keyValue, worldId, readOnly } = options;
  const saveEveryMs = options.saveEveryMs ?? 1500;
  const state = createStore<TreesState>({ kind: "loading" });
  const places = createStore(
    loadMap(keyValue, placesKey(worldId), (value) =>
      value === null || typeof value === "string" ? { value } : null,
    ),
  );
  const folds = createStore(
    loadMap(keyValue, foldsKey(worldId), (value) =>
      Array.isArray(value) && value.every((id) => typeof id === "string")
        ? { value: value as readonly string[] }
        : null,
    ),
  );
  const again = createStore<ReadonlyMap<string, AskAgain>>(new Map());
  const drafts = createStore<ReadonlyMap<string, TreeDraft>>(new Map());
  const runs = createStore<ReadonlyMap<string, NodeRun>>(new Map());
  const edits = createStore<ReadonlyMap<string, NodeEdit>>(new Map());
  const notices = createStore<ReadonlyMap<string, TreeNotice>>(new Map());
  const undoable = createStore<ReadonlyMap<string, string>>(new Map());
  const undos = new Map<string, readonly Undoable[]>();
  const setUndos = (tree: string, list: readonly Undoable[]) => {
    undos.set(tree, list);
    put(undoable, tree, list.at(-1)?.label ?? null);
  };
  /** Remembers a change, and drops a notice that offers to undo another. */
  const remembers = (tree: string, change: Undoable) => {
    setUndos(tree, [...(undos.get(tree) ?? []), change]);
    if (notices.get().get(tree)?.undo) tell(tree, null);
  };
  const editSaves = new Map<string, Promise<void>>();
  const prompt = createStore(
    keyValue.getItem(promptKey(worldId)) ?? DEFAULT_TREE_PROMPT,
  );
  const saves = createPendingEdits();
  /** Nodes being written, and how to stop each. */
  const writing = new Map<
    string,
    { readonly abort: AbortController; readonly ended: Promise<void> }
  >();
  /** Trees with a direction on its way to becoming a node. */
  const asking = new Set<string>();
  const undoing = new Set<string>();

  // ------------------------------------------------------------- the trees

  /** Counts commands, so a read that started before one is read again. */
  let commands = 0;
  let reading: Promise<void> | null = null;

  const read = async () => {
    for (;;) {
      const started = commands;
      const loaded = await loadTrees(storage);
      if (loaded.isErr()) {
        if (state.get().kind !== "ready") {
          state.set({
            kind: "error",
            message: `Story trees could not be read. ${describeStorageError(loaded.error)}`,
          });
        }
        return;
      }
      if (started !== commands) continue;
      state.set({ kind: "ready", trees: loaded.value });
      return;
    }
  };

  const treeOf = (id: string): StoryTree | undefined => {
    const current = state.get();
    return current.kind === "ready"
      ? current.trees.trees.find((tree) => tree.id === id)
      : undefined;
  };

  /** Runs one command and shows the tree as it is after it. */
  const run = async (
    command: TreeCommand,
    by: ChangeOrigin = { who: "writer", label: command.type },
  ): Promise<Result<StoryTree, TreeStoreError>> => {
    const result = await saves.track(
      runTreeCommand(recordedAs(storage, by), command),
    );
    commands++;
    const current = state.get();
    if (result.isErr()) {
      // It may have been refused because what is shown is out of date.
      if (result.error.kind === "stale_edit") await refresh();
      return result;
    }
    if (current.kind === "ready") {
      const after = result.value;
      const { trees } = current.trees;
      state.set({
        kind: "ready",
        trees: {
          ...current.trees,
          trees: trees.some((tree) => tree.id === after.id)
            ? trees.map((tree) => (tree.id === after.id ? after : tree))
            : [...trees, after],
        },
      });
    }
    return result;
  };

  function refresh(): Promise<void> {
    reading ??= read().finally(() => {
      reading = null;
    });
    return reading;
  }

  const outcome = async (
    command: TreeCommand,
    by?: ChangeOrigin,
  ): Promise<string | null> =>
    (await run(command, by)).match(() => null, describeTreeError);

  const tell = (tree: string, notice: TreeNotice | null) =>
    put(notices, tree, notice);

  // --------------------------------------------------------------- places

  const placeIn = (tree: StoryTree): string | null => {
    const chosen = places.get().get(tree.id);
    return chosen === null ||
      (chosen !== undefined && pathTo(tree, chosen).length > 0)
      ? chosen
      : newestNode(tree);
  };

  /** Losing where the writer was, or a fold, loses no writing. */
  const remember = (key: string, entries: ReadonlyMap<string, unknown>) => {
    try {
      keyValue.setItem(key, JSON.stringify([...entries]));
    } catch (cause) {
      console.warn(`Could not save ${key}`, cause);
    }
  };

  const setFolds = (tree: string, folded: readonly string[]) => {
    put(folds, tree, folded.length > 0 ? folded : null);
    remember(foldsKey(worldId), folds.get());
  };

  const go = (id: string, node: string | null) => {
    put(places, id, node, true);
    remember(placesKey(worldId), places.get());
    const folded = folds.get().get(id);
    const tree = treeOf(id);
    if (!folded || !tree) return;
    const above = new Set(pathTo(tree, node).map((each) => each.id));
    if (node !== null) above.delete(node);
    if (folded.some((each) => above.has(each)))
      setFolds(
        id,
        folded.filter((each) => !above.has(each)),
      );
  };

  // -------------------------------------------------------------- writing

  const build = (
    tree: StoryTree,
    parent: string | null,
    direction: string,
    target: BackendProfile,
  ): Result<TreeRequest, string> =>
    buildTreeRequest({
      profile: target,
      prompt: prompt.get(),
      path: pathTo(tree, parent),
      direction,
    }).mapErr(
      ({ needed, limit, unit }) =>
        `This is too long for the Writing model: it needs about ${needed.toLocaleString("en")} ${unit} and has room for ${limit.toLocaleString("en")}. Shorten the prompt or the instructions, or set a larger context size in Settings.`,
    );

  /** Why the path to `parent` can't be sent as it is now, if it can't. */
  const unsettledPath = (tree: StoryTree, parent: string | null) => {
    const path = pathTo(tree, parent);
    if (path.some(({ id }) => runs.get().get(id)?.state === "writing"))
      return "Part of this path is still being written. Wait for it, or stop it.";
    if (path.some(({ id }) => runs.get().get(id)?.state === "unsaved"))
      return "Part of this path isn't saved yet. Save it again first.";
    if (path.some(({ id }) => isEdited(edits.get().get(id))))
      return "Your edit isn't saved yet. Save it again first.";
    return null;
  };

  /** What each node was last written as, for text saved by hand later. */
  const origins = new Map<string, ChangeOrigin>();

  /** Asks for the text of `node`, which is stored with none yet. */
  const write = (
    tree: string,
    node: string,
    direction: string,
    asked: TreeRequest,
    target: BackendProfile,
  ): Promise<void> => {
    const abort = new AbortController();
    // Asking again for the same node is another change.
    const by: ChangeOrigin = {
      who: "generation",
      change: `generation:${newChangeId()}`,
      why: { request: treeRequestId(tree, node) },
    };
    origins.set(node, by);
    const show = (change: Partial<NodeRun>) =>
      put(runs, node, {
        tree,
        state: "writing",
        text: "",
        problem: null,
        requested: false,
        ...runs.get().get(node),
        ...change,
      });
    put(runs, node, null);
    show({});
    const ended = (async () => {
      const kept = await recordedAs(storage, by).requests.save({
        id: treeRequestId(tree, node),
        documentId: null,
        createdAt: Date.now(),
        request: storeTreeRequest({ ...asked, model: modelName(target) }),
      });
      if (kept.isErr()) {
        return show({
          state: "failed",
          problem: `Nothing was sent, because the request couldn't be saved. ${describeStorageError(kept.error)}`,
        });
      }
      if (abort.signal.aborted) return put(runs, node, null);
      show({ requested: true });

      let text = "";
      let saved = "";
      let lastSave = Date.now();
      let saving: Promise<unknown> | null = null;
      const save = async (next: string) => {
        const result = await run(
          {
            type: "editNode",
            tree,
            node,
            expected: { direction, text: saved },
            text: next,
          },
          by,
        );
        if (result.isOk()) saved = next;
        return result;
      };
      const reply = await send(target, asked.request, {
        signal: abort.signal,
        ...(options.fetch ? { fetch: options.fetch } : {}),
        onDelta: (delta) => {
          text += delta.text;
          show({ text });
          if (saving !== null || Date.now() - lastSave < saveEveryMs) return;
          // A failure here is tried again by the next save, and told by the
          // last one.
          saving = save(text.trim()).finally(() => {
            saving = null;
            lastSave = Date.now();
          });
        },
      });
      await saving;
      const final = text.trim();
      if (final !== saved) {
        const last = await save(final);
        if (last.isErr()) {
          const beside =
            last.error.kind === "stale_edit" &&
            (await addBeside(tree, node, direction, final, by));
          if (beside) {
            tell(tree, {
              kind: "info",
              text: "This piece changed while it was being written, so the new text is in a version beside it.",
            });
            return put(runs, node, null);
          }
          return show({
            state: "unsaved",
            text: final,
            problem: `This text isn't saved. ${describeTreeError(last.error)}`,
          });
        }
      }
      if (reply.isErr() && reply.error.kind !== "aborted") {
        return show({
          state: "failed",
          text: final,
          problem: final
            ? `It stopped part-way: ${llmReason(reply.error)}`
            : `Nothing was written: ${llmReason(reply.error)}`,
        });
      }
      if (reply.isOk() && final === "") {
        return show({
          state: "failed",
          problem: "The model returned no text.",
        });
      }
      put(runs, node, null);
      if (reply.isOk() && reply.value.finishReason === "length") {
        tell(tree, {
          kind: "info",
          text: "The model ran out of room, so this may end mid-thought. Ask it to go on.",
        });
      }
    })().finally(() => {
      writing.delete(node);
    });
    writing.set(node, { abort, ended });
    return ended;
  };

  /** Saves `text` as another answer to the same direction. */
  const addBeside = async (
    tree: string,
    node: string,
    direction: string,
    text: string,
    by?: ChangeOrigin,
  ): Promise<string | null> => {
    const old = treeOf(tree)?.nodes.find(({ id }) => id === node);
    if (!old) return null;
    const beside = newTreeId();
    const added = await run(
      {
        type: "addNode",
        tree,
        node: beside,
        parent: old.parent,
        direction,
        text,
      },
      by,
    );
    return added.isOk() ? beside : null;
  };

  /**
   * Checks that `direction` can be asked for after `parent`, prepares its
   * node with `node`, and starts writing. Holds the tree while it does, so a
   * second press sends nothing.
   */
  const ask = async (
    id: string,
    parent: string | null,
    direction: string,
    node: () => Promise<Result<string, string>>,
  ) => {
    if (readOnly || !treeOf(id) || asking.has(id)) return;
    tell(id, null);
    const target = profile.get();
    if (!target) return tell(id, NO_MODEL);
    asking.add(id);
    let ready: Result<string, string>;
    try {
      // The request reads the path as the writer left it.
      const path = new Set(pathOf(id, parent));
      await saveEdits(id, (node) => path.has(node));
      const tree = treeOf(id);
      if (!tree) return;
      const unsettled = unsettledPath(tree, parent);
      if (unsettled) return tell(id, { kind: "info", text: unsettled });
      const asked = build(tree, parent, direction, target);
      if (asked.isErr())
        return tell(id, { kind: "error", text: asked.error, settings: true });
      ready = await node();
      if (ready.isOk())
        void write(id, ready.value, direction, asked.value, target);
    } finally {
      asking.delete(id);
    }
    if (ready.isErr()) tell(id, { kind: "error", text: ready.error });
  };

  /** Adds a node after `parent` and goes to it, if the writer is still there. */
  const add = async (
    tree: StoryTree,
    parent: string | null,
    writing: NodeWriting,
  ): Promise<Result<string, string>> => {
    const node = newTreeId();
    const added = await run({
      type: "addNode",
      tree: tree.id,
      node,
      parent,
      ...writing,
    });
    if (added.isErr()) return err(describeTreeError(added.error));
    if (placeIn(tree) === parent) go(tree.id, node);
    return ok(node);
  };

  const pathOf = (id: string, node: string | null): readonly string[] => {
    const tree = treeOf(id);
    return tree ? pathTo(tree, node).map((each) => each.id) : [];
  };

  /** Saves what the writer has open in `nodes`, so nothing waits on it. */
  const saveEdits = async (id: string, among: (node: string) => boolean) => {
    for (const [node, edit] of [...edits.get()])
      if (edit.tree === id && among(node)) await saveEdit(node);
  };

  /** Empties the box, unless the writer has typed something else since. */
  const clearDraft = (tree: string, sent: TreeDraft) => {
    if (drafts.get().get(tree) === sent) put(drafts, tree, null);
  };

  return {
    readOnly,
    state,
    refresh,
    places,
    placeIn,
    go,
    folds,
    fold(tree, node, folded) {
      const others = (folds.get().get(tree) ?? []).filter((id) => id !== node);
      setFolds(tree, folded ? [...others, node] : others);
    },

    async create() {
      const tree = newTreeId();
      const made = await run({ type: "createTree", tree, title: "" });
      return made.isOk() ? tree : null;
    },
    async rename(id, title, over) {
      const tree = treeOf(id);
      if (!tree) return "That story tree is no longer here.";
      // The title the writer saw; another one now is refused.
      const from = over === undefined ? tree.title : over;
      const to = title.trim();
      if (to === tree.title) return null;
      const name = (next: string, expected: string | null) =>
        run({ type: "renameTree", tree: id, title: next, expected });
      const result = await name(to, from);
      if (result.isErr()) return describeTreeError(result.error);
      // A tree whose own record is missing had no title to go back to.
      if (from !== null)
        remembers(id, { label: "Undo rename", run: () => name(from, to) });
      return null;
    },
    async remove(id) {
      if (unfinishedIn(id) !== null)
        return "Save or clear what you're writing in this tree first.";
      await Promise.all(
        [...runs.get()].map(([node, { tree }]) =>
          tree === id ? stop(node) : undefined,
        ),
      );
      // Stopping saves what arrived, which can fail.
      if (unfinishedIn(id) !== null)
        return "The text that arrived isn't saved yet. Save it again first.";
      return outcome({ type: "removeTree", tree: id });
    },
    restore: (tree) => outcome({ type: "restoreTree", tree }),
    async label(tree, node, label) {
      const from =
        treeOf(tree)?.nodes.find(({ id }) => id === node)?.label ?? "";
      const to = label.trim();
      if (to === from) return null;
      const name = (next: string, expected: string) =>
        run({ type: "labelNode", tree, node, label: next, expected });
      const result = await name(to, from);
      if (result.isErr()) return describeTreeError(result.error);
      remembers(tree, {
        label: "Undo rename",
        run: () => name(from, to),
        place: node,
      });
      return null;
    },
    async prune(id, node) {
      const tree = treeOf(id);
      const old = tree?.nodes.find((each) => each.id === node);
      if (readOnly || !tree || !old) return false;
      const refuse = (text: string) => {
        tell(id, { kind: "info", text });
        return false;
      };
      if (asking.has(id))
        return refuse(
          "Something is just being sent. Delete again in a moment.",
        );
      const inBranch = () => {
        const branch = new Set(branchOf(treeOf(id) ?? tree, node));
        return (each: string) => branch.has(each);
      };
      await saveEdits(id, inBranch());
      const waiting = unfinishedNode(id, inBranch());
      if (waiting) return refuse(`${waiting} before deleting it.`);
      await Promise.all(
        [...runs.get().keys()].filter(inBranch()).map((each) => stop(each)),
      );
      // Stopping saves what arrived, which can fail.
      const left = unfinishedNode(id, inBranch());
      if (left) return refuse(`${left} before deleting it.`);
      const now = treeOf(id) ?? tree;
      const count = branchSizes(now).get(node) ?? 1;
      const place = placeIn(now);
      const result = await run({ type: "pruneBranch", tree: id, node });
      if (result.isErr()) {
        tell(id, { kind: "error", text: describeTreeError(result.error) });
        return false;
      }
      // Read again: the writer may have moved while it was being saved.
      if (pathTo(now, places.get().get(id) ?? place).some((e) => e.id === node))
        go(id, nextTo(now, old));
      remembers(id, {
        label: "Undo delete",
        pruned: node,
        run: () => run({ type: "restoreBranch", tree: id, node }),
        place,
      });
      tell(id, {
        kind: "info",
        text: `Deleted “${nodeName(old)}”${count > 1 ? ` and ${nodeCount(count - 1)} after it` : ""}.`,
        undo: true,
      });
      return true;
    },
    undoable,
    async undo(id) {
      if (readOnly || undoing.has(id)) return;
      undoing.add(id);
      // An edit still open is the last change, once it is one.
      await saveEdits(id, () => true);
      const last = undos.get(id)?.at(-1);
      if (last?.edited && isEdited(edits.get().get(last.edited))) {
        undoing.delete(id);
        return tell(id, EDIT_UNSAVED);
      }
      const result = await last?.run();
      undoing.delete(id);
      if (!last || !result) return;
      const stays = result.isErr() && !PASSED.includes(result.error.kind);
      if (!stays)
        setUndos(
          id,
          (undos.get(id) ?? []).filter((each) => each !== last),
        );
      if (result.isErr())
        return tell(id, {
          kind: "error",
          text: `Not undone. ${describeTreeError(result.error)}`,
          undo: stays,
        });
      tell(id, null);
      if (last.place !== undefined) go(id, last.place);
    },
    async restoreBranch(id, node) {
      const problem = await outcome({ type: "restoreBranch", tree: id, node });
      if (problem !== null) return problem;
      const list = undos.get(id) ?? [];
      if (list.at(-1)?.pruned === node && notices.get().get(id)?.undo)
        tell(id, null);
      setUndos(
        id,
        list.filter(({ pruned }) => pruned !== node),
      );
      go(id, node);
      return null;
    },
    settle: (tree, copy, expected, wanted) =>
      outcome({ type: "settleCopy", tree, copy, expected, wanted }),

    drafts,
    setDraft(tree, draft) {
      put(drafts, tree, draft.text === "" && !draft.own ? null : draft);
    },
    async send(id) {
      const tree = treeOf(id);
      if (!tree) return;
      const draft = drafts.get().get(id) ?? EMPTY_DRAFT;
      const parent = placeIn(tree);
      const direction = draft.text.trim() || (parent === null ? "" : GO_ON);
      if (!direction) return;
      await ask(id, parent, direction, async () => {
        const added = await add(tree, parent, { direction, text: "" });
        if (added.isOk()) clearDraft(id, draft);
        return added;
      });
    },
    async addOwn(id) {
      const tree = treeOf(id);
      const draft = drafts.get().get(id);
      const text = draft?.text.trim();
      if (readOnly || !tree || !draft || !text || asking.has(id)) return;
      tell(id, null);
      asking.add(id);
      const added = await add(tree, placeIn(tree), {
        direction: "",
        text,
      });
      asking.delete(id);
      if (added.isErr()) return tell(id, { kind: "error", text: added.error });
      clearDraft(id, draft);
    },

    runs,
    async regenerate(id, node) {
      // An edit left open is part of what is kept, not lost behind new text.
      await saveEdits(id, (each) => each === node);
      const old = treeOf(id)?.nodes.find((each) => each.id === node);
      if (!old?.direction || writing.has(node)) return;
      if (isEdited(edits.get().get(node))) return tell(id, EDIT_UNSAVED);
      await ask(id, old.parent, old.direction, async () => {
        if (old.text === "") return ok(node);
        const beside = await addBeside(id, node, old.direction, "");
        if (beside === null) return err("The new version couldn't be saved.");
        put(runs, node, null);
        go(id, beside);
        return ok(beside);
      });
    },
    again,
    startAgain(tree, node) {
      const old = treeOf(tree)?.nodes.find(({ id }) => id === node);
      if (readOnly || !old || again.get().has(node)) return;
      put(again, node, { tree, from: old.direction, direction: old.direction });
    },
    changeAgain(node, direction) {
      const asked = again.get().get(node);
      if (asked) put(again, node, { ...asked, direction });
    },
    cancelAgain: (node) => put(again, node, null),
    async sendAgain(node) {
      const id = again.get().get(node)?.tree;
      if (id === undefined) return;
      await saveEdits(id, (each) => each === node);
      const asked = again.get().get(node);
      const direction = asked?.direction.trim();
      const old = treeOf(asked?.tree ?? "")?.nodes.find(
        ({ id }) => id === node,
      );
      if (!asked || !direction || !old || writing.has(node)) return;
      if (isEdited(edits.get().get(node))) return tell(id, EDIT_UNSAVED);
      await ask(asked.tree, old.parent, direction, async () => {
        if (old.text === "") {
          // Nothing to keep, so the prompt changes where it stands.
          const changed = await run({
            type: "editNode",
            tree: asked.tree,
            node,
            expected: { direction: old.direction, text: "" },
            direction,
          });
          if (changed.isErr()) return err(describeTreeError(changed.error));
          if (again.get().get(node) === asked) put(again, node, null);
          return ok(node);
        }
        const beside = await addBeside(asked.tree, node, direction, "");
        if (beside === null) return err("The new version couldn't be saved.");
        if (again.get().get(node) === asked) put(again, node, null);
        go(asked.tree, beside);
        return ok(beside);
      });
    },
    stop,
    async saveRun(node) {
      const current = runs.get().get(node);
      const stored = treeOf(current?.tree ?? "")?.nodes.find(
        ({ id }) => id === node,
      );
      if (current?.state !== "unsaved" || !stored) return;
      const { direction, text } = stored;
      const problem = await outcome(
        {
          type: "editNode",
          tree: current.tree,
          node,
          expected: { direction, text },
          text: current.text,
        },
        origins.get(node),
      );
      put(
        runs,
        node,
        problem === null
          ? null
          : { ...current, problem: `This text isn't saved. ${problem}` },
      );
    },
    dismissRun(node) {
      if (!writing.has(node)) put(runs, node, null);
    },

    edits,
    edit(tree, node) {
      const old = treeOf(tree)?.nodes.find(({ id }) => id === node);
      if (readOnly || !old || writing.has(node) || edits.get().has(node))
        return;
      const from = { direction: old.direction, text: old.text };
      put(edits, node, { tree, from, ...from, saving: false, problem: null });
    },
    changeEdit(node, change) {
      const edit = edits.get().get(node);
      if (edit) put(edits, node, { ...edit, ...change });
    },
    saveEdit,
    discardEdit: (node) => put(edits, node, null),

    notices,
    dismissNotice: (tree) => tell(tree, null),

    prompt,
    setPrompt(next) {
      prompt.set(next);
      try {
        keyValue.setItem(promptKey(worldId), next);
      } catch (cause) {
        console.warn("Could not save the story tree prompt", cause);
      }
    },
    preview(tree, direction) {
      const target = profile.get();
      const place = placeIn(tree);
      const asked = direction.trim() || (place === null ? "" : GO_ON);
      return target
        ? build(tree, place, asked, target)
        : err(
            "Choose a Writing model in Settings to see what it would be sent.",
          );
    },
    async requestOf(tree, node) {
      const loaded = await storage.requests.load(treeRequestId(tree, node));
      if (loaded.isErr()) {
        return loaded.error.kind === "not_found"
          ? ok(null)
          : err(describeStorageError(loaded.error));
      }
      const sent = readTreeRequest(loaded.value.request);
      return sent ? ok(sent) : err("This version can't read that request.");
    },

    isBusy: () => asking.size > 0 || writing.size > 0,
    isSaving: () => saves.pending(),
    unfinished() {
      const ids = new Set([
        ...drafts.get().keys(),
        ...[
          ...edits.get().values(),
          ...again.get().values(),
          ...runs.get().values(),
        ].map(({ tree }) => tree),
      ]);
      for (const id of ids) {
        const what = unfinishedIn(id);
        const tree = treeOf(id);
        if (what) return `${what} in “${tree ? treeName(tree) : id}”`;
      }
      return null;
    },
  };

  async function saveEdit(node: string): Promise<void> {
    const current = editSaves.get(node);
    if (current) {
      await current;
      // Typed while that was being saved.
      const left = edits.get().get(node);
      if (!isEdited(left) || left?.problem) return;
    }
    const saving = storeEdit(node).finally(() => editSaves.delete(node));
    editSaves.set(node, saving);
    return saving;
  }

  async function storeEdit(node: string): Promise<void> {
    const edit = edits.get().get(node);
    if (!edit) return;
    if (!isEdited(edit)) return put(edits, node, null);
    const { tree, direction, text, from } = edit;
    put(edits, node, { ...edit, saving: true, problem: null });
    const result = await run({
      type: "editNode",
      tree,
      node,
      expected: from,
      direction,
      text,
    });
    if (result.isOk())
      remembers(tree, {
        label: "Undo edit",
        run: () =>
          run({
            type: "editNode",
            tree,
            node,
            expected: { direction, text },
            ...from,
          }),
        edited: node,
        place: node,
      });
    const now = edits.get().get(node);
    if (!now) return;
    if (result.isErr()) {
      const { error } = result;
      const moved =
        error.kind === "stale_edit" && "text" in error.current
          ? error.current
          : null;
      return put(edits, node, {
        ...now,
        // Saving again replaces what is there now, having said so.
        ...(moved ? { from: moved } : {}),
        saving: false,
        problem: moved
          ? "This piece changed while you were editing it. Copy anything you need from here, or save again to replace what is there now."
          : `Not saved. ${describeTreeError(error)}`,
      });
    }
    // How it was written no longer describes what it says.
    put(runs, node, null);
    const typedSince = now.direction !== direction || now.text !== text;
    put(
      edits,
      node,
      typedSince ? { ...now, from: { direction, text }, saving: false } : null,
    );
  }

  async function stop(node: string): Promise<void> {
    const current = writing.get(node);
    current?.abort.abort();
    await current?.ended;
  }

  function unfinishedIn(tree: string): string | null {
    const draft = drafts.get().get(tree);
    if (draft?.text.trim()) return "Send or clear what you typed";
    return unfinishedNode(tree, () => true);
  }

  /** What is unfinished in the nodes of `tree` that `among` picks. */
  function unfinishedNode(
    tree: string,
    among: (node: string) => boolean,
  ): string | null {
    for (const [node, edit] of edits.get())
      if (edit.tree === tree && among(node) && isEdited(edit))
        return "Save or discard the edited piece";
    for (const [node, each] of again.get())
      if (each.tree === tree && among(node) && each.direction !== each.from)
        return "Send or cancel the prompt you changed";
    for (const [node, each] of runs.get())
      if (each.tree === tree && among(node) && each.state === "unsaved")
        return "Save the text that arrived";
    return null;
  }
}

const isEdited = (edit: NodeEdit | undefined): boolean =>
  edit !== undefined &&
  (edit.direction !== edit.from.direction || edit.text !== edit.from.text);

const modelName = (profile: BackendProfile) =>
  profile.model ? `${profile.model} · ${labelOf(profile)}` : labelOf(profile);

/** Sets or, with null, forgets one entry. `keepNull` stores null itself. */
function put<V>(
  store: WritableStore<ReadonlyMap<string, V>>,
  key: string,
  value: V | null,
  keepNull = false,
) {
  if (value === null && !keepNull && !store.get().has(key)) return;
  const next = new Map(store.get());
  if (value === null && !keepNull) next.delete(key);
  else next.set(key, value as V);
  store.set(next);
}

/** A map saved as its entries; `read` answers null for one it can't use. */
function loadMap<V>(
  keyValue: KeyValueStore,
  key: string,
  read: (value: unknown) => { readonly value: V } | null,
): ReadonlyMap<string, V> {
  try {
    const stored: unknown = JSON.parse(keyValue.getItem(key) ?? "[]");
    if (!Array.isArray(stored)) return new Map();
    return new Map(
      stored.flatMap((entry: unknown): [string, V][] => {
        if (!Array.isArray(entry) || typeof entry[0] !== "string") return [];
        const found = read(entry[1]);
        return found ? [[entry[0], found.value]] : [];
      }),
    );
  } catch {
    return new Map();
  }
}

export function describeTreeError(error: TreeStoreError): string {
  switch (error.kind) {
    case "tree_not_found":
      return "That story tree is no longer here.";
    case "node_not_found":
    case "missing_parent":
      return "That part of the tree is no longer here.";
    case "tree_removed":
      return "This story tree was removed. Restore it to go on.";
    case "branch_pruned":
      return "This piece was deleted. Restore it to go on.";
    case "stale_edit":
      return "It changed since you read it. Look at it again, then decide.";
    case "copy_not_found":
      return "This was already settled somewhere else.";
    case "unsupported_record":
      return "A newer version of Demiurge wrote this, so this version can't change it.";
    case "invalid_id":
    case "already_exists":
    case "cycle":
      return `The change was refused (${error.kind}).`;
    default:
      return describeStorageError(error);
  }
}

/** The start of what `node` was asked, for a list of nodes left out. */
export function nodeNames(tree: StoryTree, ids: readonly string[]): string[] {
  const nodes = new Map(tree.nodes.map((node) => [node.id, node]));
  return ids.map((id) => {
    const node = nodes.get(id);
    return node ? snippet(nodeName(node), 40) : "a piece no longer here";
  });
}
