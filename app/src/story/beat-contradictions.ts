/**
 * Where the order of a scene's beats works against what they link, and where
 * a scene or beat relies on something nothing has established yet. Beats that
 * link nothing are never looked at, and neither is a scene with no `reliesOn`.
 *
 * One pass in telling order keeps what the reader has been told so far, so
 * the cost grows with the links and not with the pairs of them. Story time is
 * only asked for a link that the telling doesn't settle.
 */
import type { Chronology, PointOrder } from "../time/chronology";
import { type ValueChange, valueAt } from "../time/holds";
import type { EventId } from "../time/timeline";
import type { Contradiction } from "./contradictions";
import { formatRef } from "./refs";
import {
  isTyped,
  openingEvents,
  orderedBeats,
  storyWithOwnLinks,
  TELLS,
} from "./scene-links";
import {
  type Beat,
  type BeatLinkKind,
  type Ref,
  SCENE_LINK_WORDS,
  type SceneView,
  type StoryView,
} from "./story";
import { refLabel } from "./touches";
import { disclosureOf, firstOf, keyIn } from "./world-state";

type Links = {
  readonly depicts?: readonly EventId[];
  readonly pressures?: readonly string[];
} & { readonly [K in BeatLinkKind]?: readonly Ref[] };

export function beatContradictions(
  source: StoryView,
  chronology: Chronology,
): Contradiction[] {
  const story = storyWithOwnLinks(source);
  if (
    !story.beats.some(isTyped) &&
    !story.scenes.some((scene) => scene.reliesOn?.length)
  )
    return [];
  const found: Contradiction[] = [];
  const label = (ref: Ref) => `"${refLabel(story, ref)}"`;
  const event = (id: string): Ref => ({ kind: "event", id });
  const keyOf = keyIn(story);
  const tells = tellsIn(story);
  const before = strictOrder(chronology);
  const holds = holdsIn(story, chronology);

  /** Everything the scenes so far have put before the reader. */
  const told = new Set<string>();
  for (const scene of story.scenes) {
    const at: Ref = { kind: "scene", id: scene.id };
    const beats = orderedBeats(story, scene);
    const seen = new Set(
      [
        ...scene.actors.map((id): Ref => ({ kind: "actor", id })),
        ...(scene.viewpoint === undefined
          ? []
          : [{ kind: "actor", id: scene.viewpoint } as const]),
      ].map(keyOf),
    );
    const opens = () => openingEvents(story, scene);
    for (const ref of scene.reliesOn ?? []) {
      const key = keyOf(ref);
      if (told.has(key) || seen.has(key) || holds(ref, scene, opens()))
        continue;
      found.push({
        source: "reliesOn",
        at,
        ref,
        message: `${label(at)} relies on ${label(ref)}, which nothing before it tells and which isn't known to hold as it opens.`,
      });
    }

    const own = tells(scene);
    const each = beats.map(tells);
    /** What the beats so far have told. */
    const here = new Set<string>();
    for (const [i, beat] of beats.entries()) {
      const its: Ref = { kind: "beat", sceneId: scene.id, id: beat.id };
      const early = tooEarly(beats, i, before);
      if (early)
        found.push({
          source: "beat",
          kind: "out_of_order",
          beat: its,
          other: { kind: "beat", sceneId: scene.id, id: early.beat.id },
          ref: event(early.event),
          message: `In ${label(at)}, the beat ${label(its)} shows ${label(event(early.event))}, which happens before ${label(event(early.shown))}, shown earlier in the scene. It isn't marked as a flashback.`,
        });
      const known = (key: string) => told.has(key) || here.has(key);
      for (const how of ["paysOff", "reliesOn"] as const)
        for (const ref of beat[how] ?? []) {
          const key = keyOf(ref);
          if (known(key) || setsUp(beat, key, keyOf)) continue;
          const later = beats.slice(i + 1).find((b) => setsUp(b, key, keyOf));
          // What the beat tells itself is in time for what it relies on.
          if (how === "reliesOn" && each[i]?.has(key)) continue;
          // A later beat that tells it is late whatever holds in story time and
          // whoever is there: someone in the scene mostly knows a secret that it
          // reveals, and someone it introduces is in the scene's cast.
          if (later) {
            const other: Ref = {
              kind: "beat",
              sceneId: scene.id,
              id: later.id,
            };
            const plants = later.plants?.some((r) => keyOf(r) === key);
            found.push({
              source: "beat",
              kind: "set_up_late",
              beat: its,
              other,
              ref,
              message: `In ${label(at)}, the beat ${label(its)} ${how === "reliesOn" ? "relies on" : SCENE_LINK_WORDS[how]} ${label(ref)} before the beat ${label(other)} ${SCENE_LINK_WORDS[plants ? "plants" : "reveals"]} it.`,
            });
          } else if (
            how === "reliesOn" &&
            // What the scene lists for itself, no beat says when it tells.
            !own.has(key) &&
            !seen.has(key) &&
            !holds(ref, scene, momentOf(beats, i) ?? opens())
          ) {
            found.push({
              source: "reliesOn",
              at: its,
              ref,
              message: `In ${label(at)}, the beat ${label(its)} relies on ${label(ref)}, which nothing before it tells and which isn't known to hold by then.`,
            });
          }
        }
      for (const key of each[i] ?? []) here.add(key);
      here.add(keyOf(its));
    }
    for (const keys of [seen, here, own, [keyOf(at)]])
      for (const key of keys) told.add(key);
    for (const question of story.readerQuestions)
      if (question.opensAt === scene.id)
        told.add(formatRef({ kind: "readerQuestion", id: question.id }));
  }
  return found;
}

