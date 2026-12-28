/**
 * The part of `undo-trial.ts` that runs in the page: it fills the world and
 * reads what is stored, through the app's own storage code.
 */
import { addArticleDocument, loadStory } from "../src/story/store";
import { listTopics } from "../src/talk/records";
import { seed, seedBeats, withStorage } from "./trial-world";

const SCENE = "doc-arrival";

const p = (id: string, text: string) => ({
  type: "p",
  id,
  children: [{ text }],
});

const trial = {
  /** The lighthouse story, with beats, and prose in Mara's article too. */
  seed: async () => {
    await seed();
    await seedBeats(SCENE, [
      { id: "lands", name: "Mara lands.", blocks: ["b_arr1"] },
      { id: "waits", name: "Nobody has written this." },
      { id: "counts", name: "She counts the barrels.", blocks: ["b_arr2"] },
    ]);
    return withStorage(async (storage) => {
      (
        await addArticleDocument(
          storage,
          { kind: "actor", id: "mara" },
          {
            id: "doc-mara",
            title: "Mara",
            content: [
              p("m1", "She keeps the light."),
              p("m2", "She has kept it for nine years."),
            ],
            updatedAt: 1000,
          },
        )
      )._unsafeUnwrap();
      return true;
    });
  },
  /** What is stored: the scene's text, and what the turn's calls changed. */
  stored: () =>
    withStorage(async (storage) => {
      const scene = (await storage.documents.load(SCENE))._unsafeUnwrap();
      const story = (await loadStory(storage))._unsafeUnwrap();
      const [topic] = (await listTopics(storage))._unsafeUnwrap();
      return {
        scene: JSON.stringify(scene?.content),
        topic: topic?.id,
        mara: story.actors.find(({ id }) => id === "mara")?.name,
        title: story.scenes.find(({ id }) => id === "arrival")?.title,
      };
    }),
};

export type Trial = typeof trial;
Object.assign(globalThis, { trial });
