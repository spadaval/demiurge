import { describe, expect, spyOn, test } from "bun:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "../storage/memory";
import * as chronology from "../time/chronology";
import { applyStoryCommand, type StoryCommand } from "./commands";
import { sceneLearning, viewpointGap, viewpointTurns } from "./learning";
import * as order from "./order";
import { sceneCheck } from "./scene-check";
import { loadStory, saveStory } from "./store";
import { newStory, type Story } from "./story";

const run = (story: Story, ...commands: StoryCommand[]) =>
  commands.reduce(
    (s, c) => applyStoryCommand(s, c)._unsafeUnwrap().story,
    story,
  );
const fact = { kind: "fact", id: "lamp" } as const;
const base = run(
  newStory("A flashback"),
  { type: "addActor", id: "mara", name: "Mara", kind: "person", notes: "" },
  { type: "addActor", id: "ivo", name: "Ivo", kind: "person", notes: "" },
  ...["wreck", "discovery", "confession"].flatMap((id, i): StoryCommand[] => [
    { type: "addEvent", id, label: id, summary: "" },
    {
      type: "setPosition",
      event: id,
      frame: "world",
      position: { start: i + 1, end: i + 1 },
    },
  ]),
  {
    type: "addFact",
    id: "lamp",
    text: "The lamp was out",
    about: [{ kind: "actor", id: "mara" }],
  },
  {
    type: "addVersion",
    id: "fog",
    event: "wreck",
    text: "The fog caused it",
    by: ["ivo"],
  },
  { type: "addScene", id: "later", title: "Later confession", summary: "" },
  { type: "setSceneEvents", id: "later", depicts: ["confession"] },
  { type: "setSceneLinks", id: "later", how: "reveals", refs: [fact] },
  {
    type: "addScene",
    id: "flashback",
    title: "Discovery flashback",
    summary: "",
  },
  { type: "setSceneEvents", id: "flashback", depicts: ["discovery"] },
  { type: "setSceneViewpoint", id: "flashback", actor: "mara" },
  { type: "setSceneLinks", id: "flashback", how: "withholds", refs: [fact] },
);
const row = (story: Story, id = "lamp") =>
  sceneCheck(story, "flashback")?.knowledge.find((r) => r.ref.id === id);

