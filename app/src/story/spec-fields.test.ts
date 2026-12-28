/**
 * An event's tags, location and canon, what a scene relies on, and an Etude's
 * trajectory: each is optional, and a world that uses none of them is stored
 * as it was before they came, because older builds refuse a field they don't
 * know.
 */
import { describe, expect, test } from "bun:test";
import { createMemoryStorage } from "../storage/memory";
import type { JsonValue } from "../storage/types";
import { applyStoryCommands, type StoryCommand } from "./commands";
import { editReport } from "./edit-report";
import { backlinksQuery, showQuery, touchesQuery } from "./queries";
import { renderStory } from "./render";
import { scenesTouching } from "./scenes";
import {
  executeStoryCommands,
  loadStory,
  saveStory,
  storyFromRecords,
  storyToRecords,
} from "./store";
import {
  newStory,
  parseStory,
  type Ref,
  type Story,
  serializeStory,
} from "./story";
import { activeStory } from "./trash";
import { reconcileArticles } from "./wiki";
import { planWrite } from "./write";
import { WRITE } from "./write-schema";

const lighthouseText = await Bun.file(
  new URL("./fixtures/lighthouse.story.json", import.meta.url),
).text();
const lighthouse = parseStory(lighthouseText)._unsafeUnwrap();

const NEW_KEYS = ["tags", "location", "canon", "reliesOn", "trajectory"];
const quay = { kind: "entity", id: "quay" } as const;
const mara = { kind: "actor", id: "mara" } as const;
const lamp = { kind: "fact", id: "lamp" } as const;

const edited = (story: Story, ...commands: StoryCommand[]) =>
  applyStoryCommands(story, commands)._unsafeUnwrap().story;
const refusal = (story: Story, command: StoryCommand) =>
  applyStoryCommands(story, [command])._unsafeUnwrapErr().message;
const rows = (story: Story) => storyToRecords(story)._unsafeUnwrap();
const data = (story: Story, id: string) =>
  rows(story).find((row) => row.id === id)?.data as Record<string, JsonValue>;

const ETUDE = {
  type: "setEtude",
  id: "rot",
  title: "Rot",
  summary: "",
  scope: "world",
} as const;
const plain = edited(
  newStory("A harbour"),
  { type: "addActor", id: "mara", name: "Mara", kind: "person", notes: "" },
  {
    type: "addEntity",
    id: "quay",
    kind: "place",
    name: "The quay",
    notes: "",
  },
  { type: "addFact", id: "lamp", text: "The lamp was out.", about: [] },
  { type: "addEvent", id: "wreck", label: "The wreck", summary: "" },
  { type: "addScene", id: "arrival", title: "Arrival", summary: "" },
  ETUDE,
);
const DETAILS = {
  type: "setEventDetails",
  id: "wreck",
  tags: ["loss", "sea"],
  location: quay,
  canon: true,
} as const satisfies { tags: string[] } & Record<string, unknown>;
const RELIES = {
  type: "setSceneReliesOn",
  id: "arrival",
  refs: [quay, lamp, mara],
} satisfies StoryCommand;
const full = edited(plain, DETAILS, RELIES, {
  ...ETUDE,
  trajectory: "The piles give way.",
});
const wreck = (story: Story) =>
  story.timeline.events.find(({ id }) => id === "wreck");
const arrival = (story: Story) =>
  story.scenes.find(({ id }) => id === "arrival");

