import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync, type ResultAsync } from "neverthrow";
import { openIndexedDbStorage } from "../storage/indexeddb";
import { failure } from "../storage/internal";
import { createMemoryStorage } from "../storage/memory";
import type {
  JsonValue,
  StorageAdapter,
  StoredTreeRecord,
} from "../storage/types";
import { createConnectedStorage } from "../workspace/connected-storage";
import { createStorageConnection } from "../workspace/connection";
import {
  nodeRecordId,
  readTrees,
  type TreeNode,
  treeRecordId,
} from "./records";
import {
  loadTree,
  loadTrees,
  type RecordWriting,
  runTreeCommand,
  type TreeCommand,
  type TreeStoreError,
} from "./store";

const ADAPTERS: [string, () => Promise<StorageAdapter>][] = [
  ["memory", async () => createMemoryStorage()],
  [
    "IndexedDB",
    async () =>
      (
        await openIndexedDbStorage({ name: "world", factory: new IDBFactory() })
      )._unsafeUnwrap(),
  ],
];

const value = async <T, E>(result: ResultAsync<T, E>) =>
  (await result)._unsafeUnwrap();

const add = (
  node: string,
  parent: string | null = null,
  tree = "t",
): TreeCommand => ({
  type: "addNode",
  tree,
  node,
  parent,
  direction: `Ask ${node}`,
  text: `Text ${node}`,
});

/** A tree with two first nodes: a (b (c), d) and e. */
async function grown(storage: StorageAdapter) {
  let now = 1;
  for (const command of [
    { type: "createTree", tree: "t", title: "Drowned city" } as const,
    add("a"),
    add("b", "a"),
    add("c", "b"),
    add("d", "a"),
    add("e"),
  ]) {
    await value(runTreeCommand(storage, command, now++));
  }
}

