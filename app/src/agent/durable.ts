/**
 * The one module that imports `pi-durable`, the library that runs a discussion
 * with the co-author (`./runner.ts`). Nothing else may, so that the library
 * can be replaced by changing this file, and so that a page that never talks
 * to the co-author never loads it.
 *
 * `openWorldStore` keeps the library's own state in the world's storage. Each
 * of its commits is one agent record, never changed once written, and opening
 * the store plays them again, which is how the library's own file store
 * works:
 *
 *     <conversation>/state/000001    { version, seq, writes }
 *
 * They say only how far the library has got. What was said, asked and changed
 * is in records of our own (`./conversation.ts`) that are read without it, so
 * the commits stay on the device: the change log doesn't name them and sync
 * doesn't send them (`isLocalAgentRecord` in `../storage/change-log.ts`).
 */

import type { Context } from "@earendil-works/chord/context";
import type { JsonValue } from "@earendil-works/chord/json";
import {
  type CommitResult,
  MemoryStorage,
  type Seq,
  type StorageWrite,
} from "@earendil-works/pi-durable";
import type { StorageAdapter, StoredAgentRecord } from "../storage/types";

const STATE_VERSION = 1;

/** The commits are apart from the session's own records, which are read often. */
const stateSession = (conversation: string) => `${conversation}/state`;

const stateRecordId = (conversation: string, seq: number) =>
  `${stateSession(conversation)}/${String(seq).padStart(6, "0")}`;

/** The world couldn't store or give back the library's state. */
export class DurableStorageError extends Error {
  override readonly name = "DurableStorageError";
}

const commitOf = (
  record: StoredAgentRecord,
): { seq: Seq; writes: readonly StorageWrite[] } => {
  const data = record.data;
  if (
    typeof data !== "object" ||
    data === null ||
    Array.isArray(data) ||
    data.version !== STATE_VERSION ||
    typeof data.seq !== "number" ||
    !Array.isArray(data.writes)
  )
    throw new DurableStorageError(`${record.id} is not a commit of this build`);
  // `WorldStore.commit` wrote it, and playing it again checks every ID in it.
  return data as unknown as { seq: Seq; writes: readonly StorageWrite[] };
};

/**
 * The library's store, over the world's. Everything is read from memory, and
 * a commit is one record more, saved before the library hears that it stands.
 */
class WorldStore extends MemoryStorage {
  constructor(
    private readonly world: Pick<StorageAdapter, "batch">,
    private readonly owner: string,
  ) {
    super();
  }

  replay(records: readonly StoredAgentRecord[]): void {
    const commits = records.map(commitOf).sort((a, b) => a.seq - b.seq);
    for (const { seq, writes } of commits)
      this.prepareCommit(writes, seq).apply();
  }

  override async commit(
    batches: readonly (readonly StorageWrite[])[],
    receive: (index: number, seq: Seq) => void,
    _context: Context,
  ): Promise<CommitResult> {
    const records: StoredAgentRecord[] = [];
    const seqs: Seq[] = [];
    let refused: { error: unknown } | undefined;
    const at = Date.now();
    for (const batch of batches) {
      try {
        const prepared = this.prepareCommit(batch);
        records.push({
          id: stateRecordId(this.owner, prepared.seq),
          sessionId: stateSession(this.owner),
          kind: "state",
          data: {
            version: STATE_VERSION,
            seq: prepared.seq,
            writes: prepared.writes as unknown as JsonValue[],
          },
          updatedAt: at,
        });
        seqs.push(prepared.apply());
      } catch (error) {
        refused = { error };
        break;
      }
    }
    if (records.length > 0) {
      const saved = await this.world.batch(
        records.map((record) => ({ kind: "saveAgentRecord", record })),
      );
      // Memory is ahead of the world now. The throw ends the library's
      // session, and the next one is opened from what the world holds.
      if (saved.isErr())
        throw new DurableStorageError(
          `The agent's state couldn't be saved (${saved.error.kind})`,
          { cause: saved.error },
        );
    }
    for (const [index, seq] of seqs.entries()) receive(index, seq);
    return refused === undefined
      ? { kind: "stored", stored: seqs.length }
      : { kind: "refused", stored: seqs.length, refused: refused.error };
  }
}

/** The library's store for `conversation`, as the world last held it. */
export async function openWorldStore(
  storage: Pick<StorageAdapter, "batch" | "agentRecords">,
  conversation: string,
): Promise<MemoryStorage> {
  const records = await storage.agentRecords.listForSession(
    stateSession(conversation),
  );
  if (records.isErr())
    throw new DurableStorageError(
      `The agent's state couldn't be read (${records.error.kind})`,
      { cause: records.error },
    );
  const store = new WorldStore(storage, conversation);
  store.replay(records.value);
  return store;
}
