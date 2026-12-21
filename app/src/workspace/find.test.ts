import { afterEach, expect, spyOn, test } from "bun:test";
import assert from "node:assert/strict";
import { IDBFactory } from "fake-indexeddb";
import { err, errAsync, okAsync, ResultAsync } from "neverthrow";
import { createArticleDrafts } from "~/app/article-drafts";
import { createArticles } from "~/app/articles";
import { createBible } from "~/app/bible";
import { articleDraftKey, documentDraftKey } from "~/app/draft-key";
import { createFolders } from "~/app/folders";
import { createManuscriptPages } from "~/app/manuscript-pages";
import { getPassagesController } from "~/app/passages-controller";
import { createSidebarStore } from "~/app/sidebar";
import { createTitleDrafts } from "~/app/title-drafts";
import { createWritingMetadata } from "~/app/writing-metadata";
import { countWords } from "~/manuscript/words";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter, StoredDocument } from "~/storage/types";
import { SCRATCHPAD_ID } from "~/story/scratchpad-id";
import { saveStory } from "~/story/store";
import { newStory, type Scene, type Story } from "~/story/story";
import { createConnectedStorage } from "./connected-storage";
import { createStorageConnection } from "./connection";
import { createFind, type Find, type FindHit } from "./find";
import { createWorkspace } from "./workspace";
import { createWriting } from "./writing";

const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0).reverse()) stop();
});
const tick = async () => {
  for (let i = 0; i < 25; i++) await Promise.resolve();
};
const failure = {
  kind: "failure",
  operation: "load",
  message: "Unavailable",
  cause: null,
} as const;
const doc = (id: string, text: string) => ({
  id,
  title: `Draft ${id}`,
  updatedAt: 1,
  content: [{ type: "p", id: "prose", children: [{ text }] }],
});
const scene = (id: string, documentId?: string): Scene => ({
  id,
  title: "Same title",
  summary: "PRIVATE scene plan",
  actors: [],
  depicts: [],
  pressures: [],
  reveals: [],
  implies: [],
  withholds: [],
  plants: [],
  paysOff: [],
  ...(documentId ? { documentId } : {}),
});
async function fixture(
  storage: StorageAdapter,
  options: {
    readOnly?: boolean;
    worldId?: string;
    currentVersion?: () => Promise<string | null>;
  } = {},
) {
  const connected = { ...storage, close() {} };
  const connection = createStorageConnection(connected, () =>
    okAsync(connected),
  );
  const preferences = new Map<string, string>();
  const tabStore = {
    getItem: (key: string) => preferences.get(key) ?? null,
    setItem: (key: string, value: string) => {
      preferences.set(key, value);
    },
  };
  const workspace = createWorkspace({
    worldId: options.worldId ?? "world",
    connection,
    readOnly: options.readOnly ?? false,
    tabStore,
    schedule: () => () => {},
  });
  const bible = createBible(
    createConnectedStorage(connection, workspace.readOnly),
  );
  const articleDrafts = createArticleDrafts(bible, workspace);
  const titleDrafts = createTitleDrafts();
  const manuscriptPages = createManuscriptPages(bible, workspace);
  const sidebar = createSidebarStore(tabStore, workspace.worldId);
  const articles = createArticles(bible, workspace);
  const folders = createFolders(bible, workspace);
  const metadata = createWritingMetadata({
    titleDrafts,
    manuscriptPages,
    sidebar,
    articles,
    folders,
  });
  const writing = createWriting({
    workspace,
    bible,
    articleDrafts,
    metadata,
    ...options,
  });
  const find = createFind(writing);
  stops.push(() => {
    writing.dispose();
    for (const id of workspace.loaded.get()) workspace.session(id)?.dispose();
  });
  await writing.refresh();
  return {
    workspace,
    bible,
    articleDrafts,
    titleDrafts,
    manuscriptPages,
    sidebar,
    articles,
    folders,
    writing,
    find,
    preferences,
  };
}
function results(find: Find, query: string, options = {}) {
  const result = find.search(query, options);
  if (result.kind !== "ready")
    throw Error(`Expected ready, got ${result.kind}`);
  return result;
}
function hit(find: Find, query: string): FindHit {
  const found = results(find, query).hits[0];
  if (!found) throw Error(`No hit for ${query}`);
  return found;
}
async function seed(
  storage: StorageAdapter,
  story: Story = { ...newStory(""), scenes: [scene("one", "doc")] },
) {
  (await saveStory(storage, story))._unsafeUnwrap();
  (
    await storage.documents.save(doc("doc", "Original visible words."))
  )._unsafeUnwrap();
}