describe("a world that uses none of the fields", () => {
  // Hashes of what d2b622d0, the last build before the fields, stored.
  test("is stored byte for byte as the build before them stored it", async () => {
    const storage = createMemoryStorage();
    const hash = async () =>
      new Bun.CryptoHasher("sha256")
        .update(
          JSON.stringify((await storage.storyRecords.list())._unsafeUnwrap()),
        )
        .digest("hex");
    (await saveStory(storage, lighthouse, 1000))._unsafeUnwrap();
    const first =
      "e81bc2f523dd376c25fab873afa3da61ea98c2b9859cc4762de27c2ef8da33e6";
    expect(await hash()).toBe(first);
    // Opened and saved with nothing changed, no row is written again.
    const read = (await loadStory(storage))._unsafeUnwrap();
    (await saveStory(storage, read, 2000))._unsafeUnwrap();
    expect(await hash()).toBe(first);
    (
      await executeStoryCommands(
        storage,
        [
          { type: "describeEvent", id: "wreck", summary: "At dusk" },
          { type: "updateScene", id: "arrival", summary: "She lands" },
          { type: "removeActor", id: "ivo" },
          { type: "removeEvent", id: "storm" },
          ETUDE,
        ],
        2000,
      )
    )._unsafeUnwrap();
    expect(await hash()).toBe(
      "f1ac8b3d9fbd90982eb926eb7452afbb375ef8be4196dafac2ccdbe0050accf6",
    );
    storage.close();
  });

  test("gains no key from other edits or from what reads and folds it", () => {
    const events = plain.timeline.events.map(({ id }) => id);
    expect(events).toEqual(["wreck"]);
    for (const story of [
      plain,
      activeStory(plain),
      reconcileArticles(plain),
      edited(
        plain,
        { type: "describeEvent", id: "wreck", summary: "At dusk" },
        { type: "updateScene", id: "arrival", summary: "She lands" },
        // A cascade walks every event and scene.
        { type: "removeActor", id: "mara" },
      ),
    ]) {
      expect(Object.keys(wreck(story) ?? {}).sort()).toEqual(
        Object.keys(wreck(plain) ?? {}).sort(),
      );
      for (const id of ["event/wreck", "scene/arrival", "etude/rot"])
        for (const key of NEW_KEYS)
          expect(data(story, id)).not.toHaveProperty(key);
    }
  });

  test("is what clearing each field leaves", () => {
    const cleared = edited(
      full,
      { type: "setEventDetails", id: "wreck", tags: [], canon: false },
      { type: "setEventDetails", id: "wreck", location: null },
      { ...RELIES, refs: [] },
      { ...ETUDE, trajectory: "  " },
    );
    for (const id of ["event/wreck", "scene/arrival", "etude/rot"])
      expect(JSON.stringify(data(cleared, id))).toBe(
        JSON.stringify(data(plain, id)),
      );
  });
});

describe("each field", () => {
  test.each([
    ["event/wreck", "tags", ["loss", "sea"]],
    ["event/wreck", "location", quay],
    ["event/wreck", "canon", true],
    ["scene/arrival", "reliesOn", [quay, lamp, mara]],
    ["etude/rot", "trajectory", "The piles give way."],
  ] as const)("%s keeps its %s through records and JSON", (id, key, value) => {
    const holds = (story: Story) => {
      const found = data(story, id)[key];
      // Refs are stored in one order, whatever order they were given in.
      if (key !== "reliesOn") return expect(found).toEqual(value as JsonValue);
      expect(found).toHaveLength(3);
      expect(found).toEqual(expect.arrayContaining([quay, lamp, mara]));
    };
    holds(full);
    holds(storyFromRecords(rows(full))._unsafeUnwrap());
    holds(parseStory(serializeStory(full))._unsafeUnwrap());
    expect(JSON.stringify(rows(storyFromRecords(rows(full))._unsafeUnwrap())))
      // The same rows again, in the same order.
      .toBe(JSON.stringify(rows(full)));
  });

  test("a stored value of the wrong shape is refused", () => {
    const refused = (id: string, patch: Record<string, JsonValue>) =>
      storyFromRecords(
        rows(full).map((row) =>
          row.id === id
            ? { ...row, data: { ...(row.data as object), ...patch } }
            : row,
        ),
      ).isErr();
    expect(refused("event/wreck", {})).toBe(false);
    for (const patch of [
      { tags: "loss" },
      { tags: [1] },
      { location: "quay" },
      { location: { kind: "place", id: "quay" } },
      { location: { ...quay, extra: true } },
      { canon: "yes" },
    ] as Record<string, JsonValue>[])
      expect([patch, refused("event/wreck", patch)]).toEqual([patch, true]);
    expect(refused("scene/arrival", { reliesOn: "lamp" })).toBe(true);
    expect(refused("scene/arrival", { reliesOn: [{ kind: "x" }] })).toBe(true);
    expect(refused("etude/rot", { trajectory: 3 })).toBe(true);
  });
});

describe("the commands", () => {
  test("setEventDetails changes only what it is given", () => {
    const other = edited(full, {
      type: "setEventDetails",
      id: "wreck",
      tags: ["ruin"],
    });
    expect(wreck(other)).toMatchObject({
      tags: ["ruin"],
      location: quay,
      canon: true,
    });
    const bare = edited(full, {
      type: "setEventDetails",
      id: "wreck",
      tags: null,
      canon: null,
    });
    expect(wreck(bare)).not.toHaveProperty("tags");
    expect(wreck(bare)).not.toHaveProperty("canon");
    expect(wreck(bare)?.location).toEqual(quay);
  });

  test("a record that isn't there can't be named", () => {
    const nowhere: Ref = { kind: "entity", id: "nowhere" };
    expect(
      refusal(plain, {
        type: "setEventDetails",
        id: "wreck",
        location: nowhere,
      }),
    ).toContain("nowhere");
    expect(refusal(plain, { ...RELIES, refs: [nowhere] })).toContain("nowhere");
    expect(
      refusal(plain, { type: "setEventDetails", id: "none", canon: true }),
    ).toContain("none");
    expect(refusal(plain, { ...RELIES, id: "none" })).toContain("none");
  });

  test("a ref given twice is linked once", () => {
    expect(
      arrival(edited(plain, { ...RELIES, refs: [lamp, lamp] }))?.reliesOn,
    ).toEqual([lamp]);
  });

  test("saving an Etude whole from another place keeps its trajectory", () => {
    const parsed = WRITE.parse(
      { etudes: [{ ref: "etude:rot", title: "The rot" }] },
      "",
    );
    const plan = planWrite(full, parsed._unsafeUnwrap())._unsafeUnwrap();
    expect(edited(full, ...plan.commands).etudes[0]).toMatchObject({
      title: "The rot",
      trajectory: "The piles give way.",
    });
  });
});

