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

test("a scene that only got beats goes by its own name", async () => {
  const w = await world();
  await w.scene("s", "Arrival");
  for (const id of ["one", "two"])
    await w.command({
      type: "addBeat",
      sceneId: "s",
      id,
      name: `Beat ${id}`,
      summary: "",
      purpose: "",
      learns: "",
      holdsBack: "",
    });
  const shown = await w.describe();
  expect(shown?.things.map(({ name, kind }) => `${name} ${kind}`)).toEqual([
    "Arrival Scene",
  ]);
  expect(shown?.records.map(({ name }) => name)).toEqual([
    "Beat one",
    "Beat two",
  ]);
});

test("shows before and after in the order the things are listed in", async () => {
  const w = await world();
  await w.command({ type: "addFact", id: "f", text: "It floods.", about: [] });
  await w.command({
    type: "addActor",
    id: "x",
    name: "Mara",
    kind: "person",
    notes: "",
  });
  await w.scene("s", "Arrival", w.agent);
  const shown = await w.describe();
  expect(shown?.things.map(({ name }) => name)).toEqual([
    "Arrival",
    "Mara",
    "It floods.",
  ]);
  expect([...new Set(shown?.records.map(({ name }) => name))]).toEqual([
    "Arrival",
    "Mara",
    "It floods.",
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
  // Its text is its name, which the heading over this says.
  expect(fact?.name).toBe("They are siblings.");
  expect(fact?.parts[0]?.after).toBe("About: Mara, Ivo");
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
      kind: "Person",
      did: "changed",
      opens: { kind: "actor", id: "mara" },
    },
    {
      key: "actor/ivo",
      name: "Ivo",
      kind: "Person",
      did: "removed",
      opens: null,
    },
  ]);
});

test("names every kind it changed, unless there are too many to read", async () => {
  const w = await world();
  const commands: StoryCommand[] = [
    { type: "addActor", id: "ivo", name: "Ivo", kind: "person", notes: "" },
    {
      type: "addActor",
      id: "crew",
      name: "The crew",
      kind: "organization",
      notes: "",
    },
    { type: "addMembership", id: "m", member: "ivo", group: "crew" },
    { type: "addFact", id: "f", text: "The lamp is out.", about: [] },
    {
      type: "addDrive",
      id: "d",
      actorId: "ivo",
      want: "To go home",
      stakes: "",
      method: "",
    },
  ];
  for (const command of commands) await w.command(command);
  const shown = await w.describe();
  expect(shown?.summary).toBe(
    "2 articles, 1 fact, 1 motivation and 1 place in a group",
  );
  expect(
    shown?.records.find(({ kind }) => kind === "Place in a group")?.name,
  ).toBe("Ivo in The crew");
  expect(shown?.records.map(({ kind }) => kind)).toContain("Organization");

  await w.command({ type: "addFolder", id: "o", name: "Box", parentId: null });
  await w.command({ type: "addReaderQuestion", id: "r", question: "Who?" });
  await w.command({
    type: "addEvent",
    id: "e",
    label: "The wreck",
    summary: "",
  });
  expect((await w.describe())?.summary).toStartWith("2 articles, 1 event, ");
  await w.command({ type: "addCount", id: "c", label: "Oars", notes: "" });
  expect((await w.describe())?.summary).toBe(
    "2 articles, 1 event, 1 fact, 1 motivation and 4 more",
  );
});

test("says what an event is part of, and the world's eras, in words", async () => {
  const w = await world();
  for (const [id, label] of [
    ["war", "The war"],
    ["siege", "The siege"],
  ] as const)
    await w.command({ type: "addEvent", id, label, summary: "" }, w.storage);
  await w.command({
    type: "setEventParent",
    event: "siege",
    parentEventId: "war",
  });
  await w.command({
    type: "setEraConfig",
    eras: [
      {
        id: "bt",
        label: "BT",
        name: "Before Tide",
        direction: "backward",
        epoch: 0,
      },
      {
        id: "at",
        label: "AT",
        name: "After Tide",
        direction: "forward",
        epoch: 0,
        present: 212,
      },
    ],
  });
  const shown = await w.describe();
  expect(shown?.summary).toBe("1 event and story time");
  const record = (key: string) =>
    shown?.records.find((each) => each.key === `storyRecords/${key}`);
  expect(record("event/siege")).toMatchObject({
    name: "The siege",
    kind: "Event",
    parts: [{ label: "Part of", before: null, after: "The war" }],
  });
  expect(record("eraConfig")).toMatchObject({
    name: "The world's eras",
    kind: "Eras",
    did: "added",
  });
  const said = record("eraConfig")
    ?.parts.map(({ after }) => after)
    .join("\n");
  expect(said).toContain(
    "BT, Before Tide: counts back from year 0, so 1 BT is year -1\nAT, After Tide:",
  );
  expect(said).toContain("it is now 212 AT");
});

