/** Story time and telling order are independent, even for two tellings of one event. */
import {
  type Chronology,
  compileChronology,
  type PlacementHint,
} from "../time/chronology";
import {
  revealedBy,
  type Uncertainty,
  type ValueState,
  valueAt,
} from "../time/holds";
import { type EventId, sceneEventId } from "../time/timeline";
import { toldBefore } from "./learning";
import { formatRef } from "./refs";
import {
  type Count,
  type Drive,
  type EntityState,
  type Etude,
  type Knowledge,
  type Membership,
  normalizeStateAttribute,
  type Ref,
  type Relationship,
  type Scene,
  type Story,
} from "./story";
import { activeStory } from "./trash";

export type { ValueState } from "../time/holds";

type Arc = {
  etude: Etude;
  status: "active" | "dormant" | "ended" | "uncertain";
  reasons?: readonly Uncertainty[];
};
type Attribute = ValueState<EntityState>;
export interface WorldStateSnapshot {
  readonly eventId: EventId;
  readonly worldEtudes: readonly Arc[];
  readonly knowledge: readonly { record: Knowledge; state: ValueState<true> }[];
  readonly memberships: readonly {
    membership: Membership;
    state: ValueState<true>;
  }[];
  readonly relationships: readonly {
    relationship: Relationship;
    state: ValueState<true>;
  }[];
  readonly entityStates: ReadonlyMap<string, ReadonlyMap<string, Attribute>>;
  readonly inventory: ReadonlyMap<string, readonly Attribute[]>;
  readonly drives: readonly { drive: Drive; state: ValueState<true> }[];
  readonly counts: readonly { count: Count; state: ValueState<number> }[];
}

export function worldStateAt(
  story: Story,
  chronology: Chronology,
  eventId: EventId,
): WorldStateSnapshot {
  return snapshot(activeStory(story), chronology, eventId, []);
}

function snapshot(
  story: Story,
  chronology: Chronology,
  eventId: EventId,
  through: readonly EventId[],
): WorldStateSnapshot {
  const life = (starts: string[], ends: string[]) =>
    valueAt<true>(
      chronology,
      eventId,
      starts.length ? null : true,
      [
        ...starts.map((event) => ({ event, value: true as const })),
        ...ends.map((event) => ({ event, value: null })),
      ],
      through,
    );
  const span = ({ since, until }: { since?: string; until?: string }) =>
    life(
      since === undefined ? [] : [since],
      until === undefined ? [] : [until],
    );
  const histories = new Map<string, Map<string, EntityState[]>>();
  for (const state of story.entityStates) {
    const subject = formatRef(state.subject);
    const attributes =
      histories.get(subject) ?? new Map<string, EntityState[]>();
    histories.set(subject, attributes);
    const attribute = normalizeStateAttribute(state.attribute);
    const series = attributes.get(attribute) ?? [];
    series.push(state);
    attributes.set(attribute, series);
  }
  const entityStates = new Map<string, Map<string, Attribute>>();
  const inventory = new Map<string, Attribute[]>();
  for (const [subject, historiesByName] of histories) {
    const fields = new Map<string, Attribute>();
    entityStates.set(subject, fields);
    for (const [attribute, series] of historiesByName) {
      const state = valueAt(
        chronology,
        eventId,
        series.find((s) => s.event === undefined) ?? null,
        series.flatMap((value) =>
          value.event === undefined ? [] : [{ event: value.event, value }],
        ),
        through,
      );
      fields.set(attribute, state);
      if (attribute !== "heldBy") continue;
      const holders = new Set<string>();
      for (const { value } of state.status === "uncertain"
        ? state.candidates
        : state.status === "holds"
          ? [state]
          : []) {
        if (value && typeof value.value !== "string")
          holders.add(formatRef(value.value));
      }
      for (const holder of holders)
        inventory.set(holder, [...(inventory.get(holder) ?? []), state]);
    }
  }
  return {
    eventId,
    entityStates,
    inventory,
    knowledge: story.knowledge.map((record) => ({
      record,
      state: span(record),
    })),
    memberships: story.memberships.map((membership) => ({
      membership,
      state: span(membership),
    })),
    relationships: story.relationships.map((relationship) => ({
      relationship,
      state: span(relationship),
    })),
    counts: story.counts.map((count) => ({
      count,
      state: valueAt(
        chronology,
        eventId,
        null,
        count.values.map(({ at, value }) => ({ event: at, value })),
        through,
      ),
    })),
    drives: story.drives.map((drive) => ({
      drive,
      // A turn without an event already ended the drive (learning.drivesAt).
      state: drive.turns.some((t) => t.at === undefined)
        ? { status: "absent", since: null }
        : life(
            drive.origins,
            drive.turns.flatMap((t) => (t.at === undefined ? [] : [t.at])),
          ),
    })),
    worldEtudes: story.etudes
      .filter((e) => e.scope === "world")
      .map((etude): Arc => {
        const state = span(etude);
        if (state.status === "uncertain")
          return { etude, status: "uncertain", reasons: state.reasons };
        return {
          etude,
          status:
            state.status === "holds"
              ? "active"
              : state.since === null
                ? "dormant"
                : "ended",
        };
      }),
  };
}

