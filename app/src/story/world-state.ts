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
  resolveRef,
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
  const life = (starts: string[], ends: string[], span = through) =>
    valueAt<true>(
      chronology,
      eventId,
      starts.length ? null : true,
      [
        ...starts.map((event) => ({ event, value: true as const })),
        ...ends.map((event) => ({ event, value: null })),
      ],
      span,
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
            // A scene needs the want that motivates it, even when the
            // scene itself resolves it. Read drives at the opening.
            [],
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
  const world = snapshot(story, chronology, eventId, scene.depicts);
  const visibility = sceneVisibility(story, scene, reader);
  return {
    ...world,
    placementHint,
    storyEtudes,
    reader,
    ...visibility,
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

/** Telling order decides what may be named. Only the evidence renderer
 * needs to know which of those records hold at the scene's opening. */
function sceneVisibility(
  story: Story,
  scene: Scene,
  reader: ReturnType<typeof toldBefore>,
) {
  const keyOf = (ref: Ref) =>
    formatRef(
      story.aliases.length &&
        (ref.kind === "actor" || ref.kind === "entity" || ref.kind === "object")
        ? resolveRef(story, ref)
        : ref,
    );
  // A revelation discloses the content of knowledge, including nested
  // knowledge, and either half of a settled question discloses the other.
  const discloses = new Map<string, string>();
  for (const q of story.openQuestions) {
    if (q.answer === undefined) continue;
    const question = formatRef({ kind: "openQuestion", id: q.id });
    const answer = formatRef({
      kind: "candidate",
      questionId: q.id,
      id: q.answer,
    });
    discloses.set(question, answer);
    discloses.set(answer, question);
  }
  for (const k of story.knowledge)
    discloses.set(`knowledge:${k.id}`, keyOf(k.what));

  // Set iteration visits each newly added key once, even in a cycle.
  const disclosure = (refs: Ref[]) => {
    const keys = new Set(refs.map(keyOf));
    for (const key of keys) {
      const next = discloses.get(key);
      if (next !== undefined) keys.add(next);
    }
    return keys;
  };
  const earlier = disclosure(
    reader.told
      .filter(({ tellings }) =>
        tellings.some((t) => t.how === "reveals" || t.how === "shows"),
      )
      .map(({ ref }) => ref),
  );
  const known = new Set([
    ...earlier,
    ...reader.told.map(({ ref }) => keyOf(ref)),
  ]);
  const disclosed = new Set([
    ...earlier,
    ...disclosure(scene.reveals),
    ...scene.depicts.map((id) => `event:${id}`),
    ...scene.actors.map((id) => `actor:${id}`),
  ]);
  if (scene.viewpoint) disclosed.add(`actor:${scene.viewpoint}`);
  const shown = new Set([
    ...disclosed,
    ...known,
    ...[...scene.implies, ...scene.plants, ...scene.paysOff].map(keyOf),
    ...scene.pressures.map((id) => `drive:${id}`),
  ]);

  // A scene can give the reader a version without the event, or a question
  // without the answer. Keep that record's own text, but don't expand the
  // clue as a disclosure. A count reserved for later still hides its value
  // and label until it is actually revealed.
  const canDescribe = (key: string) =>
    key.startsWith("count:") ? disclosed.has(key) : shown.has(key);
  const concealed = disclosure(
    story.scenes.flatMap((s) => [...s.reveals, ...s.withholds]),
  );
  for (const key of concealed) if (canDescribe(key)) concealed.delete(key);
  const dependents = new Map<string, string[]>();
  const dependsOn = (key: string, ref: Ref) => {
    const source = keyOf(ref);
    const list = dependents.get(source) ?? [];
    list.push(key);
    dependents.set(source, list);
  };
  for (const version of story.versions) {
    const key = `version:${version.id}`;
    dependsOn(key, { kind: "event", id: version.event });
    for (const id of version.by) dependsOn(key, { kind: "actor", id });
  }
  for (const drive of story.drives)
    if (drive.actorId !== null)
      dependsOn(`drive:${drive.id}`, { kind: "actor", id: drive.actorId });
  for (const question of story.openQuestions) {
    const ref = { kind: "openQuestion", id: question.id } as const;
    const key = formatRef(ref);
    for (const subject of question.about) dependsOn(key, subject);
    const answer = discloses.get(key);
    if (answer) dependsOn(answer, ref);
  }
  for (const fact of story.facts)
    for (const ref of fact.about) dependsOn(`fact:${fact.id}`, ref);
  for (const count of story.counts) {
    const key = `count:${count.id}`;
    for (const ref of count.about ?? []) dependsOn(key, ref);
    if (count.of) dependsOn(key, { kind: "count", id: count.of });
  }
  for (const record of story.knowledge) {
    const key = `knowledge:${record.id}`;
    dependsOn(key, record.what);
    dependsOn(key, { kind: "actor", id: record.actor });
  }
  // Stop at a record the reader sees. Knowledge is the exception because
  // its label literally expands both the actor and what they know, even
  // when the scene only implies the knowledge.
  for (const key of concealed)
    for (const dependent of dependents.get(key) ?? [])
      if (!canDescribe(dependent) || dependent.startsWith("knowledge:"))
        concealed.add(dependent);

  // Shown links with concealed content still get a bare reference.
  const hidden = new Set(concealed);
  for (const key of shown) hidden.delete(key);
  return { known, hidden, concealed };
}
