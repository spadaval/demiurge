/**
 * Beats as story records: the commands on them, and that nothing which writes
 * a scene or the whole story loses one. How older beats move is in
 * `app/scene-beats.test.ts`, `undo/beats.test.ts` and
 * `sync/combine/beats.test.ts` as well as here.
 */
import { describe, expect, test } from "bun:test";
import { createMemoryStorage } from "../storage/memory";
import type { JsonValue, StorageAdapter } from "../storage/types";
import {
  beatsAnnotationId,
  loadBeats,
  PASSAGE_BEATS_KIND,
} from "./beats-migration";
import { applyStoryCommands, type StoryCommand } from "./commands";
import {
  addSceneWithDocument,
  executeStoryCommand,
  executeStoryCommands,
  loadStory,
  saveStory,
  storyFromRecords,
  storyToRecords,
} from "./store";
import {
  beatsOfScene,
  newStory,
  parseStory,
  type Ref,
  type Story,
  serializeStory,
} from "./story";
import { activeStory } from "./trash";

const edited = (story: Story, ...commands: StoryCommand[]) =>
  applyStoryCommands(story, commands)._unsafeUnwrap().story;
const refusal = (story: Story, command: StoryCommand) =>
  applyStoryCommands(story, [command])._unsafeUnwrapErr().message;
const add = (sceneId: string, id: string, index?: number): StoryCommand => ({
  type: "addBeat",
  sceneId,
  id,
  name: id,
  summary: `About ${id}`,
  purpose: "",
  ...(index === undefined ? {} : { index }),
});
const on = { sceneId: "s", id: "x" } as const;
const lamp: Ref = { kind: "fact", id: "lamp" };
const X: Ref = { kind: "beat", sceneId: "s", id: "x" };

const story = edited(
  newStory("A harbour"),
  { type: "addActor", id: "mara", name: "Mara", kind: "person", notes: "" },
  { type: "addEvent", id: "wreck", label: "The wreck", summary: "" },
  {
    type: "addDrive",
    id: "home",
    actorId: "mara",
    want: "home",
    stakes: "",
    method: "",
  },
  { type: "addFact", id: "lamp", text: "The lamp was out.", about: [] },
  { type: "addScene", id: "s", title: "Arrival", summary: "" },
  { type: "addScene", id: "t", title: "Storm", summary: "" },
  { type: "addBook", id: "book", title: "One" },
  { type: "addChapter", id: "ch", title: "One", bookId: "book" },
  add("s", "x"),
  add("s", "y"),
  add("t", "x"),
);
const order = (of: Story, scene = "s") =>
  beatsOfScene(of, scene).map(({ id }) => id);

describe("beat commands", () => {
  test("add at a place, change, move and remove, keyed by scene and ID", () => {
    const made = edited(
      story,
      add("s", "n", 1),
      { type: "moveBeat", ...on, index: 2 },
      { type: "setBeat", ...on, name: "Knock", learns: "It is dark." },
    );
    expect(order(made)).toEqual(["n", "y", "x"]);
    expect(made.scenes[0]?.beats).toEqual(["n", "y", "x"]);
    expect(beatsOfScene(made, "s")[2]).toMatchObject({
      name: "Knock",
      summary: "About x",
      learns: "It is dark.",
    });
    // The other scene's beat has the same ID and is another beat.
    expect(beatsOfScene(made, "t")).toEqual(beatsOfScene(story, "t"));
    const gone = edited(made, { type: "removeBeat", ...on });
    expect(order(gone)).toEqual(["n", "y"]);
    expect(order(gone, "t")).toEqual(["x"]);
  });

  test("refuse a beat or scene that isn't there, and an ID in use", () => {
    expect(refusal(story, add("s", "x"))).toContain("x");
    expect(refusal(story, add("nowhere", "x"))).toContain("nowhere");
    expect(
      refusal(story, { type: "removeBeat", sceneId: "t", id: "y" }),
    ).toContain("y");
    expect(
      refusal(story, {
        type: "setBeatLinks",
        ...on,
        how: "reveals",
        refs: [{ kind: "fact", id: "none" }],
      }),
    ).toContain("none");
  });

  test("typed links go with what they name", () => {
    const linked = edited(
      story,
      { type: "setBeatLinks", ...on, how: "reveals", refs: [lamp] },
      { type: "setBeatEvents", ...on, depicts: ["wreck"] },
      { type: "setBeatPressures", ...on, pressures: ["home"] },
    );
    expect(beatsOfScene(linked, "s")[0]).toMatchObject({
      reveals: [lamp],
      depicts: ["wreck"],
      pressures: ["home"],
    });
    const [bare] = beatsOfScene(
      edited(
        linked,
        { type: "removeFact", id: "lamp" },
        { type: "removeEvent", id: "wreck" },
        { type: "removeDrive", id: "home" },
      ),
      "s",
    );
    for (const field of ["reveals", "depicts", "pressures"])
      expect(bare).not.toHaveProperty(field);
    // What names a beat lets go of it too.
    const named = edited(story, {
      type: "setSceneReliesOn",
      id: "t",
      refs: [X],
    });
    expect(named.scenes[1]?.reliesOn).toEqual([X]);
    expect(
      edited(named, { type: "removeBeat", ...on }).scenes[1],
    ).not.toHaveProperty("reliesOn");
  });
});

