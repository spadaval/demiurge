import { describe, expect, test } from "bun:test";
import { applyStoryCommands } from "./commands";
import { newStory, parseStory, type Story, serializeStory } from "./story";
import { activeStory } from "./trash";
import { planRemove, planWrite, type StoryPlan } from "./write";
import { WRITE } from "./write-schema";

const lighthouse: Story = parseStory(
  await Bun.file(
    new URL("./fixtures/lighthouse.story.json", import.meta.url),
  ).text(),
)._unsafeUnwrap();

/** What a model's arguments do: the plan, and the story after it. */
function write(story: Story, args: unknown): { plan: StoryPlan; after: Story } {
  const plan = WRITE.parse(args, "")
    .andThen((parsed) => planWrite(story, parsed))
    .match(
      (made) => made,
      (issues) => {
        throw new Error(JSON.stringify(issues, null, 2));
      },
    );
  const after = applyStoryCommands(story, plan.commands)._unsafeUnwrap().story;
  // Whatever it planned is a bible that can be stored and read back.
  expect(parseStory(serializeStory(after)).isOk()).toBe(true);
  return { plan, after };
}

/** What a refused call says, one `path: message` for each mistake. */
function refused(story: Story, args: unknown): string[] {
  const issues = WRITE.parse(args, "")
    .andThen((parsed) => planWrite(story, parsed))
    ._unsafeUnwrapErr();
  return issues.map(({ path, message }) => `${path}: ${message}`);
}

const byId = <T extends { id: string }>(items: readonly T[], id: string): T => {
  const found = items.find((item) => item.id === id);
  if (found === undefined) throw new Error(`no ${id}`);
  return found;
};

/** One of every kind, each naming ones that come later in the call. */
const EVERYTHING = {
  world: { premise: "A town drowns slowly.", genre: "gothic", tense: "past" },
  folders: [
    { ref: "folder:wards", name: "Wards", parent: "folder:town" },
    { ref: "folder:town", name: "Town", description: "Everyone in it" },
  ],
  actors: [
    {
      ref: "actor:nell",
      name: "Nell",
      kind: "person",
      notes: "Bell-ringer.",
      aliases: ["the ringer"],
      folder: "folder:wards",
      memberOf: [{ group: "actor:bellmen", since: "event:flood" }],
    },
    { ref: "actor:bellmen", name: "The Bellmen", kind: "organization" },
  ],
  entities: [
    { ref: "entity:low-town", name: "Low Town", kind: "place", tags: ["wet"] },
  ],
  objects: [{ ref: "object:bell", name: "The bell", status: "cracked" }],
  events: [
    {
      ref: "event:flood",
      label: "The flood",
      summary: "The wall was opened by hand.",
      when: { start: "1954-10-12" },
      who: [
        { ref: "actor:nell", role: "witness" },
        { ref: "object:bell", role: "rung" },
      ],
      causes: ["event:vote"],
      order: [{ relation: "after", event: "event:vote", gap: "3d" }],
    },
    { ref: "event:vote", label: "The vote" },
  ],
  drives: [
    {
      ref: "drive:tell",
      actor: "actor:nell",
      want: "Tell who opened the wall",
      origins: ["event:flood"],
      relations: [{ drive: "drive:hush", type: "opposes" }],
      turns: [{ how: "renounced", at: "event:flood", note: "She is afraid." }],
    },
    { ref: "drive:hush", actor: "actor:bellmen", want: "Keep it quiet" },
  ],
  facts: [
    {
      ref: "fact:wall",
      text: "The wall opens only from inside.",
      about: ["entity:low-town"],
    },
  ],
  versions: [
    {
      ref: "version:storm",
      event: "event:flood",
      text: "The sea broke the wall.",
      by: ["actor:bellmen"],
    },
  ],
  knowledge: [
    {
      ref: "knowledge:nell-saw",
      actor: "actor:nell",
      how: "knows",
      what: "fact:wall",
      since: "event:flood",
    },
  ],
  counts: [
    {
      ref: "count:dead",
      label: "The dead",
      direction: "rises",
      values: [{ at: "event:flood", value: 40 }],
    },
  ],
  openQuestions: [
    {
      ref: "open-question:who",
      question: "Who opened the wall?",
      about: ["event:flood"],
      answer: "candidate:who/nell",
    },
  ],
  candidates: [
    {
      ref: "candidate:who/nell",
      answer: "Nell did.",
      touches: ["drive:tell"],
    },
    {
      ref: "candidate:who/mayor",
      answer: "The mayor.",
      rejected: "Too easy.",
    },
  ],
  books: [{ ref: "book:one", title: "Low Water", pov: "first person" }],
  chapters: [
    { ref: "chapter:two", title: "After", book: "book:one" },
    {
      ref: "chapter:one",
      title: "Before",
      book: "book:one",
      after: "start",
    },
  ],
  scenes: [
    {
      ref: "scene:bell",
      title: "The bell",
      chapter: "chapter:one",
      after: "scene:wall",
      actors: ["actor:nell"],
      viewpoint: "actor:nell",
      depicts: ["event:flood"],
      pressures: ["drive:tell"],
      reveals: ["version:storm"],
      withholds: ["candidate:who/nell"],
      plants: ["object:bell"],
      tags: ["opening"],
    },
    { ref: "scene:wall", title: "The wall", chapter: "chapter:one" },
  ],
  readerQuestions: [
    {
      ref: "reader-question:who",
      question: "Who opened it?",
      opensAt: "scene:bell",
    },
  ],
  deliberateGaps: [
    {
      gap: "drive-without-origin",
      ref: "drive:hush",
      reason: "They always have.",
    },
  ],
};

