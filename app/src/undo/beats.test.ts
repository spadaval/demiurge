/** Undo and History of a scene's beats, before and after they are records. */
import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import type { ChangeOrigin } from "~/storage/change-log";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import { recordedAs } from "~/storage/origin";
import type { JsonValue, StorageAdapter } from "~/storage/types";
import {
  beatsAnnotationId,
  loadBeats,
  type OutlineBeat,
  PASSAGE_BEATS_KIND,
} from "~/story/beats-migration";
import {
  addSceneWithDocument,
  executeStoryCommand,
  loadStory,
  saveActiveDocumentWrites,
} from "~/story/store";
import { beatsOfScene } from "~/story/story";
import { versionsOf } from "~/test/versions";
import { describeChange, type Names } from "./describe";
import { mergeVersion } from "./merge";
import { restoreMoment, type Undone, undoChange } from "./undo";

const p = (id: string, text = id) => ({ type: "p", id, children: [{ text }] });
const beat = (id: string, more: Partial<OutlineBeat> = {}) => ({
  id,
  name: id,
  summary: `About ${id}`,
  purpose: "",
  learns: `${id} is learned`,
  holdsBack: "",
  createdAt: 1,
  updatedAt: 1,
  ...more,
});
type Anchors = Readonly<Record<string, string | null>>;

