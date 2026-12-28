/**
 * Cases a reviewer of `./simulate.ts` found, each on the request that is sent.
 * The simulation gives what a dated or explicit record says that a character
 * knows, and passes on a record they may see as it is written.
 */
import { expect, test } from "bun:test";
import { okAsync } from "neverthrow";
import type { Sampler } from "../llm/types";
import { createMemoryStorage } from "../storage/memory";
import { blindfold as b } from "../story/fixtures/blindfold";
import { viewpointGap } from "../story/learning";
import type { Knowledge, Ref, Story } from "../story/story";
import { simulate } from "./simulate";

const fire = { kind: "event", id: "idx-fire" } as const;
const knows = (what: Ref, extra: Partial<Knowledge> = {}): Knowledge => ({
  id: "extra",
  actor: "idx-mara",
  how: "knows",
  what,
  ...extra,
});
async function run(
  knowledge: Knowledge[],
  patch: Partial<Story> = {},
  sampler: Sampler = {},
) {
  const sent: string[] = [];
  const story = { ...b, ...patch, knowledge };
  (
    await simulate(
      story,
      { atEventId: "idx-feast", actorIds: ["idx-mara"] },
      {
        storage: createMemoryStorage(),
        model: {
          profile: {
            name: "stub",
            kind: "generic",
            baseUrl: "http://stub.test/v1",
            model: "m",
            sampler,
          },
          complete: (_, request) => {
            sent.push(JSON.stringify(request));
            const text =
              sent.length === 1
                ? {
                    intent: "a",
                    action: "b",
                    spokenOrInternal: "c",
                    reasoning: "d",
                    wouldChangeMindIf: "e",
                  }
                : { summary: "f", beats: [] };
            return okAsync({
              text: JSON.stringify(text),
              toolCalls: [],
              finishReason: "stop",
              logprobs: null,
              model: null,
            });
          },
        },
      },
    )
  )._unsafeUnwrap();
  expect(sent).toHaveLength(2);
  return { player: sent[0] ?? "", director: sent[1] ?? "", story };
}

for (const dates of [{ until: "idx-vow" }, { since: "idx-trial" }]) {
  test(`participation despite ${JSON.stringify(dates)}`, async () => {
    const { player, story } = await run([knows(fire, dates)]);
    expect(viewpointGap(story, "idx-mara", fire, "idx-feast")).toBeDefined();
    expect(player).not.toContain("HIDE_true_summary");
  });
}

const aboutTam = knows({ kind: "knowledge", id: "tam" });
const tam = (what: Ref) => knows(what, { id: "tam", actor: "idx-tam" });
test("Tam's private account", async () => {
  const { player } = await run([
    ...b.knowledge,
    aboutTam,
    tam({ kind: "version", id: "idx-other-lie" }),
  ]);
  expect(player).toContain("MARA_false_telling");
  expect(player).not.toContain("HIDE_version_unheard");
});
test("both have undated knowledge of the future", async () => {
  const wedding = { kind: "event", id: "idx-wedding" } as const;
  const { player } = await run([
    knows(wedding, { id: "m" }),
    aboutTam,
    tam(wedding),
  ]);
  expect(player).not.toContain("HIDE_wedding_summary");
});
test("a dated record gives an event unordered with the feast", async () => {
  const { player } = await run([
    knows({ kind: "event", id: "idx-flood" }, { since: "idx-vow" }),
  ]);
  expect(player).toContain("HIDE_flood_summary");
});
test("sampler text", async () => {
  const { player } = await run(
    [],
    {},
    {
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "move",
          description: "HIDE_history",
          schema: { type: "object" },
        },
      },
    },
  );
  expect(player).not.toContain("HIDE_history");
});
test("the Director sees event tags", async () => {
  expect((await run(b.knowledge)).director.includes("HIDE_event_tag")).toBe(
    true,
  );
});
test("held event and version", async () => {
  const { player, story } = await run([...b.knowledge, knows(fire)]);
  expect(viewpointGap(story, "idx-mara", fire, "idx-feast")).toBeUndefined();
  expect(player).toContain("It is also said: MARA_false_telling");
  expect(player).toContain("HIDE_true_summary");
});

const edge = (
  a: string,
  relation: "before" | "during" | "simultaneous",
  b: string,
) => ({
  id: a + relation + b,
  a,
  relation,
  b,
  duration: null,
  authority: { level: "asserted" as const },
});
test("a dated record gives an event that starts inside or after the feast", async () => {
  const timeline = {
    ...b.timeline,
    events: [
      ...b.timeline.events,
      { id: "toast", label: "Toast", summary: "" },
    ],
    constraints: [
      ...b.timeline.constraints,
      edge("toast", "during", "idx-feast"),
      edge("toast", "before", "idx-flood"),
    ],
  };
  const { player } = await run(
    [knows({ kind: "event", id: "idx-flood" }, { since: "idx-vow" })],
    { timeline },
  );
  expect(player).toContain("HIDE_flood_summary");
});
test("a simultaneous version is not yet held, despite reader order", async () => {
  const timeline = {
    ...b.timeline,
    constraints: [
      ...b.timeline.constraints,
      edge("idx-flood", "simultaneous", "idx-feast"),
    ],
  };
  const lie = { kind: "version", id: "idx-lie" } as const;
  const { player, story } = await run(
    [knows(lie, { how: "believes", since: "idx-flood" })],
    { timeline },
  );
  expect(viewpointGap(story, "idx-mara", fire, "idx-feast")?.believes).toEqual([
    lie,
  ]);
  expect(player).toContain("HIDE_true_summary");
  expect(player).not.toContain("MARA_false_telling");
});
test("a different event's label is passed on as written, a known limit", async () => {
  const events = b.timeline.events.map((e) =>
    e.id === "idx-vow" ? { ...e, label: "After HIDE_true_summary" } : e,
  );
  const { player } = await run(b.knowledge, {
    timeline: { ...b.timeline, events },
  });
  expect(player).toContain("HIDE_true_summary");
});
test("equal counts at two unordered prior events", async () => {
  const timeline = {
    ...b.timeline,
    constraints: [
      ...b.timeline.constraints,
      edge("idx-flood", "before", "idx-feast"),
    ],
  };
  const counts = b.counts.map((c) => ({
    ...c,
    values: ["idx-vow", "idx-flood"].map((at) => ({ at, value: 9, note: "" })),
  }));
  const { player, director } = await run(b.knowledge, { counts, timeline });
  expect(player).toContain("MARA_guards: 9");
  expect(director.includes("1 short of 10")).toBe(true);
});