describe("write", () => {
  test("makes one of every kind in one call, in any order", () => {
    const { plan, after } = write(newStory(""), EVERYTHING);
    expect(plan.created.sort()).toEqual(
      Object.values(EVERYTHING)
        .flatMap((list) =>
          Array.isArray(list)
            ? list.flatMap((record) => ("gap" in record ? [] : [record.ref]))
            : [],
        )
        .sort(),
    );
    // Deliberate gaps are not records, so the world is what changed.
    expect(plan.changed.map(({ ref }) => ref)).toContain("world");
    expect(plan.dropped).toEqual([]);

    expect(after).toMatchObject({
      premise: "A town drowns slowly.",
      genre: "gothic",
      tense: "past",
    });
    expect(byId(after.folders, "wards").parentId).toBe("town");
    expect(byId(after.actors, "nell")).toMatchObject({
      folderId: "wards",
      aliases: ["the ringer"],
    });
    expect(after.memberships).toMatchObject([
      { member: "nell", group: "bellmen", since: "flood" },
    ]);
    expect(byId(after.drives, "tell")).toMatchObject({
      actorId: "nell",
      origins: ["flood"],
      relations: [{ to: "hush", type: "opposes" }],
      turns: [{ how: "renounced", at: "flood" }],
    });
    expect(after.causes).toEqual([{ cause: "vote", effect: "flood" }]);
    expect(after.timeline.constraints).toMatchObject([
      { a: "flood", relation: "after", b: "vote" },
    ]);
    expect(after.timeline.positions).toMatchObject([{ event: "flood" }]);
    expect(after.participants).toHaveLength(2);
    expect(byId(after.openQuestions, "who")).toMatchObject({
      answer: "nell",
      candidates: [{ id: "nell" }, { id: "mayor", rejected: "Too easy." }],
    });
    expect(after.scenes.map((s) => [s.id, s.chapterId, s.bookId])).toEqual([
      ["wall", "one", "one"],
      ["bell", "one", "one"],
    ]);
    expect(byId(after.scenes, "bell")).toMatchObject({
      viewpoint: "nell",
      depicts: ["flood"],
      pressures: ["tell"],
      reveals: [{ kind: "version", id: "storm" }],
    });
    expect(
      after.chapters.sort((a, b) => a.order - b.order).map(({ id }) => id),
    ).toEqual(["one", "two"]);
    expect(byId(after.readerQuestions, "who").opensAt).toBe("bell");
    expect(after.deliberateGaps).toHaveLength(1);
  });

  test("the same call again changes nothing", () => {
    const { after } = write(newStory(""), EVERYTHING);
    const again = write(after, EVERYTHING);
    expect(again.plan.created).toEqual([]);
    expect(again.plan.changed).toEqual([]);
    expect(again.after).toEqual(after);
  });

  test("a field left out stays, and a given list replaces and says what it dropped", () => {
    const { plan, after } = write(lighthouse, {
      actors: [{ ref: "actor:mara", notes: "Keeper, and a liar." }],
      scenes: [{ ref: "scene:arrival", actors: ["actor:mara"] }],
      events: [
        { ref: "event:wreck", causes: [], who: [] },
        { ref: "event:storm", summary: "One night." },
      ],
    });
    expect(byId(after.actors, "mara")).toEqual({
      ...byId(lighthouse.actors, "mara"),
      notes: "Keeper, and a liar.",
    });
    expect(byId(after.scenes, "arrival")).toEqual({
      ...byId(lighthouse.scenes, "arrival"),
      actors: ["mara"],
    });
    expect(plan.changed).toEqual([
      { ref: "actor:mara", fields: ["notes"] },
      { ref: "event:wreck", fields: ["who", "causes"] },
      { ref: "event:storm", fields: ["summary"] },
      { ref: "scene:arrival", fields: ["actors"] },
    ]);
    expect(plan.dropped).toEqual([
      { ref: "event:wreck", field: "who", items: ["actor:ivo"] },
      { ref: "event:wreck", field: "causes", items: ["event:storm"] },
      { ref: "scene:arrival", field: "actors", items: ["actor:ivo"] },
    ]);
  });

  test("text written over is given back, unless the new text still has it", () => {
    const was = "He ran the light for years.";
    const { after } = write(lighthouse, {
      actors: [
        { ref: "actor:mara", summary: was },
        { ref: "actor:ivo", summary: was, status: "alive" },
      ],
    });
    const { plan } = write(after, {
      actors: [
        { ref: "actor:mara", summary: "He sells rope." },
        { ref: "actor:ivo", summary: `${was} Then he left.`, status: "dead" },
      ],
    });
    expect(plan.replaced).toEqual([
      { ref: "actor:mara", field: "summary", was },
    ]);
  });

  test('"" and null clear a field', () => {
    const { after } = write(lighthouse, {
      actors: [{ ref: "actor:mara", folder: "" }],
      scenes: [{ ref: "scene:arrival", viewpoint: "" }],
      counts: [{ ref: "count:oil", total: null, direction: "" }],
      events: [{ ref: "event:storm", when: null }],
      openQuestions: [
        { ref: "open-question:why-leave", answer: "" },
        { ref: "open-question:who-lit", leftOpen: "" },
      ],
    });
    expect(byId(after.actors, "mara").folderId).toBeUndefined();
    expect(byId(after.scenes, "arrival").viewpoint).toBeUndefined();
    expect(byId(after.counts, "oil").total).toBeUndefined();
    expect(byId(after.counts, "oil").direction).toBeUndefined();
    expect(
      after.timeline.positions.filter(({ event }) => event === "storm"),
    ).toEqual([]);
    expect(byId(after.openQuestions, "why-leave").answer).toBeUndefined();
    expect(byId(after.openQuestions, "who-lit").leftOpen).toBeUndefined();
  });

  test("records merged into another are written under the one they became", () => {
    const { plan } = write(lighthouse, {
      actors: [{ ref: "actor:entry-doc-mara", notes: "Same Mara." }],
    });
    expect(plan.changed).toEqual([{ ref: "actor:mara", fields: ["notes"] }]);
  });

  test("a mistake names its field, and says what would be right", () => {
    expect(
      refused(lighthouse, {
        actors: [{ ref: "actor:marra", notes: "Tall." }],
        scenes: [
          {
            ref: "scene:arrival",
            actors: ["actor:ivor"],
            depicts: ["fact:oil-runs-out"],
          },
        ],
      }),
    ).toEqual([
      'scenes[0].depicts[0]: must be event:id, not "fact:oil-runs-out"',
    ]);
    const issues = refused(lighthouse, {
      actors: [{ ref: "actor:mar", notes: "Tall." }],
      scenes: [
        { ref: "scene:arrival", actors: ["actor:ivor", "skerry-point"] },
      ],
      events: [{ ref: "event:storm", causes: ["event:strm"] }],
    });
    expect(issues).toHaveLength(4);
    expect(issues[0]).toContain("actors[0]: actor:mar is new, so it needs");
    expect(issues[0]).toContain('Did you mean actor:mara ("Mara")');
    expect(issues).toContainEqual(
      expect.stringMatching(
        /^scenes\[0\]\.actors\[0\]: actor:ivor does not exist\. .*actor:ivo/,
      ),
    );
    expect(issues).toContainEqual(
      expect.stringMatching(
        /^scenes\[0\]\.actors\[1\]: actor:skerry-point does not exist\. .*entity:skerry-point/,
      ),
    );
    expect(issues).toContainEqual(
      expect.stringContaining("events[0].causes[0]: event:strm does not exist"),
    );
  });

  test("a link to a record that failed isn't a second mistake", () => {
    expect(
      refused(newStory(""), {
        actors: [{ ref: "actor:nell" }],
        drives: [{ ref: "drive:tell", want: "Tell", actor: "actor:nell" }],
        scenes: [{ ref: "scene:one", title: "One", actors: ["actor:nell"] }],
      }),
    ).toHaveLength(1);
  });

  test("the same record twice, and circles, are refused", () => {
    expect(
      refused(lighthouse, {
        actors: [
          { ref: "actor:mara", notes: "a" },
          { ref: "mara", notes: "b" },
        ],
      })[0],
    ).toContain("actor:mara is also actors[0]");
    expect(
      refused(newStory(""), {
        scenes: [
          { ref: "scene:a", title: "A", after: "scene:b" },
          { ref: "scene:b", title: "B", after: "scene:a" },
        ],
      })[0],
    ).toContain("goes round in a circle");
  });

  test("a scene moves with after, and not to two places at once", () => {
    const order = (story: Story) => activeStory(story).scenes.map((s) => s.id);
    expect(order(lighthouse)).toEqual(["arrival", "storm-night", "confession"]);
    expect(
      order(
        write(lighthouse, {
          scenes: [{ ref: "scene:confession", after: "start" }],
        }).after,
      ),
    ).toEqual(["confession", "arrival", "storm-night"]);
    const { after } = write(lighthouse, {
      scenes: [{ ref: "scene:confession", after: "scene:arrival" }],
    });
    expect(order(after)).toEqual(["arrival", "confession", "storm-night"]);
    expect(byId(after.scenes, "confession").chapterId).toBe(
      byId(after.scenes, "arrival").chapterId,
    );
  });

  test("after the last scene of one chapter, in the next, is that one's start", () => {
    const { after, plan } = write(newStory(""), {
      chapters: [
        { ref: "chapter:one", title: "One" },
        { ref: "chapter:two", title: "Two", after: "chapter:one" },
      ],
      scenes: [
        { ref: "scene:a", title: "A", chapter: "chapter:one" },
        { ref: "scene:c", title: "C", chapter: "chapter:two" },
        {
          ref: "scene:b",
          title: "B",
          chapter: "chapter:two",
          after: "scene:a",
        },
      ],
    });
    expect(after.scenes.map((s) => [s.id, s.chapterId])).toEqual([
      ["a", "one"],
      ["b", "two"],
      ["c", "two"],
    ]);
    expect(plan.notes).toEqual([]);
    // Nothing is both in chapter one and after chapter two's last scene.
    expect(
      refused(after, {
        scenes: [{ ref: "scene:a", chapter: "chapter:one", after: "scene:c" }],
      })[0],
    ).toContain("scene:c is not in the chapter or book given");
    // Following a scene into another chapter is said, since nobody asked.
    expect(
      write(after, { scenes: [{ ref: "scene:a", after: "scene:b" }] }).plan
        .notes,
    ).toEqual(["scene:a is now in chapter:two, with the scene it follows."]);
    const { after: books } = write(after, {
      books: [
        { ref: "book:x", title: "X" },
        { ref: "book:y", title: "Y", after: "book:x" },
      ],
      chapters: [
        { ref: "chapter:one", book: "book:x" },
        { ref: "chapter:two", book: "book:y", after: "chapter:one" },
      ],
    });
    expect(books.chapters.map((c) => [c.id, c.bookId]).sort()).toEqual([
      ["one", "x"],
      ["two", "y"],
    ]);
  });

  test("an ID is never made of another kind's prefix, or of words", () => {
    expect(
      refused(lighthouse, {
        actors: [
          { ref: "person:nell", name: "Nell", kind: "person" },
          { ref: "Nell Marsh", name: "Nell", kind: "person" },
        ],
        entities: [{ ref: "place:cove", name: "Cove", kind: "place" }],
        scenes: [{ ref: "scene:arrival", actors: ["person:mara"] }],
      }).map((line) => line.replace(/ For a new one.*/, "")),
    ).toEqual([
      'actors[0].ref: must be actor:id, not "person:nell"',
      'actors[1].ref: must be actor:id, with no spaces, not "Nell Marsh".',
      'entities[0].ref: must be entity:id, not "place:cove"',
      'scenes[0].actors[0]: must be actor:id, not "person:mara"',
    ]);
    // One from before that has a colon in it is still reached by its ref.
    const { after } = write(newStory(""), {
      facts: [{ ref: "fact:old:one", text: "Old." }],
    });
    expect(after.facts.map(({ id }) => id)).toEqual(["old:one"]);
  });

  test("a place in the telling is a sibling or the start, and can't be cleared", () => {
    const [first, second] = lighthouse.scenes;
    expect(
      refused(lighthouse, {
        scenes: [
          { ref: `scene:${second?.id}`, after: "" },
          { ref: `scene:${first?.id}`, after: "chapter:one" },
        ],
        chapters: [{ ref: "chapter:new", title: "New", after: "" }],
        books: [{ ref: "book:new", title: "New", after: "scene:arrival" }],
      }),
    ).toEqual([
      `books[0].after: must be book:id, not "scene:arrival"`,
      `chapters[0].after: can't be cleared: give chapter:id, or "start" for first`,
      `scenes[0].after: can't be cleared: give scene:id, or "start" for first`,
      `scenes[1].after: must be scene:id, not "chapter:one"`,
    ]);
  });

  const TIDE = [
    {
      label: "BT",
      name: "Before Tide",
      direction: "backward",
      epoch: 0,
    },
    { label: "AT", name: "After Tide", direction: "forward", epoch: 0 },
  ];

  test("takes eras, and dates in them in the same call", () => {
    const { plan, after } = write(newStory(""), {
      world: { eras: TIDE },
      events: [
        { ref: "event:flood", label: "The flood", when: { start: "312 BT" } },
        {
          ref: "event:peace",
          label: "The peace",
          when: { start: "3-10-04 BT", end: "5 After Tide" },
        },
        { ref: "event:plain", label: "Plain", when: { start: "-40" } },
      ],
    });
    expect(after.eraConfig?.eras.map(({ id, label }) => [id, label])).toEqual([
      ["bt", "BT"],
      ["at", "AT"],
    ]);
    const start = (id: string) =>
      after.timeline.positions.find((p) => p.event === id);
    expect(start("flood")).toMatchObject({ start: -312, end: -311 });
    expect(start("peace")).toMatchObject({ end: 6 });
    expect(Math.floor(start("peace")?.start ?? 0)).toBe(-3);
    expect(start("plain")).toMatchObject({ start: -40, end: -39 });
    expect(plan.changed).toEqual([{ ref: "world", fields: ["eras"] }]);
    // Said again, it is all there already.
    expect(write(after, { world: { eras: TIDE } }).plan.commands).toEqual([]);
  });

  test("an era keeps its ID by its label or its name", () => {
    const { after } = write(newStory(""), { world: { eras: TIDE } });
    const { plan, after: renamed } = write(after, {
      world: {
        eras: [
          { ...TIDE[0], label: "BtT" },
          { ...TIDE[0], label: "BT", name: "Before all", epoch: -900 },
        ],
      },
    });
    // "BT" is the era it was, whatever else is new about it.
    expect(renamed.eraConfig?.eras.map(({ id }) => id)).toEqual(["btt", "bt"]);
    expect(plan.dropped).toEqual([
      { ref: "world", field: "eras", items: ["AT"] },
    ]);
    const { after: only } = write(after, {
      world: { eras: [{ ...TIDE[1], label: "CE" }] },
    });
    expect(only.eraConfig?.eras.map(({ id }) => id)).toEqual(["at"]);
    expect("eraConfig" in write(after, { world: { eras: [] } }).after).toBe(
      false,
    );
  });

  test("says which era is wrong, and that a date is in none", () => {
    expect(
      refused(newStory(""), {
        world: { eras: [TIDE[0], { ...TIDE[1], name: "before tide" }] },
      }),
    ).toEqual(['world.eras[1]: two eras are called "before tide"']);
    const dated = (start: string, eras: unknown = TIDE) =>
      refused(newStory(""), {
        world: { eras },
        events: [{ ref: "event:e", label: "E", when: { start } }],
      });
    expect(dated("12 BC")).toEqual([
      'events[0].when.start: "12 BC" is in none of the world\'s eras (BT, AT). Write it in one of those, add its era to world.eras, or write the year alone',
    ]);
    expect(dated("0 BT")).toEqual([
      'events[0].when.start: "0 BT" is no year: BT counts back from 1',
    ]);
    expect(dated("12 BC", [])[0]).toContain("-1000 for 1000 BC");
    // Longest-match era parsing works even when CE precedes BCE.
    const CE_FIRST = [
      {
        label: "CE",
        name: "Common Era",
        direction: "forward" as const,
        epoch: 0,
      },
      {
        label: "BCE",
        name: "Before Common Era",
        direction: "backward" as const,
        epoch: 0,
      },
    ];
    for (const start of ["44 BCE", "44 Before Common Era"]) {
      const result = write(newStory(""), {
        world: { eras: CE_FIRST },
        events: [{ ref: "event:ides", label: "Ides", when: { start } }],
      });
      expect(result.after.timeline.positions).toContainEqual(
        expect.objectContaining({ event: "ides", start: -44, end: -43 }),
      );
    }
    // Invalid present years are refused on write.
    for (const present of [0, -1, 1.5]) {
      expect(
        refused(newStory(""), {
          world: { eras: [{ ...TIDE[0], present }] },
        })[0],
      ).toContain("present");
    }
    expect(
      refused(newStory(""), {
        world: { eras: [{ ...TIDE[1], present: -1 }] },
      })[0],
    ).toContain("present");
  });

  test("puts events inside others, whatever order they are given in", () => {
    const event = (id: string, parent?: string) => ({
      ref: `event:${id}`,
      label: id,
      ...(parent === undefined ? {} : { parent }),
    });
    const parents = (story: Story) =>
      Object.fromEntries(
        story.timeline.events.flatMap(({ id, parentEventId }) =>
          parentEventId ? [[id, parentEventId]] : [],
        ),
      );
    const made = write(newStory(""), {
      events: [
        event("breach", "event:siege"),
        event("siege", "war"),
        event("war"),
      ],
    });
    expect(parents(made.after)).toEqual({ breach: "siege", siege: "war" });
    // Turned around in one call: each has to come out before it goes in.
    const turned = write(made.after, {
      events: [
        { ref: "event:war", parent: "event:siege" },
        { ref: "event:siege", parent: "event:breach" },
        { ref: "event:breach", parent: "" },
      ],
    });
    expect(parents(turned.after)).toEqual({ war: "siege", siege: "breach" });
    expect(turned.plan.changed).toEqual([
      { ref: "event:breach", fields: ["parent"] },
      { ref: "event:siege", fields: ["parent"] },
      { ref: "event:war", fields: ["parent"] },
    ]);
    expect(
      refused(made.after, {
        events: [{ ref: "event:war", parent: "event:breach" }],
      }),
    ).toEqual([
      "events[0].parent: event war can't be part of event breach, which is part of it",
    ]);
    expect(
      refused(made.after, {
        events: [{ ref: "event:war", parent: "event:peace" }],
      })[0],
    ).toContain("event:peace does not exist");
  });

  test("a removed event's parts move up, and remove says where to", () => {
    const { after } = write(newStory(""), {
      events: [
        { ref: "event:war", label: "War" },
        { ref: "event:siege", label: "Siege", parent: "event:war" },
        { ref: "event:breach", label: "Breach", parent: "event:siege" },
      ],
    });
    const notes = (...ids: string[]) =>
      planRemove(after, {
        refs: ids.map((id) => ({ kind: "event", id })),
        restore: [],
      })._unsafeUnwrap().notes;
    expect(notes("siege")).toEqual(["event:breach is now part of event:war."]);
    expect(notes("war", "siege")).toEqual([
      "event:breach is now part of no other event.",
    ]);
    expect(notes("war", "siege", "breach")).toEqual([]);
  });

  test("a mistake inside a field says whose it is, and words aren't refs", () => {
    expect(
      refused(lighthouse, {
        events: [
          {
            ref: "event:tide",
            order: [
              { relation: "after", event: "event:storm", tolerance: "1d" },
            ],
            when: { start: "soon" },
          },
        ],
        scenes: [{ ref: "scene:arrival", reveals: ["The lamp is out"] }],
        candidates: [{ ref: "candidate:debt", answer: "He owes them." }],
      }).map((issue) => issue.split(": ")[0]),
    ).toEqual([
      "events[0].when.start",
      "events[0].order[0].tolerance",
      "candidates[0].ref",
      "scenes[0].reveals[0]",
    ]);
    expect(
      refused(lighthouse, {
        scenes: [{ ref: "scene:arrival", reveals: ["The lamp is out"] }],
      })[0],
    ).toContain("Write it as a record in this call, such as a fact");
    expect(
      refused(lighthouse, {
        events: [{ ref: "event:wreck", causes: ["The rope parted."] }],
      }),
    ).toEqual([
      'events[0].causes[0]: must be event:id, with no spaces, not "The rope parted.". For a new one, make up a short ID, such as event:the-rope-parted, and write the record under it in this call.',
    ]);
  });

  test("a relation is said once, whichever of its drives says it", () => {
    const { plan, after } = write(lighthouse, {
      drives: [
        {
          ref: "drive:sell-light",
          relations: [{ drive: "drive:keep-light", type: "competes" }],
        },
      ],
    });
    const pairs = after.drives.flatMap((d) =>
      d.relations.map((r) => [d.id, r.type, r.to]),
    );
    expect(pairs).toEqual([["sell-light", "competes", "keep-light"]]);
    expect(plan.dropped).toEqual([
      {
        ref: "drive:sell-light",
        field: "relations",
        items: ["allies drive:leave-island"],
      },
    ]);
  });
});

