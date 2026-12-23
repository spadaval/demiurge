/**
 * Moving this device's unsent entries onto what the server holds now
 * (`architecture.md` of mission worldcrafter-ezlm, "Combining rebases the
 * unsent entries").
 *
 * While its entries were unsent the device went through a row of states: the
 * agreed one, then one after each entry. Each is merged with the server's, and
 * a rebased entry is the difference between two neighbours. So every state in
 * the log is one the app can load and each `before` is what stood there.
 *
 * Only clusters the server changed are worked out again. An entry that
 * touched none of them is returned as the same object.
 */
import type { HistoryEntry, RecordChange } from "../../storage/change-log";
import { type Conflict, conflictName, conflictRecord } from "./conflicts";
import {
  clusterOf,
  clustersChanged,
  inCommon,
  mergeCluster,
  namesByCluster,
  noteDeleted,
  stillHeld,
} from "./merge";
import {
  applyChange,
  changeBetween,
  type Held,
  nameOf,
  put,
  type RecordName,
  type World,
} from "./world";

export interface Rebased {
  /** The entries given, each with its name, time, change and kind. */
  readonly entries: readonly HistoryEntry[];
  /** The world after them: the server's and this device's work combined. */
  readonly world: World;
  /** The conflicts to write in an entry of their own after these. */
  readonly conflicts: readonly Conflict[];
  /** The server's records now: the new agreed state. */
  readonly server: World;
  /** To keep with the new agreed state, and pass to the next rebase. */
  readonly outlived: World;
}

/**
 * `entries` must hold no `start`: a world that syncs records a file or an
 * earlier state it puts in place as the differences.
 */
export function rebase(
  agreed: World,
  /** What the server took since, in its order. */
  arrived: readonly Pick<HistoryEntry, "records">[],
  entries: readonly HistoryEntry[],
  /** What `outlived` was after the last one (`stillHeld`). */
  outlived: World = new Map(),
): Rebased {
  const deleted = {
    server: new Map<RecordName, Held>(),
    local: new Map<RecordName, Held>(),
  };
  const step = (
    side: Map<RecordName, Held>,
    last: Map<RecordName, Held>,
    change: RecordChange,
  ) => {
    const name = nameOf(change.collection, change.key);
    const before = side.get(name);
    const after = applyChange(before, change);
    noteDeleted(last, name, before, after);
    put(side, name, after);
  };
  const server = new Map(agreed);
  for (const { records } of arrived)
    for (const change of records) step(server, deleted.server, change);
  const memory = { ...deleted, outlived };
  const contested = clustersChanged(agreed, server);
  const names = namesByCluster(contested, [agreed, server]);
  const local = new Map(agreed);
  const world = new Map(server);
  const conflicts = new Map<string, readonly Conflict[]>();
  const rebased = entries.map((entry): HistoryEntry => {
    const touched = new Set<string>();
    const records: RecordChange[] = [];
    for (const change of entry.records) {
      const { collection, key } = change;
      const name = nameOf(collection, key);
      step(local, deleted.local, change);
      const cluster = clusterOf(collection, key);
      if (contested.has(cluster)) {
        touched.add(cluster);
        names.get(cluster)?.add(name);
      } else {
        records.push(change);
        put(world, name, applyChange(world.get(name), change));
      }
    }
    if (touched.size === 0) return entry;
    for (const cluster of touched) {
      const held = names.get(cluster) ?? new Set<RecordName>();
      const merged = mergeCluster(cluster, agreed, server, local, held, memory);
      conflicts.set(cluster, merged.conflicts);
      // A message numbered in an earlier round of this loop may be gone again.
      const now = new Map<RecordName, Held | undefined>(
        [...held].map((name) => [name, undefined]),
      );
      for (const [name, record] of merged.records) now.set(name, record);
      for (const [name, record] of now) {
        const change = changeBetween(world.get(name), record);
        if (change !== null) records.push(change);
        put(world, name, record);
        held.add(name);
      }
      names.set(cluster, held);
    }
    return { ...entry, records };
  });
  return {
    entries: rebased,
    world,
    conflicts: [...conflicts.values()].flat(),
    server,
    outlived: stillHeld(
      server,
      world,
      new Map([
        ...agreed,
        ...inCommon(deleted.server, local, world, agreed, outlived),
      ]),
      outlived,
    ),
  };
}

/** What the entry after the rebased ones writes. */
export function conflictChanges(
  world: World,
  conflicts: readonly Conflict[],
  at: number,
): RecordChange[] {
  return conflicts.flatMap(
    (conflict) =>
      changeBetween(
        world.get(conflictName(conflict)),
        conflictRecord(conflict, at),
      ) ?? [],
  );
}