/** Every command that writes a scene, or the list of them. */
const SCENE_WRITES: readonly StoryCommand[] = [
  { type: "updateScene", id: "s", title: "Later", summary: "New" },
  { type: "moveScene", id: "s", index: 1 },
  { type: "moveScene", id: "s", index: 0, bookId: "book", chapterId: "ch" },
  { type: "setSceneActors", id: "s", actors: ["mara"] },
  { type: "setSceneViewpoint", id: "s", actor: "mara" },
  { type: "setSceneDocument", id: "s", documentId: "doc" },
  { type: "setSceneChapter", id: "s", book: "book", chapter: "ch" },
  { type: "setSceneEvents", id: "s", depicts: ["wreck"] },
  { type: "setScenePressures", id: "s", pressures: ["home"] },
  { type: "setSceneLinks", id: "s", how: "reveals", refs: [lamp] },
  { type: "setSceneReliesOn", id: "s", refs: [lamp] },
  { type: "removeEvent", id: "wreck" },
  { type: "removeDrive", id: "home" },
  { type: "removeFact", id: "lamp" },
  { type: "removeChapter", id: "ch" },
  { type: "removeBook", id: "book" },
];

describe("a scene keeps its beats and their order", () => {
  const moved = edited(
    story,
    { type: "moveBeat", ...on, index: 1 },
    { type: "setSceneChapter", id: "s", book: "book", chapter: "ch" },
    { type: "setSceneEvents", id: "s", depicts: ["wreck"] },
    { type: "setScenePressures", id: "s", pressures: ["home"] },
  );
  const kept = (after: Story) => {
    expect(after.scenes.find(({ id }) => id === "s")?.beats).toEqual([
      "y",
      "x",
    ]);
    expect(beatsOfScene(after, "s")).toEqual(beatsOfScene(moved, "s"));
  };
  for (const [index, command] of SCENE_WRITES.entries())
    test(`through ${command.type} (${index})`, () =>
      kept(edited(moved, command)));

  test("in Trash, where they are hidden with it, and back", () => {
    const trashed = edited(moved, { type: "removeScene", id: "s" });
    kept(trashed);
    expect(activeStory(trashed).beats.map(({ sceneId }) => sceneId)).toEqual([
      "t",
    ]);
    kept(edited(trashed, { type: "restoreScene", id: "s" }));
  });

  test("as text and as rows", async () => {
    kept(parseStory(serializeStory(moved))._unsafeUnwrap());
    const rows = storyToRecords(moved)._unsafeUnwrap();
    expect(
      rows.filter(({ kind }) => kind === "beat").map(({ id }) => id),
    ).toEqual(["beat/s/x", "beat/s/y", "beat/t/x"]);
    kept(storyFromRecords(rows)._unsafeUnwrap());
    const storage = createMemoryStorage();
    (await saveStory(storage, moved, 1))._unsafeUnwrap();
    kept((await loadStory(storage))._unsafeUnwrap());
  });
});

