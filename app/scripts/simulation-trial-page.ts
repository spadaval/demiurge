/** The part of `simulation-trial.ts` that runs in the page. */

import { loadStory } from "../src/story/store";
import { beatsOfScene } from "../src/story/story";
import { withStorage } from "./trial-world";

const trial = {
  /** What the story says, and how much is stored about it. */
  world: () =>
    withStorage(async (storage) => {
      const story = (await loadStory(storage))._unsafeUnwrap();
      return {
        scenes: story.scenes.map(({ id, title, documentId }) => ({
          title,
          documentId,
          beats: beatsOfScene(story, id).map(({ name }) => name),
        })),
        facts: story.facts.map(({ text }) => text),
        events: story.timeline.events.map(({ label }) => label),
        requests: (await storage.requests.list())._unsafeUnwrap().length,
      };
    }),
};

export type Trial = typeof trial;
Object.assign(globalThis, { trial });
