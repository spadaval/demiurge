/**
 * Undoing under open editors: every line of "Writing under an open editor"
 * (docs/rebuild/history.md) has a test here.
 */
import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, ok, okAsync, ResultAsync } from "neverthrow";
import { getPassagesController } from "~/app/passages-controller";
import type { ChangeOrigin } from "~/storage/change-log";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import { recordedAs } from "~/storage/origin";
import type {
  BatchWrite,
  JsonValue,
  StorageAdapter,
  StorageError,
} from "~/storage/types";
import type { StoryCommand } from "~/story/commands";
import {
  addSceneWithDocument,
  executeStoryCommand,
  loadStory,
} from "~/story/store";
import { createConnectedStorage } from "~/workspace/connected-storage";
import { createStorageConnection } from "~/workspace/connection";
import type { DocumentSession } from "~/workspace/document-session";
import { createWorkspace } from "~/workspace/workspace";
import { undoState } from "./undo";
import {
  type OpenUndoOptions,
  putBackInWorkspace,
  undoInWorkspace,
} from "./workspace";

const RUN: ChangeOrigin = { who: "agent", change: "run" };
const WRITER: ChangeOrigin = { who: "writer" };

const p = (id: string, text: string) => ({
  type: "p",
  id,
  children: [{ text }],
});
const FAILED: StorageError = {
  kind: "failure",
  operation: "save",
  message: "disk full",
  cause: null,
};

interface Faults {
  /** Fails every save of an editor's document. */
  full?: boolean;
  /** Goes last in every batch: one storage can't take fails it part-way. */
  tail?: BatchWrite;
  /** Awaited by every load of this document. */
  load?: { readonly id: string; readonly until: Promise<void> };
}

/** A workspace over storage that can be told to fail or wait. */
async function world(memory: StorageAdapter = createMemoryStorage()) {
  const faults: Faults = {};
  const live: StorageAdapter = {
    ...memory,
    batch(writes, origin) {
      return memory.batch(
        faults.tail ? [...writes, faults.tail] : writes,
        origin,
      );
    },
    documents: {
      ...memory.documents,
      save: (record, origin) =>
        faults.full ? errAsync(FAILED) : memory.documents.save(record, origin),
      load(id) {
        const read = memory.documents.load(id);
        const { load } = faults;
        if (load?.id !== id) return read;
        // Read now and answered later: by then it is out of date.
        return new ResultAsync(
          read.then(async (found) => {
            await load.until;
            return found;
          }) as Promise<Awaited<typeof read>>,
        );
      },
    },
  };
  let clock = 100;
  const connection = createStorageConnection({ ...live, close() {} }, () =>
    okAsync(live),
  );
  const storage = createConnectedStorage(connection, false);
  const data = new Map<string, string>();
  const workspace = createWorkspace({
    worldId: "w",
    connection,
    tabStore: {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => void data.set(key, value),
    },
    readOnly: false,
    now: () => ++clock,
    saveDelayMs: 60_000,
    retryDelayMs: 60_000,
  });
  const read = async (id: string) =>
    (await memory.documents.load(id))._unsafeUnwrap();
  return {
    memory,
    storage,
    workspace,
    faults,
    read,
    write: async (
      id: string,
      content: JsonValue,
      origin = WRITER,
      title = id,
    ) =>
      (
        await memory.documents.save(
          { id, title, content, updatedAt: ++clock },
          origin,
        )
      )._unsafeUnwrap(),
    open: async (id: string) => {
      const session = (
        await workspace.commands.openDocument(id)
      )._unsafeUnwrap();
      // Not a preview, which the next one opened would replace.
      workspace.commands.keepTab(id);
      return session;
    },
    stored: async (id: string) => text((await read(id)).content as unknown[]),
    command: async (command: StoryCommand, origin = WRITER) =>
      (
        await executeStoryCommand(recordedAs(storage, origin), command)
      )._unsafeUnwrap(),
    story: async () => (await loadStory(storage))._unsafeUnwrap(),
    entries: async () => (await memory.history.log())._unsafeUnwrap().length,
    undo: (change = "run", options?: OpenUndoOptions) =>
      undoInWorkspace(workspace, storage, change, options),
  };
}
type World = Awaited<ReturnType<typeof world>>;

const text = (content: readonly unknown[]) =>
  (content as { id: string; children: { text: string }[] }[])
    .map(({ id, children }) => `${id}:${children.map((c) => c.text).join("")}`)
    .join(" ");
