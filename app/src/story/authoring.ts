import {
  type AuthoredTimes,
  CRAFT_FIELDS,
  type CraftMetadata,
} from "./metadata";
import { BEAT_KEY, type Story, sameStoryRecord, serializeStory } from "./story";

/** A command supplies time. Readers, seeds, migration and saveStory never do. */
export function stampAuthoredChange(
  before: Story,
  after: Story,
  now: number,
): Story {
  if (serializeStory(before) === serializeStory(after)) return before;
  const stamp = <T extends AuthoredTimes>(old: T | undefined, next: T): T => ({
    ...next,
    ...(old === undefined ? { createdAt: now } : {}),
    updatedAt: now,
  });
  const records = <T extends AuthoredTimes & { id: string }>(
    old: T[],
    next: T[],
    key: (record: T) => string = ({ id }) => id,
  ): T[] => {
    const byId = new Map(old.map((r) => [key(r), r]));
    return next.map((record) => {
      const previous = byId.get(key(record));
      return previous !== undefined && sameStoryRecord(previous, record)
        ? record
        : stamp(previous, record);
    });
  };
  // A timestamp-only write would race a real offline edit of this record.
  // The premise, world defaults and each child sync independently.
  const changed = (Object.keys(CRAFT_FIELDS) as (keyof CraftMetadata)[]).some(
    (key) => before[key] !== after[key],
  );
  return {
    ...(changed ? stamp(before, after) : after),
    books: records(before.books, after.books),
    chapters: records(before.chapters, after.chapters),
    scenes: records(before.scenes, after.scenes),
    beats: records(before.beats, after.beats, (beat) =>
      JSON.stringify(BEAT_KEY(beat)),
    ),
    rules: records(before.rules, after.rules),
    folders: records(before.folders, after.folders),
    actors: records(before.actors, after.actors),
    objects: records(before.objects, after.objects),
    entities: records(before.entities, after.entities),
  };
}
