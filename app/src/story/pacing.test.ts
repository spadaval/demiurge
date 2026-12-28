import { describe, expect, test } from "bun:test";
import { ninefoldStory } from "../demo/ninefold-story";
import { lighthouse } from "./fixtures/lighthouse";
import { longStory } from "./fixtures/long-story";
import {
  analyzePacing,
  type Pacing,
  pacingLines,
  pacingRefText,
  pacingSignals,
} from "./pacing";
import { formatRef } from "./refs";
import { newStory, type Ref, type Scene, type Story } from "./story";

const fact = (id: string): Ref => ({ kind: "fact", id });
const lamp: Ref = { kind: "object", id: "lamp" };

/** Scenes `s1`, `s2`… with these links, over a world with an event `e1`,
 * `e2`… for each, of which none turns anything until it is told to. */
function story(
  scenes: readonly Partial<Scene>[],
  more: Partial<Story> = {},
): Story {
  const base = newStory("");
  return {
    ...base,
    actors: [{ id: "mara", name: "Mara", kind: "person", notes: "" }],
    objects: [{ id: "lamp", name: "The lamp", notes: "" }],
    facts: scenes.map((_, i) => ({
      id: `f${i + 1}`,
      text: `Fact ${i + 1}`,
      about: [],
    })),
    drives: [
      {
        id: "keep",
        actorId: "mara",
        want: "Keep the lamp lit",
        stakes: "",
        method: "",
        origins: [],
        relations: [],
        turns: [],
      },
    ],
    timeline: {
      ...base.timeline,
      events: scenes.map((_, i) => ({
        id: `e${i + 1}`,
        label: `Event ${i + 1}`,
        summary: "",
      })),
    },
    scenes: scenes.map((links, i) => ({
      id: `s${i + 1}`,
      title: `Scene ${i + 1}`,
      summary: "",
      actors: [],
      depicts: [],
      pressures: [],
      reveals: [],
      implies: [],
      withholds: [],
      plants: [],
      paysOff: [],
      ...links,
    })),
    ...more,
  };
}

const said = (pacing: Pacing) =>
  pacingSignals(pacing).map(
    ({ kind, about, scenes, quiet }) =>
      `${kind} ${about ? pacingRefText(about) : "-"} ${scenes.map(({ id }) => id).join(",")} ${quiet}`,
  );
const signals = (s: Story) => said(analyzePacing(s));

/** A scene that reveals its own fact, and one that only shows its event. */
const tells = (i: number): Partial<Scene> => ({ reveals: [fact(`f${i}`)] });
const shows = (i: number): Partial<Scene> => ({ depicts: [`e${i}`] });
const many = (count: number, make: (i: number) => Partial<Scene>) =>
  Array.from({ length: count }, (_, i) => make(i + 1));

describe("what turns in a scene", () => {
  test("is counted by kind, from the events it shows and what it tells", () => {
    const { scenes } = analyzePacing(lighthouse);
    expect(scenes.map(({ scene, counts }) => [scene.id, counts])).toEqual([
      [
        "arrival",
        {
          state: 1,
          count: 3,
          drive: 1,
          membership: 1,
          etude: 1,
          plants: 1,
          opens: 1,
        },
      ],
      [
        "storm-night",
        {
          count: 1,
          drive: 2,
          knowledge: 1,
          membership: 1,
          reveals: 1,
          implies: 1,
        },
      ],
      ["confession", { reveals: 1, paysOff: 1, answers: 1 }],
    ]);
    const state = scenes[0]?.changes.find(({ kind }) => kind === "state");
    expect(state).toEqual({
      kind: "state",
      at: "storm",
      refs: [{ kind: "actor", id: "mara" }],
    });
  });

  test("a bond that starts and what a typed beat links count too", () => {
    const s = story([{ beats: ["b"] }, {}], {
      relationships: [
        {
          id: "r",
          from: { kind: "actor", id: "mara" },
          to: lamp,
          kind: "owns",
          note: "",
          since: "e1",
        },
      ],
      beats: [
        {
          id: "b",
          sceneId: "s1",
          name: "",
          summary: "",
          purpose: "",
          depicts: ["e1"],
          implies: [fact("f1")],
        },
      ],
    });
    const [first, second] = analyzePacing(s).scenes;
    expect(first?.counts).toEqual({ relationship: 1, implies: 1 });
    expect([first?.linked, second?.linked]).toEqual([true, false]);
  });
});

