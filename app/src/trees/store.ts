/**
 * Reads story trees and changes them (`records.ts` has their shape). Every
 * change is one command, checked against what is stored and written as one
 * step, so a refused command writes nothing. Commands on one adapter run one
 * at a time.
 */

import { err, ok, okAsync, type Result, type ResultAsync } from "neverthrow";
import { canonicalJson } from "../storage/canonical";
import { failure } from "../storage/internal";
import { createCommandQueue } from "../storage/queue";
import type {
  BatchWrite,
  JsonValue,
  StorageAdapter,
  StorageError,
  StoredTreeRecord,
} from "../storage/types";
import {
  branchOf,
  type LabelData,
  labelRecordId,
  type MarkerData,
  type NodeData,
  nodeRecordId,
  parseTreeRecord,
  prunedRecordId,
  readTrees,
  removedRecordId,
  type StoryTree,
  type StoryTrees,
  type TreeData,
  treeRecordId,
} from "./records";

/** A node's writing, as the caller last read it or wants it. */
export type NodeWriting = {
  readonly direction: string;
  readonly text: string;
};

/** What a writer writes in a node, a tree's own record or a node's label. */
export type RecordWriting =
  | NodeWriting
  | { readonly title: string }
  | { readonly label: string };

/**
 * The caller mints `tree` and `node` IDs (`newTreeId`), so a command retried
 * after a lost answer finds its own write instead of making a second one.
 */
export type TreeCommand =
  | {
      readonly type: "createTree";
      readonly tree: string;
      readonly title: string;
    }
  | {
      readonly type: "renameTree";
      readonly tree: string;
      readonly title: string;
      /** The title it replaces; null for a tree whose record is missing. */
      readonly expected: string | null;
    }
  | { readonly type: "removeTree"; readonly tree: string }
  | { readonly type: "restoreTree"; readonly tree: string }
  | {
      readonly type: "addNode";
      readonly tree: string;
      readonly node: string;
      /** Null for a first node; a tree may have several. */
      readonly parent: string | null;
      readonly direction: string;
      readonly text: string;
    }
  /**
   * Allowed in a removed tree or a pruned branch, so text still being
   * written when its node is hidden is kept.
   */
  | {
      readonly type: "editNode";
      readonly tree: string;
      readonly node: string;
      /** The writing it replaces. */
      readonly expected: NodeWriting;
      readonly direction?: string;
      readonly text?: string;
    }
  /** Names a node. An empty label goes back to the name it has by itself. */
  | {
      readonly type: "labelNode";
      readonly tree: string;
      readonly node: string;
      readonly label: string;
      /** The label it replaces; empty for none. */
      readonly expected: string;
    }
  | {
      readonly type: "pruneBranch";
      readonly tree: string;
      readonly node: string;
    }
  /**
   * Undoes the prune of this node. It stays hidden while a node above it is
   * pruned (`TreeNode.prunedBy`), and so does a branch below it that was
   * pruned on its own.
   */
  | {
      readonly type: "restoreBranch";
      readonly tree: string;
      readonly node: string;
    }
  /**
   * Settles a record edited on two devices (`edited_twice`): the record is
   * left holding `wanted`, and the copy that kept the losing edit is deleted
   * in the same write. The delete syncs, so the choice is made once.
   */
  | {
      readonly type: "settleCopy";
      readonly tree: string;
      /** The copy's record ID. */
      readonly copy: string;
      /** What the record holds now; null when another device deleted it. */
      readonly expected: RecordWriting | null;
      readonly wanted: RecordWriting;
    };