// Only document identity and telling order enter chronology. Planned scenes
// use their scene ID until a prose document exists.
const sceneRef = (scene: Scene, order: number) => ({
  documentId: scene.documentId ?? scene.id,
  order,
  bookId: scene.bookId ?? "",
  chapterId: scene.chapterId ?? "",
  position: { book: 1, chapter: 1, scene: order + 1 },
});

/** No saved placement? Give the virtual scene its own point at the opening
 * only when the order proves one. Never let default manuscript order date a
 * flashback. This transient placement is never written to the timeline. */
function anchor(chronology: Chronology, scene: Scene, index: number) {
  const doc = scene.documentId ?? scene.id;
  const eventId = sceneEventId(doc);
  const timeline = chronology.timeline;
  const placement = timeline.placements.find((p) => p.scene === doc);
  const opening = scene.depicts.find((id) => {
    const start = chronology.point(id, "start");
    return (
      start !== undefined &&
      scene.depicts.every((other) => {
        const point = chronology.point(other, "start");
        return (
          point !== undefined &&
          ["before", "same", "same_or_before"].includes(
            chronology.comparePoints(start, point),
          )
        );
      })
    );
  });
  const positioned = placement?.constraints.length || opening !== undefined;
  const placementHint:
    | PlacementHint
    | { kind: "unplaced" | "multiple_events"; scene: string; message: string }
    | null =
    chronology.hints.find((h) => h.scene === doc) ??
    (!positioned
      ? {
          kind: "unplaced",
          scene: doc,
          message: "The scene has no known opening in story time.",
        }
      : scene.depicts.length > 1
        ? {
            kind: "multiple_events",
            scene: doc,
            message:
              "The scene spans several events. State may change within it.",
          }
        : null);
  if (placement && chronology.point(eventId, "start") !== undefined)
    return { chronology, eventId, placementHint };
  const scenes = chronology.scenes.some((s) => s.documentId === doc)
    ? chronology.scenes
    : [...chronology.scenes, sceneRef(scene, index)];
  const placed = compileChronology(
    {
      ...timeline,
      placements: placement
        ? timeline.placements
        : [
            ...timeline.placements,
            {
              scene: doc,
              continues: false,
              authority: { level: "asserted" },
              constraints:
                opening === undefined
                  ? []
                  : [
                      {
                        event: opening,
                        relation: "simultaneous",
                        duration: null,
                      },
                    ],
            },
          ],
    },
    scenes,
  );
  return { chronology: placed, eventId, placementHint };
}

export function sceneWorldContext(
  source: Story,
  order: Chronology,
  sceneId: string,
) {
  const story = activeStory(source);
  const index = story.scenes.findIndex((s) => s.id === sceneId);
  const scene = story.scenes[index];
  if (!scene) throw new Error(`Unknown scene ${sceneId}`);
  const { chronology, eventId, placementHint } = anchor(order, scene, index);
  const storyEtudes = story.etudes
    .filter((e) => e.scope === "story")
    .map((etude): Arc => {
      const linked = new Set(
        story.etudeLinks.flatMap((l) =>
          l.etudeId === etude.id && l.target.kind === "scene"
            ? [l.target.id]
            : [],
        ),
      );
      const positions = story.scenes.flatMap((s, i) =>
        linked.has(s.id) ? [i] : [],
      );
      const first = positions[0],
        last = positions.at(-1);
      return {
        etude,
        status:
          first === undefined || last === undefined || index < first
            ? "dormant"
            : index > last
              ? "ended"
              : "active",
      };
    });
  const reader = toldBefore(story, index);
  // Revealing what a character knows can disclose a fact indirectly too.
  const disclosure = (ref: Ref) => {
    const keys = [formatRef(ref)];
    if (ref.kind === "knowledge") {
      const what = story.knowledge.find((k) => k.id === ref.id)?.what;
      if (what?.kind === "fact") keys.push(formatRef(what));
    }
    return keys;
  };
  const known = new Set(
    reader.told
      .filter((t) => t.tellings.some((h) => h.how === "reveals"))
      .flatMap((t) => disclosure(t.ref)),
  );
  const hidden = new Set(
    story.scenes.flatMap((s) =>
      [...s.reveals, ...s.withholds].flatMap(disclosure),
    ),
  );
  for (const ref of known) hidden.delete(ref);
  // A planned revelation belongs in the scene that actually tells it.
  for (const key of scene.reveals.flatMap(disclosure)) hidden.delete(key);
  const world = snapshot(story, chronology, eventId, scene.depicts);
  for (const { drive, state } of world.drives)
    if (state.status !== "holds") hidden.add(`drive:${drive.id}`);
  for (const { count, state } of world.counts)
    if (state.status !== "holds") hidden.add(`count:${count.id}`);
  // A link to someone's knowledge can itself disclose the secret it names.
  let size: number;
  do {
    size = hidden.size;
    for (const { record, state } of world.knowledge) {
      if (state.status !== "holds" || hidden.has(formatRef(record.what)))
        hidden.add(`knowledge:${record.id}`);
    }
  } while (size !== hidden.size);
  return {
    ...world,
    placementHint,
    storyEtudes,
    reader,
    known,
    hidden,
    revealedBefore: revealedBy(
      {
        ...chronology,
        scenes: story.scenes.map((s, order) => sceneRef(s, order)),
      },
      scene.documentId ?? scene.id,
    )._unsafeUnwrap(),
  };
}

export type SceneWorldContext = ReturnType<typeof sceneWorldContext>;
