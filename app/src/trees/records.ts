/**
 * What a story tree keeps (`docs/rebuild/story-trees.md`), in the
 * `treeRecords` collection:
 *
 *     <tree>/tree             TreeData: its title
 *     <tree>/node/<node>      NodeData: one direction and the text it got
 *     <tree>/label/<node>     LabelData: the name the writer gave a node
 *     <tree>/removed          MarkerData: the tree is removed
 *     <tree>/pruned/<node>    MarkerData: this node and all below it are pruned
 *     <tree>/copy/<hash>      CopyData: an edit that lost to another device's
 *
 * Each node is its own record, so two devices adding to one tree never write
 * the same record. Removing and pruning are markers beside what they hide,
 * so they never compete with an edit to it, and undoing one deletes only the
 * marker. A label is a record of its own for the same reason.
 *
 * Nothing in a tree is canon, and nothing here is deleted because it can't be
 * read. `readTrees` shows whatever sync has brought so far: a node whose
 * parent is missing, or in a cycle, starts a recovered branch, and every
 * oddity is a `TreeProblem`. A record of a kind or version this build doesn't
 * know is returned in `unread`, and no command overwrites one.
 */

import type { JsonValue, StoredTreeRecord } from "../storage/types";
import { canonicalJson, hashRecord } from "../sync/state";

export const TREE_RECORD_VERSION = 1;

export type TreeData = {
  version: 1;
  id: string;
  title: string;
  /** Epoch milliseconds. Orders trees; never decides which edit wins. */
  createdAt: number;
};

export type NodeData = {
  version: 1;
  id: string;
  /** The node it continues from; null for a first node. */
  parent: string | null;
  /** What the writer asked for. */
  direction: string;
  /** What came back, or what the writer wrote. */
  text: string;
  /** Epoch milliseconds. Orders siblings. */
  createdAt: number;
};

/** What the writer calls a node in the tree. */
export type LabelData = {
  version: 1;
  /** Empty once the writer goes back to the name it has by itself. */
  label: string;
};

/** What a removal or a prune hid. */
export type MarkerData = {
  version: 1;
  /**
   * The nodes it hid when it was made. One it hides that isn't listed came
   * later, from a device that hadn't seen it, and is reported.
   */
  nodes: string[];
};

/** An edit that lost to another device's, kept whole. */
export type CopyData = {
  version: 1;
  /** The ID of the record edited on both devices. */
  of: string;
  kind: string;
  data: JsonValue;
};

export const treeRecordId = (tree: string) => `${tree}/tree`;
export const nodeRecordId = (tree: string, node: string) =>
  `${tree}/node/${node}`;
export const labelRecordId = (tree: string, node: string) =>
  `${tree}/label/${node}`;
export const removedRecordId = (tree: string) => `${tree}/removed`;
export const prunedRecordId = (tree: string, node: string) =>
  `${tree}/pruned/${node}`;

/** A stored record this build can read. */
export type TreeRecord =
  | { readonly kind: "tree"; readonly data: TreeData }
  | { readonly kind: "node"; readonly data: NodeData }
  | {
      readonly kind: "label";
      readonly node: string;
      readonly data: LabelData;
    }
  | { readonly kind: "removed"; readonly data: MarkerData }
  | {
      readonly kind: "pruned";
      readonly node: string;
      readonly data: MarkerData;
    }
  | { readonly kind: "copy"; readonly data: CopyData };

type Fields = { readonly [key: string]: JsonValue };