describe("scene check evidence", () => {
  test("distinguishes the same untracked, known and believed fact when gap is undefined", () => {
    for (const how of [undefined, "knows", "believes"] as const) {
      const story = how
        ? run(base, {
            type: "addKnowledge",
            id: "holding",
            actor: "mara",
            how,
            what: fact,
          })
        : base;
      expect(viewpointGap(story, "mara", fact, "discovery", 1)).toBeUndefined();
      expect(row(story)?.status).toBe(
        how === undefined
          ? "Untracked knowledge"
          : how === "knows"
            ? "Known"
            : "Believed",
      );
      expect(row(story)?.evidence.length).toBe(how ? 1 : 0);
    }
  });

  test("a moved confession changes reader order without moving the flashback's belief boundary", () => {
    const story = run(
      base,
      {
        type: "addKnowledge",
        id: "fog-belief",
        actor: "mara",
        what: { kind: "version", id: "fog" },
        how: "believes",
        until: "discovery",
      },
      {
        type: "addKnowledge",
        id: "lamp-known",
        actor: "mara",
        what: fact,
        how: "knows",
        since: "discovery",
      },
    );
    const original = JSON.stringify(story);
    const check = sceneCheck(story, "flashback");
    expect(check?.opens).toBe("discovery");
    expect(check?.happened.map((e) => e.id)).toEqual(["wreck"]);
    expect(check?.depicted.map((e) => e.id)).toEqual(["discovery"]);
    expect(check?.before.told.map((r) => r.ref.id)).toContain("lamp");
    expect(check?.telling).toContainEqual({ how: "withholds", ref: fact });
    expect(row(story, "fog")?.status).toBe("Believed");
    expect(row(story)?.status).toBe("No current holding recorded");
    expect(row(story)?.turns).toEqual([
      { what: fact, event: "discovery", turn: "starts", how: "knows" },
    ]);
    expect(row(story, "fog")?.turns).toEqual([
      {
        what: { kind: "version", id: "fog" },
        event: "discovery",
        turn: "ends",
        how: "believes",
      },
    ]);
    expect(JSON.stringify(story)).toBe(original);
    const moved = run(story, { type: "moveScene", id: "later", index: 1 });
    expect(sceneCheck(moved, "flashback")?.before.told).toEqual([]);
    expect(row(moved)?.evidence).toEqual(row(story)?.evidence);
    expect(row(moved, "fog")?.evidence).toEqual(row(story, "fog")?.evidence);
    expect(row(moved)?.turns).toEqual(row(story)?.turns);
    expect(row(moved, "fog")?.turns).toEqual(row(story, "fog")?.turns);
  });

  test("a competing account is evidence of belief, not knowledge of the event", () => {
    const story = run(base, {
      type: "addKnowledge",
      id: "fog-belief",
      actor: "mara",
      what: { kind: "version", id: "fog" },
      how: "believes",
      until: "discovery",
    });
    expect(row(story, "wreck")?.status).toBe("Holds a competing account");
    expect(row(story, "wreck")?.evidence[0]?.record.id).toBe("fog-belief");
  });

  test("a disclosed knowledge record points to the subject's checked state", () => {
    const story = run(
      base,
      {
        type: "addKnowledge",
        id: "holding",
        actor: "mara",
        how: "believes",
        what: fact,
      },
      {
        type: "setSceneLinks",
        id: "later",
        how: "reveals",
        refs: [{ kind: "knowledge", id: "holding" }],
      },
    );
    expect(row(story, "holding")?.status).toBe(
      "Knowledge record; subject checked separately",
    );
    expect(row(story)?.status).toBe("Believed");
  });

  test("does not call an unplaced learning boundary known or unknown", () => {
    const unplaced = run(
      base,
      { type: "addEvent", id: "unplaced", label: "Unplaced", summary: "" },
      {
        type: "addKnowledge",
        id: "maybe",
        actor: "mara",
        what: fact,
        how: "knows",
        since: "unplaced",
      },
    );
    expect(row(unplaced)?.status).toBe("Opening knowledge uncertain");
    expect(
      sceneCheck(unplaced, "flashback")?.uncertainEvents.map((e) => e.id),
    ).toEqual(["unplaced"]);
    const noTime = run(unplaced, {
      type: "setSceneEvents",
      id: "flashback",
      depicts: [],
    });
    expect(sceneCheck(noTime, "flashback")?.opens).toBeUndefined();
    expect(row(noTime)?.status).toBe("Opening knowledge uncertain");
    const ambiguous = run(unplaced, {
      type: "setSceneEvents",
      id: "flashback",
      depicts: ["unplaced", "discovery"],
    });
    expect(sceneCheck(ambiguous, "flashback")?.opens).toBeUndefined();
  });

  test("constraint-only ordering supplies evidence without clock positions", () => {
    const story = { ...base, timeline: { ...base.timeline, positions: [] } };
    const ordered = run(
      story,
      {
        type: "constrain",
        id: "sequence",
        a: "wreck",
        b: "discovery",
        relation: "before",
      },
      {
        type: "addKnowledge",
        id: "earlier",
        actor: "mara",
        what: fact,
        how: "knows",
        since: "wreck",
      },
    );
    expect(row(ordered)?.status).toBe("Known");
  });

  test("no viewpoint and another person's knowledge never establish the viewpoint's state", () => {
    const tracked = run(base, {
      type: "addKnowledge",
      id: "other",
      actor: "ivo",
      what: fact,
      how: "knows",
    });
    expect(row(tracked)?.status).toBe("No holding established at opening");
    const none = run(tracked, {
      type: "setSceneViewpoint",
      id: "flashback",
      actor: null,
    });
    expect(row(none)?.status).toBe("No viewpoint recorded");
  });

  test("hides removed scenes and subjects, and restores the original evidence", () => {
    const before = sceneCheck(base, "flashback");
    const removedPrior = run(base, { type: "removeScene", id: "later" });
    expect(sceneCheck(removedPrior, "flashback")?.before.told).toEqual([]);
    expect(
      sceneCheck(
        run(removedPrior, { type: "restoreScene", id: "later" }),
        "flashback",
      )?.before,
    ).toEqual(before?.before);
    const removedActor = run(base, { type: "removeActor", id: "mara" });
    expect(row(removedActor)).toBeUndefined();
    expect(sceneCheck(removedActor, "flashback")?.viewpoint).toBeUndefined();
    expect(
      row(run(removedActor, { type: "restoreActor", id: "mara" }))?.status,
    ).toBe("Untracked knowledge");
    expect(
      sceneCheck(
        run(base, { type: "removeScene", id: "flashback" }),
        "flashback",
      ),
    ).toBeUndefined();
  });
});

