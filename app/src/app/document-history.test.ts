import { describe, expect, test } from "bun:test";
import type { ChangeOrigin } from "~/storage/change-log";
import { createMemoryStorage } from "~/storage/memory";
import type { JsonValue } from "~/storage/types";
import { restoreMoment, undoChange } from "~/undo/undo";
import { compareText } from "./compare-text";
import {
  behindChange,
  changeTitle,
  loadBeginning,
  loadDeleted,
  loadMoment,
  loadParagraph,
  loadRows,
  mergeCompared,
  movedItems,
} from "./document-history";
import { branchesAnnotationId } from "./passages-model";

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
const typing = (id = "s"): ChangeOrigin => ({
  who: "writer",
  burst: { id, document: "d" },
});
const RUN: ChangeOrigin = {
  who: "agent",
  change: "agent-run:x/1",
  why: { session: "x" },
};
const GENERATED: ChangeOrigin = {
  who: "generation",
  change: "generation:s",
  why: { request: "r" },
};

function world() {
  const storage = createMemoryStorage();
  const write = async (
    content: JsonValue[],
    origin: ChangeOrigin = typing(),
    { id = "d", title = "D" } = {},
  ) =>
    (
      await storage.documents.save({ id, title, content, updatedAt: 1 }, origin)
    )._unsafeUnwrap();
  const rows = async (limit?: number) =>
    (
      await loadRows(storage, "d", true, limit === undefined ? {} : { limit })
    )._unsafeUnwrap();
  const moment = async (at = 0) => {
    const row = (await rows()).rows[at];
    if (!row) throw new Error(`no row ${at}`);
    return (await loadMoment(storage, "d", row, true))._unsafeUnwrap();
  };
  const paragraph = async (block: string, pages?: number) =>
    (await loadParagraph(storage, "d", block, pages))._unsafeUnwrap();
  return { storage, write, rows, moment, paragraph };
}
const marks = ({
  blocks,
}: {
  blocks: readonly { id: string; mark: string }[];
}) => blocks.map(({ id, mark }) => `${id} ${mark}`);

describe("the list of changes", () => {
  test("typing is one row, however many saves it took", async () => {
    const { write, rows } = world();
    await write([p("a", "One")]);
    await write([p("a", "One two")]);
    await write([p("a", "One two three")]);
    const { rows: found, next } = await rows();
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ title: "Typing", who: "writer" });
    expect(found[0]?.detail).toBe("1 paragraph added, 3 words more");
    expect(next).toBeNull();
  });

  test("typing while text was being generated is one row again", async () => {
    const { write, rows } = world();
    await write([p("a", "One")], { who: "writer", label: "createDocument" });
    await write([p("a", "One two")]);
    await write([p("a", "One two"), segment("s", p("g", "Made"))], GENERATED);
    await write([p("a", "One two three"), segment("s", p("g", "Made"))]);
    await write(
      [p("a", "One two three"), segment("s", p("g", "Made up"))],
      GENERATED,
    );
    const found = (await rows()).rows;
    expect(found.map(({ title }) => title)).toEqual([
      "Wrote text",
      "Typing",
      "Created",
    ]);
    // Only what was typed, not what was generated.
    expect(found[1]?.detail).toBe("1 paragraph changed, 2 words more");
    expect(found[1]?.changes).toHaveLength(2);
  });

  test("pages go back to the first change, and none is listed twice", async () => {
    const { storage, write, rows } = world();
    for (let i = 0; i < 7; i++)
      await write([p("a", `v${i}`)], { who: "agent", change: `c${i}` });
    const first = await rows(3);
    const second = (
      await loadRows(storage, "d", true, {
        limit: 3,
        before: first.next as number,
      })
    )._unsafeUnwrap();
    const third = (
      await loadRows(storage, "d", true, {
        limit: 3,
        before: second.next as number,
      })
    )._unsafeUnwrap();
    expect(
      [first, second, third].flatMap(({ rows }) => rows.map(({ key }) => key)),
    ).toEqual(["c6", "c5", "c4", "c3", "c2", "c1", "c0"]);
    expect(third.next).toBeNull();
  });

  test("a label nobody worded is not given another command's name", () => {
    const base = { burst: null, why: {} };
    expect(changeTitle({ ...base, who: "writer", label: "renameTree" })).toBe(
      "Edited",
    );
    // Trash's command, which has nothing to do with an older text.
    expect(
      changeTitle({ ...base, who: "writer", label: "restoreDocument" }),
    ).toBe("Edited");
    expect(changeTitle({ ...base, who: "app", label: null })).toBe("Updated");
  });

  test("a change brought from another version says so, and leads to the turn it was made in", async () => {
    const { storage, write, rows } = world();
    await write([p("a", "One")]);
    await write([p("a", "Night")], {
      who: "agent",
      change: "brought/1/agent-run:s/2",
      why: { session: "s", fromVersion: "main", fromChange: "agent-run:s/2" },
    });
    const [row] = (await rows()).rows;
    expect(row?.title).toBe("Edited, from “Prime”");
    expect(row && behindChange({ ...row, id: row.key })).toEqual({
      kind: "agent",
      session: "s",
      change: "agent-run:s/2",
    });
    const { wordings } = (
      await loadParagraph(storage, "d", "a", 1)
    )._unsafeUnwrap();
    expect(wordings[0]?.title).toBe("Edited, from “Prime”");
    const why = { fromVersion: "gone", fromChange: "c" };
    expect(changeTitle({ who: "writer", label: null, burst: null, why })).toBe(
      "Edited, from another worldline",
    );
  });

  test("an undo is named as one, and so is undoing it", async () => {
    const { storage, write, rows } = world();
    await write([p("a", "One")]);
    await write([p("a", "Agent")], RUN);
    const undone = (
      await undoChange(storage, RUN.change as string)
    )._unsafeUnwrap();
    await undoChange(storage, undone.change as string);
    expect((await rows()).rows.map(({ title }) => title)).toEqual([
      "Brought back an undone change",
      "Undid a change",
      "Edited",
      "Typing",
    ]);
  });
});