function isFields(value: JsonValue): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `record`, or null when it is of a kind, version or shape not known here. */
export function parseTreeRecord(record: StoredTreeRecord): TreeRecord | null {
  const { id, treeId, kind, data } = record;
  if (!isFields(data) || data.version !== TREE_RECORD_VERSION) return null;
  const { createdAt, nodes } = data;
  // Fields this version doesn't name are allowed: edits keep them.
  switch (kind) {
    case "tree":
      return id === treeRecordId(treeId) &&
        data.id === treeId &&
        typeof data.title === "string" &&
        typeof createdAt === "number"
        ? {
            kind,
            data: { version: 1, id: treeId, title: data.title, createdAt },
          }
        : null;
    case "node": {
      const { id: node, parent, direction, text } = data;
      return typeof node === "string" &&
        id === nodeRecordId(treeId, node) &&
        (parent === null || typeof parent === "string") &&
        typeof direction === "string" &&
        typeof text === "string" &&
        typeof createdAt === "number"
        ? {
            kind,
            data: { version: 1, id: node, parent, direction, text, createdAt },
          }
        : null;
    }
    case "label": {
      const node = idAfter(labelRecordId(treeId, ""), id);
      return node !== null && typeof data.label === "string"
        ? { kind, node, data: { version: 1, label: data.label } }
        : null;
    }
    case "removed":
    case "pruned": {
      if (!Array.isArray(nodes)) return null;
      const listed = nodes.filter((node) => typeof node === "string");
      if (listed.length !== nodes.length) return null;
      const marker: MarkerData = { version: 1, nodes: listed };
      if (kind === "removed") {
        return id === removedRecordId(treeId) ? { kind, data: marker } : null;
      }
      const node = idAfter(prunedRecordId(treeId, ""), id);
      return node === null ? null : { kind, node, data: marker };
    }
    case "copy":
      return typeof data.of === "string" &&
        typeof data.kind === "string" &&
        data.data !== undefined
        ? {
            kind,
            data: { version: 1, of: data.of, kind: data.kind, data: data.data },
          }
        : null;
    default:
      return null;
  }
}

const idAfter = (prefix: string, id: string): string | null =>
  id.startsWith(prefix) && id.length > prefix.length
    ? id.slice(prefix.length)
    : null;

/**
 * The record that keeps `local`, an edit about to be replaced by another
 * device's `server` revision (null when that is a delete), or null when
 * nothing the writer wrote would be lost. Its ID comes from its content, so
 * keeping the same edit twice, or on two devices, makes one copy.
 */
export async function keptEdit(
  local: StoredTreeRecord,
  server: StoredTreeRecord | null,
): Promise<StoredTreeRecord | null> {
  const parsed = parseTreeRecord(local);
  // A marker holds no writing, and a copy is never edited.
  if (
    parsed?.kind === "removed" ||
    parsed?.kind === "pruned" ||
    parsed?.kind === "copy"
  ) {
    return null;
  }
  const { id, treeId, kind, data, updatedAt } = local;
  if (
    server !== null &&
    server.treeId === treeId &&
    server.kind === kind &&
    canonicalJson(server.data) === canonicalJson(data)
  ) {
    return null;
  }
  const kept = { version: 1, of: id, kind, data } satisfies CopyData;
  return {
    id: `${treeId}/copy/${await hashRecord(kept)}`,
    treeId,
    kind: "copy",
    data: kept,
    updatedAt,
  };
}

// ----------------------------------------------------------------- reading

export interface TreeNode {
  readonly id: string;
  /**
   * The node it hangs from here: null for a first node, and for one that
   * starts a recovered branch.
   */
  readonly parent: string | null;
  /** Its stored parent is missing or in a cycle, so it starts a branch here. */
  readonly recovered: boolean;
  readonly direction: string;
  readonly text: string;
  /** The name the writer gave it; empty when they gave none. */
  readonly label: string;
  readonly createdAt: number;
  readonly updatedAt: number;
  /** The nearest pruned node, itself or above it, that hides this one. */
  readonly prunedBy: string | null;
}

/** The writing in an edit that lost to another device's. */
export type KeptWriting =
  | {
      readonly kind: "node";
      readonly node: string;
      readonly direction: string;
      readonly text: string;
    }
  | { readonly kind: "tree"; readonly title: string }
  | { readonly kind: "label"; readonly node: string; readonly label: string }
  /** From a record this build can't read. */
  | { readonly kind: "unknown"; readonly data: JsonValue };