const inferred = "Held by recorded participation or disclosure";
const tracked = run(base, {
  type: "addKnowledge",
  id: "other",
  actor: "ivo",
  what: fact,
  how: "knows",
});

describe("opening evidence uses chronology, never display ranks", () => {
  test("participation, objects and telling a version count only after the whole event", () => {
    for (const event of ["wreck", "discovery", "confession"]) {
      const story = run(
        tracked,
        { type: "addObject", id: "key", name: "Key", notes: "" },
        {
          type: "setParticipant",
          event,
          who: { kind: "actor", id: "mara" },
          role: "witness",
        },
        {
          type: "setParticipant",
          event,
          who: { kind: "object", id: "key" },
          role: "found",
        },
        {
          type: "addVersion",
          id: "account",
          event,
          by: ["mara"],
          text: "An account",
        },
        ...(
          [
            { kind: "event", id: event },
            { kind: "object", id: "key" },
            { kind: "version", id: "account" },
          ] as const
        ).map(
          (what): StoryCommand => ({
            type: "addKnowledge",
            id: `track-${what.kind}`,
            actor: "ivo",
            what,
            how: "knows",
          }),
        ),
        {
          type: "setSceneLinks",
          id: "flashback",
          how: "reveals",
          refs: [
            { kind: "event", id: event },
            { kind: "object", id: "key" },
            { kind: "version", id: "account" },
          ],
        },
      );
      for (const id of [event, "key", "account"])
        expect(row(story, id)?.status === inferred).toBe(event === "wreck");
    }
  });

  test("an inactive account does not override established participation", () => {
    const story = run(
      tracked,
      {
        type: "setParticipant",
        event: "wreck",
        who: { kind: "actor", id: "mara" },
        role: "witness",
      },
      {
        type: "addKnowledge",
        id: "future-account",
        actor: "mara",
        what: { kind: "version", id: "fog" },
        how: "believes",
        since: "confession",
      },
      {
        type: "addKnowledge",
        id: "other-event",
        actor: "ivo",
        what: { kind: "event", id: "wreck" },
        how: "knows",
      },
    );
    expect(row(story, "wreck")?.status).toBe(inferred);
    expect(
      viewpointGap(
        story,
        "mara",
        { kind: "event", id: "wreck" },
        "discovery",
        1,
      ),
    ).toBeUndefined();
  });

  test("unplaced disclosures stay uncertain in either manuscript order", () => {
    const story = run(
      tracked,
      { type: "setSceneEvents", id: "later", depicts: [] },
      { type: "setSceneActors", id: "later", actors: ["mara"] },
    );
    expect(row(story)?.status).toBe("Opening knowledge uncertain");
    expect(
      row(run(story, { type: "moveScene", id: "later", index: 1 }))?.status,
    ).toBe(row(story)?.status);
  });

  test("simultaneous events and renamed display ties cannot establish a prior disclosure", () => {
    for (const label of ["Alpha", "Zeta"]) {
      const story = run(
        tracked,
        {
          type: "setPosition",
          event: "confession",
          frame: "world",
          position: { start: 2, end: 2 },
        },
        { type: "setSceneActors", id: "later", actors: ["mara"] },
      );
      const event = story.timeline.events.find((e) => e.id === "confession");
      assert(event);
      event.label = label;
      expect(row(story)?.status).toBe("No holding established at opening");
    }
  });

  test("a scene must finish before opening, even when its starts are ordered", () => {
    const story = run(
      tracked,
      {
        type: "setPosition",
        event: "wreck",
        frame: "world",
        position: { start: 1, end: 4 },
      },
      { type: "setSceneEvents", id: "later", depicts: ["wreck"] },
      { type: "setSceneViewpoint", id: "later", actor: "mara" },
    );
    expect(row(story)?.status).not.toBe(inferred);
    // An explicit holding also begins after its since event has finished.
    const explicit = run(story, {
      type: "addKnowledge",
      id: "own",
      actor: "mara",
      what: fact,
      how: "knows",
      since: "wreck",
    });
    expect(row(explicit)?.status).not.toBe("Known");
    const multi = run(
      tracked,
      { type: "setSceneEvents", id: "later", depicts: ["wreck", "confession"] },
      { type: "setSceneViewpoint", id: "later", actor: "mara" },
    );
    expect(row(multi)?.status).not.toBe(inferred);
  });

  test("unrelated uncertainty cannot erase established disclosure evidence", () => {
    const story = run(
      tracked,
      { type: "setSceneEvents", id: "later", depicts: ["wreck"] },
      { type: "setSceneActors", id: "later", actors: ["mara"] },
      { type: "addEvent", id: "elsewhere", label: "Elsewhere", summary: "" },
    );
    expect(row(story)?.status).toBe(inferred);
    expect(
      row(run(story, { type: "moveScene", id: "later", index: 1 }))?.status,
    ).toBe(inferred);
    const unseen = run(story, {
      type: "setSceneActors",
      id: "later",
      actors: [],
    });
    expect(row(unseen)?.status).toBe("No holding established at opening");
    const uncertain = run(story, {
      type: "setSceneEvents",
      id: "later",
      depicts: ["elsewhere"],
    });
    expect(row(uncertain)?.status).toBe("Opening knowledge uncertain");
  });

  test("an earlier start cannot establish when a containing event ended", () => {
    const story = run(
      base,
      { type: "addEvent", id: "storm", label: "Storm", summary: "" },
      {
        type: "constrain",
        id: "inside",
        a: "wreck",
        b: "storm",
        relation: "during",
      },
    );
    // The wreck is over at opening, but the storm could still be raging.
    const check = sceneCheck(story, "flashback");
    expect(check?.happened.map((e) => e.id)).toEqual(["wreck"]);
    expect(check?.uncertainEvents.map((e) => e.id)).toEqual(["storm"]);

    // The upper bound of [0, 2) excludes the opening instant at 2.
    const finished = run(story, {
      type: "setPosition",
      event: "storm",
      frame: "world",
      position: { start: 0, end: 2 },
    });
    const earlier = sceneCheck(finished, "flashback");
    expect(earlier?.uncertainEvents).toEqual([]);
    expect(earlier?.happened.some((e) => e.id === "storm")).toBe(true);

    const ongoing = run(story, {
      type: "constrain",
      id: "still-raging",
      a: "discovery",
      b: "storm",
      relation: "during",
    });
    const overlap = sceneCheck(ongoing, "flashback");
    expect(overlap?.uncertainEvents).toEqual([]);
    expect(overlap?.happened.map((e) => e.id)).toEqual(["wreck"]);
  });

  test("nested during constraints establish an opening regardless of label or depict order", () => {
    const story = run(
      { ...tracked, timeline: { ...tracked.timeline, positions: [] } },
      {
        type: "constrain",
        id: "inside",
        a: "discovery",
        b: "confession",
        relation: "during",
      },
      {
        type: "constrain",
        id: "before",
        a: "wreck",
        b: "confession",
        relation: "before",
      },
      {
        type: "addKnowledge",
        id: "own",
        actor: "mara",
        what: fact,
        how: "knows",
        since: "wreck",
        until: "confession",
      },
    );
    for (const depicts of [
      ["discovery", "confession"],
      ["confession", "discovery"],
    ]) {
      const nested = run(story, {
        type: "setSceneEvents",
        id: "flashback",
        depicts,
      });
      expect(sceneCheck(nested, "flashback")?.opens).toBe("confession");
      expect(row(nested)?.status).toBe("Known");
      expect(
        sceneCheck(nested, "flashback")?.happened.map((e) => e.id),
      ).toEqual(["wreck"]);
    }
  });

  test("membership with uncertain boundaries cannot prove group participation", () => {
    const story = run(
      tracked,
      {
        type: "addActor",
        id: "crew",
        name: "Crew",
        kind: "organization",
        notes: "",
      },
      { type: "addEvent", id: "joined", label: "Joined", summary: "" },
      {
        type: "setParticipant",
        event: "wreck",
        who: { kind: "actor", id: "crew" },
        role: "witness",
      },
      { type: "setSceneEvents", id: "later", depicts: ["wreck"] },
      { type: "setSceneActors", id: "later", actors: ["crew"] },
      {
        type: "addMembership",
        id: "member",
        member: "mara",
        group: "crew",
        since: "joined",
      },
    );
    expect(row(story)?.status).toBe("Opening knowledge uncertain");
    const placed = run(story, {
      type: "setPosition",
      event: "joined",
      frame: "world",
      position: { start: 0, end: 0 },
    });
    expect(row(placed)?.status).toBe(inferred);
  });
});

