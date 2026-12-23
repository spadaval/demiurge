/** Story trees whose records were written on two devices. */
import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import type { Result } from "neverthrow";
import { openIndexedDbStorage } from "../storage/indexeddb";
import { createMemoryStorage } from "../storage/memory";
import type {
  JsonValue,
  StorageAdapter,
  StoredTreeRecord,
} from "../storage/types";
import { createExchange } from "../test/exchange";
import { type KeptWriting, nodeRecordId, type StoryTree } from "./records";
import { loadTree, loadTrees, runTreeCommand, type TreeCommand } from "./store";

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

const ok = async <T, E>(result: PromiseLike<Result<T, E>>): Promise<T> =>
  (await result)._unsafeUnwrap();

interface Device {
  readonly storage: StorageAdapter;
  run(command: TreeCommand, now?: number): Promise<StoryTree>;
  tree(): Promise<StoryTree>;
}

const node = (id: string, parent: string | null, text = id): TreeCommand => ({
  type: "addNode",
  tree: "t",
  node: id,
  parent,
  direction: `Ask ${id}`,
  text,
});

const edit = (id: string, from: string, text: string): TreeCommand => ({
  type: "editNode",
  tree: "t",
  node: id,
  expected: { direction: `Ask ${id}`, text: from },
  text,
});

/** Two devices, both holding a tree with a node `a` and `b` below it. */
async function startedTogether(open: () => Promise<StorageAdapter>) {
  const device = async (): Promise<Device> => {
    const storage = await open();
    let clock = 10;
    return {
      storage,
      run: (command, now = clock++) =>
        ok(runTreeCommand(storage, command, now)),
      tree: () => ok(loadTree(storage, "t")),
    };
  };
  const laptop = await device();
  const phone = await device();
  await laptop.run({ type: "createTree", tree: "t", title: "Drowned city" }, 1);
  await laptop.run(node("a", null), 2);
  await laptop.run(node("b", "a"), 3);
  const exchange = createExchange(laptop.storage, phone.storage);
  await exchange();
  /** Gives each the other's changes, and checks they hold the same. */
  const converge = async () => {
    await exchange();
    expect(await ok(phone.storage.treeRecords.list())).toEqual(
      await ok(laptop.storage.treeRecords.list()),
    );
    expect(await phone.tree()).toEqual(await laptop.tree());
  };
  return { laptop, phone, converge };
}