describe("the text at a moment", () => {
  test("marks what the change did, and only that", async () => {
    const { write, moment } = world();
    await write([p("a", "The sea was calm"), p("b", "B"), p("c", "C")], {
      who: "app",
    });
    await write([p("a", "The sea was wild"), p("n", "New"), p("c", "C")], RUN);
    await write([p("a", "Later"), p("n", "New"), p("c", "C")]);
    const view = await moment(1);
    expect(marks(view)).toEqual([
      "a changed",
      "b removed",
      "n added",
      "c same",
    ]);
    expect(view.blocks[0]?.pieces).toEqual([
      { text: "The sea was ", did: "same" },
      { text: "calm", did: "removed" },
      { text: "wild", did: "added" },
    ]);
    expect(view.now).toBe("differs");
    // `n` says that now, so there is nothing to put back.
    expect(view.blocks.map(({ source }) => source?.kind ?? null)).toEqual([
      "moment",
      "before",
      null,
      null,
    ]);
    expect(marks(await moment(0))).toEqual(["a changed", "n same", "c same"]);
    expect((await moment(0)).now).toBe("same");
  });

  test("tells moving, formatting and accepting apart from rewording", async () => {
    const { write, moment } = world();
    const [a, b, c] = [p("a", "A"), p("b", "B"), p("c", "C")];
    await write([a, b, c], { who: "app" });
    await write([c, a, b], RUN);
    expect(marks(await moment())).toEqual(["c moved", "a same", "b same"]);
    await write([c, a, { ...b, children: [{ text: "B", bold: true }] }], {
      who: "agent",
      change: "bold",
    });
    expect(marks(await moment())).toEqual(["c same", "a same", "b format"]);
    await write([a, segment("s", p("g", "G"))], GENERATED);
    const generated = await moment();
    expect(generated.blocks.find(({ id }) => id === "g")).toMatchObject({
      mark: "added",
      ai: true,
    });
    await write([a, p("g", "G")], { who: "writer", label: "acceptGeneration" });
    expect(marks(await moment())).toEqual(["a same", "g accepted"]);
  });

  test("a deleted document shows what it said", async () => {
    const { storage, write, rows, moment } = world();
    await write([p("a", "One"), p("b", "Two")], { who: "app" });
    (await storage.documents.delete("d", { who: "app" }))._unsafeUnwrap();
    expect((await rows()).rows[0]?.title).toBe("Deleted");
    const view = await moment(0);
    expect(view).toMatchObject({ deleted: true, now: "gone", title: "D" });
    expect(view.blocks.map(({ text }) => text)).toEqual(["One", "Two"]);
    expect(await moment(1)).toMatchObject({ deleted: false, now: "gone" });
    const deleted = (await loadDeleted(storage))._unsafeUnwrap();
    expect(deleted).toMatchObject([{ id: "d", title: "D" }]);
    await write([p("a", "Back")]);
    expect((await loadDeleted(storage))._unsafeUnwrap()).toEqual([]);
  });

  test("prose deleted with its scene is named as the scene was", async () => {
    const { storage, write } = world();
    const scene = {
      id: "scene/s",
      kind: "scene",
      data: { id: "s", title: "The Landing", documentId: "d" },
      updatedAt: 1,
    };
    (await storage.storyRecords.save(scene))._unsafeUnwrap();
    await write([p("a", "One")], { who: "app" });
    await write([p("a", "One")], { who: "app" }, { title: "Older" });
    (
      await storage.batch(
        [
          { kind: "deleteStoryRecord", id: "scene/s" },
          { kind: "deleteDocument", id: "d" },
        ],
        { who: "app" },
      )
    )._unsafeUnwrap();
    expect((await loadDeleted(storage))._unsafeUnwrap()).toMatchObject([
      { id: "d", title: "The Landing" },
    ]);
    const { rows } = (await loadRows(storage, "d", true))._unsafeUnwrap();
    expect(rows.map(({ detail }) => detail).join()).not.toContain("title");
    for (const row of rows)
      expect(
        (await loadMoment(storage, "d", row, true))._unsafeUnwrap().title,
      ).toBe("");
  });

  test("looking writes nothing", async () => {
    const { storage, write, moment, paragraph } = world();
    await write([p("a", "One")]);
    await write([p("a", "Two")], RUN);
    const before = (await storage.dump())._unsafeUnwrap();
    const log = (await storage.history.log())._unsafeUnwrap();
    await moment(1);
    await paragraph("a");
    expect((await storage.dump())._unsafeUnwrap()).toEqual(before);
    expect((await storage.history.log())._unsafeUnwrap()).toEqual(log);
  });

  test("writing from before the log goes back to when recording began", async () => {
    const old = world();
    await old.write([p("a", "Before"), p("b", "B")]);
    const { storage, write, rows, paragraph } = world();
    (
      await storage.restore((await old.storage.dump())._unsafeUnwrap())
    )._unsafeUnwrap();
    await write([p("a", "After"), p("b", "B")]);
    const found = (await rows()).rows;
    expect(found).toHaveLength(1);
    const beginning = (
      await loadBeginning(storage, "d", "main", found[0])
    )._unsafeUnwrap();
    if (!beginning) throw new Error("no beginning");
    const view = (
      await loadMoment(storage, "d", beginning, true)
    )._unsafeUnwrap();
    expect(marks(view)).toEqual(["a same", "b same"]);
    expect(view).toMatchObject({ now: "differs" });
    (await restoreMoment(storage, view.moment))._unsafeUnwrap();
    expect((await paragraph("a")).text).toBe("Before");
    expect((await paragraph("a")).earliest?.text).toBe("Before");
    // Never changed, so nothing is recorded about it.
    expect(await paragraph("b")).toEqual({
      text: "B",
      wordings: [],
      earliest: null,
      more: null,
    });
  });

  test("a document made after recording began has no text before it", async () => {
    const { storage, write, rows } = world();
    await write([p("a", "One")]);
    const oldest = (await rows()).rows.at(-1);
    expect(
      (await loadBeginning(storage, "d", "main", oldest))._unsafeUnwrap(),
    ).toBeNull();
  });
});