describe("a record they name", () => {
  test("in Trash is hidden, stays stored, and comes back", () => {
    const hidden = edited(full, { type: "removeActor", id: "mara" });
    expect(arrival(activeStory(hidden))?.reliesOn).not.toContainEqual(mara);
    expect(arrival(hidden)?.reliesOn).toContainEqual(mara);
    // An edit that can't see it doesn't drop it.
    const kept = edited(hidden, { ...RELIES, refs: [lamp] });
    expect(arrival(activeStory(kept))?.reliesOn).toEqual([lamp]);
    const back = edited(kept, { type: "restoreActor", id: "mara" });
    expect(arrival(back)?.reliesOn).toHaveLength(2);
    expect(arrival(back)?.reliesOn).toContainEqual(mara);

    const there = edited(full, {
      type: "setEventDetails",
      id: "wreck",
      location: mara,
    });
    const gone = edited(there, { type: "removeActor", id: "mara" });
    expect(wreck(activeStory(gone))).not.toHaveProperty("location");
    expect(wreck(gone)?.location).toEqual(mara);
  });

  test("that is removed for good takes its links with it", () => {
    const without = edited(
      full,
      { ...RELIES, refs: [lamp] },
      { type: "removeFact", id: "lamp" },
    );
    expect(arrival(without)).not.toHaveProperty("reliesOn");
    expect(wreck(without)?.location).toEqual(quay);
  });

  test("and is folded into another article is renamed in both, once", () => {
    const two = edited(
      plain,
      { type: "addActor", id: "z", name: "Z", kind: "person", notes: "" },
      { ...RELIES, refs: [{ kind: "actor", id: "z" }, mara] },
      {
        type: "setEventDetails",
        id: "wreck",
        location: { kind: "actor", id: "z" },
      },
    );
    const folded = reconcileArticles({
      ...two,
      actors: two.actors.map((actor) => ({ ...actor, documentId: "same" })),
    });
    expect(folded.actors.map(({ id }) => id)).toEqual(["mara"]);
    expect(arrival(folded)?.reliesOn).toEqual([mara]);
    expect(wreck(folded)?.location).toEqual(mara);
  });
});

test("reads say each of them, from both ends", () => {
  const show = (ref: Ref) => showQuery(full, ref)._unsafeUnwrap().lines;
  expect(show({ kind: "event", id: "wreck" })).toEqual(
    expect.arrayContaining(["tags: loss, sea", "canon: fixed"]),
  );
  expect(show({ kind: "event", id: "wreck" }).join("\n")).toContain(
    "location: entity:quay",
  );
  expect(show({ kind: "scene", id: "arrival" }).join("\n")).toMatch(
    /reliesOn: .*fact:lamp/,
  );
  expect(show(quay).join("\n")).toContain("location of: event:wreck");

  const text = renderStory(full);
  for (const words of [
    "fixed in canon",
    "tagged loss, sea",
    "At The quay.",
    "Relies on: ",
    "If nobody steps in: The piles give way.",
  ])
    expect(text).toContain(words);
  for (const words of ["fixed in canon", "tagged", "Relies on", "steps in"])
    expect(renderStory(plain)).not.toContain(words);

  const direct = touchesQuery(full, quay)._unsafeUnwrap().data.direct;
  const how = (ref: string) => direct.find((each) => each.ref === ref)?.how;
  expect(how("event:wreck")).toContain("an event that happens there");
  expect(how("scene:arrival")).toContain("a scene that relies on it");
  expect(
    scenesTouching(full, lamp)
      ._unsafeUnwrap()
      .map(({ how }) => how),
  ).toEqual([["relies on it"]]);
  expect(JSON.stringify(backlinksQuery(full, quay)._unsafeUnwrap())).toMatch(
    /location.*reliesOn|reliesOn.*location/s,
  );
});

test("an edit's report names what the scene no longer relies on", () => {
  const command = { ...RELIES, refs: [lamp] };
  const after = edited(full, command);
  const report = editReport(full, after, command, { problems: [], prose: [] });
  expect(report.droppedLinks).toMatchObject({
    scene: "arrival",
    how: "reliesOn",
    refs: expect.arrayContaining(["entity:quay", "actor:mara"]),
  });
});