test("persisted colon-containing IDs retain distinct changes and deduplicate the account", async () => {
  const story = run(
    base,
    { type: "addEvent", id: "then:discovery", label: "Earlier", summary: "" },
    {
      type: "setPosition",
      event: "then:discovery",
      frame: "world",
      position: { start: 1.5, end: 1.5 },
    },
    {
      type: "setSceneEvents",
      id: "flashback",
      depicts: ["then:discovery", "discovery"],
    },
    {
      type: "addFact",
      id: "lamp:then",
      text: "Green lamp",
      about: [{ kind: "actor", id: "mara" }],
    },
    {
      type: "addKnowledge",
      id: "first",
      actor: "mara",
      what: fact,
      how: "knows",
      since: "then:discovery",
    },
    {
      type: "addKnowledge",
      id: "second",
      actor: "mara",
      what: { kind: "fact", id: "lamp:then" },
      how: "knows",
      since: "discovery",
    },
    {
      type: "addKnowledge",
      id: "account",
      actor: "mara",
      what: { kind: "version", id: "fog" },
      how: "believes",
      until: "discovery",
    },
  );
  const storage = createMemoryStorage();
  (await saveStory(storage, story))._unsafeUnwrap();
  const saved = (await loadStory(storage))._unsafeUnwrap();
  const check = sceneCheck(saved, "flashback");
  assert(check);
  expect(check.changes.map((t) => [t.what.id, t.event, t.turn])).toEqual([
    ["lamp", "then:discovery", "starts"],
    ["fog", "discovery", "ends"],
    ["lamp:then", "discovery", "starts"],
  ]);
});

