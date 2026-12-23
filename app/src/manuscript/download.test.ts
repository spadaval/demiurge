import { expect, test } from "bun:test";
import { IDBFactory as TestDatabase } from "fake-indexeddb";
import { validateDocument } from "~/content/schema";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { exportWorld, importWorld } from "~/storage/world-file";
import { SCRATCHPAD_ID } from "~/story/scratchpad-id";
import { saveStory } from "~/story/store";
import { fromBackup, versionsOf } from "~/test/versions";
import { manuscriptFileName, manuscriptMarkdown } from "./download";
import { countedStory, seedCounts } from "./fixtures/counts";
import { readSavedWriting } from "./saved-view";

// Written as a reader would expect the complete file, independently of the formatter.
const expected = `# The Salt Light

## The Lamp

### Arrival

##### Storm season

> Hold fast.

---

The[ light](https://example.test/light) *flickered*.

It went out.

### Leaving the lamp

Four more written words

## Watch change

Direct book prose

# Quiet

Unassigned \\[\\[brackets survive

# The Salt Light

## The Lamp

### Arrival

Six words in the other book

# The Lamp

## Alone

Independent chapter
`;
async function seed(storage: StorageAdapter) {
  const original = countedStory();
  const scenes = original.scenes.map((s) => ({
    ...s,
    title:
      (
        {
          four: "Leaving the lamp",
          direct: "Watch change",
          loose: "Quiet",
          root: "Alone",
        } as Record<string, string>
      )[s.id] ?? s.title,
  }));
  const loose = scenes.find((s) => s.id === "loose");
  if (!loose) throw Error("fixture");
  const story = {
    ...original,
    scenes: [...scenes.slice(0, 4), loose, ...scenes.slice(4, 6)],
    trash: [{ kind: "scene" as const, id: "hidden", documentId: "removed" }],
  };
  await seedCounts(storage, story);
  for (const [id, text] of [
    ["removed", "REMOVED"],
    [SCRATCHPAD_ID, "SCRATCHPAD"],
    ["draft", "DRAFT PRIVATE"],
  ] as const)
    (
      await storage.documents.save({
        id,
        title: id,
        updatedAt: 1,
        content: [{ type: "p", id: "p", children: [{ text }] }],
      })
    )._unsafeUnwrap();
  (
    await storage.documents.save({
      id: "loose",
      title: "Quiet",
      updatedAt: 1,
      content: [
        {
          type: "p",
          id: "quiet",
          children: [{ text: "Unassigned [[brackets survive" }],
        },
      ],
    })
  )._unsafeUnwrap();
  (
    await storage.documents.save({
      id: "ten",
      title: "Arrival",
      updatedAt: 1,
      content: [
        { type: "h2", id: "heading", children: [{ text: "Storm season" }] },
        { type: "blockquote", id: "quote", children: [{ text: "Hold fast." }] },
        { type: "hr", id: "rule", children: [{ text: "" }] },
        {
          type: "p",
          id: "marked",
          children: [
            { text: "The [[PRIVATE " },
            { text: "MARK", bold: true },
            { text: " " },
            {
              type: "a",
              url: "https://example.test/light",
              children: [{ text: "NOTE]] light" }],
            },
            { text: " " },
            { text: "flickered", italic: true },
            { text: "." },
          ],
        },
        {
          type: "ai_segment",
          id: "ready",
          status: "ready",
          children: [
            { type: "p", id: "ready_p", children: [{ text: "It went out." }] },
          ],
        },
        {
          type: "p",
          id: "private",
          children: [
            { text: "[[" },
            {
              type: "a",
              url: "https://example.test/PRIVATE-DESTINATION",
              children: [{ text: "PRIVATE LINK" }],
            },
            { text: "]]" },
          ],
        },
        { type: "placeholder", id: "placeholder", children: [{ text: "" }] },
      ],
    })
  )._unsafeUnwrap();
  const body = (await storage.documents.load("ten"))._unsafeUnwrap();
  const valid = validateDocument(body.content);
  if (valid.isErr()) throw Error(JSON.stringify(valid.error));
  return story;
}
const file = async (storage: StorageAdapter) =>
  manuscriptMarkdown((await readSavedWriting(storage))._unsafeUnwrap());

