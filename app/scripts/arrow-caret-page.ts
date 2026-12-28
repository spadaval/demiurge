/**
 * The part of `arrow-caret.ts` that runs in the page: it writes the paragraphs
 * and reads what is stored, through the app's own storage code.
 */
import type { JsonValue } from "../src/storage/types";
import { SCRATCHPAD_ID, SCRATCHPAD_PURPOSE } from "../src/story/scratchpad-id";
import { addScratchpadDocument, loadScratchpad } from "../src/story/store";
import { seed, seedBeats, withStorage } from "./trial-world";

const SCENE = "doc-arrival";
const p = (id: string, ...children: JsonValue[]) => ({
  type: "p",
  id,
  children,
});
const content = [
  p("p1", { text: "Copper bells rang." }),
  p(
    "p2",
    { text: "Low " },
    { type: "a", url: "https://example.com", children: [{ text: "lamp" }] },
    { text: "" },
  ),
  p("p3", { text: "The tide turned." }),
];

const trial = {
  /** The story, with a Scratchpad, and beats above the scene's paragraphs. */
  seed: async () => {
    await seed();
    await seedBeats(SCENE, [
      { id: "bells", name: "The bells ring.", blocks: ["p1"] },
      { id: "waits", name: "She waits, and nobody has written it." },
      { id: "lamp", name: "The lamp burns low.", blocks: ["p2"] },
      { id: "tide", name: "The tide turns.", blocks: ["p3"] },
    ]);
    return withStorage(async (storage) => {
      (
        await addScratchpadDocument(storage, {
          id: SCRATCHPAD_ID,
          purpose: SCRATCHPAD_PURPOSE,
          title: "Scratchpad",
          content,
          updatedAt: 1000,
        })
      )._unsafeUnwrap();
      const scene = (await storage.documents.load(SCENE))._unsafeUnwrap();
      if (!scene) throw new Error("no scene");
      const record = { ...scene, content };
      (await storage.batch([{ kind: "saveDocument", record }]))._unsafeUnwrap();
      return true;
    });
  },
  /** The saved scene and Scratchpad. */
  stored: () =>
    withStorage(async (storage) => ({
      scene: JSON.stringify(
        (await storage.documents.load(SCENE))._unsafeUnwrap()?.content,
      ),
      pad: JSON.stringify(
        (await loadScratchpad(storage))._unsafeUnwrap()?.content,
      ),
    })),
};

Object.assign(globalThis, { trial });
