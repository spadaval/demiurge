/**
 * What a scene links once its beats are counted. A beat's typed links say
 * which step of the scene shows, reveals or withholds a thing; to every other
 * scene, the scene did it. These projections are for reading. Editing and
 * showing the record itself use the lists as they are stored, which the types
 * hold to: what this gives is a `StoryView` of `SceneView`s, and neither will
 * do where a `Story` or a `Scene` is asked for.
 *
 * A story whose beats link nothing gets its own scenes back, the same
 * objects, so nothing that reads them changes for it.
 */
import type { EventId } from "../time/timeline";
import { refKey } from "./refs";
import {
  BEAT_LINK_KINDS,
  type Beat,
  type Ref,
  type Scene,
  type SceneView,
  type Story,
  type StoryView,
  sameRef,
  withReliesOn,
} from "./story";
import { activeStory, projectionOf } from "./trash";

type WithBeats = Pick<Story, "beats">;
type OrderedScene = Pick<Scene, "id" | "beats">;

/** Beats by scene, in ID order, worked out once for each list of beats. */
const byScene = new WeakMap<readonly Beat[], Map<string, Beat[]>>();

function beatsByScene(beats: readonly Beat[]): Map<string, Beat[]> {
  const known = byScene.get(beats);
  if (known !== undefined) return known;
  const found = new Map<string, Beat[]>();
  for (const beat of beats) {
    const own = found.get(beat.sceneId);
    if (own === undefined) found.set(beat.sceneId, [beat]);
    else own.push(beat);
  }
  for (const own of found.values())
    own.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  byScene.set(beats, found);
  return found;
}

/** `beatsOfScene`, without a walk over every beat of the story each time. */
export function orderedBeats(story: WithBeats, scene: OrderedScene): Beat[] {
  if (story.beats.length === 0) return [];
  const own = beatsByScene(story.beats).get(scene.id);
  if (own === undefined) return [];
  const byId = new Map(own.map((beat) => [beat.id, beat]));
  const ids = new Set([...(scene.beats ?? []), ...byId.keys()]);
  return [...ids].flatMap((id) => byId.get(id) ?? []);
}

/** Whether the beat links any record. Its words alone never count. */
export const isTyped = (beat: Beat): boolean =>
  Boolean(beat.depicts?.length || beat.pressures?.length) ||
  BEAT_LINK_KINDS.some((how) => Boolean(beat[how]?.length));

const mergeIds = (own: readonly string[], more: (string[] | undefined)[]) => [
  ...new Set([...own, ...more.flatMap((ids) => ids ?? [])]),
];

function mergeRefs(
  own: readonly Ref[],
  more: readonly (readonly Ref[] | undefined)[],
): Ref[] {
  const seen = new Map(own.map((ref) => [refKey(ref), ref]));
  for (const refs of more)
    for (const ref of refs ?? [])
      if (!seen.has(refKey(ref))) seen.set(refKey(ref), ref);
  return [...seen.values()];
}

/** The lists by which a scene or beat puts a record before the reader. */
export const TELLS = ["reveals", "implies", "plants", "paysOff"] as const;

/** Whether one beat of the scene plants `ref` and a later one pays it off. */
export function paidWithin(
  story: WithBeats,
  scene: SceneView,
  ref: Ref,
): boolean {
  const beats = orderedBeats(story, scene);
  const at = (how: "plants" | "paysOff") =>
    beats.map((beat) => Boolean(beat[how]?.some((r) => sameRef(r, ref))));
  const planted = at("plants").indexOf(true);
  return planted !== -1 && at("paysOff").lastIndexOf(true) > planted;
}

/** Whether the beat puts `ref` before the reader. */
export const beatTells = (beat: Beat, ref: Ref): boolean =>
  (ref.kind === "event" && Boolean(beat.depicts?.includes(ref.id))) ||
  TELLS.some((how) => beat[how]?.some((r) => sameRef(r, ref)));

/**
 * The scene with its beats' links added to its own, each record once: its own
 * first, then its beats' in order. What a beat relies on that an earlier beat
 * of the scene told is not something the scene relies on from before it.
 */
export function effectiveSceneLinks(
  story: WithBeats,
  scene: SceneView,
): SceneView {
  const beats = orderedBeats(story, scene);
  if (!beats.some(isTyped)) return scene;
  const refs = (how: (typeof BEAT_LINK_KINDS)[number]) =>
    beats.map((beat) => beat[how]);
  return withReliesOn(
    {
      ...scene,
      depicts: mergeIds(
        scene.depicts,
        beats.map((b) => b.depicts),
      ),
      pressures: mergeIds(
        scene.pressures,
        beats.map((b) => b.pressures),
      ),
      reveals: mergeRefs(scene.reveals, refs("reveals")),
      implies: mergeRefs(scene.implies, refs("implies")),
      withholds: mergeRefs(scene.withholds, refs("withholds")),
      plants: mergeRefs(scene.plants, refs("plants")),
      paysOff: mergeRefs(scene.paysOff, refs("paysOff")),
    },
    mergeRefs(
      scene.reliesOn ?? [],
      beats.map((beat, i) =>
        beat.reliesOn?.filter(
          (ref) => !beats.slice(0, i).some((b) => beatTells(b, ref)),
        ),
      ),
    ),
  );
}

const withLinks = new WeakMap<StoryView, StoryView>();
const withoutLinks = new WeakMap<StoryView, Story>();

/**
 * The active story with `effectiveSceneLinks` applied to every scene, for
 * reading only (`activeStory`). It is the active story itself when no beat
 * links anything, and is worked out once for each story.
 */
export function storyWithBeatLinks(source: StoryView): StoryView {
  const story = activeStory(source);
  const known = withLinks.get(story);
  if (known !== undefined) return known;
  let next = story;
  if (story.beats.some(isTyped)) {
    next = projectionOf(story, {
      ...story,
      scenes: story.scenes.map((scene) => effectiveSceneLinks(story, scene)),
    });
    withLinks.set(next, next);
    withoutLinks.set(next, storyWithOwnLinks(story));
  }
  withLinks.set(story, next);
  return next;
}

/** The active story with each scene's own links alone, as they are stored. */
export function storyWithOwnLinks(source: StoryView): Story {
  const story = activeStory(source);
  // No other projection changes a scene's links, so any other is a `Story`.
  return withoutLinks.get(story) ?? (story as Story);
}

/**
 * The events that say when a scene opens: those it shows, without the ones
 * that only a flashback beat shows, unless it shows nothing else. `scene` may
 * be the stored scene or the projected one.
 */
export function openingEvents(
  story: WithBeats,
  scene: SceneView,
): readonly EventId[] {
  const beats = orderedBeats(story, scene);
  const back = beats.filter((beat) => beat.flashback && beat.depicts?.length);
  if (back.length === 0) return effectiveSceneLinks(story, scene).depicts;
  const all = effectiveSceneLinks(story, scene).depicts;
  const now = all.filter(
    (id) =>
      !back.some((beat) => beat.depicts?.includes(id)) ||
      beats.some((beat) => !beat.flashback && beat.depicts?.includes(id)),
  );
  return now.length > 0 ? now : all;
}
