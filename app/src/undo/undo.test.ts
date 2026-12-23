import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync } from "neverthrow";
import { beatsAnnotationId, branchesAnnotationId } from "~/app/passages-model";
import type { ChangeOrigin } from "~/storage/change-log";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import { recordedAs } from "~/storage/origin";
import type {
  AnnotationRecord,
  JsonValue,
  StorageAdapter,
  StoredDocument,
} from "~/storage/types";
import type { StoryCommand } from "~/story/commands";
import {
  addSceneWithDocument,
  executeStoryCommand,
  loadStory,
} from "~/story/store";
import type { Story } from "~/story/story";
import { runTreeCommand } from "~/trees/store";
import {
  canPutBack,
  loadStayed,
  putBack,
  type UndoError,
  type Undone,
  undoChange,
  undoState,
} from "./undo";

const RUN: ChangeOrigin = { who: "agent", change: "run" };
const WRITER: ChangeOrigin = { who: "writer" };

const p = (id: string, text: string) => ({
  type: "p",
  id,
  children: [{ text }],
});
const segment = (id: string, ...children: JsonValue[]) => ({
  type: "ai_segment",
  id,
  status: "ready",
  children,
});
const doc = (id: string, ...content: JsonValue[]): StoredDocument => ({
  id,
  title: id,
  content,
  updatedAt: 1,
});

/** `a:One b:Two seg[c:Three]`. */
const shown = (content: JsonValue): string =>
  (content as { id: string; type: string; children: JsonValue[] }[])
    .map((block) =>
      block.type === "ai_segment"
        ? `${block.id}[${shown(block.children)}]`
        : `${block.id}:${(block.children as { text: string }[]).map((c) => c.text).join("")}`,
    )
    .join(" ");

