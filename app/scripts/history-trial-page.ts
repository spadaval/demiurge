/**
 * The part of `history-trial.ts` that runs in the page: it fills the open
 * world, with a scene that was changed thousands of times, and times History.
 */
import type { JsonValue, StoredDocument } from "../src/storage/types";
import { seedLighthouse, withStorage } from "./trial-world";

const paragraph = (id: number, text: string) => ({
  type: "p",
  id: `long-${id}`,
  children: [{ text }],
});
const WORDS =
  "The keeper climbed the stair with the lamp held low and counted the steps she had counted every night of that winter, while below her the sea went on taking the wall apart a stone at a time.";

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

const trial = {
  seed: seedLighthouse,
  /** Deletes a document as sync or a restored version would. */
  lose: () =>
    withStorage(async (storage) => {
      const record: StoredDocument = {
        id: "lost",
        title: "The other keeper",
        content: [paragraph(0, "He was never in the log book.")],
        updatedAt: Date.now(),
      };
      (await storage.documents.save(record))._unsafeUnwrap();
      (await storage.documents.delete("lost"))._unsafeUnwrap();
      return true;
    }),
  /** An agent's edit: it rewrites the first paragraph and resets the next. */
  rewrite: (id: string, text: string) =>
    withStorage(async (storage) => {
      const found = (await storage.documents.load(id))._unsafeUnwrap();
      const [first, second, third, ...rest] = found.content as {
        [key: string]: JsonValue;
      }[];
      if (!first || !second || !third) throw new Error("too short");
      (
        await storage.documents.save(
          {
            ...found,
            content: [
              first,
              { ...second, children: [{ text }] },
              {
                ...third,
                children: [{ text: "One barrel left.", bold: true }],
              },
              ...rest,
            ] as JsonValue,
            updatedAt: Date.now(),
          },
          { who: "agent", change: `trial-${text.length}` },
        )
      )._unsafeUnwrap();
      return true;
    }),
  /** A scene of 200 paragraphs, changed `changes` times. */
  long: (changes: number) =>
    withStorage(async (storage) => {
      const content = Array.from({ length: 200 }, (_, i) =>
        paragraph(i, WORDS),
      );
      const save = (n: number) =>
        storage.documents.save(
          {
            id: "long",
            title: "A long winter",
            content: [...content],
            updatedAt: Date.now(),
          },
          { who: n % 7 === 0 ? "agent" : "writer", change: `long-${n}` },
        );
      for (let n = 0; n < changes; n++) {
        const at = (n * 37) % content.length;
        content[at] = paragraph(at, `${WORDS} Change ${n}.`);
        (await save(n))._unsafeUnwrap();
      }
      const page = (
        await storage.history.changes({ document: "long", limit: changes + 1 })
      )._unsafeUnwrap();
      return page.changes.length;
    }),
  /** Milliseconds from `start` until the page shows what `ready` finds. */
  timed: async (start: () => void, ready: () => boolean) => {
    const from = performance.now();
    start();
    while (!ready()) {
      if (performance.now() - from > 20_000) throw new Error("never shown");
      await frame();
    }
    // Shown means painted, not only in the document.
    await frame();
    await frame();
    return Math.round(performance.now() - from);
  },
  text: (id: string) =>
    withStorage(async (storage) =>
      JSON.stringify((await storage.documents.load(id))._unsafeUnwrap()),
    ),
  entries: () =>
    withStorage(
      async (storage) =>
        (await storage.history.log({ limit: 100_000 }))._unsafeUnwrap().length,
    ),
};

Object.assign(globalThis, { trial });
