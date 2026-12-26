import { describe, expect, test } from "bun:test";
import { applyStoryCommands, type StoryCommand } from "./commands";
import { eventChanges } from "./event-changes";
import { newStory, type Story } from "./story";
import { refLabel } from "./touches";
import { activeStory } from "./trash";

const event = (id: string): StoryCommand => ({
  type: "addEvent",
  id,
  label: id,
  summary: "",
});
const person = (
  id: string,
  kind: "person" | "organization" = "person",
): StoryCommand => ({ type: "addActor", id, name: id, kind, notes: "" });
const drive = (id: string, actorId: string | null): StoryCommand => ({
  type: "addDrive",
  id,
  actorId,
  want: id,
  stakes: "",
  method: "",
});

const base = (...commands: StoryCommand[]): Story =>
  applyStoryCommands(newStory("", 1), [
    event("oath"),
    event("breach"),
    person("Sena"),
    person("Wardens", "organization"),
    ...commands,
  ])._unsafeUnwrap().story;

/** Each change of an event as the page says it. */
const said = (story: Story, id: string) =>
  eventChanges(activeStory(story), id).map(({ parts, note }) =>
    [
      ...parts.map((part) =>
        part.kind === "ref" ? refLabel(story, part.ref) : part.text,
      ),
      ...(note === "" ? [] : [`(${note})`]),
    ].join(" "),
  );

describe("eventChanges", () => {
  test("someone joins a group at one event and leaves it at another", () => {
    const story = base({
      type: "addMembership",
      id: "m",
      member: "Sena",
      group: "Wardens",
      since: "oath",
      until: "breach",
    });
    expect(said(story, "oath")).toEqual(["Sena joined Wardens"]);
    expect(said(story, "breach")).toEqual(["Sena left Wardens"]);
  });

  test("knowledge and belief begin and end, also of the event itself", () => {
    const fact = { kind: "fact", id: "gate" } as const;
    const story = base(
      { type: "addFact", id: "gate", text: "the gate is open", about: [] },
      {
        type: "addKnowledge",
        id: "k",
        actor: "Sena",
        how: "knows",
        what: fact,
        since: "oath",
        until: "breach",
      },
      {
        type: "addKnowledge",
        id: "b",
        actor: "Wardens",
        how: "believes",
        what: fact,
        since: "oath",
        until: "breach",
      },
      {
        type: "addKnowledge",
        id: "self",
        actor: "Sena",
        how: "knows",
        what: { kind: "event", id: "breach" },
        since: "breach",
      },
      {
        type: "addKnowledge",
        id: "always",
        actor: "Wardens",
        how: "knows",
        what: { kind: "event", id: "breach" },
      },
    );
    expect(said(story, "oath")).toEqual([
      "Sena learned the gate is open",
      "Wardens began to believe the gate is open",
    ]);
    // What was always known turns at no event.
    expect(said(story, "breach")).toEqual([
      "Sena no longer knew the gate is open",
      "Wardens stopped believing the gate is open",
      "Sena learned this",
    ]);
  });

  test("a motivation begins and turns, whoever's it is", () => {
    const turn = (
      id: string,
      how: "satisfied" | "renounced" | "replaced" | "flipped",
      into?: string,
    ): StoryCommand => ({
      type: "addDriveTurn",
      drive: id,
      how,
      at: "breach",
      ...(into === undefined ? {} : { into }),
      note: how === "renounced" ? "Too late" : "",
    });
    const story = base(
      drive("keep the peace", "Sena"),
      drive("hold the wall", "Sena"),
      drive("serve", "Sena"),
      drive("flee", "Sena"),
      drive("a truce", null),
      { type: "setDriveOrigins", id: "keep the peace", origins: ["oath"] },
      { type: "setDriveOrigins", id: "a truce", origins: ["oath"] },
      turn("keep the peace", "renounced"),
      turn("hold the wall", "satisfied"),
      turn("serve", "flipped", "flee"),
      turn("flee", "replaced", "serve"),
      turn("a truce", "satisfied"),
    );
    expect(said(story, "oath")).toEqual([
      "Sena began pursuing keep the peace",
      "a truce began",
    ]);
    expect(said(story, "breach")).toEqual([
      "Sena gave up keep the peace (Too late)",
      "Sena fulfilled hold the wall",
      "Sena turned serve into flee",
      "Sena replaced flee with serve",
      "a truce was fulfilled",
    ]);
  });

  test("each has a key of its own, and one that names what is gone is left out", () => {
    const story = base(
      {
        type: "addMembership",
        id: "m",
        member: "Sena",
        group: "Wardens",
        since: "oath",
        until: "oath",
      },
      drive("keep the peace", "Sena"),
      { type: "setDriveOrigins", id: "keep the peace", origins: ["oath"] },
    );
    const keys = eventChanges(story, "oath").map(({ key }) => key);
    expect(new Set(keys).size).toBe(3);
    const without = applyStoryCommands(story, [
      { type: "removeActor", id: "Wardens" },
    ])._unsafeUnwrap().story;
    expect(said(without, "oath")).toEqual([
      "Sena began pursuing keep the peace",
    ]);
    expect(eventChanges(story, "breach")).toEqual([]);
  });
});
