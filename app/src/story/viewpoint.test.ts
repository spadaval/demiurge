import { describe, expect, test } from "bun:test";
import { applyStoryCommand, type StoryCommand } from "./commands";
import { storyContradictions } from "./contradictions";
import {
  sceneSpan,
  type ViewpointGap,
  viewpointGap,
  viewpointTurns,
} from "./learning";
import { renderStory } from "./render";
import { scenesTouching } from "./scenes";
import { newStory, parseStory, type Story, serializeStory } from "./story";
import { whatThisTouches } from "./touches";
import { activeStory } from "./trash";

function run(story: Story, ...commands: StoryCommand[]): Story {
  return commands.reduce(
    (current, command) =>
      applyStoryCommand(current, command)._unsafeUnwrap().story,
    story,
  );
}

const refusal = (story: Story, command: StoryCommand) =>
  applyStoryCommand(story, command)._unsafeUnwrapErr();

const position = (event: string, start: number): StoryCommand => ({
  type: "setPosition",
  event,
  frame: "world",
  position: { start, end: start },
});

const base = run(
  newStory("A keeper finds a letter."),
  { type: "addActor", id: "mara", name: "Mara", kind: "person", notes: "" },
  { type: "addActor", id: "ivo", name: "Ivo", kind: "person", notes: "" },
  {
    type: "addActor",
    id: "crew",
    name: "The crew",
    kind: "organization",
    notes: "",
  },
  { type: "addEvent", id: "signs", label: "Ivo signs on", summary: "" },
  { type: "addEvent", id: "wreck", label: "The wreck", summary: "" },
  { type: "addEvent", id: "letter", label: "The letter", summary: "" },
  { type: "addEvent", id: "confession", label: "The confession", summary: "" },
  position("signs", 1),
  position("wreck", 5),
  position("letter", 6),
  position("confession", 8),
  { type: "addScene", id: "night", title: "The night", summary: "" },
  { type: "addScene", id: "post", title: "The post", summary: "" },
);

describe("scene viewpoint", () => {
  test("is set, cleared, saved and refused for an unknown actor", () => {
    const set = run(base, {
      type: "setSceneViewpoint",
      id: "post",
      actor: "mara",
    });
    expect(set.scenes[1]?.viewpoint).toBe("mara");
    const text = serializeStory(set);
    expect(text).toContain('"viewpoint": "mara"');
    expect(serializeStory(parseStory(text)._unsafeUnwrap())).toBe(text);

    const cleared = run(set, {
      type: "setSceneViewpoint",
      id: "post",
      actor: null,
    });
    expect(cleared.scenes[1]).not.toHaveProperty("viewpoint");
    expect(serializeStory(cleared)).toBe(serializeStory(base));

    expect(
      refusal(base, { type: "setSceneViewpoint", id: "post", actor: "nobody" })
        .kind,
    ).toBe("unknown_id");
  });

  test("goes with its actor, and is a link both ways", () => {
    const set = run(base, {
      type: "setSceneViewpoint",
      id: "post",
      actor: "mara",
    });
    const touches = whatThisTouches(set, { kind: "actor", id: "mara" })
      ._unsafeUnwrap()
      .direct.scene.map((t) => [t.ref.id, t.how]);
    expect(touches).toEqual([["post", ["a scene told through its eyes"]]]);
    expect(
      scenesTouching(set, { kind: "actor", id: "mara" })
        ._unsafeUnwrap()
        .map((s) => [s.scene.id, s.how]),
    ).toEqual([["post", ["is told through their eyes"]]]);
    expect(renderStory(set)).toContain("Through the eyes of Mara.");

    const gone = activeStory(run(set, { type: "removeActor", id: "mara" }));
    expect(gone.scenes[1]).not.toHaveProperty("viewpoint");
  });
});