for (const adapter of ["memory", "IndexedDB"] as const) {
  test(`${adapter}: whole file preserves rich text, privacy, telling order and split identity runs`, async () => {
    const storage =
      adapter === "memory"
        ? createMemoryStorage()
        : (
            await openIndexedDbStorage({
              name: crypto.randomUUID(),
              factory: new TestDatabase(),
            })
          )._unsafeUnwrap();
    try {
      const story = await seed(storage);
      const backup = (await exportWorld(storage))._unsafeUnwrap();
      const result = (await file(storage))._unsafeUnwrap();
      expect(result.text).toBe(expected);
      expect(result.notices).toEqual([
        "Skipped 1 planned or empty scene.",
        "Skipped 1 book or chapter section without included scenes.",
      ]);
      expect((await exportWorld(storage))._unsafeUnwrap()).toBe(backup);
      const target = createMemoryStorage();
      (await importWorld(target, backup))._unsafeUnwrap();
      expect((await file(target))._unsafeUnwrap().text).toBe(expected);
      expect(JSON.parse((await exportWorld(target))._unsafeUnwrap())).toEqual(
        JSON.parse(backup),
      );

      (
        await saveStory(storage, {
          ...story,
          scenes: story.scenes.map((s) =>
            s.id === "four"
              ? { ...s, bookId: "second", chapterId: "last" }
              : s.id === "loose"
                ? { ...s, bookId: "first", chapterId: "lamp" }
                : s,
          ),
        })
      )._unsafeUnwrap();
      const splitExpected = expected
        .replace(
          "### Leaving the lamp",
          "# The Salt Light\n\n## The Lamp\n\n### Leaving the lamp",
        )
        .replace("## Watch change", "# The Salt Light\n\n## Watch change")
        .replace("# Quiet", "## The Lamp\n\n### Quiet");
      expect((await file(storage))._unsafeUnwrap().text).toBe(splitExpected);
      expect(splitExpected.match(/^# The Salt Light$/gm)).toHaveLength(4);
    } finally {
      storage.close();
    }
  });
}

test("blank titles use readable headings without changing the saved source", async () => {
  const storage = createMemoryStorage();
  const story = await seed(storage);
  (
    await saveStory(storage, {
      ...story,
      books: story.books.map((b) => ({ ...b, title: "   " })),
      chapters: story.chapters.map((c) => ({ ...c, title: "\t\n" })),
      scenes: story.scenes.map((s) =>
        s.id === "ten" ? { ...s, title: "\u00a0" } : s,
      ),
    })
  )._unsafeUnwrap();
  const before = (await exportWorld(storage))._unsafeUnwrap();
  expect((await file(storage))._unsafeUnwrap().text).toBe(
    expected
      .replaceAll("The Salt Light", "Untitled book")
      .replaceAll("The Lamp", "Untitled chapter")
      .replace("### Arrival", "### Untitled scene"),
  );
  expect((await exportWorld(storage))._unsafeUnwrap()).toBe(before);
  storage.close();
});

test("missing/conflicting parents flatten in place, headings escape, empty plans vanish and rules survive", async () => {
  const storage = createMemoryStorage();
  const story = await seed(storage);
  (
    await saveStory(storage, {
      ...story,
      books: story.books.map((b) => ({ ...b, title: "*Salt* [Light]\n#" })),
      scenes: story.scenes.map((s) =>
        s.id === "direct"
          ? { ...s, chapterId: "missing" }
          : s.id === "four"
            ? { ...s, bookId: "second" }
            : s,
      ),
    })
  )._unsafeUnwrap();
  const result = (await file(storage))._unsafeUnwrap();
  const expectedConflict = expected
    .replaceAll("The Salt Light", "\\*Salt\\* \\[Light\\] \\#")
    .replace("### Leaving the lamp", "# Leaving the lamp")
    .replace("## Watch change", "# Watch change");
  expect(result.text).toBe(expectedConflict);
  expect(result.notices).toHaveLength(4);
  (
    await saveStory(storage, {
      ...story,
      scenes: story.scenes.filter((s) => s.id === "plan"),
    })
  )._unsafeUnwrap();
  expect((await file(storage))._unsafeUnwrapErr().join(" ")).toContain(
    "no written manuscript",
  );
  const plan = story.scenes.find((s) => s.id === "plan");
  if (!plan) throw Error("fixture");
  (
    await saveStory(storage, {
      ...story,
      scenes: [{ ...plan, documentId: "rule" }],
    })
  )._unsafeUnwrap();
  (
    await storage.documents.save({
      id: "rule",
      title: "",
      updatedAt: 1,
      content: [{ type: "hr", id: "divider", children: [{ text: "" }] }],
    })
  )._unsafeUnwrap();
  expect((await file(storage))._unsafeUnwrap().text).toBe(
    "# The Salt Light\n\n## The Lamp\n\n### Arrival\n\n---\n",
  );
});

test("the whole manuscript survives versions and a backup with history, and download leaves both and exact notes alone", async () => {
  const storage = (
    await openIndexedDbStorage({
      name: crypto.randomUUID(),
      factory: new TestDatabase(),
    })
  )._unsafeUnwrap();
  const versions = versionsOf(storage);
  await seed(storage);
  const written = await versions.now();
  const id = await versions.start("As it was", written);
  const four = (await storage.documents.load("four"))._unsafeUnwrap();
  (await storage.documents.save({ ...four, content: [] }))._unsafeUnwrap();
  await versions.open(id);
  const copy = await fromBackup(storage);
  for (const world of [storage, copy]) {
    const held = async () => [
      (await exportWorld(world, { history: true }))._unsafeUnwrap(),
      (await world.versions.list())._unsafeUnwrap(),
    ];
    const before = await held();
    expect((await file(world))._unsafeUnwrap().text).toBe(expected);
    expect(await held()).toEqual(before);
    expect(before[0]).toContain("PRIVATE");
    // Main went on without that scene's words, and still does.
    await versionsOf(world).open("main");
    expect((await file(world))._unsafeUnwrap().text).not.toBe(expected);
    world.close();
  }
});

test("safe filenames retain current Unicode names and bound bytes without splitting characters", () => {
  expect(manuscriptFileName('Salt / Light: "Storm"?')).toBe(
    "Salt - Light- -Storm.md",
  );
  expect(manuscriptFileName("../CON")).toBe("_CON.md");
  expect(manuscriptFileName(null)).toBe("Untitled world.md");
  const long = manuscriptFileName("🌊".repeat(200));
  expect(new TextEncoder().encode(long).length).toBeLessThan(255);
  expect(long).not.toContain("\uFFFD");
});
