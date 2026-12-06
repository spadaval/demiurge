import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { okAsync, type ResultAsync } from "neverthrow";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { importWorld } from "~/storage/world-file";
import { saveStory, storyRecordId } from "~/story/store";
import { newStory } from "~/story/story";
import { prepareWiki, starterFolderId } from "~/story/wiki";
import { createConnectedStorage } from "~/workspace/connected-storage";
import { createStorageConnection } from "~/workspace/connection";
import {
  createWorldFile,
  describeImportError,
  type WorldFile,
  worldFileName,
} from "./world-file";

async function value<T, E>(result: ResultAsync<T, E>): Promise<T> {
  return (await result)._unsafeUnwrap();
}
async function failure<T, E>(result: ResultAsync<T, E>): Promise<E> {
  return (await result)._unsafeUnwrapErr();
}

const adapters: [string, () => Promise<StorageAdapter>][] = [
  ["memory", async () => createMemoryStorage()],
  [
    "IndexedDB",
    async () =>
      (
        await openIndexedDbStorage({ name: "world", factory: new IDBFactory() })
      )._unsafeUnwrap(),
  ],
];

/** The adapter as the app reaches it: through a connection, read-only or not. */
const connected = (adapter: StorageAdapter, readOnly = false) =>
  createConnectedStorage(
    createStorageConnection(adapter, () => okAsync(adapter)),
    readOnly,
  );

/** A world as a new one opens: its starter folders seeded. */
async function newWorld(open: () => Promise<StorageAdapter>) {
  const adapter = await open();
  await value(prepareWiki(adapter, 100));
  return adapter;
}

function service(storage: StorageAdapter, readOnly = false) {
  const reloads: number[] = [];
  const worldFile: WorldFile = createWorldFile({
    storage,
    readOnly,
    worldName: "The Lighthouse",
    reload: () => reloads.push(reloads.length),
    now: () => new Date(2026, 11, 6, 9, 30),
  });
  return { worldFile, reloads };
}

/**
 * A world with the writer's work in it: a scene's document, a premise, and
 * the Magic starter folder deleted.
 */
async function writtenWorld(open: () => Promise<StorageAdapter>) {
  const adapter = await newWorld(open);
  await value(
    adapter.documents.save({
      id: "doc-1",
      title: "The storm",
      content: [{ type: "p", id: "b1", children: [{ text: "Rain." }] }],
      updatedAt: 200,
    }),
  );
  await value(
    adapter.storyRecords.save({
      id: storyRecordId("story"),
      kind: "story",
      data: { version: newStory("").version, premise: "A keeper lies." },
      updatedAt: 200,
    }),
  );
  await value(
    adapter.storyRecords.delete(
      storyRecordId("folder", starterFolderId("magic")),
    ),
  );
  return adapter;
}

describe.each(adapters)("the World File over %s storage", (_, open) => {
  test("Export as JSON names the file for the world and the day, and imports into an empty store as the same records", async () => {
    const source = await writtenWorld(open);
    const { worldFile } = service(connected(source));
    const exported = await value(worldFile.export());
    expect(exported.name).toBe("the-lighthouse-2026-12-06.json");

    const empty = await open();
    await value(importWorld(empty, exported.text));
    expect(await value(empty.dump())).toEqual(await value(source.dump()));
  });

  test("Import JSON… fills a new world with exactly the file's records, then reloads", async () => {
    const source = await writtenWorld(open);
    const file = (await value(service(connected(source)).worldFile.export()))
      .text;

    const target = await newWorld(open);
    const { worldFile, reloads } = service(connected(target));
    await value(worldFile.import(file));
    expect(reloads).toHaveLength(1);
    // The starter folder the file lacks is gone; the world is the file's.
    expect(await value(target.dump())).toEqual(await value(source.dump()));
  });

  test("a world whose writer deleted a starter folder still takes an import", async () => {
    const source = await writtenWorld(open);
    const file = (await value(service(connected(source)).worldFile.export()))
      .text;
    const target = await newWorld(open);
    await value(
      target.storyRecords.delete(
        storyRecordId("folder", starterFolderId("people")),
      ),
    );
    const { worldFile } = service(connected(target));
    await value(worldFile.import(file));
    expect(await value(target.dump())).toEqual(await value(source.dump()));
  });

  test("a world with content changes nothing, and says why, pointing at Export", async () => {
    const file = (
      await value(
        service(connected(await writtenWorld(open))).worldFile.export(),
      )
    ).text;
    for (const make of [
      // A document.
      async () => {
        const adapter = await newWorld(open);
        await value(
          adapter.documents.save({
            id: "d",
            title: "Mine",
            content: [],
            updatedAt: 1,
          }),
        );
        return adapter;
      },
      // A premise in the bible.
      async () => {
        const adapter = await newWorld(open);
        const story = { ...newStory("Mine."), wikiSeeded: true };
        await value(saveStory(adapter, story, 1));
        return adapter;
      },
      // A renamed starter folder.
      async () => {
        const adapter = await newWorld(open);
        const id = storyRecordId("folder", starterFolderId("places"));
        const folder = await value(adapter.storyRecords.load(id));
        await value(
          adapter.storyRecords.save({
            ...folder,
            data: { ...(folder.data as object), name: "Realms" },
          }),
        );
        return adapter;
      },
    ]) {
      const target = await make();
      const before = await value(target.dump());
      const { worldFile, reloads } = service(connected(target));
      const error = await failure(worldFile.import(file));
      expect(error.kind).toBe("store_not_empty");
      expect(describeImportError(error)).toContain("Export as JSON");
      expect(await value(target.dump())).toEqual(before);
      expect(reloads).toHaveLength(0);
    }
  });

  test("a file that isn't a world file shows its error and changes nothing", async () => {
    const target = await newWorld(open);
    const before = await value(target.dump());
    const { worldFile, reloads } = service(connected(target));
    for (const text of ["{not json", '{"format":"something-else"}']) {
      const error = await failure(worldFile.import(text));
      expect(error.kind).toBe("invalid_world_file");
      expect(describeImportError(error)).toStartWith(
        "Not imported: this isn't a world file Demiurge can read",
      );
    }
    const newer = await failure(
      worldFile.import('{"format":"demiurge-world","version":99,"records":{}}'),
    );
    expect(describeImportError(newer)).toContain("newer version");
    expect(await value(target.dump())).toEqual(before);
    expect(reloads).toHaveLength(0);
  });

  test("a read-only tab can't import, and changes nothing", async () => {
    const source = await writtenWorld(open);
    const file = (await value(service(connected(source)).worldFile.export()))
      .text;
    const target = await newWorld(open);
    const before = await value(target.dump());
    const { worldFile, reloads } = service(connected(target, true), true);
    expect(worldFile.canImport).toBe(false);
    expect(await failure(worldFile.import(file))).toEqual({
      kind: "import_read_only",
    });
    expect(await value(target.dump())).toEqual(before);
    expect(reloads).toHaveLength(0);
    // Export still works there.
    expect((await value(worldFile.export())).text).toContain("demiurge-world");
  });
});

test("a world with no name is exported as a Demiurge world", () => {
  expect(worldFileName(null, new Date(2026, 0, 2))).toBe(
    "demiurge-world-2026-01-02.json",
  );
  expect(worldFileName("  Æther & Ásh! ", new Date(2026, 0, 2))).toBe(
    "æther-ash-2026-01-02.json",
  );
});
