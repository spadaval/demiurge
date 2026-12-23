/**
 * The world a browser trial fills and reads, from inside the page: through the
 * app's own storage code, so its change log is a real one.
 */
import { openIndexedDbStorage } from "../src/storage/indexeddb";
import type { StorageAdapter, StoredDocument } from "../src/storage/types";
import documentsFile from "../src/story/fixtures/lighthouse.documents.json";
import storyFile from "../src/story/fixtures/lighthouse.story.json";
import { saveStory } from "../src/story/store";
import { parseStory } from "../src/story/story";

const documents: StoredDocument[] = documentsFile;

/** Runs `work` over the storage of the world the page has open. */
export async function withStorage<T>(
  work: (storage: StorageAdapter) => Promise<T>,
) {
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

export const seedLighthouse = () =>
  withStorage(async (storage) => {
    const story = parseStory(JSON.stringify(storyFile))._unsafeUnwrap();
    (await saveStory(storage, story, 1000))._unsafeUnwrap();
    (
      await storage.batch(
        documents.map((record) => ({ kind: "saveDocument", record })),
      )
    )._unsafeUnwrap();
    return true;
  });