export type TreeCommandError =
  /** IDs are 1 to 100 letters, digits, `_` and `-`. */
  | { readonly kind: "invalid_id"; readonly id: string }
  | { readonly kind: "tree_not_found"; readonly tree: string }
  | { readonly kind: "node_not_found"; readonly node: string }
  | { readonly kind: "already_exists"; readonly id: string }
  /** Already settled some other way, here or on another device. */
  | { readonly kind: "copy_not_found"; readonly copy: string }
  | { readonly kind: "missing_parent"; readonly parent: string }
  | { readonly kind: "cycle"; readonly node: string; readonly parent: string }
  /** It changed since the caller read it. */
  | {
      readonly kind: "stale_edit";
      readonly current:
        | NodeWriting
        | { readonly title: string | null }
        | { readonly label: string };
    }
  | { readonly kind: "tree_removed"; readonly tree: string }
  | { readonly kind: "branch_pruned"; readonly prunedBy: string }
  /** A newer build wrote the record this would replace. */
  | { readonly kind: "unsupported_record"; readonly id: string };

export type TreeStoreError = TreeCommandError | StorageError;

export const newTreeId = (): string => crypto.randomUUID();

const ID = /^[A-Za-z0-9_-]{1,100}$/;

/** Undo waits here too when it changes what these commands do (`undo/undo.ts`). */
export const treeQueue = createCommandQueue();
const onThrow = (cause: unknown) =>
  failure({ operation: "save", collection: "treeRecords" }, cause);

/** Every story tree of the world. */
export function loadTrees(
  storage: StorageAdapter,
): ResultAsync<StoryTrees, StorageError> {
  return storage.treeRecords.list().map(readTrees);
}

export function loadTree(
  storage: StorageAdapter,
  tree: string,
): ResultAsync<StoryTree, TreeStoreError> {
  return storage.treeRecords
    .listForTree(tree)
    .andThen((records) => only(records, tree));
}

/** Runs `command` and resolves with the tree after it. */
export function runTreeCommand(
  storage: StorageAdapter,
  command: TreeCommand,
  now: number = Date.now(),
): ResultAsync<StoryTree, TreeStoreError> {
  const attempt = (
    current: StorageAdapter,
  ): ResultAsync<StoryTree, TreeStoreError> =>
    current.treeRecords.listForTree(command.tree).andThen((records) =>
      plan(records, command, now).asyncAndThen((writes) => {
        const done: ResultAsync<unknown, StorageError> =
          writes.length === 0 ? okAsync(null) : current.batch(writes);
        const after = writes.reduce(applied, records);
        return done.andThen(() => only(after, command.tree));
      }),
    );
  return treeQueue(
    storage,
    () =>
      storage.guardedWrite
        ? storage.guardedWrite(attempt, "treeRecords")
        : attempt(storage),
    onThrow,
  );
}

type TreeWrite = Extract<
  BatchWrite,
  { readonly kind: "saveTreeRecord" | "deleteTreeRecord" }
>;

function only(
  records: readonly StoredTreeRecord[],
  tree: string,
): Result<StoryTree, TreeCommandError> {
  const found = readTrees(records).trees[0];
  return found ? ok(found) : err({ kind: "tree_not_found", tree });
}

function applied(
  records: readonly StoredTreeRecord[],
  write: TreeWrite,
): readonly StoredTreeRecord[] {
  const id = write.kind === "saveTreeRecord" ? write.record.id : write.id;
  const rest = records.filter((record) => record.id !== id);
  return write.kind === "saveTreeRecord" ? [...rest, write.record] : rest;
}

/** The writes that carry out `command`; none when it is already done. */
function plan(
  records: readonly StoredTreeRecord[],
  command: TreeCommand,
  now: number,
): Result<TreeWrite[], TreeCommandError> {
  return command.type === "settleCopy"
    ? planSettle(records, command, now)
    : planOne(records, command, now).map((write) =>
        write === null ? [] : [write],
      );
}

const sameWriting = (a: RecordWriting | null, b: RecordWriting | null) =>
  canonicalJson(a) === canonicalJson(b);

/** The writing in a node, tree or label record; null for any other record. */
function writingIn(record: StoredTreeRecord | undefined): RecordWriting | null {
  const parsed = record && parseTreeRecord(record);
  if (parsed?.kind === "node") {
    const { direction, text } = parsed.data;
    return { direction, text };
  }
  if (parsed?.kind === "label") return { label: parsed.data.label };
  return parsed?.kind === "tree" ? { title: parsed.data.title } : null;
}

