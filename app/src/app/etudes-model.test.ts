import { describe, expect, test } from "bun:test";
import { applyStoryCommands, type StoryCommand } from "~/story/commands";
import { type Etude, newStory, type Ref, type Story } from "~/story/story";
import { WORLD_FRAME } from "~/time/timeline";
import {
  AT_THE_END,
  etudeEntries,
  etudeFields,
  etudeStatuses,
  eventsOfEtude,
  latestMoment,
  withFields,
} from "./etudes-model";

const event = (id: string, year: number): StoryCommand[] => [
  { type: "addEvent", id, label: id, summary: "" },
  {
    type: "setPosition",
    event: id,
    frame: WORLD_FRAME,
    position: { start: year, end: year + 1 },
  },
];
const scene = (id: string, depicts: string[]): StoryCommand[] => [
  { type: "addScene", id, title: id, summary: "" },
  { type: "setSceneEvents", id, depicts },
];
const etude = (id: string, rest: Partial<Etude> = {}): StoryCommand => ({
  type: "setEtude",
  id,
  title: id,
  summary: "",
  scope: "world",
  ...rest,
});
const link = (etudeId: string, target: Ref): StoryCommand => ({
  type: "setEtudeLink",
  etudeId,
  target,
});
const make = (...commands: StoryCommand[]): Story =>
  applyStoryCommands(newStory("", 1), commands)._unsafeUnwrap().story;

const world = make(
  ...event("sluice", 1),
  ...event("wall", 5),
  ...event("siege", 12),
  ...event("chart", 15),
  ...scene("one", ["wall"]),
  ...scene("two", ["siege"]),
  ...scene("plan", []),
  etude("rot", { since: "sluice", until: "chart" }),
  etude("fog", { since: "chart" }),
  etude("oath", { since: "sluice", until: "wall" }),
  etude("tide"),
  etude("doubt", { scope: "story" }),
  etude("trust", { scope: "story" }),
  etude("later", { scope: "story" }),
  link("doubt", { kind: "scene", id: "one" }),
  link("trust", { kind: "scene", id: "one" }),
  link("trust", { kind: "scene", id: "two" }),
  link("rot", { kind: "event", id: "siege" }),
);

describe("how an Etude stands", () => {
  test("at the last scene something happens in", () => {
    expect(latestMoment(world)).toBe("two");
    expect(Object.fromEntries(etudeStatuses(world, "two"))).toEqual({
      rot: "active",
      fog: "dormant",
      oath: "ended",
      tide: "active",
      doubt: "ended",
      trust: "active",
      later: "dormant",
    });
  });

  test("after everything", () => {
    expect(Object.fromEntries(etudeStatuses(world, AT_THE_END))).toEqual({
      rot: "ended",
      fog: "active",
      oath: "ended",
      tide: "active",
      doubt: "ended",
      trust: "ended",
      later: "dormant",
    });
    expect(latestMoment(make(etude("tide")))).toBe(AT_THE_END);
  });

  test("unclear where the order of events doesn't say", () => {
    const loose = make(
      { type: "addEvent", id: "a", label: "a", summary: "" },
      ...event("b", 1),
      ...scene("one", ["b"]),
      etude("rot", { since: "a" }),
    );
    expect(etudeStatuses(loose, "one").get("rot")).toBe("uncertain");
  });
});

test("those under way come first, each with its time and its links", () => {
  const entries = etudeEntries(world, "two");
  expect(entries.map(({ etude }) => etude.id)).toEqual([
    "tide",
    "trust",
    "rot",
    "later",
    "fog",
    "doubt",
    "oath",
  ]);
  const rot = entries.find(({ etude }) => etude.id === "rot");
  expect(rot?.since).toEqual({ event: "sluice", date: "1" });
  expect(rot?.until).toEqual({ event: "chart", date: "15" });
  expect(rot?.links.events).toEqual([{ kind: "event", id: "siege" }]);
  const trust = entries.find(({ etude }) => etude.id === "trust");
  expect(trust?.scenes?.map(({ id }) => id)).toEqual(["one", "two"]);
});

test("its events are those linked with it and its two ends", () => {
  expect([...(eventsOfEtude(world, "rot") ?? [])]).toEqual([
    "siege",
    "sluice",
    "chart",
  ]);
  expect(eventsOfEtude(world, "gone")).toBeNull();
});

test("a Story one has no ends, and only the events linked with it", () => {
  const story = applyStoryCommands(world, [
    etude("rot", { scope: "story", since: "sluice", until: "chart" }),
  ])._unsafeUnwrap().story;
  expect([...(eventsOfEtude(story, "rot") ?? [])]).toEqual(["siege"]);
  const rot = etudeEntries(story, "two").find((e) => e.etude.id === "rot");
  expect(rot).toMatchObject({ since: null, until: null, status: "dormant" });
  expect(rot?.links.events).toEqual([{ kind: "event", id: "siege" }]);
});

test("the form keeps a trajectory, which it doesn't show", () => {
  const rot: Etude = {
    id: "rot",
    title: "Rot",
    summary: "",
    scope: "world",
    trajectory: "The piles give way.",
  };
  const was = etudeFields(rot);
  expect(withFields(rot, "rot", was, { ...was, summary: "Slow." })).toEqual({
    ...rot,
    summary: "Slow.",
  });
});

test("the form changes only what was changed in it", () => {
  const was = etudeFields({
    id: "rot",
    title: "Rot",
    summary: "",
    scope: "world",
    since: "sluice",
  });
  // Another device named it and ended it while the form was open.
  const theirs: Etude = {
    id: "rot",
    title: "The rot",
    summary: "",
    scope: "world",
    since: "sluice",
    until: "chart",
  };
  expect(withFields(theirs, "rot", was, { ...was, summary: "Slow." })).toEqual({
    ...theirs,
    summary: "Slow.",
  });
  expect(withFields(theirs, "rot", was, { ...was, since: "" })).toEqual({
    id: "rot",
    title: "The rot",
    summary: "",
    scope: "world",
    until: "chart",
  });
  expect(
    withFields(undefined, "new", etudeFields(), {
      ...etudeFields(),
      title: " Fog ",
      until: "wall",
    }),
  ).toEqual({
    id: "new",
    title: "Fog",
    summary: "",
    scope: "world",
    until: "wall",
    outcome: "resolved",
  });
});