for (const adapter of ["memory", "IndexedDB"] as const) {
  const open = async () => {
    const storage =
      adapter === "memory"
        ? createMemoryStorage()
        : (
            await openIndexedDbStorage({
              name: "find",
              factory: new IDBFactory(),
            })
          )._unsafeUnwrap();
    stops.push(() => storage.close());
    return storage;
  };
  test(`${adapter}: authorized fields, aliases, repeated locations and note cuts in all body kinds`, async () => {
    const base = await open();
    const story: Story = {
      ...newStory("PRIVATE world"),
      books: ["b1", "b2"].map((id, order) => ({
        id,
        order,
        title: "The Salt Light",
        synopsis: `book-synopsis-${id}`,
        notes: `book-notes-${id}`,
        summary: `book-craft-summary-${id}`,
        eraNotes: `book-craft-era-${id}`,
      })),
      chapters: ["c1", "c2", "c3"].map((id, order) => ({
        id,
        order,
        bookId: order === 2 ? "b2" : "b1",
        title: "The Lamp",
        synopsis: `chapter-synopsis-${id}`,
        notes: `chapter-notes-${id}`,
      })),
      scenes: [
        {
          ...scene("one", "doc"),
          title: "Leaving the lamp",
          bookId: "b1",
          chapterId: "c1",
        },
        { ...scene("two", "unmatched"), title: "Quiet" },
        { ...scene("plan"), title: "Planned arrival" },
        scene("removed", "trash-body"),
        scene("disputed", "collision"),
      ],
      entities: [
        {
          id: "a",
          kind: "place",
          name: "Article",
          notes: "PRIVATE article metadata",
          aliases: ["Quiet", "Fiore"],
          summary: "article-summary",
          documentId: "article",
          folderId: "folder",
        },
        {
          id: "collision",
          kind: "place",
          name: "Collision",
          notes: "",
          documentId: "collision",
        },
      ],
      objects: [{ id: "lamp", name: "The lamp", notes: "" }],
      folders: [
        {
          id: "folder",
          name: "Folder sentinel",
          parentId: null,
          order: 0,
          description: "PRIVATE folder description",
        },
      ],
      trash: [{ kind: "scene", id: "removed", documentId: "trash-body" }],
    };
    await seed(base, story);
    const content: StoredDocument["content"] = [
      {
        type: "p",
        id: "prose",
        children: [
          { text: "He stopped. [[check " },
          { text: "the", bold: true },
          { text: " " },
          {
            type: "a",
            url: "https://private.invalid/destination",
            children: [{ text: "date]]" }],
          },
          { text: " Rain fell. Café sails." },
        ],
      },
      {
        type: "placeholder",
        id: "placeholder",
        children: [{ text: "PRIVATE placeholder" }],
      },
    ];
    for (const id of ["doc", "article", "draft"])
      (await base.documents.save({ ...doc(id, ""), content }))._unsafeUnwrap();
    for (const [id, text] of [
      ["unmatched", "He stopped. [[check the date"],
      ["collision", "PRIVATE disputed body"],
      ["trash-body", "PRIVATE removed body"],
      [SCRATCHPAD_ID, "PRIVATE Scratchpad"],
      ["purpose", "PRIVATE scratch purpose"],
    ] as const)
      (
        await base.documents.save({
          ...doc(id, text),
          ...(id === "purpose" ? { purpose: "world-scratchpad" as const } : {}),
        })
      )._unsafeUnwrap();
    (
      await base.worldEntries.save({
        documentId: "article",
        updatedAt: 1,
        facts: {
          version: 1,
          kind: "place",
          canonicalName: "obsolete-name",
          template: null,
          formerNames: [],
          aliases: ["Old salt"],
          tags: [],
          fields: {},
          relations: [],
        },
      })
    )._unsafeUnwrap();
    const f = await fixture(base);
    expect(
      results(f.find, "stopped. Rain").hits.map((h) => h.target.kind),
    ).toEqual(["scene", "entity", "draft"]);
    expect(
      results(f.find, "check the date").hits.map((h) => h.target.id),
    ).toEqual(["two"]);
    expect(
      results(f.find, "stopped.")
        .hits.slice(0, 2)
        .map((h) => h.target.id),
    ).toEqual(["one", "two"]);
    const ranked = results(f.find, "the lamp").hits;
    expect(ranked.map((h) => h.target.id)).toEqual([
      "c1",
      "c2",
      "c3",
      "lamp",
      "one",
    ]);
    expect(new Set(ranked.slice(0, 3).map((h) => h.location)).size).toBe(3);
    expect(ranked.slice(0, 3).map((h) => h.location)).toEqual([
      "Chapter 1 · book 1: The Salt Light",
      "Chapter 2 · book 1: The Salt Light",
      "Chapter 3 · book 2: The Salt Light",
    ]);
    expect(new Set(ranked.map((h) => h.key)).size).toBe(5);
    for (const query of ["Quiet", "Fiore", "Old salt"])
      expect(
        results(f.find, query).hits.some(
          (h) => h.target.id === "a" && h.field === "alias" && h.rank === 0,
        ),
      ).toBe(true);
    for (const [query, kind] of [
      ["book-synopsis-b1", "book"],
      ["chapter-synopsis-c2", "chapter"],
      ["Folder sentinel", "folder"],
      ["article-summary", "entity"],
      ["Planned arrival", "scene"],
    ] as const)
      expect(hit(f.find, query).target.kind).toBe(kind);
    for (const query of [
      "PRIVATE",
      "book-notes-b1",
      "chapter-notes-c1",
      "book-craft-summary-b1",
      "book-craft-era-b1",
      "obsolete-name",
    ])
      expect(results(f.find, query).hits).toHaveLength(0);
    expect(
      results(f.find, "Rain").hits.every(
        (h) => !h.extract.text.includes("check"),
      ),
    ).toBe(true);
    const accent = hit(f.find, "Cafe\u0301");
    expect(
      accent.extract.text.slice(
        accent.extract.matches[0]?.start,
        accent.extract.matches[0]?.end,
      ),
    ).toBe("Café");
    expect(hit(f.find, "stopped. Rain").block).toEqual({
      blockId: "prose",
      start: 3,
      end: 35,
    });
    expect(results(f.find, "Rain").complete).toBe(false); // Disputed active page.
    expect(f.find.search("   ").kind).toBe("blank");
    expect(results(f.find, "not present")).toMatchObject({
      total: 0,
      complete: false,
    });
    // Querying never substitutes its visible projection for the stored source.
    expect(
      JSON.stringify(
        (await base.documents.load("doc"))._unsafeUnwrap().content,
      ),
    ).toContain("date]]");
  });

  test(`${adapter}: live edits, failed saves, alternatives, moves, removal, restore and reload`, async () => {
    const base = await open();
    await seed(base);
    let fail = false;
    const storage: StorageAdapter = {
      ...base,
      documents: {
        ...base.documents,
        save: (record) =>
          fail ? errAsync(failure) : base.documents.save(record),
      },
      batch: (writes) => (fail ? errAsync(failure) : base.batch(writes)),
    };
    const f = await fixture(storage);
    const original = hit(f.find, "Original");
    const session = (
      await f.workspace.commands.openDocument("doc")
    )._unsafeUnwrap();
    f.workspace.commands.splitRight();
    expect(
      (await f.workspace.commands.openDocument("doc"))._unsafeUnwrap(),
    ).toBe(session);
    session.editor.tf.setValue(
      doc("doc", "Current unsaved [[PRIVATE new note]] prose").content,
    );
    await tick();
    expect(results(f.find, "Current unsaved prose")).toMatchObject({
      total: 1,
      status: "unsaved",
    });
    let opened = 0;
    expect(
      await f.find.activate(original, () => {
        opened++;
      }),
    ).toBe(false);
    fail = true;
    await session.flush();
    await f.writing.refresh();
    expect(results(f.find, "Current").status).toBe("failed");
    expect(results(f.find, "PRIVATE").total).toBe(0);
    fail = false;
    await session.flush();
    await f.writing.refresh();
    const ctrl = getPassagesController(session);
    const alternate = (
      await ctrl.branchBlocks(["prose"], {
        label: "PRIVATE sidecar",
        text: "Alternative active words",
        activate: false,
      })
    )._unsafeUnwrap();
    expect(results(f.find, "Alternative").total).toBe(0);
    (
      await ctrl.switchAlternative(alternate.branchId, alternate.versionId)
    )._unsafeUnwrap();
    await tick();
    expect(results(f.find, "Alternative active").total).toBe(1);
    expect(results(f.find, "Current unsaved").total).toBe(0);
    (await ctrl.restoreOriginal(alternate.branchId))._unsafeUnwrap();
    await session.flush();
    await f.writing.refresh();
    const beforeMove = hit(f.find, "Current");
    (
      await f.bible.execute({
        type: "addScene",
        id: "new-plan",
        title: "New plan",
        summary: "",
      })
    )._unsafeUnwrap();
    (
      await f.bible.execute({
        type: "moveScene",
        id: "new-plan",
        index: 0,
      })
    )._unsafeUnwrap();
    await f.writing.refresh();
    expect(hit(f.find, "Current").location).toContain("Scene 2");
    expect(
      await f.find.activate(beforeMove, () => {
        opened++;
      }),
    ).toBe(false);
    const beforeRemove = hit(f.find, "Current");
    (await f.bible.execute({ type: "removeScene", id: "one" }))._unsafeUnwrap();
    await f.writing.refresh();
    expect(results(f.find, "Current").total).toBe(0);
    expect(
      await f.find.activate(beforeRemove, () => {
        opened++;
      }),
    ).toBe(false);
    (
      await f.bible.execute({ type: "restoreScene", id: "one" })
    )._unsafeUnwrap();
    await f.writing.refresh();
    const restored = hit(f.find, "Current");
    expect(
      await f.find.activate(restored, () => {
        opened++;
      }),
    ).toBe(true);
    expect(opened).toBe(1);
    const reloaded = await fixture(base, { readOnly: true });
    expect(hit(reloaded.find, "Current").target.id).toBe("one");
  });
}

