import { describe, expect, test } from "bun:test";
import { ninefoldStory } from "../demo/ninefold-story";
import { compileChronology } from "../time/chronology";
import { lighthouse } from "./fixtures/lighthouse";
import { storyGaps } from "./gaps";
import { sceneNow, sceneSpan, toldBefore, toldBeforeBeat } from "./learning";
import { formatRef } from "./refs";
import { sceneCheck } from "./scene-check";
import { projectScene, sceneEvidence } from "./scene-evidence";
import {
  effectiveSceneLinks,
  storyWithBeatLinks,
  storyWithOwnLinks,
} from "./scene-links";
import { scenesTouching } from "./scenes";
import {
  type Beat,
  newStory,
  questionState,
  type Ref,
  type Scene,
  type SceneView,
  type Story,
  type StoryView,
} from "./story";
import { unusedSetUps } from "./threads";
import { activeStory, isActiveStory } from "./trash";

const secret: Ref = { kind: "fact", id: "secret" };
const lamp: Ref = { kind: "object", id: "lamp" };

const scene = (id: string, more: Partial<Scene> = {}): Scene => ({
  id,
  title: id,
  summary: "",
  actors: [],
  depicts: [],
  pressures: [],
  reveals: [],
  implies: [],
  withholds: [],
  plants: [],
  paysOff: [],
  ...more,
});

const beat = (sceneId: string, id: string, more: Partial<Beat> = {}): Beat => ({
  id,
  sceneId,
  name: id,
  summary: "",
  purpose: "",
  ...more,
});

/** Two scenes, the second with three beats, in the order given. */
function story(
  beats: Record<string, Partial<Beat>>,
  order: string[] = Object.keys(beats),
  inScene: Partial<Scene> = {},
): Story {
  return {
    ...newStory("A lamp goes out."),
    facts: [
      { id: "secret", text: "Mara put the lamp out", about: [] },
      { id: "other", text: "The keeper saw it", about: [] },
    ],
    actors: [
      { id: "mara", name: "Mara", kind: "person", notes: "" },
      { id: "ivo", name: "Ivo", kind: "person", notes: "" },
    ],
    objects: [{ id: "lamp", name: "The lamp", notes: "" }],
    timeline: {
      ...newStory("").timeline,
      events: ["dusk", "storm", "wreck", "childhood"].map((id) => ({
        id,
        label: id,
        summary: "",
      })),
      positions: ["childhood", "dusk", "storm", "wreck"].map(
        (event, start) => ({
          event,
          frame: "world",
          start,
          end: start,
          precision: null,
          authority: { level: "asserted" as const },
        }),
      ),
    },
    scenes: [
      scene("first"),
      scene("s", { beats: order, ...inScene }),
      scene("after"),
    ],
    beats: Object.entries(beats).map(([id, more]) => beat("s", id, more)),
  };
}

const brief = (s: Story, id: string) => {
  const context = projectScene(s, "s", id);
  return {
    context,
    text: JSON.stringify(sceneEvidence(s, context), (_, value) =>
      value instanceof Map ? [...value] : value,
    ),
    told: context.reader.told.map(({ ref }) => formatRef(ref)),
  };
};

describe("a scene's links with its beats'", () => {
  test("are its own first, then its beats' in order, each once", () => {
    const s = story(
      {
        a: { depicts: ["storm"], reveals: [secret] },
        b: { depicts: ["wreck", "dusk"], plants: [lamp] },
      },
      ["b", "a"],
      { depicts: ["dusk"], reveals: [secret] },
    );
    const second = s.scenes[1] as Scene;
    expect(effectiveSceneLinks(s, second)).toMatchObject({
      depicts: ["dusk", "wreck", "storm"],
      reveals: [secret],
      plants: [lamp],
    });
    expect(second.depicts).toEqual(["dusk"]);
  });

  test("a scene doesn't rely on what an earlier beat of it told", () => {
    const s = story({
      a: { reveals: [secret] },
      b: { reliesOn: [secret, lamp] },
    });
    expect(effectiveSceneLinks(s, s.scenes[1] as Scene).reliesOn).toEqual([
      lamp,
    ]);
  });

  test("a story whose beats link nothing is read as it is, the same object", () => {
    for (const whole of [
      story({ a: { summary: "Mara lies", learns: "She is afraid" }, b: {} }),
      lighthouse,
      ninefoldStory(),
    ]) {
      const s = activeStory(whole);
      expect(storyWithBeatLinks(s)).toBe(s);
      for (const { id } of s.scenes)
        expect(projectScene(s, id, "a")).toEqual(projectScene(s, id));
    }
  });

  test("a scene with its beats' links can't be passed for a stored one", () => {
    // `tsc` fails here if either becomes assignable.
    type Fits<A, B> = [A] extends [B] ? true : false;
    const fits: [
      Fits<SceneView, Scene>,
      Fits<StoryView, Story>,
      Fits<ReturnType<typeof effectiveSceneLinks>, Scene>,
      Fits<Scene, SceneView>,
      Fits<Story, StoryView>,
    ] = [false, false, false, true, true];
    expect(fits).toHaveLength(5);
  });

  test("the projection can't be stored, and gives its stored links back", () => {
    const s = story({ a: { reveals: [secret] } });
    const read = storyWithBeatLinks(s);
    expect(isActiveStory(read)).toBe(true);
    expect(storyWithBeatLinks(read)).toBe(read);
    expect(storyWithOwnLinks(read)).toBe(s);
  });
});