describe.each(ADAPTERS)("story tree commands over %s", (_, open) => {
  /** Runs a command that must be refused, and checks nothing was written. */
  async function refused(
    storage: StorageAdapter,
    command: TreeCommand,
  ): Promise<TreeStoreError> {
    const before = await value(storage.dump());
    const tombstones = await value(storage.treeRecords.listTombstones());
    const error = (
      await runTreeCommand(storage, command, 999)
    )._unsafeUnwrapErr();
    expect(await value(storage.dump())).toEqual(before);
    expect(await value(storage.treeRecords.listTombstones())).toEqual(
      tombstones,
    );
    return error;
  }

  test("creates, renames, removes and restores a tree with no nodes", async () => {
    const storage = await open();
    const created = await value(
      runTreeCommand(
        storage,
        { type: "createTree", tree: "t", title: "Untitled" },
        1,
      ),
    );
    expect(created).toEqual({
      id: "t",
      title: "Untitled",
      createdAt: 1,
      removed: false,
      nodes: [],
      problems: [],
    });
    const renamed = await value(
      runTreeCommand(
        storage,
        {
          type: "renameTree",
          tree: "t",
          title: "Drowned city",
          expected: "Untitled",
        },
        2,
      ),
    );
    expect(renamed).toEqual({ ...created, title: "Drowned city" });
    const removed = await value(
      runTreeCommand(storage, { type: "removeTree", tree: "t" }, 3),
    );
    expect(removed).toEqual({ ...renamed, removed: true });
    expect(await value(loadTree(storage, "t"))).toEqual(removed);
    expect(
      await value(
        runTreeCommand(storage, { type: "restoreTree", tree: "t" }, 4),
      ),
    ).toEqual(renamed);
    expect(await value(loadTrees(storage))).toEqual({
      trees: [renamed],
      unread: [],
    });
    storage.close();
  });

  test("adds several first nodes and branches, each after its parent", async () => {
    const storage = await open();
    await grown(storage);
    const tree = await value(loadTree(storage, "t"));
    expect(tree.nodes.map((n) => [n.id, n.parent])).toEqual([
      ["a", null],
      ["b", "a"],
      ["c", "b"],
      ["d", "a"],
      ["e", null],
    ]);
    expect(tree.nodes[1]).toEqual({
      id: "b",
      parent: "a",
      recovered: false,
      direction: "Ask b",
      text: "Text b",
      label: "",
      createdAt: 3,
      updatedAt: 3,
      prunedBy: null,
    });
    expect(tree.problems).toEqual([]);
    storage.close();
  });

  test("edits a node's direction or text, keeping fields a later build added", async () => {
    const storage = await open();
    await grown(storage);
    const id = nodeRecordId("t", "b");
    const stored = await value(storage.treeRecords.load(id));
    await value(
      storage.treeRecords.save({
        ...stored,
        data: { ...(stored.data as object), label: "The gate" },
      }),
    );
    await value(
      runTreeCommand(
        storage,
        {
          type: "editNode",
          tree: "t",
          node: "b",
          expected: { direction: "Ask b", text: "Text b" },
          text: "By hand",
        },
        9,
      ),
    );
    await value(
      runTreeCommand(
        storage,
        {
          type: "editNode",
          tree: "t",
          node: "b",
          expected: { direction: "Ask b", text: "By hand" },
          direction: "Darker",
        },
        10,
      ),
    );
    expect(await value(storage.treeRecords.load(id))).toEqual({
      ...stored,
      data: {
        version: 1,
        id: "b",
        parent: "a",
        direction: "Darker",
        text: "By hand",
        createdAt: 3,
        label: "The gate",
      },
      updatedAt: 10,
    });
    storage.close();
  });

  test("a label is a record of its own: naming a node leaves the node byte for byte", async () => {
    const storage = await open();
    await grown(storage);
    const stored = await value(
      storage.treeRecords.load(nodeRecordId("t", "b")),
    );
    const label = (label: string, expected: string) =>
      ({ type: "labelNode", tree: "t", node: "b", label, expected }) as const;
    const labelIn = (tree: { nodes: readonly TreeNode[] }) =>
      tree.nodes.find((n) => n.id === "b")?.label;
    const named = await value(
      runTreeCommand(storage, label("The bells", ""), 20),
    );
    expect(labelIn(named)).toBe("The bells");
    // Asked for again after a lost answer, it is already done.
    await value(runTreeCommand(storage, label("The bells", ""), 21));
    expect(await refused(storage, label("Else", "Not that"))).toEqual({
      kind: "stale_edit",
      current: { label: "The bells" },
    });
    expect(
      await refused(storage, { ...label("X", ""), node: "nowhere" }),
    ).toEqual({ kind: "node_not_found", node: "nowhere" });
    expect(
      await value(storage.treeRecords.load(nodeRecordId("t", "b"))),
    ).toEqual(stored);
    const plain = await value(
      runTreeCommand(storage, label("", "The bells"), 22),
    );
    expect(labelIn(plain)).toBe("");
    storage.close();
  });

  test("prunes a branch and restores it, leaving its nodes byte for byte", async () => {
    const storage = await open();
    await grown(storage);
    const before = await value(storage.treeRecords.list());
    const prune = async (node: string, type: TreeCommand["type"]) =>
      (
        await value(
          runTreeCommand(storage, { type, tree: "t", node } as TreeCommand, 9),
        )
      ).nodes.map((n) => n.prunedBy);
    expect(await prune("c", "pruneBranch")).toEqual([
      null,
      null,
      "c",
      null,
      null,
    ]);
    expect(await prune("b", "pruneBranch")).toEqual([
      null,
      "b",
      "c",
      null,
      null,
    ]);
    // The branch below that was pruned on its own stays pruned.
    expect(await prune("b", "restoreBranch")).toEqual([
      null,
      null,
      "c",
      null,
      null,
    ]);
    await prune("c", "restoreBranch");
    expect(await value(storage.treeRecords.list())).toEqual(before);
    expect((await value(loadTree(storage, "t"))).problems).toEqual([]);
    storage.close();
  });

  test("refuses what it can't do without writing anything", async () => {
    const storage = await open();
    await grown(storage);
    expect(await refused(storage, add("x", "gone"))).toEqual({
      kind: "missing_parent",
      parent: "gone",
    });
    expect(await refused(storage, add("x", "x"))).toEqual({
      kind: "cycle",
      node: "x",
      parent: "x",
    });
    expect(await refused(storage, add("b", "a"))).toEqual({
      kind: "already_exists",
      id: "b",
    });
    expect(await refused(storage, add("a/b"))).toEqual({
      kind: "invalid_id",
      id: "a/b",
    });
    expect(await refused(storage, add("x", null, "none"))).toEqual({
      kind: "tree_not_found",
      tree: "none",
    });
    expect(
      await refused(storage, { type: "createTree", tree: "t", title: "Again" }),
    ).toEqual({ kind: "already_exists", id: "t" });
    expect(
      await refused(storage, {
        type: "renameTree",
        tree: "t",
        title: "Mine",
        expected: "An older title",
      }),
    ).toEqual({ kind: "stale_edit", current: { title: "Drowned city" } });
    expect(
      await refused(storage, {
        type: "editNode",
        tree: "t",
        node: "b",
        expected: { direction: "Ask b", text: "Older text" },
        text: "Mine",
      }),
    ).toEqual({
      kind: "stale_edit",
      current: { direction: "Ask b", text: "Text b" },
    });
    for (const type of ["pruneBranch", "restoreBranch"] as const) {
      expect(await refused(storage, { type, tree: "t", node: "x" })).toEqual({
        kind: "node_not_found",
        node: "x",
      });
    }

    await value(
      runTreeCommand(storage, { type: "pruneBranch", tree: "t", node: "b" }),
    );
    expect(await refused(storage, add("x", "c"))).toEqual({
      kind: "branch_pruned",
      prunedBy: "b",
    });
    await value(runTreeCommand(storage, { type: "removeTree", tree: "t" }));
    expect(await refused(storage, add("x"))).toEqual({
      kind: "tree_removed",
      tree: "t",
    });
    storage.close();
  });

  test("refuses a node that would close a loop with a branch waiting for it", async () => {
    const storage = await open();
    await grown(storage);
    // Sync brought `y` (below `x`) before `x`.
    const y = await value(storage.treeRecords.load(nodeRecordId("t", "e")));
    await value(
      storage.treeRecords.save({
        ...y,
        id: nodeRecordId("t", "y"),
        data: { ...(y.data as object), id: "y", parent: "x" },
      }),
    );
    await value(runTreeCommand(storage, add("z", "y"), 20));
    expect(await refused(storage, add("x", "z"))).toEqual({
      kind: "cycle",
      node: "x",
      parent: "z",
    });
    const tree = await value(runTreeCommand(storage, add("x", "a"), 21));
    expect(tree.problems).toEqual([]);
    expect(tree.nodes.find((n) => n.id === "y")).toMatchObject({
      parent: "x",
      recovered: false,
    });
    storage.close();
  });

  /** Stores an edit another device made to `of`, as sync keeps the loser. */
  async function lostEdit(
    storage: StorageAdapter,
    of: string,
    change: { [key: string]: JsonValue },
  ) {
    const record = await value(storage.treeRecords.load(of));
    const copy = {
      id: "t/copy/1",
      treeId: "t",
      kind: "copy",
      data: {
        version: 1,
        of,
        kind: record.kind,
        data: { ...(record.data as object), ...change },
      },
      updatedAt: 5,
    };
    await value(storage.treeRecords.save(copy));
    return copy.id;
  }
  const B = { direction: "Ask b", text: "Text b" };
  const THEIRS = { direction: "Ask b", text: "From the phone" };
  const settle = (
    copy: string,
    wanted: RecordWriting,
    expected: RecordWriting | null = B,
  ): TreeCommand => ({ type: "settleCopy", tree: "t", copy, expected, wanted });

  test("dismisses another device's text when this one is kept", async () => {
    const storage = await open();
    await grown(storage);
    const before = await value(storage.treeRecords.list());
    const copy = await lostEdit(storage, nodeRecordId("t", "b"), {
      text: THEIRS.text,
    });
    expect((await value(loadTree(storage, "t"))).problems).toHaveLength(1);
    const tree = await value(runTreeCommand(storage, settle(copy, B), 9));
    expect(tree.problems).toEqual([]);
    // Only the copy went: the node's own record wasn't written.
    expect(await value(storage.treeRecords.list())).toEqual(before);
    // The same command again, as after a lost answer.
    await value(runTreeCommand(storage, settle(copy, B), 10));
    expect(await value(storage.treeRecords.list())).toEqual(before);
    storage.close();
  });

  test("takes another device's text, with fields a later build added", async () => {
    const storage = await open();
    await grown(storage);
    const id = nodeRecordId("t", "b");
    const copy = await lostEdit(storage, id, { text: THEIRS.text, label: "x" });
    const tree = await value(runTreeCommand(storage, settle(copy, THEIRS), 9));
    expect(tree.problems).toEqual([]);
    expect(tree.nodes.find((n) => n.id === "b")).toMatchObject(THEIRS);
    expect(await value(storage.treeRecords.load(id))).toMatchObject({
      data: { parent: "a", text: THEIRS.text, label: "x" },
      updatedAt: 9,
    });
    await value(runTreeCommand(storage, settle(copy, THEIRS), 10));
    storage.close();
  });

  test("takes another device's title, and puts back a node deleted here", async () => {
    const storage = await open();
    await grown(storage);
    const title = await lostEdit(storage, treeRecordId("t"), {
      title: "Bells",
    });
    const renamed = await value(
      runTreeCommand(
        storage,
        settle(title, { title: "Bells" }, { title: "Drowned city" }),
      ),
    );
    expect(renamed).toMatchObject({ title: "Bells", problems: [] });

    const id = nodeRecordId("t", "b");
    const copy = await lostEdit(storage, id, { text: THEIRS.text });
    await value(storage.treeRecords.delete(id));
    const tree = await value(
      runTreeCommand(storage, settle(copy, THEIRS, null)),
    );
    expect(tree.problems).toEqual([]);
    expect(tree.nodes.map((n) => [n.id, n.parent])).toContainEqual(["b", "a"]);
    storage.close();
  });

  test("refuses a choice made on texts that have changed since", async () => {
    const storage = await open();
    await grown(storage);
    const copy = await lostEdit(storage, nodeRecordId("t", "b"), {
      text: THEIRS.text,
    });
    const older = { direction: "Ask b", text: "Older text" };
    expect(await refused(storage, settle(copy, THEIRS, older))).toEqual({
      kind: "stale_edit",
      current: B,
    });
    const neither = { direction: "", text: "Neither of them" };
    expect(await refused(storage, settle(copy, neither))).toEqual({
      kind: "copy_not_found",
      copy,
    });
    expect(await refused(storage, settle("t/copy/2", THEIRS))).toEqual({
      kind: "copy_not_found",
      copy: "t/copy/2",
    });
    expect(await refused(storage, settle(nodeRecordId("t", "b"), B))).toEqual({
      kind: "unsupported_record",
      id: "t/node/b",
    });
    storage.close();
  });

  test("text still being written when its node is hidden is kept", async () => {
    const storage = await open();
    await grown(storage);
    await value(
      runTreeCommand(storage, { type: "pruneBranch", tree: "t", node: "b" }),
    );
    await value(runTreeCommand(storage, { type: "removeTree", tree: "t" }));
    const tree = await value(
      runTreeCommand(storage, {
        type: "editNode",
        tree: "t",
        node: "c",
        expected: { direction: "Ask c", text: "Text c" },
        text: "Text c, and the rest",
      }),
    );
    expect(tree.nodes.find((n) => n.id === "c")?.text).toBe(
      "Text c, and the rest",
    );
    storage.close();
  });

  test("records of an unknown kind or version are returned and never overwritten", async () => {
    const storage = await open();
    await grown(storage);
    const unknown: StoredTreeRecord[] = [
      {
        id: "t/node/new",
        treeId: "t",
        kind: "node",
        data: { version: 2, id: "new", parts: ["later"] },
        updatedAt: 1,
      },
      {
        id: "t/removed",
        treeId: "t",
        kind: "removed",
        data: { version: 2 },
        updatedAt: 1,
      },
      {
        id: "t/settings",
        treeId: "t",
        kind: "settings",
        data: { world: true },
        updatedAt: 1,
      },
      {
        id: "other/anything",
        treeId: "other",
        kind: "link",
        data: null,
        updatedAt: 1,
      },
    ];
    for (const record of unknown) await value(storage.treeRecords.save(record));
    const read = await value(loadTrees(storage));
    const byId = (records: readonly StoredTreeRecord[]) =>
      [...records].sort((a, b) => (a.id < b.id ? -1 : 1));
    expect(byId(read.unread)).toEqual(byId(unknown));
    expect(read.trees.map((t) => [t.id, t.nodes.length])).toEqual([["t", 5]]);

    expect(await refused(storage, add("new"))).toEqual({
      kind: "already_exists",
      id: "new",
    });
    for (const type of ["removeTree", "restoreTree"] as const) {
      expect(await refused(storage, { type, tree: "t" })).toEqual({
        kind: "unsupported_record",
        id: "t/removed",
      });
    }
    await value(runTreeCommand(storage, add("f", "e")));
    for (const record of unknown) {
      expect(await value(storage.treeRecords.load(record.id))).toEqual(record);
    }
    storage.close();
  });
});