describe("a stretch that turns nothing", () => {
  const flat = [
    ...many(5, tells),
    ...many(4, (i) => shows(i + 5)),
    ...many(3, (i) => tells(i + 9)),
  ];

  test("is a statement with every scene of it", () => {
    const [found] = analyzePacing(story(flat)).zeroDeltaStretches;
    expect(found?.scenes.map(formatRef)).toEqual([
      "scene:s6",
      "scene:s7",
      "scene:s8",
      "scene:s9",
    ]);
    expect(found?.message).toStartWith(
      "The 4 scenes from “Scene 6” to “Scene 9” turn nothing that is recorded",
    );
  });

  test("ends where a change is recorded, and at two scenes is none", () => {
    const broken = flat.map((scene, i) =>
      i === 7 ? { ...scene, plants: [lamp], paysOff: [lamp] } : scene,
    );
    expect(signals(story(broken))).toEqual([]);
  });

  test("never has a scene that links nothing, which is a sketch", () => {
    const sketched = flat.map((scene, i) =>
      i >= 5 && i < 9 ? { actors: ["mara"] } : scene,
    );
    expect(signals(story(sketched))).toEqual([]);
  });

  test("isn't looked for in a story that mostly records no changes", () => {
    expect(
      signals(story([...many(2, tells), ...many(9, (i) => shows(i + 2))])),
    ).toEqual([]);
  });
});

describe("a set-up nothing came back to", () => {
  const plants = { plants: [lamp] };
  const paid = (scenes: Partial<Scene>[]) => [
    { plants: [fact("f1")] },
    { paysOff: [fact("f1")] },
    ...scenes,
  ];

  test("is overdue beside those the story did pay off", () => {
    const s = story(paid([plants, ...many(5, (i) => tells(i + 3))]));
    const [found] = analyzePacing(s).overduePlants;
    expect(found).toMatchObject({
      about: lamp,
      scenes: [{ kind: "scene", id: "s3" }],
      quiet: 5,
    });
    expect(found?.message).toBe(
      "“The lamp” is set up in “Scene 3” and not paid off so far. 5 scenes have been told since.",
    );
  });

  test("isn't, before five scenes or as long as others took", () => {
    expect(
      signals(story(paid([plants, ...many(4, (i) => tells(i + 3))]))),
    ).toEqual([]);
    // The other one took six scenes.
    expect(
      signals(
        story([
          { plants: [fact("f1"), lamp] },
          ...many(5, (i) => tells(i + 1)),
          { paysOff: [fact("f1")] },
          ...many(3, (i) => tells(i + 7)),
        ]),
      ),
    ).toEqual([]);
  });

  test("isn't, in a story that has paid nothing off yet", () => {
    expect(signals(story([plants, ...many(12, (i) => tells(i + 1))]))).toEqual(
      [],
    );
  });

  test("isn't, once a later scene reveals it, however it is linked", () => {
    expect(
      signals(
        story(
          paid([plants, { reveals: [lamp] }, ...many(8, (i) => tells(i + 4))]),
        ),
      ),
    ).toEqual([]);
  });

  test("counts from where it last came up, as in an event it is part of", () => {
    const s = story(
      paid([
        plants,
        ...many(2, (i) => tells(i + 3)),
        { depicts: ["e6"], reveals: [fact("f6")] },
        ...many(5, (i) => tells(i + 6)),
      ]),
      { participants: [{ event: "e6", who: lamp, role: "" }] },
    );
    expect(signals(s)).toEqual(["overdue_plant object:lamp s3,s6 5"]);
  });
});

