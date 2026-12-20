import type { StoryCommand } from "./commands";
import type { AuthoredTimes } from "./metadata";
import { type Story, serializeStory } from "./story";

/** A command supplies time. Readers, seeds, migration and saveStory never do. */
export function stampAuthoredChange(
  before: Story,
  after: Story,
  commands: readonly StoryCommand[],
  now: number,
): Story {
  if (serializeStory(before) === serializeStory(after)) return before;
  const stamp = <T extends AuthoredTimes>(old: T | undefined, next: T): T => ({
    ...next,
    ...(old === undefined ? { createdAt: now } : {}),
    updatedAt: now,
  });
  const same = (a: object, b: object) => {
    const sorted = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(sorted);
      if (value !== null && typeof value === "object")
        return Object.fromEntries(
          Object.entries(value)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([k, v]) => [k, sorted(v)]),
        );
      return value;
    };
    return JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
  };
  const records = <T extends AuthoredTimes & { id: string }>(
    old: T[],
    next: T[],
    move: string,
  ): T[] => {
    const byId = new Map(old.map((r) => [r.id, r]));
    return next.map((record) => {
      const previous = byId.get(record.id);
      const position = (story: Story) =>
        story.scenes.findIndex((scene) =>
          move === "moveBook"
            ? scene.bookId === record.id
            : move === "moveChapter"
              ? scene.chapterId === record.id
              : move === "moveScene" && scene.id === record.id,
        );
      const moved =
        commands.some(
          (command) =>
            command.type === move &&
            "id" in command &&
            command.id === record.id,
        ) && position(before) !== position(after);
      return previous !== undefined && same(previous, record) && !moved
        ? record
        : stamp(previous, record);
    });
  };
  return {
    ...stamp(before, after),
    books: records(before.books, after.books, "moveBook"),
    chapters: records(before.chapters, after.chapters, "moveChapter"),
    scenes: records(before.scenes, after.scenes, "moveScene"),
    folders: records(before.folders, after.folders, "moveFolder"),
    actors: records(before.actors, after.actors, ""),
    objects: records(before.objects, after.objects, ""),
    entities: records(before.entities, after.entities, ""),
  };
}