function planSettle(
  records: readonly StoredTreeRecord[],
  command: Extract<TreeCommand, { readonly type: "settleCopy" }>,
  now: number,
): Result<TreeWrite[], TreeCommandError> {
  const { tree: treeId, copy: id, expected } = command;
  const { wanted } = command;
  if (records.length === 0) {
    return err({ kind: "tree_not_found", tree: treeId });
  }
  const stored = records.find((record) => record.id === id);
  if (stored === undefined) {
    // This command's own delete, retried after a lost answer, or a choice
    // made elsewhere. Only the first can be told from what is stored.
    const settled = records.some((r) => sameWriting(writingIn(r), wanted));
    return settled ? ok([]) : err({ kind: "copy_not_found", copy: id });
  }
  const parsed = parseTreeRecord(stored);
  if (parsed?.kind !== "copy") return err({ kind: "unsupported_record", id });
  const { of, kind, data } = parsed.data;
  const lost: StoredTreeRecord = {
    id: of,
    treeId,
    kind,
    data,
    updatedAt: now,
  };
  const lostWriting = writingIn(lost);
  const old = records.find((record) => record.id === of);
  const current = writingIn(old);
  if (lostWriting === null || (old !== undefined && current === null)) {
    return err({ kind: "unsupported_record", id: of });
  }
  const dismiss: TreeWrite = { kind: "deleteTreeRecord", id };
  if (sameWriting(current, wanted)) return ok([dismiss]);
  if (!sameWriting(current, expected)) {
    return err({
      kind: "stale_edit",
      current: current ?? { title: null },
    });
  }
  // Take the losing record whole, with any fields this build doesn't know.
  return sameWriting(lostWriting, wanted)
    ? ok([{ kind: "saveTreeRecord", record: lost }, dismiss])
    : err({ kind: "copy_not_found", copy: id });
}

