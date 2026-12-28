/**
 * The open editor on a scene whose beats are still with its document, and on
 * one whose beats are records: what each edit, Undo and save leaves stored.
 */
import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync } from "neverthrow";
import { runCoAuthorTool, toolTurnContent } from "~/agent/co-author-tools";
import { type LiveCall, STORED_PROSE } from "~/agent/prose-tools";
import { scriptInPlace } from "~/agent/script-in-place";
import type { HistoryEntry } from "~/storage/change-log";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import { recordedAs } from "~/storage/origin";
import type { JsonValue, StorageAdapter } from "~/storage/types";
import { loadBeats, type OutlineBeat } from "~/story/beats-migration";
import type { StoryCommand } from "~/story/commands";
import {
  addSceneWithDocument,
  executeStoryCommand,
  loadStory,
  watchBeats,
} from "~/story/store";
import { beatsOfScene } from "~/story/story";
import { undoChange } from "~/undo/undo";
import { undoInWorkspace } from "~/undo/workspace";
import { createConnectedStorage } from "~/workspace/connected-storage";
import { createStorageConnection } from "~/workspace/connection";
import { openDocumentSession } from "~/workspace/document-session";
import { createWorkspace } from "~/workspace/workspace";
import { getPassagesController } from "./passages-controller";
import { beatsAnnotationId, PASSAGE_BEATS_KIND } from "./passages-model";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const p = (id: string, text = id) => ({ type: "p", id, children: [{ text }] });
const old = (id: string): OutlineBeat => ({
  id,
  name: `Beat ${id}`,
  summary: `About ${id}`,
  purpose: `Why ${id}`,
  learns: `${id} is learned`,
  holdsBack: `${id} is held back`,
  createdAt: 3,
  updatedAt: 4,
});
const LEGACY = {
  version: 1,
  beats: [old("x"), old("y"), old("z")],
  anchors: { a: "x", b: "y", c: "z", d: null },
} as unknown as JsonValue;

const saved = async (storage: StorageAdapter) =>
  (
    await storage.annotations.load(beatsAnnotationId("s"))
  )._unsafeUnwrap() as unknown as {
    data: { beats: OutlineBeat[]; anchors: Record<string, string | null> };
  };
/** What is shown of the beats, and where they are stored. */
async function stored(storage: StorageAdapter) {
  const story = (await loadBeats(storage, loadStory))._unsafeUnwrap();
  const rows = (await storage.storyRecords.list())._unsafeUnwrap();
  const scene = rows.find(({ id }) => id === "scene/s");
  const { data } = await saved(storage);
  const beats = beatsOfScene(story, "s");
  return {
    beats: beats.map(({ sceneId: _, ...beat }) => beat),
    ids: beats.map(({ id }) => id),
    rows: rows.filter(({ kind }) => kind === "beat").map(({ id }) => id),
    order: (scene?.data as { beats?: string[] }).beats,
    legacy: data.beats,
    anchors: data.anchors,
    blocks: (
      (await storage.documents.load("s"))._unsafeUnwrap()
        .content as unknown as { id: string }[]
    ).map(({ id }) => id),
  };
}
/** Everything that is stored, with the log of what was written. */
async function all(storage: StorageAdapter) {
  const { active } = (await storage.versions.list())._unsafeUnwrap();
  return (await storage.versions.state(active))._unsafeUnwrap();
}
const entries = async (storage: StorageAdapter): Promise<HistoryEntry[]> =>
  (await storage.history.log({ limit: 10_000 }))._unsafeUnwrap();

