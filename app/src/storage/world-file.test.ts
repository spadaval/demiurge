import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import type { ResultAsync } from "neverthrow";
import {
  beatsAnnotationId,
  loadBeats,
  PASSAGE_BEATS_KIND,
} from "../story/beats-migration";
import { lighthouse } from "../story/fixtures/lighthouse";
import documentsFile from "../story/fixtures/lighthouse.documents.json";
import { loadStory, STORY_RECORD_KINDS, saveStory } from "../story/store";
import { beatsOfScene, type Story } from "../story/story";
import { contentFixture, emptyWorld } from "./contract";
import { openIndexedDbStorage } from "./indexeddb";
import { createMemoryStorage } from "./memory";
import {
  COLLECTION_NAMES,
  type StorageAdapter,
  type StoredDocument,
  type WorldRecords,
} from "./types";
import {
  exportWorld,
  importWorld,
  parseWorldFile,
  serializeWorldFile,
  WORLD_FILE_VERSION,
} from "./world-file";

async function value<T, E>(result: ResultAsync<T, E>): Promise<T> {
  return (await result)._unsafeUnwrap();
}

async function failure<T, E>(result: ResultAsync<T, E>): Promise<E> {
  return (await result)._unsafeUnwrapErr();
}

const documents: StoredDocument[] = documentsFile;

const [moved, unmoved] = lighthouse.scenes;
if (!moved?.documentId || !unmoved?.documentId)
  throw new Error("The lighthouse has two written scenes.");
const legacyBeat = {
  id: "b2",
  name: "The lamp",
  summary: "It goes out.",
  purpose: "",
  learns: "",
  holdsBack: "Who did it",
  createdAt: 1,
  updatedAt: 2,
};

/**
 * With eras, beats and a rule, which the trials' own copy leaves out: an older build
 * stops at them. One scene's beats are records. Another's are still in its
 * document's annotation (`fillWorld`).
 */
const story: Story = {
  ...lighthouse,
  scenes: lighthouse.scenes.map((scene) =>
    scene === moved ? { ...scene, beats: ["b1"] } : scene,
  ),
  beats: [
    {
      id: "b1",
      sceneId: moved.id,
      name: "Arrival",
      summary: "",
      purpose: "To meet the keeper",
      createdAt: 1,
      updatedAt: 2,
    },
  ],
  rules: [
    {
      id: "tide",
      name: "Nobody crosses at high tide",
      description: "",
      enabled: true,
      code: "(world) => []",
      tags: ["sea"],
      createdAt: 1,
      updatedAt: 2,
    },
  ],
  eraConfig: {
    eras: [
      {
        id: "bl",
        label: "BL",
        name: "Before the Light",
        direction: "backward",
        epoch: 1800,
      },
    ],
  },
};

/**
 * A world with records in every collection, written the ways the app writes
 * them: the lighthouse story's documents and bible, world entries, AI
 * provenance, a stored request, an outline, a timeline, an agent session, a
 * talk topic and a story tree.
 */
