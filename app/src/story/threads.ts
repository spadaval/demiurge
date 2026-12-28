/**
 * What a story has left hanging as a scene ends: things the next scene could
 * pick up. They are material for ideas, never a list of faults, so nothing
 * here says that anything is wrong or late.
 */
import { drivesAt } from "./learning";
import { formatRef } from "./refs";
import { storyWithBeatLinks } from "./scene-links";
import { questionState, type Ref, type StoryView } from "./story";
import { refLabel } from "./touches";

/** Of each kind, the newest few: a long list would crowd out the story. */
const OF_EACH = 4;

/** What the scenes up to `scene` planted and none has paid off, oldest first,
 * each with the last scene that planted it. */
export function unusedSetUps(
  story: StoryView,
  scene: number,
): { ref: Ref; title: string; scene: string }[] {
  const told = storyWithBeatLinks(story).scenes.slice(0, scene + 1);
  const paid = new Set(told.flatMap((s) => s.paysOff.map(formatRef)));
  const planted = new Map<string, { ref: Ref; title: string; scene: string }>();
  for (const { id, plants, title } of told)
    for (const ref of plants)
      if (!paid.has(formatRef(ref)))
        planted.set(formatRef(ref), { ref, title, scene: id });
  return [...planted.values()];
}

/** The threads left open after the scene at `scene` in telling order. */
export function looseThreads(story: StoryView, scene: number): string[] {
  story = storyWithBeatLinks(story);
  const told = story.scenes.slice(0, scene + 1);
  const placeOf = (id: string | undefined) =>
    id === undefined ? -1 : told.findIndex((s) => s.id === id);

  const waiting = story.readerQuestions
    .filter((q) => placeOf(q.opensAt) >= 0 && placeOf(q.answeredAt) < 0)
    .sort((a, b) => placeOf(a.opensAt) - placeOf(b.opensAt))
    .map((q) => `The reader is waiting to learn: ${q.question.trim()}`);

  const setUp = unusedSetUps(story, scene).map(
    ({ ref, title }) =>
      `Set up${title.trim() ? ` in “${title.trim()}”` : ""} and not used yet: ${refLabel(story, ref)}`,
  );

  const undecided = story.openQuestions
    .filter((q) => questionState(story, q).state === "undecided")
    .map((q) =>
      q.conflict
        ? `Two things told so far don’t agree: ${q.question.trim()}`
        : `The author hasn’t decided: ${q.question.trim()}`,
    );

  const wants = drivesAt(story, scene + 1).flatMap(
    ({ actorId, want, stakes }) => {
      const actor = story.actors.find((a) => a.id === actorId);
      if (!actor || !want.trim()) return [];
      return [
        `${actor.name} wants: ${want.trim()}${stakes.trim() ? ` (at stake: ${stakes.trim()})` : ""}`,
      ];
    },
  );

  return [waiting, setUp, undecided, wants].flatMap((kind) =>
    kind.slice(-OF_EACH),
  );
}
