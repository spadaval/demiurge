/** Pinned files made before the world-management/story-format changes. */
import { expect, test } from "bun:test";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IDBFactory } from "fake-indexeddb";
import { openRegisteredWorld, resolveWorld } from "~/app/world-startup";
import { seedDemoWorld } from "~/demo/ninefold";
import { importBundle } from "~/history/bundle";
import { draft, Repository } from "~/history/repository";
import { loadStory } from "~/story/store";
import { parseStory, serializeStory } from "~/story/story";
import { executeStoryTool } from "~/story/tools";
import { SPAWN_TIMEOUT_MS } from "~/test/spawn";
import {
  openIndexedDbStorage,
  openRevisionStorage,
  upgrade,
} from "./indexeddb";
import { createMemoryStorage } from "./memory";
import {
  exportWorld,
  importWorld,
  parseWorldFile,
  worldFileCollections,
} from "./world-file";
import { openWorldRegistry } from "./world-registry";

const file = (name: string) => new URL(`./fixtures/${name}`, import.meta.url);
const source = await Bun.file(file("lighthouse-v3.json")).text();
const expected = parseWorldFile(source)._unsafeUnwrap();
const baselineStory = parseStory(
  await Bun.file(
    new URL("../story/fixtures/lighthouse.story.json", import.meta.url),
  ).text(),
)._unsafeUnwrap();
const noPending = { async flushAll() {}, hasUnsavedChanges: () => false };

for (const adapter of ["memory", "IndexedDB"]) {
  for (const version of [1, 2, 3]) {
    test(`${adapter} reads pinned world JSON v${version} without changing prose, links, plans or legacy data`, async () => {
      const storage =
        adapter === "memory"
          ? createMemoryStorage()
          : (
              await openIndexedDbStorage({
                name: "compatibility",
                factory: new IDBFactory(),
              })
            )._unsafeUnwrap();
      (
        await importWorld(
          storage,
          await Bun.file(file(`lighthouse-v${version}.json`)).text(),
        )
      )._unsafeUnwrap();
      expect((await storage.dump())._unsafeUnwrap()).toEqual(expected);
      expect(JSON.parse((await exportWorld(storage))._unsafeUnwrap())).toEqual(
        JSON.parse(source),
      );
      const story = (await loadStory(storage))._unsafeUnwrap();
      expect(story.scenes.map((s) => s.id)).toEqual([
        "arrival",
        "quiet",
        "storm-night",
        "confession",
      ]);
      expect(
        story.scenes.find((s) => s.id === "quiet")?.documentId,
      ).toBeUndefined();
      expect(
        story.scenes.filter((s) => s.documentId).map((s) => s.documentId),
      ).toEqual(["doc-arrival", "doc-storm-night", "doc-confession"]);
      expect(
        story.scenes
          .filter((s) => s.id !== "quiet")
          .map(({ bookId: _b, chapterId: _c, ...s }) => s),
      ).toEqual(
        baselineStory.scenes.map(({ bookId: _b, chapterId: _c, ...s }) => s),
      );
      expect(story.timeline).toEqual(baselineStory.timeline);
      expect(expected.outlines[0]?.books[0]?.chapters[0]?.scenes).toEqual([]);
      expect(expected.timelines[0]?.timeline).toEqual(
        JSON.parse(JSON.stringify(baselineStory.timeline)),
      );
      storage.close();
    });
  }
}

test("the original v5 database is registered in place with all baseline data", async () => {
  const factory = new IDBFactory();
  await new Promise<void>((resolve, reject) => {
    const request = factory.open("worldcrafter-default", 5);
    request.onupgradeneeded = () => upgrade(request.result, 0, 5);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const names = worldFileCollections(3) ?? [];
      const tx = db.transaction([...names], "readwrite");
      for (const name of names)
        for (const record of expected[name]) tx.objectStore(name).put(record);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => reject(tx.error);
    };
  });
  const registry = (await openWorldRegistry({ factory }))._unsafeUnwrap();
  const world = (
    await resolveWorld(new URL("https://demiurge.test/"), registry)
  )._unsafeUnwrap();
  const opened = (
    await openRegisteredWorld(registry, world, "writer", (options) =>
      openIndexedDbStorage({ ...options, factory }),
    )
  )._unsafeUnwrap();
  expect((await opened.storage.dump())._unsafeUnwrap()).toEqual(expected);
  opened.storage.close();
  registry.close();
});

test("the pre-change Git bundle adds a draft and restores its checkpoint without renaming the world", async () => {
  const factory = new IDBFactory();
  const name = "worldcrafter-default";
  const storage = (
    await openIndexedDbStorage({ name, factory })
  )._unsafeUnwrap();
  const store = (await openRevisionStorage({ name, factory }))._unsafeUnwrap();
  const repo = new Repository(store, storage, noPending);
  const mainDoc = {
    id: "main-only",
    title: "Keep Main",
    content: [],
    updatedAt: 5,
  };
  (await storage.documents.save(mainDoc))._unsafeUnwrap();
  const main = (await repo.checkpoint())._unsafeUnwrap();
  const imported = (
    await importBundle(
      store,
      main,
      new Uint8Array(await Bun.file(file("lighthouse.bundle")).arrayBuffer()),
    )
  )._unsafeUnwrap();
  expect(draft(imported.catalog).head).toBe(draft(main.catalog).head);
  expect((await storage.documents.list())._unsafeUnwrap()).toEqual([mainDoc]);
  const old = imported.catalog.drafts.find((d) => d.id !== "main");
  if (!old) throw Error("Missing imported branch");
  expect((await repo.read(old.head))._unsafeUnwrap()).toEqual(expected);
  const registry = (await openWorldRegistry({ factory }))._unsafeUnwrap();
  (await registry.defaultIntent())._unsafeUnwrap();
  (await registry.ready("default"))._unsafeUnwrap();
  (await registry.rename("default", "A name outside history"))._unsafeUnwrap();
  const switched = (
    await repo.checkout({ ...imported, action: { kind: "switch", id: old.id } })
  )._unsafeUnwrap();
  expect((await storage.dump())._unsafeUnwrap()).toEqual(expected);
  const originalDocument = expected.documents[0];
  if (!originalDocument) throw Error("Missing original document");
  (
    await storage.documents.save({
      ...originalDocument,
      title: "Changed later",
    })
  )._unsafeUnwrap();
  const later = (await repo.checkpoint())._unsafeUnwrap();
  (
    await repo.checkout({
      ...later,
      action: { kind: "restore", oid: draft(switched.catalog).head },
    })
  )._unsafeUnwrap();
  expect((await storage.dump())._unsafeUnwrap()).toEqual(expected);
  expect((await registry.list())._unsafeUnwrap()[0]?.name).toBe(
    "A name outside history",
  );
  registry.close();
  storage.close();
  store.close();
});

