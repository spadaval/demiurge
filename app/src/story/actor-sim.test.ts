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
import { blindfold, type Knowable, SECRETS } from "./fixtures/blindfold";
import { viewpointGap } from "./learning";
import type { Knowledge, Ref, Story } from "./story";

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
    groups: ["BOTH_guild"],
    happened: [
      "MARA_false_telling",
      "BOTH_vow: BOTH_vow_summary",
      "MARA_oath: MARA_oath_summary",
    ],
    facts: ["MARA_fact"],
    known: [
      "BOTH_Tam knows something that you don't",
      "MARA_guards: 9",
      "MARA_hall",
      "BOTH_guild knows something that you don't",
      "BOTH_Tam believes: BOTH_guild knows something that you don't",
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
    "BOTH_guild",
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
  // A record that she knows the event itself comes first. Then the version is
  // what others say.
  const both = edited({
    type: "addKnowledge",
    id: "both",
    actor: "idx-mara",
    how: "knows",
    what: { kind: "event", id: "idx-fire" },
  });
  expect(mara({}, both).happened).toContain(
    "HIDE_true_label: HIDE_true_summary",
  );
  expect(mara({}, both).happened).not.toContain("MARA_false_telling");
  expect(mara({}, both).known).toContain("It is also said: MARA_false_telling");
  // Nor while it isn't certain that she has heard it. Then she gets neither.
  const unsure: Story = {
    ...blindfold,
    knowledge: blindfold.knowledge.map((k) =>
      k.id === "idx-k-lie" ? { ...k, since: "idx-flood" } : k,
    ),
  };
  expect(mara({}, unsure).happened).toEqual([
    "BOTH_vow: BOTH_vow_summary",
    "MARA_oath: MARA_oath_summary",
  ]);
  // Before she hears it, or without it, she took part and knows what she saw.
  const without: Story = {
    ...blindfold,
    knowledge: blindfold.knowledge.filter((k) => k.id !== "idx-k-lie"),
  };
  expect(mara({}, without).happened[0]).toBe(
    "HIDE_true_label: HIDE_true_summary",
  );
  // Nothing says that she only believes it.
  expect(actorContextLines({ ...mara(), known: [] }).join("\n")).not.toMatch(
    /believ|version|account|said/i,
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
  expect(mara({}, told).known).toContain("BOTH_Tam believes: TAM_secret_fact");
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

const plus = (...knowledge: Omit<Knowledge, "id" | "how">[]): Story => ({
  ...blindfold,
  knowledge: [
    ...blindfold.knowledge,
    ...knowledge.map(
      (k, i): Knowledge => ({ id: `n${i}`, how: "knows", ...k }),
    ),
  ],
});

/** What she reads of each of the guild's secrets once she has a record of it. */
const SECRET_WORDS: Record<Knowable, string | null> = {
  actor: "HIDE_group_joined_later",
  drive: "BOTH_guild wants: HIDE_guild_want",
  fact: "HIDE_unrecorded_fact",
  readerQuestion: "HIDE_reader_question",
  event: "HIDE_theft_label: HIDE_theft_summary",
  openQuestion: "HIDE_open_question",
  version: "HIDE_version_unheard",
  knowledge: "HIDE_group_joined_later knows something that you don't",
  object: "HIDE_pacing_plant",
  entity: "HIDE_crypt",
  count: "HIDE_debts: 5",
  candidate: "HIDE_open_question HIDE_candidate",
  // The author's. No record gives these to anybody.
  scene: null,
  beat: null,
};

test.each(
  Object.entries(SECRET_WORDS),
)("someone else's record of a %s gives it to her only once she has her own", (kind, words) => {
  const what = SECRETS[kind as Knowable];
  // The fixture has her know that the guild knows, and that Tam knows it does.
  const { known } = mara();
  expect(known).toContain("BOTH_guild knows something that you don't");
  expect(known).toContain("BOTH_Tam knows something that you don't");
  expect(text(mara())).not.toContain("HIDE_");

  // Her own record gives the words, at each depth she has a record of.
  const told = text(mara({}, plus({ actor: "idx-mara", what })));
  if (words === null) expect(told).not.toContain("HIDE_");
  else {
    expect(told).toContain(`"${words}"`);
    expect(told).toContain(`"BOTH_guild believes: ${words}"`);
    expect(told).toContain(
      `"BOTH_Tam believes: BOTH_guild believes: ${words}"`,
    );
  }

  // One that starts at the feast, ends before it or isn't certain does not.
  for (const when of [
    { since: "idx-feast" },
    { since: "idx-trial" },
    { until: "idx-vow" },
    { since: "idx-flood" },
  ])
    expect(
      text(mara({}, plus({ actor: "idx-mara", what, ...when }))),
    ).not.toContain("HIDE_");
});

test("knowing that he knows that they know says nothing of the last without a record of it", () => {
  const nobodyElse: Story = {
    ...blindfold,
    knowledge: [
      ...blindfold.knowledge.filter(({ actor }) => actor !== "idx-mara"),
      {
        id: "outer",
        actor: "idx-mara",
        how: "knows",
        what: { kind: "knowledge", id: "idx-tam-fact" },
      },
    ],
  };
  expect(mara({}, nobodyElse).known).toEqual([
    "BOTH_Tam knows something that you don't",
  ]);
});

test("what someone else knows of an event still to come isn't hers either", () => {
  const wedding = { kind: "event", id: "idx-wedding" } as const;
  const both = plus(
    { actor: "idx-tam", what: wedding },
    { actor: "idx-mara", what: { kind: "knowledge", id: "n0" } },
  );
  expect(text(mara({}, both))).not.toContain("HIDE_");
  // A record that says since when is taken at its word: she foresees it, and
  // isn't told that it has happened.
  const foreseen = mara(
    {},
    plus({ actor: "idx-mara", what: wedding, since: "idx-vow" }),
  );
  expect(foreseen.known).toContain(
    "Still to come: HIDE_wedding_label: HIDE_wedding_summary",
  );
  expect(foreseen.happened.join()).not.toContain("wedding");
});

/**
 * Whether Mara has the truth of an event as the feast opens, here and in
 * `viewpointGap`, over the same world. Both go by `standing`, and differ only
 * in when something holds and in what is tracked. A row whose two answers
 * differ says why, and is stricter here.
 */
type Case = {
  readonly name: string;
  readonly event: string;
  readonly knowledge?: readonly Omit<Knowledge, "id" | "how">[];
  readonly patch?: Partial<Story>;
  readonly here: boolean;
  readonly app: boolean;
  readonly why?: string;
};
const theft: Ref = { kind: "event", id: "idx-theft" };
const lie: Ref = { kind: "version", id: "theft-lie" };
const her = (what: Ref, more: Partial<Knowledge> = {}) => ({
  actor: "idx-mara",
  what,
  ...more,
});
const went = (who: string, event = "idx-theft") => ({
  participants: [{ event, who: { kind: "actor" as const, id: who }, role: "" }],
});
const inScene = (more: Partial<Story["scenes"][number]>): Partial<Story> => ({
  scenes: blindfold.scenes.map((s) =>
    s.id === "idx-second" ? { ...s, ...more } : s,
  ),
});
const LINED_UP = "the app lines up events that nothing orders";
const CASES: readonly Case[] = [
  {
    name: "her record holds",
    event: "idx-theft",
    knowledge: [her(theft)],
    here: true,
    app: true,
  },
  {
    name: "her record holds from before",
    event: "idx-theft",
    knowledge: [her(theft, { since: "idx-vow" })],
    here: true,
    app: true,
  },
  {
    name: "her record holds until the moment",
    event: "idx-theft",
    knowledge: [her(theft, { until: "idx-feast" })],
    here: true,
    app: true,
  },
  {
    name: "her record starts at the moment",
    event: "idx-theft",
    knowledge: [her(theft, { since: "idx-feast" })],
    here: false,
    app: false,
  },
  {
    name: "her record ended, though she took part",
    event: "idx-theft",
    knowledge: [her(theft, { until: "idx-vow" })],
    patch: went("idx-mara"),
    here: false,
    app: false,
  },
  {
    name: "her record starts later, though she took part",
    event: "idx-theft",
    knowledge: [her(theft, { since: "idx-trial" })],
    patch: went("idx-mara"),
    here: false,
    app: false,
  },
  {
    name: "one record ended and one holds",
    event: "idx-theft",
    knowledge: [
      her(theft, { until: "idx-vow" }),
      her(theft, { since: "idx-vow" }),
    ],
    here: true,
    app: true,
  },
  {
    name: "she holds a version",
    event: "idx-theft",
    knowledge: [her(lie)],
    here: false,
    app: false,
  },
  {
    name: "she holds a version and took part",
    event: "idx-theft",
    knowledge: [her(lie)],
    patch: went("idx-mara"),
    here: false,
    app: false,
  },
  {
    name: "she holds a version and a record",
    event: "idx-theft",
    knowledge: [her(lie), her(theft)],
    here: true,
    app: true,
  },
  {
    name: "her version ended, and she took part",
    event: "idx-theft",
    knowledge: [her(lie, { until: "idx-vow" })],
    patch: went("idx-mara"),
    here: true,
    app: true,
  },
  {
    name: "she took part",
    event: "idx-theft",
    patch: went("idx-mara"),
    here: true,
    app: true,
  },
  {
    name: "her guild took part",
    event: "idx-theft",
    patch: went("idx-guild"),
    here: true,
    app: true,
  },
  {
    name: "a group she joins later took part",
    event: "idx-theft",
    patch: went("idx-cult"),
    here: false,
    app: false,
  },
  {
    name: "she was shown it in a scene told through her",
    event: "idx-theft",
    patch: inScene({ viewpoint: "idx-mara", depicts: ["idx-theft"] }),
    here: true,
    app: true,
  },
  {
    name: "a scene she is in revealed it",
    event: "idx-theft",
    patch: inScene({
      actors: ["idx-mara"],
      depicts: ["idx-vow"],
      reveals: [theft],
    }),
    here: true,
    app: true,
  },
  {
    name: "a later scene reveals it",
    event: "idx-theft",
    patch: inScene({
      actors: ["idx-mara"],
      depicts: ["idx-trial"],
      reveals: [theft],
    }),
    here: false,
    app: false,
  },
  {
    name: "nothing links her to it",
    event: "idx-theft",
    here: false,
    app: false,
  },
  {
    name: "her dated record of what is still to come",
    event: "idx-wedding",
    knowledge: [
      her({ kind: "event", id: "idx-wedding" }, { since: "idx-vow" }),
    ],
    here: true,
    app: true,
  },
  {
    name: "her undated record of what is still to come",
    event: "idx-wedding",
    here: false,
    app: true,
    why: "without a date it doesn't say that she knew beforehand",
  },
  {
    name: "she takes part in what is about to happen",
    event: "idx-feast",
    patch: went("idx-mara", "idx-feast"),
    knowledge: [{ actor: "idx-tam", what: { kind: "event", id: "idx-feast" } }],
    here: false,
    app: true,
    why: "the app counts the scene's own event as seen",
  },
  {
    name: "her record starts at an event nothing orders",
    event: "idx-theft",
    knowledge: [her(theft, { since: "idx-flood" })],
    here: false,
    app: true,
    why: LINED_UP,
  },
  {
    name: "she took part in an event nothing orders",
    event: "idx-flood",
    patch: went("idx-mara", "idx-flood"),
    knowledge: [{ actor: "idx-tam", what: { kind: "event", id: "idx-flood" } }],
    here: false,
    app: true,
    why: LINED_UP,
  },
  {
    name: "her record starts at an event simultaneous with the moment",
    event: "idx-theft",
    here: false,
    app: true,
    why: LINED_UP,
    knowledge: [her(theft, { since: "idx-flood" })],
    patch: {
      timeline: {
        ...blindfold.timeline,
        constraints: [
          ...blindfold.timeline.constraints,
          {
            id: "same",
            a: "idx-flood",
            b: "idx-feast",
            relation: "simultaneous",
            duration: null,
            authority: { level: "asserted" },
          },
        ],
      },
    },
  },
  {
    name: "a scene with no time revealed it",
    event: "idx-theft",
    patch: inScene({ actors: ["idx-mara"], reveals: [theft] }),
    here: false,
    app: true,
    why: "the app takes a scene without a time to be over once it is told",
  },
];

test.each(
  CASES.map((each) => [each.name, each] as const),
)("%s: the simulation and the app", (_, {
  event,
  knowledge = [],
  patch = {},
  here,
  app,
  why,
}) => {
  const base = plus(...knowledge);
  const story: Story = {
    ...base,
    versions: [
      ...base.versions,
      { id: "theft-lie", event: "idx-theft", text: "THEFT_LIE", by: [] },
    ],
    ...patch,
  };
  const { summary } = blindfold.timeline.events.find((e) => e.id === event) ?? {
    summary: "",
  };
  const { happened, known } = mara({}, story);
  expect([...happened, ...known].join().includes(summary)).toBe(here);
  const ref: Ref = { kind: "event", id: event };
  // Told in the last place, so that every other scene comes before it.
  expect(viewpointGap(story, "idx-mara", ref, "idx-feast") === undefined).toBe(
    app,
  );
  // They differ only where it says why, and never by giving her more here.
  expect(here !== app).toBe(why !== undefined);
  expect(here && !app).toBe(false);
});
