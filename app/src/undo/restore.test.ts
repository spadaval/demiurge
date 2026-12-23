/**
 * Taking a document, or one paragraph, back to a moment
 * (docs/rebuild/history.md, "A document's history").
 */
import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { okAsync } from "neverthrow";
import { beatsAnnotationId, branchesAnnotationId } from "~/app/passages-model";
import type { ChangeOrigin, EntryRef } from "~/storage/change-log";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import { recordedAs } from "~/storage/origin";
import type { AnnotationRecord, JsonValue } from "~/storage/types";
import { addSceneWithDocument, executeStoryCommand } from "~/story/store";
import { createConnectedStorage } from "~/workspace/connected-storage";
import { createStorageConnection } from "~/workspace/connection";
import { createWorkspace } from "~/workspace/workspace";
import { type Moment, putBack, restoreMoment, undoChange } from "./undo";
import { restoreInWorkspace, undoInWorkspace } from "./workspace";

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
const shown = (content: unknown): string =>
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
        await openIndexedDbStorage({ name: "r", factory: new IDBFactory() })
      )._unsafeUnwrap(),
  ],
] as const)("restoring in %s", (_, open) => {
  const world = async () => {
    const storage = await open();
    const last = async (): Promise<EntryRef> => {
      const entry = (await storage.history.log())._unsafeUnwrap().at(-1);
      if (!entry) throw new Error("nothing recorded");
      return { device: entry.device, seq: entry.seq };
    };
    return {
      storage,
      last,
      /** Saves the text and gives the moment right after. */
      write: async (content: JsonValue[], title = "d", origin = WRITER) => {
        (
          await storage.documents.save(
            { id: "d", title, content, updatedAt: 1 },
            origin,
          )
        )._unsafeUnwrap();
        return last();
      },
      annotate: async (record: AnnotationRecord) => {
        (await storage.annotations.save(record, WRITER))._unsafeUnwrap();
        return last();
      },
      data: async (id: string) =>
        (await storage.annotations.load(id))._unsafeUnwrap(),
      read: async () => {
        const found = (await storage.documents.load("d"))._unsafeUnwrap();
        return `${found.title}| ${shown(found.content)}`;
      },
      restore: async (moment: Omit<Moment, "document">) =>
        restoreMoment(storage, { document: "d", ...moment }),
      undo: async (change: string | null) =>
        (await undoChange(storage, change as string))._unsafeUnwrap(),
    };
  };

  test("takes the whole text back as one change that can be undone", async () => {
    const { storage, write, read, restore, undo } = await world();
    const entry = await write([p("a", "One"), p("b", "Two"), p("c", "3")]);
    await write([p("c", "3"), p("n", "New"), p("a", "Changed")], "Later");
    const before = await read();
    const done = (await restore({ entry }))._unsafeUnwrap();
    expect(done).toMatchObject({ outcome: "undone", stayed: [] });
    expect(await read()).toBe("d| a:One b:Two c:3");
    const { changes } = (
      await storage.history.changes({ document: "d" })
    )._unsafeUnwrap();
    expect(changes[0]).toMatchObject({
      who: "writer",
      label: "restoreText",
    });
    const undone = await undo(done.change);
    expect(await read()).toBe(before);
    await undo(undone.change);
    expect(await read()).toBe("d| a:One b:Two c:3");
  });

  test("says so, and records nothing, when the text is that already", async () => {
    const { storage, write, restore } = await world();
    const entry = await write([p("a", "One")]);
    await write([p("a", "Two")]);
    await write([p("a", "One")]);
    const log = (await storage.history.log())._unsafeUnwrap().length;
    expect((await restore({ entry }))._unsafeUnwrap().outcome).toBe("already");
    expect((await restore({ entry, block: "a" }))._unsafeUnwrap().outcome).toBe(
      "already",
    );
    expect((await storage.history.log())._unsafeUnwrap()).toHaveLength(log);
  });

  test("leaves a scene's title to the scene", async () => {
    const { storage, write, last, read, restore } = await world();
    (
      await addSceneWithDocument(storage, {
        id: "d",
        title: "Storm",
        content: [p("a", "One")],
        updatedAt: 1,
      })
    )._unsafeUnwrap();
    const entry = await last();
    await write([p("a", "Two")], "Renamed");
    (await restore({ entry }))._unsafeUnwrap();
    expect(await read()).toBe("Renamed| a:One");
  });

  test("puts one paragraph back and leaves the rest", async () => {
    const { write, read, restore, undo } = await world();
    const entry = await write([p("a", "One"), p("b", "Two"), p("c", "3")]);
    await write([p("a", "Mine"), p("n", "New"), p("c", "Mine")]);
    const changed = (await restore({ entry, block: "a" }))._unsafeUnwrap();
    expect(await read()).toBe("d| a:One n:New c:Mine");
    // Gone since, it comes back after what it followed.
    (await restore({ entry, block: "b" }))._unsafeUnwrap();
    expect(await read()).toBe("d| a:One b:Two n:New c:Mine");
    await undo(changed.change);
    expect(await read()).toBe("d| a:Mine b:Two n:New c:Mine");
  });

  test("a returning paragraph goes back to its beat, if there is one", async () => {
    const { write, annotate, data, restore } = await world();
    const beats = (anchors: Record<string, string>, ...ids: string[]) => ({
      id: beatsAnnotationId("d"),
      documentId: "d",
      kind: "passage_beats",
      data: {
        version: 1,
        beats: ids.map((id) => ({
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
    await write([p("a", "One"), p("b", "Two"), p("c", "3")]);
    const entry = await annotate(beats({ a: "x", b: "x", c: "y" }, "x", "y"));
    await write([p("a", "One")]);
    await annotate(beats({ a: "z" }, "x", "z"));
    (await restore({ entry }))._unsafeUnwrap();
    const now = await data(beatsAnnotationId("d"));
    // `a` stayed all along, so its newer beat does; `y` is gone.
    expect((now.data as { anchors: unknown }).anchors).toEqual({
      a: "z",
      b: "x",
    });
  });

  test("AI text comes back waiting, with the record of its request", async () => {
    const { write, annotate, data, read, restore } = await world();
    const provenance = (kind: string) => ({
      id: "s",
      documentId: "d",
      kind,
      data: { requestId: "r" },
      updatedAt: 1,
    });
    await write([p("a", "One"), segment("s", p("b", "Written"))]);
    const entry = await annotate(provenance("ai_provenance"));
    await write([p("a", "One"), p("b", "Written")]);
    await annotate(provenance("ai_provenance_archived"));
    (await restore({ entry }))._unsafeUnwrap();
    expect(await read()).toBe("d| a:One s[b:Written]");
    expect((await data("s")).kind).toBe("ai_provenance");
  });

  test("keeps every alternative, and points at the one in the text", async () => {
    const { write, annotate, data, read, restore } = await world();
    const branches = (active: string, ...versions: string[]) => ({
      id: branchesAnnotationId("d"),
      documentId: "d",
      kind: "passage_branches",
      data: {
        version: 1,
        branches: [
          {
            id: "b",
            kind: "blocks",
            scope: { kind: "blocks", blockIds: ["a"] },
            originalVersionId: "v0",
            activeVersionId: active,
            versions: versions.map((id) => ({
              id,
              label: id,
              isOriginal: id === "v0",
              blocks: [p("a", id)],
              source: { kind: "writer" },
              createdAt: 1,
              updatedAt: 1,
            })),
            createdAt: 1,
            updatedAt: 1,
          },
        ],
      },
      updatedAt: 1,
    });
    await write([p("a", "v0")]);
    const entry = await annotate(branches("v0", "v0", "v1"));
    await write([p("a", "v2")]);
    await annotate(branches("v2", "v0", "v1", "v2"));
    (await restore({ entry }))._unsafeUnwrap();
    expect(await read()).toBe("d| a:v0");
    const [branch] = (
      (await data(branchesAnnotationId("d"))).data as unknown as {
        branches: { activeVersionId: string; versions: { id: string }[] }[];
      }
    ).branches;
    expect(branch?.activeVersionId).toBe("v0");
    expect(branch?.versions.map(({ id }) => id)).toEqual(["v0", "v1", "v2"]);
  });

  /** One passage over `scope`; each version is `[id, ...its blocks]`. */
  const passage = (
    scope: readonly string[],
    active: string,
    ...versions: (readonly [string, ...JsonValue[]])[]
  ) => ({
    id: branchesAnnotationId("d"),
    documentId: "d",
    kind: "passage_branches",
    data: {
      version: 1,
      branches: [
        {
          id: "b",
          kind: "blocks",
          scope: { kind: "blocks", blockIds: [...scope] },
          originalVersionId: versions[0]?.[0] ?? "",
          activeVersionId: active,
          versions: versions.map(([id, ...blocks]) => ({
            id,
            label: id,
            isOriginal: false,
            blocks,
            source: { kind: "rewrite" },
            createdAt: 1,
            updatedAt: 1,
          })),
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    },
    updatedAt: 1,
  });
  /** `b=v1[s1] of v0,v1`: the version shown, its scope, and all of them. */
  const passages = ({ data }: AnnotationRecord) =>
    (
      data as unknown as {
        branches: {
          id: string;
          activeVersionId: string;
          originalVersionId: string;
          scope: { blockIds: string[] };
          versions: { id: string }[];
        }[];
      }
    ).branches
      .map(
        (b) =>
          `${b.id}=${b.activeVersionId}[${b.scope.blockIds}] of ${b.versions.map(({ id }) => id)}`,
      )
      .join(" ");
  const ONE = segment("s0", p("x0", "One"));
  const TWO = segment("s1", p("x1", "Two"));

  test("closes the versions of a passage from before it had any text", async () => {
    const { write, annotate, data, read, restore, undo } = await world();
    const key = branchesAnnotationId("d");
    const empty = await write([p("a", "Before")]);
    await write([p("a", "Before"), ONE]);
    await write([p("a", "Before"), TWO]);
    const later = await annotate(
      passage(["s1"], "v1", ["v0", ONE], ["v1", TWO]),
    );
    const was = await data(key);

    const done = (await restore({ entry: empty }))._unsafeUnwrap();
    expect(await read()).toBe("d| a:Before");
    expect(passages(await data(key))).toBe("");
    await undo(done.change);
    expect(await read()).toBe("d| a:Before s1[x1:Two]");
    expect((await data(key)).data).toEqual(was.data);

    // Without the undo, going forward again finds them too.
    (await restore({ entry: empty }))._unsafeUnwrap();
    (await restore({ entry: later }))._unsafeUnwrap();
    expect(await read()).toBe("d| a:Before s1[x1:Two]");
    expect(passages(await data(key))).toBe("b=v1[s1] of v0,v1");
  });

  test("points at the older text though the version it began with is discarded", async () => {
    const { write, annotate, data, restore } = await world();
    const three = segment("s2", p("x2", "Three"));
    await write([TWO]);
    const entry = await annotate(
      passage(["s1"], "v1", ["v0", ONE], ["v1", TWO]),
    );
    await write([three]);
    await annotate(passage(["s2"], "v2", ["v1", TWO], ["v2", three]));
    (await restore({ entry }))._unsafeUnwrap();
    expect(passages(await data(branchesAnnotationId("d")))).toBe(
      "b=v1[s1] of v1,v2",
    );
  });

  test("a record of passages the app can't read stays as it is", async () => {
    const { write, annotate, data, read, restore } = await world();
    const entry = await write([p("a", "One")]);
    await write([p("a", "Two")]);
    const broken = { ...passage([], ""), data: { version: 1, branches: "?" } };
    await annotate(broken);
    (await restore({ entry }))._unsafeUnwrap();
    expect(await read()).toBe("d| a:One");
    expect((await data(broken.id)).data).toEqual(broken.data);
  });

  test("undoing a change keeps the text a passage was made of since", async () => {
    const { write, annotate, data, read, undo } = await world();
    const RUN: ChangeOrigin = { who: "agent", change: "run" };
    await write([p("a", "One")]);
    await write([p("a", "Two"), p("n", "New"), p("m", "More")], "d", RUN);
    await annotate(passage(["n"], "v0", ["v0", p("n", "New")], ["v1", TWO]));
    const undone = await undo("run");
    // The rest of the run is taken back.
    expect(await read()).toBe("d| a:One n:New");
    expect(undone.stayed).toMatchObject([
      { part: "block:n", reason: "needed" },
    ]);
    expect(passages(await data(branchesAnnotationId("d")))).toBe(
      "b=v0[n] of v0,v1",
    );
  });

  test("doesn't put a passage back over text that is gone", async () => {
    const { storage, write, annotate, data } = await world();
    const versions = [
      ["v0", ONE],
      ["v1", TWO],
    ] as const;
    await write([ONE]);
    await annotate(passage(["s0"], "v0", ...versions));
    await write([TWO]);
    await annotate(passage(["s1"], "v1", ...versions));
    const key = branchesAnnotationId("d");
    const { changes } = (await storage.history.changes())._unsafeUnwrap();
    const refused = await putBack(storage, changes[0]?.id ?? "", {
      collection: "annotations",
      key,
      part: "branch:b",
      reason: "changed",
    });
    expect(refused._unsafeUnwrapErr()).toEqual({
      kind: "refused",
      reason: "missing",
    });
    expect(passages(await data(key))).toBe("b=v1[s1] of v0,v1");
  });

  test("refuses for writing in Trash, and for what isn't there", async () => {
    const { storage, write, last, restore } = await world();
    (
      await addSceneWithDocument(storage, {
        id: "d",
        title: "Storm",
        content: [p("a", "One")],
        updatedAt: 1,
      })
    )._unsafeUnwrap();
    const entry = await last();
    await write([p("a", "Two")]);
    (
      await executeStoryCommand(recordedAs(storage, WRITER), {
        type: "removeScene",
        id: "d",
      })
    )._unsafeUnwrap();
    expect((await restore({ entry }))._unsafeUnwrapErr()).toEqual({
      kind: "refused",
      reason: "trashed",
    });
    expect(
      (await restore({ entry, block: "never" }))._unsafeUnwrapErr(),
    ).toEqual({ kind: "refused", reason: "removed" });
    expect(
      (
        await restoreMoment(storage, { document: "none", entry })
      )._unsafeUnwrapErr(),
    ).toEqual({ kind: "refused", reason: "removed" });
  });
});

describe("restoring under an open editor", () => {
  const opened = async () => {
    const memory = createMemoryStorage();
    let clock = 1;
    const write = async (...content: JsonValue[]) => {
      (
        await memory.documents.save(
          { id: "d", title: "d", content, updatedAt: ++clock },
          WRITER,
        )
      )._unsafeUnwrap();
      const { device, seq } = (await memory.history.log())
        ._unsafeUnwrap()
        .at(-1) as EntryRef;
      return { device, seq };
    };
    const entry = await write(p("a", "One"), p("b", "Two"));
    await write(p("a", "Changed"), p("b", "Changed"), p("c", "New"));
    const connection = createStorageConnection({ ...memory, close() {} }, () =>
      okAsync(memory),
    );
    const storage = createConnectedStorage(connection, false);
    const workspace = createWorkspace({
      worldId: "w",
      connection,
      tabStore: { getItem: () => null, setItem() {} },
      readOnly: false,
      now: () => ++clock,
      saveDelayMs: 60_000,
      retryDelayMs: 60_000,
    });
    const session = (
      await workspace.commands.openDocument("d")
    )._unsafeUnwrap();
    session.editor.tf.select({ path: [1, 0], offset: 7 });
    session.editor.tf.insertText(", unsaved");
    return { memory, storage, workspace, session, entry };
  };
  const stored = async (storage: ReturnType<typeof createMemoryStorage>) =>
    shown((await storage.documents.load("d"))._unsafeUnwrap().content);

  test("the editor shows it, and undoing gives unsaved words back", async () => {
    const { memory, storage, workspace, session, entry } = await opened();
    const done = (
      await restoreInWorkspace(workspace, storage, { document: "d", entry })
    )._unsafeUnwrap();
    expect(shown(session.editor.children)).toBe("a:One b:Two");
    expect(await stored(memory)).toBe("a:One b:Two");
    expect(session.hasUnsavedChanges()).toBe(false);
    (
      await undoInWorkspace(workspace, storage, done.change as string)
    )._unsafeUnwrap();
    expect(shown(session.editor.children)).toBe(
      "a:Changed b:Changed, unsaved c:New",
    );
    expect(await stored(memory)).toBe(shown(session.editor.children));
  });

  test("one paragraph leaves the caret and unsaved words elsewhere", async () => {
    const { memory, storage, workspace, session, entry } = await opened();
    (
      await restoreInWorkspace(workspace, storage, {
        document: "d",
        entry,
        block: "a",
      })
    )._unsafeUnwrap();
    expect(shown(session.editor.children)).toBe(
      "a:One b:Changed, unsaved c:New",
    );
    expect(session.editor.selection?.focus).toEqual({
      path: [1, 0],
      offset: "Changed, unsaved".length,
    });
    expect(await stored(memory)).toBe(shown(session.editor.children));
  });
});