describe("what one beat may see", () => {
  const lie = { withholds: [secret] };
  const truth = { reveals: [secret] };

  test("the first beat's brief keeps withheld what the third reveals", () => {
    const s = story({ one: lie, two: {}, three: truth });
    for (const id of ["one", "two"]) {
      const { context, text, told } = brief(s, id);
      expect(context.concealed.has("fact:secret")).toBe(true);
      expect(text).not.toContain("Mara put the lamp out");
      expect(told).toEqual([]);
    }
    expect(brief(s, "two").context.reader.withheld).toEqual([secret]);
    const third = brief(s, "three");
    expect(third.context.concealed.has("fact:secret")).toBe(false);
    expect(third.text).toContain("Mara put the lamp out");
  });

  test("it stays held back when the scene itself lists the reveal", () => {
    const s = story({ one: {}, two: truth }, undefined, {
      reveals: [secret, { kind: "fact", id: "other" }],
    });
    expect(brief(s, "one").text).not.toContain("Mara put the lamp out");
    // One no beat has taken is the whole scene's, so every beat may tell it.
    expect(brief(s, "one").text).toContain("The keeper saw it");
  });

  test("knowledge of a fact doesn't give away what a later beat reveals", () => {
    const s = {
      ...story({ one: {}, two: truth }, undefined, {
        reveals: [{ kind: "knowledge", id: "k" }],
      }),
      knowledge: [
        { id: "k", actor: "ivo", how: "knows" as const, what: secret },
      ],
    };
    expect(brief(s, "one").text).not.toContain("Mara put the lamp out");
    expect(brief(s, "two").text).toContain("Mara put the lamp out");
  });

  test("someone a later beat reveals isn't among the people yet", () => {
    const s = story(
      { one: {}, two: { reveals: [{ kind: "actor", id: "ivo" }] } },
      undefined,
      { actors: ["mara", "ivo"] },
    );
    expect(brief(s, "one").text).not.toContain("Ivo");
    expect(brief(s, "one").text).toContain("Mara");
    expect(brief(s, "two").text).toContain("Ivo");
  });

  test("reordering the beats moves what each has been told", () => {
    const beats = { one: {}, two: truth, three: {} };
    const told = (order: string[], id: string) =>
      toldBeforeBeat(story(beats, order), "s", id).told.map(({ ref }) =>
        formatRef(ref),
      );
    expect(told(["one", "two", "three"], "one")).toEqual([]);
    expect(told(["one", "two", "three"], "three")).toEqual(["fact:secret"]);
    expect(told(["two", "one", "three"], "one")).toEqual(["fact:secret"]);
    expect(told(["three", "two", "one"], "three")).toEqual([]);
    const moved = brief(story(beats, ["two", "one", "three"]), "one");
    expect(moved.context.concealed.has("fact:secret")).toBe(false);
    const before = brief(story(beats), "one");
    expect(before.context.concealed.has("fact:secret")).toBe(true);
  });

  test("it has what it relies on itself, not what another beat does", () => {
    const s = story(
      { one: { reliesOn: [lamp] }, two: { reliesOn: [secret] }, three: truth },
      undefined,
      { reliesOn: [{ kind: "fact", id: "other" }, lamp] },
    );
    const relies = (id: string) =>
      brief(s, id).context.scene.reliesOn?.map(formatRef);
    expect(relies("one")).toEqual(["object:lamp", "fact:other"]);
    expect(relies("three")).toEqual(["fact:other"]);
    const lines = (id: string) =>
      sceneEvidence(s, projectScene(s, "s", id)).lines.filter((line) =>
        line.startsWith("reliesOn: "),
      );
    expect(lines("one").join("\n")).toContain("The lamp");
    // Relying on what a later beat reveals doesn't tell it.
    expect(relies("two")).toEqual(["fact:secret", "fact:other"]);
    expect(brief(s, "two").text).not.toContain("Mara put the lamp out");
    expect(lines("three").join("\n")).not.toContain("lamp");
  });

  test("it sees its own event, and state as that event starts", () => {
    const s = {
      ...story({
        one: { depicts: ["dusk"] },
        two: {},
        three: { depicts: ["wreck"] },
        back: { depicts: ["childhood"], flashback: true },
      }),
      entityStates: [
        { id: "lit", subject: lamp, attribute: "status", value: "lit" },
        {
          id: "out",
          subject: lamp,
          attribute: "status",
          event: "storm",
          value: "out",
        },
      ],
    } as Story;
    const status = (id: string) =>
      projectScene(s, "s", id).entityStates.get("object:lamp")?.get("status");
    expect(status("one")).toMatchObject({ value: { value: "lit" } });
    expect(status("two")).toMatchObject({ value: { value: "lit" } });
    expect(status("three")).toMatchObject({ value: { value: "out" } });
    expect(status("back")).toMatchObject({ value: { value: "lit" } });
    expect(brief(s, "three").context.scene.depicts).toEqual(["wreck"]);
    expect(brief(s, "two").context.scene.depicts).toEqual([]);
  });
});

