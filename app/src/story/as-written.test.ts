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
      { ref: "event:e-at", label: "a", when: { start: "612.8" } },
    ],
    scenes: [{ ref: "scene:loose", title: "Somewhere" }],
  }).commands,
  1,
)._unsafeUnwrap().story;

describe("a record as write takes it", () => {
  for (const [name, story] of [
    ["the lighthouse", timed],
    ["the demo world", ninefoldStory()],
  ] as const)
    test(`given back unchanged, all of ${name} changes nothing`, () => {
      const args = everything(story);
      expect(plan(story, args).commands).toEqual([]);
      for (const target of allOf(story)) {
        const { list, record } = read(story, target);
        expect(plan(story, { [list]: [record] }).commands).toEqual([]);
      }
    });

  test("has every field write takes, but the place in the telling", () => {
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
          .filter((field) => field !== "after")
          .sort(),
      ]);
    }
  });

  test("written into an empty story, makes the same records", () => {
    const args = everything(timed);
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