describe("what the viewpoint doesn't know", () => {
  const story = run(
    base,
    { type: "addEvent", id: "later", label: "Later", summary: "" },
    position("later", 10),
    {
      type: "addVersion",
      id: "fog",
      event: "wreck",
      text: "The fog took it",
      by: ["ivo"],
    },
    { type: "addFact", id: "lamp", text: "The lamp was out", about: [] },
    { type: "addFact", id: "sea", text: "The sea is cold", about: [] },
    {
      type: "addKnowledge",
      id: "ivo-wreck",
      actor: "ivo",
      how: "knows",
      what: { kind: "event", id: "wreck" },
    },
    {
      type: "addKnowledge",
      id: "mara-fog",
      actor: "mara",
      how: "believes",
      what: { kind: "version", id: "fog" },
      since: "wreck",
      until: "confession",
    },
    {
      type: "addKnowledge",
      id: "mara-truth",
      actor: "mara",
      how: "knows",
      what: { kind: "event", id: "wreck" },
      since: "confession",
    },
    {
      type: "addKnowledge",
      id: "mara-lamp",
      actor: "mara",
      how: "knows",
      what: { kind: "fact", id: "lamp" },
      until: "letter",
    },
  );
  const wreck = { kind: "event", id: "wreck" } as const;

  test("marks a told record someone else knows, with what she believes instead", () => {
    expect(viewpointGap(story, "mara", wreck, "letter")).toEqual({
      later: true,
      believes: [{ kind: "version", id: "fog" }],
    });
    expect(viewpointGap(story, "ivo", wreck, "letter")).toBeUndefined();
  });

  test("follows knowledge in story time", () => {
    // Once she learns it, nothing is marked.
    expect(viewpointGap(story, "mara", wreck, "later")).toBeUndefined();
    // Knowledge from an event holds after it, not at it.
    expect(viewpointGap(story, "mara", wreck, "wreck")).toEqual({
      later: true,
      believes: [],
    });
    expect(
      viewpointGap(story, "mara", { kind: "fact", id: "lamp" }, "wreck"),
    ).toBeUndefined();
    expect(
      viewpointGap(story, "mara", { kind: "fact", id: "lamp" }, "later"),
    ).toEqual({ later: false, ended: "knows", believes: [] });
    // A belief given up is one no longer believed.
    expect(
      viewpointGap(story, "mara", { kind: "version", id: "fog" }, "later"),
    ).toEqual({ later: false, ended: "believes", believes: [] });
    // With no time for the scene, any knowledge of it counts.
    expect(viewpointGap(story, "mara", wreck, undefined)).toBeUndefined();
  });

  test("marks nothing the knowledge records don't track", () => {
    expect(
      viewpointGap(story, "mara", { kind: "fact", id: "sea" }, "letter"),
    ).toBeUndefined();
    // Her own knowledge, told to the reader, is hers.
    expect(
      viewpointGap(
        story,
        "mara",
        { kind: "knowledge", id: "mara-fog" },
        "letter",
      ),
    ).toBeUndefined();
  });
});

