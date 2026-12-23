/**
 * The part of `versions-trial.ts` that runs in the page: it fills the open
 * world, with a year of changes at the widest size, and reads it back.
 */
import type { StoredDocument } from "../src/storage/types";
import { exportWorld } from "../src/storage/world-file";
import { timed } from "./trial-timing";
import { seed, withStorage } from "./trial-world";

const DAY = 24 * 60 * 60_000;
const paragraph = (scene: number, id: number, text: string) => ({
  type: "p",
  id: `year-${scene}-${id}`,
  children: [{ text }],
});
const WORDS =
  "The keeper climbed the stair with the lamp held low and counted the steps she had counted every night of that winter, while below her the sea went on taking the wall apart a stone at a time.";

const trial = {
  seed,
  timed,
  /** An agent's edit to a scene's second paragraph. */
  rewrite: (id: string, text: string) =>
    withStorage(async (storage) => {
      const found = (await storage.documents.load(id))._unsafeUnwrap();
      const content = [...(found.content as { [key: string]: string }[])];
      Object.assign(content, {
        1: { ...content[1], children: [{ text }] },
      });
      (
        await storage.documents.save(
          { ...found, content, updatedAt: Date.now() },
          { who: "agent", change: "agent-run:trial/1" },
        )
      )._unsafeUnwrap();
      return true;
    }),
  /** `changes` over a year, to a hundred scenes of forty paragraphs. */
  year: (changes: number) =>
    withStorage(async (storage) => {
      const now = Date.now;
      const start = now() - 365 * DAY;
      const scenes = Array.from({ length: 100 }, (_, scene) =>
        Array.from({ length: 40 }, (_, i) => paragraph(scene, i, WORDS)),
      );
      try {
        for (let n = 0; n < changes; n++) {
          const at = Math.round(start + (n / changes) * 364 * DAY);
          Date.now = () => at;
          const scene = n % scenes.length;
          const content = scenes[scene] as (typeof scenes)[number];
          content[(n * 7) % 40] = paragraph(
            scene,
            (n * 7) % 40,
            `${WORDS} Change ${n}.`,
          );
          const record: StoredDocument = {
            id: `year-${scene}`,
            title: `Night ${scene + 1}`,
            content: [...content],
            updatedAt: at,
          };
          (
            await storage.documents.save(record, {
              who: n % 9 === 0 ? "agent" : "writer",
              change: `year-${n}`,
            })
          )._unsafeUnwrap();
        }
      } finally {
        Date.now = now;
      }
      return true;
    }),
  exported: () =>
    withStorage(async (storage) => {
      const from = performance.now();
      const text = (
        await exportWorld(storage, { history: true })
      )._unsafeUnwrap();
      return {
        ms: Math.round(performance.now() - from),
        megabytes: Math.round(text.length / 1e5) / 10,
      };
    }),
  text: (id: string) =>
    withStorage(async (storage) =>
      JSON.stringify((await storage.documents.load(id))._unsafeUnwrap()),
    ),
  versions: () =>
    withStorage(async (storage) =>
      JSON.stringify((await storage.versions.list())._unsafeUnwrap()),
    ),
};

Object.assign(globalThis, { trial });
