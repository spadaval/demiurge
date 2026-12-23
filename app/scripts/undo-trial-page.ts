/**
 * The part of `undo-trial.ts` that runs in the page: it fills the open world
 * and writes prose as an agent's run would, through the app's own storage
 * code, so the change log is a real one.
 */
import { runOrigin } from "../src/agent/runner";
import { recordedAs } from "../src/storage/origin";
import type { StoredDocument } from "../src/storage/types";
import { loadStory } from "../src/story/store";
import { listTopics } from "../src/talk/records";
import { seedLighthouse, withStorage } from "./trial-world";

const SCENE = "doc-arrival";

const trial = {
  seed: seedLighthouse,
  /** Rewrites the scene's first paragraph as part of the topic's first turn. */
  prose: (text: string) =>
    withStorage(async (storage) => {
      const [topic] = (await listTopics(storage))._unsafeUnwrap();
      const scene = (await storage.documents.load(SCENE))._unsafeUnwrap();
      if (!topic?.session || !scene) throw new Error("no turn or no scene");
      const content = (scene.content as object[]).map((block, i) =>
        i === 1 ? { ...block, children: [{ text }] } : block,
      );
      const agent = recordedAs(storage, runOrigin(topic.session, 1));
      (
        await agent.documents.save({
          ...scene,
          content: content as StoredDocument["content"],
          updatedAt: Date.now(),
        })
      )._unsafeUnwrap();
      return topic.id;
    }),
  /** What is stored: the scene's text, and what the turn's calls changed. */
  stored: () =>
    withStorage(async (storage) => {
      const scene = (await storage.documents.load(SCENE))._unsafeUnwrap();
      const story = (await loadStory(storage))._unsafeUnwrap();
      return {
        scene: JSON.stringify(scene?.content),
        mara: story.actors.find(({ id }) => id === "mara")?.name,
        title: story.scenes.find(({ id }) => id === "arrival")?.title,
      };
    }),
};

export type Trial = typeof trial;
Object.assign(globalThis, { trial });