/** Whether the beat plants or reveals the record with this key. */
const setsUp = (beat: Beat, key: string, keyOf: (ref: Ref) => string) =>
  [...(beat.plants ?? []), ...(beat.reveals ?? [])].some(
    (ref) => keyOf(ref) === key,
  );

/** The event of the beat at `i` that is strictly before all that an earlier
 * beat shows. A flashback is told out of its place on purpose. */
function tooEarly(
  beats: readonly Beat[],
  i: number,
  before: (a: EventId, b: EventId) => boolean,
): { event: EventId; beat: Beat; shown: EventId } | undefined {
  const beat = beats[i];
  if (!beat?.depicts?.length || beat.flashback) return undefined;
  for (let j = i - 1; j >= 0; j--) {
    const earlier = beats[j];
    const shown = earlier?.depicts?.[0];
    if (!earlier?.depicts || shown === undefined || earlier.flashback) continue;
    const event = beat.depicts.find((id) =>
      earlier.depicts?.every((other) => before(id, other)),
    );
    if (event !== undefined) return { event, beat: earlier, shown };
  }
  return undefined;
}

/** The events that date a beat: its own, else those of the last beat ahead of it. */
function momentOf(beats: readonly Beat[], i: number) {
  const own = beats[i]?.depicts;
  if (own?.length) return own;
  return beats
    .slice(0, i)
    .reverse()
    .find((beat) => !beat.flashback && beat.depicts?.length)?.depicts;
}

/** Whether one event ends before another starts. Nearly every pair is settled
 * without a walk of the order graph (`notBefore`). */
const strictOrder =
  (chronology: Chronology) =>
  (a: EventId, b: EventId): boolean => {
    const end = chronology.point(a, "end");
    const start = chronology.point(b, "start");
    return (
      end !== undefined &&
      start !== undefined &&
      !chronology.notBefore(end, start) &&
      chronology.comparePoints(end, start) === "before"
    );
  };

/** The keys of all that these links tell the reader of: each record, what it
 * discloses, the event an account is of, and who and what an event has in it. */