describe.each(ADAPTERS)("story trees from two devices over %s", (_, open) => {
  test("nodes added to different branches, or the same one, are all kept", async () => {
    const { laptop, phone, converge } = await startedTogether(open);
    await laptop.run(node("l1", "a"));
    await laptop.run(node("l2", "l1"));
    await phone.run(node("p1", "b"));
    await phone.run(node("p2", "a"));
    await phone.run(node("p3", null));
    await converge();
    const tree = await laptop.tree();
    expect(tree.nodes.map((n) => n.id).sort()).toEqual(
      ["a", "b", "l1", "l2", "p1", "p2", "p3"].sort(),
    );
    expect(tree.problems).toEqual([]);
  });

  test("a node added to a tree the other device removed is kept and reported", async () => {
    const { laptop, phone, converge } = await startedTogether(open);
    await laptop.run({ type: "removeTree", tree: "t" });
    await phone.run(node("late", "b", "Written on the train"));
    await converge();
    const tree = await laptop.tree();
    expect(tree.removed).toBe(true);
    expect(tree.nodes.find((n) => n.id === "late")?.text).toBe(
      "Written on the train",
    );
    expect(tree.problems).toEqual([
      { kind: "added_to_removed_tree", node: "late" },
    ]);
    const restored = await phone.run({ type: "restoreTree", tree: "t" });
    expect(restored).toMatchObject({ removed: false, problems: [] });
    await converge();
    expect((await laptop.tree()).removed).toBe(false);
  });

  test("a node added below a branch the other device pruned is kept and reported", async () => {
    const { laptop, phone, converge } = await startedTogether(open);
    await laptop.run({ type: "pruneBranch", tree: "t", node: "a" });
    await phone.run(node("late", "b"));
    await phone.run(edit("b", "b", "Edited while it was pruned"));
    await converge();
    const tree = await phone.tree();
    expect(tree.problems).toEqual([
      { kind: "added_to_pruned_branch", node: "late", prunedBy: "a" },
    ]);
    expect(tree.nodes.find((n) => n.id === "b")).toMatchObject({
      text: "Edited while it was pruned",
      prunedBy: "a",
    });
  });

  test("a node delivered without its parent starts a recovered branch until the parent comes", async () => {
    const { laptop, phone, converge } = await startedTogether(open);
    await laptop.run(node("mid", "b"));
    await laptop.run(node("leaf", "mid", "The bell rings"));
    const mid = await ok(
      laptop.storage.treeRecords.load(nodeRecordId("t", "mid")),
    );
    await ok(laptop.storage.treeRecords.delete(mid.id));
    await converge();
    const tree = await phone.tree();
    expect(tree.nodes.find((n) => n.id === "leaf")).toMatchObject({
      parent: null,
      recovered: true,
      text: "The bell rings",
    });
    expect(tree.problems).toEqual([
      { kind: "parent_missing", node: "leaf", parent: "mid" },
    ]);
    // A recovered branch can be written on like any other.
    await phone.run(node("more", "leaf"));
    await ok(laptop.storage.treeRecords.save(mid));
    await converge();
    expect((await phone.tree()).problems).toEqual([]);
    expect((await phone.tree()).nodes.map((n) => n.id)).toEqual([
      "a",
      "b",
      "mid",
      "leaf",
      "more",
    ]);
  });

  test("nodes that arrive before their tree's own record load as an untitled tree", async () => {
    const { laptop, phone } = await startedTogether(open);
    const fresh = await open();
    for (const record of await ok(laptop.storage.treeRecords.list())) {
      if (record.kind === "node") await ok(fresh.treeRecords.save(record));
    }
    const { trees } = await ok(loadTrees(fresh));
    expect(trees).toMatchObject([
      { id: "t", title: null, problems: [{ kind: "tree_record_missing" }] },
    ]);
    expect(trees[0]?.nodes).toEqual((await phone.tree()).nodes);
    // If the record never comes, naming the tree makes one.
    expect(
      await ok(
        runTreeCommand(fresh, {
          type: "renameTree",
          tree: "t",
          title: "Found",
          expected: null,
        }),
      ),
    ).toMatchObject({ title: "Found", problems: [] });
  });

  test("a cycle formed by two devices is broken the same way on both, losing nothing", async () => {
    const { laptop, phone, converge } = await startedTogether(open);
    await laptop.run(node("c", "a"));
    await converge();
    // No command moves a node. A later build might: each device puts one
    // branch below the other.
    const move = async (device: Device, id: string, parent: string) => {
      const record = await ok(
        device.storage.treeRecords.load(nodeRecordId("t", id)),
      );
      await ok(
        device.storage.treeRecords.save({
          ...record,
          data: { ...(record.data as object), parent },
          updatedAt: 50,
        }),
      );
    };
    await move(laptop, "b", "c");
    await move(phone, "c", "b");
    await converge();
    const tree = await laptop.tree();
    expect(tree.nodes.map((n) => [n.id, n.parent, n.recovered])).toEqual([
      ["a", null, false],
      ["b", null, true],
      ["c", "b", false],
    ]);
    expect(tree.problems).toEqual([{ kind: "cycle", nodes: ["b", "c"] }]);
    // Commands on it still end.
    expect(
      (await laptop.run({ type: "pruneBranch", tree: "t", node: "b" })).nodes
        .filter((n) => n.prunedBy !== null)
        .map((n) => n.id),
    ).toEqual(["b", "c"]);
  });

  test("an edit kept in a copy is reported with its writing, whatever it was of", async () => {
    const { laptop, phone, converge } = await startedTogether(open);
    const kept: [string, string, JsonValue, unknown][] = [
      [
        "t/node/b",
        "node",
        {
          version: 1,
          id: "b",
          parent: "a",
          direction: "Ask b",
          text: "The phone's harbour",
          createdAt: 3,
        },
        {
          kind: "node",
          node: "b",
          direction: "Ask b",
          text: "The phone's harbour",
        },
      ],
      [
        "t/tree",
        "tree",
        { version: 1, id: "t", title: "Bells", createdAt: 1 },
        { kind: "tree", title: "Bells" },
      ],
      [
        "t/label/b",
        "label",
        { version: 1, label: "Docks" },
        { kind: "label", node: "b", label: "Docks" },
      ],
      [
        "t/later/b",
        "later",
        { version: 9 },
        { kind: "unknown", data: { version: 9 } },
      ],
    ];
    for (const [i, [of, kind, data]] of kept.entries())
      await ok(
        phone.storage.treeRecords.save({
          id: `t/copy/${i}`,
          treeId: "t",
          kind: "copy",
          data: { version: 1, of, kind, data },
          updatedAt: 1,
        }),
      );
    await converge();
    expect((await laptop.tree()).problems).toEqual(
      kept.map(([record, , , writing], i) => ({
        kind: "edited_twice",
        record,
        copy: `t/copy/${i}`,
        kept: writing as KeptWriting,
      })),
    );
  });

  test("records of an unknown kind or version are kept unchanged", async () => {
    const { laptop, phone, converge } = await startedTogether(open);
    const later: StoredTreeRecord[] = [
      {
        id: "t/later/b",
        treeId: "t",
        kind: "later",
        data: { version: 1, words: "one" },
        updatedAt: 1,
      },
      {
        id: "t/node/z",
        treeId: "t",
        kind: "node",
        data: { version: 2, parts: ["one", null, 1.5] },
        updatedAt: 1,
      },
    ];
    for (const record of later)
      await ok(laptop.storage.treeRecords.save(record));
    await converge();
    expect((await ok(loadTrees(phone.storage))).unread).toEqual(later);
  });
});
