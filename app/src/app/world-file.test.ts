import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync, type ResultAsync } from "neverthrow";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { importWorld } from "~/storage/world-file";
import { saveStory, storyRecordId } from "~/story/store";
import { newStory } from "~/story/story";
import { prepareWiki, starterFolderId } from "~/story/wiki";
import { createConnectedStorage } from "~/workspace/connected-storage";
import { createStorageConnection } from "~/workspace/connection";
import { createWorkspace } from "~/workspace/workspace";
import {
  createWorldFile,
  describeExportError,
  describeImportError,
  importIntoWorld,
  type PendingSaves,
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

/** A world as a new one opens: its starter folders seeded. */
async function newWorld(open: () => Promise<StorageAdapter>) {
  const adapter = await open();
  await value(prepareWiki(adapter, 100));
  return adapter;
}

/** No open documents: nothing waits to be saved. */
const NOTHING_PENDING: PendingSaves = {
  flushAll: async () => undefined,
  hasUnsavedChanges: () => false,
};

/** The World File over `adapter` as the app reaches it: through a connection. */
function service(
  adapter: StorageAdapter,
  readOnly = false,
  saves: PendingSaves = NOTHING_PENDING,
) {
  const opened: number[] = [];
  const connection = createStorageConnection(adapter, () => okAsync(adapter));
  const worldFile: WorldFile = createWorldFile({
    storage: createConnectedStorage(connection, readOnly),
    readOnly,
    worldName: "The Lighthouse",
    saves,
    openImport: () => opened.push(1),
    now: () => new Date(2026, 11, 6, 9, 30),
  });
  return { worldFile, opened };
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

async function until(condition: () => boolean, what: string) {
  for (let i = 0; i < 200 && !condition(); i++) await Bun.sleep(5);
  if (!condition()) throw new Error(`timed out waiting for ${what}`);
}

/**
 * A workspace over `adapter` holding one document, whose autosave waits a
 * minute, and whose document saves fail while `refuse.on`.
 */
async function openWorkspace(adapter: StorageAdapter) {
  await value(
    adapter.documents.save({
      id: "doc-1",
      title: "The storm",
      content: [{ type: "p", id: "b1", children: [{ text: "Rain." }] }],
      updatedAt: 1,
    }),
  );
  const refuse = { on: false };
  const refusal = errAsync({
    kind: "failure" as const,
    operation: "save" as const,
    message: "The disk is full",
    cause: null,
  });
  const refusing: StorageAdapter = {
    ...adapter,
    documents: {
      ...adapter.documents,
      save: (record) => (refuse.on ? refusal : adapter.documents.save(record)),
    },
    batch: (writes) => (refuse.on ? refusal : adapter.batch(writes)),
  };
  const workspace = createWorkspace({
    worldId: "w",
    connection: createStorageConnection(refusing, () => okAsync(refusing)),
    tabStore: { getItem: () => null, setItem: () => undefined },
    readOnly: false,
    saveDelayMs: 60_000,
    retryDelayMs: 60_000,
  });
  await value(workspace.refreshDocuments());
  return { workspace, refuse };
}

describe.each(adapters)("the World File over %s storage", (_, open) => {
  test("Export as JSON names the file for the world and the day, and imports into an empty store as the same records", async () => {
    const source = await writtenWorld(open);
    const { worldFile } = service(source);
    const exported = await value(worldFile.export());
    expect(exported.name).toBe("the-lighthouse-2026-12-06.json");

    const empty = await open();
    await value(importWorld(empty, exported.text));
    expect(await value(empty.dump())).toEqual(await value(source.dump()));
  });

  test("an import fills a new world with exactly the file's records", async () => {
    const source = await writtenWorld(open);
    const file = (await value(service(source).worldFile.export())).text;

    const target = await newWorld(open);
    await value(importIntoWorld(target, file));
    // The starter folder the file lacks is gone; the world is the file's.
    expect(await value(target.dump())).toEqual(await value(source.dump()));
  });

  test("a world whose writer deleted a starter folder still takes an import", async () => {
    const source = await writtenWorld(open);
    const file = (await value(service(source).worldFile.export())).text;
    const target = await newWorld(open);
    await value(
      target.storyRecords.delete(
        storyRecordId("folder", starterFolderId("people")),
      ),
    );
    await value(importIntoWorld(target, file));
    expect(await value(target.dump())).toEqual(await value(source.dump()));
  });

  test("of two imports at once, one fills the world and the other refuses", async () => {
    const fileOf = async (id: string) => {
      const source = await open();
      await value(
        source.documents.save({ id, title: id, content: [], updatedAt: 1 }),
      );
      return (await value(service(source).worldFile.export())).text;
    };
    const [a, b] = [await fileOf("doc-a"), await fileOf("doc-b")];
    const target = await newWorld(open);
    const results = await Promise.all([
      importIntoWorld(target, a),
      importIntoWorld(target, b),
    ]);
    expect(results.map((r) => r.isOk())).toEqual([true, false]);
    expect(results[1]?._unsafeUnwrapErr()).toMatchObject({
      kind: "store_not_empty",
    });
    expect((await value(target.documents.list())).map((d) => d.id)).toEqual([
      "doc-a",
    ]);
  });

  test("Export as JSON saves the prose still waiting for its autosave", async () => {
    const adapter = await open();
    const { workspace, refuse } = await openWorkspace(adapter);
    const session = await value(workspace.commands.openDocument("doc-1"));
    session.editor.tf.select({ path: [0, 0], offset: 0 });
    session.editor.tf.insertText("Latest prose. ");
    await until(() => workspace.hasUnsavedChanges(), "the edit");
    const { worldFile } = service(adapter, false, workspace);
    const exported = JSON.parse((await value(worldFile.export())).text);
    expect(JSON.stringify(exported.records.documents)).toContain(
      "Latest prose.",
    );

    // A save that fails can't be exported as if it were the whole world.
    refuse.on = true;
    session.editor.tf.insertText("Lost? ");
    await until(() => workspace.hasUnsavedChanges(), "the second edit");
    const error = await failure(worldFile.export());
    expect(error).toEqual({ kind: "unsaved_documents" });
    expect(describeExportError(error)).toStartWith("Not exported:");
  });

  test("a world with content changes nothing, and says why, pointing at Export", async () => {
    const file = (
      await value(service(await writtenWorld(open)).worldFile.export())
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
      const error = await failure(importIntoWorld(target, file));
      expect(error.kind).toBe("store_not_empty");
      expect(describeImportError(error)).toContain("Export as JSON");
      expect(await value(target.dump())).toEqual(before);
    }
  });

  test("a file that isn't a world file shows its error and changes nothing", async () => {
    const target = await newWorld(open);
    const before = await value(target.dump());
    for (const text of ["{not json", '{"format":"something-else"}']) {
      const error = await failure(importIntoWorld(target, text));
      expect(error.kind).toBe("invalid_world_file");
      expect(describeImportError(error)).toStartWith(
        "Not imported: this isn't a world file Demiurge can read",
      );
    }
    const newer = await failure(
      importIntoWorld(
        target,
        '{"format":"demiurge-world","version":99,"records":{}}',
      ),
    );
    expect(describeImportError(newer)).toContain("newer version");
    expect(await value(target.dump())).toEqual(before);
  });

  test("Import JSON… opens the import page, except in a read-only tab or the demo", async () => {
    const adapter = await newWorld(open);
    const writer = service(adapter);
    expect(writer.worldFile.importBlocked).toBeNull();
    writer.worldFile.openImport();
    expect(writer.opened).toHaveLength(1);

    const reader = service(adapter, true);
    expect(reader.worldFile.importBlocked).toBe("read_only");
    reader.worldFile.openImport();
    expect(reader.opened).toHaveLength(0);
    // Export still works there.
    expect((await value(reader.worldFile.export())).text).toContain(
      "demiurge-world",
    );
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
