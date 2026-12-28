/** What a Player may be given, record by record. `../agent/simulate.test.ts`
 * has the same on the request that is sent. */
import { expect, test } from "bun:test";
import { compileChronology } from "../time/chronology";
import {
  type ActorContext,
  type ActorContextInput,
  actorContextLines,
  buildActorContext,
} from "./actor-sim";
import { applyStoryCommands, type StoryCommand } from "./commands";
import { blindfold } from "./fixtures/blindfold";
import type { Story } from "./story";

const build = (input: Partial<ActorContextInput> = {}, story = blindfold) =>
  buildActorContext(story, compileChronology(story.timeline, []), {
    actorId: "idx-mara",
    sceneId: "idx-feast",
    ...input,
  });
const mara = (input: Partial<ActorContextInput> = {}, story = blindfold) =>
  build(input, story)._unsafeUnwrap();
const text = (context: ActorContext) => JSON.stringify(context);

const edited = (...commands: StoryCommand[]): Story =>
  applyStoryCommands(blindfold, commands)._unsafeUnwrap().story;

test("the whole context, for a scene and for its event, is what the records give her", () => {
  const context = mara({ situation: "The hall is full." });
  expect(context).toEqual({
    name: "BOTH_Mara",
    kind: "person",
    summary: "MARA_summary",
    wants: [
      { want: "MARA_want", stakes: "MARA_stakes", method: "MARA_method" },
    ],
    pastWants: [{ want: "MARA_past_want", how: "renounced" }],
    state: [
      { attribute: "status", value: "MARA_status" },
      { attribute: "location", value: "MARA_hall" },
    ],
    carries: ["MARA_ring"],
    groups: ["MARA_guild"],
    happened: ["MARA_false_telling", "BOTH_vow: BOTH_vow_summary"],
    facts: ["MARA_fact"],
    known: [
      "BOTH_Tam knows something that you don't",
      "MARA_guards: 9",
      "MARA_hall",
    ],
    situation: "The hall is full.",
  });
  expect(
    mara({
      sceneId: undefined,
      atEventId: "idx-feast",
      situation: "The hall is full.",
    }),
  ).toEqual(context);
});

/**
 * Every field a Player is given, and why it may be. A field that isn't here
 * fails the test: say what lets the character have it before adding it.
 */
const CLASSIFIED: Record<string, string> = {
  name: "their own",
  kind: "their own",
  summary: "their own, never the notes",
  "wants[].want": "their own motivation, holding now",
  "wants[].stakes": "their own motivation, holding now",
  "wants[].method": "their own motivation, holding now",
  "pastWants[].want": "their own motivation, ended before now",
  "pastWants[].how": "how it ended, never the note or what came of it",
  "state[].attribute": "their own state, holding now",
  "state[].value": "their own state, holding now",
  "carries[]": "the name of what they are recorded as holding",
  "groups[]": "the name of a group they belong to now",
  "happened[]": "the version they hold, else what they took part in or know of",
  "facts[]": "facts they have a holding knowledge record of",
  "known[]": "other records they have a holding knowledge record of",
  situation: "what the writer lets every character see",
};

const paths = (value: unknown, at = ""): string[] =>
  Array.isArray(value)
    ? value.flatMap((each) => paths(each, `${at}[]`))
    : typeof value === "object" && value !== null
      ? Object.entries(value).flatMap(([key, each]) =>
          paths(each, at === "" ? key : `${at}.${key}`),
        )
      : [at];

test("no field reaches a Player without having been classified", () => {
  const context = mara({ situation: "Here." });
  expect([...new Set(paths(context))].sort()).toEqual(
    Object.keys(CLASSIFIED).sort(),
  );
  // Each is in what the model reads, so none is given and forgotten.
  const lines = actorContextLines(context).join("\n");
  for (const said of [
    "MARA_summary",
    "MARA_want",
    "MARA_stakes",
    "MARA_method",
    "MARA_past_want (you gave it up)",
    "status: MARA_status",
    "MARA_ring",
    "MARA_guild",
    "MARA_false_telling",
    "MARA_fact",
    "MARA_guards",
    "Here.",
  ])
    expect(lines).toContain(said);
});

test("(a) who holds a false version never gets the true summary or label", () => {
  expect(text(mara())).toContain("MARA_false_telling");
  expect(text(mara())).not.toContain("HIDE_true");
  // Not even with a record that she knows the event as well.
  const both = edited({
    type: "addKnowledge",
    id: "both",
    actor: "idx-mara",
    how: "knows",
    what: { kind: "event", id: "idx-fire" },
  });
  expect(text(mara({}, both))).not.toContain("HIDE_true");
  // Nor while it isn't certain that she has heard it. Then she gets neither.
  const unsure: Story = {
    ...blindfold,
    knowledge: blindfold.knowledge.map((k) =>
      k.id === "idx-k-lie" ? { ...k, since: "idx-flood" } : k,
    ),
  };
  expect(mara({}, unsure).happened).toEqual(["BOTH_vow: BOTH_vow_summary"]);
  // Before she hears it, or without it, she took part and knows what she saw.
  const without: Story = {
    ...blindfold,
    knowledge: blindfold.knowledge.filter((k) => k.id !== "idx-k-lie"),
  };
  expect(mara({}, without).happened[0]).toBe(
    "HIDE_true_label: HIDE_true_summary",
  );
  // Nothing says that she only believes it.
  expect(actorContextLines(mara()).join("\n")).not.toMatch(
    /believ|version|account/i,
  );
});

