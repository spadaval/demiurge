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
import {
  type EventId,
  type ScenePlacement,
  sceneEventId,
} from "../time/timeline";
import { toldBefore, toldBeforeBeat } from "./learning";
import { formatRef, refKey } from "./refs";
import {
  beatTells,
  openingEvents,
  orderedBeats,
  storyWithBeatLinks,
  storyWithOwnLinks,
} from "./scene-links";
import {
  type Beat,
  type BeatLinkKind,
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
  type SceneView,
  type StoryView,
  sameRef,
  withReliesOn,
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
  story: StoryView,
  chronology: Chronology,
  eventId: EventId,
): WorldStateSnapshot {
  return snapshot(activeStory(story), chronology, eventId, []);
}

function snapshot(
  story: StoryView,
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
const sceneRef = (scene: SceneView, order: number) => ({
  documentId: scene.documentId ?? scene.id,
  order,
  bookId: scene.bookId ?? "",
  chapterId: scene.chapterId ?? "",
  position: { book: 1, chapter: 1, scene: order + 1 },
});

/** The event that starts no later than any of the others, if one is known to. */
export const firstOf = (chronology: Chronology, events: readonly EventId[]) =>
  events.find((id) => {
    const start = chronology.point(id, "start");
    return (
      start !== undefined &&
      events.every((other) => {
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

const placedAt = (
  scene: string,
  opening: EventId | undefined,
): ScenePlacement => ({
  scene,
  continues: false,
  authority: { level: "asserted" },
  constraints:
    opening === undefined
      ? []
      : [{ event: opening, relation: "simultaneous", duration: null }],
});

/** No saved placement? Give the virtual scene its own point at the opening
 * only when the order proves one. Never let default manuscript order date a
 * flashback. This transient placement is never written to the timeline. */
function anchor(
  chronology: Chronology,
  scene: SceneView,
  index: number,
  depicts: readonly EventId[],
) {
  const doc = scene.documentId ?? scene.id;
  const eventId = sceneEventId(doc);
  const timeline = chronology.timeline;
  const placement = timeline.placements.find((p) => p.scene === doc);
  const opening = firstOf(chronology, depicts);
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
        : [...timeline.placements, placedAt(doc, opening)],
    },
    scenes,
  );
  return { chronology: placed, eventId, placementHint };
}

/**
 * The moment a scene opens, in a chronology that has it. Undefined when
 * neither what it shows nor a placement of its own says when that is: its
 * place in the telling is no answer, since a scene can be a flashback.
 */
export function sceneMoment(
  source: StoryView,
  order: Chronology,
  sceneId: string,
): { chronology: Chronology; eventId: EventId } | undefined {
  const story = storyWithBeatLinks(source);
  const index = story.scenes.findIndex((s) => s.id === sceneId);
  const scene = story.scenes[index];
  if (!scene) return undefined;
  const shows = openingEvents(story, scene);
  const saved = order.timeline.placements.find(
    (p) => p.scene === (scene.documentId ?? scene.id),
  );
  if (!saved?.constraints.length && firstOf(order, shows) === undefined)
    return undefined;
  const { chronology, eventId } = anchor(order, scene, index, shows);
  return { chronology, eventId };
}

/** The story as it reads beside one scene: what holds, and what may be named. */
export function sceneWorldContext(
  source: StoryView,
  order: Chronology,
  sceneId: string,
) {
  const story = storyWithBeatLinks(source);
  const index = story.scenes.findIndex((s) => s.id === sceneId);
  const scene = story.scenes[index];
  if (!scene) throw new Error(`Unknown scene ${sceneId}`);
  const shows = openingEvents(story, scene);
  const at = anchor(order, scene, index, shows);
  return contextOf(story, scene, index, at, toldBefore(story, index), shows);
}

/**
 * `sceneWorldContext` as one beat of the scene opens. An earlier beat never
 * sees what a later one discloses: the reader has been told what the scenes
 * before and the beats ahead of this one told, and `scene` holds this beat's
 * links with those of the scene that no other beat has taken (`beatView`).
 * State is read at the event the beat shows, else at the last one a beat
 * ahead of it shows, else as the scene opens. Undefined for a scene whose
 * beats link nothing, which reads as `sceneWorldContext` has it.
 */
export function beatWorldContext(
  source: StoryView,
  order: Chronology,
  sceneId: string,
  beatId: string,
): SceneWorldContext | undefined {
  const story = storyWithBeatLinks(source);
  const own = storyWithOwnLinks(source);
  const index = own.scenes.findIndex((s) => s.id === sceneId);
  const scene = own.scenes[index];
  if (!scene) throw new Error(`Unknown scene ${sceneId}`);
  if (story.scenes[index] === scene) return undefined;
  const stored = orderedBeats(own, scene);
  const known = stored.findIndex(({ id }) => id === beatId);
  // One not stored yet could be anywhere, so it is told what the first is.
  const beat: Beat = stored[known] ?? {
    id: beatId,
    sceneId,
    name: "",
    summary: "",
    purpose: "",
  };
  const beats = known === -1 ? [beat, ...stored] : stored;
  const at = Math.max(known, 0);
  const view = beatView(own, scene, beats, beat, at);
  const shown = [
    beat.depicts ?? [],
    ...beats
      .slice(0, at)
      .reverse()
      .flatMap((b) => (b.flashback ? [] : [b.depicts ?? []])),
  ].find((events) => events.length > 0);
  const first = shown && firstOf(order, shown);
  return contextOf(
    story,
    view,
    index,
    first === undefined
      ? anchor(order, scene, index, shown ?? openingEvents(own, scene))
      : { chronology: order, eventId: first, placementHint: null },
    toldBeforeBeat(story, sceneId, beatId),
    shown ?? view.depicts,
    beatId,
  );
}

/** What one record gives away when the reader is told it. */
type Discloses = (refs: readonly Ref[]) => ReadonlySet<string>;

/**
 * The scene as one of its beats sees it: the beat's own links, and the links
 * of the scene itself that no beat has taken for its own. One that a beat
 * from here on holds back, or a later beat reveals, is left out unless this
 * beat or one ahead of it tells it.
 */
function beatView(
  story: StoryView,
  scene: SceneView,
  beats: readonly Beat[],
  beat: Beat,
  at: number,
): SceneView {
  const others = beats.filter((_, i) => i !== at);
  const told = beats.slice(0, at + 1);
  const disclosure = disclosureOf(story);
  const kept = disclosure(
    [
      ...beats.slice(at).flatMap((b) => b.withholds ?? []),
      ...beats.slice(at + 1).flatMap((b) => b.reveals ?? []),
    ].filter((ref) => !told.some((b) => beatTells(b, ref))),
  );
  const safe = (ref: Ref) =>
    ![...disclosure([ref])].some((key) => kept.has(key));
  const links = (how: BeatLinkKind) => {
    const taken = new Set(
      others.flatMap((b) => (b[how] ?? []).map((ref) => refKey(ref))),
    );
    const mine = beat[how] ?? [];
    return [
      ...mine,
      ...(scene[how] ?? []).filter(
        (ref) =>
          !taken.has(refKey(ref)) &&
          !mine.some((r) => sameRef(r, ref)) &&
          (how === "withholds"
            ? !told.some((b) => beatTells(b, ref))
            : safe(ref)),
      ),
    ];
  };
  const ids = (how: "depicts" | "pressures", kind: "event" | "drive") => {
    const taken = new Set(others.flatMap((b) => b[how] ?? []));
    const mine = beat[how] ?? [];
    return [
      ...mine,
      ...scene[how].filter(
        (id) => !taken.has(id) && !mine.includes(id) && safe({ kind, id }),
      ),
    ];
  };
  return withReliesOn(
    {
      ...scene,
      depicts: ids("depicts", "event"),
      pressures: ids("pressures", "drive"),
      actors: scene.actors.filter((id) => safe({ kind: "actor", id })),
      reveals: links("reveals"),
      implies: links("implies"),
      withholds: links("withholds"),
      plants: links("plants"),
      paysOff: links("paysOff"),
    },
    links("reliesOn"),
  );
}

/** Where each story-wide arc stands as the scene at `index` opens. */
function storyEtudesAt(story: StoryView, index: number): Arc[] {
  return story.etudes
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
}

function contextOf(
  story: StoryView,
  scene: SceneView,
  index: number,
  { chronology, eventId, placementHint }: ReturnType<typeof anchor>,
  reader: ReturnType<typeof toldBefore>,
  /** The events shown here, which the state has to last through. */
  shows: readonly EventId[],
  beat?: string,
) {
  const storyEtudes = storyEtudesAt(story, index);
  const world = snapshot(story, chronology, eventId, shows);
  const visibility = sceneVisibility(story, scene, reader);
  return {
    ...world,
    /** The scene with the links this context is of. */
    scene,
    shows,
    /** The beat it is of, when it isn't of the whole scene. */
    beat,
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

/** What holds as one scene opens, without what may be named in it. */
export interface SceneOpening {
  /** The scene with its beats' links among its own. */
  readonly scene: SceneView;
  /** The event the scene is in the chronology of `worldStates`. */
  readonly eventId: EventId;
  readonly shows: readonly EventId[];
  /** Whether anything says when it is. If not, all that changes is uncertain. */
  readonly placed: boolean;
  readonly storyEtudes: readonly Arc[];
}

/**
 * The state at every event and scene, for whoever reads them all. Each says
 * what `worldStateAt` and `sceneWorldContext` would, but the scenes share one
 * chronology: `sceneWorldContext` compiles one for each.
 */
export function worldStates(source: StoryView) {
  const story = storyWithBeatLinks(source);
  const { timeline } = story;
  const plain = compileChronology(timeline, []);
  const openings = story.scenes.map((scene, index): SceneOpening => {
    const documentId = scene.documentId ?? scene.id;
    const shows = openingEvents(story, scene);
    return {
      scene,
      eventId: sceneEventId(documentId),
      shows,
      placed:
        (timeline.placements.find((p) => p.scene === documentId)?.constraints
          .length ?? 0) > 0 || firstOf(plain, shows) !== undefined,
      storyEtudes: storyEtudesAt(story, index),
    };
  });
  // Every scene has a placement here, so none falls in line behind another.
  const chronology = compileChronology(
    {
      ...timeline,
      placements: [
        ...timeline.placements,
        ...openings.flatMap(({ scene, shows }) => {
          const documentId = scene.documentId ?? scene.id;
          return timeline.placements.some((p) => p.scene === documentId)
            ? []
            : [placedAt(documentId, firstOf(plain, shows))];
        }),
      ],
    },
    story.scenes.map(sceneRef),
  );
  return {
    story,
    chronology,
    openings,
    at: (event: EventId, through: readonly EventId[] = []) =>
      snapshot(story, chronology, event, through),
  };
}

/** The record a ref stands for, once an alias is followed. */
export const keyIn = (story: StoryView) => (ref: Ref) =>
  formatRef(
    story.aliases.length &&
      (ref.kind === "actor" || ref.kind === "entity" || ref.kind === "object")
      ? resolveRef(story, ref)
      : ref,
  );

/** What telling the reader of one record tells them of besides. A revelation
 * discloses the content of knowledge, including nested knowledge, and either
 * half of a settled question discloses the other. */
function disclosedBy(story: StoryView): ReadonlyMap<string, string> {
  const keyOf = keyIn(story);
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
  return discloses;
}

export function disclosureOf(story: StoryView): Discloses {
  const discloses = disclosedBy(story);
  return (refs) => {
    // Set iteration visits each newly added key once, even in a cycle.
    const keys = new Set(refs.map(keyIn(story)));
    for (const key of keys) {
      const next = discloses.get(key);
      if (next !== undefined) keys.add(next);
    }
    return keys;
  };
}

/** Telling order decides what may be named. Only the evidence renderer
 * needs to know which of those records hold at the scene's opening. */
function sceneVisibility(
  story: StoryView,
  scene: SceneView,
  reader: ReturnType<typeof toldBefore>,
) {
  const keyOf = keyIn(story);
  const discloses = disclosedBy(story);
  const disclosure = disclosureOf(story);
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
  const concealed = new Set(
    disclosure(story.scenes.flatMap((s) => [...s.reveals, ...s.withholds])),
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
