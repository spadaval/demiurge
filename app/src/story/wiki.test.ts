import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import type { ResultAsync } from "neverthrow";
import { buildContextPacket } from "../agent/context";
import { openIndexedDbStorage } from "../storage/indexeddb";
import { createMemoryStorage } from "../storage/memory";
import type {
  JsonValue,
  StorageAdapter,
  StoredStoryRecord,
} from "../storage/types";
import {
  exportWorld,
  importWorld,
  WORLD_FILE_FORMAT,
} from "../storage/world-file";
import { openTopicsOn, scopeName, topicScopeProblem } from "../talk/scope";
import { createExchange } from "../test/exchange";
import { applyStoryCommand, type StoryCommand } from "./commands";
import { articleSceneCounts, entityBacklinks } from "./queries";
import { formatRef, parseRef } from "./refs";
import {
  executeStoryCommand,
  loadStory,
  saveStory,
  storyFromRecords,
  storyRecordId,
  storyToRecords,
} from "./store";
import {
  newStory,
  parseStory,
  type Ref,
  type SceneLinkKind,
  type Story,
  type StoryError,
  serializeStory,
} from "./story";
import { activeStory } from "./trash";
import {
  defaultFolder,
  holdsOnlyStarterRecords,
  migrateWorldEntries,
  prepareWiki,
  reconcileArticles,
  STARTER_FOLDERS,
  seedStarterFolders,
  starterFolderId,
  wikiTree,
} from "./wiki";

async function value<T, E>(result: ResultAsync<T, E>): Promise<T> {
  return (await result)._unsafeUnwrap();
}

function run(story: Story, ...commands: StoryCommand[]): Story {
  return commands.reduce(
    (current, command) =>
      applyStoryCommand(current, command)._unsafeUnwrap({
        withStackTrace: true,
      }).story,
    story,
  );
}

function refusal(story: Story, command: StoryCommand): StoryError {
  return applyStoryCommand(story, command)._unsafeUnwrapErr();
}

const saltcombe: Ref = { kind: "entity", id: "saltcombe" };

