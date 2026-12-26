import { expect, test } from "bun:test";
import { compileChronology } from "../time/chronology";
import { valueAt } from "../time/holds";
import {
  emptyTimeline,
  sceneEventId,
  type TimeRelation,
} from "../time/timeline";
import { lighthouse } from "./fixtures/lighthouse";
import { sceneWorldContext, worldStateAt } from "./world-state";

const actor = { kind: "actor", id: "mara" } as const;
const object = { kind: "object", id: "lamp" } as const;
const order = (...links: [string, TimeRelation, string][]) =>
  compileChronology(
    {
      ...emptyTimeline,
      events: ["a", "b", "q", "storm", "wreck"].map((id) => ({
        id,
        label: id,
        summary: "",
      })),
      constraints: links.map(([a, relation, b], i) => ({
        a,
        relation,
        b,
        id: String(i),
        duration: null,
        authority: { level: "asserted" },
      })),
    },
    [],
  );
test("shared evaluation preserves absence, candidate provenance and every kind of uncertainty", () => {
  const at = (events: string[], ...links: [string, TimeRelation, string][]) =>
    valueAt(
      order(...links),
      "q",
      null,
      events.map((event, i) => ({ event, value: i })),
    );
  expect(at([])).toEqual({ status: "absent", since: null });
  expect(at(["a"], ["q", "before", "a"])).toEqual({
    status: "absent",
    since: null,
  });
  expect(at(["a"], ["q", "during", "a"])).toMatchObject({
    status: "uncertain",
    reasons: [{ kind: "during" }],
  });
  expect(at(["a"])).toEqual({
    status: "uncertain",
    candidates: [
      { since: null, value: null },
      { since: "a", value: 0 },
    ],
    reasons: [{ kind: "unordered", relativeTo: "q", events: ["a"] }],
  });
  expect(
    at(["a", "b"], ["a", "before", "q"], ["b", "before", "q"]),
  ).toMatchObject({ reasons: [{ kind: "unordered_changes" }] });
  expect(at(["missing"])).toMatchObject({
    reasons: [{ kind: "unknown_event", event: "missing" }],
  });
  expect(at(["a", "a"], ["a", "before", "q"])).toMatchObject({
    reasons: [{ kind: "same_event", event: "a" }],
  });
  expect(at(["a"], ["a", "before", "q"], ["q", "before", "a"])).toMatchObject({
    reasons: [{ kind: "contradiction" }],
  });
});

test("a snapshot has one clock, event-start semantics and inverse inventory", () => {
  const story = {
    ...lighthouse,
    entityStates: [
      { id: "base", subject: object, attribute: "held by", value: actor },
      {
        id: "pass",
        subject: object,
        attribute: "heldBy",
        event: "wreck",
        value: { ...actor, id: "ivo" },
      },
    ],
    counts: [
      {
        id: "rank",
        label: "Rank",
        notes: "",
        about: [actor],
        values: [{ at: "storm", value: 0, note: "" }],
      },
    ],
    memberships: [{ id: "m", member: "mara", group: "guild", since: "storm" }],
    relationships: lighthouse.relationships.map((r) => ({
      ...r,
      until: "wreck",
    })),
    etudes: lighthouse.etudes.map((e) => ({ ...e, until: "wreck" })),
  };
  const chronology = order(
    ["a", "before", "storm"],
    ["storm", "before", "wreck"],
    ["wreck", "before", "q"],
  );
  const at = (id: string) => worldStateAt(story, chronology, id);
  expect(at("storm").worldEtudes[0]?.status).toBe("dormant");
  const before = at("wreck");
  expect(before.worldEtudes[0]?.status).toBe("active");
  expect(before.memberships[0]?.state.status).toBe("holds");
  expect(before.relationships[0]?.state.status).toBe("holds");
  expect(before.counts[0]?.state).toEqual({
    status: "holds",
    since: "storm",
    value: 0,
  });
  expect(before.drives[0]?.state.status).toBe("holds");
  expect(before.inventory.get("actor:mara")?.[0]).toEqual(
    before.entityStates.get("object:lamp")?.get("heldBy"),
  );
  const after = at("q");
  expect(after.inventory.has("actor:mara")).toBe(false);
  expect(after.inventory.get("actor:ivo")?.[0]).toMatchObject({
    status: "holds",
    since: "wreck",
  });
  expect(after.relationships[0]?.state.status).toBe("absent");
  expect(after.drives[0]?.state.status).toBe("absent");
  expect(after.worldEtudes[0]?.status).toBe("ended");
  expect(at("b").worldEtudes[0]?.status).toBe("uncertain");
  expect(at("b")).not.toHaveProperty("reader");
});

test("a scene placement supersedes the depicted event, while an unplaced scene never inherits telling time", () => {
  const timeline = order(["storm", "before", "wreck"]).timeline;
  const chronology = compileChronology(
    {
      ...timeline,
      placements: [
        {
          scene: "doc-arrival",
          continues: true,
          authority: { level: "asserted" },
          constraints: [{ relation: "after", event: "storm", duration: null }],
        },
      ],
    },
    [],
  );
  const state = sceneWorldContext(lighthouse, chronology, "arrival");
  expect(state.eventId).toBe(sceneEventId("doc-arrival"));
  expect(state.entityStates.get("actor:mara")?.get("status")).toMatchObject({
    status: "holds",
    since: "storm",
  });
  const loose = sceneWorldContext(lighthouse, chronology, "confession");
  expect(loose.placementHint?.kind).toBe("unplaced");
  expect(loose.entityStates.get("actor:mara")?.get("status")?.status).toBe(
    "uncertain",
  );
});

test("unordered origins agree on a live drive, including an origin in this scene", () => {
  const chronology = order(["a", "before", "q"], ["b", "before", "q"]);
  const story = structuredClone(lighthouse);
  const drive = story.drives[0];
  if (!drive) throw Error("Missing drive");
  drive.origins = ["a", "b"];
  drive.turns = [];
  expect(worldStateAt(story, chronology, "q").drives[0]?.state).toEqual({
    status: "holds",
    value: true,
    since: null,
  });
  expect(
    valueAt(
      chronology,
      "q",
      null,
      [
        { event: "a", value: true },
        { event: "q", value: true },
      ],
      ["q"],
    ),
  ).toMatchObject({ status: "holds", value: true });
  drive.origins = ["a", "q"];
  const scene = story.scenes[0];
  if (!scene) throw Error("Missing scene");
  scene.depicts = ["q"];
  expect(
    sceneWorldContext(story, chronology, scene.id).drives[0]?.state.status,
  ).toBe("holds");
});