async function fillWorld(storage: StorageAdapter): Promise<void> {
  for (const document of documents) {
    await value(storage.documents.save(document));
  }
  await value(
    storage.documents.save({
      id: "doc-notes",
      title: "Notes",
      content: contentFixture,
      updatedAt: 10,
    }),
  );
  await value(
    storage.worldEntries.save({
      documentId: "doc-notes",
      facts: { kind: "place", aliases: ["the Flats"], fields: { size: 3 } },
      updatedAt: 11,
    }),
  );
  await value(
    storage.annotations.save({
      id: "seg_01",
      documentId: "doc-notes",
      kind: "ai_provenance",
      data: { requestId: "req-1", logprobs: [-0.25, -1.5] },
      updatedAt: 12,
    }),
  );
  for (const [documentId, beats] of [
    [moved?.documentId, []],
    [unmoved?.documentId, [legacyBeat]],
  ] as const)
    await value(
      storage.annotations.save({
        id: beatsAnnotationId(documentId ?? ""),
        documentId: documentId ?? "",
        kind: PASSAGE_BEATS_KIND,
        data: { version: 1, beats: [...beats], anchors: { p1: "b1" } },
        updatedAt: 12,
      }),
    );
  await value(
    storage.requests.save({
      id: "req-1",
      documentId: "doc-notes",
      request: { model: "local", messages: [{ role: "user", content: "Go" }] },
      createdAt: 13,
    }),
  );
  await value(
    storage.outlines.save({
      id: "outline",
      books: [
        {
          id: "book-1",
          title: "The Salt Road",
          chapters: [
            { id: "ch-1", title: "Arrival", scenes: ["doc-arrival"] },
            { id: "ch-2", title: "Empty", scenes: [] },
          ],
        },
      ],
      updatedAt: 14,
    }),
  );
  await value(
    storage.timelines.save({
      id: "world",
      timeline: { version: 1, events: [{ id: "e1", label: "The storm" }] },
      updatedAt: 15,
    }),
  );
  await value(saveStory(storage, story, 16));
  await value(
    storage.agentRecords.save({
      id: "s1/session",
      sessionId: "s1",
      kind: "session",
      data: { role: "plan", scope: { kind: "world" } },
      updatedAt: 17,
    }),
  );
  await value(
    storage.talkRecords.save({
      id: "t1/topic",
      topicId: "t1",
      kind: "topic",
      data: { title: "Is the keeper's log a lie?", status: "open" },
      updatedAt: 18,
    }),
  );
  await value(
    storage.treeRecords.save({
      id: "tree1/node/n1",
      treeId: "tree1",
      kind: "node",
      data: { direction: "A drowned city", text: "Bells under water." },
      updatedAt: 19,
    }),
  );
}

/** `world` as a file of version 3 to 6 has it, with the key for snapshots. */
function withoutTrees(world: WorldRecords) {
  const {
    documents,
    worldEntries,
    annotations,
    requests,
    treeRecords: _,
    ...rest
  } = world;
  return {
    documents,
    worldEntries,
    annotations,
    requests,
    snapshots: [],
    ...rest,
  };
}

const stores: [string, () => Promise<StorageAdapter>][] = [
  ["memory", async () => createMemoryStorage()],
  [
    "IndexedDB",
    async () =>
      (
        await openIndexedDbStorage({ name: "world", factory: new IDBFactory() })
      )._unsafeUnwrap(),
  ],
];

describe.each(stores)("the world file over %s storage", (_, open) => {
  test("round-trips a world with every collection into an empty store", async () => {
    const source = await open();
    await fillWorld(source);
    const before = await value(source.dump());
    // The fixture fills every collection and the bible has every kind.
    expect(
      COLLECTION_NAMES.filter((name) => before[name].length === 0),
    ).toEqual([]);
    expect(new Set(before.storyRecords.map((r) => r.kind))).toEqual(
      new Set(STORY_RECORD_KINDS),
    );

    const file = await value(exportWorld(source));
    const target = await open();
    const imported = await value(importWorld(target, file));

    expect(imported).toEqual(before);
    expect(await value(target.dump())).toEqual(before);
    expect(await value(exportWorld(target))).toBe(file);
    // Both scenes have their beats, and reading them moved none.
    for (const [scene, name] of [
      [moved, "Arrival"],
      [unmoved, "The lamp"],
    ] as const) {
      const read = await value(loadBeats(target, loadStory));
      expect(
        beatsOfScene(read, scene?.id ?? "").map((beat) => beat.name),
      ).toEqual([name]);
    }
    expect(await value(target.dump())).toEqual(before);
    // Records read back through the collections, not just the dump.
    expect(await value(target.documents.list())).toEqual(
      await value(source.documents.list()),
    );
    source.close();
    target.close();
  });

  test("refuses a store that has records and writes nothing", async () => {
    const source = await open();
    await fillWorld(source);
    const file = await value(exportWorld(source));
    const target = await open();
    await value(
      target.storyRecords.save({
        id: "story",
        kind: "story",
        data: {},
        updatedAt: 1,
      }),
    );
    const before = await value(target.dump());
    expect(await failure(importWorld(target, file))).toEqual({
      kind: "store_not_empty",
      collection: "storyRecords",
    });
    expect(await value(target.dump())).toEqual(before);
    source.close();
    target.close();
  });

  test("an empty world round-trips", async () => {
    const source = await open();
    const file = await value(exportWorld(source));
    expect(JSON.parse(file)).toEqual({
      format: "demiurge-world",
      version: 3,
      records: withoutTrees(emptyWorld),
    });
    const target = await open();
    expect(await value(importWorld(target, file))).toEqual(emptyWorld);
    source.close();
    target.close();
  });
});