describe("what the story shows the viewpoint", () => {
  // Ivo knows the wreck, the fog version, and the oar; Mara has no
  // knowledge records, so what she does and sees decides.
  const story = run(
    base,
    {
      type: "addVersion",
      id: "fog",
      event: "wreck",
      text: "The fog took it",
      by: ["mara"],
    },
    { type: "addObject", id: "oar", name: "The oar", notes: "" },
    { type: "addFact", id: "lamp", text: "The lamp was out", about: [] },
    ...(["wreck", "fog", "oar", "lamp"] as const).map(
      (id, i): StoryCommand => ({
        type: "addKnowledge",
        id: `ivo-${i}`,
        actor: "ivo",
        how: "knows",
        what: {
          kind:
            id === "wreck"
              ? "event"
              : id === "fog"
                ? "version"
                : id === "oar"
                  ? "object"
                  : "fact",
          id,
        },
      }),
    ),
    {
      type: "setParticipant",
      event: "letter",
      who: { kind: "object", id: "oar" },
      role: "found",
    },
  );
  const wreck = { kind: "event", id: "wreck" } as const;
  const oar = { kind: "object", id: "oar" } as const;
  const lamp = { kind: "fact", id: "lamp" } as const;
  const fog = { kind: "version", id: "fog" } as const;
  const part = (event: string): StoryCommand => ({
    type: "setParticipant",
    event,
    who: { kind: "actor", id: "mara" },
    role: "there",
  });

  test("an event she takes part in, and the objects in it, from then on", () => {
    expect(viewpointGap(story, "mara", wreck, "letter")).toEqual({
      later: false,
      believes: [],
    });
    const there = run(story, part("wreck"), part("letter"));
    expect(viewpointGap(there, "mara", wreck, "letter")).toBeUndefined();
    expect(viewpointGap(there, "mara", wreck, "wreck")).toBeUndefined();
    expect(viewpointGap(there, "mara", oar, "letter")).toBeUndefined();
    expect(viewpointGap(there, "mara", oar, "wreck")).toEqual({
      later: true,
      believes: [],
    });
  });

  test("a version she tells, from its event", () => {
    expect(viewpointGap(story, "mara", fog, "letter")).toBeUndefined();
    expect(viewpointGap(story, "mara", fog, "signs")).toEqual({
      later: true,
      believes: [],
    });
  });

  test("what a scene through her eyes shows, reveals or implies, or one she is in reveals, after that scene's now", () => {
    // night (scene 0) is at the wreck; post (scene 1) at the confession.
    const seen = run(
      story,
      { type: "setSceneEvents", id: "night", depicts: ["wreck"] },
      { type: "setSceneLinks", id: "night", how: "reveals", refs: [lamp] },
      { type: "setSceneViewpoint", id: "night", actor: "mara" },
      { type: "setSceneEvents", id: "post", depicts: ["confession"] },
    );
    expect(viewpointGap(seen, "mara", lamp, "confession", 1)).toBeUndefined();
    expect(viewpointGap(seen, "mara", wreck, "confession", 1)).toBeUndefined();
    // Not at the scene's own time: it tells her then.
    expect(viewpointGap(seen, "mara", lamp, "wreck", 1)).toEqual({
      later: true,
      believes: [],
    });
    // The scene being written isn't counted.
    expect(viewpointGap(seen, "mara", lamp, "confession", 0)).toEqual({
      later: false,
      believes: [],
    });
    // Through someone else's eyes, it tells her nothing, unless she is in
    // the scene or takes part in what it shows.
    const other = run(seen, {
      type: "setSceneViewpoint",
      id: "night",
      actor: "crew",
    });
    expect(viewpointGap(other, "mara", lamp, "confession", 1)).toEqual({
      later: false,
      believes: [],
    });
    const there = run(other, {
      type: "setSceneActors",
      id: "night",
      actors: ["ivo", "mara"],
    });
    expect(viewpointGap(there, "mara", lamp, "confession", 1)).toBeUndefined();
    expect(
      viewpointGap(run(other, part("wreck")), "mara", lamp, "confession", 1),
    ).toBeUndefined();
    // What it only implies there is the reader's to infer, not hers; what
    // it pays off is before her.
    const implied = run(
      there,
      { type: "setSceneLinks", id: "night", how: "reveals", refs: [] },
      { type: "setSceneLinks", id: "night", how: "implies", refs: [lamp] },
    );
    expect(viewpointGap(implied, "mara", lamp, "confession", 1)).toEqual({
      later: false,
      believes: [],
    });
    expect(
      viewpointGap(
        run(implied, {
          type: "setSceneLinks",
          id: "night",
          how: "paysOff",
          refs: [lamp],
        }),
        "mara",
        lamp,
        "confession",
        1,
      ),
    ).toBeUndefined();
    // Through her own eyes, what it implies counts.
    expect(
      viewpointGap(
        run(implied, {
          type: "setSceneViewpoint",
          id: "night",
          actor: "mara",
        }),
        "mara",
        lamp,
        "confession",
        1,
      ),
    ).toBeUndefined();
    // With no time for the scene, a scene through her eyes told before counts.
    expect(viewpointGap(seen, "mara", lamp, undefined, 1)).toBeUndefined();
    expect(viewpointGap(seen, "mara", lamp, undefined, 0)).toEqual({
      later: false,
      believes: [],
    });
  });

  test("in a scene through another's eyes, what it reveals is told to her unless her own record says not", () => {
    // Supper, through Ivo's eyes, Mara at the table, reveals his guilt and
    // pays off the vial; dawn is through Mara's.
    const supper = run(
      base,
      { type: "addFact", id: "guilt", text: "Ivo cut the rope", about: [] },
      { type: "addObject", id: "vial", name: "The vial", notes: "" },
      {
        type: "addKnowledge",
        id: "ivo-guilt",
        actor: "ivo",
        how: "knows",
        what: { kind: "fact", id: "guilt" },
      },
      {
        type: "addKnowledge",
        id: "ivo-vial",
        actor: "ivo",
        how: "knows",
        what: { kind: "object", id: "vial" },
      },
      { type: "addFact", id: "lamp", text: "The lamp was out", about: [] },
      {
        type: "addKnowledge",
        id: "ivo-lamp",
        actor: "crew",
        how: "knows",
        what: { kind: "fact", id: "lamp" },
      },
      { type: "setSceneEvents", id: "night", depicts: ["wreck"] },
      { type: "setSceneViewpoint", id: "night", actor: "ivo" },
      { type: "setSceneActors", id: "night", actors: ["ivo", "mara"] },
      {
        type: "setSceneLinks",
        id: "night",
        how: "reveals",
        refs: [
          { kind: "fact", id: "guilt" },
          { kind: "fact", id: "lamp" },
        ],
      },
      {
        type: "setSceneLinks",
        id: "night",
        how: "paysOff",
        refs: [{ kind: "object", id: "vial" }],
      },
      { type: "setSceneEvents", id: "post", depicts: ["confession"] },
      { type: "setSceneViewpoint", id: "post", actor: "mara" },
    );
    // What a scene reveals to the room is told to her, Ivo's own secrets
    // included: whether she overhears is her own record's to say.
    for (const what of [
      { kind: "fact", id: "guilt" },
      { kind: "object", id: "vial" },
      { kind: "fact", id: "lamp" },
    ] as const) {
      expect(
        viewpointGap(supper, "mara", what, "confession", 1),
      ).toBeUndefined();
    }
    // A secret whispered past her: her own record says she learns it later.
    const whispered = run(supper, {
      type: "addKnowledge",
      id: "mara-guilt-late",
      actor: "mara",
      how: "knows",
      what: { kind: "fact", id: "guilt" },
      since: "confession",
    });
    expect(
      viewpointGap(
        whispered,
        "mara",
        { kind: "fact", id: "guilt" },
        "letter",
        1,
      ),
    ).toEqual({ later: true, believes: [] });
    // Her own record still decides.
    const told = run(supper, {
      type: "addKnowledge",
      id: "mara-guilt",
      actor: "mara",
      how: "knows",
      what: { kind: "fact", id: "guilt" },
      since: "wreck",
    });
    expect(
      viewpointGap(
        told,
        "mara",
        { kind: "fact", id: "guilt" },
        "confession",
        1,
      ),
    ).toBeUndefined();
  });

  test("a version of the event she believes decides over what she is shown", () => {
    const believing = run(
      story,
      { type: "addActor", id: "pia", name: "Pia", kind: "person", notes: "" },
      {
        type: "addVersion",
        id: "storm",
        event: "wreck",
        text: "A storm took it",
        by: ["pia"],
      },
      {
        type: "addKnowledge",
        id: "mara-storm",
        actor: "mara",
        how: "believes",
        what: { kind: "version", id: "storm" },
        since: "wreck",
      },
    );
    const gap: ViewpointGap = {
      later: false,
      believes: [{ kind: "version", id: "storm" }],
    };
    expect(viewpointGap(believing, "mara", wreck, "letter")).toEqual(gap);
    // Taking part in it, or a scene through her eyes showing it, doesn't
    // override the recorded belief.
    expect(
      viewpointGap(run(believing, part("wreck")), "mara", wreck, "letter"),
    ).toEqual(gap);
    const seen = run(
      believing,
      { type: "setSceneEvents", id: "night", depicts: ["wreck"] },
      { type: "setSceneViewpoint", id: "night", actor: "mara" },
      { type: "setSceneEvents", id: "post", depicts: ["confession"] },
    );
    expect(viewpointGap(seen, "mara", wreck, "confession", 1)).toEqual(gap);
  });

  test("her own knowledge records decide over what she is shown", () => {
    const recorded = run(story, part("wreck"), {
      type: "addKnowledge",
      id: "mara-late",
      actor: "mara",
      how: "knows",
      what: wreck,
      since: "confession",
    });
    expect(viewpointGap(recorded, "mara", wreck, "letter")).toEqual({
      later: true,
      believes: [],
    });
  });
});

