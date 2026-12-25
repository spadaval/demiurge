/**
 * A page closing in the middle of a save, for tests of what is left and how
 * it is taken up: the write is stored or not, and whoever made it never hears.
 */
import { errAsync } from "neverthrow";
import { failure } from "../storage/internal";
import type {
  BatchWrite,
  StorageAdapter,
  StoredAgentRecord,
} from "../storage/types";

const closed = () =>
  errAsync(failure({ operation: "save" }, "The page closed"));

/** Closes `storage`'s page once, at the first batch that `at` says. */
export function closePage(
  storage: StorageAdapter,
  at: (writes: readonly BatchWrite[]) => boolean,
  { stored }: { stored: boolean } = { stored: true },
): { readonly closed: boolean } {
  const { batch } = storage;
  const state = { closed: false };
  storage.batch = (writes, origin) => {
    if (state.closed || !at(writes)) return batch(writes, origin);
    state.closed = true;
    storage.batch = batch;
    return stored ? batch(writes, origin).andThen(closed) : closed();
  };
  return state;
}

/** Whether the batch saves a step whose answered calls are `calls`. */
export const savesStep =
  (calls: number) =>
  (writes: readonly BatchWrite[]): boolean =>
    agentRecords(writes).some(
      ({ kind, data }) =>
        kind === "step" &&
        (data as unknown as { calls: unknown[] }).calls.length === calls,
    );

export const agentRecords = (
  writes: readonly BatchWrite[],
): StoredAgentRecord[] =>
  writes.flatMap((write) =>
    write.kind === "saveAgentRecord" ? [write.record] : [],
  );