const byId = <T extends { id: string }>(items: readonly T[]) =>
  [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/** A story with a place, and an actor and object to file and link. */
const base = run(
  newStory("A harbour town"),
  {
    type: "addEntity",
    id: "saltcombe",
    name: "Saltcombe",
    kind: "place",
    notes: "A harbour town",
  },
  { type: "addActor", id: "mara", name: "Mara", kind: "person", notes: "" },
  { type: "addObject", id: "lamp", name: "The lamp", notes: "" },
);

const adapters: [string, () => Promise<StorageAdapter>][] = [
  ["memory", async () => createMemoryStorage()],
  [
    "IndexedDB",
    async () =>
      (
        await openIndexedDbStorage({ name: "wiki", factory: new IDBFactory() })
      )._unsafeUnwrap(),
  ],
];

/** Legacy facts as the world-facts store writes them (`src/world/facts.ts`). */
const facts = (kind: string, canonicalName: string): JsonValue => ({
  version: 1,
  kind,
  template: null,
  canonicalName,
  formerNames: [],
  aliases: ["the old town"],
  tags: [],
  fields: { population: { base: null, changes: [] } },
  relations: [],
});

/** A document and the legacy entry on it. */
async function legacyEntry(
  storage: StorageAdapter,
  documentId: string,
  title: string,
  kind: string,
) {
  await value(
    storage.documents.save({
      id: documentId,
      title,
      content: [
        { type: "p", id: `${documentId}-p`, children: [{ text: title }] },
      ],
      updatedAt: 1,
    }),
  );
  await value(
    storage.worldEntries.save({
      documentId,
      facts: facts(kind, title.toLowerCase().replaceAll(" ", "-")),
      updatedAt: 1,
    }),
  );
}

describe("world entities and articles in the story file", () => {
  test("round-trip, and older files read the same", () => {
    const story = run(
      base,
      { type: "addFolder", id: "towns", name: "Towns", parentId: null },
      { type: "fileArticle", ref: saltcombe, folderId: "towns" },
      { type: "setArticleDocument", ref: saltcombe, documentId: "doc-salt" },
      {
        type: "setArticleDocument",
        ref: { kind: "actor", id: "mara" },
        documentId: "doc-mara",
      },
    );
    const text = serializeStory(story);
    expect(serializeStory(parseStory(text)._unsafeUnwrap())).toBe(text);
    expect(parseStory(text)._unsafeUnwrap().entities).toEqual([
      {
        id: "saltcombe",
        name: "Saltcombe",
        kind: "place",
        notes: "A harbour town",
        documentId: "doc-salt",
        folderId: "towns",
      },
    ]);

    // A file from before the Wiki has none of its keys, and writes none.
    const old = serializeStory(newStory("Old"));
    for (const key of [
      "entities",
      "folders",
      "wikiSeeded",
      "migratedEntries",
      "documentId",
      "folderId",
    ]) {
      expect(old).not.toContain(`"${key}"`);
    }
    const read = parseStory(old)._unsafeUnwrap();
    expect(read.entities).toEqual([]);
    expect(read.folders).toEqual([]);
    expect(read.wikiSeeded).toBe(false);
  });

  test("refuses an unknown entity kind or key", () => {
    const bad = (entity: JsonValue) =>
      parseStory(
        JSON.stringify({
          ...JSON.parse(serializeStory(base)),
          entities: [entity],
        }),
      )._unsafeUnwrapErr();
    expect(
      bad({ id: "x", name: "X", kind: "person", notes: "" }).message,
    ).toContain("entities[0].kind");
    expect(
      bad({ id: "x", name: "X", kind: "place", notes: "", colour: "red" })
        .message,
    ).toContain("entities[0].colour is not a known field");
  });
});

describe("an entity as a ref target", () => {
  const linked = run(
    base,
    { type: "addEvent", id: "flood", label: "The flood", summary: "" },
    { type: "addScene", id: "harbour", title: "Harbour", summary: "" },
    { type: "addFact", id: "salt", text: "Salt is taxed", about: [saltcombe] },
    { type: "setParticipant", event: "flood", who: saltcombe, role: "drowned" },
    {
      type: "addOpenQuestion",
      id: "who",
      question: "Who rules?",
      about: [saltcombe],
      conflict: false,
    },
    { type: "setSceneLinks", id: "harbour", how: "reveals", refs: [saltcombe] },
    {
      type: "addKnowledge",
      id: "mara-knows",
      actor: "mara",
      how: "knows",
      what: saltcombe,
    },
  );

  test("can be named by facts, events, questions, scenes and knowledge", () => {
    expect(linked.facts[0]?.about).toEqual([saltcombe]);
    expect(linked.participants[0]?.who).toEqual(saltcombe);
    expect(linked.openQuestions[0]?.about).toEqual([saltcombe]);
    expect(linked.scenes[0]?.reveals).toEqual([saltcombe]);
    expect(linked.knowledge[0]?.what).toEqual(saltcombe);
  });

  test("and by a talk topic, written entity:id", () => {
    expect(formatRef(saltcombe)).toBe("entity:saltcombe");
    expect(parseRef("entity:saltcombe")._unsafeUnwrap()).toEqual(saltcombe);
    const scope = { kind: "record", ref: "entity:saltcombe" } as const;
    expect(topicScopeProblem(linked, scope)).toBeUndefined();
    expect(scopeName(linked, scope)).toEqual({
      kind: "World entity",
      name: "Saltcombe",
      removed: false,
    });
  });

  test("a link to a missing entity is refused", () => {
    expect(
      refusal(base, {
        type: "addFact",
        id: "f",
        text: "",
        about: [{ kind: "entity", id: "nowhere" }],
      }).kind,
    ).toBe("unknown_id");
  });

  test("removing it removes every link to it", () => {
    const after = activeStory(
      run(linked, { type: "removeEntity", id: "saltcombe" }),
    );
    expect(after.entities).toEqual([]);
    expect(after.facts).toEqual([]);
    expect(after.participants).toEqual([]);
    expect(after.openQuestions[0]?.about).toEqual([]);
    expect(after.scenes[0]?.reveals).toEqual([]);
    expect(after.knowledge).toEqual([]);
  });

  test("updateEntity changes only what it is given", () => {
    const after = run(base, {
      type: "updateEntity",
      id: "saltcombe",
      kind: "culture",
    });
    expect(after.entities[0]).toEqual({
      id: "saltcombe",
      name: "Saltcombe",
      kind: "culture",
      notes: "A harbour town",
    });
  });
});

describe("articles", () => {
  test("an actor, object or entity links a document and a folder", () => {
    const story = run(
      base,
      { type: "addFolder", id: "f", name: "F", parentId: null },
      ...(["actor", "object", "entity"] as const).flatMap(
        (kind, i): StoryCommand[] => {
          const ref = { kind, id: ["mara", "lamp", "saltcombe"][i] ?? "" };
          return [
            { type: "setArticleDocument", ref, documentId: `doc-${kind}` },
            { type: "fileArticle", ref, folderId: "f" },
          ];
        },
      ),
    );
    expect(story.actors[0]).toMatchObject({
      documentId: "doc-actor",
      folderId: "f",
    });
    expect(story.objects[0]).toMatchObject({
      documentId: "doc-object",
      folderId: "f",
    });
    expect(story.entities[0]).toMatchObject({
      documentId: "doc-entity",
      folderId: "f",
    });
    const cleared = run(
      story,
      { type: "setArticleDocument", ref: saltcombe, documentId: null },
      { type: "fileArticle", ref: saltcombe, folderId: null },
    );
    expect(cleared.entities[0]).toEqual(base.entities[0]);
  });

  test("refuses a record that is not an article, or a missing folder", () => {
    const story = run(base, {
      type: "addFact",
      id: "f",
      text: "",
      about: [],
    });
    expect(
      refusal(story, {
        type: "setArticleDocument",
        ref: { kind: "fact", id: "f" },
        documentId: "d",
      }).kind,
    ).toBe("invalid_command");
    expect(
      refusal(story, { type: "fileArticle", ref: saltcombe, folderId: "none" })
        .kind,
    ).toBe("unknown_id");
    expect(
      refusal(story, {
        type: "fileArticle",
        ref: { kind: "entity", id: "none" },
        folderId: null,
      }).kind,
    ).toBe("unknown_id");
  });
});

describe("folders", () => {
  const nested = run(
    base,
    { type: "addFolder", id: "a", name: "A", parentId: null },
    { type: "addFolder", id: "b", name: "B", parentId: "a" },
    { type: "addFolder", id: "c", name: "C", parentId: "b" },
    { type: "addFolder", id: "d", name: "D", parentId: null },
  );

  test("are added after their siblings", () => {
    expect(nested.folders.map(({ id, order }) => [id, order])).toEqual([
      ["a", 0],
      ["b", 0],
      ["c", 0],
      ["d", 1],
    ]);
  });

  test("can't be moved inside themselves or a folder inside them", () => {
    for (const parentId of ["a", "b", "c"]) {
      expect(
        refusal(nested, { type: "moveFolder", id: "a", parentId }).kind,
      ).toBe("self_relation");
    }
    const moved = run(nested, { type: "moveFolder", id: "c", parentId: null });
    expect(moved.folders.find((f) => f.id === "c")).toEqual({
      id: "c",
      name: "C",
      parentId: null,
      order: 2,
    });
    expect(
      run(nested, {
        type: "moveFolder",
        id: "d",
        parentId: "c",
        order: 5,
      }).folders.find((f) => f.id === "d"),
    ).toEqual({ id: "d", name: "D", parentId: "c", order: 5 });
  });

  test("removing one moves its folders and articles up, keeping their documents", () => {
    const filled = run(
      nested,
      { type: "fileArticle", ref: saltcombe, folderId: "b" },
      { type: "setArticleDocument", ref: saltcombe, documentId: "doc-salt" },
      {
        type: "fileArticle",
        ref: { kind: "actor", id: "mara" },
        folderId: "c",
      },
    );
    const after = run(filled, { type: "removeFolder", id: "b" });
    expect(after.folders.map((f) => [f.id, f.parentId])).toEqual([
      ["a", null],
      ["c", "a"],
      ["d", null],
    ]);
    expect(after.entities[0]).toMatchObject({
      folderId: "a",
      documentId: "doc-salt",
    });
    expect(after.actors[0]?.folderId).toBe("c");

    const top = run(after, { type: "removeFolder", id: "a" });
    expect(top.entities[0]).toMatchObject({
      id: "saltcombe",
      documentId: "doc-salt",
    });
    expect(top.entities[0]?.folderId).toBeUndefined();
    expect(top.folders.find((f) => f.id === "c")?.parentId).toBeNull();
  });

  test.each(
    adapters,
  )("persist as story records, and a delete leaves a tombstone (%s)", async (_, make) => {
    const storage = await make();
    await value(saveStory(storage, nested, 1));
    const ids = (await value(storage.storyRecords.list())).map((r) => r.id);
    expect(ids).toContain(storyRecordId("folder", "b"));
    await value(
      executeStoryCommand(storage, { type: "removeFolder", id: "b" }, 2),
    );
    expect(
      (await value(storage.storyRecords.listTombstones())).map((t) => t.key),
    ).toEqual([storyRecordId("folder", "b")]);
    expect((await value(loadStory(storage))).folders.map((f) => f.id)).toEqual([
      "a",
      "c",
      "d",
    ]);
  });
});

describe("wikiTree", () => {
  test("nests folders by order and lists articles by name", () => {
    const story = run(
      base,
      { type: "addFolder", id: "z", name: "Z", parentId: null },
      { type: "addFolder", id: "a", name: "A", parentId: null },
      { type: "addFolder", id: "inner", name: "Inner", parentId: "z" },
      { type: "fileArticle", ref: saltcombe, folderId: "inner" },
    );
    const tree = wikiTree(story);
    expect(tree.folders.map((f) => f.folder.id)).toEqual(["z", "a"]);
    expect(
      tree.folders[0]?.folders[0]?.articles.map((a) => a.record.id),
    ).toEqual(["saltcombe"]);
    expect(tree.articles.map((a) => a.record.name)).toEqual([
      "Mara",
      "The lamp",
    ]);
  });

  test("shows a merged loop, a missing parent and a missing folder at the top", () => {
    // What two devices' moves can merge into: a inside b, b inside a.
    const story: Story = {
      ...base,
      folders: [
        { id: "a", name: "A", parentId: "b", order: 0 },
        { id: "b", name: "B", parentId: "a", order: 1 },
        { id: "child", name: "Child", parentId: "a", order: 0 },
        { id: "orphan", name: "Orphan", parentId: "gone", order: 2 },
      ],
      entities: base.entities.map((e) => ({ ...e, folderId: "gone" })),
    };
    const loaded = storyFromRecords(
      // A story holding the loop still loads.
      (
        JSON.parse(serializeStory(story)) as { folders: JsonValue[] }
      ).folders.map((data, i) => ({
        id: `folder/${i}`,
        kind: "folder",
        data,
      })),
    );
    expect(loaded.isOk()).toBe(true);
    const tree = wikiTree(story);
    expect(tree.folders.map((f) => f.folder.id)).toEqual(["a", "b", "orphan"]);
    expect(tree.folders[0]?.folders.map((f) => f.folder.id)).toEqual(["child"]);
    expect(tree.articles.map((a) => a.record.id)).toContain("saltcombe");
  });
});

describe("starter folders", () => {
  test("seed once, and never again once deleted", () => {
    const seeded = seedStarterFolders(newStory(""));
    expect(seeded.folders.map((f) => f.name)).toEqual([
      "People",
      "Organizations",
      "Places",
      "Cultures",
      "Magic",
      "Objects",
      "History",
    ]);
    expect(seeded.wikiSeeded).toBe(true);
    const emptied = run(
      seeded,
      ...seeded.folders.map(
        (f): StoryCommand => ({ type: "removeFolder", id: f.id }),
      ),
    );
    expect(seedStarterFolders(emptied).folders).toEqual([]);
  });

  test("a story that already has folders is marked, not seeded", () => {
    const own = run(base, {
      type: "addFolder",
      id: "mine",
      name: "Mine",
      parentId: null,
    });
    const after = seedStarterFolders(own);
    expect(after.folders.map((f) => f.id)).toEqual(["mine"]);
    expect(after.wikiSeeded).toBe(true);
  });

  test.each(
    adapters,
  )("seed the existing default world when it opens, once (%s)", async (_, make) => {
    const storage = await make();
    // A world from before the Wiki, with a bible and no folders.
    await value(saveStory(storage, base, 1));
    const first = await value(prepareWiki(storage, 2));
    expect(first.saved).toContain("wikiSeeded");
    const story = await value(loadStory(storage));
    expect(byId(story.folders)).toEqual(byId(STARTER_FOLDERS));
    expect(story.actors).toEqual(base.actors);

    for (const folder of story.folders) {
      await value(
        executeStoryCommand(
          storage,
          { type: "removeFolder", id: folder.id },
          3,
        ),
      );
    }
    const again = await value(prepareWiki(storage, 4));
    expect(again.changes).toEqual([]);
    expect((await value(loadStory(storage))).folders).toEqual([]);
  });

  test("two devices that each seed an empty world merge into one set", async () => {
    const [a, b] = [createMemoryStorage(), createMemoryStorage()];
    await value(prepareWiki(a, 10));
    await value(prepareWiki(b, 20));
    const fromA = await value(a.storyRecords.list());
    const fromB = await value(b.storyRecords.list());
    // The same records, by ID and content: only the write times differ.
    const content = (records: StoredStoryRecord[]) =>
      records.map(({ id, kind, data }) => ({ id, kind, data }));
    expect(content(fromA)).toEqual(content(fromB));

    // A sync merges record by record, by ID: B's records land in A.
    for (const record of fromB) await value(a.storyRecords.save(record));
    const merged = await value(loadStory(a));
    expect(byId(merged.folders)).toEqual(byId(STARTER_FOLDERS));
    expect(merged.wikiSeeded).toBe(true);
    expect(await value(a.storyRecords.list())).toHaveLength(fromA.length);
    expect(fromA.map((r) => r.id).sort()).toEqual(
      [
        ...STARTER_FOLDERS.map((f) => storyRecordId("folder", f.id)),
        "story",
        "sceneOrder",
        "timeline",
        "wikiSeeded",
      ].sort(),
    );
  });
});

describe("holdsOnlyStarterRecords", () => {
  const records = (story: Story) => storyToRecords(story)._unsafeUnwrap();
  const seeded = seedStarterFolders(newStory(""));

  test("a new world's bible, seeded or not, holds nothing the writer made", () => {
    expect(holdsOnlyStarterRecords([])).toBe(true);
    expect(holdsOnlyStarterRecords(records(seeded))).toBe(true);
    expect(holdsOnlyStarterRecords(records(newStory("")))).toBe(true);
  });

  test("deleting starter folders makes nothing", () => {
    const fewer = { ...seeded, folders: seeded.folders.slice(2) };
    expect(holdsOnlyStarterRecords(records(fewer))).toBe(true);
  });

  test("a renamed starter folder, a premise or any record is the writer's", () => {
    const [first, ...rest] = seeded.folders;
    if (first === undefined) throw new Error("no starter folders");
    for (const story of [
      { ...seeded, folders: [{ ...first, name: "Folk" }, ...rest] },
      { ...seeded, premise: "A keeper lies." },
      {
        ...seeded,
        folders: [
          ...seeded.folders,
          { id: "mine", name: "Mine", parentId: null, order: 9 },
        ],
      },
      run(seeded, {
        type: "addActor",
        id: "mara",
        name: "Mara",
        kind: "person",
        notes: "",
      }),
    ]) {
      expect(holdsOnlyStarterRecords(records(story))).toBe(false);
    }
  });
});

describe("defaultFolder", () => {
  const seeded = seedStarterFolders(newStory(""));

  test("files each kind in its starter folder, and the rest at the top", () => {
    expect(
      (
        [
          "person",
          "organization",
          "place",
          "culture",
          "magic_system",
          "object",
          "technology",
          "natural_law",
          "species",
          "note",
        ] as const
      ).map((kind) => [kind, defaultFolder(seeded, kind)]),
    ).toEqual([
      ["person", "starter-people"],
      ["organization", "starter-organizations"],
      ["place", "starter-places"],
      ["culture", "starter-cultures"],
      ["magic_system", "starter-magic"],
      ["object", "starter-objects"],
      ["technology", null],
      ["natural_law", null],
      ["species", null],
      ["note", null],
    ]);
  });

  test("gives the top once the starter folder is removed", () => {
    const without = run(seeded, { type: "removeFolder", id: "starter-places" });
    expect(defaultFolder(without, "place")).toBeNull();
  });

  test("is where an add command files a record no folder was named for", () => {
    const story = run(
      seeded,
      { type: "addActor", id: "mara", name: "Mara", kind: "person", notes: "" },
      { type: "addObject", id: "lamp", name: "Lamp", notes: "" },
      {
        type: "addEntity",
        id: "law",
        name: "Tides",
        kind: "natural_law",
        notes: "",
      },
      {
        type: "addEntity",
        id: "cove",
        name: "Cove",
        kind: "place",
        notes: "",
        folderId: null,
      },
    );
    expect(story.actors[0]?.folderId).toBe("starter-people");
    expect(story.objects[0]?.folderId).toBe("starter-objects");
    expect(story.entities.map((e) => e.folderId)).toEqual([
      undefined,
      undefined,
    ]);
  });
});

describe("legacy world entries", () => {
  test("opening a world with Trash skips hidden prose without marking it migrated", () => {
    const removed = run(base, { type: "removeDocument", id: "loose" });
    const late = { documentId: "loose", kind: "person", name: "Ivo" } as const;
    expect(migrateWorldEntries(removed, [])).toEqual(removed);
    expect(migrateWorldEntries(removed, [late])).toEqual(removed);
    const restored = run(removed, { type: "restoreDocument", id: "loose" });
    expect(migrateWorldEntries(restored, [late]).migratedEntries).toContain(
      "loose",
    );
  });

  test("become records linked to their documents, once", () => {
    const story = migrateWorldEntries(seedStarterFolders(base), [
      { documentId: "doc-mara", kind: "person", name: "mara" },
      { documentId: "doc-guild", kind: "organization", name: "The Guild" },
      { documentId: "doc-reef", kind: "natural_law", name: "Tides" },
      { documentId: "doc-arrival", kind: "scene", name: "Arrival" },
      { documentId: "doc-salt", kind: "place", name: "Saltcombe" },
    ]);
    // An actor or entity of that kind and name is linked, not made twice.
    expect(story.actors).toEqual([
      { ...base.actors[0], documentId: "doc-mara" } as (typeof story.actors)[0],
      {
        id: "entry-doc-guild",
        name: "The Guild",
        kind: "organization",
        notes: "",
        documentId: "doc-guild",
        folderId: starterFolderId("organizations"),
      },
    ]);
    expect(story.entities).toEqual([
      {
        ...base.entities[0],
        documentId: "doc-salt",
      } as (typeof story.entities)[0],
      {
        id: "entry-doc-reef",
        name: "Tides",
        kind: "natural_law",
        notes: "",
        documentId: "doc-reef",
      },
    ]);
    expect(story.migratedEntries.sort()).toEqual([
      "doc-guild",
      "doc-mara",
      "doc-reef",
      "doc-salt",
    ]);

    // Removed later, it isn't made again.
    const removed = run(story, { type: "removeEntity", id: "entry-doc-reef" });
    const again = migrateWorldEntries(removed, [
      { documentId: "doc-reef", kind: "natural_law", name: "Tides" },
    ]);
    expect(activeStory(again).entities.map((e) => e.id)).toEqual(["saltcombe"]);
  });

  test.each(
    adapters,
  )("in a stored world migrate on open, keeping documents and entries (%s)", async (_, make) => {
    const storage = await make();
    await legacyEntry(storage, "doc-ivo", "Ivo", "person");
    await legacyEntry(storage, "doc-flats", "Ashen Flats", "place");
    await legacyEntry(storage, "doc-ch1", "Chapter one", "scene");
    await value(
      storage.worldEntries.save({
        documentId: "doc-broken",
        facts: { kind: "dragon" },
        updatedAt: 1,
      }),
    );
    // An entry whose document is gone keeps its name and document ID.
    await value(
      storage.worldEntries.save({
        documentId: "doc-lost",
        facts: facts("species", "selkie"),
        updatedAt: 1,
      }),
    );
    const documentsBefore = await value(storage.documents.list());
    const entriesBefore = await value(storage.worldEntries.list());

    await value(prepareWiki(storage, 5));
    const story = await value(loadStory(storage));
    expect(story.actors).toEqual([
      {
        id: "entry-doc-ivo",
        name: "Ivo",
        kind: "person",
        notes: "",
        documentId: "doc-ivo",
        folderId: starterFolderId("people"),
      },
    ]);
    expect(
      story.entities.map(({ name, kind, documentId, folderId }) => ({
        name,
        kind,
        documentId,
        folderId,
      })),
    ).toEqual([
      {
        name: "Ashen Flats",
        kind: "place",
        documentId: "doc-flats",
        folderId: starterFolderId("places"),
      },
      {
        name: "selkie",
        kind: "species",
        documentId: "doc-lost",
        folderId: undefined,
      },
    ]);
    expect(await value(storage.documents.list())).toEqual(documentsBefore);
    expect(await value(storage.worldEntries.list())).toEqual(entriesBefore);

    // Opening again changes nothing.
    expect((await value(prepareWiki(storage, 6))).changes).toEqual([]);
  });

  test.each(
    adapters,
  )("in an imported version 1 world file migrate, and the world exports losslessly (%s)", async (_, make) => {
    const source = createMemoryStorage();
    await legacyEntry(source, "doc-ivo", "Ivo", "person");
    await legacyEntry(source, "doc-flats", "Ashen Flats", "place");
    const dumped = await value(source.dump());
    // A version 1 file: no agent, talk or tree records, and no bible yet.
    const {
      agentRecords: _a,
      talkRecords: _t,
      treeRecords: _s,
      ...v1
    } = dumped;
    const file = JSON.stringify({
      format: WORLD_FILE_FORMAT,
      version: 1,
      records: { ...v1, snapshots: [] },
    });

    const storage = await make();
    await value(importWorld(storage, file));
    await value(prepareWiki(storage, 7));
    const story = await value(loadStory(storage));
    expect(story.actors.map((a) => a.documentId)).toEqual(["doc-ivo"]);
    expect(story.entities.map((e) => e.documentId)).toEqual(["doc-flats"]);

    const exported = await value(exportWorld(storage));
    const copy = createMemoryStorage();
    await value(importWorld(copy, exported));
    expect(JSON.parse(await value(exportWorld(copy)))).toEqual(
      JSON.parse(exported),
    );
    expect(await value(loadStory(copy))).toEqual(story);
    expect((await value(prepareWiki(copy, 8))).changes).toEqual([]);
  });
});

describe("entityBacklinks", () => {
  test("lists the scenes in telling order with how, and the records naming it", () => {
    const story = run(
      base,
      { type: "addEvent", id: "flood", label: "The flood", summary: "" },
      { type: "addScene", id: "one", title: "One", summary: "" },
      { type: "addScene", id: "two", title: "Two", summary: "" },
      { type: "addScene", id: "three", title: "Three", summary: "" },
      { type: "setSceneDocument", id: "three", documentId: "doc-three" },
      { type: "setSceneLinks", id: "three", how: "plants", refs: [saltcombe] },
      { type: "setSceneLinks", id: "three", how: "reveals", refs: [saltcombe] },
      { type: "setSceneLinks", id: "one", how: "implies", refs: [saltcombe] },
      { type: "moveScene", id: "three", index: 0 },
      { type: "addFact", id: "f2", text: "", about: [saltcombe] },
      { type: "addFact", id: "f1", text: "", about: [saltcombe] },
      { type: "addFact", id: "other", text: "", about: [] },
      { type: "setParticipant", event: "flood", who: saltcombe, role: "" },
      {
        type: "addOpenQuestion",
        id: "q",
        question: "Who rules?",
        about: [],
        conflict: false,
      },
      {
        type: "addCandidate",
        questionId: "q",
        id: "council",
        answer: "The council",
        touches: [saltcombe],
      },
    );
    expect(entityBacklinks(story, saltcombe)).toEqual({
      scenes: [
        {
          id: "three",
          title: "Three",
          index: 0,
          documentId: "doc-three",
          links: ["reveals", "plants"],
        },
        { id: "one", title: "One", index: 1, links: ["implies"] },
      ],
      facts: [
        { id: "f1", how: ["about"] },
        { id: "f2", how: ["about"] },
      ],
      events: [{ id: "flood", how: ["participant"] }],
      drives: [],
      openQuestions: [{ id: "q", how: ["candidate council touches"] }],
    });
  });

  test("finds an actor's scenes, viewpoint and drives", () => {
    const mara: Ref = { kind: "actor", id: "mara" };
    const story = run(
      base,
      { type: "addScene", id: "s", title: "S", summary: "" },
      { type: "setSceneActors", id: "s", actors: ["mara"] },
      { type: "setSceneViewpoint", id: "s", actor: "mara" },
      {
        type: "addDrive",
        id: "keep",
        actorId: "mara",
        want: "Keep the light",
        stakes: "",
        method: "",
      },
    );
    const links = entityBacklinks(story, mara);
    expect(links.scenes).toEqual([
      { id: "s", title: "S", index: 0, links: ["actor", "viewpoint"] },
    ]);
    expect(links.drives).toEqual([{ id: "keep", how: ["actor"] }]);
  });

  test("the scene counts of all articles agree with it, whatever the role and Trash", () => {
    const refs: Ref[] = [
      { kind: "actor", id: "mara" },
      // The same ID in another kind is another article.
      { kind: "object", id: "mara" },
      { kind: "object", id: "lamp" },
      saltcombe,
      { kind: "actor", id: "nobody" },
    ];
    const links = (id: string, how: SceneLinkKind, ...refs: Ref[]) =>
      ({ type: "setSceneLinks", id, how, refs }) as const;
    const mara: Ref = { kind: "actor", id: "mara" };
    const lamp: Ref = { kind: "object", id: "lamp" };
    const scene = (id: string) =>
      ({ type: "addScene", id, title: id, summary: "" }) as const;
    const story = run(
      base,
      { type: "addObject", id: "mara", name: "The Mara", notes: "" },
      { type: "addFact", id: "f", text: "Lit", about: [lamp] },
      scene("all"),
      scene("seen"),
      scene("gone"),
      { type: "setSceneActors", id: "all", actors: ["mara"] },
      { type: "setSceneViewpoint", id: "all", actor: "mara" },
      links("all", "reveals", mara, lamp, { kind: "fact", id: "f" }),
      links("all", "plants", lamp, saltcombe),
      { type: "setSceneViewpoint", id: "seen", actor: "mara" },
      links("seen", "paysOff", { kind: "object", id: "mara" }),
      { type: "setSceneActors", id: "gone", actors: ["mara"] },
      links("gone", "withholds", lamp, saltcombe),
      { type: "removeScene", id: "gone" },
    );
    const counts = articleSceneCounts(story);
    const counted = refs.map((ref) => counts.get(formatRef(ref)) ?? 0);
    expect(counted).toEqual([2, 1, 1, 1, 0]);
    expect(counted).toEqual(
      refs.map((ref) => entityBacklinks(story, ref).scenes.length),
    );
    expect([...counts.keys()].sort()).toEqual(
      [mara, { kind: "object", id: "mara" } as const, lamp, saltcombe]
        .map(formatRef)
        .sort(),
    );
  });
});

describe("devices that migrate one entry differently", () => {
  test.each(
    adapters,
  )("settle on one record once each has the other's (%s)", async (_, make) => {
    const laptop = { storage: await make() };
    const phone = { storage: await make() };
    const exchange = createExchange(laptop.storage, phone.storage);
    // Both hold the legacy entry; only the laptop holds the actor, unlinked,
    // with a fact about it. The phone hasn't received either.
    for (const { storage } of [laptop, phone]) {
      await legacyEntry(storage, "doc-mara", "Mara", "person");
    }
    await value(
      saveStory(
        laptop.storage,
        run(base, {
          type: "addFact",
          id: "keeper",
          text: "",
          about: [{ kind: "actor", id: "mara" }],
        }),
        1,
      ),
    );
    await value(prepareWiki(laptop.storage, 2));
    await value(prepareWiki(phone.storage, 3));
    // The phone names the record its migration made before that.
    await value(
      executeStoryCommand(
        phone.storage,
        {
          type: "addFact",
          id: "lamp-lighter",
          text: "",
          about: [{ kind: "actor", id: "entry-doc-mara" }],
        },
        4,
      ),
    );

    await exchange();
    // Merged, both devices hold both records for doc-mara until they open.
    expect(
      (await value(loadStory(laptop.storage))).actors.map((a) => a.id),
    ).toEqual(["entry-doc-mara", "mara"]);

    await value(prepareWiki(laptop.storage, 5));
    await value(prepareWiki(phone.storage, 6));
    await exchange();

    for (const { storage } of [laptop, phone]) {
      const story = await value(loadStory(storage));
      expect(story.actors).toEqual([
        {
          id: "mara",
          name: "Mara",
          kind: "person",
          notes: "",
          documentId: "doc-mara",
          folderId: starterFolderId("people"),
        },
      ]);
      expect(
        story.facts.map((f) => [f.id, f.about.map((r) => formatRef(r))]),
      ).toEqual([
        ["keeper", ["actor:mara"]],
        ["lamp-lighter", ["actor:mara"]],
      ]);
      expect((await value(prepareWiki(storage, 7))).changes).toEqual([]);
      // A talk topic, and its agent session, started on the phone's record
      // before the fold still find the article.
      const scope = { kind: "record", ref: "actor:entry-doc-mara" } as const;
      expect(topicScopeProblem(story, scope)).toBeUndefined();
      expect(scopeName(story, scope)).toEqual({
        kind: "Actor",
        name: "Mara",
        removed: false,
      });
      const packet = await value(buildContextPacket(storage, scope));
      expect(packet.sections[0]?.title).toBe("actor:mara");
      const topic = {
        id: "t",
        title: "Who is she?",
        status: "open",
        scope,
      } as unknown as Parameters<typeof openTopicsOn>[0][number];
      expect(
        openTopicsOn(
          [topic],
          new Map(),
          { kind: "record", ref: "actor:mara" },
          story,
        ),
      ).toEqual([topic]);
    }
    const records = async (storage: StorageAdapter) =>
      (await value(storage.storyRecords.list())).map(({ id, data }) => ({
        id,
        data,
      }));
    expect(await records(phone.storage)).toEqual(await records(laptop.storage));
  });

  test("records that share a document fold; references move over, and a late one too", () => {
    const merged = run(
      {
        ...base,
        actors: [
          // Two devices each linked their own record to doc-mara.
          ...base.actors.map((a) => ({ ...a, documentId: "doc-mara" })),
          {
            id: "entry-doc-mara",
            name: "Mara",
            kind: "person",
            notes: "From the old wiki",
            documentId: "doc-mara",
            folderId: "starter-people",
          },
        ],
        migratedEntries: ["doc-mara", "doc-lost"],
      },
      { type: "addEvent", id: "storm", label: "Storm", summary: "" },
      { type: "addScene", id: "s", title: "S", summary: "" },
      { type: "setSceneActors", id: "s", actors: ["mara", "entry-doc-mara"] },
      { type: "setSceneViewpoint", id: "s", actor: "entry-doc-mara" },
      {
        type: "addDrive",
        id: "d",
        actorId: "entry-doc-mara",
        want: "",
        stakes: "",
        method: "",
      },
      {
        type: "addMembership",
        id: "m",
        member: "mara",
        group: "entry-doc-mara",
      },
      {
        type: "setParticipant",
        event: "storm",
        who: { kind: "actor", id: "mara" },
        role: "keeper",
      },
      {
        type: "setParticipant",
        event: "storm",
        who: { kind: "actor", id: "entry-doc-mara" },
        role: "keeper too",
      },
      {
        type: "addKnowledge",
        id: "k",
        actor: "entry-doc-mara",
        how: "knows",
        what: { kind: "actor", id: "entry-doc-mara" },
      },
    );
    const after = reconcileArticles(merged);
    // The record migration didn't make is kept, with the other's notes and
    // folder, and an alias records where the other went.
    expect(after.aliases).toEqual([
      { kind: "actor", from: "entry-doc-mara", to: "mara" },
    ]);
    expect(after.actors).toEqual([
      {
        id: "mara",
        name: "Mara",
        kind: "person",
        notes: "From the old wiki",
        documentId: "doc-mara",
        folderId: "starter-people",
      },
    ]);
    expect(after.scenes[0]).toMatchObject({
      actors: ["mara"],
      viewpoint: "mara",
    });
    expect(after.drives[0]?.actorId).toBe("mara");
    expect(after.memberships).toEqual([]);
    expect(after.participants.map((p) => p.role)).toEqual(["keeper"]);
    expect(after.knowledge[0]).toMatchObject({
      actor: "mara",
      what: { kind: "actor", id: "mara" },
    });
    expect(reconcileArticles(after)).toEqual(after);

    // A reference written elsewhere to the record already folded away.
    const late = {
      ...after,
      facts: [
        {
          id: "late",
          text: "",
          about: [{ kind: "actor", id: "entry-doc-mara" } as const],
        },
      ],
    };
    expect(reconcileArticles(late).facts[0]?.about).toEqual([
      { kind: "actor", id: "mara" },
    ]);
  });
  test.each(
    adapters,
  )("that each linked a different actor of the name settle on one (%s)", async (_, make) => {
    const laptop = { storage: await make() };
    const phone = { storage: await make() };
    const exchange = createExchange(laptop.storage, phone.storage);
    for (const [{ storage }, id, at] of [
      [laptop, "mara-a", 1],
      [phone, "mara-b", 2],
    ] as const) {
      await legacyEntry(storage, "doc-mara", "Mara", "person");
      await value(
        saveStory(
          storage,
          run(
            newStory(""),
            { type: "addActor", id, name: "Mara", kind: "person", notes: "" },
            {
              type: "addFact",
              id: `about-${id}`,
              text: "",
              about: [{ kind: "actor", id }],
            },
          ),
          at,
        ),
      );
    }
    await value(prepareWiki(laptop.storage, 3));
    await value(prepareWiki(phone.storage, 4));
    for (let round = 0; round < 2; round += 1) {
      await exchange();
      await value(prepareWiki(laptop.storage, 5 + round));
      await value(prepareWiki(phone.storage, 5 + round));
    }
    const records = async (storage: StorageAdapter) =>
      (await value(storage.storyRecords.list())).map(({ id, data }) => ({
        id,
        data,
      }));
    for (const { storage } of [laptop, phone]) {
      const story = await value(loadStory(storage));
      expect(story.actors.map((a) => [a.id, a.documentId])).toEqual([
        ["mara-a", "doc-mara"],
      ]);
      expect(story.facts.map((f) => f.about.map(formatRef))).toEqual([
        ["actor:mara-a"],
        ["actor:mara-a"],
      ]);
      expect(story.aliases).toEqual([
        { kind: "actor", from: "mara-b", to: "mara-a" },
      ]);
      expect((await value(prepareWiki(storage, 9))).changes).toEqual([]);
    }
    expect(await records(phone.storage)).toEqual(await records(laptop.storage));
  });

  test("a namesake added after migration stays its own record", async () => {
    const storage = createMemoryStorage();
    await legacyEntry(storage, "doc-mara", "Mara", "person");
    await value(prepareWiki(storage, 1));
    const commands: StoryCommand[] = [
      { type: "updateActor", id: "entry-doc-mara", notes: "The queen" },
      {
        type: "addFact",
        id: "crowned",
        text: "",
        about: [{ kind: "actor", id: "entry-doc-mara" }],
      },
      {
        type: "addActor",
        id: "another-mara",
        name: "Mara",
        kind: "person",
        notes: "A different character",
      },
      {
        type: "addFact",
        id: "fisher",
        text: "",
        about: [{ kind: "actor", id: "another-mara" }],
      },
    ];
    for (const command of commands) {
      await value(executeStoryCommand(storage, command, 2));
    }
    const before = await value(loadStory(storage));
    expect((await value(prepareWiki(storage, 3))).changes).toEqual([]);
    expect(await value(loadStory(storage))).toEqual(before);
    expect(before.actors.map((a) => [a.id, a.notes, a.documentId])).toEqual([
      ["another-mara", "A different character", undefined],
      ["entry-doc-mara", "The queen", "doc-mara"],
    ]);
  });

  test("one document is one article: a second link is refused", () => {
    const linked = run(
      base,
      { type: "setArticleDocument", ref: saltcombe, documentId: "doc-salt" },
      { type: "addScene", id: "s", title: "S", summary: "" },
      { type: "setSceneDocument", id: "s", documentId: "doc-scene" },
    );
    for (const documentId of ["doc-salt", "doc-scene"]) {
      expect(
        refusal(linked, {
          type: "setArticleDocument",
          ref: { kind: "actor", id: "mara" },
          documentId,
        }).message,
      ).toContain("is already linked by");
    }
    // Linking a record to the document it already has is fine.
    expect(
      applyStoryCommand(linked, {
        type: "setArticleDocument",
        ref: saltcombe,
        documentId: "doc-salt",
      }).isOk(),
    ).toBe(true);
  });
});
