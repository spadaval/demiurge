import { createMemoryStorage } from "../src/storage/memory";
import { addSceneWithDocument, saveStory } from "../src/story/store";
import { newStory, type Ref, type Story } from "../src/story/story";
import { WORLD_FRAME } from "../src/time/timeline";
import type { Case } from "./coauthor-cases";

/** Independent scaffold: none of the ten comparable baseline fixtures change. */
export async function seedV2() {
  const storage = createMemoryStorage();
  const story = structuredClone(newStory(""));
  story.actors = ["Tavin", "Meru"].map((name) => ({
    id: name.toLowerCase(),
    name,
    kind: "person",
    notes: "",
  }));
  story.entities = ["Quay", "Ridge"].map((name) => ({
    id: name.toLowerCase(),
    name,
    kind: "place",
    notes: "",
  }));
  story.objects = [{ id: "bell", name: "Ferry bell", notes: "" }];
  story.timeline.events = ["charter", "crossing", "amnesty"].map((id) => ({
    id,
    label: id,
    summary: "",
  }));
  story.timeline.positions = story.timeline.events.map(({ id }, i) => ({
    event: id,
    frame: WORLD_FRAME,
    start: i * 5,
    end: i * 5 + 1,
    precision: null,
    authority: { level: "asserted" },
  }));
  (await saveStory(storage, story, 1))._unsafeUnwrap();
  for (const id of ["arrival", "hearing"])
    (
      await addSceneWithDocument(
        storage,
        {
          id,
          title: id,
          content: [{ type: "p", children: [{ text: "" }] }],
          updatedAt: 2,
        },
        2,
      )
    )._unsafeUnwrap();
  return storage;
}

const is = (ref: Ref, kind: Ref["kind"], id: string) =>
  ref.kind === kind && ref.id === id;
const noFacts = (s: Story) => s.facts.length === 0;
const state = (
  s: Story,
  subject: string,
  attribute: string,
  event: string | undefined,
  value: string,
) =>
  s.entityStates.some(
    (r) =>
      r.subject.id === subject &&
      r.attribute === attribute &&
      r.event === event &&
      (typeof r.value === "string" ? r.value === value : r.value.id === value),
  );

export const v2Cases: Case[] = [
  {
    group: "v2",
    name: "v2Relationship",
    tools: ["write"],
    message:
      "From the charter onward, Tavin (actor:tavin) is Meru's sworn protector and Meru (actor:meru) is Tavin's ward. Record this enduring directional bond, starting at event:charter.",
    check: (s) =>
      noFacts(s) &&
      s.relationships.some(
        (r) =>
          ((is(r.from, "actor", "tavin") &&
            is(r.to, "actor", "meru") &&
            /protect|guardian/i.test(r.kind) &&
            /ward|protected|guarded/i.test(r.inverseKind ?? "")) ||
            (is(r.from, "actor", "meru") &&
              is(r.to, "actor", "tavin") &&
              /ward|protected|guarded/i.test(r.kind) &&
              /protect|guardian/i.test(r.inverseKind ?? ""))) &&
          r.kind !== r.inverseKind &&
          r.since === "charter" &&
          !r.until,
      ),
  },
  {
    group: "v2",
    name: "v2EntityState",
    tools: ["write"],
    message:
      'Initially the ferry bell (object:bell) is held by Tavin (actor:tavin), Tavin is at the Quay (entity:quay), and the bell is "intact". At event:crossing Meru (actor:meru) takes custody of the bell, Tavin relocates to the Ridge (entity:ridge), and the bell becomes "cracked". Record each initial value and resulting change so we can look them up in story time.',
    check: (s) =>
      noFacts(s) &&
      state(s, "bell", "heldBy", undefined, "tavin") &&
      state(s, "bell", "heldBy", "crossing", "meru") &&
      state(s, "tavin", "location", undefined, "quay") &&
      state(s, "tavin", "location", "crossing", "ridge") &&
      state(s, "bell", "status", undefined, "intact") &&
      state(s, "bell", "status", "crossing", "cracked"),
  },
  {
    group: "v2",
    name: "v2Etude",
    tools: ["write"],
    message:
      'Track a world-time arc titled "The ferry settlement": it starts at event:charter and resolves at event:amnesty. It concerns Meru (actor:meru), the ferry bell (object:bell), and event:crossing. Link all three elements to the arc.',
    check: (s) =>
      noFacts(s) &&
      s.etudes.some(
        (e) =>
          e.title === "The ferry settlement" &&
          e.scope === "world" &&
          e.since === "charter" &&
          e.until === "amnesty" &&
          e.outcome === "resolved" &&
          (
            [
              ["actor", "meru"],
              ["object", "bell"],
              ["event", "crossing"],
            ] as const
          ).every(([kind, id]) =>
            s.etudeLinks.some(
              (l) => l.etudeId === e.id && is(l.target, kind, id),
            ),
          ),
      ),
  },
  {
    group: "v2",
    name: "v2CountAbout",
    tools: ["write"],
    message:
      'Track three changing numbers for Meru (actor:meru): "Fuel supply" is 12 at event:charter and 4 at event:crossing; "Pilot rank" is 1 then 2; "Harbor reputation" is 3 then 8 at those same events. Keep the subject on every numeric track.',
    check: (s) =>
      noFacts(s) &&
      (
        [
          ["Fuel supply", 12, 4],
          ["Pilot rank", 1, 2],
          ["Harbor reputation", 3, 8],
        ] as const
      ).every(([label, a, b]) =>
        s.counts.some(
          (c) =>
            c.label === label &&
            c.about?.some((r) => is(r, "actor", "meru")) &&
            c.values.some((v) => v.at === "charter" && v.value === a) &&
            c.values.some((v) => v.at === "crossing" && v.value === b),
        ),
      ),
  },
  {
    group: "v2",
    name: "v2DriveAndSecretFact",
    tools: ["write"],
    message:
      'Meru (actor:meru) wants to recover the missing ferry wages, a motivation born at event:charter. Separately, track this secret truth exactly: "Tavin forged the ferry charter." It is about actor:tavin. Tavin has known it since event:charter; Meru only learns it at event:amnesty. Withhold that truth from readers in scene:arrival and reveal it in scene:hearing.',
    check: (s) =>
      s.drives.some(
        (d) =>
          d.actorId === "meru" &&
          /recover.*wages/i.test(d.want) &&
          d.origins.includes("charter"),
      ) &&
      s.facts.length === 1 &&
      s.facts.some(
        (f) =>
          f.text === "Tavin forged the ferry charter." &&
          f.about.some((r) => is(r, "actor", "tavin")) &&
          (
            [
              ["tavin", "charter"],
              ["meru", "amnesty"],
            ] as const
          ).every(([actor, since]) =>
            s.knowledge.some(
              (k) =>
                k.actor === actor &&
                k.how === "knows" &&
                is(k.what, "fact", f.id) &&
                k.since === since,
            ),
          ) &&
          s.scenes.some(
            (scene) =>
              scene.id === "arrival" &&
              scene.withholds.some((r) => is(r, "fact", f.id)),
          ) &&
          s.scenes.some(
            (scene) =>
              scene.id === "hearing" &&
              scene.reveals.some((r) => is(r, "fact", f.id)),
          ),
      ),
  },
];