describe.each([
  ["memory", async () => createMemoryStorage()],
  [
    "IndexedDB",
    async () =>
      (
        await openIndexedDbStorage({
          name: "scene-beats",
          factory: new IDBFactory(),
        })
      )._unsafeUnwrap(),
  ],
] as const)("a scene's beats in the open editor, in %s", (_, make) => {
  const world = async (options: { readonly article?: boolean } = {}) => {
    const storage: StorageAdapter = await make();
    const document = {
      id: "s",
      title: "s",
      content: [p("a"), p("b"), p("c"), p("d")],
      updatedAt: 1,
    };
    (
      await (options.article
        ? storage.documents.save(document)
        : addSceneWithDocument(storage, document))
    )._unsafeUnwrap();
    (
      await storage.annotations.save({
        id: beatsAnnotationId("s"),
        documentId: "s",
        kind: PASSAGE_BEATS_KIND,
        data: LEGACY,
        updatedAt: 1,
      })
    )._unsafeUnwrap();
    return storage;
  };
  const open = async (storage: StorageAdapter) => {
    const session = (
      await openDocumentSession("s", {
        connection: createStorageConnection(storage, () => okAsync(storage)),
        readOnly: false,
        now: () => 1000,
        saveDelayMs: 60_000,
        retryDelayMs: 60_000,
      })
    )._unsafeUnwrap();
    const beats = getPassagesController(session);
    await beats.ready();
    const settled = async () => {
      await tick();
      await beats.flush();
      await session.flush();
    };
    const ids = () => beats.state.get().beats.map(({ id }) => id);
    return { session, beats, settled, ids };
  };

  test("opening and closing one writes nothing", async () => {
    const storage = await world();
    const before = [await all(storage), await entries(storage)];
    const { session, settled, ids } = await open(storage);
    expect(ids()).toEqual(["x", "y", "z"]);
    await settled();
    session.dispose();
    expect([await all(storage), await entries(storage)]).toEqual(before);
  });

  test("typing and splitting a paragraph leave the beats where they are", async () => {
    const storage = await world();
    const { session, settled } = await open(storage);
    session.editor.tf.select({ path: [0, 0], offset: 1 });
    session.editor.tf.insertText("bc");
    session.editor.tf.insertBreak();
    await settled();
    const now = await stored(storage);
    expect(now).toMatchObject({ rows: [], ids: ["x", "y", "z"] });
    expect(now.order).toBeUndefined();
    expect(now.legacy).toEqual([old("x"), old("y"), old("z")]);
    expect(Object.values(now.anchors).filter((on) => on === "x")).toHaveLength(
      2,
    );
  });

  test("the first change to a beat moves all of them, whole, in its one save", async () => {
    const storage = await world();
    const { session, beats, settled, ids } = await open(storage);
    const count = (await entries(storage)).length;
    (await beats.updateBeat("y", { summary: "Changed" }))._unsafeUnwrap();
    await settled();
    const now = await stored(storage);
    expect(now).toMatchObject({
      rows: ["beat/s/x", "beat/s/y", "beat/s/z"],
      order: ["x", "y", "z"],
      legacy: [],
      anchors: { a: "x", b: "y", c: "z", d: null },
    });
    expect(now.beats).toMatchObject([
      old("x"),
      { ...old("y"), summary: "Changed", updatedAt: 1000 },
      old("z"),
    ]);
    const [entry, ...more] = (await entries(storage)).slice(count);
    expect(more).toEqual([]);
    // Each record is given its identity, as any new one is.
    const written = entry?.records.filter(
      ({ collection }) => collection !== "agentRecords",
    );
    expect(written?.map(({ key }) => key).sort()).toEqual([
      "beat/s/x",
      "beat/s/y",
      "beat/s/z",
      beatsAnnotationId("s"),
      "s",
      "scene/s",
    ]);
    session.dispose();
    const again = await open(storage);
    expect(again.ids()).toEqual(ids());
    expect(again.beats.state.get().anchors).toMatchObject({ b: "y" });
  });

  test("two beats without text swap as one step of Ctrl+Z and redo, between the typing around it", async () => {
    const storage = await world();
    const { session, beats, settled } = await open(storage);
    const { editor } = session;
    // Only x keeps its text.
    (await beats.anchorBlocks(["b", "c"], null))._unsafeUnwrap();
    const type = (text: string) =>
      editor.tf.insertText(text, { at: editor.api.end([0]) as never });
    const now = async () => {
      await settled();
      const { ids, blocks } = await stored(storage);
      return [ids.join(""), blocks.join(""), editor.api.string([0])];
    };
    type("1");
    (await beats.reorderBeats(["x", "z", "y"]))._unsafeUnwrap();
    type("2");
    expect(await now()).toEqual(["xzy", "abcd", "a12"]);
    editor.tf.undo();
    expect(await now()).toEqual(["xzy", "abcd", "a1"]);
    editor.tf.undo();
    expect(await now()).toEqual(["xyz", "abcd", "a1"]);
    editor.tf.undo();
    expect(await now()).toEqual(["xyz", "abcd", "a"]);
    for (let i = 0; i < 3; i++) editor.tf.redo();
    expect(await now()).toEqual(["xzy", "abcd", "a12"]);
    // The order as it is already is no step.
    const steps = editor.history.undos.length;
    (await beats.reorderBeats(["x", "z", "y"]))._unsafeUnwrap();
    expect(editor.history.undos).toHaveLength(steps);
  });

  test("a reorder, its Ctrl+Z and its redo are each one save of prose, order and beats", async () => {
    const storage = await world();
    const { session, beats, settled, ids } = await open(storage);
    let count = (await entries(storage)).length;
    const next = async () => {
      await settled();
      const made = (await entries(storage)).slice(count);
      count += made.length;
      const now = await stored(storage);
      return {
        entries: made.map(({ records }) =>
          [...new Set(records.map(({ collection }) => collection))]
            .filter((collection) => collection !== "agentRecords")
            .sort(),
        ),
        ids: now.ids,
        blocks: now.blocks,
        anchors: now.anchors,
      };
    };
    const anchors = { a: "x", b: "y", c: "z", d: null };
    (await beats.reorderBeats(["z", "x", "y"]))._unsafeUnwrap();
    const moved = await next();
    expect(moved).toMatchObject({ ids: ["z", "x", "y"], anchors });
    // The paragraph after the last beat goes with it.
    expect(moved.blocks).toEqual(["c", "d", "a", "b"]);
    expect(moved.entries).toEqual([
      ["annotations", "documents", "storyRecords"],
    ]);

    session.editor.tf.undo();
    const undone = await next();
    expect(undone).toMatchObject({
      ids: ["x", "y", "z"],
      blocks: ["a", "b", "c", "d"],
      anchors,
    });
    expect(undone.entries).toHaveLength(1);
    expect(undone.entries[0]).toEqual(["documents", "storyRecords"]);
    expect(ids()).toEqual(["x", "y", "z"]);

    session.editor.tf.redo();
    const redone = await next();
    expect(redone).toMatchObject({ ids: ["z", "x", "y"], anchors });
    expect(redone.blocks).toEqual(moved.blocks);
    expect(redone.entries).toHaveLength(1);
    expect((await stored(storage)).beats).toHaveLength(3);
    expect(new Set((await stored(storage)).beats.map((b) => b.learns))).toEqual(
      new Set(["x", "y", "z"].map((id) => `${id} is learned`)),
    );
    session.dispose();
    expect((await open(storage)).ids()).toEqual(["z", "x", "y"]);
  });

  test("a save that fails keeps the beats' change, and the next one has all of it", async () => {
    const storage = await world();
    let failing = false;
    const flaky: StorageAdapter = {
      ...storage,
      batch: (...input) =>
        failing
          ? errAsync({
              kind: "failure",
              operation: "save",
              message: "the disk is full",
              cause: null,
            })
          : storage.batch(...input),
      // The connection closes a failing adapter before it tries again.
      close: () => undefined,
    };
    const { session, beats, settled, ids } = await open(flaky);
    const before = await all(storage);
    failing = true;
    await beats.reorderBeats(["y", "x", "z"]);
    await session.flush();
    expect(session.hasUnsavedChanges()).toBe(true);
    expect(await all(storage)).toEqual(before);
    failing = false;
    await settled();
    expect(ids()).toEqual(["y", "x", "z"]);
    expect(await stored(storage)).toMatchObject({
      ids: ["y", "x", "z"],
      order: ["y", "x", "z"],
      legacy: [],
      anchors: { a: "x", b: "y", c: "z" },
    });
    expect(session.hasUnsavedChanges()).toBe(false);
  });

  test("a beat a command adds meanwhile stays when the editor saves", async () => {
    const storage = await world();
    const { beats, settled } = await open(storage);
    (
      await executeStoryCommand(storage, {
        type: "addBeat",
        sceneId: "s",
        id: "n",
        index: 1,
        name: "New",
        summary: "",
        purpose: "",
      })
    )._unsafeUnwrap();
    (await beats.updateBeat("z", { name: "Last" }))._unsafeUnwrap();
    (await beats.deleteBeat("y"))._unsafeUnwrap();
    await settled();
    const now = await stored(storage);
    expect(now).toMatchObject({ ids: ["x", "n", "z"], legacy: [] });
    expect(now.beats.at(-1)?.name).toBe("Last");
    expect(now.anchors).toMatchObject({ a: "x", b: null, c: "z" });
  });

  test("saving a beat leaves the paragraphs a command moved meanwhile", async () => {
    const storage = await world();
    const { session, beats, settled } = await open(storage);
    (
      await executeStoryCommand(storage, {
        type: "removeBeat",
        sceneId: "s",
        id: "y",
      })
    )._unsafeUnwrap();
    expect((await stored(storage)).anchors.b).toBeNull();
    // This editor is told nothing, and still thinks that `b` is on `y`.
    (await beats.updateBeat("x", { name: "First" }))._unsafeUnwrap();
    (await beats.anchorBlocks(["d"], "z"))._unsafeUnwrap();
    await settled();
    session.dispose();
    expect(await stored(storage)).toMatchObject({
      ids: ["x", "z"],
      anchors: { a: "x", b: null, c: "z", d: "z" },
    });
  });

  test("deleting a beat takes it out of what refers to it", async () => {
    const storage = await world();
    const run = async (command: StoryCommand) =>
      (await executeStoryCommand(storage, command))._unsafeUnwrap();
    await run({ type: "setBeat", sceneId: "s", id: "x", name: "First" });
    await run({ type: "addScene", id: "u", title: "Later", summary: "" });
    const beat = (id: string) => ({ kind: "beat", sceneId: "s", id }) as const;
    const refs = [beat("x"), beat("y")];
    await run({ type: "setSceneReliesOn", id: "u", refs });
    const { beats, settled } = await open(storage);
    (await beats.deleteBeat("y"))._unsafeUnwrap();
    await settled();
    const { scenes } = (await loadStory(storage))._unsafeUnwrap();
    expect(scenes.find(({ id }) => id === "u")?.reliesOn).toEqual([beat("x")]);
  });

  test("a command on a closed scene moves its beats and adds to them", async () => {
    const storage = await world();
    (
      await executeStoryCommand(storage, {
        type: "addBeat",
        sceneId: "s",
        id: "n",
        name: "New",
        summary: "",
        purpose: "",
      })
    )._unsafeUnwrap();
    expect(await stored(storage)).toMatchObject({
      ids: ["x", "y", "z", "n"],
      order: ["x", "y", "z", "n"],
      legacy: [],
      anchors: { a: "x", b: "y", c: "z" },
    });
    const { ids, beats } = await open(storage);
    expect(ids()).toEqual(["x", "y", "z", "n"]);
    expect(beats.state.get().beats[0]).toMatchObject(old("x"));
  });

  test("the beats of a document that is no scene's stay with it", async () => {
    const storage = await world({ article: true });
    const { session, beats, settled } = await open(storage);
    (await beats.reorderBeats(["y", "x", "z"]))._unsafeUnwrap();
    (await beats.deleteBeat("z"))._unsafeUnwrap();
    await settled();
    const { data } = await saved(storage);
    expect(data.beats.map(({ id }) => id)).toEqual(["y", "x"]);
    expect(data.anchors).toMatchObject({ a: "x", b: "y", c: null });
    const rows = (await storage.storyRecords.list())._unsafeUnwrap();
    expect(rows.filter(({ kind }) => kind === "beat")).toEqual([]);
    session.dispose();
    expect((await open(storage)).ids()).toEqual(["y", "x"]);
  });

  /** The scene open in a workspace, which commands on `storage` tell. */
  const working = async () => {
    const stable = await world();
    let failing = false;
    const broken = <T extends object>(from: T): T =>
      new Proxy(from, {
        get(target, name) {
          const value = Reflect.get(target, name);
          if (failing && name === "listOfKind")
            return () =>
              errAsync({ kind: "failure", operation: "list", cause: "test" });
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    const reading: StorageAdapter = new Proxy(stable, {
      get(target, name) {
        const value = Reflect.get(target, name);
        if (name === "storyRecords") return broken(target.storyRecords);
        // A connection closes what failed, and gets the same one again here.
        if (name === "close") return () => {};
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const connection = createStorageConnection(reading, () => okAsync(reading));
    const data = new Map<string, string>();
    const workspace = createWorkspace({
      worldId: "w",
      connection,
      tabStore: {
        getItem: (key) => data.get(key) ?? null,
        setItem: (key, value) => void data.set(key, value),
      },
      readOnly: false,
      saveDelayMs: 60_000,
    });
    const storage = createConnectedStorage(connection, false);
    watchBeats(storage, workspace.refreshBeats);
    const session = (
      await workspace.commands.openDocument("s")
    )._unsafeUnwrap();
    const beats = getPassagesController(session);
    await beats.ready();
    const run = async (command: StoryCommand) =>
      (await executeStoryCommand(storage, command))._unsafeUnwrap();
    /** Once what was told is shown. */
    const shown = async () => {
      for (let turn = 0; turn < 20; turn++) await tick();
    };
    return {
      stable,
      storage,
      workspace,
      session,
      beats,
      run,
      shown,
      ids: () => beats.state.get().beats.map(({ id }) => id),
      failReads: (fails: boolean) => {
        failing = fails;
      },
    };
  };
  const added: StoryCommand = {
    type: "addBeat",
    sceneId: "s",
    id: "n",
    index: 1,
    name: "New",
    summary: "",
    purpose: "",
  };

  test("a command's beat shows in the open editor, and its next save keeps both", async () => {
    const { stable, session, beats, run, shown, ids } = await working();
    // Typed, and not saved yet.
    session.editor.tf.insertText("!", { at: { path: [0, 0], offset: 1 } });
    await run(added);
    await run({ type: "removeBeat", sceneId: "s", id: "y" });
    await shown();
    expect(ids()).toEqual(["x", "n", "z"]);
    expect(beats.state.get().anchors).toMatchObject({ a: "x", b: null });
    (await beats.anchorBlocks(["b"], "n"))._unsafeUnwrap();
    (await beats.updateBeat("n", { summary: "Told here" }))._unsafeUnwrap();
    await beats.flush();
    const now = await stored(stable);
    expect(now).toMatchObject({
      ids: ["x", "n", "z"],
      anchors: { a: "x", b: "n", c: "z" },
    });
    expect(now.beats[1]).toMatchObject({ name: "New", summary: "Told here" });
    const { content } = (await stable.documents.load("s"))._unsafeUnwrap();
    expect(JSON.stringify(content)).toContain('"a!"');
  });

  const co = async (storage: StorageAdapter, name: string, args: unknown) => {
    const { result } = (
      await runCoAuthorTool({
        storage: recordedAs(storage, {
          who: "agent",
          change: `co:${crypto.randomUUID()}`,
        }),
        host: STORED_PROSE,
        session: { id: "c", runs: [] } as unknown as LiveCall["session"],
        call: {
          id: "call",
          type: "function",
          function: { name, arguments: JSON.stringify(args) },
        },
        now: () => 7,
        log: () => [],
        scripts: scriptInPlace,
      })
    )._unsafeUnwrap();
    return { ok: result.ok, said: toolTurnContent(result) };
  };
  const newest = async (storage: StorageAdapter) =>
    (await storage.history.changes({ limit: 100 }))._unsafeUnwrap().changes;

  test("the co-author reads a closed scene's older beats, and moves none by it", async () => {
    const storage = await world();
    const before = [await all(storage), await entries(storage)];
    const { said } = await co(storage, "read", {
      refs: ["scene:s", "beat:s/x"],
    });
    expect(said).toContain('beats: beat:s/x ("Beat x")');
    expect(said).toContain("holdsBack: x is held back");
    expect((await co(storage, "search", { text: "about y" })).said).toContain(
      'beat:s/y ("Beat y") summary:',
    );
    // Neither does a write that changes nothing in them, or names none.
    expect(
      (
        await co(storage, "write", {
          beats: [{ ref: "beat:s/x", name: "Beat x", learns: "x is learned" }],
        })
      ).said,
    ).toStartWith("Nothing changed");
    expect((await stored(storage)).rows).toEqual([]);
    expect(before[0]).toEqual(await all(storage));
    await co(storage, "write", {
      scenes: [{ ref: "scene:s", summary: "Wet." }],
      beats: [{ ref: "beat:s/x", name: "Beat x" }],
    });
    expect(await stored(storage)).toMatchObject({
      rows: [],
      ids: ["x", "y", "z"],
    });
  });

  test("the co-author's write to a closed scene with older beats is one change, and one Undo", async () => {
    const storage = await world();
    const count = (await newest(storage)).length;
    const { ok, said } = await co(storage, "write", {
      facts: [
        { ref: "fact:f", text: "The boat is late.", about: ["beat:s/y"] },
      ],
      beats: [
        {
          ref: "beat:s/n",
          name: "New",
          after: "beat:s/x",
          reveals: ["fact:f"],
        },
        { ref: "beat:s/z", after: "start", learns: "", withholds: ["fact:f"] },
      ],
    });
    expect([ok, said]).toEqual([true, expect.stringContaining("beat:s/n")]);
    expect(await stored(storage)).toMatchObject({
      ids: ["z", "x", "n", "y"],
      order: ["z", "x", "n", "y"],
      legacy: [],
      anchors: { a: "x", b: "y", c: "z" },
    });
    const changes = await newest(storage);
    expect(changes).toHaveLength(count + 1);
    (await undoChange(storage, changes[0]?.id as string))._unsafeUnwrap();
    const after = await stored(storage);
    expect(after.ids).toEqual(["x", "y", "z"]);
    expect(after.beats.map(({ updatedAt: _, ...beat }) => beat)).toEqual(
      ["x", "y", "z"].map((id) => {
        const { updatedAt: _, ...beat } = old(id);
        return beat;
      }),
    );
    expect(after.anchors).toMatchObject({ a: "x", b: "y", c: "z" });
    expect((await loadStory(storage))._unsafeUnwrap().facts).toEqual([]);
  });

  test("a fact about an older beat moves the beats it names, and no more", async () => {
    const storage = await world();
    expect(
      (
        await co(storage, "write", {
          facts: [{ ref: "fact:f", text: "Late.", about: ["beat:s/y"] }],
        })
      ).ok,
    ).toBe(true);
    expect(await stored(storage)).toMatchObject({
      ids: ["x", "y", "z"],
      legacy: [],
    });
  });

  test("the co-author removes an older beat, and its paragraphs let go of it", async () => {
    const storage = await world();
    const { said } = await co(storage, "remove", { refs: ["beat:s/y"] });
    expect(said).toStartWith("Removed beat:s/y.");
    expect(await stored(storage)).toMatchObject({
      ids: ["x", "z"],
      anchors: { a: "x", b: null, c: "z" },
    });
  });

  test("a script writes to older beats, as one change", async () => {
    const storage = await world();
    const count = (await newest(storage)).length;
    const { ok, said } = await co(storage, "run", {
      code: `
        for (const { ref } of await search({ kind: "beat" })) {
          const [{ list, record }] = await read({ refs: [ref] });
          record.purpose += "!";
          await write({ [list]: [record] });
        }
        await write({ beats: [{ ref: "beat:s/n", name: "New" }] });
        await remove({ refs: ["beat:s/y"] });
      `,
    });
    expect([ok, said]).toEqual([true, expect.stringContaining("Saved")]);
    const now = await stored(storage);
    expect(now).toMatchObject({
      ids: ["x", "z", "n"],
      legacy: [],
      anchors: { a: "x", b: null, c: "z" },
    });
    expect(now.beats[0]?.purpose).toBe("Why x!");
    expect(await newest(storage)).toHaveLength(count + 1);
  });

  test("the co-author's beats show in the open editor, and go with one Undo", async () => {
    const { stable, storage, workspace, session, beats, shown, ids } =
      await working();
    // Typed, and not saved yet.
    session.editor.tf.insertText("!", { at: { path: [0, 0], offset: 1 } });
    await co(storage, "write", {
      facts: [{ ref: "fact:f", text: "Late." }],
      beats: [
        { ref: "beat:s/n", name: "New", after: "start", reveals: ["fact:f"] },
        { ref: "beat:s/x", name: "First" },
      ],
    });
    await shown();
    expect(ids()).toEqual(["n", "x", "y", "z"]);
    expect(beats.state.get().beats[1]?.name).toBe("First");
    const own = (await newest(stable)).filter(({ who }) => who === "agent");
    expect(own).toHaveLength(1);
    const [change] = own;
    // The next save of the open editor keeps both, links included.
    (await beats.updateBeat("n", { summary: "Told here" }))._unsafeUnwrap();
    await beats.flush();
    await session.flush();
    expect((await stored(stable)).beats[0]).toMatchObject({
      name: "New",
      summary: "Told here",
      reveals: [{ kind: "fact", id: "f" }],
    });
    (
      await undoInWorkspace(
        workspace,
        storage,
        (
          await newest(stable)
        )[0]?.id as string,
      )
    )._unsafeUnwrap();
    (
      await undoInWorkspace(workspace, storage, change?.id as string)
    )._unsafeUnwrap();
    await shown();
    expect(ids()).toEqual(["x", "y", "z"]);
    expect(beats.state.get().beats[0]?.name).toBe("Beat x");
    expect((await loadStory(stable))._unsafeUnwrap().facts).toEqual([]);
  });

  test("one made while text is generated shows once that is saved", async () => {
    const { session, run, shown, ids } = await working();
    const ended = session.generating({
      segmentId: "g",
      replaces: null,
      origin: { who: "generation", change: "generation:g" },
    });
    await run(added);
    await shown();
    expect(ids()).toEqual(["x", "y", "z"]);
    ended();
    session.editor.tf.insertText("!", { at: { path: [0, 0], offset: 1 } });
    await session.flush();
    await shown();
    expect(ids()).toEqual(["x", "n", "y", "z"]);
  });

  test("beats that can't be read then leave the editor those it had", async () => {
    const w = await working();
    const { session, beats, run, shown, ids } = w;
    await run(added);
    await shown();
    w.failReads(true);
    w.workspace.refreshBeats(["s"]);
    await shown();
    expect(ids()).toEqual(["x", "n", "y", "z"]);
    expect(beats.state.get().unreadable).toBeNull();
    w.failReads(false);
    (await beats.updateBeat("x", { name: "First" }))._unsafeUnwrap();
    await session.flush();
    expect((await stored(w.stable)).ids).toEqual(["x", "n", "y", "z"]);
  });

  test("History's Undo of a beat change reaches the open editor", async () => {
    const stable = await world();
    const connection = createStorageConnection(stable, () => okAsync(stable));
    const data = new Map<string, string>();
    const workspace = createWorkspace({
      worldId: "w",
      connection,
      tabStore: {
        getItem: (key) => data.get(key) ?? null,
        setItem: (key, value) => void data.set(key, value),
      },
      readOnly: false,
      saveDelayMs: 60_000,
    });
    const storage = createConnectedStorage(connection, false);
    const session = (
      await workspace.commands.openDocument("s")
    )._unsafeUnwrap();
    const beats = getPassagesController(session);
    await beats.ready();
    const names = () => beats.state.get().beats.map(({ name }) => name);
    const last = async () => {
      const [change] = (
        await stable.history.changes({ limit: 1 })
      )._unsafeUnwrap().changes;
      return change?.id as string;
    };
    // The rest of the app reads beats from the story, so it has to be told.
    const told: boolean[] = [];
    workspace.documentChanges.subscribe(() => {
      const change = workspace.documentChanges.get();
      if (change?.kind === "saved") told.push(change.beats === true);
    });

    (await beats.reorderBeats(["y", "x", "z"]))._unsafeUnwrap();
    await beats.flush();
    await session.flush();
    expect(told).toEqual([true]);
    const reordered = await last();
    (await undoInWorkspace(workspace, storage, reordered))._unsafeUnwrap();
    expect(names()).toEqual(["Beat x", "Beat y", "Beat z"]);
    expect(await stored(stable)).toMatchObject({
      ids: ["x", "y", "z"],
      blocks: ["a", "b", "c", "d"],
      anchors: { a: "x", b: "y", c: "z" },
    });

    (await beats.updateBeat("x", { name: "First" }))._unsafeUnwrap();
    await beats.flush();
    await session.flush();
    (await undoInWorkspace(workspace, storage, await last()))._unsafeUnwrap();
    expect(names()).toEqual(["Beat x", "Beat y", "Beat z"]);
    // What the editor saves next doesn't put the undone name back.
    (await beats.updateBeat("y", { name: "Second" }))._unsafeUnwrap();
    await beats.flush();
    await session.flush();
    const { beats: now } = await stored(stable);
    expect(now.map(({ name }) => name)).toEqual(["Beat x", "Second", "Beat z"]);
  });
});
