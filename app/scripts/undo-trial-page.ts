/**
 * The part of `undo-trial.ts` that runs in the page: it fills the open world
 * and writes prose as an agent's run would, through the app's own storage
 * code, so the change log is a real one.
 */
import { runOrigin } from "../src/agent/runner";
import { openIndexedDbStorage } from "../src/storage/indexeddb";
import { recordedAs } from "../src/storage/origin";
import type { StorageAdapter, StoredDocument } from "../src/storage/types";
import documentsFile from "../src/story/fixtures/lighthouse.documents.json";
import storyFile from "../src/story/fixtures/lighthouse.story.json";
import { loadStory, saveStory } from "../src/story/store";
import { parseStory } from "../src/story/story";
import { listTopics } from "../src/talk/records";

const documents: StoredDocument[] = documentsFile;
const SCENE = "doc-arrival";

async function withStorage<T>(work: (storage: StorageAdapter) => Promise<T>) {
  const world = new URLSearchParams(location.search).get("world");
  const storage = (
    await openIndexedDbStorage({ name: `worldcrafter-${world}`, create: false })
  )._unsafeUnwrap();
  try {
    return await work(storage);
  } finally {
    storage.close();
  }
}

const trial = {
  seed: () =>
    withStorage(async (storage) => {
      const story = parseStory(JSON.stringify(storyFile))._unsafeUnwrap();
      (await saveStory(storage, story, 1000))._unsafeUnwrap();
      (
        await storage.batch(
          documents.map((record) => ({ kind: "saveDocument", record })),
        )
      )._unsafeUnwrap();
      return true;
    }),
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