test("metadata drafts include both visible competing names and only authorized fields", async () => {
  const base = createMemoryStorage();
  await seed(base, {
    ...newStory(""),
    scenes: [scene("one", "doc")],
    books: [
      {
        id: "book",
        title: "Stored book",
        synopsis: "Stored synopsis",
        notes: "",
        order: 0,
      },
    ],
    folders: [
      { id: "folder", name: "Stored folder", parentId: null, order: 0 },
    ],
    entities: [{ id: "a", kind: "place", name: "Stored article", notes: "" }],
  });
  const f = await fixture(base);
  const reader = await fixture(base, { readOnly: true });
  f.titleDrafts.of(documentDraftKey("doc")).type("Page title draft");
  f.sidebar.planDrafts
    .of({ kind: "scene", id: "one" })
    .type("Same title", "Sidebar title draft");
  f.manuscriptPages.field("book", "book", "title").type("Book title draft");
  f.manuscriptPages
    .field("book", "book", "synopsis")
    .type("Book synopsis draft");
  f.manuscriptPages.field("book", "book", "notes").type("PRIVATE note draft");
  f.manuscriptPages
    .field("book", "book", "summary")
    .type("PRIVATE craft draft");
  f.folders.field("folder", "name").type("Folder name draft");
  f.articles.summary({ kind: "entity", id: "a" }).type("Article summary draft");
  f.titleDrafts
    .of(articleDraftKey({ kind: "entity", id: "a" }))
    .type("Article name draft");
  await tick();
  for (const query of [
    "Page title draft",
    "Sidebar title draft",
    "Book title draft",
    "Book synopsis draft",
    "Folder name draft",
    "Article summary draft",
    "Article name draft",
  ])
    expect(results(f.find, query)).toMatchObject({
      total: 1,
      status: "unsaved",
    });
  expect(results(f.find, "PRIVATE").total).toBe(0);
  expect(results(f.find, "Stored book").total).toBe(0);
  expect(results(reader.find, "draft").total).toBe(0);
  reader.titleDrafts.of(documentDraftKey("doc")).type("Reader-only draft");
  await tick();
  expect(results(reader.find, "Reader-only draft").total).toBe(0);
  await f.manuscriptPages
    .field("book", "book", "synopsis")
    .save(async () => err("Refused metadata"));
  await tick();
  expect(results(f.find, "Book synopsis draft").status).toBe("failed");
  (await base.documents.save(doc("loose", "Old loose body")))._unsafeUnwrap();
  await f.writing.refresh();
  const loose = (
    await f.workspace.commands.openDocument("loose")
  )._unsafeUnwrap();
  loose.editor.tf.setValue(
    doc("loose", "New loose [[PRIVATE reminder]] body").content,
  );
  f.titleDrafts.of(documentDraftKey("loose")).type("Loose title draft");
  await tick();
  expect(hit(f.find, "New loose body").target).toMatchObject({
    kind: "draft",
    id: "loose",
  });
  expect(hit(f.find, "Loose title draft").target.kind).toBe("draft");
  expect(results(f.find, "Old loose body").total).toBe(0);
  expect(results(f.find, "PRIVATE").total).toBe(0);
  const old = hit(f.find, "Page title draft");
  f.titleDrafts.of(documentDraftKey("doc")).discard();
  await tick();
  expect(
    await f.find.activate(old, () => {
      throw Error("Stale title opened");
    }),
  ).toBe(false);
  f.sidebar.planDrafts.of({ kind: "scene", id: "one" }).discard();
  await tick();
  expect(hit(f.find, "Same title").title).toBe("Same title");
});