describe("a paragraph's wordings", () => {
  test("go back through AI text, a split, a move and a join", async () => {
    const { write, paragraph } = world();
    await write([p("a", "A")], { who: "app" });
    await write([p("a", "A"), segment("s", p("g", "Made here"))], GENERATED);
    await write([p("a", "A"), p("g", "Made here")], {
      who: "writer",
      label: "acceptGeneration",
    });
    // Split: the new half has a new ID, and `g` keeps its own.
    await write([p("a", "A"), p("g", "Made"), p("h", " here")]);
    await write([p("g", "Made"), p("a", "A"), p("h", " here")], {
      who: "writer",
      label: "move",
    });
    await write([p("g", "Made here"), p("a", "A")], {
      who: "writer",
      label: "join",
    });
    const { text, wordings, earliest } = await paragraph("g");
    expect(text).toBe("Made here");
    expect(earliest).toBeNull();
    expect(wordings.map((w) => w.text)).toEqual([
      "Made here",
      "Made",
      "Made here",
    ]);
    // Words that came back are still the ones the request wrote.
    expect(wordings.map(({ behind }) => behind?.kind ?? null)).toEqual([
      "request",
      null,
      "request",
    ]);
    // Only what differs from now can be put back.
    expect(wordings.map(({ source }) => source !== null)).toEqual([
      false,
      true,
      false,
    ]);
  });

  test("typing is one wording, and taking it out is another", async () => {
    const { write, paragraph } = world();
    await write([p("a", "One"), p("b", "B")], { who: "app" });
    await write([p("a", "One t"), p("b", "B")]);
    await write([p("a", "One two"), p("b", "B")]);
    await write([p("b", "B")], RUN);
    const { text, wordings } = await paragraph("a");
    expect(text).toBeNull();
    expect(wordings.map((w) => w.text)).toEqual([null, "One two", "One"]);
    expect(wordings[0]).toMatchObject({
      who: "agent",
      behind: null,
      mark: "removed",
    });
    expect(wordings[1]?.source?.kind).toBe("moment");
  });

  test("older pages add wordings and change none", async () => {
    const { write, paragraph } = world();
    for (let i = 0; i < 60; i++)
      await write([p("a", `v${i}`)], { who: "agent", change: `c${i}` });
    const first = await paragraph("a");
    expect(first.more).toBe(2);
    const all = await paragraph("a", 2);
    expect(all.more).toBeNull();
    expect(all.wordings).toHaveLength(60);
    expect(all.wordings.slice(0, first.wordings.length)).toEqual(
      first.wordings as never,
    );
  });

  test("a version a model wrote leads to the change that made it", async () => {
    const { storage, write, paragraph } = world();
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
              source:
                id === "v0"
                  ? { kind: "writer" }
                  : { kind: "rewrite", model: "m" },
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
    await write([p("a", "v0")], { who: "app" });
    (
      await storage.annotations.save(branches("v0", "v0", "v1"), {
        who: "generation",
        why: { request: "r" },
      })
    )._unsafeUnwrap();
    (
      await storage.batch(
        [
          {
            kind: "saveDocument",
            record: {
              id: "d",
              title: "D",
              content: [p("a", "v1")],
              updatedAt: 1,
            },
          },
          { kind: "saveAnnotation", record: branches("v1", "v0", "v1") },
        ],
        { who: "writer", label: "switchAlternative" },
      )
    )._unsafeUnwrap();
    const { wordings } = await paragraph("a");
    expect(wordings[0]).toMatchObject({
      text: "v1",
      who: "writer",
      behind: { kind: "alternative", branch: "b", alternative: "v1" },
    });
  });

  test("a restored wording can be undone from here", async () => {
    const { storage, write, rows, paragraph } = world();
    await write([p("a", "One")], { who: "app" });
    const entry = (await rows()).rows[0]?.entry;
    await write([p("a", "Two")]);
    if (!entry) throw new Error("no entry");
    (
      await restoreMoment(storage, { document: "d", entry, block: "a" })
    )._unsafeUnwrap();
    expect((await paragraph("a")).wordings[0]).toMatchObject({
      title: "Put back an earlier paragraph",
      text: "One",
      undoable: true,
    });
  });
});