/** The one write of any other command, or null when it is already done. */
function planOne(
  records: readonly StoredTreeRecord[],
  command: Exclude<TreeCommand, { readonly type: "settleCopy" }>,
  now: number,
): Result<TreeWrite | null, TreeCommandError> {
  const treeId = command.tree;
  const stored = new Map(records.map((record) => [record.id, record]));

  const save = (
    id: string,
    kind: string,
    data: { [key: string]: JsonValue },
  ): Result<TreeWrite | null, TreeCommandError> => {
    const old = stored.get(id);
    if (old && parseTreeRecord(old) === null) {
      return err({ kind: "unsupported_record", id });
    }
    const record = { id, treeId, kind, data, updatedAt: now };
    return ok({ kind: "saveTreeRecord", record });
  };
  /** Saves a record that must be new, unless a lost attempt already did. */
  const create = (id: string, kind: string, data: TreeData | NodeData) => {
    const old = stored.get(id);
    if (old === undefined) return save(id, kind, data);
    return canonicalJson(old.data) === canonicalJson(data)
      ? ok(null)
      : err({ kind: "already_exists" as const, id: data.id });
  };
  const mark = (id: string, kind: string, nodes: string[]) => {
    const old = stored.get(id);
    return old && parseTreeRecord(old) !== null
      ? ok(null)
      : save(id, kind, { version: 1, nodes } satisfies MarkerData);
  };
  const unmark = (id: string): Result<TreeWrite | null, TreeCommandError> => {
    const old = stored.get(id);
    if (old === undefined) return ok(null);
    return parseTreeRecord(old) === null
      ? err({ kind: "unsupported_record", id })
      : ok({ kind: "deleteTreeRecord", id });
  };
  /** A record's data as stored, with any fields this build doesn't know. */
  const fieldsOf = (id: string): { [key: string]: JsonValue } => {
    const data = stored.get(id)?.data;
    return typeof data === "object" && data !== null && !Array.isArray(data)
      ? data
      : {};
  };

  if (command.type === "createTree") {
    if (!ID.test(treeId)) return err({ kind: "invalid_id", id: treeId });
    const id = treeRecordId(treeId);
    if (records.length > 0 && !stored.has(id)) {
      return err({ kind: "already_exists", id: treeId });
    }
    return create(id, "tree", {
      version: 1,
      id: treeId,
      title: command.title,
      createdAt: now,
    });
  }

  const read = only(records, treeId);
  if (read.isErr()) return err(read.error);
  const tree = read.value;
  const nodes = new Map(tree.nodes.map((node) => [node.id, node]));

  switch (command.type) {
    case "renameTree": {
      if (tree.title === command.title) return ok(null);
      if (tree.title !== command.expected) {
        return err({ kind: "stale_edit", current: { title: tree.title } });
      }
      const id = treeRecordId(treeId);
      return save(id, "tree", {
        ...fieldsOf(id),
        version: 1,
        id: treeId,
        title: command.title,
        createdAt: tree.createdAt,
      } satisfies TreeData);
    }
    case "removeTree":
      return mark(removedRecordId(treeId), "removed", [...nodes.keys()]);
    case "restoreTree":
      return unmark(removedRecordId(treeId));
    case "addNode": {
      const { node, parent, direction, text } = command;
      if (!ID.test(node)) return err({ kind: "invalid_id", id: node });
      const add = create(nodeRecordId(treeId, node), "node", {
        version: 1,
        id: node,
        parent,
        direction,
        text,
        createdAt: now,
      });
      if (add.isErr() || add.value === null) return add;
      if (tree.removed) return err({ kind: "tree_removed", tree: treeId });
      if (parent === null) return add;
      if (parent === node) return err({ kind: "cycle", node, parent });
      const above = nodes.get(parent);
      if (above === undefined) return err({ kind: "missing_parent", parent });
      // A recovered branch may be waiting for this very node: putting it
      // below that branch would close a loop. The tree shows the branch's
      // first node as having no parent, so this follows the stored ones.
      const parentOf = new Map(
        records.flatMap((record) => {
          const parsed = parseTreeRecord(record);
          return parsed?.kind === "node"
            ? [[parsed.data.id, parsed.data.parent] as const]
            : [];
        }),
      );
      const seen = new Set<string>();
      for (
        let at: string | null = parent;
        at !== null && !seen.has(at);
        at = parentOf.get(at) ?? null
      ) {
        if (at === node) return err({ kind: "cycle", node, parent });
        seen.add(at);
      }
      return above.prunedBy === null
        ? add
        : err({ kind: "branch_pruned", prunedBy: above.prunedBy });
    }
    case "editNode": {
      const { node, expected } = command;
      const old = nodes.get(node);
      if (old === undefined) return err({ kind: "node_not_found", node });
      const current = { direction: old.direction, text: old.text };
      const next = {
        direction: command.direction ?? expected.direction,
        text: command.text ?? expected.text,
      };
      const same = (a: NodeWriting, b: NodeWriting) =>
        a.direction === b.direction && a.text === b.text;
      if (same(current, next)) return ok(null);
      if (!same(current, expected)) return err({ kind: "stale_edit", current });
      const id = nodeRecordId(treeId, node);
      return save(id, "node", { ...fieldsOf(id), ...next });
    }
    case "labelNode": {
      const { node, label, expected } = command;
      const old = nodes.get(node);
      if (old === undefined) return err({ kind: "node_not_found", node });
      if (old.label === label) return ok(null);
      if (old.label !== expected) {
        return err({ kind: "stale_edit", current: { label: old.label } });
      }
      const id = labelRecordId(treeId, node);
      return save(id, "label", {
        ...fieldsOf(id),
        version: 1,
        label,
      } satisfies LabelData);
    }
    case "pruneBranch": {
      const { node } = command;
      if (!nodes.has(node)) return err({ kind: "node_not_found", node });
      if (tree.removed) return err({ kind: "tree_removed", tree: treeId });
      return mark(prunedRecordId(treeId, node), "pruned", branchOf(tree, node));
    }
    case "restoreBranch": {
      const { node } = command;
      if (!nodes.has(node)) return err({ kind: "node_not_found", node });
      return unmark(prunedRecordId(treeId, node));
    }
  }
}
