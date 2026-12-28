import { describe, expect, test } from "bun:test";
import { parseStory } from "../story/story";
import { activeStory } from "../story/trash";
import { WRITE_FIELDS } from "../story/write-schema";
import { CO_AUTHOR_TOOLS } from "./co-author-tools";
import { createTeller, lookedLine, partialJson } from "./doing";

const story = activeStory(
  parseStory(
    await Bun.file(
      new URL("../story/fixtures/lighthouse.story.json", import.meta.url),
    ).text(),
  )._unsafeUnwrap(),
);
const call = (name: string, args: unknown) => ({
  name,
  arguments: JSON.stringify(args),
});
const teller = () => createTeller(() => story);
const now = (name: string, args: unknown) =>
  teller().tell(call(name, args))?.now;

/** Each tool, called as a model would, with what the writer is shown. */
const CALLS: readonly (readonly [string, unknown, string])[] = [
  [
    "search",
    { text: "tide", kind: "scene" },
    "Looking for “tide” in the scenes",
  ],
  [
    "search",
    { kind: "reader-question" },
    "Looking through the questions for the reader",
  ],
  ["search", {}, "Looking through the world"],
  ["search", { text: "actor:mara" }, "Looking for Mara"],
  ["read", { refs: ["actor:mara", "world"] }, "Reading Mara and the premise"],
  [
    "read",
    { at: "arrival" },
    "Reading what the reader knows before 1.1 Arrival",
  ],
  ["read", { at: "end" }, "Reading what each scene tells the reader"],
  ["read", { refs: ["scene:nowhere-at-all"] }, "Reading a scene"],
  [
    "write",
    {
      actors: [
        { ref: "actor:orrin", name: "Orrin Pell" },
        { ref: "actor:mara", summary: "The keeper" },
      ],
      facts: [
        { ref: "fact:one", text: "The lamp is a lie" },
        { ref: "fact:two", text: "The reef moved" },
      ],
    },
    "Adding Orrin Pell and 2 facts, and changing Mara",
  ],
  [
    "write",
    { facts: [{ ref: "fact:one", text: "The lamp is a lie" }] },
    "Adding a fact, “The lamp is a lie”",
  ],
  [
    "write",
    { world: { premise: "A light goes out." } },
    "Changing what the story is",
  ],
  [
    "write",
    { deliberateGaps: [{ gap: "drive-unopposed", reason: "x" }] },
    "Changing what is left open on purpose",
  ],
  [
    "editProse",
    { ref: "scene:arrival", request: "write it" },
    "Writing in 1.1 Arrival",
  ],
  ["remove", { refs: ["actor:mara"] }, "Removing Mara"],
  ["remove", { restore: ["scene:arrival"] }, "Bringing back 1.1 Arrival"],
  ["check", {}, "Checking the world for contradictions"],
  ["check", { refs: ["actor:mara"] }, "Checking Mara for contradictions"],
  ["check", { pacing: true }, "Checking the pacing"],
  [
    "check",
    { suppose: { remove: ["actor:mara"] } },
    "Working out what a change would do",
  ],
  [
    "simulate",
    { actors: ["actor:mara", "actor:ivo"], scene: "scene:arrival" },
    "Playing out Mara and Ivo",
  ],
  [
    "run",
    { code: "return await search({ kind: 'actor' })" },
    "Working through the world",
  ],
];

test.each(CALLS)("%s %j is told as %s", (name, args, said) => {
  expect(now(name, args)).toBe(said);
});

