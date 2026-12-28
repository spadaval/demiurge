import { describe, expect, test } from "bun:test";
import { ninefoldStory } from "../demo/ninefold-story";
import { applyStoryCommands, type StoryCommand } from "./commands";
import {
  allEventChanges,
  type ChangePart,
  changesOf,
  eventChanges,
  startingStates,
} from "./event-changes";
import { longTypedStory } from "./fixtures/long-story";
import { type EntityState, newStory, type Ref, type Story } from "./story";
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

const words = (story: Story, parts: readonly ChangePart[]) =>
  parts
    .map((part) =>
      part.kind === "ref"
        ? refLabel(story, part.ref)
        : part.kind === "etude"
          ? part.title
          : part.text,
    )
    .join(" ");

/** Each change of an event as the page says it. */
const said = (story: Story, id: string) =>
  eventChanges(activeStory(story), id).map(({ parts, note }) =>
    [words(story, parts), ...(note === "" ? [] : [`(${note})`])].join(" "),
  );

const actor = (id: string): Ref => ({ kind: "actor", id });
const LENS: Ref = { kind: "object", id: "Astrolabe" };
/** The same as the page of one thing says it, by event. */
const own = (story: Story, subject: Ref) =>
  Object.fromEntries(
    [...changesOf(activeStory(story), subject)].map(([event, list]) => [
      event,
      list.map(({ parts }) => words(story, parts)),
    ]),
  );
/** Its verbs with the colour each is in. */
const tones = (story: Story, id: string) =>
  eventChanges(activeStory(story), id).flatMap(({ parts }) =>
    parts.flatMap((part) =>
      part.kind === "verb" ? [`${part.text}: ${part.tone}`] : [],
    ),
  );
const lens: StoryCommand = {
  type: "addObject",
  id: "Astrolabe",
  name: "Astrolabe",
  notes: "",
};
let states = 0;
const state = (
  subject: Ref,
  attribute: string,
  value: EntityState["value"],
  event?: string,
  note?: string,
): StoryCommand => ({
  type: "setEntityState",
  id: `state-${++states}`,
  subject,
  attribute,
  value,
  ...(event === undefined ? {} : { event }),
  ...(note === undefined ? {} : { note }),
});
/** `oath` is before `breach`. */
const inOrder: StoryCommand = {
  type: "constrain",
  id: "order",
  a: "oath",
  relation: "before",
  b: "breach",
};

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

describe("ties", () => {
  const tie = (inverseKind?: string): StoryCommand => ({
    type: "setRelationship",
    id: "tie",
    from: actor("Sena"),
    to: actor("Oren"),
    kind: "mentors",
    ...(inverseKind === undefined ? {} : { inverseKind }),
    note: "",
    since: "oath",
    until: "breach",
  });

  test("each end reads it in its own direction", () => {
    const story = base(person("Oren"), tie("mentored by"));
    expect(own(story, actor("Sena"))).toEqual({
      oath: ["mentors Oren"],
      breach: ["no longer mentors Oren"],
    });
    expect(own(story, actor("Oren"))).toEqual({
      oath: ["mentored by Sena"],
      breach: ["no longer mentored by Sena"],
    });
    expect(said(story, "oath")).toEqual(["Sena now mentors Oren"]);
    expect(said(story, "breach")).toEqual(["Sena no longer mentors Oren"]);
  });

  test("one with no inverse reads the same from both ends", () => {
    const story = base(person("Oren"), {
      ...tie(),
      kind: "sibling of",
    } as StoryCommand);
    expect(own(story, actor("Sena")).oath).toEqual(["sibling of Oren"]);
    expect(own(story, actor("Oren")).oath).toEqual(["sibling of Sena"]);
  });
});