/** Something sync brought that commands on one device can't make. */
export type TreeProblem =
  /** Nodes arrived without the tree's own record, or it can't be read. */
  | { readonly kind: "tree_record_missing" }
  | {
      readonly kind: "parent_missing";
      readonly node: string;
      readonly parent: string;
    }
  /** Each node's parent is the next one's; the first starts the branch. */
  | { readonly kind: "cycle"; readonly nodes: readonly string[] }
  | { readonly kind: "added_to_removed_tree"; readonly node: string }
  | {
      readonly kind: "added_to_pruned_branch";
      readonly node: string;
      readonly prunedBy: string;
    }
  | {
      readonly kind: "edited_twice";
      /** The record edited on both devices. */
      readonly record: string;
      /** The record that keeps the edit that lost. */
      readonly copy: string;
      readonly kept: KeptWriting;
    };

export interface StoryTree {
  readonly id: string;
  /** Null when the tree's own record is missing. */
  readonly title: string | null;
  readonly createdAt: number;
  readonly removed: boolean;
  /**
   * Every node, pruned ones included, each after its parent and followed by
   * everything below it. Siblings are oldest first.
   */
  readonly nodes: readonly TreeNode[];
  readonly problems: readonly TreeProblem[];
}

export interface StoryTrees {
  /** Every tree, removed ones included, oldest first. */
  readonly trees: readonly StoryTree[];
  /** Records of a kind, version or shape this build doesn't know. */
  readonly unread: readonly StoredTreeRecord[];
}

type Dated = { readonly id: string; readonly createdAt: number };
const oldestFirst = (a: Dated, b: Dated) =>
  a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The trees `records` hold. Never fails: what can't be read is returned. */
export function readTrees(records: readonly StoredTreeRecord[]): StoryTrees {
  const groups = new Map<string, Group>();
  const unread: StoredTreeRecord[] = [];
  for (const stored of records) {
    const parsed = parseTreeRecord(stored);
    if (parsed === null) {
      unread.push(stored);
      continue;
    }
    let group = groups.get(stored.treeId);
    if (group === undefined) {
      group = {
        tree: null,
        nodes: [],
        labels: new Map(),
        removed: null,
        pruned: [],
        copies: [],
      };
      groups.set(stored.treeId, group);
    }
    switch (parsed.kind) {
      case "tree":
        group.tree = parsed.data;
        break;
      case "node":
        group.nodes.push({ ...parsed.data, updatedAt: stored.updatedAt });
        break;
      case "label":
        group.labels.set(parsed.node, parsed.data.label);
        break;
      case "removed":
        group.removed = new Set(parsed.data.nodes);
        break;
      case "pruned":
        group.pruned.push([parsed.node, new Set(parsed.data.nodes)]);
        break;
      case "copy":
        group.copies.push({ id: stored.id, treeId: stored.treeId, ...parsed });
        break;
    }
  }
  const trees = [...groups].flatMap(([id, group]) =>
    // Markers alone are not a tree: what they hide has yet to arrive.
    group.tree !== null || group.nodes.length > 0 || group.copies.length > 0
      ? [readTree(id, group)]
      : [],
  );
  return { trees: trees.sort(oldestFirst), unread };
}

type StoredNode = NodeData & { readonly updatedAt: number };

interface Group {
  tree: TreeData | null;
  /** The nodes the tree's removal lists; null while it isn't removed. */
  removed: ReadonlySet<string> | null;
  readonly nodes: StoredNode[];
  readonly labels: Map<string, string>;
  /** Pruned nodes, each with the nodes its marker lists. */
  readonly pruned: [string, ReadonlySet<string>][];
  readonly copies: {
    readonly id: string;
    readonly treeId: string;
    readonly data: CopyData;
  }[];
}