test("every tool is told, and nothing says a tool, an ID or a field", () => {
  expect(new Set(CALLS.map(([name]) => name))).toEqual(
    new Set(CO_AUTHOR_TOOLS.map(({ name }) => name)),
  );
  const fields = [
    ...Object.keys(WRITE_FIELDS).filter((list) => /[A-Z]/.test(list)),
    "editProse",
    "refs",
    "arguments",
  ];
  for (const [name, args] of CALLS) {
    const text = JSON.stringify(args);
    // Cut off after every letter, as it streams.
    for (let end = 0; end <= text.length; end++) {
      const told = teller().tell(
        { name, arguments: text.slice(0, end) },
        end === text.length,
      );
      for (const line of [told?.now ?? "", told?.done ?? ""]) {
        expect(line).not.toMatch(/\b[a-z]+(-[a-z]+)*:[a-z]/);
        expect(line).not.toMatch(/undefined|null|\[object|"/);
        for (const field of fields) expect(line).not.toContain(field);
      }
    }
  }
});

test("a call that names nothing right still says something plain", () => {
  for (const args of ["", "{", "nonsense", '{"refs":7}', '{"refs":[null,{}]}'])
    for (const { name } of CO_AUTHOR_TOOLS)
      expect(teller().tell({ name, arguments: args })?.now).toMatch(
        /^[A-Z][a-z]+( [a-z“”]+)+$/,
      );
  // From a build that had other tools.
  expect(teller().tell(call("old_tool", {}))).toBeNull();
});

describe("while the model is still writing the call", () => {
  const text = JSON.stringify({
    actors: [
      { ref: "actor:orrin", name: "Orrin Pell", summary: "A bell ringer" },
      { ref: "actor:wen", name: "Wen Aldous" },
    ],
  });
  const at = (end: number) =>
    teller().tell({ name: "write", arguments: text.slice(0, end) }, false)?.now;

  test("a name shows once it is whole", () => {
    expect(at(text.indexOf("Pell"))).toBe("Making changes");
    expect(at(text.indexOf('","summary'))).toBe("Making changes");
    expect(at(text.indexOf(',"summary'))).toBe("Adding Orrin Pell");
    expect(at(text.indexOf("Aldous"))).toBe("Adding Orrin Pell");
    expect(at(text.length)).toBe("Adding Orrin Pell and Wen Aldous");
  });
});

test("many names are one and the rest counted, and three once it is done", () => {
  const actors = Array.from({ length: 9 }, (_, i) => ({
    ref: `actor:n${i}`,
    name: `Name ${i}`,
  }));
  const told = teller().tell(call("write", { actors }));
  expect(told?.now).toBe("Adding Name 0 and 8 more");
  expect(told?.done).toBe("Added Name 0, Name 1, Name 2 and 6 more");
  expect(now("write", { actors: actors.slice(0, 2) })).toBe(
    "Adding Name 0 and Name 1",
  );
  // After another part there is room for a number only.
  expect(
    now("write", {
      actors: [
        ...actors,
        { ref: "actor:mara", notes: "x" },
        { ref: "actor:ivo", notes: "x" },
      ],
    }),
  ).toBe("Adding Name 0 and 8 more, and changing 2 others");
});

test("what a turn made is known by name to its later calls", () => {
  const tell = teller();
  const first = call("write", {
    actors: [{ ref: "actor:orrin", name: "Orrin Pell" }],
  });
  expect(tell.tell(first)?.now).toBe("Adding Orrin Pell");
  tell.learn(first);
  expect(tell.tell(call("read", { refs: ["actor:orrin"] }))?.now).toBe(
    "Reading Orrin Pell",
  );
  expect(
    tell.tell(
      call("write", { actors: [{ ref: "actor:orrin", summary: "Tall" }] }),
    )?.now,
  ).toBe("Changing Orrin Pell");
});

test("what a turn looked at is one line after it", () => {
  const tell = teller();
  const deeds = CALLS.map(([name, args]) => tell.tell(call(name, args))).filter(
    (deed) => deed !== null,
  );
  expect(lookedLine(deeds.slice(0, 2))).toBe(
    "Looked for “tide” in the scenes. Looked through the questions for the reader.",
  );
  expect(lookedLine(deeds)).toMatch(/ 10 more looks\.$/);
  expect(lookedLine([])).toBe("");
});

test("a JSON text is read as far as it goes", () => {
  expect(partialJson('{"a":[1,{"b":"c"')).toEqual({ a: [1, { b: "c" }] });
  expect(partialJson('{"a":"half')).toEqual({});
  expect(partialJson('{"a":12')).toEqual({});
  expect(partialJson('{"a":"\\"q\\"","b":tr')).toEqual({ a: '"q"' });
  expect(partialJson('{"a":true, "b":null}')).toEqual({ a: true, b: null });
  expect(partialJson("")).toBeUndefined();
  expect(partialJson("[}")).toEqual([]);
});