test("agent commands can query and edit a pinned legacy world without dropping plans or prose", async () => {
  const storage = createMemoryStorage();
  (await importWorld(storage, source))._unsafeUnwrap();
  expect(
    (await executeStoryTool(storage, "readerOrder", {}))._unsafeUnwrap().ok,
  ).toBe(true);
  expect(
    (
      await executeStoryTool(
        storage,
        "updateScene",
        { id: "quiet", summary: "A pause before the gale." },
        20,
      )
    )._unsafeUnwrap().ok,
  ).toBe(true);
  const story = (await loadStory(storage))._unsafeUnwrap();
  expect(story.scenes.map((s) => s.id)).toEqual([
    "arrival",
    "quiet",
    "storm-night",
    "confession",
  ]);
  expect(story.scenes.find((s) => s.id === "quiet")?.summary).toBe(
    "A pause before the gale.",
  );
  expect((await storage.documents.list())._unsafeUnwrap()).toEqual([
    ...expected.documents,
  ]);
  expect((await storage.outlines.list())._unsafeUnwrap()).toEqual([
    ...expected.outlines,
  ]);
});

test(
  "the CLI reads and saves the original lighthouse story file",
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "demiurge-compatibility-"));
    try {
      const path = join(dir, "story.json");
      await copyFile(
        new URL("../story/fixtures/lighthouse.story.json", import.meta.url),
        path,
      );
      const original = await Bun.file(path).text();
      const script = new URL("../../scripts/story.ts", import.meta.url)
        .pathname;
      for (const args of [
        ["reader-order"],
        ["update-scene", "arrival", "--summary", "Still arrives at dusk."],
      ]) {
        const run = Bun.spawnSync(["bun", script, path, ...args]);
        expect({ code: run.exitCode, error: run.stderr.toString() }).toEqual({
          code: 0,
          error: "",
        });
        if (args[0] === "reader-order")
          expect(await Bun.file(path).text()).toBe(original);
      }
      const saved = parseStory(await Bun.file(path).text())._unsafeUnwrap();
      expect(saved.scenes.map((s) => s.id)).toEqual(
        baselineStory.scenes.map((s) => s.id),
      );
      expect(saved.scenes[0]?.summary).toBe("Still arrives at dusk.");
      expect(saved.createdAt).toBeUndefined();
      expect(saved.scenes.every((scene) => scene.createdAt === undefined)).toBe(
        true,
      );
      expect(saved.scenes[0]?.updatedAt).toBeNumber();
      expect(saved.updatedAt).toBeUndefined();
      expect(saved.scenes.slice(1)).toEqual(baselineStory.scenes.slice(1));
      expect(serializeStory({ ...saved, scenes: baselineStory.scenes })).toBe(
        serializeStory(baselineStory),
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
  SPAWN_TIMEOUT_MS,
);

test("demo worlds remain isolated in memory and never enter the registry", async () => {
  const first = await seedDemoWorld("default", { allLayers: false });
  const second = await seedDemoWorld("default", { allLayers: false });
  const story = (await loadStory(first.storage))._unsafeUnwrap();
  expect(story.scenes.length).toBeGreaterThan(0);
  expect(
    (await first.storage.documents.list())._unsafeUnwrap().map((d) => d.id),
  ).toEqual(expect.arrayContaining(story.scenes.map((s) => s.documentId)));
  (
    await first.storage.documents.save({
      id: "only-first",
      title: "Memory",
      content: [],
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  expect((await second.storage.documents.load("only-first")).isErr()).toBe(
    true,
  );
});

test("compatibility inputs stay pinned independently of the current serializer", async () => {
  const hashes = {
    "lighthouse-v1.json":
      "c7ea71e02300d56f36420463e59b70d18eaa3d81947ed9fe1d0cb8c094745cd2",
    "lighthouse-v2.json":
      "8d4aac58f097f7cf6ae8bbccef56cde11a9b9ceb4c5af2b0621a5085438c0c33",
    "lighthouse-v3.json":
      "d177d63810e8c37a42f88397a27c903ba397e97d9f6c5a5397f41ef475d47511",
    "lighthouse.bundle":
      "77430a40fbc4d590ca37697be90b396d48c5299e4a07c33d94deac3812d9830a",
  };
  for (const [name, hash] of Object.entries(hashes)) {
    expect(
      new Bun.CryptoHasher("sha256")
        .update(await Bun.file(file(name)).arrayBuffer())
        .digest("hex"),
    ).toBe(hash);
  }
});