test("one chronology and event sort serve every reference without retaining stale worlds", () => {
  let story = base;
  for (let i = 0; i < 200; i++)
    story = run(
      story,
      { type: "addEvent", id: `event-${i}`, label: `Event ${i}`, summary: "" },
      {
        type: "setPosition",
        event: `event-${i}`,
        frame: "world",
        position: { start: 10 + i, end: 10 + i },
      },
      { type: "addScene", id: `scene-${i}`, title: `Scene ${i}`, summary: "" },
      { type: "setSceneEvents", id: `scene-${i}`, depicts: [`event-${i}`] },
      {
        type: "addFact",
        id: `fact-${i}`,
        text: `Fact ${i}`,
        about: [{ kind: "actor", id: "mara" }],
      },
      {
        type: "addKnowledge",
        id: `holding-${i}`,
        actor: "mara",
        what: { kind: "fact", id: `fact-${i}` },
        how: "believes",
        since: `event-${i}`,
      },
    );
  story = run(story, {
    type: "moveScene",
    id: "flashback",
    index: story.scenes.length - 1,
  });
  const compile = spyOn(chronology, "compileChronology");
  const sort = spyOn(order, "eventsInStoryOrder");
  try {
    const check = sceneCheck(story, "flashback");
    assert(check);
    expect(compile).toHaveBeenCalledTimes(1);
    expect(sort).toHaveBeenCalledTimes(1);
    expect(check.knowledge.filter((r) => r.ref.kind === "fact")).toHaveLength(
      201,
    );
    expect(
      check.before.told.filter((r) => r.ref.kind === "event"),
    ).toHaveLength(201);
  } finally {
    compile.mockRestore();
    sort.mockRestore();
  }
  const events = order.eventsInStoryOrder(story);
  const queries = sceneLearning(story, events);
  const scene = story.scenes.at(-1);
  assert(scene);
  for (const ref of [
    fact,
    { kind: "event", id: "wreck" },
    { kind: "version", id: "fog" },
  ] as const)
    expect(queries.turns("mara", ref, scene)).toEqual(
      viewpointTurns(story, "mara", ref, scene),
    );
  // Reuse the actual object identity with changed source records: no global memo.
  expect(row(tracked)?.status).toBe("No holding established at opening");
  const otherWorld = structuredClone(tracked);
  const holding = otherWorld.knowledge.find((k) => k.id === "other");
  assert(holding);
  holding.actor = "mara";
  expect(row(otherWorld)?.status).toBe("Known");
  holding.actor = "ivo";
  expect(row(otherWorld)?.status).toBe("No holding established at opening");
});
