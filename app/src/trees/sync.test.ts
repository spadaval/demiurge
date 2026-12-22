/** Two devices sync story trees through the real Worker handler and ledger. */
import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import type { Result } from "neverthrow";
import { openIndexedDbStorage } from "../storage/indexeddb";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter, StoredTreeRecord } from "../storage/types";
import { type SyncReport, syncWorld } from "../sync/client";
import { memorySyncState } from "../sync/state";
import { createFetchTransport } from "../sync/transport";
import { inProcessWorker } from "../worker/testing";
import { nodeRecordId, type StoryTree } from "./records";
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
  sync(): Promise<SyncReport>;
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
  const worker = inProcessWorker();
  const device = async (deviceId: string): Promise<Device> => {
    const storage = await open();
    const state = memorySyncState();
    const transport = createFetchTransport({
      worldId: "w",
      fetch: worker.fetch,
    });
    let clock = 10;
    return {
      storage,
      run: (command, now = clock++) =>
        ok(runTreeCommand(storage, command, now)),
      tree: () => ok(loadTree(storage, "t")),
      sync: () => ok(syncWorld({ storage, transport, state, deviceId })),
    };
  };
  const laptop = await device("laptop");
  const phone = await device("phone");
  await laptop.run({ type: "createTree", tree: "t", title: "Drowned city" }, 1);
  await laptop.run(node("a", null), 2);
  await laptop.run(node("b", "a"), 3);
  await laptop.sync();
  await phone.sync();
  /** Syncs until both have everything, and checks they hold the same. */
  const converge = async () => {
    const reports = [];
    for (const each of [laptop, phone, laptop, phone]) {
      reports.push(await each.sync());
    }
    expect(await ok(phone.storage.treeRecords.list())).toEqual(
      await ok(laptop.storage.treeRecords.list()),
    );
    expect(await phone.tree()).toEqual(await laptop.tree());
    // Nothing is left to send.
    expect(await laptop.sync()).toMatchObject({ pulled: 0, pushed: 0 });
    return reports.flatMap((report) => report.conflicts);
  };
  return { laptop, phone, converge };
}

