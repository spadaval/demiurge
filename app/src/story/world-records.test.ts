import { expect, test } from "bun:test";
import { applyStoryCommands, type StoryCommand } from "./commands";
import { editReport } from "./edit-report";
import { listQuery, showQuery, touchesQuery } from "./queries";
import { renderStory } from "./render";
import { storyFromRecords, storyToRecords } from "./store";
import {
  newStory,
  normalizeStateAttribute,
  parseStory,
  type Story,
  serializeStory,
} from "./story";
import { activeStory } from "./trash";
import { reconcileArticles } from "./wiki";

const source = { kind: "actor", id: "z" } as const;
const target = { kind: "actor", id: "a" } as const;
const event = { kind: "event", id: "baseline" } as const;
const tie = {
  type: "setRelationship",
  id: "tie",
  from: source,
  to: target,
  kind: "  MentorS ",
  inverseKind: "  Mentored   BY ",
  note: "An apprentice",
  since: event.id,
} as const;
const link = {
  type: "setEtudeLink",
  etudeId: "lesson",
  target: source,
} as const;
const state = {
  type: "setEntityState",
  subject: source,
  attribute: " Loc ",
  id: "start",
  value: "East",
} as const;
function edited(story: Story, ...commands: StoryCommand[]) {
  return applyStoryCommands(story, commands)._unsafeUnwrap().story;
}
const initial = edited(
  newStory(""),
  ...[source, target].map(
    ({ id }) =>
      ({ type: "addActor", id, kind: "person", notes: "", name: id }) as const,
  ),
  { type: "addEvent", id: event.id, label: "Move", summary: "" },
  { type: "addMembership", id: "legacy", member: "z", group: "a" },
  { type: "addCount", id: "rank", label: "Rank", notes: "" },
);
const full = edited(
  initial,
  tie,
  state,
  { ...state, id: "changed", event: event.id, value: "South" },
  {
    type: "setEtude",
    id: "lesson",
    scope: "world",
    title: "Lessons",
    summary: "",
    until: event.id,
    outcome: "abandoned",
  },
  link,
  { type: "updateCount", id: "rank", about: [source, target] },
);
const rows = (story: Story) => storyToRecords(story)._unsafeUnwrap();
test("untouched stories add no records or optional fields, and Membership is unchanged", () => {
  expect(serializeStory(initial)).not.toMatch(
    /relationships|entityStates|etudes|etudeLinks|about/,
  );
  expect(
    rows(initial).some((r) =>
      ["relationship", "entityState", "etude", "etudeLink"].includes(r.kind),
    ),
  ).toBe(false);
  expect(
    rows(initial).find((r) => r.kind === "count")?.data,
  ).not.toHaveProperty("about");
  expect(rows(full).find((r) => r.kind === "membership")).toEqual(
    rows(initial).find((r) => r.kind === "membership"),
  );
});
test("starting state and event named baseline round-trip separately", () => {
  const stored = rows(full);
  expect(stored.map((r) => r.id)).toEqual(
    expect.arrayContaining([
      "relationship/tie",
      "entityState/actor/z/location/baseline",
      "entityState/actor/z/location/event/baseline",
      "etude/lesson",
      "etudeLink/lesson/actor/z",
    ]),
  );
  expect(storyFromRecords(stored)._unsafeUnwrap()).toEqual(full);
  expect(serializeStory(parseStory(serializeStory(full))._unsafeUnwrap())).toBe(
    serializeStory(full),
  );
  expect(full.relationships[0]).toMatchObject({
    kind: "mentors",
    inverseKind: "mentored by",
  });
  expect(
    [
      "heldBy",
      " Held   BY ",
      "held_by",
      "LOC",
      "location",
      "STATUS",
      "  Coat_color ",
    ].map(normalizeStateAttribute),
  ).toEqual([
    "heldBy",
    "heldBy",
    "heldBy",
    "location",
    "location",
    "status",
    "coat color",
  ]);
  const changed = edited(
    full,
    { ...state, attribute: "location", value: "West" },
    { type: "addEvent", id: "a/b", label: "", summary: "" },
    { ...state, id: "slash", event: "a/b" },
  );
  expect(changed.entityStates).toHaveLength(3);
  expect(rows(changed).map((r) => r.id)).toContain(
    "entityState/actor/z/location/event/a%2Fb",
  );
  expect(
    parseStory(
      JSON.stringify({
        ...full,
        entityStates: [
          ...full.entityStates,
          { ...full.entityStates[0], attribute: "loc" },
        ],
      }),
    ).isErr(),
  ).toBe(true);
  expect(
    parseStory(
      JSON.stringify({
        ...full,
        etudes: [{ ...full.etudes[0], status: "active" }],
      }),
    ).isErr(),
  ).toBe(true);
});
test("orphan links round-trip but never appear in active reads", () => {
  const stored = rows(full).filter((r) => r.kind !== "etude");
  const orphan = storyFromRecords(stored)._unsafeUnwrap();
  expect(rows(orphan)).toEqual(stored);
  expect(activeStory(orphan).etudeLinks).toEqual([]);
  expect(renderStory(orphan)).not.toContain("Lessons");
  expect(applyStoryCommands(orphan, [link]).isErr()).toBe(true);
  const suspended = edited(full, { type: "removeActor", id: source.id });
  expect(
    applyStoryCommands(suspended, [
      { ...link, type: "removeEtudeLink" },
    ]).isErr(),
  ).toBe(true);
});
test.each([
  false,
  true,
])("fold keeps target at both tagged keys and rewrites both sides, reversed %s", (reverse) => {
  const both = edited(
    full,
    { ...state, id: "a1", subject: target, value: "North", note: "Map" },
    { ...state, id: "a2", subject: target, event: event.id, value: "West" },
    {
      ...state,
      id: "other",
      subject: target,
      attribute: "guide",
      value: source,
    },
    { ...tie, id: "reverse", from: target, to: source },
    { ...link, target },
  );
  const folded = reconcileArticles({
    ...both,
    actors: both.actors.map((a) => ({ ...a, documentId: "same" })),
    entityStates: reverse
      ? [...both.entityStates].reverse()
      : both.entityStates,
  });
  expect(folded.entityStates).toHaveLength(3);
  expect(folded.entityStates).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: "a1",
        subject: target,
        value: "North",
        note: "Map\nFrom actor z: East",
      }),
      expect.objectContaining({
        id: "a2",
        subject: target,
        value: "West",
        event: "baseline",
        note: "From actor z: South",
      }),
      expect.objectContaining({ id: "other", value: target }),
    ]),
  );
  expect(
    folded.relationships.every((r) => r.from.id === "a" && r.to.id === "a"),
  ).toBe(true);
  expect(folded.counts[0]?.about).toEqual([target]);
  expect(folded.etudeLinks).toEqual([{ etudeId: "lesson", target }]);
  expect(storyFromRecords(rows(folded)).isOk()).toBe(true);
  expect(reconcileArticles(folded)).toEqual(folded);
});
test("Trash suspends both sides of state and keeps hidden count subjects through edits", () => {
  const hidden = edited(
    full,
    {
      ...state,
      id: "other",
      subject: target,
      attribute: "guide",
      value: source,
    },
    { type: "removeActor", id: "z" },
  );
  expect(activeStory(hidden)).toMatchObject({
    entityStates: [],
    relationships: [],
    etudeLinks: [],
    counts: [{ about: [target] }],
  });
  const restored = edited(
    hidden,
    { type: "updateCount", id: "rank", about: [] },
    { type: "restoreActor", id: "z" },
  );
  expect(restored.counts[0]?.about).toEqual([source]);
  expect(restored.entityStates).toHaveLength(3);
  expect(restored.etudeLinks).toEqual(full.etudeLinks);
});
test("reads name both directions, state changes, Etudes and count subjects", () => {
  const show = (s: Story, ref: typeof source | typeof target | typeof event) =>
    showQuery(s, ref)._unsafeUnwrap().lines.join("\n");
  expect(show(full, source)).toContain("mentors actor:a");
  expect(show(full, target)).toContain("mentored by actor:z");
  expect(
    show(
      edited(full, {
        type: "setRelationship",
        id: "tie",
        kind: "rival of",
        note: "",
        from: source,
        to: target,
      }),
      target,
    ),
  ).toContain("rival of actor:z");
  expect(show(full, event)).toContain("South");
  expect(show(full, source)).toContain("Etude lesson");
  expect(show(full, source)).toContain("count:rank");
  expect(listQuery(full, "etude").lines).toEqual([
    "Etude lesson: Lessons (world)",
  ]);
  expect(listQuery(full, "etude-link").lines).toEqual([
    "Etude lesson: actor:z",
  ]);
  expect(listQuery(full, "relationship").lines).toEqual([
    "relationship tie: actor:z mentors actor:a",
  ]);
  expect(listQuery(full, "entity-state").lines).toHaveLength(2);
  const direct = touchesQuery(full, target)._unsafeUnwrap().data.direct;
  expect(direct.find((r) => r.ref === "actor:z")?.how).toContain("mentored by");
  expect(direct.find((r) => r.ref === "count:rank")?.how).toContain(
    "a count about it",
  );
  const text = renderStory(full);
  for (const word of ["mentors", "East", "South", "Lessons", "About z, a"])
    expect(text).toContain(word);
  const command = { type: "removeEvent", id: "baseline" } as const;
  expect(
    editReport(full, edited(full, command), command, {
      problems: [],
      prose: [],
    }).alsoRemoved,
  ).toContain("the location of actor:z at event:baseline");
});

test("an Etude link can be removed after another device deletes its target", () => {
  const orphan = {
    ...full,
    actors: full.actors.filter((a) => a.id !== source.id),
  };
  expect(
    edited(orphan, { ...link, type: "removeEtudeLink" }).etudeLinks,
  ).toEqual([]);
  expect(applyStoryCommands(orphan, [link]).isErr()).toBe(true);
  const suspended = edited(full, { type: "removeActor", id: source.id });
  expect(
    applyStoryCommands(suspended, [
      { ...link, type: "removeEtudeLink" },
    ]).isErr(),
  ).toBe(true);
});