describe("reading a world file", () => {
  const world: WorldRecords = {
    ...emptyWorld,
    documents: [{ id: "d", title: "T", content: [], updatedAt: 1 }],
    outlines: [
      {
        id: "o",
        books: [
          {
            id: "b",
            title: "B",
            chapters: [{ id: "c", title: "C", scenes: ["d"] }],
          },
        ],
        updatedAt: 1,
      },
    ],
  };
  const file = (records: unknown, overrides: Record<string, unknown> = {}) =>
    JSON.stringify({
      format: "demiurge-world",
      version: 7,
      records: { snapshots: [], ...(records as object) },
      ...overrides,
    });

  test("reads what it writes", () => {
    expect(parseWorldFile(serializeWorldFile(world))._unsafeUnwrap()).toEqual(
      world,
    );
  });

  test("refuses text that is not JSON", () => {
    expect(parseWorldFile("{")._unsafeUnwrapErr()).toMatchObject({
      kind: "invalid_world_file",
      path: "(root)",
    });
  });

  test("refuses another format", () => {
    expect(
      parseWorldFile(file(world, { format: "something" }))._unsafeUnwrapErr(),
    ).toMatchObject({ kind: "invalid_world_file", path: "format" });
  });

  test("reads a version 1 file, which has no agent or talk records", () => {
    const {
      agentRecords: _,
      talkRecords: __,
      ...version1
    } = withoutTrees(world);
    expect(
      parseWorldFile(file(version1, { version: 1 }))._unsafeUnwrap(),
    ).toEqual(world);
    expect(
      parseWorldFile(file(world, { version: 1 }))._unsafeUnwrapErr(),
    ).toEqual({
      kind: "invalid_world_file",
      path: "records.agentRecords",
      reason: "not a field of this record",
    });
  });

  test("reads a version 2 file, which has no talk records", () => {
    const { talkRecords: _, ...version2 } = withoutTrees(world);
    expect(
      parseWorldFile(file(version2, { version: 2 }))._unsafeUnwrap(),
    ).toEqual(world);
    expect(
      parseWorldFile(file(world, { version: 2 }))._unsafeUnwrapErr(),
    ).toEqual({
      kind: "invalid_world_file",
      path: "records.talkRecords",
      reason: "not a field of this record",
    });
  });

  const tree = {
    id: "a/tree",
    treeId: "a",
    kind: "tree",
    data: { anything: [1, null] },
    updatedAt: 1,
  };

  test("a world without story trees is written as before there were any", () => {
    const trash = {
      id: "trash/scene/s",
      kind: "trash",
      data: { kind: "scene", id: "s" },
      updatedAt: 1,
    };
    const pad = {
      id: "scratchpad",
      kind: "scratchpad",
      data: {},
      updatedAt: 1,
    };
    const topic = {
      id: "t/topic",
      topicId: "t",
      kind: "topic",
      data: { version: 2, scope: { kind: "chapter", chapter: "c" } },
      updatedAt: 1,
    };
    const cases: [number, Partial<WorldRecords>][] = [
      [3, {}],
      [4, { storyRecords: [pad] }],
      [5, { storyRecords: [trash] }],
      [6, { talkRecords: [topic] }],
    ];
    for (const [version, records] of cases) {
      const source = { ...world, ...records };
      const text = serializeWorldFile(source);
      // The serializer of versions 3 to 6, given what a dump held then.
      expect(text).toBe(
        JSON.stringify({
          format: "demiurge-world",
          version,
          records: withoutTrees(source),
        }),
      );
      expect(text).not.toContain("treeRecords");
      expect(parseWorldFile(text)._unsafeUnwrap()).toEqual(source);
      // Builds that read up to version 6 refuse a key they don't know, even
      // an empty one, and so does this one.
      expect(
        parseWorldFile(
          file({ ...source, treeRecords: [] }, { version }),
        )._unsafeUnwrapErr(),
      ).toEqual({
        kind: "invalid_world_file",
        path: "records.treeRecords",
        reason: "not a field of this record",
      });
    }
  });

  test("a world with story trees is version 7, whatever else it holds", () => {
    const source = { ...world, treeRecords: [tree] };
    const text = serializeWorldFile(source);
    expect(JSON.parse(text).version).toBe(7);
    expect(parseWorldFile(text)._unsafeUnwrap()).toEqual(source);
  });

  test("refuses a version it does not read", () => {
    expect(
      parseWorldFile(
        file(world, { version: WORLD_FILE_VERSION + 1 }),
      )._unsafeUnwrapErr(),
    ).toEqual({
      kind: "unsupported_world_version",
      version: WORLD_FILE_VERSION + 1,
    });
    expect(
      parseWorldFile(file(world, { version: undefined }))._unsafeUnwrapErr(),
    ).toEqual({ kind: "unsupported_world_version", version: undefined });
  });

  const { storyRecords: _, ...withoutStory } = world;
  test.each([
    ["a missing collection", withoutStory, "records.storyRecords", "missing"],
    [
      "an unknown collection",
      { ...world, discussions: [] },
      "records.discussions",
      "not a field of this record",
    ],
    [
      "a record with an extra field",
      { ...world, documents: [{ ...world.documents[0], extra: 1 }] },
      "records.documents[0].extra",
      "not a field of this record",
    ],
    [
      "a record missing a field",
      { ...world, documents: [{ id: "d", title: "T", content: [] }] },
      "records.documents[0].updatedAt",
      "missing",
    ],
    [
      "a field of the wrong type",
      { ...world, documents: [{ ...world.documents[0], title: 3 }] },
      "records.documents[0].title",
      "expected a string",
    ],
    [
      "a malformed outline chapter",
      {
        ...world,
        outlines: [
          {
            id: "o",
            books: [
              {
                id: "b",
                title: "B",
                chapters: [{ id: "c", title: "C", scenes: [1] }],
              },
            ],
            updatedAt: 1,
          },
        ],
      },
      "records.outlines[0].books[0].chapters[0].scenes[0]",
      "expected a string",
    ],
    [
      "two records with one key",
      { ...world, documents: [world.documents[0], world.documents[0]] },
      "records.documents[1]",
      'a second record with key "d"',
    ],
    [
      "snapshots that are not an array",
      { ...world, snapshots: 1 },
      "records.snapshots",
      "expected an array",
    ],
    [
      "a collection that is not an array",
      { ...world, requests: {} },
      "records.requests",
      "expected an array",
    ],
  ])("refuses %s", (_, records, path, reason) => {
    expect(parseWorldFile(file(records))._unsafeUnwrapErr()).toEqual({
      kind: "invalid_world_file",
      path,
      reason,
    });
  });

  test.each(
    stores,
  )("reads a file with snapshots and leaves them out (%s)", async (_, open) => {
    const kept = (reason: string, id: number) => ({
      id,
      documentId: id === 1 ? "d" : "gone",
      reason,
      createdAt: 1,
      content: [{ type: "p", id: "x", children: [{ text: "OLD COPY" }] }],
    });
    const text = file({
      ...world,
      snapshots: [
        "periodic",
        "accepted_ai_change",
        "repaired_on_load",
        "sync_conflict",
        // Nothing reads them, so nothing is refused over one.
        "from a later build",
      ].map(kept),
    });
    const target = await open();
    expect(await value(importWorld(target, text))).toEqual(world);
    expect(await value(target.dump())).toEqual(world);
    const again = await value(exportWorld(target, { history: true }));
    expect(again).not.toContain("OLD COPY");
    expect(JSON.parse(again).records.snapshots).toEqual([]);
    target.close();
  });

  test("a file without the key for snapshots is refused, as older builds do", () => {
    const { snapshots: _, ...records } = withoutTrees(world);
    expect(
      parseWorldFile(
        JSON.stringify({ format: "demiurge-world", version: 3, records }),
      )._unsafeUnwrapErr(),
    ).toMatchObject({ path: "records.snapshots", reason: "missing" });
  });

  test("refuses fields beside the records", () => {
    expect(
      parseWorldFile(file(world, { exportedAt: 1 }))._unsafeUnwrapErr(),
    ).toEqual({
      kind: "invalid_world_file",
      path: "exportedAt",
      reason: "not a field of this record",
    });
  });

  test("an invalid file writes nothing", async () => {
    const storage = createMemoryStorage();
    expect(
      await failure(importWorld(storage, file({ ...world, requests: {} }))),
    ).toMatchObject({ kind: "invalid_world_file" });
    expect(await value(storage.dump())).toEqual(emptyWorld);
  });
});