test("first article text survives a failed first save, held adoption and retry", async () => {
  const base = createMemoryStorage();
  await seed(base, {
    ...newStory(""),
    entities: [{ id: "a", name: "Article", kind: "place", notes: "" }],
  });
  let fail = true,
    hold = true,
    entered = () => {},
    release = () => {};
  const loading = new Promise<void>((done) => {
    entered = done;
  });
  const gate = new Promise<void>((done) => {
    release = done;
  });
  const storage: StorageAdapter = {
    ...base,
    batch: (writes) => (fail ? errAsync(failure) : base.batch(writes)),
    documents: {
      ...base.documents,
      load: (id) => {
        if (!hold) return base.documents.load(id);
        hold = false;
        entered();
        return ResultAsync.fromSafePromise(gate).andThen(() =>
          base.documents.load(id),
        );
      },
    },
  };
  const f = await fixture(storage);
  const subject = { kind: "entity" as const, id: "a" };
  const editor = f.articleDrafts.editor(subject);
  stops.push(f.articleDrafts.show(editor));
  editor.tf.select({ path: [0, 0], offset: 0 });
  editor.tf.insertText("First [[PRIVATE]] prose");
  await f.workspace.flushAll();
  await tick();
  expect(hit(f.find, "First prose").target.kind).toBe("entity");
  expect(results(f.find, "First prose").status).toBe("failed");
  fail = false;
  const saving = f.workspace.flushAll();
  await loading;
  editor.tf.insertText(" during adoption");
  await f.writing.refresh();
  expect(hit(f.find, "First prose during adoption").target.id).toBe("a");
  expect(results(f.find, "PRIVATE").total).toBe(0);
  expect(
    results(f.find, "during adoption").hits.some(
      (h) => h.target.kind === "draft",
    ),
  ).toBe(false);
  release();
  await saving;
  await f.writing.refresh();
  expect(results(f.find, "during adoption").status).toBe("saved");
});