const shown = (session: DocumentSession) => text(session.editor.children);

const caretIn = (session: DocumentSession, id: string, offset: number) => {
  const at = session.editor.children.findIndex((block) => block.id === id);
  session.editor.tf.select({ path: [at, 0], offset });
};
const caret = ({ editor }: DocumentSession) => {
  const point = editor.selection?.focus;
  const block = editor.children[point?.path[0] ?? -1];
  return `${block?.id}@${point?.offset}`;
};
/** The next macrotask, by when every editor has reported its changes. */
const okNothing = ok<void, never>(undefined);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** `a` and `b` as the agent left them, open in an editor. */
async function openAfterRun() {
  const w = await world();
  await w.write("d", [p("a", "One"), p("b", "Two")]);
  await w.write("d", [p("a", "Agent"), p("b", "Two"), p("x", "Added")], RUN);
  const session = await w.open("d");
  return { ...w, session };
}

describe("undoing under an open editor", () => {
  test("saves unsaved typing first and keeps it, and the caret with it", async () => {
    const { session, undo, stored } = await openAfterRun();
    caretIn(session, "b", 3);
    session.editor.tf.insertText(" mine");
    const untouched = session.editor.children[1];
    const undone = (await undo())._unsafeUnwrap();
    expect(undone).toMatchObject({ outcome: "undone", stayed: [] });
    expect(shown(session)).toBe("a:One b:Two mine");
    expect(await stored("d")).toBe("a:One b:Two mine");
    expect(caret(session)).toBe("b@8");
    // The paragraph the writer is in was never replaced.
    expect(session.editor.children[1]).toBe(untouched as never);
  });

  test("keeps the caret where its text survives in a paragraph it changes", async () => {
    const w = await world();
    await w.write("d", [p("a", "The road was long and dry.")]);
    await w.write("d", [p("a", "The road was wet, long and dry.")], RUN);
    const session = await w.open("d");
    caretIn(session, "a", "The road was wet, long and".length);
    (await w.undo())._unsafeUnwrap();
    expect(shown(session)).toBe("a:The road was long and dry.");
    expect(caret(session)).toBe(`a@${"The road was long and".length}`);
  });

  test("Ctrl+Z afterwards brings nothing back and garbles nothing", async () => {
    const { session, undo } = await openAfterRun();
    caretIn(session, "x", 5);
    session.editor.tf.insertText("!");
    caretIn(session, "a", 5);
    await settle();
    // `a` and `x` were edited, so only those edits stay.
    session.editor.tf.undo();
    (await undo())._unsafeUnwrap();
    const after = shown(session);
    session.editor.tf.undo();
    session.editor.tf.undo();
    session.editor.tf.redo();
    expect(shown(session)).toBe(after);
    // What is typed next is undone as ever.
    caretIn(session, "b", 3);
    session.editor.tf.insertText("?");
    session.editor.tf.undo();
    expect(shown(session)).toBe(after);
  });

  test("types in what was typed between the save and the patch", async () => {
    const { session, undo, stored, workspace } = await openAfterRun();
    caretIn(session, "b", 3);
    const typed = { yet: false };
    const undone = await undo("run", {
      beforeCommit: () => {
        // The editor was saved; storage is about to be written.
        session.editor.tf.insertText(" more");
        session.editor.tf.insertBreak();
        session.editor.tf.insertText("Lines");
        session.editor.tf.deleteBackward("character");
        session.editor.tf.undo();
        expect(shown(session)).toBe("a:Agent b:Two x:Added");
        session.setTitle("Renamed");
        typed.yet = true;
        return okNothing;
      },
    });
    expect(undone.isOk() && typed.yet).toBe(true);
    expect(shown(session)).toMatch(/^a:One b:Two more \S+:Line$/);
    expect(caret(session)).toMatch(/@4$/);
    expect(session.title.get()).toBe("Renamed");
    expect(session.hasUnsavedChanges()).toBe(true);
    await workspace.flushAll();
    // Neither the text it took back nor the paragraph it removed return.
    expect(await stored("d")).toBe(shown(session));
    expect(session.status.get().kind).toBe("saved");
  });

  test("types into the paragraph that it changed, where the caret then is", async () => {
    const { session, undo } = await openAfterRun();
    caretIn(session, "a", 5);
    await undo("run", {
      beforeCommit: () => {
        session.editor.tf.insertText("!");
        session.editor.tf.insertText("?");
        return okNothing;
      },
    });
    expect(shown(session)).toBe("a:One!? b:Two");
    expect(caret(session)).toBe("a@5");
  });

  test("a save asked for meanwhile waits, and writes no older text", async () => {
    const { session, undo, stored } = await openAfterRun();
    let saving: Promise<unknown> = Promise.resolve();
    await undo("run", {
      beforeCommit: () => {
        saving = Promise.all([session.flush(), session.saveWith({})]);
        return okNothing;
      },
    });
    await saving;
    expect(await stored("d")).toBe("a:One b:Two");
  });

  test("records nothing with the next save", async () => {
    const { session, undo, entries, workspace, read, memory } =
      await openAfterRun();
    (await undo())._unsafeUnwrap();
    const log = await entries();
    await settle();
    expect(session.hasUnsavedChanges()).toBe(false);
    await workspace.flushAll();
    expect(await entries()).toBe(log);
    // And once there is something to save, only that is recorded.
    caretIn(session, "b", 3);
    session.editor.tf.insertText("!");
    await workspace.flushAll();
    const next = (await memory.history.log())._unsafeUnwrap().slice(log);
    expect(
      next.flatMap(({ records }) =>
        records.flatMap(({ parts }) => parts.map(({ part }) => part)),
      ),
    ).toEqual(["block:b"]);
    expect(session.title.get()).toBe((await read("d")).title);
  });

  test("takes back a title the change gave", async () => {
    const w = await world();
    await w.write("d", [p("a", "One")], WRITER, "Old");
    await w.write("d", [p("a", "One")], RUN, "New");
    const session = await w.open("d");
    (await w.undo())._unsafeUnwrap();
    expect(session.title.get()).toBe("Old");
    expect(w.workspace.documents.get()[0]?.title).toBe("Old");
    caretIn(session, "a", 3);
    session.editor.tf.insertText("!");
    await session.flush();
    expect((await w.read("d")).title).toBe("Old");
  });

  test("covers a document that is still loading", async () => {
    const w = await world();
    await w.write("d", [p("a", "One")]);
    await w.write("d", [p("a", "Agent")], RUN);
    let answer = () => {};
    w.faults.load = {
      id: "d",
      until: new Promise((resolve) => {
        answer = resolve;
      }),
    };
    const opening = w.open("d");
    await settle();
    const undoing = w.undo();
    await settle();
    delete w.faults.load;
    answer();
    const session = await opening;
    (await undoing)._unsafeUnwrap();
    expect(shown(session)).toBe("a:One");
    caretIn(session, "a", 3);
    session.editor.tf.insertText("!");
    await session.flush();
    expect(await w.stored("d")).toBe("a:One!");
  });

  test("covers a document opened while it is written", async () => {
    const w = await world();
    await w.write("d", [p("a", "One")]);
    await w.write("d", [p("a", "Agent")], RUN);
    let opening: Promise<DocumentSession> | undefined;
    await w.undo("run", {
      beforeCommit: () => {
        opening = w.open("d");
        return okNothing;
      },
    });
    const session = (await opening) as DocumentSession;
    expect(shown(session)).toBe("a:One");
  });

  test("decides and writes in one step", async () => {
    const w = await world();
    await w.command({
      type: "addActor",
      id: "mara",
      name: "Mara",
      kind: "person",
      notes: "",
    });
    await w.command({ type: "updateActor", id: "mara", name: "Marah" }, RUN);
    let later: Promise<unknown> = Promise.resolve();
    // An edit made after the decision can't get in before the write, where
    // the undo would have overwritten it.
    (
      await w.undo("run", {
        beforeCommit: () => {
          later = w.command({ type: "updateActor", id: "mara", name: "Mine" });
          return okNothing;
        },
      })
    )._unsafeUnwrap();
    await later;
    expect((await w.story()).actors[0]?.name).toBe("Mine");
    const undid = (
      await w.memory.history.entries("undo/1/run")
    )._unsafeUnwrap();
    expect(JSON.stringify(undid)).not.toContain("Mine");
  });

  test("beats and alternatives held in memory don't come back", async () => {
    const w = await world();
    await w.write("d", [p("a", "One"), p("b", "Two")]);
    const session = await w.open("d");
    const passages = getPassagesController(session);
    const beat = (
      await passages.createBeat({ name: "Arrival" }, ["a"])
    )._unsafeUnwrap();
    const offered = (
      await passages.branchBlocks(["b"], {
        text: "Agent's two",
        activate: false,
        origin: RUN,
      })
    )._unsafeUnwrap();
    (await passages.anchorBlocks(["b"], beat.id, RUN))._unsafeUnwrap();
    (await w.undo())._unsafeUnwrap();
    expect(passages.state.get().branches).toEqual([]);
    expect(passages.state.get().beats.map((b) => b.name)).toEqual(["Arrival"]);
    expect(passages.state.get().anchors.b ?? null).toBeNull();
    // The next save writes what they are now.
    caretIn(session, "b", 3);
    session.editor.tf.insertText("!");
    await session.flush();
    (await passages.updateBeat(beat.id, { name: "Landfall" }))._unsafeUnwrap();
    const kept = JSON.stringify(
      (await w.memory.annotations.listForDocument("d"))._unsafeUnwrap(),
    );
    expect(kept).toContain("Landfall");
    expect(kept).not.toContain(offered.versionId);
    // Undoing the undo is under the same rules.
    (await w.undo("undo/1/run"))._unsafeUnwrap();
    expect(passages.state.get().branches).toHaveLength(1);
    expect(passages.state.get().anchors.b).toBe(beat.id);
  });

  test("a passage command begun meanwhile waits for it", async () => {
    const w = await openAfterRun();
    const passages = getPassagesController(w.session);
    await passages.ready();
    let making: ResultAsync<unknown, unknown> | undefined;
    await w.undo("run", {
      beforeCommit: () => {
        making = passages.createBeat({ name: "Later" }, ["b"]);
        return okNothing;
      },
    });
    expect((await making)?.isOk()).toBe(true);
    expect(await w.stored("d")).toBe("a:One b:Two");
    expect(passages.state.get().anchors.b).toBeTruthy();
  });

  test("closes a document that the change had made", async () => {
    const w = await world();
    await w.write("other", [p("o", "Other")]);
    (
      await addSceneWithDocument(recordedAs(w.storage, RUN), {
        id: "d",
        title: "Made",
        content: [p("a", "Agent")],
        updatedAt: 1,
      })
    )._unsafeUnwrap();
    await w.open("other");
    const session = await w.open("d");
    const sheet = w.workspace.hold("d");
    (await w.undo())._unsafeUnwrap();
    expect(w.workspace.session("d")).toBeUndefined();
    expect(w.workspace.tabs.get().panes[0]?.open).toEqual(["other"]);
    // An editor still on screen for a moment takes nothing, and nothing in it
    // is saved.
    const before = shown(session);
    session.editor.tf.select({ path: [0, 0], offset: 0 });
    session.editor.tf.insertText("lost?");
    expect(shown(session)).toBe(before);
    await sheet.release();
    await w.workspace.flushAll();
    expect((await w.memory.documents.load("d")).isErr()).toBe(true);
    expect((await w.story()).scenes).toEqual([]);

    // Taking that back makes it again, as a scene that opens.
    (await w.undo("undo/1/run"))._unsafeUnwrap();
    expect((await w.story()).scenes[0]?.documentId).toBe("d");
    expect(shown(await w.open("d"))).toBe("a:Agent");
  });

  test("changes nothing when an open document can't be saved", async () => {
    const { session, undo, faults, stored, entries } = await openAfterRun();
    caretIn(session, "b", 3);
    session.editor.tf.insertText("!");
    faults.full = true;
    const log = await entries();
    expect((await undo())._unsafeUnwrapErr()).toMatchObject({
      kind: "held_open",
      documentId: "d",
      refusal: { kind: "unsaved", status: { kind: "failed" } },
    });
    expect(await entries()).toBe(log);
    expect(await stored("d")).toBe("a:Agent b:Two x:Added");
    // The editor takes typing again.
    session.editor.tf.insertText("?");
    expect(shown(session)).toBe("a:Agent b:Two!? x:Added");
    faults.full = false;
    (await undo())._unsafeUnwrap();
    expect(shown(session)).toBe("a:One b:Two!?");
  });

  test("changes nothing while text is generating in a document", async () => {
    const { session, undo, stored } = await openAfterRun();
    const ended = session.generating({
      segmentId: "s",
      replaces: null,
      origin: { who: "generation" },
    });
    expect((await undo())._unsafeUnwrapErr()).toMatchObject({
      kind: "held_open",
      refusal: { kind: "generating" },
    });
    expect(await stored("d")).toBe("a:Agent b:Two x:Added");
    ended();
    expect((await undo()).isOk()).toBe(true);
  });

  test("puts one older text back over an open editor", async () => {
    const { session, undo, storage, workspace, stored } = await openAfterRun();
    caretIn(session, "a", 5);
    session.editor.tf.insertText(" and me");
    const { stayed, change } = (await undo())._unsafeUnwrap();
    expect(shown(session)).toBe("a:Agent and me b:Two");
    const [stay] = stayed;
    if (!stay || !change) throw new Error("Nothing stayed");
    (await putBackInWorkspace(workspace, storage, "run", stay))._unsafeUnwrap();
    expect(shown(session)).toBe("a:One b:Two");
    expect(await stored("d")).toBe("a:One b:Two");
  });
});