test("a command retried after a lost answer finds its own write", async () => {
  const backing = createMemoryStorage();
  let lose = false;
  const lossy: StorageAdapter = {
    ...backing,
    // Reconnecting closes the old adapter, which here is the same one.
    close() {},
    batch: (writes) =>
      backing.batch(writes).andThen((saved) => {
        if (!lose) return okAsync(saved);
        lose = false;
        return errAsync(
          failure({ operation: "save" }, new Error("lost after the commit")),
        );
      }),
  };
  const storage = createConnectedStorage(
    createStorageConnection(lossy, () => okAsync(lossy)),
    false,
  );
  for (const command of [
    { type: "createTree", tree: "t", title: "T" } as const,
    add("a"),
    { type: "pruneBranch", tree: "t", node: "a" } as const,
    { type: "restoreBranch", tree: "t", node: "a" } as const,
  ]) {
    lose = true;
    await value(runTreeCommand(storage, command, 5));
    expect(lose).toBe(false);
  }
  expect((await value(loadTree(storage, "t"))).nodes).toHaveLength(1);
});

test("a read-only tab can read a tree and not change it", async () => {
  const backing = createMemoryStorage();
  await grown(backing);
  const storage = createConnectedStorage(
    createStorageConnection(backing, () => okAsync(backing)),
    true,
  );
  expect((await value(loadTree(storage, "t"))).nodes).toHaveLength(5);
  expect((await runTreeCommand(storage, add("x")))._unsafeUnwrapErr()).toEqual({
    kind: "read_only",
    operation: "save",
    collection: "treeRecords",
  });
});

test("a path of 20,000 nodes reads without overflowing the stack", () => {
  const records = Array.from({ length: 20_000 }, (_, i): StoredTreeRecord => {
    const id = `n${i}`;
    return {
      id: nodeRecordId("t", id),
      treeId: "t",
      kind: "node",
      data: {
        version: 1,
        id,
        parent: i === 0 ? null : `n${i - 1}`,
        direction: "",
        text: "",
        createdAt: i,
      },
      updatedAt: i,
    };
  });
  const [tree] = readTrees(records).trees;
  expect(tree?.nodes).toHaveLength(20_000);
  expect(tree?.nodes.at(-1)?.parent).toBe("n19998");
  expect(tree?.title).toBeNull();
  expect(tree?.problems).toEqual([{ kind: "tree_record_missing" }]);
  expect(records.some((r) => r.id === treeRecordId("t"))).toBe(false);
});