for (const adapter of ["memory", "IndexedDB"] as const) {
  test(`${adapter}: recovery withholds generated words until a successful save and confirmed read; reader refresh is saved only`, async () => {
    const base =
      adapter === "memory"
        ? createMemoryStorage()
        : (
            await openIndexedDbStorage({
              name: "find-recovery",
              factory: new IDBFactory(),
            })
          )._unsafeUnwrap();
    stops.push(() => base.close());
    await seed(base);
    (
      await base.documents.save({
        ...doc("doc", ""),
        content: [
          { type: "p", id: "prose", children: [{ text: "Safe before" }] },
          {
            type: "ai_segment",
            id: "interrupted",
            status: "generating",
            children: [
              {
                type: "p",
                id: "inside",
                children: [{ text: "Recovered sentinel" }],
              },
            ],
          },
        ],
      })
    )._unsafeUnwrap();
    let failSave = false,
      failRead = false;
    const storage: StorageAdapter = {
      ...base,
      readWriting: () => (failRead ? errAsync(failure) : base.readWriting()),
      batch: (writes) => (failSave ? errAsync(failure) : base.batch(writes)),
      documents: {
        ...base.documents,
        save: (record) =>
          failSave ? errAsync(failure) : base.documents.save(record),
      },
    };
    const reader = await fixture(storage, { readOnly: true });
    const f = await fixture(storage);
    const session = (
      await f.workspace.commands.openDocument("doc")
    )._unsafeUnwrap();
    await tick();
    expect(results(f.find, "Recovered")).toMatchObject({
      total: 0,
      complete: false,
    });
    expect(results(f.find, "Safe")).toMatchObject({
      total: 1,
      complete: false,
    });
    failSave = true;
    await session.flush();
    await f.writing.refresh();
    expect(results(f.find, "Recovered")).toMatchObject({
      total: 0,
      complete: false,
      status: "failed",
    });
    failSave = false;
    failRead = true;
    await session.flush();
    await f.writing.refresh();
    expect(f.find.search("Safe").kind).toBe("unavailable");
    expect(results(reader.find, "Recovered").total).toBe(0);
    failRead = false;
    await f.find.refresh();
    expect(results(f.find, "Recovered")).toMatchObject({
      total: 1,
      complete: true,
    });
    session.editor.tf.select({ path: [0, 0], offset: 0 });
    session.editor.tf.insertText("Unsaved writer ");
    await tick();
    expect(results(f.find, "Unsaved writer").total).toBe(1);
    await reader.find.refresh();
    expect(results(reader.find, "Recovered")).toMatchObject({
      total: 1,
      saved: true,
    });
    expect(results(reader.find, "Unsaved writer").total).toBe(0);
    expect(
      (await base.documents.load("doc"))._unsafeUnwrap().content,
    ).not.toContain("generating");
  });
}

test("missing and unreadable pages are explicit; failed whole reads cannot present old hits as current", async () => {
  const base = createMemoryStorage();
  await seed(base, {
    ...newStory(""),
    scenes: [scene("one", "doc"), scene("missing", "missing")],
    entities: [
      {
        id: "bad",
        name: "Unreadable article",
        kind: "place",
        notes: "",
        documentId: "bad",
      },
    ],
  });
  (
    await base.documents.save({ ...doc("bad", ""), content: null })
  )._unsafeUnwrap();
  let fail = false;
  const f = await fixture({
    ...base,
    readWriting: () => (fail ? errAsync(failure) : base.readWriting()),
  });
  const partial = results(f.find, "Original");
  expect(partial).toMatchObject({ total: 1, complete: false });
  expect(partial.affected).toHaveLength(2);
  expect(partial.problems.map((p) => p.reason)).toEqual([
    "missing",
    "invalid_content",
  ]);
  const old = hit(f.find, "Original");
  fail = true;
  await f.find.refresh();
  expect(f.find.search("Original")).toMatchObject({
    kind: "unavailable",
    hits: [],
  });
  expect(
    await f.find.activate(old, () => {
      throw Error("Old read opened");
    }),
  ).toBe(false);
  fail = false;
  (await base.documents.save(doc("missing", "Now readable")))._unsafeUnwrap();
  (await base.documents.save(doc("bad", "Readable article")))._unsafeUnwrap();
  await f.find.refresh();
  expect(results(f.find, "readable")).toMatchObject({
    total: 2,
    complete: true,
  });
});

test("activation rereads ownership and rejects silent removal, relinking, disputed ownership, version changes and departure", async () => {
  for (const change of [
    "remove",
    "relink",
    "dispute",
    "version",
    "depart",
  ] as const) {
    const base = createMemoryStorage();
    await seed(base);
    let version = "main";
    const f = await fixture(base, { currentVersion: async () => version });
    const old = hit(f.find, "Original");
    if (change === "version") version = "another";
    else if (change === "depart") f.writing.suspend();
    else
      (
        await saveStory(base, {
          ...newStory(""),
          scenes:
            change === "remove"
              ? []
              : [scene("one", change === "relink" ? "new-doc" : "doc")],
          ...(change === "remove"
            ? { trash: [{ kind: "scene", id: "one", documentId: "doc" }] }
            : {}),
          ...(change === "dispute"
            ? {
                entities: [
                  {
                    id: "a",
                    name: "Another owner",
                    kind: "place" as const,
                    notes: "",
                    documentId: "doc",
                  },
                ],
              }
            : {}),
        })
      )._unsafeUnwrap();
    expect(
      await f.find.activate(old, () => {
        throw Error(`${change} opened`);
      }),
    ).toBe(false);
    if (change === "version" || change === "depart")
      expect(f.find.search("Original").kind).toBe("unavailable");
  }
});