describe.each(ADAPTERS)("syncing story trees over %s", (_, open) => {
  test("nodes added to different branches, or the same one, are all kept", async () => {
    const { laptop, phone, converge } = await startedTogether(open);
    await laptop.run(node("l1", "a"));
    await laptop.run(node("l2", "l1"));
    await phone.run(node("p1", "b"));
    await phone.run(node("p2", "a"));
    await phone.run(node("p3", null));
    expect(await converge()).toEqual([]);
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
    expect(await converge()).toEqual([]);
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
    expect(await converge()).toEqual([]);
    expect((await laptop.tree()).removed).toBe(false);
  });

  test("a node added below a branch the other device pruned is kept and reported", async () => {
    const { laptop, phone, converge } = await startedTogether(open);
    await laptop.run({ type: "pruneBranch", tree: "t", node: "a" });
    await phone.run(node("late", "b"));
    await phone.run(edit("b", "b", "Edited while it was pruned"));
    expect(await converge()).toEqual([]);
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
    expect(await converge()).toEqual([]);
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

  test("one node edited on two devices keeps both texts on both devices", async () => {
    const { laptop, phone, converge } = await startedTogether(open);
    await laptop.run(edit("b", "b", "The laptop's harbour"));
    await phone.run(edit("b", "b", "The phone's harbour"));
    const conflicts = await converge();
    const copy = expect.stringMatching(/^t\/copy\/[0-9a-f]{32}$/);
    expect(conflicts).toEqual([
      {
        collection: "treeRecords",
        key: "t/node/b",
        serverRev: expect.any(Number),
        deleted: false,
        snapshotId: null,
        copyKey: copy,
      },
    ]);
    for (const device of [laptop, phone]) {
      const tree = await device.tree();
      expect(tree.nodes.find((n) => n.id === "b")?.text).toBe(
        "The laptop's harbour",
      );
      expect(tree.problems).toEqual([
        {
          kind: "edited_twice",
          record: "t/node/b",
          copy,
          kept: {
            kind: "node",
            node: "b",
            direction: "Ask b",
            text: "The phone's harbour",
          },
        },
      ]);
    }
  });

  for (const keep of ["laptop", "phone"] as const) {
    test(`choosing the ${keep}'s text and title on one device settles them on both`, async () => {
      const { laptop, phone, converge } = await startedTogether(open);
      const rename = (title: string): TreeCommand => ({
        type: "renameTree",
        tree: "t",
        title,
        expected: "Drowned city",
      });
      await laptop.run(edit("b", "b", "The laptop's harbour"));
      await laptop.run(rename("The laptop's title"));
      await phone.run(edit("b", "b", "The phone's harbour"));
      await phone.run(rename("The phone's title"));
      await converge();
      const { problems } = await phone.tree();
      expect(problems).toHaveLength(2);
      for (const problem of problems) {
        if (problem.kind !== "edited_twice") throw new Error("not a copy");
        const isNode = problem.kept.kind === "node";
        const written = (device: string) =>
          isNode
            ? { direction: "Ask b", text: `The ${device}'s harbour` }
            : { title: `The ${device}'s title` };
        await phone.run({
          type: "settleCopy",
          tree: "t",
          copy: problem.copy,
          expected: written("laptop"),
          wanted: written(keep),
        });
      }
      expect(await converge()).toEqual([]);
      for (const device of [laptop, phone]) {
        const tree = await device.tree();
        expect(tree.problems).toEqual([]);
        expect(tree.title).toBe(`The ${keep}'s title`);
        expect(tree.nodes.find((n) => n.id === "b")?.text).toBe(
          `The ${keep}'s harbour`,
        );
      }
    });
  }

  test("devices that choose different texts end with the one that had lost", async () => {
    const { laptop, phone, converge } = await startedTogether(open);
    await laptop.run(edit("b", "b", "The laptop's harbour"));
    await phone.run(edit("b", "b", "The phone's harbour"));
    await converge();
    const [problem] = (await phone.tree()).problems;
    if (problem?.kind !== "edited_twice") throw new Error("not a copy");
    const choose = (device: string): TreeCommand => ({
      type: "settleCopy",
      tree: "t",
      copy: problem.copy,
      expected: { direction: "Ask b", text: "The laptop's harbour" },
      wanted: { direction: "Ask b", text: `The ${device}'s harbour` },
    });
    await laptop.run(choose("laptop"));
    await phone.run(choose("phone"));
    expect(await converge()).toEqual([]);
    const tree = await laptop.tree();
    expect(tree.problems).toEqual([]);
    expect(tree.nodes.find((n) => n.id === "b")?.text).toBe(
      "The phone's harbour",
    );
  });

  test("the same edit made on two devices is not a second text", async () => {
    const { laptop, phone, converge } = await startedTogether(open);
    await laptop.run(edit("b", "b", "The same words"), 20);
    await phone.run(edit("b", "b", "The same words"), 30);
    await converge();
    expect((await phone.tree()).problems).toEqual([]);
  });

  test("a tree renamed on two devices keeps both titles; removing it on both keeps nothing extra", async () => {
    const { laptop, phone, converge } = await startedTogether(open);
    const rename = (title: string): TreeCommand => ({
      type: "renameTree",
      tree: "t",
      title,
      expected: "Drowned city",
    });
    await laptop.run(rename("Salt"));
    await phone.run(rename("Bells"));
    await laptop.run({ type: "removeTree", tree: "t" });
    await phone.run(node("p", "a"));
    await phone.run({ type: "removeTree", tree: "t" });
    await converge();
    const tree = await phone.tree();
    expect(tree).toMatchObject({ title: "Salt", removed: true });
    expect(tree.problems).toEqual([
      { kind: "added_to_removed_tree", node: "p" },
      {
        kind: "edited_twice",
        record: "t/tree",
        copy: expect.any(String),
        kept: { kind: "tree", title: "Bells" },
      },
    ]);
  });

  test("a node named on one device and edited on the other keeps both; named on both, it offers either name", async () => {
    const { laptop, phone, converge } = await startedTogether(open);
    const label = (label: string, expected = ""): TreeCommand => ({
      type: "labelNode",
      tree: "t",
      node: "b",
      label,
      expected,
    });
    await laptop.run(label("Harbour"));
    await phone.run(edit("b", "b", "The phone's harbour"));
    expect(await converge()).toEqual([]);
    expect(await phone.tree()).toMatchObject({
      nodes: [{}, { label: "Harbour", text: "The phone's harbour" }],
      problems: [],
    });

    await laptop.run(label("Quay", "Harbour"));
    await phone.run(label("Docks", "Harbour"));
    await converge();
    const [problem] = (await phone.tree()).problems;
    if (problem?.kind !== "edited_twice") throw new Error("not a copy");
    expect(problem.kept).toEqual({ kind: "label", node: "b", label: "Docks" });
    await phone.run({
      type: "settleCopy",
      tree: "t",
      copy: problem.copy,
      expected: { label: "Quay" },
      wanted: { label: "Docks" },
    });
    await converge();
    expect(await laptop.tree()).toMatchObject({
      nodes: [{}, { label: "Docks" }],
      problems: [],
    });
  });

  test("a node edited here and deleted there keeps the edit", async () => {
    const { laptop, phone, converge } = await startedTogether(open);
    await ok(laptop.storage.treeRecords.delete(nodeRecordId("t", "b")));
    await phone.run(edit("b", "b", "Still wanted"));
    await converge();
    expect((await laptop.tree()).problems).toMatchObject([
      { kind: "edited_twice", kept: { node: "b", text: "Still wanted" } },
    ]);
  });

  test("records of an unknown kind or version sync unchanged, and a clash keeps both", async () => {
    const { laptop, phone, converge } = await startedTogether(open);
    const later = (words: string): StoredTreeRecord[] => [
      {
        id: "t/later/b",
        treeId: "t",
        kind: "later",
        data: { version: 1, words },
        updatedAt: 1,
      },
      {
        id: "t/node/z",
        treeId: "t",
        kind: "node",
        data: { version: 2, parts: [words, null, 1.5] },
        updatedAt: 1,
      },
    ];
    for (const record of later("one"))
      await ok(laptop.storage.treeRecords.save(record));
    await converge();
    expect((await ok(loadTrees(phone.storage))).unread).toEqual(later("one"));
    for (const record of later("laptop"))
      await ok(laptop.storage.treeRecords.save(record));
    for (const record of later("phone"))
      await ok(phone.storage.treeRecords.save(record));
    await converge();
    expect((await ok(loadTrees(phone.storage))).unread).toEqual(
      later("laptop"),
    );
    const { problems } = await phone.tree();
    expect(
      problems.map((p) => p.kind === "edited_twice" && [p.record, p.kept]),
    ).toEqual(
      expect.arrayContaining(
        later("phone").map(({ id, data }) => [id, { kind: "unknown", data }]),
      ),
    );
  });
});