describe.each([
  ["memory", async () => createMemoryStorage()],
  [
    "IndexedDB",
    async () =>
      (
        await openIndexedDbStorage({ name: "undo", factory: new IDBFactory() })
      )._unsafeUnwrap(),
  ],
] as const)("undoing a change in %s", (_, open) => {
  const world = async () => {
    const storage = await open();
    const write = async (record: StoredDocument, origin = WRITER) =>
      (await storage.documents.save(record, origin))._unsafeUnwrap();
    return {
      storage,
      write,
      read: async (id = "d") =>
        shown((await storage.documents.load(id))._unsafeUnwrap().content),
      undo: async (change = "run"): Promise<Undone> =>
        (await undoChange(storage, change))._unsafeUnwrap(),
      command: async (command: StoryCommand, origin = WRITER) =>
        (
          await executeStoryCommand(recordedAs(storage, origin), command)
        )._unsafeUnwrap(),
      story: async (): Promise<Story> =>
        (await loadStory(storage))._unsafeUnwrap(),
      annotate: async (record: AnnotationRecord, origin = WRITER) =>
        (await storage.annotations.save(record, origin))._unsafeUnwrap(),
    };
  };
  const stays = ({ stayed }: Undone) =>
    stayed.map(
      ({ collection, key, part, reason }) =>
        `${collection}/${key} ${part ?? "whole"}: ${reason}`,
    );

  test("keeps later edits to other paragraphs", async () => {
    const { write, read, undo } = await world();
    await write(doc("d", p("a", "One"), p("b", "Two")));
    await write(doc("d", p("a", "Agent"), p("b", "Two")), RUN);
    await write(doc("d", p("a", "Agent"), p("b", "Mine"), p("c", "New")));
    const undone = await undo();
    expect(undone).toMatchObject({ outcome: "undone", stayed: [] });
    expect(await read()).toBe("a:One b:Mine c:New");
  });

  test("keeps a later edit to the same paragraph and gives its older text", async () => {
    const { storage, write, read, undo } = await world();
    await write(doc("d", p("a", "One"), p("b", "Two")));
    await write(doc("d", p("a", "Agent"), p("b", "Agent too")), RUN);
    await write(doc("d", p("a", "Agent and me"), p("b", "Agent too")));
    const undone = await undo();
    expect(await read()).toBe("a:Agent and me b:Two");
    expect(undone.stayed).toEqual([
      {
        collection: "documents",
        key: "d",
        part: "block:a",
        reason: "changed",
        older: p("a", "One"),
      },
    ]);
    // It is stored with the undo, for the line that says so after a reload.
    expect(
      (await loadStayed(storage, undone.change as string))._unsafeUnwrap(),
    ).toEqual(undone.stayed);
  });

  test("puts a removed paragraph back beside the neighbours it has left", async () => {
    const { write, read, undo } = await world();
    const [a, b, c, d] = ["a", "b", "c", "d"].map((id) => p(id, id));
    const all = [a, b, c, d] as JsonValue[];
    await write(doc("d", ...all));
    await write(doc("d", a as JsonValue, b as JsonValue, d as JsonValue), RUN);
    // `b` moves to the end, `a` goes, and something new comes.
    await write(doc("d", p("n", "n"), d as JsonValue, b as JsonValue));
    await undo();
    expect(await read()).toBe("n:n d:d b:b c:c");
  });

  test("puts it before what followed when nothing before it is left", async () => {
    const { write, read, undo } = await world();
    await write(doc("d", p("a", "a"), p("b", "b"), p("c", "c")));
    await write(doc("d", p("a", "a"), p("c", "c")), RUN);
    await write(doc("d", p("n", "n"), p("c", "c")));
    await undo();
    expect(await read()).toBe("n:n b:b c:c");
  });

  test("takes out what it added, unless that was edited", async () => {
    const { write, read, undo } = await world();
    await write(doc("d", p("a", "a")));
    await write(doc("d", p("x", "x"), p("a", "a"), p("y", "y")), RUN);
    await write(doc("d", p("x", "x"), p("a", "a"), p("y", "mine")));
    const undone = await undo();
    expect(await read()).toBe("a:a y:mine");
    expect(undone.stayed).toMatchObject([{ part: "block:y", older: null }]);
  });

  test("puts moved paragraphs back unless they were moved again", async () => {
    const { write, read, undo } = await world();
    const [a, b, c] = ["a", "b", "c"].map((id) => p(id, id)) as JsonValue[];
    await write(doc("d", a as JsonValue, b as JsonValue, c as JsonValue));
    await write(doc("d", c as JsonValue, a as JsonValue, b as JsonValue), RUN);
    await write(
      doc("d", c as JsonValue, p("n", "n"), a as JsonValue, b as JsonValue),
    );
    await undo();
    expect(await read()).toBe("a:a n:n b:b c:c");

    const again = { who: "agent", change: "again" } as const;
    await write(
      doc("d", c as JsonValue, a as JsonValue, b as JsonValue),
      again,
    );
    await write(doc("d", b as JsonValue, c as JsonValue, a as JsonValue));
    expect(stays(await undo("again"))).toContain("documents/d order: changed");
  });

  test("never empties a document", async () => {
    const { storage, write, undo } = await world();
    await write(doc("d", p("a", "a")));
    await write(doc("d", p("a", "a"), p("x", "x")), RUN);
    await write(doc("d", p("x", "x")));
    await undo();
    const { content } = (await storage.documents.load("d"))._unsafeUnwrap();
    expect(content).toMatchObject([{ type: "p", children: [{ text: "" }] }]);
  });

  test("undoes accepting AI text, with what was written in it since", async () => {
    const { write, read, undo } = await world();
    await write(
      doc(
        "d",
        p("a", "a"),
        segment("s", p("x", "x"), p("y", "y")),
        p("b", "b"),
      ),
    );
    await write(
      doc("d", p("a", "a"), p("x", "x"), p("y", "y"), p("b", "b")),
      RUN,
    );
    await write(
      doc("d", p("a", "a"), p("x", "mine"), p("y", "y"), p("b", "b")),
    );
    await undo();
    expect(await read()).toBe("a:a s[x:mine y:y] b:b");
  });

  test("keeps the segment around a generated paragraph edited since", async () => {
    const { write, read, undo } = await world();
    await write(doc("d", p("a", "a")));
    await write(
      doc("d", p("a", "a"), segment("s", p("x", "x"), p("y", "y"))),
      RUN,
    );
    await write(
      doc("d", p("a", "a"), segment("s", p("x", "mine"), p("y", "y"))),
    );
    await undo();
    expect(await read()).toBe("a:a s[x:mine]");
  });

  test("steps back over an edit made in the middle of the change", async () => {
    const { write, read, undo } = await world();
    await write(doc("d", p("a", "1"), p("b", "1")));
    await write(doc("d", p("a", "agent"), p("b", "agent")), RUN);
    await write(doc("d", p("a", "mine"), p("b", "agent")));
    await write(doc("d", p("a", "agent 2"), p("b", "agent 2")), RUN);
    const undone = await undo();
    expect(await read()).toBe("a:mine b:1");
    expect(undone.stayed).toMatchObject([
      { part: "block:a", older: p("a", "1") },
    ]);
  });

  test("is one change that can itself be undone, and works once", async () => {
    const { storage, write, read, undo } = await world();
    await write(doc("d", p("a", "One")));
    await write(doc("d", p("a", "Agent"), p("b", "More")), RUN);
    const first = await undo();
    const entries = (
      await storage.history.entries(first.change as string)
    )._unsafeUnwrap();
    expect(entries).toHaveLength(1);
    const { changes } = (await storage.history.changes())._unsafeUnwrap();
    expect(changes[0]).toMatchObject({
      who: "writer",
      label: "undoChange",
      why: { undoes: "run" },
    });

    const log = (await storage.history.log())._unsafeUnwrap().length;
    expect(await undo()).toMatchObject({
      outcome: "already",
      change: first.change,
    });
    expect((await storage.history.log())._unsafeUnwrap()).toHaveLength(log);

    await undo(first.change as string);
    expect(await read()).toBe("a:Agent b:More");
    expect((await undoState(storage, "run"))._unsafeUnwrap()).toMatchObject({
      undone: false,
      times: 1,
    });
    expect((await undo()).outcome).toBe("undone");
    expect(await read()).toBe("a:One");
    expect((await undoState(storage, "run"))._unsafeUnwrap().undone).toBe(true);
  });

  test("writes nothing when every part has changed since", async () => {
    const { storage, write, undo } = await world();
    await write(doc("d", p("a", "One")));
    await write(doc("d", p("a", "Agent")), RUN);
    await write(doc("d", p("a", "Mine")));
    const log = (await storage.history.log())._unsafeUnwrap().length;
    expect(await undo()).toMatchObject({
      outcome: "nothing",
      change: null,
      stayed: [{ reason: "changed" }],
    });
    expect((await storage.history.log())._unsafeUnwrap()).toHaveLength(log);
  });

  test("undoes a run across articles, scenes and prose in one entry", async () => {
    const { storage, command, write, story, undo, read } = await world();
    await command({
      type: "addActor",
      id: "mara",
      name: "Mara",
      kind: "person",
      notes: "",
    });
    await command({ type: "addScene", id: "s", title: "Old", summary: "" });
    await write(doc("d", p("a", "One")));
    const before = await story();
    await command({ type: "updateActor", id: "mara", name: "Marah" }, RUN);
    await command({ type: "updateScene", id: "s", title: "New" }, RUN);
    await command(
      { type: "addFact", id: "f", text: "It rains", about: [] },
      RUN,
    );
    await write(doc("d", p("a", "Two")), RUN);
    const undone = await undo();
    expect(undone.stayed).toEqual([]);
    const after = await story();
    expect(after.actors[0]?.name).toBe("Mara");
    expect(after.scenes[0]?.title).toBe("Old");
    expect(after.facts).toEqual(before.facts);
    expect(await read()).toBe("a:One");
    expect(
      (
        await storage.history.entries(undone.change as string)
      )._unsafeUnwrap()[0]?.records.length,
    ).toBeGreaterThanOrEqual(4);
  });

  test("keeps a later edit to one field and takes back the others", async () => {
    const { command, story, undo } = await world();
    await command({
      type: "addActor",
      id: "mara",
      name: "Mara",
      kind: "person",
      notes: "Old",
    });
    await command(
      { type: "updateActor", id: "mara", name: "Marah", notes: "Agent" },
      RUN,
    );
    await command({ type: "updateActor", id: "mara", notes: "Mine" });
    const undone = await undo();
    expect((await story()).actors[0]).toMatchObject({
      name: "Mara",
      notes: "Mine",
    });
    expect(undone.stayed).toEqual([
      {
        collection: "storyRecords",
        key: "actor/mara",
        part: "data:notes",
        reason: "changed",
        older: "Old",
      },
    ]);
  });

  test("brings back what it deleted", async () => {
    const { command, story, undo } = await world();
    await command({ type: "addFact", id: "f", text: "It rains", about: [] });
    await command({ type: "removeFact", id: "f" }, RUN);
    await undo();
    expect((await story()).facts).toMatchObject([
      { id: "f", text: "It rains" },
    ]);
  });

  test("keeps a record it made that later work refers to", async () => {
    const { command, story, undo } = await world();
    const actor = (id: string) =>
      ({ type: "addActor", id, name: id, kind: "person", notes: "" }) as const;
    await command(actor("mara"), RUN);
    await command(actor("osk"), RUN);
    await command({
      type: "addFact",
      id: "f",
      text: "Mara can't swim",
      about: [{ kind: "actor", id: "mara" }],
    });
    const undone = await undo();
    expect((await story()).actors.map(({ id }) => id)).toEqual(["mara"]);
    expect(stays(undone)).toEqual(["storyRecords/actor/mara whole: needed"]);
  });

  test("doesn't bring back a link to something that is gone", async () => {
    const { command, story, undo } = await world();
    await command({ type: "addEvent", id: "e", label: "Storm", summary: "" });
    await command({
      type: "addDrive",
      id: "d",
      actorId: null,
      want: "Leave",
      stakes: "",
      method: "",
    });
    await command({ type: "setDriveOrigins", id: "d", origins: ["e"] });
    await command({ type: "setDriveOrigins", id: "d", origins: [] }, RUN);
    await command({ type: "removeEvent", id: "e" });
    const undone = await undo();
    expect(stays(undone)).toEqual([
      "storyRecords/drive/d data:origins: missing",
    ]);
    expect((await story()).drives[0]?.origins).toEqual([]);
  });

  test("keeps scenes added since when it takes its own away", async () => {
    const { storage, command, story, undo } = await world();
    const add = (id: string, origin: ChangeOrigin) =>
      addSceneWithDocument(
        recordedAs(storage, origin),
        doc(id, p(`${id}1`, id)),
      );
    await command({ type: "setPremise", premise: "Salt" });
    (await add("s1", WRITER))._unsafeUnwrap();
    (await add("s2", RUN))._unsafeUnwrap();
    (await add("s3", WRITER))._unsafeUnwrap();
    await undo();
    expect((await story()).scenes.map(({ id }) => id)).toEqual(["s1", "s3"]);
    expect((await storage.documents.load("s2"))._unsafeUnwrapErr().kind).toBe(
      "not_found",
    );
  });

  test("keeps the scene of prose written in since", async () => {
    const { storage, command, story, undo, write } = await world();
    await command({ type: "setPremise", premise: "Salt" });
    (
      await addSceneWithDocument(recordedAs(storage, RUN), doc("s", p("a", "")))
    )._unsafeUnwrap();
    await write(doc("s", p("a", "Mine")));
    const undone = await undo();
    expect((await story()).scenes.map(({ id }) => id)).toEqual(["s"]);
    expect(stays(undone).sort()).toEqual([
      "documents/s whole: changed",
      "storyRecords/scene/s whole: needed",
    ]);
  });

  test("leaves writing in Trash alone, and undoes putting it there", async () => {
    const { storage, command, story, undo, write, read } = await world();
    (
      await addSceneWithDocument(storage, doc("s", p("a", "One")))
    )._unsafeUnwrap();
    await write(doc("s", p("a", "Agent")), RUN);
    const bin = { who: "agent", change: "bin" } as const;
    await command({ type: "removeScene", id: "s" }, bin);
    expect(await undo()).toMatchObject({
      outcome: "nothing",
      stayed: [{ reason: "trashed", older: p("a", "One") }],
    });
    await undo("bin");
    expect((await story()).trash ?? []).toEqual([]);
    expect((await undo()).outcome).toBe("undone");
    expect(await read("s")).toBe("a:One");
  });

  test("changes nothing when the write fails part-way", async () => {
    const { storage, command, write } = await world();
    for (const id of ["1", "2", "3"]) await write(doc(id, p(`a${id}`, "One")));
    await command({ type: "addFact", id: "f", text: "Old", about: [] });
    for (const id of ["1", "2", "3"])
      await write(doc(id, p(`a${id}`, "Agent")), RUN);
    await command({ type: "updateFact", id: "f", text: "New" }, RUN);
    const before = (await storage.dump())._unsafeUnwrap();
    // The last record can't be stored, so the transaction fails in the middle.
    const broken: StorageAdapter = {
      ...storage,
      batch: (writes, origin) =>
        storage.batch(
          [
            ...writes,
            {
              kind: "saveStoryRecord",
              record: {
                id: "fact/x",
                kind: "fact",
                data: [() => 1] as unknown as JsonValue,
                updatedAt: 1,
              },
            },
          ],
          origin,
        ),
    };
    expect((await undoChange(broken, "run"))._unsafeUnwrapErr()).toMatchObject({
      kind: "failure",
    });
    expect((await storage.dump())._unsafeUnwrap()).toEqual(before);
    expect((await undoState(storage, "run"))._unsafeUnwrap().undone).toBe(
      false,
    );
  });

  test("doesn't write again when only the answer to its write was lost", async () => {
    const { storage, write, read } = await world();
    await write(doc("d", p("a", "One")));
    await write(doc("d", p("a", "Agent")), RUN);
    let lost = false;
    const lossy: StorageAdapter = {
      ...storage,
      batch: (writes, origin) =>
        storage.batch(writes, origin).andThen((infos) => {
          if (lost)
            return errAsync({
              kind: "failure" as const,
              operation: "save" as const,
              message: "again",
              cause: null,
            });
          lost = true;
          return errAsync({
            kind: "failure" as const,
            operation: "save" as const,
            message: `lost ${infos.length}`,
            cause: null,
          });
        }),
      guardedWrite: (attempt) =>
        attempt(lossy).orElse((error) =>
          error.kind === "failure" ? attempt(lossy) : errAsync(error),
        ),
    };
    expect((await undoChange(lossy, "run"))._unsafeUnwrap().outcome).toBe(
      "undone",
    );
    expect(await read()).toBe("a:One");
    expect((await undoState(storage, "run"))._unsafeUnwrap().times).toBe(1);
  });

  test("asks for every document it would write to be held", async () => {
    const { storage, write, read } = await world();
    await write(doc("d", p("a", "One")));
    await write(doc("d", p("a", "Agent")), RUN);
    const refused: UndoError = (
      await undoChange(storage, "run", { held: new Set() })
    )._unsafeUnwrapErr();
    expect(refused).toEqual({ kind: "unheld", documents: ["d"] });
    expect(await read()).toBe("a:Agent");
  });

  // ------------------------------------------------------------ Passages

  const version = (id: string, text: string) => ({
    id,
    label: id,
    isOriginal: id === "v0",
    blocks: [p("a", text)],
    source: { kind: "writer" },
    createdAt: 1,
    updatedAt: 1,
  });
  const branch = (
    active: string,
    versions: readonly JsonValue[],
    updatedAt = 1,
  ) => ({
    id: "b",
    kind: "blocks",
    scope: { kind: "blocks", blockIds: ["a"] },
    originalVersionId: "v0",
    activeVersionId: active,
    versions: [...versions],
    createdAt: 1,
    updatedAt,
  });
  const branches = (...held: JsonValue[]): AnnotationRecord => ({
    id: branchesAnnotationId("d"),
    documentId: "d",
    kind: "passage_branches",
    data: { version: 1, branches: held },
    updatedAt: 1,
  });
  const versionsNow = async (storage: StorageAdapter) => {
    const { data } = (
      await storage.annotations.load(branchesAnnotationId("d"))
    )._unsafeUnwrap();
    return (
      data as unknown as {
        branches: { activeVersionId: string; versions: { id: string }[] }[];
      }
    ).branches.map(
      (b) => `${b.activeVersionId} of ${b.versions.map((v) => v.id)}`,
    );
  };

  test("takes back one alternative and keeps those added since", async () => {
    const { storage, write, annotate, undo } = await world();
    await write(doc("d", p("a", "0")));
    await annotate(branches(branch("v0", [version("v0", "0")])));
    await annotate(
      branches(branch("v0", [version("v0", "0"), version("v1", "1")], 2)),
      RUN,
    );
    await annotate(
      branches(
        branch(
          "v0",
          [version("v0", "0"), version("v1", "1"), version("v2", "2")],
          3,
        ),
      ),
    );
    expect((await undo()).stayed).toEqual([]);
    expect(await versionsNow(storage)).toEqual(["v0 of v0,v2"]);
  });

  test("keeps a passage's choice of versions whole when one was added since", async () => {
    const { storage, write, annotate, undo } = await world();
    await write(doc("d", p("a", "0")));
    await annotate(
      branches(branch("v0", [version("v0", "0"), version("v1", "1")])),
      RUN,
    );
    await annotate(
      branches(
        branch("v0", [
          version("v0", "0"),
          version("v1", "1"),
          version("v2", "2"),
        ]),
      ),
    );
    const undone = await undo();
    expect(undone.outcome).toBe("nothing");
    expect(await versionsNow(storage)).toEqual(["v0 of v0,v1,v2"]);
  });

  const beats = (
    names: readonly string[],
    anchors: Readonly<Record<string, string | null>>,
  ): AnnotationRecord => ({
    id: beatsAnnotationId("d"),
    documentId: "d",
    kind: "passage_beats",
    data: {
      version: 1,
      beats: names.map((id) => ({
        id,
        name: id,
        summary: "",
        purpose: "",
        learns: "",
        holdsBack: "",
        createdAt: 1,
        updatedAt: 1,
      })),
      anchors,
    },
    updatedAt: 1,
  });

  test("keeps a beat that a paragraph was given since", async () => {
    const { storage, write, annotate, undo } = await world();
    await write(doc("d", p("a", "a"), p("b", "b")));
    await annotate(beats(["x", "y"], { a: "x", b: null }), RUN);
    await annotate(beats(["x", "y"], { a: "x", b: "y" }));
    await undo();
    const { data } = (
      await storage.annotations.load(beatsAnnotationId("d"))
    )._unsafeUnwrap();
    expect(data).toMatchObject({ beats: [{ id: "y" }], anchors: { b: "y" } });
  });

  test("removes an outline of beats it made, once it holds nothing", async () => {
    const { storage, write, annotate, undo } = await world();
    await write(doc("d", p("a", "a")));
    await annotate(beats(["x"], { a: "x" }), RUN);
    await undo();
    expect((await storage.annotations.list())._unsafeUnwrap()).toEqual([]);
  });

  // ------------------------------------------------------------ Trees

  test("keeps a story tree's piece that another continues", async () => {
    const { storage, undo } = await world();
    const as = (origin: ChangeOrigin) => recordedAs(storage, origin);
    const add = (node: string, parent: string | null, origin: ChangeOrigin) =>
      runTreeCommand(as(origin), {
        type: "addNode",
        tree: "t",
        node,
        parent,
        direction: "",
        text: node,
      });
    (
      await runTreeCommand(as(WRITER), {
        type: "createTree",
        tree: "t",
        title: "T",
      })
    )._unsafeUnwrap();
    (await add("one", null, RUN))._unsafeUnwrap();
    (await add("two", null, RUN))._unsafeUnwrap();
    (await add("three", "one", WRITER))._unsafeUnwrap();
    const undone = await undo();
    expect(stays(undone)).toEqual(["treeRecords/t/node/one whole: needed"]);
    expect(
      (await storage.treeRecords.list())._unsafeUnwrap().map(({ id }) => id),
    ).toEqual(["t/node/one", "t/node/three", "t/tree"]);
  });

  test("a rename the tree page already took back has nothing left to undo", async () => {
    const { storage, undo } = await world();
    const rename = async (title: string, expected: string, change: string) =>
      (
        await runTreeCommand(recordedAs(storage, { ...WRITER, change }), {
          type: "renameTree",
          tree: "t",
          title,
          expected,
        })
      )._unsafeUnwrap();
    const title = async () => {
      const row = (await storage.treeRecords.load("t/tree"))._unsafeUnwrap();
      return (row.data as { title: string }).title;
    };
    (
      await runTreeCommand(recordedAs(storage, WRITER), {
        type: "createTree",
        tree: "t",
        title: "One",
      })
    )._unsafeUnwrap();
    await rename("Two", "One", "rename");
    // The page's own Undo is another rename, which names no change it undoes.
    await rename("One", "Two", "page-undo");
    expect((await undo("rename")).outcome).toBe("nothing");
    expect(await title()).toBe("One");
    // Undoing that one brings the rename back.
    expect((await undo("page-undo")).outcome).toBe("undone");
    expect(await title()).toBe("Two");
  });

  // ------------------------------------------------------------ Putting back

  test("puts an older text back over a newer one, as its own change", async () => {
    const { storage, write, read, undo } = await world();
    await write(doc("d", p("a", "One"), p("b", "Two"), p("c", "c")));
    await write(doc("d", p("a", "Agent"), p("b", "Agent"), p("c", "c")), RUN);
    await write(doc("d", p("a", "Mine"), p("c", "c")));
    const { stayed } = await undo();
    expect(stays({ stayed } as Undone)).toEqual([
      "documents/d block:a: changed",
      "documents/d block:b: removed",
    ]);
    const current = (await storage.documents.load("d"))._unsafeUnwrap();
    for (const stay of stayed) {
      expect(canPutBack(stay, current)).toBe(true);
      const put = (await putBack(storage, "run", stay))._unsafeUnwrap();
      expect(put.outcome).toBe("undone");
    }
    expect(await read()).toBe("a:One b:Two c:c");
  });
});