function readTree(id: string, group: Group): StoryTree {
  const problems: TreeProblem[] = [];
  if (group.tree === null) problems.push({ kind: "tree_record_missing" });
  const stored = [...group.nodes].sort(oldestFirst);
  const byId = new Map(stored.map((node) => [node.id, node]));

  const recovered = new Set<string>();
  for (const { id: node, parent } of stored) {
    if (parent !== null && !byId.has(parent)) {
      recovered.add(node);
      problems.push({ kind: "parent_missing", node, parent });
    }
  }
  for (const nodes of cycles(stored, byId)) {
    recovered.add(nodes[0] as string);
    problems.push({ kind: "cycle", nodes });
  }

  const below = new Map<string | null, StoredNode[]>();
  for (const node of stored) {
    const parent = recovered.has(node.id) ? null : node.parent;
    const siblings = below.get(parent);
    if (siblings) siblings.push(node);
    else below.set(parent, [node]);
  }

  const pruned = new Map(group.pruned);
  const hiders = new Map<string, string | null>();
  const nodes: TreeNode[] = [];
  // A stack, not recursion: a long path would overflow the call stack.
  const waiting = [...(below.get(null) ?? [])].reverse();
  for (let node = waiting.pop(); node !== undefined; node = waiting.pop()) {
    const { version: _, ...fields } = node;
    const parent = recovered.has(node.id) ? null : node.parent;
    const above = parent === null ? null : (hiders.get(parent) ?? null);
    const prunedBy = pruned.has(node.id) ? node.id : above;
    hiders.set(node.id, prunedBy);
    nodes.push({
      ...fields,
      label: group.labels.get(node.id) ?? "",
      parent,
      recovered: recovered.has(node.id),
      prunedBy,
    });
    if (group.removed && !group.removed.has(node.id)) {
      problems.push({ kind: "added_to_removed_tree", node: node.id });
    }
    if (
      prunedBy !== null &&
      prunedBy !== node.id &&
      !pruned.get(prunedBy)?.has(node.id)
    ) {
      problems.push({
        kind: "added_to_pruned_branch",
        node: node.id,
        prunedBy,
      });
    }
    waiting.push(...[...(below.get(node.id) ?? [])].reverse());
  }

  for (const { id: copy, treeId, data } of group.copies) {
    problems.push({
      kind: "edited_twice",
      record: data.of,
      copy,
      kept: keptWriting(treeId, data),
    });
  }
  return {
    id,
    title: group.tree?.title ?? null,
    createdAt: group.tree?.createdAt ?? stored[0]?.createdAt ?? 0,
    removed: group.removed !== null,
    nodes,
    problems,
  };
}

function keptWriting(treeId: string, copy: CopyData): KeptWriting {
  const { of: id, kind, data } = copy;
  const parsed = parseTreeRecord({ id, treeId, kind, data, updatedAt: 0 });
  if (parsed?.kind === "node") {
    const { id: node, direction, text } = parsed.data;
    return { kind: "node", node, direction, text };
  }
  if (parsed?.kind === "tree") {
    return { kind: "tree", title: parsed.data.title };
  }
  if (parsed?.kind === "label") {
    return { kind: "label", node: parsed.node, label: parsed.data.label };
  }
  return { kind: "unknown", data };
}

/**
 * Every cycle of parents among `nodes`, each starting at its oldest node, so
 * every device recovers it the same way.
 */
function cycles(
  nodes: readonly StoredNode[],
  byId: ReadonlyMap<string, StoredNode>,
): string[][] {
  const found: string[][] = [];
  const done = new Set<string>();
  for (const start of nodes) {
    const path: StoredNode[] = [];
    const onPath = new Set<string>();
    let node: StoredNode | undefined = start;
    while (node !== undefined && !done.has(node.id) && !onPath.has(node.id)) {
      path.push(node);
      onPath.add(node.id);
      node = node.parent === null ? undefined : byId.get(node.parent);
    }
    if (node !== undefined && onPath.has(node.id)) {
      const cycle = path.slice(path.indexOf(node));
      const oldest = [...cycle].sort(oldestFirst)[0] as StoredNode;
      const at = cycle.indexOf(oldest);
      found.push(
        [...cycle.slice(at), ...cycle.slice(0, at)].map(({ id }) => id),
      );
    }
    for (const id of onPath) done.add(id);
  }
  return found;
}

/** `node` and everything below it, as the tree shows it. */
export function branchOf(tree: StoryTree, node: string): string[] {
  const branch = new Set([node]);
  // Every node comes after its parent.
  for (const { id, parent } of tree.nodes) {
    if (parent !== null && branch.has(parent)) branch.add(id);
  }
  return [...branch];
}
