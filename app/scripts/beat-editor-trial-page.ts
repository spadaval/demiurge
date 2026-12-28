/** The part of `beat-editor-trial.ts` that runs in the page. */
import { loadStory } from "../src/story/store";
import { timed } from "./trial-timing";
import { seed, seedBeats, withStorage } from "./trial-world";

const SCENE = "doc-arrival";
const LONG = "doc-storm-night";
const p = (id: string, text: string) => ({
  type: "p",
  id,
  children: [{ text }],
});
const content = [
  p("p1", "Copper bells rang over the water, and nobody in the boat spoke."),
  p("p2", "Low lamp."),
  p("p3", "Nobody has planned this line."),
  p(
    "p4",
    "The tide turned slowly under the keel, and the whole of the harbour went with it: the ropes, the weed on the steps, the light on the underside of the bridge, and the small boats that had been waiting all evening for somebody to come down and untie them.",
  ),
  {
    type: "ai_segment",
    id: "ai",
    status: "ready",
    children: [p("p5", "Salt had dried on the sill.")],
  },
];
const PARTS = Array.from({ length: 30 }, (_, i) => i);
const paragraphs = PARTS.flatMap((part) =>
  [0, 1, 2, 3, 4].map((n) =>
    p(
      `l${part}-${n}`,
      `The keeper counted the barrels in the store, ${part} and ${n}, and wrote it down. Mara read the page twice, and the lamp turned over the water while she did.`,
    ),
  ),
);

const PROSE = '.prose[contenteditable="true"]';
/** Puts the caret at the end of a paragraph, as a press there does. */
function caretAt(block: Element) {
  const strings = block.querySelectorAll("[data-slate-string]");
  const text = strings[strings.length - 1]?.firstChild;
  if (!text) throw new Error("no words");
  document.querySelector<HTMLElement>(PROSE)?.focus();
  getSelection()?.collapse(text, text.textContent?.length);
}

const trial = {
  /** The scene as the trial needs it, and a long one. */
  seed: async () => {
    await seed();
    await withStorage(async (storage) => {
      for (const [id, blocks] of [
        [SCENE, content],
        [LONG, paragraphs],
      ] as const) {
        const found = (await storage.documents.load(id))._unsafeUnwrap();
        if (!found) throw new Error(`no ${id}`);
        const record = { ...found, content: structuredClone([...blocks]) };
        (
          await storage.batch([{ kind: "saveDocument", record }])
        )._unsafeUnwrap();
      }
    });
    return true;
  },
  /** Beats for both: told, told by a model, and not written yet. */
  plan: async () => {
    await seedBeats(SCENE, [
      { id: "bells", name: "The bells ring.", blocks: ["p1", "p2"] },
      { id: "tide", name: "The tide turns.", blocks: ["p4"] },
      { id: "salt", name: "Salt on the sill.", blocks: ["ai"] },
      { id: "lies", name: "She lies about it." },
      { id: "knock", name: "Something knocks." },
    ]);
    return seedBeats(
      LONG,
      PARTS.map((part) => ({
        id: `beat-${part}`,
        name: `The keeper counts for the ${part}th time.`,
        blocks: [0, 1, 2, 3, 4].map((n) => `l${part}-${n}`),
      })),
    );
  },
  stored: () =>
    withStorage(async (storage) => {
      const story = (await loadStory(storage))._unsafeUnwrap();
      const document = (await storage.documents.load(SCENE))._unsafeUnwrap();
      return {
        beats: story.scenes.find(({ id }) => id === "arrival")?.beats ?? [],
        links: story.beats.find(({ id }) => id === "tide")?.reveals ?? [],
        content: JSON.stringify(document?.content),
      };
    }),
  /** Milliseconds to open the long scene from another, and to type in it. */
  long: async () => {
    const open = await timed(
      () => {
        location.hash = `#/doc/${LONG}`;
      },
      () =>
        document.querySelectorAll(`${PROSE} > *`).length === 150 &&
        document.querySelectorAll(".beat").length === 30,
    );
    const middle = document.querySelectorAll(`${PROSE} > *`)[72];
    if (!middle) throw new Error("no paragraph");
    middle.scrollIntoView({ block: "center" });
    caretAt(middle);
    await new Promise((resolve) => setTimeout(resolve, 500));
    const keys: number[] = [];
    for (let i = 0; i < 60; i++) {
      const from = performance.now();
      document.execCommand("insertText", false, "a");
      // What the key set off has run, and the page is laid out again.
      await new Promise((resolve) => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = resolve;
        port2.postMessage(null);
      });
      document.body.getBoundingClientRect();
      keys.push(performance.now() - from);
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    keys.sort((a, b) => a - b);
    return { open, key: keys[30] ?? 0, slowKey: keys[56] ?? 0 };
  },
  caretAt,
};

export type Trial = typeof trial;
Object.assign(globalThis, { trial });