describe("remove", () => {
  const remove = (
    story: Story,
    args: Parameters<typeof planRemove>[1],
  ): { plan: StoryPlan; after: Story } => {
    const plan = planRemove(story, args)._unsafeUnwrap();
    return {
      plan,
      after: applyStoryCommands(story, plan.commands)._unsafeUnwrap().story,
    };
  };

  test("trashes what has text, restores it, and takes the rest away", () => {
    const { plan, after } = remove(lighthouse, {
      refs: [
        { kind: "scene", id: "arrival" },
        { kind: "fact", id: "oil-runs-out" },
        { kind: "candidate", questionId: "why-leave", id: "grief" },
      ],
      restore: [],
    });
    expect(plan.removed).toEqual([
      "scene:arrival",
      "fact:oil-runs-out",
      "candidate:why-leave/grief",
    ]);
    expect(activeStory(after).scenes.map((s) => s.id)).not.toContain("arrival");
    expect(after.facts).toEqual([]);

    // In Trash it can't be written, and the answer says how to get it back.
    expect(
      refused(after, { scenes: [{ ref: "scene:arrival", summary: "x" }] })[0],
    ).toContain("in Trash. Bring it back with remove's restore");
    const back = remove(after, {
      refs: [],
      restore: [{ kind: "scene", id: "arrival" }],
    });
    expect(back.plan.restored).toEqual(["scene:arrival"]);
    expect(activeStory(back.after).scenes.map((s) => s.id)).toContain(
      "arrival",
    );
  });

  test("a ref that was merged into another says which, and removes nothing", () => {
    const mara = { kind: "actor", id: "entry-doc-mara" } as const;
    expect(
      planRemove(lighthouse, { refs: [mara], restore: [] })._unsafeUnwrapErr(),
    ).toEqual([
      {
        path: "refs[0]",
        message:
          "actor:entry-doc-mara was merged into actor:mara. To take that one away, give its ref.",
      },
    ]);
    const trashed = remove(lighthouse, {
      refs: [{ kind: "scene", id: "arrival" }],
      restore: [],
    }).after;
    const both = [{ kind: "scene", id: "arrival" }] as const;
    expect(
      planRemove(trashed, { refs: both, restore: both })._unsafeUnwrapErr(),
    ).toEqual([
      {
        path: "refs[0]",
        message: "scene:arrival is also in restore. Give one of the two.",
      },
    ]);
  });

  test("says what isn't there", () => {
    const issues = planRemove(lighthouse, {
      refs: [{ kind: "fact", id: "nothing" }],
      restore: [{ kind: "scene", id: "arrival" }],
    })._unsafeUnwrapErr();
    expect(issues.map(({ path }) => path).sort()).toEqual([
      "refs[0]",
      "restore[0]",
    ]);
  });
});
