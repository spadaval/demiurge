import { expect, test } from "bun:test";
import { okAsync } from "neverthrow";
import { createProposalService } from "~/agent/proposals";
import type { ToolCall } from "~/llm/types";
import { createMemoryStorage } from "~/storage/memory";
import { executeStoryCommand } from "~/story/store";
import { prepareWiki } from "~/story/wiki";
import { reviewCall, reviewProfile } from "./story-review-fixtures";
import { reviewCount, reviewModel, reviewRows } from "./story-review-rows";

async function staged(calls: ToolCall[]) {
  const storage = createMemoryStorage();
  (await prepareWiki(storage, 1))._unsafeUnwrap();
  for (const command of [
    {
      type: "addActor",
      id: "ivo",
      name: "Ivo",
      kind: "person",
      notes: "Keeps the lamp.",
    },
    { type: "addEvent", id: "flood", label: "The flood", summary: "" },
    {
      type: "addDrive",
      id: "out",
      actorId: "ivo",
      want: "To leave",
      stakes: "",
      method: "",
    },
  ] as const)
    (await executeStoryCommand(storage, command))._unsafeUnwrap();
  let step = 0;
  const service = createProposalService({
    storage,
    binding: { profile: reviewProfile },
    complete: () => {
      const toolCalls = step++ === 0 ? calls : [];
      return okAsync({
        text: "",
        toolCalls,
        logprobs: null,
        model: null,
        finishReason: toolCalls.length ? "tool_calls" : "stop",
      });
    },
  });
  const p = (
    await service.stage({ id: "p", source: { kind: "test", text: "Ideas" } })
  )._unsafeUnwrap();
  expect(p.state).toBe("pending");
  return { p, service };
}
const said = (title: ReturnType<typeof reviewRows>[number]["title"]) =>
  title.map((part) => (typeof part === "string" ? part : part.name)).join("");

const CALLS = [
  reviewCall("addFact", {
    id: "f",
    text: "Ivo joined the Guild after the flood.",
    about: ["actor:ivo", "event:flood"],
  }),
  reviewCall("addActor", {
    id: "guild",
    name: "The Guild",
    kind: "organization",
    notes: "Buys lamps.",
  }),
  reviewCall("addMembership", {
    id: "m",
    member: "ivo",
    group: "guild",
    since: "flood",
  }),
  reviewCall("updateActor", { id: "ivo", name: "Ivo Marsh" }),
  reviewCall("updateDrive", { id: "out", want: "To stay" }),
];

test("rows stand under the writer's headings in one order, each a name or a sentence with its links", async () => {
  const { p } = await staged(CALLS);
  const rows = reviewRows(p);
  expect(rows.map(({ heading }) => heading)).toEqual([
    "people",
    "people",
    "motivations",
    "memberships",
    "facts",
  ]);
  expect(reviewCount(rows)).toBe("3 new records and 2 changes");
  expect(reviewModel(p)).toBe("fixture");
  const by = (id: string) => {
    const row = rows.find((each) => each.id === id);
    if (!row) throw Error(`No row ${id}`);
    return row;
  };
  expect(by("actor/guild")).toMatchObject({
    isNew: true,
    name: "The Guild",
    icon: "organization",
    texts: ["Buys lamps."],
    changes: [],
    links: [],
  });
  const membership = by("membership/m");
  expect(said(membership.title)).toBe("Ivo Marsh belongs to The Guild");
  expect(membership.links).toMatchObject([
    { how: "From", to: [{ name: "The flood" }] },
  ]);
  expect(by("fact/f").links).toMatchObject([
    { how: "About", to: [{ name: "Ivo Marsh" }, { name: "The flood" }] },
  ]);
  // One the world has goes by the name the writer knows, beside what changes.
  expect(by("actor/ivo")).toMatchObject({
    isNew: false,
    name: "Ivo",
    changes: [{ label: "Name", before: "Ivo", after: "Ivo Marsh" }],
  });
  // The comparison says it, so the row doesn't say it again.
  expect(by("drive/out")).toMatchObject({
    title: [],
    changes: [{ label: "Motivation", before: "To leave", after: "To stay" }],
  });
});

test("once added, only what was added is listed, under its new names", async () => {
  const { service } = await staged(CALLS);
  const added = (
    await service.accept("p", undefined, ["actor/guild"])
  )._unsafeUnwrap();
  const rows = reviewRows(added);
  expect(rows.map(({ id }) => id).sort()).toEqual([
    "actor/ivo",
    "drive/out",
    "fact/f",
  ]);
  expect(rows.map(({ title }) => said(title)).sort()).toEqual([
    "Ivo Marsh",
    "Ivo joined the Guild after the flood.",
    "To stay",
  ]);
});

test("nothing to look over counts as nothing", async () => {
  const { p } = await staged([]);
  expect(reviewRows(p)).toEqual([]);
  expect(reviewCount([])).toBe("");
});
