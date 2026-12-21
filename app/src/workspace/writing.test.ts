import { afterEach, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { createArticleDrafts } from "~/app/article-drafts";
import { createBible } from "~/app/bible";
import { getPassagesController } from "~/app/passages-controller";
import { parseGeneratedText } from "~/content/generated-text";
import { startGeneration, unwrapSegment } from "~/editor/ai-segment";
import { countedStory, seedCounts } from "~/manuscript/fixtures/counts";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter, StoredDocument } from "~/storage/types";
import { saveStory } from "~/story/store";
import { newStory, type Scene, type Story } from "~/story/story";
import { createConnectedStorage } from "./connected-storage";
import { createStorageConnection } from "./connection";
import type { Scheduler } from "./document-session";
import { createWorkspace } from "./workspace";
import { createWriting, type Writing } from "./writing";
import { countProblem, writingCount } from "./writing-count";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const stop of cleanups.splice(0)) stop();
});
const tick = async () => {
  for (let i = 0; i < 15; i++) await Promise.resolve();
};
function deferred<T>() {
  let resolve = (_value: T) => {};
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const scene = (id: string, documentId?: string): Scene => ({
  id,
  title: "Same title",
  summary: `Plan ${id}`,
  actors: [],
  depicts: [],
  pressures: [],
  reveals: [],
  implies: [],
  withholds: [],
  plants: [],
  paysOff: [],
  ...(documentId === undefined ? {} : { documentId }),
});
const doc = (id: string, text: string) => ({
  id,
  title: `Draft ${id}`,
  updatedAt: 1,
  content: [{ type: "p", id: "prose", children: [{ text }] }],
});
const failure = {
  kind: "failure",
  operation: "load",
  message: "Unavailable",
  cause: null,
} as const;
function ready(writing: Writing) {
  const state = writing.state.get();
  if (state.kind !== "ready") throw Error(`Expected ready, got ${state.kind}`);
  return state;
}
const text = (writing: Writing) =>
  ready(writing)
    .pages.map((p) => p.projection?.plain.text ?? "")
    .join("|");
async function seed(storage: StorageAdapter, scenes = [scene("one", "doc")]) {
  (await saveStory(storage, { ...newStory(""), scenes }))._unsafeUnwrap();
  (await storage.documents.save(doc("doc", "Original words.")))._unsafeUnwrap();
}
async function fixture(
  storage = createMemoryStorage(),
  options: {
    readOnly?: boolean;
    worldId?: string;
    version?: string;
    currentVersion?: () => Promise<string | null>;
    schedule?: Scheduler;
    now?: () => number;
  } = {},
) {
  const connected = { ...storage, close() {} };
  const connection = createStorageConnection(connected, () =>
    okAsync(connected),
  );
  const preferences = new Map<string, string>();
  const workspace = createWorkspace({
    worldId: options.worldId ?? "world",
    connection,
    readOnly: options.readOnly ?? false,
    tabStore: {
      getItem: (key) => preferences.get(key) ?? null,
      setItem: (key, value) => {
        preferences.set(key, value);
      },
    },
    schedule: options.schedule ?? (() => () => {}),
    ...(options.now ? { now: options.now } : {}),
  });
  const bible = createBible(
    createConnectedStorage(connection, workspace.readOnly),
  );
  const articleDrafts = createArticleDrafts(bible, workspace);
  const writing = createWriting({
    workspace,
    bible,
    articleDrafts,
    ...options,
  });
  cleanups.push(() => {
    writing.dispose();
    for (const id of workspace.loaded.get()) workspace.session(id)?.dispose();
  });
  await writing.refresh();
  return { workspace, bible, articleDrafts, writing, storage, preferences };
}

test("one ordered selection keeps membership, plans, articles, aliases and drafts distinct", async () => {
  const storage = createMemoryStorage();
  (
    await saveStory(storage, {
      ...newStory(""),
      books: [
        {
          id: "b",
          title: "Repeated",
          synopsis: "Book synopsis",
          notes: "",
          order: 0,
        },
      ],
      chapters: [
        {
          id: "c",
          title: "Repeated",
          synopsis: "Chapter synopsis",
          notes: "",
          order: 0,
          bookId: "b",
        },
      ],
      scenes: [
        { ...scene("one", "doc"), bookId: "b", chapterId: "c" },
        scene("plan"),
        { ...scene("direct", "direct-doc"), bookId: "b" },
        scene("loose", "loose-doc"),
      ],
      entities: [
        {
          id: "person",
          name: "Person",
          kind: "place",
          notes: "",
          aliases: ["Alias"],
          documentId: "article",
        },
      ],
    })
  )._unsafeUnwrap();
  for (const [id, words] of [
    ["doc", "First two"],
    ["direct-doc", "Three"],
    ["loose-doc", "Four five"],
    ["article", "ARTICLE SENTINEL"],
    ["draft", "DRAFT SENTINEL"],
  ] as const)
    (await storage.documents.save(doc(id, words)))._unsafeUnwrap();
  const { writing } = await fixture(storage);
  expect(ready(writing).words).toBe(5);
  expect(
    ready(writing).scenes.map(
      (s) =>
        s.page.kind === "scene" && [s.page.id, s.page.bookId, s.page.chapterId],
    ),
  ).toEqual([
    ["one", "b", "c"],
    ["plan", undefined, undefined],
    ["direct", "b", undefined],
    ["loose", undefined, undefined],
  ]);
  expect(ready(writing)).toMatchObject({
    manuscriptComplete: true,
    searchComplete: true,
  });
  expect(
    ready(writing).pages.find((p) => p.page.kind === "article")?.page,
  ).toMatchObject({ aliases: ["Alias"] });
  expect(
    ready(writing)
      .pages.filter((p) => p.page.kind === "draft")
      .map((p) => p.page),
  ).toMatchObject([{ id: "draft" }]);
  expect(text(writing)).toContain("ARTICLE SENTINEL");
});

test("missing article affects only Find; disputed scene withholds the body everywhere", async () => {
  const storage = createMemoryStorage();
  await seed(storage);
  const story: Story = {
    ...newStory(""),
    scenes: [scene("one", "doc")],
    entities: [
      {
        id: "article",
        name: "Article",
        kind: "place",
        notes: "",
        documentId: "missing",
      },
    ],
  };
  (await saveStory(storage, story))._unsafeUnwrap();
  const { writing, bible } = await fixture(storage);
  expect(ready(writing)).toMatchObject({
    words: 2,
    manuscriptComplete: true,
    searchComplete: false,
  });
  (
    await saveStory(bible.storage, {
      ...story,
      entities: [
        {
          ...(story.entities[0] as Story["entities"][number]),
          documentId: "doc",
        },
      ],
    })
  )._unsafeUnwrap();
  await writing.refresh();
  expect(ready(writing)).toMatchObject({
    words: 0,
    manuscriptComplete: false,
    searchComplete: false,
  });
  expect(text(writing)).not.toContain("Original");
});

test("split panes share unsaved text, failed save, retry, undo, alternatives and close/reopen", async () => {
  const base = createMemoryStorage();
  await seed(base);
  let failSave = false;
  const storage: StorageAdapter = {
    ...base,
    documents: {
      ...base.documents,
      save: (record) =>
        failSave ? errAsync(failure) : base.documents.save(record),
    },
    batch: (writes) => (failSave ? errAsync(failure) : base.batch(writes)),
  };
  const { workspace, writing, preferences } = await fixture(storage);
  const session = (
    await workspace.commands.openDocument("doc")
  )._unsafeUnwrap();
  workspace.commands.splitRight();
  expect((await workspace.commands.openDocument("doc"))._unsafeUnwrap()).toBe(
    session,
  );
  session.editor.tf.select({ path: [0, 0], offset: 15 });
  session.editor.tf.insertText(" More words");
  await tick();
  expect(ready(writing)).toMatchObject({ words: 4, status: "unsaved" });
  expect([...preferences.values()].join()).not.toContain("More words");
  expect([...preferences.values()].join()).not.toContain("selection");
  failSave = true;
  await session.flush();
  await tick();
  expect(ready(writing)).toMatchObject({ words: 4, status: "failed" });
  expect((await workspace.commands.closeTab("doc")).isErr()).toBe(true);
  failSave = false;
  await session.flush();
  await writing.refresh();
  expect(ready(writing)).toMatchObject({ words: 4, status: "saved" });
  session.editor.tf.undo();
  await tick();
  expect(ready(writing).words).toBe(2);
  const ctrl = getPassagesController(session);
  const alternative = (
    await ctrl.branchBlocks(["prose"], {
      label: "PRIVATE ALTERNATIVE",
      text: "Different [[private note]] version now",
      activate: false,
    })
  )._unsafeUnwrap();
  (
    await ctrl.switchAlternative(alternative.branchId, alternative.versionId)
  )._unsafeUnwrap();
  await tick();
  expect(ready(writing).words).toBe(3);
  expect(text(writing)).not.toContain("private");
  (await ctrl.restoreOriginal(alternative.branchId))._unsafeUnwrap();
  await tick();
  expect(ready(writing).words).toBe(2);
  (await workspace.commands.closeTab("doc"))._unsafeUnwrap();
  await writing.refresh();
  expect(ready(writing).words).toBe(2);
  (await workspace.commands.openDocument("doc"))._unsafeUnwrap();
  await tick();
  expect(ready(writing).words).toBe(2);
});

for (const adapter of ["memory", "IndexedDB"] as const) {
  test(`${adapter}: reader refresh never recovers; writer recovery needs save AND fresh ready read`, async () => {
    const base =
      adapter === "memory"
        ? createMemoryStorage()
        : (
            await openIndexedDbStorage({
              name: "recovery",
              factory: new IDBFactory(),
            })
          )._unsafeUnwrap();
    await seed(base, [scene("one", "doc"), scene("other", "other-doc")]);
    (await base.documents.save(doc("other-doc", "")))._unsafeUnwrap();
    (
      await base.documents.save({
        ...doc("doc", ""),
        content: [
          { type: "p", id: "before", children: [{ text: "Before." }] },
          {
            type: "ai_segment",
            id: "interrupted",
            status: "generating",
            children: [
              {
                type: "p",
                id: "inside",
                children: [{ text: "Unconfirmed recovered words" }],
              },
            ],
          },
        ],
      })
    )._unsafeUnwrap();
    let failSave = false,
      blockReads = false;
    const storage: StorageAdapter = {
      ...base,
      documents: {
        ...base.documents,
        save: (record) =>
          failSave ? errAsync(failure) : base.documents.save(record),
      },
      batch: (writes) => (failSave ? errAsync(failure) : base.batch(writes)),
      readWriting: () => (blockReads ? errAsync(failure) : base.readWriting()),
    };
    const reader = await fixture(storage, { readOnly: true });
    (await reader.workspace.commands.openDocument("doc"))._unsafeUnwrap();
    await reader.workspace.flushAll();
    await reader.writing.refresh();
    expect(ready(reader.writing)).toMatchObject({
      words: 1,
      manuscriptComplete: false,
    });
    expect(
      JSON.stringify(
        (await base.documents.load("doc"))._unsafeUnwrap().content,
      ),
    ).toContain('"generating"');
    const writer = await fixture(storage);
    const session = (
      await writer.workspace.commands.openDocument("doc")
    )._unsafeUnwrap();
    await tick();
    expect(JSON.stringify(session.editor.children)).toContain('"ready"');
    expect(ready(writer.writing)).toMatchObject({
      words: 1,
      manuscriptComplete: false,
    });
    expect(text(writer.writing)).not.toContain("Unconfirmed");
    failSave = true;
    await session.flush();
    await writer.writing.refresh();
    expect(ready(writer.writing)).toMatchObject({
      words: 1,
      manuscriptComplete: false,
      status: "failed",
    });
    expect(unwrapSegment(session.editor, "interrupted")).toEqual(["inside"]);
    session.editor.tf.setNodes({ id: "renamed-recovery" }, { at: [1] });
    await session.flush();
    await writer.writing.refresh();
    expect(text(writer.writing)).not.toContain("Unconfirmed");
    expect(ready(writer.writing)).toMatchObject({
      words: 1,
      manuscriptComplete: false,
      searchComplete: false,
    });
    const other = (
      await writer.workspace.commands.openDocument("other-doc")
    )._unsafeUnwrap();
    other.editor.tf.select({ path: [0, 0], offset: 0 });
    other.editor.tf.insertText("Other live typing");
    await tick();
    expect(text(writer.writing)).toContain("Other live typing");
    expect(text(writer.writing)).not.toContain("Unconfirmed");
    expect(ready(writer.writing).words).toBe(4);
    failSave = false;
    blockReads = true;
    await session.flush();
    await writer.writing.refresh();
    expect(writer.writing.state.get().kind).toBe("error");
    blockReads = false;
    await writer.writing.refresh();
    expect(ready(writer.writing)).toMatchObject({
      words: 7,
      manuscriptComplete: true,
    });
    expect(text(writer.writing)).toContain("Unconfirmed recovered words");
    await reader.writing.refresh();
    expect(ready(reader.writing)).toMatchObject({
      words: 4,
      manuscriptComplete: true,
      saved: true,
    });
    base.close();
  });
}

test("new live generation withholds partials and includes them after Stop", async () => {
  const storage = createMemoryStorage();
  await seed(storage);
  const { workspace, writing } = await fixture(storage);
  const session = (
    await workspace.commands.openDocument("doc")
  )._unsafeUnwrap();
  const started = startGeneration(session.editor, "new-stream", {
    kind: "insert",
    index: 1,
  });
  if (!started) throw Error("Missing generation");
  started.generation.render(parseGeneratedText("Words arriving"), 0);
  await tick();
  expect(ready(writing)).toMatchObject({ words: 2, manuscriptComplete: false });
  expect(text(writing)).not.toContain("arriving");
  await session.flush();
  await writing.refresh();
  expect(text(writing)).not.toContain("arriving");
  started.generation.finish();
  await tick();
  expect(ready(writing)).toMatchObject({ words: 4, manuscriptComplete: true });
});

test("delayed reads use newest edits; superseded reads cannot restore removed writing", async () => {
  const base = createMemoryStorage();
  await seed(base);
  let release: (() => void) | undefined;
  let delay = false;
  const storage: StorageAdapter = {
    ...base,
    readWriting: () => {
      const captured = base.readWriting();
      if (!delay) return captured;
      delay = false;
      return ResultAsync.fromSafePromise(
        new Promise<void>((resolve) => {
          release = resolve;
        }),
      ).andThen(() => captured);
    },
  };
  const { workspace, bible, writing } = await fixture(storage);
  const session = (
    await workspace.commands.openDocument("doc")
  )._unsafeUnwrap();
  delay = true;
  const reading = writing.refresh();
  await tick();
  session.editor.tf.select({ path: [0, 0], offset: 15 });
  session.editor.tf.insertText(" Newest");
  await tick();
  await session.flush();
  release?.();
  await reading;
  expect(ready(writing).words).toBe(3);
  delay = true;
  const stale = writing.refresh();
  await tick();
  (await bible.execute({ type: "removeScene", id: "one" }))._unsafeUnwrap();
  release?.();
  await stale;
  expect(ready(writing).words).toBe(0);
  expect(text(writing)).not.toContain("Newest");
  (await bible.execute({ type: "restoreScene", id: "one" }))._unsafeUnwrap();
  await writing.refresh();
  expect(ready(writing).words).toBe(3);
});

test("committed removal invalidates even if both ownership and writing refresh fail", async () => {
  const base = createMemoryStorage();
  await seed(base);
  let fail = false;
  const storage: StorageAdapter = {
    ...base,
    batch: (writes) =>
      base.batch(writes).map((result) => {
        fail = true;
        return result;
      }),
    readWriting: () => (fail ? errAsync(failure) : base.readWriting()),
    storyRecords: {
      ...base.storyRecords,
      list: () => (fail ? errAsync(failure) : base.storyRecords.list()),
    },
  };
  const { writing, bible } = await fixture(storage);
  // Write through the same adapter as app commands, then refuse both refreshes.
  const story: Story = {
    ...newStory(""),
    scenes: [scene("one", "doc")],
    trash: [{ kind: "scene" as const, id: "one", documentId: "doc" }],
  };
  (await saveStory(bible.storage, story))._unsafeUnwrap();
  await writing.refresh();
  expect(writing.state.get().kind).toBe("error");
  expect(JSON.stringify(writing.state.get())).not.toContain("Original");
  fail = false;
  await writing.refresh();
  expect(ready(writing).words).toBe(0);
});

test("moves, ownership switches and reader refresh use saved truth without writes", async () => {
  const base = createMemoryStorage();
  await seed(base, [scene("one", "doc"), scene("two", "other")]);
  (
    await base.documents.save(doc("other", "Other three words"))
  )._unsafeUnwrap();
  let writes = 0;
  const storage: StorageAdapter = {
    ...base,
    batch: (batch) => {
      writes++;
      return base.batch(batch);
    },
  };
  const { writing } = await fixture(storage, { readOnly: true });
  const writer = createBible(base);
  (
    await writer.execute({ type: "moveScene", id: "two", index: 0 })
  )._unsafeUnwrap();
  (
    await base.documents.save(doc("doc", "Changed saved text now"))
  )._unsafeUnwrap();
  await writing.refresh();
  expect(
    ready(writing).scenes.map((p) => p.page.kind === "scene" && p.page.id),
  ).toEqual(["two", "one"]);
  expect(ready(writing).words).toBe(7);
  (
    await writer.execute({
      type: "setSceneDocument",
      id: "one",
      documentId: null,
    })
  )._unsafeUnwrap();
  await writing.refresh();
  expect(ready(writing).words).toBe(3);
  expect(
    ready(writing).pages.find(
      (p) => p.page.kind === "draft" && p.page.id === "doc",
    ),
  ).toBeDefined();
  expect(writes).toBe(0);
});

test("worlds with matching IDs and version races cannot share bodies", async () => {
  const first = createMemoryStorage(),
    second = createMemoryStorage();
  await seed(first);
  await seed(second);
  (
    await second.documents.save(doc("doc", "Second world only words"))
  )._unsafeUnwrap();
  let version = "main";
  const a = await fixture(first, { currentVersion: async () => version });
  const b = await fixture(second, { worldId: "another", version: "draft" });
  expect(ready(a.writing).words).toBe(2);
  expect(ready(b.writing).words).toBe(4);
  version = "draft";
  await a.writing.refresh();
  expect(a.writing.state.get().kind).toBe("error");
  expect(JSON.stringify(a.writing.state.get())).not.toContain("Original");
  a.writing.suspend();
  version = "main";
  a.writing.resume();
  await a.writing.refresh();
  expect(ready(a.writing).scope).toBe("world:main");
});

test("first article prose stays with its article through pending adoption, failure and retry; loose edits stay out of counts", async () => {
  const base = createMemoryStorage();
  await seed(base);
  (
    await saveStory(base, {
      ...newStory(""),
      scenes: [scene("one", "doc")],
      entities: [{ id: "person", name: "Person", kind: "place", notes: "" }],
    })
  )._unsafeUnwrap();
  let fail = true;
  const storage: StorageAdapter = {
    ...base,
    batch: (writes) => (fail ? errAsync(failure) : base.batch(writes)),
  };
  const { articleDrafts, workspace, writing } = await fixture(storage);
  const subject = { kind: "entity" as const, id: "person" };
  const editor = articleDrafts.editor(subject);
  cleanups.push(articleDrafts.show(editor));
  await tick();
  expect(ready(writing).status).toBe("saved");
  editor.tf.select({ path: [0, 0], offset: 0 });
  editor.tf.insertText("First article words");
  await tick();
  expect(text(writing)).toContain("First article words");
  expect(ready(writing).words).toBe(2);
  await workspace.flushAll();
  await tick();
  expect(ready(writing).status).toBe("failed");
  fail = false;
  await workspace.flushAll();
  await writing.refresh();
  const page = ready(writing).pages.find((p) => p.page.kind === "article");
  expect(page?.projection?.plain.text).toBe("First article words");
  expect(
    ready(writing).pages.filter((p) => p.page.kind === "draft"),
  ).toHaveLength(0);
  const documentId = articleDrafts.documentOf(editor);
  expect(documentId).toBeDefined();
  editor.tf.insertText(" Keep typing");
  await tick();
  expect(text(writing)).toContain("Keep typing");
  expect(ready(writing).words).toBe(2);
  const loose = (
    await workspace.commands.createDocument({ title: "Loose" })
  )._unsafeUnwrap();
  await writing.refresh();
  loose.editor.tf.select({ path: [0, 0], offset: 0 });
  loose.editor.tf.insertText("Loose draft live");
  await tick();
  expect(text(writing)).toContain("Loose draft live");
  expect(ready(writing).words).toBe(2);
});

test("1,000 scenes: rapid edits and actual autosaves preserve unchanged projections without full reads", async () => {
  const base = createMemoryStorage();
  const scenes = Array.from({ length: 1000 }, (_, i) =>
    scene(`scene-${i}`, `doc-${i}`),
  );
  (await saveStory(base, { ...newStory(""), scenes }))._unsafeUnwrap();
  const body = Array.from({ length: 1001 }, () => "word").join(" ");
  for (let i = 0; i < 1000; i++)
    (await base.documents.save(doc(`doc-${i}`, body)))._unsafeUnwrap();
  let reads = 0;
  const storage: StorageAdapter = {
    ...base,
    readWriting: () => {
      reads++;
      return base.readWriting();
    },
  };
  const began = performance.now();
  let autosave = () => {};
  const { workspace, writing } = await fixture(storage, {
    now: () => 1,
    schedule: (callback) => {
      autosave = callback;
      return () => {};
    },
  });
  const initialMs = performance.now() - began;
  expect(ready(writing).words).toBe(1001000);
  const session = (
    await workspace.commands.openDocument("doc-0")
  )._unsafeUnwrap();
  await tick();
  const unchanged = ready(writing).scenes[1]?.projection;
  const before = reads;
  session.editor.tf.select({ path: [0, 0], offset: body.length });
  const editsBegan = performance.now();
  for (let i = 0; i < 20; i++) {
    session.editor.tf.insertText(" more");
    await tick();
  }
  expect(reads).toBe(before);
  expect(ready(writing).scenes[1]?.projection).toBe(unchanged);
  expect(ready(writing).words).toBe(1001020);
  const editsMs = performance.now() - editsBegan;
  const unchangedBodies = ready(writing)
    .scenes.slice(1)
    .map((p) => p.projection);
  const savedStates: string[] = [];
  const stop = writing.state.subscribe(() =>
    savedStates.push(writing.state.get().kind),
  );
  const savesBegan = performance.now();
  for (let i = 0; i < 6; i++) {
    if (i === 3) {
      workspace.commands.splitRight();
      expect(
        (await workspace.commands.openDocument("doc-0"))._unsafeUnwrap(),
      ).toBe(session);
    }
    session.editor.tf.insertText(" saved");
    await tick();
    autosave(); // The actual scheduled autosave, not an explicit writing refresh.
    for (
      let spin = 0;
      spin < 100 && session.status.get().kind !== "saved";
      spin++
    )
      await tick();
    await tick();
    expect(session.status.get().kind).toBe("saved");
    expect(ready(writing).status).toBe("saved");
    expect(ready(writing).words).toBe(1001021 + i);
    expect(
      ready(writing)
        .scenes.slice(1)
        .every((p, j) => p.projection === unchangedBodies[j]),
    ).toBe(true);
    expect((await base.documents.load("doc-0"))._unsafeUnwrap().updatedAt).toBe(
      1,
    );
  }
  stop();
  expect(reads).toBe(before);
  expect(savedStates).not.toContain("loading");
  console.info(
    `Writing autosaves: ${(performance.now() - savesBegan).toFixed(1)}ms for 6 saves (single and split); ${reads - before} full reads; 5,994 unchanged projections reused; equal timestamps`,
  );
  console.info(
    `Writing scale: ${initialMs.toFixed(1)}ms initial; ${editsMs.toFixed(1)}ms for 20 edits; ${reads - before} reads while typing`,
  );
});

test("first prose typed during held article adoption stays in the shared view", async () => {
  const base = createMemoryStorage();
  (
    await saveStory(base, {
      ...newStory(""),
      entities: [{ id: "a", kind: "place", name: "Article", notes: "" }],
    })
  )._unsafeUnwrap();
  let release = () => {},
    arrived = () => {},
    hold = true;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const loading = new Promise<void>((resolve) => {
    arrived = resolve;
  });
  const storage: StorageAdapter = {
    ...base,
    documents: {
      ...base.documents,
      load: (id) => {
        if (!hold) return base.documents.load(id);
        hold = false;
        arrived();
        return ResultAsync.fromSafePromise(gate).andThen(() =>
          base.documents.load(id),
        );
      },
    },
  };
  const { writing, articleDrafts, workspace } = await fixture(storage);
  const editor = articleDrafts.editor({ kind: "entity", id: "a" });
  cleanups.push(articleDrafts.show(editor));
  await tick();
  expect(ready(writing).status).toBe("saved");
  editor.tf.select({ path: [0, 0], offset: 0 });
  editor.tf.insertText("First prose");
  await loading;
  editor.tf.insertText(" During adoption");
  await tick();
  await writing.refresh();
  expect(text(writing)).toContain("First prose During adoption");
  expect(
    ready(writing).pages.filter((p) => p.page.kind === "draft"),
  ).toHaveLength(0);
  expect(ready(writing)).toMatchObject({ words: 0, status: "unsaved" });
  release();
  await workspace.flushAll();
  await writing.refresh();
  expect(text(writing)).toContain("First prose During adoption");
  expect(ready(writing).status).toBe("saved");
});

test("reader reconnect retries a coherent read and persistent failure settles without a refresh loop", async () => {
  const old = createMemoryStorage(),
    next = createMemoryStorage();
  await seed(old);
  await seed(next);
  (
    await next.documents.save(doc("doc", "Reconnected saved body"))
  )._unsafeUnwrap();
  let fail = false,
    reads = 0,
    reopens = 0;
  const connection = createStorageConnection(
    {
      ...old,
      close() {},
      readWriting: () => (fail ? errAsync(failure) : old.readWriting()),
    },
    () => {
      reopens++;
      return okAsync({
        ...next,
        close() {},
        readWriting: () => {
          reads++;
          return reads > 1 ? errAsync(failure) : next.readWriting();
        },
      });
    },
  );
  const workspace = createWorkspace({
    worldId: "reconnect",
    connection,
    readOnly: true,
    tabStore: { getItem: () => null, setItem: () => {} },
  });
  const bible = createBible(createConnectedStorage(connection, true));
  const writing = createWriting({
    workspace,
    bible,
    articleDrafts: createArticleDrafts(bible, workspace),
  });
  cleanups.push(writing.dispose);
  await writing.refresh();
  expect(ready(writing).words).toBe(2);
  fail = true;
  await writing.refresh();
  expect(ready(writing).words).toBe(3);
  expect(text(writing)).toContain("Reconnected");
  await writing.refresh();
  await tick();
  expect(writing.state.get().kind).toBe("error");
  expect(reopens).toBe(2);
  expect(reads).toBe(3);
});

test("an unadopted article owns prose and failure ahead of a no_snapshot session, then recovers", async () => {
  const base = createMemoryStorage();
  (
    await saveStory(base, {
      ...newStory(""),
      entities: [{ id: "a", name: "Article", kind: "place", notes: "" }],
    })
  )._unsafeUnwrap();
  let release = () => {},
    arrived = () => {},
    failSnapshot = true,
    holdLoad = true;
  const gate = new Promise<void>((done) => {
    release = done;
  });
  const loading = new Promise<void>((done) => {
    arrived = done;
  });
  const storage: StorageAdapter = {
    ...base,
    documents: {
      ...base.documents,
      load: (id) => {
        if (!holdLoad) return base.documents.load(id);
        holdLoad = false;
        arrived();
        return ResultAsync.fromSafePromise(gate).andThen(() =>
          base.documents.load(id),
        );
      },
    },
    snapshots: {
      ...base.snapshots,
      save: (snapshot) =>
        failSnapshot ? errAsync(failure) : base.snapshots.save(snapshot),
    },
  };
  const { articleDrafts, workspace, writing } = await fixture(storage);
  const subject = { kind: "entity" as const, id: "a" };
  const editor = articleDrafts.editor(subject);
  cleanups.push(articleDrafts.show(editor));
  editor.tf.select({ path: [0, 0], offset: 0 });
  editor.tf.insertText("First prose");
  await loading;
  const id = articleDrafts.documentOf(editor);
  if (!id) throw Error("First article document was not stored");
  const keep = workspace.hold(id);
  editor.tf.insertText(" extra unsaved words");
  release();
  const session = (await keep.session)._unsafeUnwrap();
  await workspace.flushAll();
  await writing.refresh();
  expect(session.readOnlyReason?.kind).toBe("no_snapshot");
  expect(session.editor).not.toBe(editor);
  expect(ready(writing).status).toBe("failed");
  expect(text(writing)).toBe("First prose extra unsaved words");
  expect(
    ready(writing).pages.filter((p) => p.page.kind === "draft"),
  ).toHaveLength(0);
  failSnapshot = false;
  keep.release();
  await tick();
  await workspace.flushAll();
  await writing.refresh();
  expect(text(writing)).toBe("First prose extra unsaved words");
  expect(ready(writing).status).toBe("saved");
  expect(articleDrafts.unsaved(subject)).toBe(false);
});

for (const invalidate of ["refresh", "commit"] as const) {
  test(`a ${invalidate} queued during ready publication performs and settles a new read`, async () => {
    const base = createMemoryStorage();
    await seed(base);
    let reads = 0;
    const f = await fixture({
      ...base,
      readWriting: () => {
        reads++;
        return base.readWriting();
      },
    });
    let second: PromiseLike<unknown> | undefined,
      once = true;
    const before = reads;
    const stop = f.writing.state.subscribe(() => {
      if (!once || f.writing.state.get().kind !== "ready") return;
      once = false;
      queueMicrotask(() => {
        second =
          invalidate === "refresh"
            ? f.writing.refresh()
            : f.bible
                .execute({ type: "removeScene", id: "one" })
                .then(() => f.writing.refresh());
      });
    });
    await f.writing.refresh();
    await second;
    await tick();
    stop();
    expect(reads).toBeGreaterThanOrEqual(before + 2);
    expect(ready(f.writing).words).toBe(invalidate === "commit" ? 0 : 2);
    if (invalidate === "commit")
      expect(text(f.writing)).not.toContain("Original");
  });
}

test("failed repair save on malformed stored content stays incomplete and exposes retry status", async () => {
  const base = createMemoryStorage();
  await seed(base);
  (
    await base.documents.save({
      ...doc("doc", ""),
      content: [
        {
          type: "unsupported",
          id: "bad",
          children: [{ text: "Malformed prose" }],
        },
      ],
    })
  )._unsafeUnwrap();
  let fail = true;
  const storage = {
    ...base,
    documents: {
      ...base.documents,
      save: (record: StoredDocument) =>
        fail ? errAsync(failure) : base.documents.save(record),
    },
    batch: (writes: Parameters<StorageAdapter["batch"]>[0]) =>
      fail ? errAsync(failure) : base.batch(writes),
  };
  const { workspace, writing } = await fixture(storage);
  const session = (
    await workspace.commands.openDocument("doc")
  )._unsafeUnwrap();
  session.editor.tf.setValue([
    { type: "p", id: "fixed", children: [{ text: "Repaired prose" }] },
  ]);
  await session.flush();
  await writing.refresh();
  expect(ready(writing)).toMatchObject({
    status: "failed",
    manuscriptComplete: false,
    searchComplete: false,
  });
  expect(text(writing)).not.toContain("Repaired");
  fail = false;
  await session.flush();
  await writing.refresh();
  expect(ready(writing)).toMatchObject({
    status: "saved",
    manuscriptComplete: true,
    words: 2,
  });
});

for (const adapter of ["memory", "indexeddb"] as const) {
  for (const overlap of [false, true]) {
    for (const identity of ["main", "other", null]) {
      test(`${adapter}: closing a saved writer note with ${overlap ? "an overlapping read" : "held validation"} never republishes it (${identity})`, async () => {
        const base =
          adapter === "memory"
            ? createMemoryStorage()
            : (
                await openIndexedDbStorage({
                  name: "writing-save-validation",
                  factory: new IDBFactory(),
                })
              )._unsafeUnwrap();
        cleanups.push(() => base.close());
        await seed(base);
        let delayRead = false,
          holdVersion = false,
          reads = 0;
        let actualIdentity: string | null = "main";
        const captured = deferred<void>();
        const releaseRead = deferred<void>();
        const checks: ReturnType<typeof deferred<string | null>>[] = [];
        const storage: StorageAdapter = {
          ...base,
          readWriting: () => {
            reads++;
            const result = base.readWriting();
            if (!delayRead) return result;
            delayRead = false;
            return result.andThen((value) => {
              captured.resolve();
              return ResultAsync.fromSafePromise(releaseRead.promise).map(
                () => value,
              );
            });
          },
        };
        const { workspace, writing } = await fixture(storage, {
          currentVersion: () => {
            if (!holdVersion) return Promise.resolve(actualIdentity);
            const check = deferred<string | null>();
            checks.push(check);
            return check.promise;
          },
        });
        const session = (
          await workspace.commands.openDocument("doc")
        )._unsafeUnwrap();
        session.editor.tf.setValue(
          doc("doc", "[[Original words.]] Safe").content,
        );
        await tick();
        expect(text(writing)).toBe("Safe");
        const before = reads;
        delayRead = overlap;
        const reading = overlap ? writing.refresh() : Promise.resolve();
        if (overlap) await captured.promise;
        actualIdentity = identity;
        holdVersion = true;
        const publications: string[] = [];
        const stop = writing.state.subscribe(() => {
          const next = writing.state.get();
          if (next.kind === "ready")
            publications.push(
              next.pages.map((p) => p.projection?.plain.text ?? "").join("|"),
            );
        });
        cleanups.push(stop);
        (await workspace.commands.closeTab("doc"))._unsafeUnwrap();
        expect(workspace.session("doc")).toBeUndefined();
        if (overlap) expect(writing.state.get().kind).toBe("loading");
        else {
          expect(text(writing)).toBe("");
          expect(ready(writing).manuscriptComplete).toBe(false);
          expect(ready(writing).scenes[0]?.checking).toBe(true);
          const checking = ready(writing).scenes[0];
          if (!checking) throw Error("Missing scene");
          expect(countProblem(checking, false)).toBe("Checking saved writing…");
        }
        releaseRead.resolve();
        await tick();
        expect(checks.length).toBeGreaterThan(0);
        // Release the read's final validation, while any earlier save check
        // stays held. Its captured pre-save body must still be rejected.
        checks.at(-1)?.resolve(identity);
        await tick();
        expect(publications.join("|")).not.toContain("Original");
        if (!overlap && identity === "main") expect(text(writing)).toBe("Safe");
        holdVersion = false;
        const settled = deferred<void>();
        const complete = () => {
          const next = writing.state.get();
          return identity === "main"
            ? next.kind === "ready" && next.manuscriptComplete
            : next.kind === "error";
        };
        const stopSettled = writing.state.subscribe(() => {
          if (complete()) settled.resolve();
        });
        for (const check of checks) check.resolve(identity);
        if (!complete()) await settled.promise;
        stopSettled();
        await reading;
        expect(publications.join("|")).not.toContain("Original");
        if (identity === "main") {
          expect(text(writing)).toBe("Safe");
          expect(ready(writing)).toMatchObject({ words: 1, status: "saved" });
        } else expect(writing.state.get().kind).toBe("error");
        if (!overlap) expect(reads).toBe(before);
      });
    }
  }
}

test("newest save wins without blocking live or delayed saves in other documents", async () => {
  const base = createMemoryStorage();
  await seed(base, [scene("one", "doc"), scene("two", "other")]);
  (await base.documents.save(doc("other", "Other words")))._unsafeUnwrap();
  let hold = false,
    reads = 0;
  const checks: ReturnType<typeof deferred<string | null>>[] = [];
  const { workspace, writing } = await fixture(
    {
      ...base,
      readWriting: () => {
        reads++;
        return base.readWriting();
      },
    },
    {
      currentVersion: () => {
        if (!hold) return Promise.resolve("main");
        const check = deferred<string | null>();
        checks.push(check);
        return check.promise;
      },
    },
  );
  const first = (await workspace.commands.openDocument("doc"))._unsafeUnwrap();
  workspace.commands.splitRight();
  const other = (
    await workspace.commands.openDocument("other")
  )._unsafeUnwrap();
  const before = reads;
  hold = true;
  first.editor.tf.setValue(doc("doc", "[[Original words.]] Safe").content);
  await tick();
  await first.flush();
  other.editor.tf.setValue(doc("other", "Other saved words").content);
  await tick();
  await other.flush();
  first.editor.tf.setValue(
    doc("doc", "[[Original words.]] Safe newest").content,
  );
  await tick();
  await first.flush();
  (await workspace.commands.closeTab("doc"))._unsafeUnwrap();
  other.editor.tf.select({ path: [0, 0], offset: 17 });
  other.editor.tf.insertText(" live");
  await tick();
  expect(checks).toHaveLength(3);
  expect(text(writing)).toBe("|Other saved words live");
  expect(ready(writing).manuscriptComplete).toBe(false);
  checks[2]?.resolve("main");
  await tick();
  expect(text(writing)).toBe("Safe newest|Other saved words live");
  const newest = ready(writing).scenes[0]?.projection;
  checks[0]?.resolve("other"); // An obsolete failure cannot clear newer work.
  checks[1]?.resolve("main");
  await tick();
  expect(ready(writing).scenes[0]?.projection).toBe(newest);
  expect(text(writing)).toBe("Safe newest|Other saved words live");
  expect(ready(writing)).toMatchObject({
    manuscriptComplete: true,
    status: "unsaved",
  });
  expect(reads).toBe(before);
});

for (const invalidate of ["refresh", "remove", "suspend"] as const) {
  test(`${invalidate} invalidates a held save check before it can restore a body`, async () => {
    const base = createMemoryStorage();
    await seed(base);
    let holdNext = false,
      failRead = false;
    const check = deferred<string | null>();
    const { workspace, writing, bible } = await fixture(
      {
        ...base,
        readWriting: () => (failRead ? errAsync(failure) : base.readWriting()),
      },
      {
        currentVersion: () => {
          if (!holdNext) return Promise.resolve("main");
          holdNext = false;
          return check.promise;
        },
      },
    );
    const session = (
      await workspace.commands.openDocument("doc")
    )._unsafeUnwrap();
    session.editor.tf.setValue(doc("doc", "[[Original words.]] Safe").content);
    holdNext = true;
    (await workspace.commands.closeTab("doc"))._unsafeUnwrap();
    expect(ready(writing).manuscriptComplete).toBe(false);
    if (invalidate === "remove") {
      failRead = true;
      (await bible.execute({ type: "removeScene", id: "one" }))._unsafeUnwrap();
      await writing.refresh();
      expect(writing.state.get().kind).toBe("error");
    } else if (invalidate === "refresh") {
      await writing.refresh();
      expect(text(writing)).toBe("Safe");
    } else writing.suspend();
    const invalidated = writing.state.get();
    check.resolve("other");
    await tick();
    expect(writing.state.get()).toBe(invalidated);
    if (invalidate === "suspend") {
      writing.resume();
      await writing.refresh();
      expect(text(writing)).toBe("Safe");
    }
  });
}

test("ordinary saves reject a changed version without a full body read", async () => {
  const base = createMemoryStorage();
  await seed(base);
  let version = "main";
  const { workspace, writing } = await fixture(base, {
    currentVersion: async () => version,
    now: () => 1,
  });
  const session = (
    await workspace.commands.openDocument("doc")
  )._unsafeUnwrap();
  session.editor.tf.select({ path: [0, 0], offset: 0 });
  session.editor.tf.insertText("Live ");
  version = "other";
  await session.flush();
  await tick();
  expect(writing.state.get().kind).toBe("error");
  expect(JSON.stringify(writing.state.get())).not.toContain("Original");
});

test("reader refresh and authoritative document refresh notice equal-timestamp body and ownership changes", async () => {
  const base = createMemoryStorage();
  await seed(base);
  const reader = await fixture(base, { readOnly: true });
  const writer = await fixture(base);
  (
    await base.documents.save(doc("doc", "Different equal timestamp prose"))
  )._unsafeUnwrap();
  expect(ready(reader.writing).words).toBe(2);
  await reader.writing.refresh();
  expect(ready(reader.writing).words).toBe(4);
  (await writer.workspace.refreshDocuments())._unsafeUnwrap();
  await writer.writing.refresh();
  expect(text(writer.writing)).toContain("Different equal timestamp prose");
  (
    await saveStory(base, {
      ...newStory(""),
      scenes: [scene("one", "doc")],
      entities: [
        {
          id: "other",
          name: "Other",
          kind: "place",
          notes: "",
          documentId: "doc",
        },
      ],
    })
  )._unsafeUnwrap();
  (await writer.workspace.refreshDocuments())._unsafeUnwrap();
  await writer.writing.refresh();
  expect(ready(writer.writing).manuscriptComplete).toBe(false);
  expect(text(writer.writing)).not.toContain("Different");
});

for (const adapter of ["memory", "indexeddb"] as const) {
  test(`${adapter}: local counts match scene IDs through conflicting and split placement, moves, Trash and restoration`, async () => {
    const base =
      adapter === "memory"
        ? createMemoryStorage()
        : (
            await openIndexedDbStorage({
              name: "scoped-counts",
              factory: new IDBFactory(),
            })
          )._unsafeUnwrap();
    cleanups.push(() => base.close());
    await seedCounts(base);
    const { writing, bible } = await fixture(base);
    const count = (kind: "world" | "scene" | "chapter" | "book", id = "") => {
      const result = writingCount(
        writing.state.get(),
        kind === "world" ? { kind } : { kind, id },
      );
      if (result.kind !== "ready") throw Error(result.kind);
      return {
        words: result.words,
        complete: result.complete,
        ids: result.scenes.map(({ page }) => page.kind === "scene" && page.id),
      };
    };
    expect(count("world")).toEqual({
      words: 28,
      complete: true,
      ids: ["ten", "four", "plan", "direct", "six", "root", "loose"],
    });
    expect(count("book", "first")).toEqual({
      words: 17,
      complete: true,
      ids: ["ten", "four", "plan", "direct"],
    });
    expect(count("book", "second").words).toBe(6);
    expect(count("chapter", "lamp").words).toBe(14);
    expect(count("chapter", "empty")).toEqual({
      words: 0,
      complete: true,
      ids: [],
    });
    expect(count("chapter", "independent").words).toBe(2);
    expect(count("scene", "plan").words).toBe(0);
    expect(count("scene", "loose").words).toBe(3);
    const malformed = countedStory();
    malformed.scenes = malformed.scenes.map((s) =>
      s.id === "four"
        ? { ...s, bookId: "second" }
        : s.id === "direct"
          ? { ...s, chapterId: "missing" }
          : s,
    );
    (await saveStory(base, malformed))._unsafeUnwrap();
    await writing.refresh();
    expect(count("book", "first")).toEqual({
      words: 13,
      complete: true,
      ids: ["ten", "plan", "direct"],
    });
    expect(count("book", "second")).toEqual({
      words: 10,
      complete: true,
      ids: ["four", "six"],
    });
    expect(count("chapter", "lamp").words).toBe(14);
    expect(count("world").words).toBe(28);
    malformed.scenes = [
      ...malformed.scenes.slice(0, 1),
      ...malformed.scenes.slice(4, 5),
      ...malformed.scenes.slice(1, 4),
      ...malformed.scenes.slice(5),
    ];
    (await saveStory(base, malformed))._unsafeUnwrap();
    await writing.refresh();
    expect(count("book", "second").ids).toEqual(["six", "four"]);
    (await saveStory(base, countedStory()))._unsafeUnwrap();
    await bible.refresh();
    (
      await bible.execute({
        type: "moveScene",
        id: "four",
        index: 4,
        bookId: "second",
        chapterId: "last",
      })
    )._unsafeUnwrap();
    await writing.refresh();
    expect(count("book", "first").words).toBe(13);
    expect(count("chapter", "lamp").words).toBe(10);
    (await bible.execute({ type: "removeScene", id: "four" }))._unsafeUnwrap();
    await writing.refresh();
    expect(count("world").words).toBe(24);
    expect(count("book", "second").words).toBe(6);
    (await bible.execute({ type: "restoreScene", id: "four" }))._unsafeUnwrap();
    await writing.refresh();
    expect(count("world").words).toBe(28);
    expect(count("book", "second").words).toBe(10);
    const reloaded = await fixture(base, { readOnly: true });
    expect(
      writingCount(reloaded.writing.state.get(), {
        kind: "chapter",
        id: "last",
      }),
    ).toMatchObject({ words: 10, complete: true });
  });
}

test("scoped completeness and save status exclude unrelated missing pages and unsaved drafts", async () => {
  const base = createMemoryStorage();
  await seedCounts(base);
  (await base.documents.delete("article"))._unsafeUnwrap();
  let fail = false;
  const { writing, workspace } = await fixture({
    ...base,
    documents: {
      ...base.documents,
      save: (record) =>
        fail ? errAsync(failure) : base.documents.save(record),
    },
  });
  expect(ready(writing).searchComplete).toBe(false);
  expect(writingCount(writing.state.get(), { kind: "world" })).toMatchObject({
    words: 28,
    complete: true,
  });
  const draft = (
    await workspace.commands.openDocument("draft")
  )._unsafeUnwrap();
  draft.editor.tf.select({ path: [0, 0], offset: 0 });
  draft.editor.tf.insertText("Unsaved ");
  await tick();
  expect(
    writingCount(writing.state.get(), { kind: "book", id: "first" }),
  ).toMatchObject({ words: 17, complete: true, status: "saved" });
  fail = true;
  await draft.flush();
  await tick();
  expect(writingCount(writing.state.get(), { kind: "world" })).toMatchObject({
    status: "failed",
  });
  expect(
    writingCount(writing.state.get(), { kind: "chapter", id: "lamp" }),
  ).toMatchObject({ words: 14, complete: true, status: "saved" });
  (await base.documents.delete("four"))._unsafeUnwrap();
  await writing.refresh();
  expect(
    writingCount(writing.state.get(), { kind: "book", id: "first" }),
  ).toMatchObject({ complete: false });
  expect(
    writingCount(writing.state.get(), { kind: "book", id: "second" }),
  ).toMatchObject({ words: 6, complete: true });
  expect(
    writingCount(writing.state.get(), { kind: "scene", id: "missing" }),
  ).toEqual({ kind: "unavailable" });
});

const download = (writing: Writing, signal = new AbortController().signal) => {
  const files: string[] = [];
  return {
    files,
    result: writing.download((file) => files.push(file.text), signal),
  };
};
for (const adapter of ["memory", "IndexedDB"] as const) {
  const openDownloadStorage = async () =>
    adapter === "memory"
      ? createMemoryStorage()
      : (
          await openIndexedDbStorage({
            name: crypto.randomUUID(),
            factory: new IDBFactory(),
          })
        )._unsafeUnwrap();
  test(`${adapter}: export saves split writer once, refuses failed saves, readers retain saved prose and refresh`, async () => {
    const base = await openDownloadStorage();
    await seed(base);
    let refuse = false,
      writes = 0;
    const storage: StorageAdapter = {
      ...base,
      documents: {
        ...base.documents,
        save: (record) => {
          writes++;
          return refuse ? errAsync(failure) : base.documents.save(record);
        },
      },
      batch: (batch) => {
        writes++;
        return refuse ? errAsync(failure) : base.batch(batch);
      },
    };
    const writer = await fixture(storage);
    const session = (
      await writer.workspace.commands.openDocument("doc")
    )._unsafeUnwrap();
    writer.workspace.commands.splitRight();
    expect(
      (await writer.workspace.commands.openDocument("doc"))._unsafeUnwrap(),
    ).toBe(session);
    session.editor.tf.select({ path: [0, 0], offset: 0 });
    session.editor.tf.insertText("Gulls [[keep private]] cry. ");
    await tick();
    refuse = true;
    const failed = download(writer.writing);
    expect((await failed.result).isErr()).toBe(true);
    expect(failed.files).toEqual([]);
    expect(JSON.stringify(session.editor.children)).toContain("keep private");
    expect(session.hasUnsavedChanges()).toBe(true);
    const reader = await fixture(storage, { readOnly: true });
    const before = writes;
    const saved = download(reader.writing);
    expect((await saved.result).isOk()).toBe(true);
    expect(saved.files).toEqual(["# Same title\n\nOriginal words.\n"]);
    expect(writes).toBe(before);
    refuse = false;
    const fresh = download(writer.writing);
    expect((await fresh.result).isOk()).toBe(true);
    expect(writes).toBe(before + 1);
    expect(fresh.files).toEqual([
      "# Same title\n\nGulls cry. Original words.\n",
    ]);
    await reader.writing.refresh();
    const refreshed = download(reader.writing);
    expect((await refreshed.result).isOk()).toBe(true);
    expect(refreshed.files).toEqual(fresh.files);
    base.close();
  });

  test(`${adapter}: interrupted generation requires normal writer reopen, successful save and confirmed read`, async () => {
    const base = await openDownloadStorage();
    await seed(base);
    (
      await base.documents.save({
        ...doc("doc", ""),
        content: [
          { type: "p", id: "safe", children: [{ text: "Safe text." }] },
          {
            type: "ai_segment",
            id: "interrupted",
            status: "generating",
            children: [
              {
                type: "p",
                id: "partial",
                children: [{ text: "Recovered [[PRIVATE]] words." }],
              },
            ],
          },
        ],
      })
    )._unsafeUnwrap();
    let refuse = false,
      failConfirm = false,
      blockRead = false;
    const storage: StorageAdapter = {
      ...base,
      documents: {
        ...base.documents,
        save: (record) => {
          if (refuse) return errAsync(failure);
          const result = base.documents.save(record);
          if (failConfirm) blockRead = true;
          return result;
        },
      },
      batch: (batch) => {
        if (refuse) return errAsync(failure);
        const result = base.batch(batch);
        if (failConfirm) blockRead = true;
        return result;
      },
      readWriting: () => (blockRead ? errAsync(failure) : base.readWriting()),
    };
    const writer = await fixture(storage);
    const reader = await fixture(storage, { readOnly: true });
    for (const writing of [writer.writing, reader.writing]) {
      const blocked = download(writing);
      expect((await blocked.result).isErr()).toBe(true);
      expect(blocked.files).toEqual([]);
    }
    expect(writer.workspace.loaded.get().size).toBe(0);
    const session = (
      await writer.workspace.commands.openDocument("doc")
    )._unsafeUnwrap();
    expect(JSON.stringify(session.editor.children)).toContain('"ready"');
    refuse = true;
    const failed = download(writer.writing);
    expect((await failed.result).isErr()).toBe(true);
    expect(failed.files).toEqual([]);
    refuse = false;
    failConfirm = true;
    const unconfirmed = download(writer.writing);
    expect((await unconfirmed.result).isErr()).toBe(true);
    expect(unconfirmed.files).toEqual([]);
    expect(session.hasUnsavedChanges()).toBe(false);
    blockRead = false;
    failConfirm = false;
    const recovered = download(writer.writing);
    expect((await recovered.result).isOk()).toBe(true);
    expect(recovered.files).toEqual([
      "# Same title\n\nSafe text.\n\nRecovered words.\n",
    ]);
    await reader.writing.refresh();
    const refreshed = download(reader.writing);
    expect((await refreshed.result).isOk()).toBe(true);
    expect(refreshed.files).toEqual(recovered.files);
    base.close();
  });
}

test("export blocks missing/disputed scene bodies and read failures, but ignores unrelated missing articles", async () => {
  const base = createMemoryStorage();
  await seedCounts(base);
  let fail = false;
  const storage: StorageAdapter = {
    ...base,
    readWriting: () => (fail ? errAsync(failure) : base.readWriting()),
  };
  const { writing } = await fixture(storage);
  (await base.documents.delete("article"))._unsafeUnwrap();
  const good = download(writing);
  expect((await good.result).isOk()).toBe(true);
  expect(good.files[0]).not.toContain("PRIVATE");
  (await base.documents.delete("four"))._unsafeUnwrap();
  const missing = download(writing);
  expect((await missing.result)._unsafeUnwrapErr().join(" ")).toContain(
    "position 2",
  );
  expect(missing.files).toEqual([]);
  await seedCounts(base);
  const story = countedStory();
  (
    await saveStory(base, {
      ...story,
      entities: story.entities.map((e) => ({ ...e, documentId: "ten" })),
    })
  )._unsafeUnwrap();
  const disputed = download(writing);
  expect((await disputed.result).isErr()).toBe(true);
  expect(disputed.files).toEqual([]);
  fail = true;
  const unread = download(writing);
  expect((await unread.result).isErr()).toBe(true);
  expect(unread.files).toEqual([]);
});

for (const change of [
  "prose",
  "alternative",
  "move",
  "remove",
  "label",
  "owner",
  "version",
  "leave",
  "cancel",
] as const) {
  test(`export rejects late ${change} while a coherent read is delayed; retry uses current writing`, async () => {
    const base = createMemoryStorage();
    await seed(base);
    let block = false;
    const gate = deferred<void>();
    const started = deferred<void>();
    const storage: StorageAdapter = {
      ...base,
      readWriting: () => {
        if (!block) return base.readWriting();
        block = false;
        return ResultAsync.fromSafePromise(
          (async () => {
            const captured = await base.readWriting();
            started.resolve();
            await gate.promise;
            return captured;
          })(),
        ).andThen((r) => r);
      },
    };
    let version = "main";
    const { workspace, writing, bible } = await fixture(storage, {
      currentVersion: async () => version,
    });
    const session = (
      await workspace.commands.openDocument("doc")
    )._unsafeUnwrap();
    const controller = new AbortController();
    block = true;
    const pending = download(writing, controller.signal);
    await started.promise;
    if (change === "prose") {
      session.editor.tf.select({ path: [0, 0], offset: 0 });
      session.editor.tf.insertText("Newest ");
    } else if (change === "alternative") {
      const ctrl = getPassagesController(session);
      const alternative = (
        await ctrl.branchBlocks(["prose"], {
          label: "Inactive",
          text: "ACTIVE ONLY [[PRIVATE]]",
          activate: false,
        })
      )._unsafeUnwrap();
      (
        await ctrl.switchAlternative(
          alternative.branchId,
          alternative.versionId,
        )
      )._unsafeUnwrap();
    } else if (change === "version") version = "different";
    else if (change === "leave") writing.suspend();
    else if (change === "cancel") controller.abort();
    else {
      const story = { ...newStory(""), scenes: [scene("one", "doc")] };
      const next =
        change === "move"
          ? {
              ...story,
              scenes: [
                { ...scene("two", "other") },
                { ...scene("one", "doc") },
              ],
            }
          : change === "remove"
            ? { ...story, scenes: [] }
            : change === "label"
              ? {
                  ...story,
                  scenes: [{ ...scene("one", "doc"), title: "Renamed" }],
                }
              : {
                  ...story,
                  entities: [
                    {
                      id: "owner",
                      name: "PRIVATE OWNER",
                      kind: "place" as const,
                      notes: "",
                      documentId: "doc",
                    },
                  ],
                };
      (await saveStory(base, next))._unsafeUnwrap();
      // A committed app change invalidates even before the delayed read returns.
      (
        await bible.execute({ type: "setPremise", premise: "Committed" })
      )._unsafeUnwrap();
    }
    gate.resolve();
    expect((await pending.result).isErr()).toBe(true);
    expect(pending.files).toEqual([]);
    if (change === "prose") {
      expect(JSON.stringify(session.editor.children)).toContain("Newest");
      const fresh = download(writing);
      expect((await fresh.result).isOk()).toBe(true);
      expect(fresh.files).toEqual(["# Same title\n\nNewest Original words.\n"]);
    }
    if (change === "alternative") {
      const fresh = download(writing);
      expect((await fresh.result).isOk()).toBe(true);
      expect(fresh.files[0]).toContain("ACTIVE ONLY");
      expect(fresh.files[0]).not.toContain("Original");
      expect(fresh.files[0]).not.toContain("PRIVATE");
    }
  });
}

test("writer refuses storage membership/content changes between initial and confirmation reads", async () => {
  for (const change of ["content", "order", "owner", "label"] as const) {
    const base = createMemoryStorage();
    await seed(base, [scene("one", "doc"), scene("two", "other")]);
    (await base.documents.save(doc("other", "Second scene.")))._unsafeUnwrap();
    let reads = 0,
      armed = false;
    const storage: StorageAdapter = {
      ...base,
      readWriting: () =>
        ResultAsync.fromSafePromise(
          (async () => {
            if (armed && ++reads === 2) {
              const scenes = [scene("one", "doc"), scene("two", "other")];
              if (change === "content")
                (
                  await base.documents.save(doc("doc", "Replaced"))
                )._unsafeUnwrap();
              else
                (
                  await saveStory(base, {
                    ...newStory(""),
                    scenes:
                      change === "order"
                        ? scenes.reverse()
                        : change === "owner"
                          ? [scene("one", "other"), scene("two", "doc")]
                          : scenes.map((s) => ({ ...s, title: "Changed" })),
                  })
                )._unsafeUnwrap();
            }
            return await base.readWriting();
          })(),
        ).andThen((r) => r),
    };
    const { writing } = await fixture(storage);
    armed = true;
    const pending = download(writing);
    expect((await pending.result).isErr()).toBe(true);
    expect(pending.files).toEqual([]);
  }
});

test("typing during an in-flight export save keeps newer edits and refuses the captured manuscript", async () => {
  const base = createMemoryStorage();
  await seed(base);
  const gate = deferred<void>(),
    started = deferred<void>();
  let hold = false;
  const storage: StorageAdapter = {
    ...base,
    documents: {
      ...base.documents,
      save: (record) => {
        if (!hold) return base.documents.save(record);
        hold = false;
        return ResultAsync.fromSafePromise(
          (async () => {
            started.resolve();
            await gate.promise;
            return await base.documents.save(record);
          })(),
        ).andThen((r) => r);
      },
    },
  };
  const { workspace, writing } = await fixture(storage);
  const session = (
    await workspace.commands.openDocument("doc")
  )._unsafeUnwrap();
  session.editor.tf.select({ path: [0, 0], offset: 0 });
  session.editor.tf.insertText("First ");
  await tick();
  hold = true;
  const pending = download(writing);
  await started.promise;
  session.editor.tf.insertText("Newest ");
  await tick();
  gate.resolve();
  expect((await pending.result).isErr()).toBe(true);
  expect(pending.files).toEqual([]);
  expect(JSON.stringify(session.editor.children)).toContain(
    "First Newest Original",
  );
  expect(session.hasUnsavedChanges()).toBe(true);
  const fresh = download(writing);
  expect((await fresh.result).isOk()).toBe(true);
  expect(fresh.files).toEqual([
    "# Same title\n\nFirst Newest Original words.\n",
  ]);
});

test("a change during the final version check cannot deliver the prepared manuscript", async () => {
  const base = createMemoryStorage();
  await seed(base);
  let checks = 0,
    armed = false;
  const gate = deferred<void>(),
    started = deferred<void>();
  const { workspace, writing } = await fixture(base, {
    currentVersion: async () => {
      if (armed && ++checks === 3) {
        started.resolve();
        await gate.promise;
      }
      return "main";
    },
  });
  const session = (
    await workspace.commands.openDocument("doc")
  )._unsafeUnwrap();
  armed = true;
  const pending = download(writing);
  await started.promise;
  session.editor.tf.select({ path: [0, 0], offset: 0 });
  session.editor.tf.insertText("Late ");
  gate.resolve();
  expect((await pending.result).isErr()).toBe(true);
  expect(pending.files).toEqual([]);
});