test("one text shows what went before what came", () => {
  expect(mergeCompared(compareText("same words", "same words"))).toEqual([
    { text: "same words", did: "same" },
  ]);
  const pieces = mergeCompared(
    compareText("He went home at dusk.", "She went back home at dawn."),
  );
  const side = (did: string) =>
    pieces
      .filter((piece) => piece.did === "same" || piece.did === did)
      .map(({ text }) => text)
      .join("");
  expect(side("removed")).toBe("He went home at dusk.");
  expect(side("added")).toBe("She went back home at dawn.");
});

test("a rewritten text shows whole, not as scraps of words", () => {
  const [before, after] = [
    "Ivo rowed in at dusk, past the Salt Light, and asked for her.",
    "The agent wrote this line instead of hers.",
  ];
  expect(mergeCompared(compareText(before, after))).toEqual([
    { text: before, did: "removed" },
    { text: after, did: "added" },
  ]);
  // Words next to each other that changed read as one change.
  expect(
    mergeCompared(
      compareText(
        "The sea was calm and grey today",
        "The sea was wild, blue today",
      ),
    ).map(({ did }) => did),
  ).toEqual(["same", "removed", "added", "same"]);
});

test("the fewest paragraphs are said to have moved", () => {
  expect([...movedItems(["a", "b", "c", "d"], ["d", "a", "b", "c"])]).toEqual([
    "d",
  ]);
  expect([...movedItems(["a", "b"], ["a", "x", "b"])]).toEqual([]);
});