describe.each([
  ["memory", async () => createMemoryStorage()],
  [
    "IndexedDB",
    async () =>
      (
        await openIndexedDbStorage({ name: "beats", factory: new IDBFactory() })
      )._unsafeUnwrap(),
  ],
] as const)("beats in %s", (where, open) => {
  const world = async () => {
    const storage: StorageAdapter = await open();
    let at = 10;
    const as = (change: string): StorageAdapter =>
      recordedAs(storage, { who: "writer", change } satisfies ChangeOrigin);
    const document = (id: string, ...content: JsonValue[]) => ({
      id,
      title: id,
      content,
      updatedAt: ++at,
    });
    const annotation = (
      id: string,
      beats: readonly OutlineBeat[],
      anchors: Anchors,
    ) => ({
      id: beatsAnnotationId(id),
      documentId: id,
      kind: PASSAGE_BEATS_KIND,
      data: { version: 1, beats, anchors } as unknown as JsonValue,
      updatedAt: ++at,
    });
    const load = async (scene = "s") => {
      const story = (await loadBeats(storage, loadStory))._unsafeUnwrap();
      return beatsOfScene(story, scene);
    };
    return {
      storage,
      as,
      scene: async (id: string, ...blocks: readonly string[]) =>
        (
          await addSceneWithDocument(
            as(`scene-${id}`),
            document(id, ...blocks.map((b) => p(b))),
          )
        )._unsafeUnwrap(),
      /** Beats as a build from before they were records saved them. */
      old: async (
        change: string,
        beats: readonly OutlineBeat[],
        anchors: Anchors,
        id = "s",
      ) =>
        (
          await as(change).annotations.save(annotation(id, beats, anchors))
        )._unsafeUnwrap(),
      /** The same change in an open editor of this one. */
      edit: async (
        change: string,
        base: readonly OutlineBeat[],
        outline: readonly OutlineBeat[],
        anchors: Anchors,
        blocks: readonly string[] = ["a", "b", "c"],
        id = "s",
      ) =>
        (
          await saveActiveDocumentWrites(
            as(change),
            id,
            [
              {
                kind: "saveDocument",
                record: document(id, ...blocks.map((b) => p(b))),
              },
              { kind: "saveAnnotation", record: annotation(id, [], anchors) },
            ],
            { base, outline },
          )
        )._unsafeUnwrap(),
      undo: async (change: string): Promise<Undone> =>
        (await undoChange(storage, change))._unsafeUnwrap(),
      load,
      names: async (scene?: string) => (await load(scene)).map((b) => b.name),
      /** The beats still in the annotation, and which paragraphs are on which. */
      kept: async (id = "s") => {
        const { data } = (
          await storage.annotations.load(beatsAnnotationId(id))
        )._unsafeUnwrap();
        return data as unknown as { beats: unknown[]; anchors: Anchors };
      },
      rows: async () =>
        (await storage.storyRecords.listOfKind("beat"))._unsafeUnwrap(),
      shown: async (change: string) => {
        const names: Names = {
          rows: new Map(
            (await storage.storyRecords.list())
              ._unsafeUnwrap()
              .map((row) => [row.id, row]),
          ),
          documents: new Map(),
        };
        const entries = (await storage.history.entries(change))._unsafeUnwrap();
        return describeChange(
          entries,
          names,
          new Map([[beatsAnnotationId("s"), "s"]]),
        );
      },
      blocks: async (id = "s") => {
        const { content } = (await storage.documents.load(id))._unsafeUnwrap();
        return (content as { id: string }[]).map((block) => block.id);
      },
    };
  };

  const [x, y, z] = [beat("x"), beat("y"), beat("z")] as const;
  const on = { a: "x", b: "y", c: null };

  test("undoing the change that moved the beats takes back only the edit", async () => {
    const w = await world();
    await w.scene("s", "a", "b", "c");
    await w.old("old", [x, y], on);
    const y2 = { ...y, name: "Y, renamed", updatedAt: 5 };
    await w.edit("rename", [x, y], [x, y2], on);
    expect(await w.names()).toEqual(["x", "Y, renamed"]);
    expect((await w.kept()).beats).toEqual([]);
    const undone = await w.undo("rename");
    expect(undone).toMatchObject({ outcome: "undone", stayed: [] });
    expect(await w.names()).toEqual(["x", "y"]);
    expect(await w.load()).toMatchObject([
      { summary: "About x", learns: "x is learned" },
      { summary: "About y", learns: "y is learned" },
    ]);
    // They stay records: nothing is put back in the annotation.
    expect(await w.kept()).toMatchObject({ beats: [], anchors: on });
    expect(await w.rows()).toHaveLength(2);
    await w.undo(undone.change as string);
    expect(await w.names()).toEqual(["x", "Y, renamed"]);
  });

  test("one Undo and one Redo take a deleted beat's record, place and paragraphs", async () => {
    const w = await world();
    await w.scene("s", "a", "b", "c");
    await w.old("old", [x, y, z], on);
    await w.edit("name", [x, y, z], [x, y, { ...z, name: "Z" }], on);
    const all = [x, y, { ...z, name: "Z" }];
    await w.edit("delete", all, [x, { ...z, name: "Z" }], { ...on, b: null });
    expect(await w.names()).toEqual(["x", "Z"]);
    const undone = await w.undo("delete");
    expect(undone.stayed).toEqual([]);
    expect(await w.names()).toEqual(["x", "y", "Z"]);
    expect((await w.kept()).anchors).toEqual(on);
    await w.undo(undone.change as string);
    expect(await w.names()).toEqual(["x", "Z"]);
    expect((await w.kept()).anchors).toEqual({ ...on, b: null });
  });

  test("one Undo takes back a new order of beats and of their paragraphs", async () => {
    const w = await world();
    await w.scene("s", "a", "b", "c");
    await w.old("old", [x, y], on);
    await w.edit("reorder", [x, y], [y, x], on, ["b", "a", "c"]);
    expect(await w.names()).toEqual(["y", "x"]);
    const undone = await w.undo("reorder");
    expect(await w.names()).toEqual(["x", "y"]);
    expect(await w.blocks()).toEqual(["a", "b", "c"]);
    await w.undo(undone.change as string);
    expect(await w.names()).toEqual(["y", "x"]);
    expect(await w.blocks()).toEqual(["b", "a", "c"]);
  });

  test("undoes changes from before the move on the records", async () => {
    const w = await world();
    await w.scene("s", "a", "b", "c");
    await w.old("made", [x, y], on);
    await w.old("deleted", [x], { ...on, b: null });
    await w.old("renamed", [{ ...x, name: "X" }], { ...on, b: null });
    await w.old("added", [{ ...x, name: "X" }, z], { ...on, b: null });
    await w.old("moved", [z, { ...x, name: "X" }], { ...on, b: null });
    // Moving them is part of a change to one of them.
    const now = [z, { ...x, name: "X" }];
    const z2 = { ...z, purpose: "To end it" };
    await w.edit("purpose", now, [z2, now[1] as OutlineBeat], {
      ...on,
      b: null,
    });
    await w.undo("moved");
    expect(await w.names()).toEqual(["X", "z"]);
    await w.undo("renamed");
    expect(await w.names()).toEqual(["x", "z"]);
    await w.undo("deleted");
    expect(await w.names()).toEqual(["x", "y", "z"]);
    expect((await w.kept()).anchors).toEqual(on);
    // It says more since, so it stays, and Undo says so.
    const { stayed } = await w.undo("added");
    expect(stayed).toMatchObject([{ key: "beat/s/z", reason: "changed" }]);
    expect(await w.names()).toEqual(["x", "y", "z"]);
    await w.undo("purpose");
    expect((await w.load())[2]?.purpose).toBe("");
    expect((await w.kept()).beats).toEqual([]);
  });

  test("leaves the annotation as it is when nobody has moved its beats", async () => {
    const w = await world();
    await w.scene("s", "a", "b", "c");
    await w.old("made", [x, y], on);
    await w.old("renamed", [{ ...x, name: "X" }, y], on);
    await w.undo("renamed");
    expect(await w.names()).toEqual(["x", "y"]);
    expect(await w.rows()).toEqual([]);
  });

  test("a beat deleted since doesn't come back with an older change", async () => {
    const w = await world();
    await w.scene("s", "a", "b", "c");
    await w.old("old", [x, y], on);
    await w.edit("rename", [x, y], [x, { ...y, name: "Y" }], on);
    const now = [x, { ...y, name: "Y" }];
    await w.edit("delete", now, [x], { ...on, b: null });
    await w.edit("last", [x], [], { a: null, b: null, c: null });
    await w.undo("rename");
    expect(await w.names()).toEqual([]);
    expect((await w.kept()).beats).toEqual([]);
  });

  test("keeps a beat it made that a paragraph was put on since", async () => {
    const w = await world();
    await w.scene("s", "a", "b", "c");
    await w.edit("make", [], [x, y], { a: "x", b: null, c: null });
    await w.edit("anchor", [x, y], [x, y], { a: "x", b: "y", c: null });
    const { stayed } = await w.undo("make");
    expect(await w.names()).toEqual(["y"]);
    expect((await w.kept()).anchors).toEqual({ b: "y" });
    expect(stayed).toMatchObject([
      { part: "anchor:b", reason: "changed" },
      { key: "beat/s/y", reason: "needed" },
    ]);
  });

  test("a scene can be unmade once its beats are gone", async () => {
    const w = await world();
    await w.scene("s", "a", "b", "c");
    await w.edit("make", [], [x], { a: "x", b: null, c: null });
    await w.edit("delete", [x], [], { a: null, b: null, c: null });
    expect(await w.undo("scene-s")).toMatchObject({ outcome: "undone" });
    expect((await w.storage.documents.list())._unsafeUnwrap()).toEqual([]);
    expect((await w.storage.annotations.list())._unsafeUnwrap()).toEqual([]);
  });

  test("a paragraph that comes back is on its beat, while that is there", async () => {
    const w = await world();
    await w.scene("s", "a", "b", "c");
    await w.scene("t", "k");
    // Another scene's beat with the ID of one that goes is no beat of this.
    await w.edit("other", [], [y], { k: "y" }, ["k"], "t");
    await w.old("old", [x, y], on);
    const [entry] = (await w.storage.history.entries("old"))._unsafeUnwrap();
    if (!entry) throw new Error("no entry");
    await w.edit("cut", [x, y], [x], { a: null, b: null, c: null }, ["c"]);
    (await restoreMoment(w.storage, { document: "s", entry }))._unsafeUnwrap();
    expect(await w.blocks()).toEqual(["a", "b", "c"]);
    expect((await w.kept()).anchors).toEqual({ a: "x", b: null, c: null });
    expect(await w.names()).toEqual(["x"]);
    expect(await w.names("t")).toEqual(["y"]);
  });

  test("a paragraph that comes back is on its beat after no paragraph was on any", async () => {
    const w = await world();
    await w.scene("s", "a", "b");
    await w.edit("add", [], [x], { a: "x", b: null }, ["a", "b"]);
    const [entry] = (await w.storage.history.entries("add"))._unsafeUnwrap();
    if (!entry) throw new Error("no entry");
    await w.edit("cut", [x], [x], { a: null, b: null }, ["b"]);
    // The record of the paragraphs is gone, as when it said nothing.
    (
      await w.as("gone").annotations.delete(beatsAnnotationId("s"))
    )._unsafeUnwrap();
    const back = { document: "s", entry, block: "a" };
    (await restoreMoment(w.storage, back))._unsafeUnwrap();
    expect(await w.blocks()).toEqual(["a", "b"]);
    expect(await w.kept()).toMatchObject({ beats: [], anchors: { a: "x" } });
    expect(await w.names()).toEqual(["x"]);
  });

  test.each([
    ["paragraph", { block: "a" }],
    ["text", {}],
  ])("a %s from before the move comes back on its beat after the annotation went", async (_, part) => {
    const w = await world();
    await w.scene("s", "b");
    (
      await w.as("old").batch([
        {
          kind: "saveDocument",
          record: {
            id: "s",
            title: "s",
            content: [p("a"), p("b")],
            updatedAt: 50,
          },
        },
        {
          kind: "saveAnnotation",
          record: {
            id: beatsAnnotationId("s"),
            documentId: "s",
            kind: PASSAGE_BEATS_KIND,
            data: { version: 1, beats: [x], anchors: { a: "x", b: null } },
            updatedAt: 50,
          },
        },
      ])
    )._unsafeUnwrap();
    const [entry] = (await w.storage.history.entries("old"))._unsafeUnwrap();
    if (!entry) throw new Error("no entry");
    const anchors = { a: "x", b: null };
    const renamed = { ...x, name: "X" };
    await w.edit("move", [x], [renamed], anchors, ["a", "b"]);
    // Takes the paragraph out, and the annotation, which says nothing then.
    await w.undo("old");
    expect(await w.blocks()).toEqual(["b"]);
    const kept = await w.storage.annotations.load(beatsAnnotationId("s"));
    expect(kept._unsafeUnwrapErr().kind).toBe("not_found");
    const back = await restoreMoment(w.storage, {
      document: "s",
      entry,
      ...part,
    });
    back._unsafeUnwrap();
    expect(await w.blocks()).toEqual(["a", "b"]);
    expect(await w.kept()).toMatchObject({ beats: [], anchors: { a: "x" } });
    expect(await w.names()).toEqual(["X"]);
    expect(await w.rows()).toHaveLength(1);
  });

  test("Undo puts no paragraph back on a beat that is gone, and says so", async () => {
    const w = await world();
    await w.scene("s", "a", "b", "c");
    await w.old("old", [x, y], on);
    await w.edit("onto y", [x, y], [x, y], { ...on, a: "y", c: "x" });
    await w.edit("delete", [x, y], [y], { ...on, a: "y", c: null });
    const undone = await w.undo("onto y");
    expect((await w.kept()).anchors).toEqual({ ...on, a: "y" });
    expect(undone.stayed).toContainEqual({
      collection: "annotations",
      key: beatsAnnotationId("s"),
      part: "anchor:a",
      reason: "missing",
      older: "x",
    });
  });

  test("a world taken back to before the move has the older beats, and its Undo the newer", async () => {
    const w = await world();
    await w.scene("s", "a", "b", "c");
    await w.old("old", [x, y], on);
    const versions = versionsOf(w.storage);
    const before = await versions.now();
    await w.edit("cut", [x, y], [z, x], { a: "x", b: null, c: "z" });
    const { change } = await versions.restore(before);
    expect(await w.names()).toEqual(["x", "y"]);
    expect(await w.rows()).toEqual([]);
    expect(await w.kept()).toMatchObject({ beats: [x, y], anchors: on });
    // What was deleted before the restore is not deleted in what it brought.
    await w.edit("again", [x, y], [y, x], on);
    expect(await w.names()).toEqual(["y", "x"]);
    await w.undo("again");
    await w.undo(change as string);
    expect(await w.names()).toEqual(["z", "x"]);
    expect((await w.kept()).anchors).toEqual({ a: "x", b: null, c: "z" });
  });

  // A world in memory has one worldline.
  test.skipIf(where === "memory")(
    "worldlines that hold them in two forms merge into the records",
    async () => {
      const w = await world();
      await w.scene("s", "a", "b", "c");
      await w.old("old", [x, y], on);
      const versions = versionsOf(w.storage);
      const main = await versions.now();
      const other = await versions.start("Other", main);
      // Main moves them and deletes one, and the other still has both as before.
      await w.edit("cut", [x, y], [x, z], { a: "x", b: null, c: "z" });
      await versions.open(other);
      const x2 = { ...x, summary: "From the other", updatedAt: 9 };
      await w.old("edit", [x2, y], on);
      await versions.open(main.version);
      const { change } = (await mergeVersion(w.storage, other))._unsafeUnwrap();
      expect(await w.names()).toEqual(["x", "z"]);
      expect((await w.load())[0]?.summary).toBe("From the other");
      expect(await w.kept()).toMatchObject({
        beats: [],
        anchors: { a: "x", b: null, c: "z" },
      });
      await w.undo(change as string);
      expect((await w.load())[0]?.summary).toBe("About x");
      expect(await w.names()).toEqual(["x", "z"]);
      // And the other way, into the one that never moved them.
      await versions.open(other);
      (await mergeVersion(w.storage, main.version))._unsafeUnwrap();
      expect(await w.names()).toEqual(["x", "z"]);
      expect((await w.kept()).beats).toEqual([]);
      // Main took that text back, so it is Main's in place, and this is listed.
      expect((await w.load())[0]?.summary).toBe("About x");
      const listed = (await w.storage.annotations.list())
        ._unsafeUnwrap()
        .filter(({ kind }) => kind === "sync_conflict");
      expect(JSON.stringify(listed)).toContain("From the other");
    },
  );

  test("History says what was done to the beats, and nothing of the move", async () => {
    const w = await world();
    await w.scene("s", "a", "b", "c");
    await w.old("old", [x, y], on);
    const y2 = { ...y, name: "Y, renamed", updatedAt: 5 };
    await w.edit("rename", [x, y], [x, y2], on);
    const shown = await w.shown("rename");
    expect(shown?.records).toMatchObject([
      {
        name: "Y, renamed",
        kind: "Beat",
        did: "changed",
        opens: { kind: "scene", id: "s" },
        parts: [{ label: "Name", before: "y", after: "Y, renamed" }],
      },
    ]);
    await w.edit("reorder", [x, y2], [y2, x], on);
    expect((await w.shown("reorder"))?.records).toMatchObject([
      { kind: "Scene", parts: [{ label: "Order of beats" }] },
    ]);
    expect((await w.shown("old"))?.records).toMatchObject([
      { kind: "Beat", did: "added", name: "x" },
      { kind: "Beat", did: "added", name: "Y, renamed" },
    ]);
  });

  test("a command that removes a beat is one Undo with its paragraphs", async () => {
    const w = await world();
    await w.scene("s", "a", "b", "c");
    await w.old("old", [x, y], on);
    (
      await executeStoryCommand(w.as("remove"), {
        type: "removeBeat",
        sceneId: "s",
        id: "x",
      })
    )._unsafeUnwrap();
    expect(await w.names()).toEqual(["y"]);
    expect((await w.kept()).anchors).toEqual({ a: null, b: "y", c: null });
    await w.undo("remove");
    expect(await w.names()).toEqual(["x", "y"]);
    expect((await w.kept()).anchors).toEqual(on);
  });
});
