/**
 * A scene reads as linked to what its beats link (`story/scene-links.ts`),
 * and nothing that writes to it may store those links as its own.
 */
import { describe, expect, test } from "bun:test";
import { asWritten } from "~/story/as-written";
import { applyStoryCommands, type StoryCommand } from "~/story/commands";
import { storyWithBeatLinks } from "~/story/scene-links";
import { sceneOfDocument } from "~/story/scenes";
import { newStory, type Ref, type Scene, type Story } from "~/story/story";
import { activeStory } from "~/story/trash";
import { planWrite } from "~/story/write";
import { WRITE } from "~/story/write-schema";
import {
  linkArticleCommand,
  sceneArticleLinks,
  unlinkArticleCommands,
} from "./sources-model";

type ArticleRef = Parameters<typeof linkArticleCommand>[2];

const lamp: ArticleRef = { kind: "object", id: "lamp" };
const key: ArticleRef = { kind: "object", id: "key" };
const secret: Ref = { kind: "fact", id: "secret" };

const after = (story: Story, commands: readonly StoryCommand[]) =>
  applyStoryCommands(story, commands)._unsafeUnwrap().story;

const inBeat = { sceneId: "s", id: "b" };
/** The scene plants the key itself; its beat has a link of every kind. */
const base = after(newStory("", 1), [
  { type: "addObject", id: "lamp", name: "The lamp", notes: "" },
  { type: "addObject", id: "key", name: "The key", notes: "" },
  { type: "addFact", id: "secret", text: "Mara did it", about: [] },
  { type: "addActor", id: "mara", name: "Mara", kind: "person", notes: "" },
  { type: "addEvent", id: "dusk", label: "Dusk", summary: "" },
  {
    type: "addDrive",
    id: "hide",
    actorId: "mara",
    want: "Hide",
    stakes: "",
    method: "",
  },
  { type: "addScene", id: "s", title: "S", summary: "" },
  { type: "setSceneDocument", id: "s", documentId: "doc" },
  { type: "setSceneLinks", id: "s", how: "plants", refs: [key] },
  { type: "addBeat", ...inBeat, name: "B", summary: "", purpose: "" },
  { type: "setBeatEvents", ...inBeat, depicts: ["dusk"] },
  { type: "setBeatPressures", ...inBeat, pressures: ["hide"] },
  ...(
    [
      "reveals",
      "implies",
      "withholds",
      "plants",
      "paysOff",
      "reliesOn",
    ] as const
  ).map(
    (how): StoryCommand => ({
      type: "setBeatLinks",
      ...inBeat,
      how,
      refs: [how === "reveals" || how === "withholds" ? secret : lamp],
    }),
  ),
]);

const linksOf = (story: Story) => {
  const { depicts, pressures, reveals, implies, withholds, ...rest } = story
    .scenes[0] as Scene;
  const { plants, paysOff, reliesOn } = rest;
  return {
    depicts,
    pressures,
    reveals,
    implies,
    withholds,
    plants,
    paysOff,
    reliesOn,
  };
};
const own = linksOf(base);

/** The scene as Details gets it. */
const shown = (story: Story) => {
  const found = sceneOfDocument(activeStory(story), "doc");
  if (!found) throw new Error("no scene");
  return found;
};

test("the beat's links do count for the scene as it is read", () => {
  const read = storyWithBeatLinks(base).scenes[0];
  expect(read?.plants).toEqual([key, lamp]);
  expect(read?.depicts).toEqual(["dusk"]);
  expect(own.plants).toEqual([key]);
  expect(own.reliesOn).toBeUndefined();
});

describe("Details", () => {
  test("gets the stored scene, whichever story it is asked of", () => {
    expect(shown(base)).toBe(base.scenes[0] as Scene);
    expect(sceneArticleLinks(base, shown(base)).map((l) => l.key)).toEqual([
      "object:key",
    ]);
  });

  test("links an article without the beats' links", () => {
    for (const how of [
      "reveals",
      "implies",
      "withholds",
      "plants",
      "paysOff",
    ] as const) {
      const command = linkArticleCommand(base, shown(base), lamp, how);
      if (!command) throw new Error(`no command for ${how}`);
      expect(linksOf(after(base, [command]))).toEqual({
        ...own,
        [how]: [...own[how], lamp],
      });
    }
    const mara: ArticleRef = { kind: "actor", id: "mara" };
    for (const how of ["actor", "viewpoint"] as const) {
      const command = linkArticleCommand(base, shown(base), mara, how);
      if (!command) throw new Error(`no command for ${how}`);
      expect(linksOf(after(base, [command]))).toEqual(own);
    }
  });

  test("unlinks an article without the beats' links", () => {
    const commands = unlinkArticleCommands(base, shown(base), key);
    expect(linksOf(after(base, commands))).toEqual({ ...own, plants: [] });
    // Only a beat links the lamp, so the scene has nothing to take out.
    expect(unlinkArticleCommands(base, shown(base), lamp)).toEqual([]);
  });
});

test("a write to anything else in the scene leaves its links", () => {
  const writes: StoryCommand[] = [
    { type: "updateScene", id: "s", title: "T", summary: "New" },
    { type: "setSceneViewpoint", id: "s", actor: "mara" },
    { type: "setSceneActors", id: "s", actors: ["mara"] },
    { type: "setSceneMetadata", id: "s", tags: ["wet"] },
    { type: "setSceneDocument", id: "s", documentId: "other" },
  ];
  for (const command of writes)
    expect(linksOf(after(base, [command]))).toEqual(own);
});

describe("the co-author's write", () => {
  const write = (args: unknown) =>
    after(
      base,
      planWrite(base, WRITE.parse(args, "")._unsafeUnwrap())._unsafeUnwrap()
        .commands,
    );

  test("of one field leaves the scene's links", () => {
    const next = write({ scenes: [{ ref: "scene:s", summary: "New" }] });
    expect(next.scenes[0]?.summary).toBe("New");
    expect(linksOf(next)).toEqual(own);
  });

  test("of the record as it was read back stores nothing new", () => {
    const read = asWritten(base, { kind: "scene", id: "s" });
    expect(linksOf(write({ scenes: [read?.record] }))).toEqual(own);
  });

  test("to a beat leaves the scene's links", () => {
    const next = write({
      beats: [{ ref: "beat:s/b", plants: ["object:key"] }],
    });
    expect(next.beats[0]?.plants).toEqual([key]);
    expect(linksOf(next)).toEqual(own);
  });
});