describe.each([
  ["memory", async () => createMemoryStorage()],
  [
    "IndexedDB",
    async () =>
      (
        await openIndexedDbStorage({ name: "undo", factory: new IDBFactory() })
      )._unsafeUnwrap(),
  ],
] as const)("undoing across three scenes, two of them open, and the story, in %s", (_, storage) => {
  /** Two open scenes and a closed one, an actor and a fact, all changed. */
  async function run() {
    const w = await world(await storage());
    for (const id of ["one", "two", "three"])
      (
        await addSceneWithDocument(w.storage, {
          id,
          title: id,
          content: [p(`${id}-a`, "Before"), p(`${id}-b`, "Mine")],
          updatedAt: 1,
        })
      )._unsafeUnwrap();
    await w.command({
      type: "addActor",
      id: "mara",
      name: "Mara",
      kind: "person",
      notes: "",
    });
    for (const id of ["one", "two", "three"])
      await w.write(id, [p(`${id}-a`, "After"), p(`${id}-b`, "Mine")], RUN);
    await w.command({ type: "updateActor", id: "mara", name: "Marah" }, RUN);
    await w.command(
      { type: "addFact", id: "f", text: "It rains", about: [] },
      RUN,
    );
    const one = await w.open("one");
    const two = await w.open("two");
    caretIn(one, "one-b", 4);
    one.editor.tf.insertText(", unsaved");
    return { ...w, one, two };
  }
  const all = async (w: World) => ({
    prose: await Promise.all(["one", "two", "three"].map(w.stored)),
    actor: (await w.story()).actors[0]?.name,
    facts: (await w.story()).facts.map((fact) => fact.text),
  });

  test("a failure part-way changes nothing", async () => {
    const w = await run();
    await w.one.flush();
    const [before, log] = [await all(w), await w.entries()];
    // Every record of the undo is written before the one that can't be.
    w.faults.tail = {
      kind: "saveDocument",
      record: {
        id: "bad",
        title: "bad",
        content: (() => {}) as unknown as JsonValue,
        updatedAt: 1,
      },
    };
    expect((await w.undo()).isErr()).toBe(true);
    delete w.faults.tail;
    expect(await all(w)).toEqual(before);
    expect(await w.entries()).toBe(log);
    expect(shown(w.one)).toBe("one-a:After one-b:Mine, unsaved");
    expect(shown(w.two)).toBe("two-a:After two-b:Mine");
    // Both editors go on as before.
    w.one.editor.tf.insertText("!");
    await w.one.flush();
    expect(await w.stored("one")).toBe("one-a:After one-b:Mine, unsaved!");
    expect((await undoState(w.storage, "run"))._unsafeUnwrap().undone).toBe(
      false,
    );
  });

  test("one undo takes it all back, and undoing that brings it again", async () => {
    const w = await run();
    const changed = { actor: "Marah", facts: ["It rains"] };
    const undone = (await w.undo())._unsafeUnwrap();
    expect(undone.stayed).toEqual([]);
    expect(await all(w)).toEqual({
      prose: [
        "one-a:Before one-b:Mine, unsaved",
        "two-a:Before two-b:Mine",
        "three-a:Before three-b:Mine",
      ],
      actor: "Mara",
      facts: [],
    });
    expect(shown(w.one)).toBe("one-a:Before one-b:Mine, unsaved");
    expect(shown(w.two)).toBe("two-a:Before two-b:Mine");
    const log = await w.entries();
    expect((await w.undo())._unsafeUnwrap().outcome).toBe("already");
    expect(await w.entries()).toBe(log);
    (await w.undo(undone.change as string))._unsafeUnwrap();
    expect(await all(w)).toMatchObject(changed);
    expect(shown(w.two)).toBe("two-a:After two-b:Mine");
  });
});