describe("beats from before they were records", () => {
  const old = (id: string) => ({
    id,
    name: id,
    summary: `About ${id}`,
    purpose: "",
    learns: `${id} is learned`,
    holdsBack: "",
    createdAt: 1,
    updatedAt: 1,
  });
  const world = async (...scenes: string[]) => {
    const storage: StorageAdapter = createMemoryStorage();
    for (const id of scenes) {
      (
        await addSceneWithDocument(storage, {
          id,
          title: id,
          content: [{ type: "p", id: `${id}-a`, children: [{ text: "" }] }],
          updatedAt: 1,
        })
      )._unsafeUnwrap();
      await annotate(storage, id, [old("x"), old("y")]);
    }
    return storage;
  };
  const annotate = async (
    storage: StorageAdapter,
    id: string,
    beats: unknown,
  ) =>
    (
      await storage.annotations.save({
        id: beatsAnnotationId(id),
        documentId: id,
        kind: PASSAGE_BEATS_KIND,
        data: {
          version: 1,
          beats,
          anchors: { [`${id}-a`]: "y" },
        } as unknown as JsonValue,
        updatedAt: 1,
      })
    )._unsafeUnwrap();
  const read = async (storage: StorageAdapter) =>
    (await loadBeats(storage, loadStory))._unsafeUnwrap();
  const everything = async (storage: StorageAdapter) => {
    const { active } = (await storage.versions.list())._unsafeUnwrap();
    return (await storage.versions.state(active))._unsafeUnwrap();
  };
  const legacy = async (storage: StorageAdapter, id: string) =>
    (await storage.annotations.load(beatsAnnotationId(id)))._unsafeUnwrap()
      .data as unknown as { beats: unknown[]; anchors: object };

  test("are read with the scene, and reading writes nothing", async () => {
    const storage = await world("s", "t");
    const before = await everything(storage);
    const shown = await read(storage);
    expect(order(shown)).toEqual(["x", "y"]);
    expect(order(shown, "t")).toEqual(["x", "y"]);
    expect(beatsOfScene(shown, "s")[0]).toMatchObject({
      sceneId: "s",
      learns: "x is learned",
    });
    expect((await loadStory(storage))._unsafeUnwrap().beats).toEqual([]);
    expect(await everything(storage)).toEqual(before);
  });

  test("stay where they are while other things of the scene change", async () => {
    const storage = await world("s");
    (
      await executeStoryCommands(storage, [
        { type: "updateScene", id: "s", title: "Renamed" },
        { type: "addScene", id: "u", title: "", summary: "" },
        { type: "moveScene", id: "s", index: 1 },
      ])
    )._unsafeUnwrap();
    expect((await loadStory(storage))._unsafeUnwrap().beats).toEqual([]);
    expect((await legacy(storage, "s")).beats).toHaveLength(2);
    expect(order(await read(storage))).toEqual(["x", "y"]);
  });

  test("move when a command changes one, only in that scene", async () => {
    const storage = await world("s", "t");
    (await executeStoryCommand(storage, add("s", "n", 1)))._unsafeUnwrap();
    (
      await executeStoryCommand(storage, { type: "removeBeat", ...on })
    )._unsafeUnwrap();
    const stored = (await loadStory(storage))._unsafeUnwrap();
    expect(order(stored)).toEqual(["n", "y"]);
    expect(beatsOfScene(stored, "s")[1]).toMatchObject({
      learns: "y is learned",
    });
    expect(order(stored, "t")).toEqual([]);
    expect(await legacy(storage, "s")).toMatchObject({
      beats: [],
      anchors: { "s-a": "y" },
    });
    expect((await legacy(storage, "t")).beats).toHaveLength(2);
    expect(order(await read(storage), "t")).toEqual(["x", "y"]);
  });

  test("a command that is refused moves nothing", async () => {
    const storage = await world("s");
    const before = await everything(storage);
    expect((await executeStoryCommand(storage, add("s", "x"))).isErr()).toBe(
      true,
    );
    expect(await everything(storage)).toEqual(before);
  });
});
