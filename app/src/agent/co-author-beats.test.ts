/**
 * The co-author's tools on beats and on the fields that came with them, over
 * the fixture world. `../app/scene-beats.test.ts` has them on a scene whose
 * beats are still with its document, and beside an open editor.
 */
import { beforeEach, expect, test } from "bun:test";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter } from "../storage/types";
import { lighthouse } from "../story/fixtures/lighthouse";
import { loadStory, saveStory } from "../story/store";
import { beatsOfScene } from "../story/story";
import { runCoAuthorTool, toolTurnContent } from "./co-author-tools";
import { type LiveCall, STORED_PROSE } from "./prose-tools";

let storage: StorageAdapter;
beforeEach(async () => {
  storage = createMemoryStorage();
  (await saveStory(storage, lighthouse, 1))._unsafeUnwrap();
});

async function run(name: string, args: unknown) {
  const { result } = (
    await runCoAuthorTool({
      storage,
      host: STORED_PROSE,
      session: { runs: [] } as unknown as LiveCall["session"],
      call: {
        id: "call",
        type: "function",
        function: { name, arguments: JSON.stringify(args) },
      },
      now: () => 5,
      log: () => [],
    })
  )._unsafeUnwrap();
  return { ok: result.ok, said: toolTurnContent(result) };
}
const story = async () => (await loadStory(storage))._unsafeUnwrap();
const order = async (scene = "arrival") =>
  beatsOfScene(await story(), scene).map(({ id }) => id);

test("beats go in with what they link, in the order given or after another", async () => {
  const { ok, said } = await run("write", {
    beats: [
      { ref: "beat:arrival/last", name: "Last", after: "beat:arrival/second" },
      { ref: "beat:arrival/first", name: "First", withholds: ["fact:f"] },
      { ref: "beat:arrival/second", name: "Second", reveals: ["fact:f"] },
      { ref: "beat:confession/first", name: "Elsewhere" },
    ],
    facts: [{ ref: "fact:f", text: "The lamp was sabotaged." }],
  });
  expect([ok, said]).toEqual([
    true,
    expect.stringContaining("beat:arrival/first"),
  ]);
  expect(await order()).toEqual(["first", "second", "last"]);
  expect(await order("confession")).toEqual(["first"]);

  await run("write", { beats: [{ ref: "beat:arrival/last", after: "start" }] });
  expect(await order()).toEqual(["last", "first", "second"]);
  const { said: read } = await run("read", { refs: ["beat:arrival/first"] });
  expect(read).toContain("order: 2 of 3");
  expect(read).toContain('withholds: fact:f ("The lamp was sabotaged.")');
});

test("a list that replaces another says what it dropped, and a removed beat what named it", async () => {
  await run("write", {
    beats: [
      {
        ref: "beat:arrival/a",
        name: "A",
        plants: ["object:lamp", "actor:ivo"],
      },
      { ref: "beat:arrival/b", name: "B", reliesOn: ["beat:arrival/a"] },
    ],
  });
  expect(
    (
      await run("write", {
        beats: [{ ref: "beat:arrival/a", plants: ["object:lamp"] }],
      })
    ).said,
  ).toContain("Dropped from beat:arrival/a plants: actor:ivo.");
  expect((await run("remove", { refs: ["beat:arrival/a"] })).said).toContain(
    "beat:arrival/a was named by:",
  );
  expect((await story()).beats).toMatchObject([{ id: "b" }]);
  expect((await story()).beats[0]?.reliesOn).toBeUndefined();
});

test.each([
  [
    "a scene that isn't there",
    { ref: "beat:nowhere/a", name: "A" },
    "beats[0].ref: scene:nowhere does not exist.",
  ],
  [
    "a new beat with no name",
    { ref: "beat:arrival/a", summary: "x" },
    "beat:arrival/a is new, so it needs name.",
  ],
  [
    "a place after another scene's beat",
    { ref: "beat:arrival/a", name: "A", after: "beat:confession/x" },
    "beats[0].after: beat:confession/x is not another beat of scene:arrival.",
  ],
  [
    "a place after itself",
    { ref: "beat:arrival/a", name: "A", after: "beat:arrival/a" },
    "goes round in a circle",
  ],
  [
    "a ref without its scene",
    { ref: "beat:a", name: "A" },
    "must be beat:scene-id/its-id",
  ],
])("%s is a mistake it can put right, and saves nothing", async (_, beat, message) => {
  await run("write", {
    beats: [{ ref: "beat:confession/x", name: "X" }],
  });
  const before = await story();
  const { ok, said } = await run("write", {
    facts: [{ ref: "fact:f", text: "Not kept." }],
    beats: [beat],
  });
  expect([ok, said]).toEqual([false, expect.stringContaining(message)]);
  expect(await story()).toEqual(before);
});

test("an event's tags, place and canon, what a scene relies on and an Etude's trajectory", async () => {
  const { ok } = await run("write", {
    events: [
      {
        ref: "event:wreck",
        tags: ["sea", "sea", "loss"],
        location: "entity:skerry-point",
        canon: true,
      },
    ],
    scenes: [{ ref: "scene:confession", reliesOn: ["fact:oil-runs-out"] }],
    etudes: [{ ref: "etude:watch", trajectory: "The light goes out." }],
  });
  expect(ok).toBe(true);
  const { said } = await run("read", {
    refs: ["event:wreck", "scene:confession", "etude:watch"],
  });
  for (const line of [
    "tags: sea, loss",
    'location: entity:skerry-point ("Skerry Point")',
    "canon: true",
    "reliesOn: fact:oil-runs-out",
    "The light goes out.",
  ])
    expect(said).toContain(line);
  expect((await run("search", { text: "loss" })).said).toContain("event:wreck");

  await run("write", {
    events: [{ ref: "event:wreck", tags: [], location: "", canon: false }],
    scenes: [{ ref: "scene:confession", reliesOn: [] }],
    etudes: [{ ref: "etude:watch", trajectory: "" }],
  });
  const now = await story();
  const event = now.timeline.events.find(({ id }) => id === "wreck");
  // Cleared is as if never set, which a build without the fields can read.
  for (const field of ["tags", "location", "canon"])
    expect(event).not.toHaveProperty(field);
  expect(now.scenes.find((s) => s.id === "confession")).not.toHaveProperty(
    "reliesOn",
  );
  expect(now.etudes.find((e) => e.id === "watch")).not.toHaveProperty(
    "trajectory",
  );
});

test("check says what is out of order in a scene, for one beat too", async () => {
  await run("write", {
    facts: [{ ref: "fact:f", text: "The lamp was sabotaged." }],
    beats: [
      { ref: "beat:arrival/a", name: "A", reliesOn: ["fact:f"] },
      { ref: "beat:arrival/b", name: "B", reveals: ["fact:f"] },
      { ref: "beat:confession/a", name: "Other" },
    ],
  });
  const all = (await run("check", {})).said;
  expect(all).toContain("beat:arrival/a");
  const line = all
    .split("\n")
    .find((each) => each.includes("beat:arrival/a")) as string;
  expect((await run("check", { refs: ["beat:arrival/a"] })).said).toContain(
    line,
  );
  // Another scene's beat of the same ID has nothing to do with it.
  expect(
    (await run("check", { refs: ["beat:confession/a"] })).said,
  ).not.toContain(line);
});