describe("states", () => {
  test("a thing changes hands at both ends, and says so on its own page", () => {
    const story = base(
      person("Oren"),
      lens,
      inOrder,
      state(LENS, "heldBy", actor("Oren")),
      state(LENS, "heldBy", actor("Sena"), "oath"),
      state(LENS, "heldBy", "nobody", "breach"),
    );
    expect(said(story, "oath")).toEqual([
      "Sena obtained Astrolabe",
      "Oren lost Astrolabe",
    ]);
    expect(tones(story, "oath")).toEqual(["obtained: good", "lost: danger"]);
    expect(said(story, "breach")).toEqual(["Sena lost Astrolabe"]);
    expect(own(story, actor("Sena"))).toEqual({
      oath: ["obtained Astrolabe"],
      breach: ["lost Astrolabe"],
    });
    expect(own(story, actor("Oren"))).toEqual({ oath: ["lost Astrolabe"] });
    expect(own(story, LENS)).toEqual({
      oath: ["obtained by Sena", "lost by Oren"],
      breach: ["lost by Sena"],
    });
  });

  test("nobody is said to lose it when the order of events doesn't tell who had it", () => {
    const story = base(
      person("Oren"),
      lens,
      state(LENS, "heldBy", actor("Oren"), "breach"),
      state(LENS, "heldBy", actor("Sena"), "oath"),
    );
    expect(said(story, "oath")).toEqual(["Sena obtained Astrolabe"]);
    expect(said(story, "breach")).toEqual(["Oren obtained Astrolabe"]);
  });

  test("someone who already had it keeps it", () => {
    const story = base(
      lens,
      state(LENS, "heldBy", actor("Sena")),
      state(LENS, "heldBy", actor("Sena"), "oath"),
    );
    expect(said(story, "oath")).toEqual(["Sena kept Astrolabe"]);
  });

  test("where someone went, and how they fared", () => {
    const story = base(
      { type: "addEntity", id: "Quay", kind: "place", name: "Quay", notes: "" },
      state(actor("Sena"), "location", { kind: "entity", id: "Quay" }, "oath"),
      state(actor("Sena"), "location", "the open sea", "breach"),
      state(actor("Sena"), "status", "worsened: frostbitten hand", "oath"),
      state(actor("Wardens"), "status", "recovered", "oath", "the siege debt"),
      state(actor("Wardens"), "status", "disbanded", "breach"),
      state(actor("Sena"), "status", "wounded", "breach"),
      state(actor("Sena"), "title", "Harbormaster", "breach"),
    );
    expect(own(story, actor("Sena"))).toEqual({
      oath: ["relocated to Quay", "worsened frostbitten hand"],
      breach: [
        "relocated to the open sea",
        "wounded",
        "became Harbormaster in title",
      ],
    });
    expect(own(story, actor("Wardens"))).toEqual({
      oath: ["recovered the siege debt"],
      breach: ["disbanded"],
    });
    expect(own(story, { kind: "entity", id: "Quay" })).toEqual({
      oath: ["reached by Sena"],
    });
    expect(said(story, "oath")).toEqual([
      "Sena relocated to Quay",
      "Sena worsened frostbitten hand",
      "Wardens recovered (the siege debt)",
    ]);
    expect(tones(story, "oath")).toEqual([
      "relocated to: neutral",
      "worsened: danger",
      "recovered: good",
    ]);
    expect(tones(story, "breach")).toEqual([
      "relocated to: neutral",
      "became: neutral",
      "disbanded: neutral",
      "became: neutral",
      "wounded: danger",
      "became: neutral",
      "in title: neutral",
    ]);
  });

  test("what was so before any event turns at none, and is said apart", () => {
    const story = base(
      lens,
      state(LENS, "heldBy", actor("Sena")),
      state(actor("Sena"), "location", "the quay"),
      state(actor("Sena"), "status", "wounded"),
      state(actor("Sena"), "title", "Warden"),
    );
    const start = (subject: Ref) =>
      startingStates(story, subject).map(({ parts }) => words(story, parts));
    expect(own(story, actor("Sena"))).toEqual({});
    expect(start(actor("Sena"))).toEqual([
      "had Astrolabe",
      "at the quay",
      "wounded",
      "Warden in title",
    ]);
    expect(start(LENS)).toEqual(["held by Sena"]);
  });
});

describe("Etudes", () => {
  const etude = (outcome?: "resolved" | "abandoned"): StoryCommand => ({
    type: "setEtude",
    id: "quiet",
    title: "The Quiet Subsidence",
    summary: "",
    scope: "world",
    since: "oath",
    until: "breach",
    ...(outcome ? { outcome } : {}),
  });

  test("whoever is linked with one enters and resolves it", () => {
    const story = base(etude(), {
      type: "setEtudeLink",
      etudeId: "quiet",
      target: actor("Sena"),
    });
    expect(own(story, actor("Sena"))).toEqual({
      oath: ["entered The Quiet Subsidence"],
      breach: ["resolved The Quiet Subsidence"],
    });
    expect(own(story, actor("Wardens"))).toEqual({});
    expect(tones(story, "oath")).toEqual(["entered: arc"]);
    expect(said(story, "breach")).toEqual(["resolved The Quiet Subsidence"]);
    expect(said(base(etude("abandoned")), "breach")).toEqual([
      "abandoned The Quiet Subsidence",
    ]);
  });

  test("a Story one turns at no event, whatever it named as a World one", () => {
    const link: StoryCommand = {
      type: "setEtudeLink",
      etudeId: "quiet",
      target: actor("Sena"),
    };
    const story = base(etude(), link, {
      ...(etude() as Extract<StoryCommand, { type: "setEtude" }>),
      scope: "story",
    });
    expect(own(story, actor("Sena"))).toEqual({});
    expect(said(story, "oath")).toEqual([]);
    expect(said(story, "breach")).toEqual([]);
  });
});

test("a page's own words for joining, learning and wanting", () => {
  const story = base(
    { type: "addFact", id: "gate", text: "the gate is open", about: [] },
    {
      type: "addMembership",
      id: "m",
      member: "Sena",
      group: "Wardens",
      since: "oath",
      until: "breach",
    },
    {
      type: "addKnowledge",
      id: "k",
      actor: "Sena",
      how: "knows",
      what: { kind: "fact", id: "gate" },
      since: "oath",
    },
    drive("keep the peace", "Sena"),
    { type: "setDriveOrigins", id: "keep the peace", origins: ["oath"] },
  );
  expect(own(story, actor("Sena"))).toEqual({
    oath: [
      "joined Wardens",
      "learned the gate is open",
      "pursuing keep the peace",
    ],
    breach: ["left Wardens"],
  });
  expect(own(story, actor("Wardens"))).toEqual({
    oath: ["joined by Sena"],
    breach: ["left by Sena"],
  });
});

test("what every event turns is what each turns when asked alone", () => {
  for (const each of [ninefoldStory(), longTypedStory(20, 3)]) {
    const all = allEventChanges(each);
    for (const { id } of each.timeline.events)
      expect(all.get(id) ?? []).toEqual(eventChanges(each, id));
    expect([...all.values()].flat().length).toBeGreaterThan(0);
  }
});