describe("round 5's viewpoint mark defects", () => {
  const lamp = { kind: "fact", id: "lamp" } as const;
  // Night, through Ivo's eyes, at the wreck, reveals the lamp; post,
  // through Mara's, at the confession. Ivo knows the lamp, so it's tracked.
  const story = run(
    base,
    { type: "addFact", id: "lamp", text: "The lamp was out", about: [] },
    {
      type: "addKnowledge",
      id: "ivo-lamp",
      actor: "ivo",
      how: "knows",
      what: lamp,
    },
    { type: "setSceneEvents", id: "night", depicts: ["wreck"] },
    { type: "setSceneViewpoint", id: "night", actor: "ivo" },
    { type: "setSceneLinks", id: "night", how: "reveals", refs: [lamp] },
    { type: "setSceneEvents", id: "post", depicts: ["confession"] },
    { type: "setSceneViewpoint", id: "post", actor: "mara" },
  );
  const unaware = { later: false, believes: [] };

  test("a group in a scene's actors brings its members, while they belong", () => {
    const crewThere = run(story, {
      type: "setSceneActors",
      id: "night",
      actors: ["ivo", "crew"],
    });
    expect(viewpointGap(crewThere, "mara", lamp, "confession", 1)).toEqual(
      unaware,
    );
    const member = (since?: string, until?: string): StoryCommand => ({
      type: "addMembership",
      id: "mara-crew",
      member: "mara",
      group: "crew",
      ...(since === undefined ? {} : { since }),
      ...(until === undefined ? {} : { until }),
    });
    expect(
      viewpointGap(run(crewThere, member()), "mara", lamp, "confession", 1),
    ).toBeUndefined();
    // Joining after the scene, or leaving before it, doesn't put her there.
    expect(
      viewpointGap(
        run(crewThere, member("letter")),
        "mara",
        lamp,
        "confession",
        1,
      ),
    ).toEqual(unaware);
    expect(
      viewpointGap(
        run(crewThere, member(undefined, "signs")),
        "mara",
        lamp,
        "confession",
        1,
      ),
    ).toEqual(unaware);
    // A group taking part in what the scene shows brings its members too.
    const crewAboard = run(story, member("signs"), {
      type: "setParticipant",
      event: "wreck",
      who: { kind: "actor", id: "crew" },
      role: "aboard",
    });
    expect(
      viewpointGap(crewAboard, "mara", lamp, "confession", 1),
    ).toBeUndefined();
  });

  test("a revealed knowledge record reveals what it is of to those there", () => {
    const told = run(
      story,
      { type: "setSceneActors", id: "night", actors: ["ivo", "mara"] },
      {
        type: "setSceneLinks",
        id: "night",
        how: "reveals",
        refs: [{ kind: "knowledge", id: "ivo-lamp" }],
      },
    );
    expect(viewpointGap(told, "mara", lamp, "confession", 1)).toBeUndefined();
    // Not to someone who isn't there.
    expect(
      viewpointGap(
        run(told, { type: "setSceneActors", id: "night", actors: ["ivo"] }),
        "mara",
        lamp,
        "confession",
        1,
      ),
    ).toEqual(unaware);
  });

  test("marks are taken as the scene opens: a record ending at its first event still holds", () => {
    const fading = run(story, {
      type: "addKnowledge",
      id: "mara-lamp",
      actor: "mara",
      how: "believes",
      what: lamp,
      until: "confession",
    });
    expect(viewpointGap(fading, "mara", lamp, "confession", 1)).toBeUndefined();
    const post = fading.scenes[1];
    if (post === undefined) throw new Error("no post scene");
    expect(viewpointTurns(fading, "mara", lamp, post)).toEqual([
      { what: lamp, event: "confession", turn: "ends", how: "believes" },
    ]);
    // A belief in a version of an event, ending in the scene, is its turn too.
    const wreck = { kind: "event", id: "wreck" } as const;
    const fog = { kind: "version", id: "fog" } as const;
    const believing = run(
      fading,
      {
        type: "addVersion",
        id: "fog",
        event: "wreck",
        text: "The fog took it",
        by: ["ivo"],
      },
      {
        type: "addKnowledge",
        id: "mara-fog",
        actor: "mara",
        how: "believes",
        what: fog,
        until: "confession",
      },
      {
        type: "addKnowledge",
        id: "mara-truth",
        actor: "mara",
        how: "knows",
        what: wreck,
        since: "confession",
      },
    );
    expect(viewpointGap(believing, "mara", wreck, "confession", 1)).toEqual({
      later: true,
      believes: [fog],
    });
    expect(viewpointTurns(believing, "mara", wreck, post)).toEqual([
      { what: fog, event: "confession", turn: "ends", how: "believes" },
      { what: wreck, event: "confession", turn: "starts", how: "knows" },
    ]);
  });

  test("a scene whose events have no position is placed by story order", () => {
    // Drift has no position, only a constraint putting it after the
    // confession; a scene showing it still has a time for the marks.
    const unplaced = run(
      story,
      { type: "addEvent", id: "drift", label: "Adrift", summary: "" },
      {
        type: "constrain",
        id: "drift-after",
        a: "confession",
        relation: "before",
        b: "drift",
      },
      { type: "addScene", id: "sea", title: "At sea", summary: "" },
      { type: "setSceneEvents", id: "sea", depicts: ["drift"] },
      {
        type: "addKnowledge",
        id: "mara-lamp-late",
        actor: "mara",
        how: "knows",
        what: lamp,
        since: "drift",
      },
    );
    const sea = unplaced.scenes[2];
    if (sea === undefined) throw new Error("no sea scene");
    expect(sceneSpan(unplaced, sea)).toEqual({
      opens: "drift",
      latest: "drift",
    });
    // Her record from the drift on doesn't hold as the scene opens.
    expect(viewpointGap(unplaced, "mara", lamp, "drift", 2)).toEqual({
      later: true,
      believes: [],
    });
    // And an earlier scene with no position tells her from its place in
    // story order, not before everything.
    const told = run(
      story,
      { type: "addEvent", id: "drift", label: "Adrift", summary: "" },
      {
        type: "constrain",
        id: "drift-after",
        a: "confession",
        relation: "before",
        b: "drift",
      },
      { type: "setSceneEvents", id: "night", depicts: ["drift"] },
      { type: "setSceneActors", id: "night", actors: ["ivo", "mara"] },
    );
    expect(viewpointGap(told, "mara", lamp, "confession", 1)).toEqual({
      later: true,
      believes: [],
    });
  });
});