test("shows what the eras were and what they are", async () => {
  const w = await world();
  const eras = (epoch: number): StoryCommand => ({
    type: "setEraConfig",
    eras: [{ id: "a", label: "AT", name: "Tide", direction: "forward", epoch }],
  });
  await w.command(eras(0), w.storage);
  await w.command(eras(50));
  expect((await w.describe())?.records[0]?.parts).toEqual([
    {
      key: "data:eras",
      label: "Eras",
      before: "AT, Tide: counts on from year 0, so 1 AT is year 1",
      after: "AT, Tide: counts on from year 50, so 1 AT is year 51",
    },
  ]);
});

test("history names relationships, state, Etudes and their links", async () => {
  const w = await world();
  for (const id of ["Ada", "Jo"])
    await w.command(
      { type: "addActor", id, name: id, kind: "person", notes: "" },
      w.storage,
    );
  const from = { kind: "actor", id: "Ada" } as const,
    to = { kind: "actor", id: "Jo" } as const;
  await w.command({
    type: "setRelationship",
    id: "r",
    from,
    to,
    kind: "mentors",
    note: "",
  });
  await w.command({
    type: "setEntityState",
    id: "s",
    subject: to,
    attribute: "status",
    value: "ready",
  });
  await w.command({
    type: "setEtude",
    id: "e",
    title: "Training",
    summary: "",
    scope: "story",
  });
  await w.command({ type: "setEtudeLink", etudeId: "e", target: to });
  const records = (await w.describe())?.records;
  for (const [key, kind, name] of [
    ["relationship/r", "Relationship", "Ada mentors Jo"],
    ["entityState/actor/Jo/status/baseline", "State", "Jo: status"],
    ["etude/e", "Etude", "Training"],
    ["etudeLink/e/actor/Jo", "Etude link", "Training: Jo"],
  ])
    expect(records?.find((r) => r.key === `storyRecords/${key}`)).toMatchObject(
      { kind, name },
    );
});

test("changing only a relationship predicate shows both verbs", async () => {
  const w = await world();
  for (const id of ["a", "b"])
    await w.command(
      { type: "addEvent", id, label: id, summary: "" },
      w.storage,
    );
  const tie = {
    type: "setRelationship",
    id: "tie",
    from: { kind: "event", id: "a" },
    to: { kind: "event", id: "b" },
    kind: "echoes",
    note: "",
  } as const;
  await w.command(tie, w.storage);
  await w.command({ ...tie, kind: "precedes" });
  expect((await w.describe())?.records[0]?.parts).toEqual([
    {
      key: "data:kind",
      label: "Relationship",
      before: "echoes",
      after: "precedes",
    },
  ]);
});

test("names an event's details, what a scene relies on and a trajectory", async () => {
  const w = await world();
  const { storage } = w;
  const etude = {
    type: "setEtude",
    id: "rot",
    title: "Rot",
    summary: "",
    scope: "world",
  } as const;
  for (const command of [
    { type: "addFact", id: "lamp", text: "The lamp was out.", about: [] },
    { type: "addEvent", id: "e", label: "The wreck", summary: "" },
    { type: "addScene", id: "s", title: "Arrival", summary: "" },
    etude,
  ] satisfies StoryCommand[])
    await w.command(command, storage);
  const lamp = { kind: "fact", id: "lamp" } as const;
  await w.command({
    type: "setEventDetails",
    id: "e",
    tags: ["loss", "sea"],
    location: lamp,
    canon: true,
  });
  await w.command({ type: "setSceneReliesOn", id: "s", refs: [lamp] });
  await w.command({ ...etude, trajectory: "The piles give way." });
  const parts = Object.fromEntries(
    (await w.describe())?.records.map(({ key, parts }) => [
      key,
      parts.map(({ label, after }) => [label, after]),
    ]) ?? [],
  );
  expect(parts).toEqual({
    "storyRecords/event/e": expect.arrayContaining([
      ["Tags", "loss, sea"],
      ["Location", "The lamp was out."],
      ["Fixed in canon", "Yes"],
    ]),
    "storyRecords/scene/s": [["Relies on", "The lamp was out."]],
    "storyRecords/etude/rot": [["Trajectory", "The piles give way."]],
  });
});
