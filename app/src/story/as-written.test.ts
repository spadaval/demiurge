import { describe, expect, test } from "bun:test";
import { ninefoldStory } from "../demo/ninefold-story";
import type { JsonObject } from "../llm/types";
import { asWritten } from "./as-written";
import { parseWhen, writeSpan, writeWhen } from "./calendar";
import { applyStoryCommands } from "./commands";
import { lighthouse } from "./fixtures/lighthouse";
import { allOf, type Readable, readableText, SEARCH_KINDS } from "./reading";
import { newStory, type Story } from "./story";
import { gapFrom } from "./when";
import { planWrite } from "./write";
import { WRITE, WRITE_FIELDS } from "./write-schema";

const read = (story: Story, target: Readable) => {
  const found = asWritten(story, target);
  if (found === undefined) throw new Error(`${readableText(target)} is gone`);
  return found;
};

/** Everything in a story, as the arguments of one `write`. */
function everything(story: Story): Record<string, JsonObject | JsonObject[]> {
  const args: Record<string, JsonObject[]> = {};
  for (const target of allOf(story)) {
    const { list, record } = read(story, target);
    args[list] = [...(args[list] ?? []), record];
  }
  return { world: read(story, { kind: "world" }).record, ...args };
}

const plan = (story: Story, args: unknown) =>
  planWrite(story, WRITE.parse(args, "")._unsafeUnwrap())._unsafeUnwrap();

/** The lighthouse with the times and gaps its file has none of. */
const timed: Story = applyStoryCommands(
  lighthouse,
  plan(lighthouse, {
    events: [
      { ref: "event:e-month", label: "m", when: { start: "1954-10" } },
      { ref: "event:e-day", label: "d", when: { start: "-1000-02-03" } },
      {
        ref: "event:e-minute",
        label: "n",
        when: { start: "1954-10-12 21:00", end: "1954-10-13", precision: "so" },
        order: [
          { relation: "after", event: "event:e-month", gap: "3d" },
          {
            relation: "after",
            event: "event:e-day",
            gap: "2w",
            tolerance: "1h",
          },
          { relation: "before", event: "event:storm", gap: "7.25" },
        ],
      },
      { ref: "event:e-years", label: "y", when: { start: "10", end: "20" } },
      {
        ref: "event:e-at",
        label: "a",
        when: { start: "612.8" },
        tags: ["omen"],
        location: "entity:skerry-point",
        canon: true,
      },
    ],
    scenes: [
      { ref: "scene:loose", title: "Somewhere", reliesOn: ["event:e-day"] },
    ],
    beats: [
      {
        ref: "beat:loose/b",
        name: "Second",
        summary: "They wait.",
        purpose: "Slow it down.",
        learns: "That the boat is late",
        holdsBack: "Why",
        flashback: true,
        depicts: ["event:e-day"],
        pressures: ["drive:keep-light"],
        reveals: ["event:e-month"],
        implies: ["actor:mara"],
        withholds: ["actor:ivo"],
        plants: ["object:lamp"],
        paysOff: ["object:lamp"],
        reliesOn: ["beat:loose/a", "fact:oil-runs-out"],
      },
      { ref: "beat:loose/a", name: "First", after: "start" },
    ],
    rules: [
      {
        ref: "rule:tide",
        name: "Nobody crosses at high tide",
        description: "The causeway floods.",
        code: "(world) => []",
        enabled: false,
        tags: ["sea"],
      },
    ],
    etudes: [
      {
        ref: "etude:drift",
        title: "The drift",
        scope: "world",
        trajectory: "The point is lost to the sea.",
      },
    ],
  }).commands,
  1,
)._unsafeUnwrap().story;

/** The same with eras its dates fall in, and events inside each other. */
const years: Story = {
  ...timed,
  timeline: { ...timed.timeline, worldUnit: "year" },
};
const inEras: Story = applyStoryCommands(
  years,
  plan(years, {
    world: {
      eras: [
        { label: "BL", name: "Before", direction: "backward", epoch: 1900 },
        { label: "AL", name: "After", direction: "forward", epoch: 1899 },
      ],
    },
    events: [
      { ref: "event:e-day", parent: "event:e-month" },
      { ref: "event:e-month", parent: "event:e-at" },
    ],
  }).commands,
  1,
)._unsafeUnwrap().story;

