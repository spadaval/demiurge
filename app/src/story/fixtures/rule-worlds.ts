/**
 * Two worlds for each starter rule: one that breaks it, and the same one put
 * right. The tests run the rules on them in this process, and
 * `bun run check:script` in the browser's sandbox.
 */
import type { TimeEvent } from "../../time/timeline";
import { newStory, type Story } from "../story";

const event = (id: string, more: Partial<TimeEvent> = {}): TimeEvent => ({
  id,
  label: id[0]?.toUpperCase() + id.slice(1),
  summary: "",
  ...more,
});

const at = (place: string) => ({ kind: "entity" as const, id: place });

function world(
  events: TimeEvent[],
  relations: readonly [string, "before" | "simultaneous", string][],
  more: Partial<Story>,
): Story {
  const story = newStory("Trial");
  return {
    ...story,
    actors: ["mara", "ivo"].map((id) => ({
      id,
      name: id[0]?.toUpperCase() + id.slice(1),
      kind: "person",
      notes: "",
    })),
    entities: ["harbour", "chapel"].map((id) => ({
      id,
      name: id,
      kind: "place",
      notes: "",
    })),
    objects: [{ id: "key", name: "The key", notes: "" }],
    timeline: {
      ...story.timeline,
      events,
      constraints: relations.map(([a, relation, b], i) => ({
        id: `c${i}`,
        a,
        relation,
        b,
        duration: null,
        authority: { level: "asserted" },
      })),
    },
    ...more,
  };
}

const twoPlaces = (relation: "before" | "simultaneous") =>
  world(
    [
      event("storm", { location: at("harbour") }),
      event("wedding", { location: at("chapel") }),
    ],
    [["storm", relation, "wedding"]],
    {
      participants: ["storm", "wedding"].map((id) => ({
        event: id,
        who: { kind: "actor", id: "mara" },
        role: "",
      })),
    },
  );

const heldBy = (holder: string) =>
  world([event("theft"), event("opening")], [["theft", "before", "opening"]], {
    participants: [
      { event: "opening", who: { kind: "actor", id: "mara" }, role: "" },
      { event: "opening", who: { kind: "object", id: "key" }, role: "" },
    ],
    entityStates: [
      {
        id: "held",
        subject: { kind: "object", id: "key" },
        attribute: "heldBy",
        value: { kind: "actor", id: holder },
        event: "theft",
      },
    ],
  });

const anchored = (first: string, then: string) =>
  world(
    [
      event("betrayal"),
      event("fall", { canon: true, tags: ["needs:betrayal"] }),
    ],
    [[first, "before", then]],
    {},
  );

/** By the ID of the template. */
export const RULE_WORLDS: Readonly<
  Record<string, { readonly broken: Story; readonly sound: Story }>
> = {
  "one-place-at-a-time": {
    broken: twoPlaces("simultaneous"),
    sound: twoPlaces("before"),
  },
  "object-in-hand": { broken: heldBy("ivo"), sound: heldBy("mara") },
  "canon-needs": {
    broken: anchored("fall", "betrayal"),
    sound: anchored("betrayal", "fall"),
  },
};
