/** The part of `regenerate-trial.ts` that runs in the page. */
import { manuscriptMarkdown } from "../src/manuscript/download";
import { readSavedWriting } from "../src/manuscript/saved-view";
import { seed, withStorage } from "./trial-world";

const trial = {
  seed,
  /** What is stored: the manuscript to download, and the kinds of record. */
  stored: () =>
    withStorage(async (storage) => {
      const writing = (await readSavedWriting(storage))._unsafeUnwrap();
      const records = (await storage.annotations.list())._unsafeUnwrap();
      return {
        manuscript: JSON.stringify(manuscriptMarkdown(writing)),
        kinds: records.map(({ kind }) => kind),
      };
    }),
};

export type Trial = typeof trial;
Object.assign(globalThis, { trial });