function tellsIn(story: StoryView) {
  const disclosure = disclosureOf(story);
  const events = new Map(story.versions.map((v) => [v.id, v.event]));
  const takingPart = new Map<EventId, Ref[]>();
  for (const { event, who } of story.participants)
    takingPart.set(event, [...(takingPart.get(event) ?? []), who]);
  return (links: Links): Set<string> => {
    const refs: Ref[] = [
      ...(links.depicts ?? []).flatMap((id): Ref[] => [
        { kind: "event", id },
        ...(takingPart.get(id) ?? []),
      ]),
      ...(links.pressures ?? []).map((id): Ref => ({ kind: "drive", id })),
      ...TELLS.flatMap((how) => links[how] ?? []),
    ];
    const about = refs.flatMap((ref): Ref[] => {
      if (ref.kind === "candidate")
        return [{ kind: "openQuestion", id: ref.questionId }];
      const event = ref.kind === "version" ? events.get(ref.id) : undefined;
      return event === undefined ? [] : [{ kind: "event", id: event }];
    });
    return new Set(disclosure([...refs, ...about]));
  };
}

const AT_OR_AFTER: readonly PointOrder[] = ["after", "same_or_after", "same"];

/** Whether story time alone establishes a record as a scene or beat opens at
 * the first of `shows`: it has happened, it is so by then, or someone there
 * knows it. A plain fact has no time, so only the telling establishes it. */
function holdsIn(story: StoryView, chronology: Chronology) {
  const keyOf = keyIn(story);
  return (ref: Ref, scene: SceneView, shows: readonly EventId[]): boolean => {
    const opens = firstOf(chronology, shows) ?? "";
    const at = <T>(base: T | null, changes: readonly ValueChange<T>[]) =>
      valueAt(chronology, opens, base, changes).status === "holds";
    const span = (starts: readonly EventId[], ends: readonly EventId[]) =>
      at<true>(starts.length ? null : true, [
        ...starts.map((event) => ({ event, value: true as const })),
        ...ends.map((event) => ({ event, value: null })),
      ]);
    const lasts = ({ since, until }: { since?: EventId; until?: EventId }) =>
      span(
        since === undefined ? [] : [since],
        until === undefined ? [] : [until],
      );
    const over = (id: EventId | undefined) => {
      const start = chronology.point(opens, "start");
      const end = id === undefined ? undefined : chronology.point(id, "end");
      return (
        start !== undefined &&
        end !== undefined &&
        AT_OR_AFTER.includes(chronology.comparePoints(start, end))
      );
    };
    const key = keyOf(ref);
    const itself = () => {
      switch (ref.kind) {
        case "event":
          return over(ref.id);
        case "version":
          return over(story.versions.find((v) => v.id === ref.id)?.event);
        case "knowledge": {
          const known = story.knowledge.find((k) => k.id === ref.id);
          return known !== undefined && lasts(known);
        }
        case "drive": {
          const drive = story.drives.find((d) => d.id === ref.id);
          return (
            drive !== undefined &&
            !drive.turns.some((turn) => turn.at === undefined) &&
            span(
              drive.origins,
              drive.turns.flatMap((turn) => turn.at ?? []),
            )
          );
        }
        case "count": {
          const count = story.counts.find((c) => c.id === ref.id);
          return at(
            null,
            (count?.values ?? []).map((v) => ({ event: v.at, value: v.value })),
          );
        }
        case "actor":
        case "object":
        case "entity": {
          const states = story.entityStates.filter(
            (state) => keyOf(state.subject) === key,
          );
          return states.some(
            (state) => state.event === undefined || over(state.event),
          );
        }
        default:
          return false;
      }
    };
    const there = new Set([...scene.actors, scene.viewpoint]);
    return (
      itself() ||
      story.knowledge.some(
        (k) => there.has(k.actor) && keyOf(k.what) === key && lasts(k),
      )
    );
  };
}