test("delayed reads publish the latest editor; removed writing and older versions cannot reappear", async () => {
  const base = createMemoryStorage();
  await seed(base);
  let hold = false,
    release = () => {};
  const storage: StorageAdapter = {
    ...base,
    readWriting: () => {
      const snapshot = base.readWriting();
      if (!hold) return snapshot;
      hold = false;
      const gate = new Promise<void>((done) => {
        release = done;
      });
      return ResultAsync.fromSafePromise(gate).andThen(() => snapshot);
    },
  };
  const f = await fixture(storage);
  const session = (
    await f.workspace.commands.openDocument("doc")
  )._unsafeUnwrap();
  hold = true;
  const reading = f.find.refresh();
  await tick();
  expect(f.find.search("Original").kind).toBe("unavailable");
  session.editor.tf.setValue(
    doc("doc", "Newest [[PRIVATE delayed]] body").content,
  );
  await tick();
  release();
  await reading;
  expect(results(f.find, "Newest body").total).toBe(1);
  expect(results(f.find, "PRIVATE").total).toBe(0);
  hold = true;
  const stale = f.find.refresh();
  await tick();
  (await f.bible.execute({ type: "removeScene", id: "one" }))._unsafeUnwrap();
  release();
  await stale;
  expect(results(f.find, "Newest").total).toBe(0);
  const other = createMemoryStorage();
  await seed(other);
  (
    await other.documents.save(doc("doc", "Other world sentinel"))
  )._unsafeUnwrap();
  const another = await fixture(other, { worldId: "another" });
  expect(results(f.find, "Other world").total).toBe(0);
  expect(results(another.find, "Other world").total).toBe(1);
});