describe("a question left hanging", () => {
  const question = (id: string, opensAt?: string, answeredAt?: string) => ({
    id,
    question: `What of ${id}?`,
    ...(opensAt ? { opensAt } : {}),
    ...(answeredAt ? { answeredAt } : {}),
  });

  test("is stale beside the answers the story gives", () => {
    const s = story(many(8, tells), {
      readerQuestions: [
        question("quick", "s1", "s2"),
        question("why", "s2"),
        question("never-asked"),
      ],
    });
    expect(signals(s)).toEqual(["stale_question reader-question:why s2 6"]);
    expect(analyzePacing(s).staleQuestions[0]?.message).toContain(
      "waiting since “Scene 2” to learn: What of why?",
    );
  });

  test("isn't, where nothing is answered or a scene brings it up", () => {
    const why = question("why", "s2");
    expect(signals(story(many(12, tells), { readerQuestions: [why] }))).toEqual(
      [],
    );
    const raised = many(8, tells);
    raised[4] = { implies: [{ kind: "readerQuestion", id: "why" }] };
    expect(
      signals(
        story(raised, { readerQuestions: [question("q", "s1", "s2"), why] }),
      ),
    ).toEqual([]);
  });
});

describe("a thread out of sight", () => {
  const pressed = (...at: number[]) =>
    many(14, (i) => ({
      ...tells(i),
      ...(at.includes(i) ? { pressures: ["keep"] } : {}),
    }));

  test("is a gap much longer than its others, or what follows its last", () => {
    expect(signals(story(pressed(1, 2, 3, 10, 12, 14)))).toEqual([
      "thread_gap drive:keep s3,s10 6",
    ]);
    expect(signals(story(pressed(1, 3, 5)))).toEqual([
      "thread_gap drive:keep s5 9",
    ]);
  });

  test("isn't, for one with a slow pace, too few scenes, or an end", () => {
    expect(signals(story(pressed(1, 7, 13)))).toEqual([]);
    expect(signals(story(pressed(1, 2)))).toEqual([]);
    const s = story(pressed(1, 3, 5));
    const over = s.drives.map((drive) => ({
      ...drive,
      turns: [{ how: "satisfied" as const, at: "e5", note: "" }],
    }));
    expect(signals({ ...s, drives: over })).toEqual([]);
  });

  test("an Etude of the telling has gaps, and is over after its last scene", () => {
    const linked = (...ids: string[]) =>
      story(many(14, tells), {
        etudes: [{ id: "arc", title: "The arc", summary: "", scope: "story" }],
        etudeLinks: ids.map((id) => ({
          etudeId: "arc",
          target: { kind: "scene" as const, id },
        })),
      });
    expect(signals(linked("s1", "s2", "s3", "s12"))).toEqual([
      "thread_gap etude:arc s3,s12 8",
    ]);
    expect(signals(linked("s1", "s2", "s3"))).toEqual([]);
  });
});

test("a sparse but sound story gets no signals", () => {
  // The fixture, an empty world, a book that pays nothing off, and a sketch of twenty scenes with
  // a few events, one motivation, a set-up and a question.
  const sketch = many(20, (i) =>
    i === 1
      ? { depicts: ["e1"], plants: [lamp], pressures: ["keep"] }
      : i % 4 === 0
        ? shows(i)
        : {},
  );
  for (const s of [
    newStory(""),
    lighthouse,
    longStory(40),
    story(sketch, {
      readerQuestions: [{ id: "q", question: "Why?", opensAt: "s1" }],
    }),
  ])
    expect(signals(s)).toEqual([]);
  // The demo's key is set up and never named again, and that is all.
  expect(signals(ninefoldStory())).toEqual([
    "overdue_plant object:door-key scene-3-1 5",
  ]);
});

test("what is in Trash is no part of it", () => {
  const s = story([
    ...many(5, tells),
    ...many(3, (i) => shows(i + 5)),
    tells(9),
  ]);
  expect(signals(s)).toHaveLength(1);
  const trashed = { ...s, trash: [{ kind: "scene" as const, id: "s7" }] };
  expect(signals(trashed)).toEqual([]);
  expect(analyzePacing(trashed).scenes).toHaveLength(8);
});

test("as lines, the signals come before what each scene turns", () => {
  const s = story([...many(5, tells), ...many(3, (i) => shows(i + 5)), {}]);
  const lines = pacingLines(s, analyzePacing(s));
  expect(lines[1]).toEndWith("[scene:s6, scene:s8]");
  expect(lines).toContain("- scene:s1 (“Scene 1”): 1 revealed");
  expect(lines).toContain("- scene:s6 (“Scene 6”): nothing recorded");
  expect(lines).toContain("- scene:s9 (“Scene 9”): links nothing yet");
});