describe("a record as write takes it", () => {
  for (const [name, story] of [
    ["the lighthouse", timed],
    ["the demo world", ninefoldStory()],
    ["a world with eras", inEras],
  ] as const)
    test(`given back unchanged, all of ${name} changes nothing`, () => {
      const args = everything(story);
      expect(plan(story, args).commands).toEqual([]);
      for (const target of allOf(story)) {
        const { list, record } = read(story, target);
        expect(plan(story, { [list]: [record] }).commands).toEqual([]);
      }
    });

  test("has every field write takes, but the place in the telling and a first text", () => {
    const seen = new Map<string, Set<string>>();
    for (const story of [timed, ninefoldStory()])
      for (const target of [...allOf(story), { kind: "world" } as const]) {
        const { list, record } = read(story, target);
        const fields = seen.get(list) ?? new Set();
        for (const field of Object.keys(record)) fields.add(field);
        seen.set(list, fields);
      }
    for (const [list, { json }] of Object.entries(WRITE_FIELDS)) {
      if (list === "deliberateGaps") continue;
      const item = (json.items ?? json) as { properties: object };
      expect([list, [...(seen.get(list) ?? [])].sort()]).toEqual([
        list,
        Object.keys(item.properties)
          .filter((field) => field !== "after" && field !== "body")
          .sort(),
      ]);
    }
  });

  test.each([
    ["the lighthouse", timed],
    ["a world with eras", inEras],
  ])("%s, written into an empty story, makes the same records", (_, whole) => {
    const args = everything(whole);
    const made = applyStoryCommands(
      newStory(""),
      plan(newStory(""), args).commands,
      1,
    )._unsafeUnwrap().story;
    // Folders come back in the order they had to be made in, and scenes in
    // the order of the telling, which `after` says and a record doesn't.
    const byRef = (records: JsonObject | JsonObject[] = []) =>
      [records]
        .flat()
        .sort((a, b) => String(a.ref).localeCompare(String(b.ref)));
    const sorted = (all: ReturnType<typeof everything>) => ({
      ...all,
      folders: byRef(all.folders),
      scenes: byRef(all.scenes),
    });
    expect(sorted(everything(made))).toEqual(sorted(args));
  });

  test("gives dates in the world's eras, and what an event is part of", () => {
    const { record } = read(inEras, { kind: "event", id: "e-day" });
    expect(record).toMatchObject({
      when: { start: "2900-02-03 BL" },
      parent: "event:e-month",
    });
    expect(
      read(inEras, { kind: "event", id: "e-month" }).record.when,
    ).toMatchObject({
      start: "55-10 AL",
    });
  });

  test("giving back a loop, or a parent that is gone, changes nothing", () => {
    const parent = { "e-day": "e-month", "e-month": "e-day", "e-at": "gone" };
    const story: Story = {
      ...timed,
      timeline: {
        ...timed.timeline,
        events: timed.timeline.events.map((e) => ({
          ...e,
          ...(e.id in parent
            ? { parentEventId: parent[e.id as keyof typeof parent] }
            : {}),
        })),
      },
    };
    expect(plan(story, everything(story)).commands).toEqual([]);
  });

  test("lists every kind search does, and leaves out what is in Trash", () => {
    for (const kind of SEARCH_KINDS)
      expect([kind, allOf(timed, kind).length > 0]).toEqual([kind, true]);
    const gone = applyStoryCommands(timed, [
      { type: "removeActor", id: "mara" },
    ])._unsafeUnwrap().story;
    expect(asWritten(gone, { kind: "actor", id: "mara" })).toBeUndefined();
    expect(JSON.stringify(everything(gone))).not.toContain('"actor:mara"');
  });
});

test("times are written as a person would, and read back exactly", () => {
  for (const [text, end] of [
    ["1954"],
    ["1954-10"],
    ["1954-10-12"],
    ["1954-10-12 21:00"],
    ["-1000-02-03"],
    ["612.8"],
    ["10", "20"],
    ["1954-10-12 21:00", "1954-10-13"],
    ["1954-10", "1955"],
  ] as const) {
    const from = parseWhen(text)._unsafeUnwrap();
    const span =
      end === undefined
        ? from
        : { start: from.start, end: parseWhen(end)._unsafeUnwrap().end };
    const written = writeWhen(span);
    expect(written.start).toBe(text);
    const start = parseWhen(written.start)._unsafeUnwrap();
    expect({
      start: start.start,
      end: parseWhen(written.end ?? written.start)._unsafeUnwrap().end,
    }).toEqual(span);
  }
  for (const gap of ["3d", "2w", "6h", "4mo", "7.25y", "90min"])
    expect(
      gapFrom({
        gap: writeSpan(gapFrom({ gap })._unsafeUnwrap()?.amount ?? 0),
      })._unsafeUnwrap()?.amount,
    ).toBe(gapFrom({ gap })._unsafeUnwrap()?.amount ?? 0);
});