describe("what a beat links counts for the scene", () => {
  const paid = story({
    a: { plants: [lamp] },
    b: { paysOff: [lamp], reveals: [secret], pressures: ["d"] },
  });
  const told = {
    ...paid,
    drives: [
      {
        id: "d",
        actorId: "mara",
        want: "Rest",
        stakes: "",
        origins: [],
        method: "",
        relations: [],
        turns: [],
      },
    ],
  };

  test("an answer only a beat reveals is revealed, and a set-up only a beat pays off is used", () => {
    const question = {
      id: "why",
      question: "Why?",
      about: [],
      candidates: [{ id: "guilt", answer: "Guilt", touches: [] }],
      answer: "guilt",
    } as unknown as Story["openQuestions"][number];
    const s: Story = {
      ...story({
        a: {
          reveals: [{ kind: "candidate", questionId: "why", id: "guilt" }],
        },
      }),
      openQuestions: [question],
    };
    expect(questionState(s, question)).toEqual({
      state: "revealed",
      scene: "s",
    });
    expect(unusedSetUps(paid, 1)).toEqual([]);
    expect(unusedSetUps(story({ a: { plants: [lamp] } }), 1)).toEqual([
      { ref: lamp, title: "s", scene: "s" },
    ]);
  });

  test("later scenes have been told it, and gaps and scene lists see it", () => {
    expect(toldBefore(told, 2).told.map(({ ref }) => ref)).toEqual([
      secret,
      lamp,
    ]);
    expect(
      scenesTouching(told, { kind: "drive", id: "d" })._unsafeUnwrap(),
    ).toHaveLength(1);
    const gaps = storyGaps(told).map(
      (g) => `${g.kind} ${g.ref && formatRef(g.ref)}`,
    );
    expect(gaps).not.toContain("drive_without_scene drive:d");
    expect(gaps).not.toContain("scene_without_pressure scene:s");
    expect(gaps).toContain("scene_without_pressure scene:first");
  });

  test("a scene's evidence has where its events happen and what it takes as told", () => {
    const base = story({ a: { reveals: [secret] } }, ["a"], {
      depicts: ["storm"],
      reliesOn: [lamp, secret],
    });
    const s: Story = {
      ...base,
      timeline: {
        ...base.timeline,
        events: base.timeline.events.map((event) =>
          event.id === "storm" ? { ...event, location: lamp } : event,
        ),
      },
    };
    const { depicted, lines } = sceneEvidence(s, projectScene(s, "s", "a"));
    expect(depicted.join("\n")).toContain("location: object:lamp");
    const relies = lines.filter((line) => line.startsWith("reliesOn: "));
    expect(relies.join("\n")).toContain("object:lamp");
    // Not what a later beat only then tells.
    const early = story({ a: {}, b: { reveals: [secret] } }, ["a", "b"], {
      reliesOn: [secret],
    });
    const first = sceneEvidence(early, projectScene(early, "s", "a"));
    expect(first.lines.join("\n")).not.toContain("secret");
  });

  test("a flashback beat doesn't move the scene's opening or its now", () => {
    const s = story({
      now: { depicts: ["storm"] },
      back: { depicts: ["childhood"], flashback: true },
    });
    const second = s.scenes[1] as Scene;
    expect(sceneSpan(s, second)).toEqual({ opens: "storm", latest: "storm" });
    expect(sceneNow(s, second)).toBe("storm");
    expect(sceneCheck(s, "s")?.opens).toBe("storm");
    expect(sceneCheck(s, "s")?.depicted.map(({ id }) => id)).toEqual([
      "childhood",
      "storm",
    ]);
    expect(compileChronology(s.timeline, []).problems).toEqual([]);
  });
});
