import { expect, test } from "bun:test";
import { TRIAL_STORAGES } from "./trial-storage";
import type { StorageAdapter } from "./types";

const { open, tear } = TRIAL_STORAGES.IndexedDB;
let written = 0;
/** Something new each time, or there would be nothing to write. */
const save = (storage: StorageAdapter) =>
  storage.documents.save({
    id: "d",
    title: `Draft ${++written}`,
    content: [],
    updatedAt: written,
  });

test("a write cut off in one storage leaves every other one alone", async () => {
  const [torn, other] = [await open(), await open()];
  const mend = tear?.(torn, 1);
  expect((await save(other)).isOk()).toBe(true);
  expect((await save(torn)).isErr()).toBe(true);
  expect((await save(torn)).isOk()).toBe(true);
  mend?.();
});
