import { expect, test } from "bun:test";
import { applyStoryCommand, type StoryCommand } from "./commands";
import { drivesAt } from "./learning";
import { newStory, type Story } from "./story";
import { looseThreads } from "./threads";

const run = (story: Story, ...commands: StoryCommand[]): Story =>
  commands.reduce(
    (current, command) =>
      applyStoryCommand(current, command)._unsafeUnwrap().story,
    story,
  );

const drive = (id: string, want: string, stakes = ""): StoryCommand => ({
  type: "addDrive",
  id,
  actorId: "lew",
  want,
  stakes,
  method: "",
});

const scene = (id: string, title: string): StoryCommand => ({
  type: "addScene",
  id,
  title,
  summary: "",
});

const story = run(
  newStory("A son comes home."),
  { type: "addActor", id: "lew", name: "Lew", kind: "person", notes: "" },
  { type: "addEvent", id: "told", label: "Lew is told", summary: "" },
  { type: "addObject", id: "hook", name: "The sack hook", notes: "" },
  { type: "addObject", id: "key", name: "The barn key", notes: "" },
  scene("dock", "The dock"),
  scene("barn", "The barn"),
  scene("road", "The road"),
  { type: "setSceneEvents", id: "barn", depicts: ["told"] },
  drive("truth", "Learn what happened", "his own name"),
  {
    type: "addDriveTurn",
    drive: "truth",
    how: "satisfied",
    at: "told",
    note: "",
  },
  drive("leave", "Catch the morning bus"),
  drive("old", "Be forgiven"),
  { type: "addDriveTurn", drive: "old", how: "renounced", note: "" },
  {
    type: "setSceneLinks",
    id: "dock",
    how: "plants",
    refs: [
      { kind: "object", id: "hook" },
      { kind: "object", id: "key" },
    ],
  },
  {
    type: "setSceneLinks",
    id: "barn",
    how: "paysOff",
    refs: [{ kind: "object", id: "key" }],
  },
  { type: "addReaderQuestion", id: "who", question: "Who called Lew home?" },
  {
    type: "setReaderQuestionScenes",
    id: "who",
    opensAt: "dock",
    answeredAt: "road",
  },
  { type: "addReaderQuestion", id: "later", question: "Not asked yet?" },
);

test("a want stays alive until the scene after the one that ends it", () => {
  const at = (index: number) => drivesAt(story, index).map((d) => d.id);
  expect(at(0)).toEqual(["truth", "leave"]);
  // It is met here, so the scene still opens with it.
  expect(at(1)).toEqual(["truth", "leave"]);
  expect(at(2)).toEqual(["leave"]);
});

test("loose threads are what is open as a scene ends", () => {
  expect(looseThreads(story, 0)).toEqual([
    "The reader is waiting to learn: Who called Lew home?",
    "Set up in “The dock” and not used yet: The sack hook",
    "Set up in “The dock” and not used yet: The barn key",
    "Lew wants: Learn what happened (at stake: his own name)",
    "Lew wants: Catch the morning bus",
  ]);
  expect(looseThreads(story, 1)).toEqual([
    "The reader is waiting to learn: Who called Lew home?",
    "Set up in “The dock” and not used yet: The sack hook",
    "Lew wants: Catch the morning bus",
  ]);
  expect(looseThreads(story, 2)).toEqual([
    "Set up in “The dock” and not used yet: The sack hook",
    "Lew wants: Catch the morning bus",
  ]);
});
