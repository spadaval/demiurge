/** Story trees through every way a world is copied, over both adapters. */
import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { readTree, writeTree } from "isomorphic-git";
import type { ResultAsync } from "neverthrow";
import { exportBundle, importBundle } from "../history/bundle";
import { compare } from "../history/diff";
import {
  commitTree,
  documentTree,
  gitFiles,
  readJson,
  readWorld,
} from "../history/git";
import { draft, Repository } from "../history/repository";
import {
  openIndexedDbStorage,
  openRevisionStorage,
} from "../storage/indexeddb";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter, WorldRecords } from "../storage/types";
import {
  exportWorld,
  importWorld,
  parseWorldFile,
} from "../storage/world-file";

import { loadTrees, runTreeCommand, type TreeCommand } from "./store";

const value = async <T, E>(result: ResultAsync<T, E>) =>
  (await result)._unsafeUnwrap();

const lighthouse = await Bun.file(
  new URL("../storage/fixtures/lighthouse-v3.json", import.meta.url),
).text();

/**
 * A place to keep a world, with its versions. Versions always live in
 * IndexedDB; a memory world is checkpointed from memory, and what a version
 * holds is read back into a new memory store.
 */
async function place(adapter: string) {
  const factory = new IDBFactory();
  const idb = await value(openIndexedDbStorage({ name: "w", factory }));
  const store = await value(openRevisionStorage({ name: "w", factory }));
  const storage = adapter === "memory" ? createMemoryStorage() : idb;
  const repo = new Repository(store, storage, {
    async flushAll() {},
    hasUnsavedChanges: () => false,
  });
  /** Switches to version `id` and gives the storage that then holds it. */
  const switchTo = async (id: string): Promise<StorageAdapter> => {
    const state = await value(repo.checkpoint());
    if (adapter === "IndexedDB") {
      await value(repo.checkout({ ...state, action: { kind: "switch", id } }));
      return storage;
    }
    const restored = createMemoryStorage();
    const { head } = draft(state.catalog, id);
    await value(restored.restore(await value(repo.read(head))));
    return restored;
  };
  return { storage, store, repo, switchTo };
}

async function grow(storage: StorageAdapter) {
  const node = (id: string, parent: string | null): TreeCommand => ({
    type: "addNode",
    tree: "drowned-city",
    node: id,
    parent,
    direction: `Direction ${id} — “bells” ✦`,
    text: `Text ${id}\n\nA second paragraph.`,
  });
  const commands: TreeCommand[] = [
    { type: "createTree", tree: "drowned-city", title: "Drowned city" },
    node("a", null),
    node("b", "a"),
    node("c", "b"),
    node("d", null),
    {
      type: "labelNode",
      tree: "drowned-city",
      node: "c",
      label: "The bells ✦",
      expected: "",
    },
    { type: "pruneBranch", tree: "drowned-city", node: "b" },
    { type: "createTree", tree: "empty", title: "Nothing yet" },
    { type: "createTree", tree: "gone", title: "Removed" },
    { type: "removeTree", tree: "gone" },
  ];
  for (const [i, command] of commands.entries()) {
    await value(runTreeCommand(storage, command, 100 + i));
  }
  await value(
    storage.treeRecords.save({
      id: "drowned-city/later",
      treeId: "drowned-city",
      kind: "from-a-later-build",
      data: { version: 9, list: [null, 1.5, { deep: true }] },
      updatedAt: 1,
    }),
  );
}