test("pagination reaches every later page with a hard row limit and no query I/O or durable index", async () => {
  const base = createMemoryStorage();
  await seed(base, {
    ...newStory(""),
    scenes: Array.from({ length: 205 }, (_, i) => ({
      ...scene(`s${i}`),
      title: "Common name",
    })),
  });
  let reads = 0,
    writes = 0,
    calls = 0;
  const storage: StorageAdapter = {
    ...base,
    readWriting: () => {
      reads++;
      return base.readWriting();
    },
    batch: (records) => {
      writes++;
      return base.batch(records);
    },
    documents: {
      ...base.documents,
      save: (record) => {
        writes++;
        return base.documents.save(record);
      },
    },
  };
  const f = await fixture(storage, { readOnly: true });
  const before = (await base.dump())._unsafeUnwrap();
  const preferences = [...f.preferences];
  const readBefore = reads,
    writeBefore = writes;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(
    async () => {
      calls++;
      throw Error("Find called the network");
    },
    { preconnect: originalFetch.preconnect },
  );
  try {
    const first = results(f.find, "common");
    expect(first).toMatchObject({
      total: 205,
      next: 50,
      complete: true,
      saved: true,
    });
    expect(first.hits).toHaveLength(50);
    expect(results(f.find, "common", { limit: 10000 }).hits).toHaveLength(100);
    const all = [...first.hits];
    let next = first.next;
    while (next !== null) {
      const page = results(f.find, "common", { offset: next });
      all.push(...page.hits);
      next = page.next;
    }
    expect(new Set(all.map((h) => h.key)).size).toBe(205);
    expect(reads).toBe(readBefore);
    expect(writes).toBe(writeBefore);
    expect(calls).toBe(0);
    expect((await base.dump())._unsafeUnwrap()).toEqual(before);
    expect([...f.preferences]).toEqual(preferences);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("million-word searches and large-body edits reuse projections and read no storage per query or key", async () => {
  const base = createMemoryStorage();
  const scenes = Array.from({ length: 1000 }, (_, i) =>
    scene(`s${i}`, `d${i}`),
  );
  (await saveStory(base, { ...newStory(""), scenes }))._unsafeUnwrap();
  const body = "word ".repeat(1000);
  for (let i = 0; i < 1000; i++)
    (
      await base.documents.save(
        doc(`d${i}`, `${body}${i === 999 ? "rare lighthouse" : "word"}`),
      )
    )._unsafeUnwrap();
  let reads = 0;
  const storage: StorageAdapter = {
    ...base,
    readWriting: () => {
      reads++;
      return base.readWriting();
    },
  };
  const began = performance.now();
  const f = await fixture(storage);
  const loaded = performance.now();
  expect(results(f.find, "word")).toMatchObject({ total: 1000, next: 50 });
  const firstCommon = performance.now();
  expect(hit(f.find, "rare lighthouse").target.id).toBe("s999");
  const firstRare = performance.now();
  const before = reads;
  const repeated = performance.now();
  for (let i = 0; i < 20; i++) {
    expect(results(f.find, "word").total).toBe(1000);
    expect(results(f.find, "rare lighthouse").total).toBe(1);
  }
  const repeatedMs = performance.now() - repeated;
  const session = (
    await f.workspace.commands.openDocument("d0")
  )._unsafeUnwrap();
  await tick();
  const state = f.writing.state.get();
  if (state.kind !== "ready") throw Error("No writing");
  const unchanged = state.scenes[999]?.projection;
  const edits = performance.now();
  session.editor.tf.select({ path: [0, 0], offset: 0 });
  for (let i = 0; i < 20; i++) {
    session.editor.tf.insertText("edit ");
    await tick();
    expect(results(f.find, "edit").total).toBe(1);
  }
  const after = f.writing.state.get();
  expect(after.kind === "ready" && after.scenes[999]?.projection).toBe(
    unchanged,
  );
  expect(reads).toBe(before);
  console.info(
    `Find scale: ${(loaded - began).toFixed(1)}ms shared load; ${(firstCommon - loaded).toFixed(1)}ms first common; ${(firstRare - firstCommon).toFixed(1)}ms first rare; ${repeatedMs.toFixed(1)}ms for 20 common+rare pairs; ${(performance.now() - edits).toFixed(1)}ms for 20 edits+queries; ${reads} total coherent reads; ${reads - before} added by queries/typing`,
  );
});

test("closing a newly private body withholds the superseded hit during version validation", async () => {
  const base = createMemoryStorage();
  await seed(base);
  let hold = false,
    release = (_version: string | null) => {};
  const gate = new Promise<string | null>((done) => {
    release = done;
  });
  const f = await fixture(base, {
    currentVersion: () => {
      if (!hold) return Promise.resolve("main");
      hold = false;
      return gate;
    },
  });
  const old = hit(f.find, "Original");
  const session = (
    await f.workspace.commands.openDocument("doc")
  )._unsafeUnwrap();
  session.editor.tf.setValue(
    doc("doc", "[[Original visible words.]] Public remainder").content,
  );
  hold = true;
  (await f.workspace.commands.closeTab("doc"))._unsafeUnwrap();
  const checking = results(f.find, "Original");
  expect(checking).toMatchObject({ total: 0, complete: false });
  expect(checking.affected).toMatchObject([{ checking: true }]);
  expect(
    await f.find.activate(old, () => {
      throw Error("Private body opened");
    }),
  ).toBe(false);
  release("main");
  await tick();
  expect(results(f.find, "Public remainder")).toMatchObject({
    total: 1,
    complete: true,
  });
  expect(results(f.find, "Original").total).toBe(0);
});

test("discussions, excerpt titles, requests and snapshot history are never searched", async () => {
  const base = createMemoryStorage();
  await seed(base);
  for (const kind of ["topic", "message"])
    (
      await base.talkRecords.save({
        id: `topic/${kind}`,
        topicId: "topic",
        kind,
        updatedAt: 1,
        data: {
          title: "HIDDEN discussion title",
          quote: "HIDDEN excerpt title",
          content: "HIDDEN discussion body",
        },
      })
    )._unsafeUnwrap();
  (
    await base.snapshots.save({
      documentId: "doc",
      reason: "periodic",
      content: doc("doc", "HIDDEN old version").content,
    })
  )._unsafeUnwrap();
  (
    await base.requests.save({
      id: "request",
      documentId: "doc",
      createdAt: 1,
      request: { text: "HIDDEN request" },
    })
  )._unsafeUnwrap();
  const f = await fixture(base);
  expect(results(f.find, "HIDDEN")).toMatchObject({ total: 0, complete: true });
  expect(results(f.find, "Original").total).toBe(1);
});

test("a browser without text segmentation keeps the shared writing and counts available", async () => {
  const base = createMemoryStorage();
  await seed(base);
  const f = await fixture(base);
  const previous = Intl.Segmenter;
  Reflect.deleteProperty(Intl, "Segmenter");
  try {
    expect(f.find.search("Original")).toMatchObject({
      kind: "unavailable",
      hits: [],
    });
    expect(f.writing.state.get()).toMatchObject({ kind: "ready", words: 3 });
  } finally {
    Object.defineProperty(Intl, "Segmenter", {
      value: previous,
      configurable: true,
      writable: true,
    });
  }
});

for (const mode of [
  "absent",
  "constructor",
  "segment",
  "containing",
  "missing-containing",
  "field-segment",
  "field-containing",
  "extract-containing",
] as const) {
  test(`segmentation ${mode} failure makes Find unavailable without a partial result and counts fall back`, async () => {
    const base = createMemoryStorage();
    await seed(base);
    const f = await fixture(base);
    const Previous = Intl.Segmenter;
    const replacement = class {
      constructor() {
        if (mode === "constructor") throw new RangeError("unsupported locale");
      }
      segment(text: string) {
        if (
          mode === "segment" ||
          (mode === "field-segment" && text.includes("Original"))
        )
          throw Error("segment unavailable");
        if (mode === "missing-containing") return {};
        const native = new Previous("und", { granularity: "grapheme" }).segment(
          text,
        );
        return {
          containing(index: number) {
            if (
              mode === "containing" ||
              (mode === "extract-containing" &&
                text.length > 1 &&
                index === text.length) ||
              (mode === "field-containing" && text.includes("Original"))
            )
              throw Error("containing unavailable");
            return native.containing(index);
          },
        };
      }
    };
    if (mode === "absent") Reflect.deleteProperty(Intl, "Segmenter");
    else
      Object.defineProperty(Intl, "Segmenter", {
        value: replacement,
        configurable: true,
        writable: true,
      });
    try {
      expect(f.find.search("Original")).toMatchObject({
        kind: "unavailable",
        hits: [],
      });
      expect(f.find.search("Same title")).toMatchObject({
        kind: "unavailable",
        hits: [],
      });
      expect(countWords("Original visible words.")).toEqual({
        words: 3,
        approximate: true,
      });
      expect(f.writing.state.get()).toMatchObject({ kind: "ready", words: 3 });
    } finally {
      Object.defineProperty(Intl, "Segmenter", {
        value: Previous,
        configurable: true,
        writable: true,
      });
    }
    expect(results(f.find, "Original")).toMatchObject({
      total: 1,
      complete: true,
    });
  });
}

test("issued routing and nested hints cannot be changed before or during the ownership read; copies stay rejected", async () => {
  const base = createMemoryStorage();
  await seed(base);
  let hold = false;
  let release = () => {};
  let entered = () => {};
  const started = new Promise<void>((done) => {
    entered = done;
  });
  const gate = new Promise<void>((done) => {
    release = done;
  });
  const storage: StorageAdapter = {
    ...base,
    readWriting: () => {
      if (!hold) return base.readWriting();
      entered();
      return ResultAsync.fromSafePromise(gate).andThen(() =>
        base.readWriting(),
      );
    },
  };
  const f = await fixture(storage);
  const original = hit(f.find, "Original");
  const expected = structuredClone(original);
  const mutate = () => {
    expect(Reflect.set(original, "key", '["draft","doc-confession"]')).toBe(
      false,
    );
    expect(
      Reflect.set(original, "target", { kind: "draft", id: "doc-confession" }),
    ).toBe(false);
    expect(Reflect.set(original.target, "id", "doc-confession")).toBe(false);
    expect(Reflect.set(original.target, "documentId", "doc-confession")).toBe(
      false,
    );
    expect(Reflect.set(original.target, "kind", "draft")).toBe(false);
    expect(Reflect.set(original.match, "start", 999)).toBe(false);
    const highlight = original.extract.matches[0];
    assert(highlight);
    expect(Reflect.set(highlight, "end", 999)).toBe(false);
    expect(
      Reflect.set(original.extract.matches, "0", { start: 0, end: 999 }),
    ).toBe(false);
    expect(Reflect.set(original.extract, "text", "PRIVATE")).toBe(false);
    expect(original.block).not.toBeNull();
    assert(original.block);
    expect(Reflect.set(original.block, "blockId", "private-block")).toBe(false);
    expect(original).toEqual(expected);
  };
  const unexpected = () => {
    throw Error("Copied hit activated");
  };
  expect(await f.find.activate({ ...original }, unexpected)).toBe(false);
  expect(await f.find.activate(structuredClone(original), unexpected)).toBe(
    false,
  );
  mutate();
  hold = true;
  const routed: unknown[] = [];
  const activation = f.find.activate(original, (target, current) => {
    routed.push(target);
    expect(current).toBe(original);
  });
  await started;
  mutate();
  release();
  expect(await activation).toBe(true);
  expect(routed).toEqual([expected.target]);
});

test("a clean active writer stays authoritative after an unsupported direct storage overwrite", async () => {
  const base = createMemoryStorage();
  await seed(base);
  const f = await fixture(base);
  const session = (
    await f.workspace.commands.openDocument("doc")
  )._unsafeUnwrap();
  await tick();
  expect(session.hasUnsavedChanges()).toBe(false);
  const original = hit(f.find, "Original");
  (
    await base.documents.save(doc("doc", "Changed directly behind the editor"))
  )._unsafeUnwrap();
  let opened = 0;
  expect(
    await f.find.activate(original, (target) => {
      expect(target).toEqual({ kind: "scene", id: "one", documentId: "doc" });
      opened++;
    }),
  ).toBe(true);
  expect(opened).toBe(1);
  expect(results(f.find, "Original").total).toBe(1);
  expect(results(f.find, "Changed directly").total).toBe(0);
  expect(session.editor.api.string([])).toBe("Original visible words.");
  expect(session.hasUnsavedChanges()).toBe(false);
});

test("Find maps Unicode offsets only for the requested page of matches", async () => {
  const base = createMemoryStorage();
  const scenes = Array.from({ length: 5 }, (_, i) => scene(`s${i}`, `d${i}`));
  (await saveStory(base, { ...newStory(""), scenes }))._unsafeUnwrap();
  for (const { id, documentId } of scenes) {
    assert(documentId);
    const text = `${id} Cafe\u0301 ${"waves ".repeat(70)}blue cove`;
    (await base.documents.save(doc(documentId, text)))._unsafeUnwrap();
  }
  const f = await fixture(base);
  const segmented = spyOn(Intl.Segmenter.prototype, "segment");
  try {
    const page = results(f.find, "blue cove", { offset: 2, limit: 2 });
    expect(page.total).toBe(5);
    expect(page.next).toBe(4);
    expect(page.hits.map((h) => h.target.id)).toEqual(["s2", "s3"]);
    for (const hit of page.hits) {
      const { text, matches } = hit.extract;
      const mark = matches[0];
      assert(mark);
      expect(text.slice(mark.start, mark.end)).toBe("blue cove");
    }
    // Excerpts contain at most 240 units. Only the two visible full
    // fields should need segmentation, regardless of the number of hits.
    const mapped = segmented.mock.calls
      .map(([text]) => text)
      .filter((text) => text.length > 240)
      .map((text) => text.slice(0, 2));
    expect([...new Set(mapped)]).toEqual(["s2", "s3"]);
  } finally {
    segmented.mockRestore();
  }
});
