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
import type {
  HistoryEntry,
  LoggedCollectionName,
  RecordChange,
} from "../../storage/change-log";
import { beatsAsRecords } from "./beats";
import { type Conflict, conflictName, conflictRecord } from "./conflicts";
import {
  clusterOf,
  clustersChanged,
  type Merging,
  mergeCluster,
  namesByCluster,
} from "./merge";
import {
  applyChange,
  changeBetween,
  type Held,
  type KeptWorld,
  liveWorld,
  nameOf,
  put,
  type RecordName,
  type Remembered,
  remember,
  type Source,
  type World,
} from "./world";

export interface Rebased {
  /** The entries given, each with its name, time, change and kind. */
  readonly entries: readonly HistoryEntry[];
  /** The world after them: the server's and this device's work combined. */
  readonly world: World;
  /** The conflicts to write in an entry of their own after these. */
  readonly conflicts: readonly Conflict[];
}

/**
 * `server` is what `remember` makes of the agreed state and the entries that
 * arrived. `entries` must hold no `start`: a world that syncs records a file or
 * an earlier state it puts in place as the differences.
 */
export function rebase(
  agreed: KeptWorld,
  server: Remembered,
  entries: readonly HistoryEntry[],
): Rebased {
  const end = remember(agreed, entries).world;
  const rows = beatsAsRecords(agreed, server, entries, end);
  return combine(
    rows?.agreed ?? agreed,
    rows?.server ?? server,
    rows?.entries ?? entries,
    liveWorld(server.world),
    rows?.together ?? new Set(),
  );
}

function combine(
  agreed: KeptWorld,
  server: Remembered,
  entries: readonly HistoryEntry[],
  /** The server's records as they are, for the entries to go on from. */
  world: Map<RecordName, Held>,
  /** Records an entry writes all of, or none (`./beats.ts`). */
  together: ReadonlySet<RecordName>,
): Rebased {
  const end = remember(agreed, entries);
  const merging: Merging = {
    agreed,
    server: server.world,
    end: end.world,
    sources: { server: server.sources, local: end.sources },
  };
  const contested = clustersChanged(agreed, server.world);
  const joined = new Set(
    [...together].map((name) => {
      const [collection, ...key] = name.split("/");
      return clusterOf(collection as LoggedCollectionName, key.join("/"));
    }),
  );
  for (const cluster of joined) contested.add(cluster);
  const names = namesByCluster(contested, [agreed, server.world, world]);
  let local = agreed;
  /** What this device has written up to `local`. */
  const wrote = new Map<string, Source>();
  const conflicts = new Map<string, () => readonly Conflict[]>();
  const rebased = entries.map((entry): HistoryEntry => {
    const touched = new Set<string>();
    const records: RecordChange[] = [];
    const step = remember(local, [entry]);
    local = step.world;
    for (const [part, source] of step.sources) wrote.set(part, source);
    for (const change of entry.records) {
      const { collection, key } = change;
      const name = nameOf(collection, key);
      const cluster = clusterOf(collection, key);
      if (contested.has(cluster)) {
        touched.add(cluster);
        names.set(cluster, (names.get(cluster) ?? new Set()).add(name));
      } else {
        records.push(change);
        put(world, name, applyChange(world.get(name), change));
      }
    }
    if (touched.size === 0) return entry;
    if ([...touched].some((cluster) => joined.has(cluster)))
      for (const cluster of joined) touched.add(cluster);
    for (const cluster of touched) {
      const held = names.get(cluster) ?? new Set<RecordName>();
      const merged = mergeCluster(
        cluster,
        merging,
        { world: local, sources: wrote },
        held,
      );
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
    conflicts: [...conflicts.values()].flatMap((found) => found()),
  };
}

/** What the entry after the rebased ones writes. */
export function conflictChanges(
  world: World,
  conflicts: readonly Conflict[],
  at: number,
): readonly RecordChange[] {
  return conflicts.flatMap(
    (conflict) =>
      changeBetween(
        world.get(conflictName(conflict)),
        conflictRecord(conflict, at),
      ) ?? [],
  );
}
