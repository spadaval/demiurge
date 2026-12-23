/**
 * The numbers scenes and chapters go by, everywhere a writer sees them:
 * "4.2" is the second scene of a book's fourth chapter, and a scene in no
 * chapter is counted apart, as "3". Agents are told telling order instead
 * (queries.ts), which is what their tools take.
 */
import { containerProblem, siblingsInOrder } from "./containers";
import type { Story } from "./story";
import { activeStory } from "./trash";

export interface StoryNumbers {
  readonly scenes: ReadonlyMap<string, string>;
  readonly chapters: ReadonlyMap<string, string>;
}

const known = new WeakMap<Story, StoryNumbers>();

export function storyNumbers(whole: Story): StoryNumbers {
  const already = known.get(whole);
  if (already) return already;
  const story = activeStory(whole);
  const scenes = new Map<string, string>();
  const chapters = new Map<string, string>();
  const numbers = { scenes, chapters };
  known.set(whole, numbers);
  // Memberships that disagree place nothing: the scenes are one plain list.
  if (containerProblem(story) !== undefined) {
    story.scenes.forEach(({ id }, i) => {
      scenes.set(id, String(i + 1));
    });
    return numbers;
  }
  const walk = (parent?: string) => {
    let loose = 0;
    let chapter = 0;
    for (const { kind, id } of siblingsInOrder(story, parent)) {
      if (kind === "scene") scenes.set(id, String(++loose));
      if (kind === "chapter") {
        chapters.set(id, String(++chapter));
        story.scenes
          .filter((s) => s.chapterId === id)
          .forEach((s, i) => {
            scenes.set(s.id, `${chapter}.${i + 1}`);
          });
      }
      if (kind === "book") {
        // What follows a book starts again, as the book itself did.
        loose = 0;
        chapter = 0;
        walk(id);
      }
    }
  };
  walk();
  return numbers;
}

/** A scene as a list or a link names it: "4.2 The Sealed Door". */
export const numberedScene = (
  story: Story,
  { id, title }: Story["scenes"][number],
): string =>
  [storyNumbers(story).scenes.get(id), title.trim() || "Untitled scene"]
    .filter(Boolean)
    .join(" ");