describe("group membership", () => {
  const joined = run(
    base,
    {
      type: "addMembership",
      id: "ivo-crew",
      member: "ivo",
      group: "crew",
      since: "signs",
      until: "wreck",
    },
    {
      type: "addMembership",
      id: "ivo-back",
      member: "ivo",
      group: "crew",
      since: "confession",
    },
    { type: "addMembership", id: "mara-crew", member: "mara", group: "crew" },
  );

  test("is saved, and an older file without it reads the same", () => {
    const text = serializeStory(joined);
    expect(serializeStory(parseStory(text)._unsafeUnwrap())).toBe(text);
    expect(text).toContain('"member": "ivo"');
    expect(serializeStory(base)).not.toContain("memberships");
  });

  test("is refused for an unknown actor or event, a duplicate ID or itself", () => {
    const add = (
      over: Partial<Extract<StoryCommand, { type: "addMembership" }>>,
    ) =>
      refusal(joined, {
        type: "addMembership",
        id: "new",
        member: "mara",
        group: "crew",
        ...over,
      }).kind;
    expect(add({ group: "nobody" })).toBe("unknown_id");
    expect(add({ since: "never" })).toBe("unknown_id");
    expect(add({ id: "ivo-crew" })).toBe("duplicate_id");
    expect(add({ group: "mara" })).toBe("self_relation");
  });

  test("is updated, with none clearing a time, and removed", () => {
    const updated = run(joined, {
      type: "updateMembership",
      id: "ivo-crew",
      since: null,
      until: "letter",
    });
    expect(updated.memberships.find((m) => m.id === "ivo-crew")).toEqual({
      id: "ivo-crew",
      member: "ivo",
      group: "crew",
      until: "letter",
    });
    const removed = run(joined, { type: "removeMembership", id: "ivo-back" });
    expect(removed.memberships.map((m) => m.id)).toEqual([
      "ivo-crew",
      "mara-crew",
    ]);
    expect(refusal(joined, { type: "removeMembership", id: "nope" }).kind).toBe(
      "unknown_id",
    );
  });

  test("goes with its member or group, and loses a removed event", () => {
    expect(
      activeStory(
        run(joined, { type: "removeActor", id: "ivo" }),
      ).memberships.map((m) => m.id),
    ).toEqual(["mara-crew"]);
    expect(
      activeStory(run(joined, { type: "removeActor", id: "crew" })).memberships,
    ).toEqual([]);
    expect(
      run(joined, { type: "removeEvent", id: "wreck" }).memberships.find(
        (m) => m.id === "ivo-crew",
      ),
    ).toEqual({ id: "ivo-crew", member: "ivo", group: "crew", since: "signs" });
  });

  test("is rendered for member and group in story order, and linked", () => {
    const text = renderStory(joined);
    expect(text).toContain(
      "**The crew** (a group). Members: Mara; Ivo (from Ivo signs on until The wreck); Ivo (from The confession).",
    );
    expect(text).toContain(
      "**Ivo**. Member of The crew (from Ivo signs on until The wreck); The crew (from The confession).",
    );
    const direct = whatThisTouches(joined, { kind: "event", id: "wreck" })
      ._unsafeUnwrap()
      .direct.actor.map((t) => [t.ref.id, t.how]);
    expect(direct).toEqual([["ivo", ["leaves The crew then"]]]);
  });

  test("ending before it starts is a contradiction", () => {
    const backwards = run(joined, {
      type: "updateMembership",
      id: "ivo-back",
      until: "signs",
    });
    expect(storyContradictions(backwards).map((c) => c.message)).toEqual([
      '"Ivo" belongs to "The crew" until "Ivo signs on", which happens before "The confession", when it starts.',
    ]);
  });
});