describe.each(["memory", "IndexedDB"])("story trees over %s", (adapter) => {
  test("survive a JSON backup, a version switch and a Git bundle, pruned nodes included", async () => {
    const { storage, store, repo, switchTo } = await place(adapter);
    await value(importWorld(storage, lighthouse));
    const plain = await value(storage.dump());
    const main = await value(repo.checkpoint("Before trees"));
    await grow(storage);
    const world = await value(storage.dump());
    const trees = await value(loadTrees(storage));
    expect(trees.trees.map((t) => [t.title, t.removed])).toEqual([
      ["Drowned city", false],
      ["Nothing yet", false],
      ["Removed", true],
    ]);
    expect(trees.trees[0]?.nodes.map((n) => [n.id, n.prunedBy])).toEqual([
      ["a", null],
      ["b", "b"],
      ["c", "b"],
      ["d", null],
    ]);
    expect(trees.unread).toHaveLength(1);

    // JSON.
    const text = await value(exportWorld(storage));
    expect(JSON.parse(text).version).toBe(7);
    const restored = (await place(adapter)).storage;
    await value(importWorld(restored, text));
    expect(await value(restored.dump())).toEqual(world);
    expect(await value(exportWorld(restored))).toBe(text);

    // Versions: a version without trees has none, and going back has all.
    const grown = await value(repo.checkpoint("With trees"));
    const forked = await value(
      repo.change(grown, {
        kind: "fork",
        name: "No trees",
        from: draft(main.catalog).head,
      }),
    );
    const fork = forked.catalog.drafts[1]?.id ?? "";
    expect(await value((await switchTo(fork)).dump())).toEqual(plain);
    expect(await value((await switchTo("main")).dump())).toEqual(world);

    // Bundle, into a world of its own.
    const bytes = await value(exportBundle(store, await value(store.state())));
    const other = await place(adapter);
    await value(
      other.storage.documents.save({
        id: "mine",
        title: "Mine",
        content: [],
        updatedAt: 1,
      }),
    );
    const imported = await value(
      importBundle(other.store, await value(other.repo.checkpoint()), bytes),
    );
    const incoming = imported.catalog.drafts.find(
      (d) => d.name === "Imported · Main",
    );
    const switched = await other.switchTo(incoming?.id ?? "");
    expect(await value(switched.dump())).toEqual(world);
    expect(await value(loadTrees(switched))).toEqual(trees);
  });
});

test("a checkpoint of a world without trees is the one older builds made", async () => {
  const git = gitFiles();
  const plain = parseWorldFile(lighthouse)._unsafeUnwrap();
  const root = await documentTree(git, plain);
  // Pinned from the build before story trees (master at 95974ec62f8a).
  expect(root).toBe("b59a0acbf3d32cd0f5e359ee430ed09b1e26d083");
  const { tree } = await readTree({ ...git, oid: root });
  expect(tree.map((entry) => entry.path)).not.toContain("treeRecords");
});

test("a checkpoint with trees is version 7; trees under an older version are refused", async () => {
  const storage = createMemoryStorage();
  await grow(storage);
  const world = await value(storage.dump());
  const git = gitFiles();
  const root = await documentTree(git, world);
  const { tree } = await readTree({ ...git, oid: root });
  const manifest = tree.find((entry) => entry.path === "world.json");
  expect(await readJson(git, manifest?.oid ?? "")).toEqual({
    format: "demiurge-world",
    version: 7,
  });
  const commit = await commitTree(git, root, [], "Trees", 0);
  expect(await readWorld(git, commit)).toEqual(world);

  const older = await documentTree(git, { ...world, treeRecords: [] });
  const old = await readTree({ ...git, oid: older });
  const mixed = await writeTree({
    ...git,
    tree: [...old.tree, ...tree.filter((e) => e.path === "treeRecords")],
  });
  const bad = await commitTree(git, mixed, [], "Mislabelled", 0);
  await expect(readWorld(git, bad)).rejects.toThrow("World records");
});

test("comparing versions names a tree by its title and a node by its direction", async () => {
  const storage = createMemoryStorage();
  const before: WorldRecords = await value(storage.dump());
  await grow(storage);
  const titles = compare(before, await value(storage.dump())).map(
    (d) => d.title,
  );
  expect(titles).toContain("Drowned city");
  expect(titles).toContain("Direction a — “bells” ✦");
  expect(titles).toContain("The bells ✦");
});
