/**
 * Which bases of merges are in doubt after a change (docs/rebuild/history.md,
 * "Worldlines"). Every change here that isn't an ordinary edit asks this file,
 * and it doubts a base unless the change is known to be safe. No single state
 * is right once a version went back: by the newer base, what a merge had
 * brought looks deleted, and by the older one, what the other version had
 * taken in looks like its own change. Either would take a text from both.
 */
import { okAsync, type ResultAsync } from "neverthrow";
import {
  type HistoryChange,
  type HistoryEntry,
  isListed,
  type LoggedCollectionName,
  splitRecord,
} from "../storage/change-log";
import type { ReceivedEntries } from "../storage/sync-store";
import type {
  BatchWrite,
  StorageAdapter,
  StorageError,
} from "../storage/types";
import {
  doubted,
  goesBack,
  type REACHING,
  reaches,
  rootOf,
  type VersionList,
} from "../storage/versions";
import { undoable } from "./plan";

/**
 * How far back a change takes the open version. After entry `number`, what
 * others brought may be gone from it, or be there without a merge. `unknown`
 * is all the way.
 *
 * `edit` is an ordinary change, or the undoing of one: it comes after the
 * base, and the next merge carries it to the other version. Bringing one change
 * across is an edit too, but undoing that isn't (`reaches`).
 */
export type Reach = "edit" | "unknown" | number;

/** A new kind of change made like these has to be one of them. */
export type ReachingLabel = (typeof REACHING)[number];

/** A change, by its entries and by what the log says of who made it and why. */
export interface Logged {
  readonly entries: readonly HistoryEntry[];
  /** Null when nothing it wrote is worth listing (`isListed`). */
  readonly made: HistoryChange | null;
}

/** Reads a change of `version`, or of the open one. */
export function loadLogged(
  { history }: Pick<StorageAdapter, "history">,
  change: string,
  version?: string,
): ResultAsync<Logged, StorageError> {
  return history.entries(change, version).andThen((entries) => {
    // Lists go by the last entry that shows, and the change may have ended with
    // one that doesn't.
    const last = entries.filter(isListed).at(-1);
    if (!last) return okAsync({ entries, made: null });
    return history
      .changes({
        ...(version === undefined ? {} : { version }),
        before: last.seq + 1,
        limit: 1,
      })
      .map(({ changes: [made] }) => ({
        entries,
        made: made?.id === change ? made : null,
      }));
  });
}

/** How far undoing or redoing `root` reaches: `root` is never an undo. */
export async function reachOfUndo(
  storage: Pick<StorageAdapter, "history">,
  root: string,
): Promise<Reach> {
  const found = (await loadLogged(storage, root)).unwrapOr(null);
  const first = found?.entries[0];
  if (!first || !found.made) return "unknown";
  return reaches(root, found.made.label) ? first.seq - 1 : "edit";
}

/**
 * The write that puts in doubt the bases a change of the open version may
 * have ended: those of every pair it is in, as the version that was started or
 * as the one it was started from, set since the moment the change reaches back
 * to. Which of the two a merge had changed makes no difference: both have to
 * stand on a base.
 */
export function doubtBases(
  { active, versions, sources, starts }: VersionList,
  reach: Reach,
): BatchWrite[] {
  if (reach === "edit") return [];
  const after = reach === "unknown" ? -1 : reach;
  const pairs = versions.filter(
    (version) =>
      // One whose source isn't known may be of any pair.
      (version.id === active || (sources[version.id] ?? active) === active) &&
      doubted(version, after, starts[version.id] ?? 0, 0),
  );
  return pairs.length === 0
    ? []
    : [{ kind: "doubtBases", versions: pairs.map(({ id }) => id), after }];
}

/**
 * How far what other devices sent takes the open version back: not at all when
 * all of it is ordinary edits. Where theirs reach to can't be compared with
 * this device's log, so anything else reaches all the way.
 */
export async function reachOfReceived(
  { history }: Pick<StorageAdapter, "history">,
  received: readonly ReceivedEntries[],
  version: string,
): Promise<Reach> {
  const changes = received
    .flatMap((part) => part.changes)
    .filter((change) => change.version === version);
  const labels = new Map(changes.map(({ id, label }) => [id, label]));
  for (const { id } of changes) {
    const root = rootOf(id);
    if (labels.has(root)) continue;
    // Undone there, and made earlier or here.
    if ((await reachOfUndo({ history }, root)) !== "edit") return "unknown";
    labels.set(root, null);
  }
  return goesBack(changes, (root) => labels.get(root)) ? "unknown" : "edit";
}

/** A record that a change writes. */
interface Rewritten {
  readonly collection: LoggedCollectionName;
  readonly key: string;
  readonly current: unknown;
  readonly next?: unknown;
}

/**
 * How far going back to the moment after entry `seq` reaches. `then` gives a
 * record as it was at that moment. When the change takes away something that
 * the moment had too, as a passage it closes, even an older merge may have
 * brought that, so it reaches all the way.
 */
export function reachOfRestore(
  seq: number | null,
  records: Iterable<Rewritten>,
  then: (collection: LoggedCollectionName, key: string) => unknown,
): Reach {
  if (seq === null) return "unknown";
  for (const { collection, key, current, next } of records) {
    if (current === next || !undoable(collection, key)) continue;
    const had = splitRecord(collection, then(collection, key));
    const left = splitRecord(collection, next);
    for (const part of splitRecord(collection, current).keys())
      if (had.has(part) && !left.has(part)) return "unknown";
  }
  return seq;
}