test("(b) turns at or after the moment, and wants that start then, are stripped", () => {
  for (const at of ["idx-feast", "idx-trial"]) {
    const context = mara({ sceneId: undefined, atEventId: at });
    expect(context.wants.map(({ want }) => want)).toEqual(["MARA_want"]);
    expect(text(context)).not.toMatch(/HIDE_future|flipped/);
  }
  const later = mara({ sceneId: undefined, atEventId: "idx-wedding" });
  expect(later.pastWants).toEqual([
    { want: "MARA_want", how: "flipped" },
    { want: "MARA_past_want", how: "renounced" },
  ]);
});

test("(c) uncertain and future state and inventory are excluded, and others' always", () => {
  expect(text(mara())).not.toMatch(/HIDE_uncertain|HIDE_item|HIDE_status|TAM_/);
  expect(mara({ sceneId: undefined, atEventId: "idx-trial" }).carries).toEqual([
    "MARA_ring",
    "HIDE_item_from_this_event",
  ]);
});

test("(d) a fact without a holding record of hers is one she doesn't know", () => {
  expect(mara().facts).toEqual(["MARA_fact"]);
  expect(mara({ sceneId: undefined, atEventId: "idx-trial" }).facts).toEqual([
    "MARA_fact",
    "HIDE_fact_learned_later",
  ]);
  // That she knows he knows something gives her the thing only once she does.
  const told = edited({
    type: "addKnowledge",
    id: "told",
    actor: "idx-mara",
    how: "knows",
    what: { kind: "fact", id: "idx-heir" },
  });
  expect(mara({}, told).known[0]).toBe("BOTH_Tam believes: TAM_secret_fact");
});

test("(e) notes never appear, and nobody can hand director's notes in", () => {
  const given = { situation: "Here.", directorNotes: "HIDE_director" };
  expect(text(mara(given))).not.toMatch(/notes|HIDE_director/);
});

test("events that aren't known to be over stay out, whatever is recorded of them", () => {
  const { happened } = mara({ sceneId: undefined, atEventId: "idx-flood" });
  // Nothing says what comes before the flood.
  expect(happened).toEqual([]);
  expect(text(mara())).not.toMatch(
    /HIDE_(wedding|flood|trial|outcome|version)/,
  );
});

test("a folded record's old ID plays the record, and Trash is nobody's memory", () => {
  const folded: Story = {
    ...blindfold,
    aliases: [{ kind: "actor", from: "old-mara", to: "idx-mara" }],
    trash: [{ kind: "object", id: "idx-ring" }],
  };
  const context = mara({ actorId: "old-mara" }, folded);
  expect(context.name).toBe("BOTH_Mara");
  expect(context.carries).toEqual([]);
});

test("an unplaced scene is refused with what to place, never guessed", () => {
  const refused = (input: Partial<ActorContextInput>) =>
    build(input)._unsafeUnwrapErr();
  expect(refused({ sceneId: "idx-unplaced" })).toEqual({
    kind: "unplaced",
    path: "scene",
    message:
      "scene:idx-unplaced shows no event, so nothing says when it opens. Add the event it shows to its depicts, or give atEvent.",
  });
  expect(refused({ sceneId: "idx-unordered" })).toMatchObject({
    kind: "unplaced",
    message: expect.stringContaining("event:idx-flood, event:idx-vow"),
  });
  expect(refused({ sceneId: undefined })).toMatchObject({ kind: "unplaced" });
  expect(refused({ sceneId: "nowhere" }).kind).toBe("unknown_scene");
  expect(refused({ atEventId: "nothing" }).kind).toBe("unknown_event");
  expect(refused({ actorId: "nobody" }).kind).toBe("no_actor");
  // A chronology that lines scenes up by their telling places it no better.
  const lined = compileChronology(
    blindfold.timeline,
    blindfold.scenes.map(({ id }, order) => ({
      documentId: id,
      order,
      bookId: "",
      chapterId: "",
      position: { book: 1, chapter: 1, scene: order + 1 },
    })),
  );
  expect(
    buildActorContext(blindfold, lined, {
      actorId: "idx-mara",
      sceneId: "idx-unplaced",
    })._unsafeUnwrapErr().kind,
  ).toBe("unplaced");
  // The event says when, wherever the scene stands.
  expect(
    build({ sceneId: "idx-unplaced", atEventId: "idx-feast" }).isOk(),
  ).toBe(true);
});
