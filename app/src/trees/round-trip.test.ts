/** Story trees through every way a world is copied, over both adapters. */
import { describe, expect, test } from "bun:test";
import type { ResultAsync } from "neverthrow";
import { freshWorld } from "../storage/fresh-world";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter } from "../storage/types";
import { exportWorld, importWorld } from "../storage/world-file";
import { fromBackup, versionsOf } from "../test/versions";
import { loadTrees, runTreeCommand, type TreeCommand } from "./store";

const value = async <T, E>(result: ResultAsync<T, E>) =>
  (await result)._unsafeUnwrap();

const lighthouse = await Bun.file(
  new URL("../storage/fixtures/lighthouse-v3.json", import.meta.url),
).text();

const open = async (adapter: string): Promise<StorageAdapter> =>
  adapter === "memory" ? createMemoryStorage() : freshWorld();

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
  test("survive a JSON backup, pruned nodes included", async () => {
    const storage = await open(adapter);
    await value(importWorld(storage, lighthouse));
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

    const text = await value(exportWorld(storage));
    expect(JSON.parse(text).version).toBe(7);
    const restored = await open(adapter);
    await value(importWorld(restored, text));
    expect(await value(restored.dump())).toEqual(world);
    expect(await value(exportWorld(restored))).toBe(text);

    // With its history, from either adapter into a browser of its own.
    const copy = await fromBackup(storage);
    expect(await value(copy.dump())).toEqual(world);
    expect(await value(loadTrees(copy))).toEqual(trees);
  });
});

test("story trees survive versions, here and in a backup with history", async () => {
  const storage = await freshWorld();
  const versions = versionsOf(storage);
  await value(importWorld(storage, lighthouse));
  const plain = await value(storage.dump());
  const without = await versions.start("No trees", await versions.now());
  await grow(storage);
  const world = await value(storage.dump());
  const trees = await value(loadTrees(storage));
  await versions.open(without);
  for (const place of [storage, await fromBackup(storage)]) {
    // A version without trees has none, and going back has all.
    expect(await value(place.dump())).toEqual(plain);
    await versionsOf(place).open("main");
    expect(await value(place.dump())).toEqual(world);
    expect(await value(loadTrees(place))).toEqual(trees);
  }
});
