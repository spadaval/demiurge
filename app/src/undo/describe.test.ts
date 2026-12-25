import { expect, test } from "bun:test";
import type { ChangeOrigin } from "~/storage/change-log";
import { createMemoryStorage } from "~/storage/memory";
import { recordedAs } from "~/storage/origin";
import type { StoredDocument } from "~/storage/types";
import type { StoryCommand } from "~/story/commands";
import { addSceneWithDocument, executeStoryCommand } from "~/story/store";
import { describeChange } from "./describe";

const RUN: ChangeOrigin = { who: "agent", change: "run" };
const p = (id: string, text: string) => ({
  type: "p",
  id,
  children: [{ text }, { text: "." }],
});

async function world() {
  const storage = createMemoryStorage();
  const agent = recordedAs(storage, RUN);
  return {
    write: async (document: Omit<StoredDocument, "updatedAt">, by = RUN) =>
      (
        await storage.documents.save({ ...document, updatedAt: 1 }, by)
      )._unsafeUnwrap(),
    scene: async (id: string, title: string, by = storage) =>
      (
        await addSceneWithDocument(by, {
          id,
          title,
          content: [p(`${id}-1`, "One"), p(`${id}-2`, "Two")],
          updatedAt: 1,
        })
      )._unsafeUnwrap(),
    storage,
    agent,
    command: async (command: StoryCommand, by = agent) =>
      (await executeStoryCommand(by, command))._unsafeUnwrap(),
    describe: async () =>
      describeChange((await storage.history.entries("run"))._unsafeUnwrap(), {
        rows: new Map(
          (await storage.storyRecords.list())
            ._unsafeUnwrap()
            .map((row) => [row.id, row]),
        ),
        documents: new Map(
          (await storage.documents.list())
            ._unsafeUnwrap()
            .map((d) => [d.id, d]),
        ),
      }),
  };
}

test("counts a scene once, whatever of it changed, and names it", async () => {
  const w = await world();
  await w.scene("s", "Arrival");
  await w.write({
    id: "s",
    title: "Arrival",
    content: [p("s-1", "Uno"), p("s-2", "Two")],
  });
  await w.command({ type: "updateScene", id: "s", summary: "They land." });
  const shown = await w.describe();
  expect(shown?.summary).toBe("1 scene");
  expect(shown?.records.map(({ name, kind }) => `${name} ${kind}`)).toEqual([
    "Arrival Scene",
    "Arrival Scene",
  ]);
  expect(shown?.records[0]?.parts).toEqual([
    { key: "block:s-1", label: "Paragraph", before: "One.", after: "Uno." },
  ]);
});

test("a new scene doesn't count the order of the scenes with it", async () => {
  const w = await world();
  await w.scene("s", "Arrival", w.agent);
  const shown = await w.describe();
  expect(shown?.summary).toBe("1 scene");
  expect(shown?.records.find(({ key }) => key === "documents/s")).toMatchObject(
    {
      did: "added",
      parts: [{ label: null, before: null, after: "One.\n\nTwo." }],
    },
  );
});

test("says paragraphs moved, and says it by itself", async () => {
  const w = await world();
  await w.write(
    { id: "d", title: "Loose", content: [p("a", "A"), p("b", "B")] },
    { who: "writer" },
  );
  await w.write({
    id: "d",
    title: "Loose",
    content: [p("b", "B"), p("a", "A")],
  });
  expect(await w.describe()).toMatchObject({
    summary: "1 draft",
    records: [
      {
        name: "Loose",
        parts: [{ label: "Order of paragraphs", before: null, after: null }],
      },
    ],
  });
});

test("gives people and events their names, not their IDs", async () => {
  const w = await world();
  const add = (id: string, name: string) =>
    w.command(
      { type: "addActor", id, name, kind: "person", notes: "" },
      w.storage,
    );
  await add("x1", "Mara");
  await add("x2", "Ivo");
  await w.command({
    type: "addFact",
    id: "f",
    text: "They are siblings.",
    about: [
      { kind: "actor", id: "x1" },
      { kind: "actor", id: "x2" },
    ],
  });
  await w.command({ type: "removeActor", id: "x2" });
  const shown = await w.describe();
  expect(shown?.summary).toBe("1 article and 1 fact");
  const fact = shown?.records.find(({ kind }) => kind === "Fact");
  expect(fact?.parts[0]?.after).toBe(
    "Text: They are siblings.\nAbout: Mara\nIvo",
  );
  expect(shown?.records.find(({ kind }) => kind === "Trash")).toMatchObject({
    name: "Ivo",
    did: "added",
    parts: [{ label: "Moved to Trash", before: null, after: null }],
  });
});

test("what a change did and took back is nothing", async () => {
  const w = await world();
  await w.scene("s", "Arrival");
  await w.command({ type: "updateScene", id: "s", title: "Landfall" });
  await w.command({ type: "updateScene", id: "s", title: "Arrival" });
  expect(await w.describe()).toBeNull();
});

test("lists each thing once, new ones first, with its page to open", async () => {
  const w = await world();
  await w.scene("old", "Arrival");
  for (const [id, name] of [
    ["mara", "Mara"],
    ["ivo", "Ivo"],
  ] as const)
    await w.command(
      { type: "addActor", id, name, kind: "person", notes: "" },
      w.storage,
    );
  await w.command({ type: "updateScene", id: "old", summary: "They land." });
  await w.command({ type: "updateActor", id: "mara", name: "Mara Vance" });
  await w.command({ type: "removeActor", id: "ivo" });
  await w.scene("s", "The stair", w.agent);
  await w.write({
    id: "s",
    title: "The stair",
    content: [p("s-1", "Down"), p("s-2", "Two")],
  });
  expect((await w.describe())?.things).toEqual([
    {
      key: "scene/s",
      name: "The stair",
      kind: "Scene",
      did: "added",
      opens: { kind: "scene", id: "s" },
    },
    {
      key: "scene/old",
      name: "Arrival",
      kind: "Scene",
      did: "changed",
      opens: { kind: "scene", id: "old" },
    },
    {
      key: "actor/mara",
      name: "Mara Vance",
      kind: "Character",
      did: "changed",
      opens: { kind: "actor", id: "mara" },
    },
    {
      key: "actor/ivo",
      name: "Ivo",
      kind: "Character",
      did: "removed",
      opens: null,
    },
  ]);
});
