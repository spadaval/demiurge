/**
 * The open world, for the parts of the trial scripts that run in the page:
 * its storage, through the app's own code, and a story to fill it with.
 */
import type { BeatsData } from "../src/app/passages-model";
import { openIndexedDbStorage } from "../src/storage/indexeddb";
import type { StorageAdapter, StoredDocument } from "../src/storage/types";
import {
  beatsAnnotationId,
  PASSAGE_BEATS_KIND,
} from "../src/story/beats-migration";
import documentsFile from "../src/story/fixtures/lighthouse.documents.json";
import storyFile from "../src/story/fixtures/lighthouse.story.json";
import { saveStory } from "../src/story/store";
import { parseStory } from "../src/story/story";

const documents: StoredDocument[] = documentsFile;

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

/** Fills the world with the lighthouse story and its scenes. */
export const seed = () =>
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

/** Gives a scene's document beats, each with the paragraphs that tell it. */
export const seedBeats = (
  documentId: string,
  beats: readonly {
    readonly id: string;
    readonly name: string;
    readonly blocks?: readonly string[];
  }[],
) =>
  withStorage(async (storage) => {
    const data: BeatsData = {
      version: 1,
      beats: beats.map(({ id, name }) => ({
        id,
        name,
        summary: "",
        purpose: "",
        learns: "",
        holdsBack: "",
        createdAt: 1000,
        updatedAt: 1000,
      })),
      anchors: Object.fromEntries(
        beats.flatMap(({ id, blocks = [] }) =>
          blocks.map((block) => [block, id]),
        ),
      ),
    };
    const record = {
      id: beatsAnnotationId(documentId),
      documentId,
      kind: PASSAGE_BEATS_KIND,
      data: { ...data, beats: data.beats.map((beat) => ({ ...beat })) },
      updatedAt: 1000,
    };
    (await storage.annotations.save(record))._unsafeUnwrap();
    return true;
  });
