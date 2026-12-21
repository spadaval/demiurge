import { describe, expect, test } from "bun:test";
import { applyStoryCommand, type StoryCommand } from "./commands";
import { viewpointGap } from "./learning";
import { sceneCheck } from "./scene-check";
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
