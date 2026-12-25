/**
 * The versions of a world and the moments in it that have a name
 * (docs/rebuild/history.md, "Versions"). Both belong to the change log: a
 * version is what its entries say, and the records here add what no entry
 * does. Like `change-log.ts` this is the format and the logic both adapters
 * share, and does no I/O.
 *
 * A version keeps its ID for good, whatever it is called, and Main's is
 * `MAIN` in every world.
 */
import type { ResultAsync } from "neverthrow";
import type {
  ChangeMade,
  EntryRef,
  HistoryEntry,
  LineStep,
  WorldState,
} from "./change-log";
import type { StartState } from "./sync-store";
import type { StorageError, WorldRecords } from "./types";

/** The ID of the version every world has. */
export const MAIN = "main";

export interface WorldVersion {
  readonly id: string;
  readonly name: string;
  readonly archived: boolean;
  /** What the writer once proposed it to Main with. */
  readonly note: string | null;
  /**
   * The last `seq` of this device's log whose changes to Main it has: where
   * it left Main, or was last used as Main. Null for Main, and for a version
   * from before this was kept.
   */
  readonly base: number | null;
  readonly createdAt: number;
  /** When its name or any of the above last changed, so devices can agree. */
  readonly updatedAt: number;
  /** What it was before it became Main, in a world that had lost its Main. */
  readonly was?: { readonly id: string; readonly name: string };
  /**
   * The merges between it and the version it was started from, in either
   * direction, oldest first (`baseOf`). Absent when there were none.
   */
  readonly bases?: readonly MergeBase[];
}

/**
 * What a merge leaves for the next one: the version that was brought in, as
 * it was then, is stored apart from every start, under the merge's change ID
 * (`indexeddb-history.ts`).
 */
export interface MergeBase {
  /** The merge. One that found nothing to write has an ID and no entry. */
  readonly change: string;
  /** The version it changed. The other of the two was brought in. */
  readonly into: string;
  /** Where the log stood: the merge's entry has this `seq`, if it has one. */
  readonly seq: number;
  /**
   * It counts no longer, and its state is gone. It stays in the list because
   * the merge may be undone only now, and then the later ones go too.
   */
  readonly dropped?: true;
}

/**
 * The merge whose state a version and the one it was started from last had in
 * common; undefined when that is what the version began with.
 */
export const baseOf = ({ bases = [] }: WorldVersion): MergeBase | undefined =>
  bases.filter(({ dropped }) => !dropped).at(-1);

/** `version` with a base added; its state is stored in the same step. */
export const withBase = (
  version: WorldVersion,
  base: MergeBase,
  now: number,
): WorldVersion => ({
  ...version,
  // A write whose answer was lost is made again, and is still one merge.
  bases: [
    ...(version.bases ?? []).filter(({ change }) => change !== base.change),
    base,
  ],
  updatedAt: now,
});

/**
 * `version` without the bases that may no longer hold, now that version
 * `active` lost what changes after entry `after` had given it, by a restore,
 * an undo or an undo of one. Null when that changes nothing.
 *
 * They are the first merge into `active` since then and every later one of the
 * list, which were made on top of it. Once a merge into `active` has been
 * taken back, its text can come again without a merge, as when a restore is
 * undone. A base the other way then counts on that text too, so it also goes.
 */
export function withoutBases(
  version: WorldVersion,
  after: number,
  active: string,
  now: number,
): {
  readonly version: WorldVersion;
  /** Those whose state goes. */
  readonly dropped: readonly MergeBase[];
} | null {
  const { bases = [] } = version;
  const takenBack = bases.findIndex(
    ({ into, dropped }) => into === active && dropped,
  );
  const first = bases.findIndex(
    ({ into, seq }, index) =>
      seq > after &&
      (into === active || (takenBack !== -1 && takenBack < index)),
  );
  if (first === -1) return null;
  const dropped = bases.slice(first).filter((base) => !base.dropped);
  if (dropped.length === 0) return null;
  return {
    version: {
      ...version,
      bases: bases.map((base, index) =>
        index < first ? base : { ...base, dropped: true },
      ),
      updatedAt: now,
    },
    dropped,
  };
}

/**
 * The version `start` says another was started from. Null for one that an
 * older build only switched to: Git had started it, and nobody stored what
 * it began with.
 */
export const sourceOf = (start: HistoryEntry | undefined): string | null =>
  start?.kind === "start" &&
  start.reason === "version" &&
  start.mark.head === null
    ? (start.from ?? null)
    : null;

/**
 * A moment with a name: `version` as it was right after one entry. It holds
 * nothing the entry says, and finds it by its change and its `seq`, since the
 * device's own ID can still change (`SyncStore.rename`).
 */
export interface NamedMoment {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly change: string;
  readonly seq: number;
  /** The entry's own time. */
  readonly at: number;
  readonly updatedAt: number;
}

/** A moment to name. When it was is read from its entry. */
export type NewMoment = Omit<NamedMoment, "at" | "updatedAt">;

/** What the world had before recording began, which is no longer kept. */
export interface DroppedVersions {
  /** The names of versions the log never met. */
  readonly names: readonly string[];
}

export interface VersionList {
  /** The ID of the version that is open. */
  readonly active: string;
  /** Main first, then in the order they were made. */
  readonly versions: readonly WorldVersion[];
  /** Newest first. */
  readonly moments: readonly NamedMoment[];
  /** Null when there is nothing to say, or the writer has read it. */
  readonly dropped: DroppedVersions | null;
  /**
   * The version each was started from, by ID. One is missing when the log
   * doesn't have what it began with (`sourceOf`), and Main always is.
   */
  readonly sources: Readonly<Record<string, string>>;
}

/** What the log stood at when a switch was asked for (`LogPlace`). */
export interface VersionPlace extends EntryRef {
  readonly version: string;
}

export interface VersionStore {
  list(): ResultAsync<VersionList, StorageError>;
  /** A version as it is now, open or not; null when there is none. */
  state(id: string): ResultAsync<WorldState | null, StorageError>;
  /**
   * What a version and the one it was started from last had in common
   * (`WorldVersion.bases`); null when that isn't stored. A batch sets and
   * drops them, in one step with the change they are about.
   */
  base(id: string): ResultAsync<WorldState | null, StorageError>;
  /**
   * Starts a version from another as it is now, or as it was right after
   * entry `seq`. The open version stays open.
   */
  create(options: {
    readonly id: string;
    readonly name: string;
    readonly from: { readonly version: string; readonly seq?: number };
  }): ResultAsync<void, StorageError>;
  edit(
    id: string,
    change: {
      readonly name?: string;
      readonly archived?: boolean;
      /** Everything Main says up to this `seq` is in it. */
      readonly base?: number;
    },
  ): ResultAsync<void, StorageError>;
  /** Names a moment, or names it again. */
  name(moment: NewMoment): ResultAsync<void, StorageError>;
  unname(id: string): ResultAsync<void, StorageError>;
  /** The writer has read what `VersionList.dropped` says. */
  dismissDropped(): ResultAsync<void, StorageError>;
  /**
   * Replaces the world's records with those of another version, and keeps
   * the ones it leaves as they are. Only for a page with no editor or agent
   * running yet. Refused if anything was written since `expected`.
   */
  open(id: string, expected: VersionPlace): ResultAsync<void, StorageError>;
  /** The world and its whole history, read in one step (`WorldHistory`). */
  archive(): ResultAsync<
    { readonly records: WorldRecords; readonly history: WorldHistory },
    StorageError
  >;
}

/** Refused for a reason the writer can act on, which `message` says. */
export class VersionProblem extends Error {}

/** The writer's words for why a version couldn't be changed or opened. */
export const versionProblem = (error: StorageError): string | null =>
  error.kind === "failure" && error.cause instanceof VersionProblem
    ? error.cause.message
    : null;

export const MOVED_SINCE =
  "The world changed since you chose this. Open Versions and try again.";
export const NO_VERSION = "This version no longer exists.";
export const NO_MOMENT = "The history doesn't have that moment.";
export const ONE_VERSION = "This world is kept in memory and has no versions.";

/** A name as it is kept, or a `VersionProblem`. */
export function cleanName(text: string): string {
  const name = text
    .replace(/\p{Cc}+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
  if (name === "" || name.length > 200)
    throw new VersionProblem("Enter between 1 and 200 characters.");
  return name;
}

export const mainVersion = (at: number): WorldVersion => ({
  id: MAIN,
  name: "Main",
  archived: false,
  note: null,
  base: null,
  createdAt: at,
  updatedAt: at,
});

/** `version` with an edit, or a `VersionProblem`. */
export function editVersion(
  version: WorldVersion,
  { name, archived, base }: Parameters<VersionStore["edit"]>[1],
  active: string,
  now: number,
): WorldVersion {
  if (version.id === MAIN)
    throw new VersionProblem("Main can't be renamed or archived.");
  if (archived && version.id === active)
    throw new VersionProblem("Switch versions before archiving this one.");
  return {
    ...version,
    ...(name === undefined ? {} : { name: cleanName(name) }),
    ...(archived === undefined ? {} : { archived }),
    ...(base === undefined ? {} : { base }),
    updatedAt: now,
  };
}

export const listVersions = (
  active: string,
  versions: readonly WorldVersion[],
  moments: readonly NamedMoment[],
  dropped: DroppedVersions | null,
  sources: Readonly<Record<string, string>> = {},
): VersionList => ({
  active,
  versions: [...versions].sort(
    (a, b) =>
      Number(b.id === MAIN) - Number(a.id === MAIN) ||
      a.createdAt - b.createdAt ||
      (a.id < b.id ? -1 : 1),
  ),
  moments: [...moments].sort((a, b) => b.at - a.at || b.seq - a.seq),
  dropped,
  sources,
});

/** What Git kept of a version, as far as anything still reads it. */
interface GitVersion {
  readonly id: string;
  readonly name: string;
  readonly head: string;
  readonly proposal?: string;
  readonly archived?: boolean;
}

/** `revisions["refs"]`: Git's list of versions, which upgrades still read. */
export interface GitRefs {
  /** `working` as it was at the newest checkpoint. */
  readonly captured: string | null;
  readonly catalog: {
    readonly active: string;
    readonly drafts: readonly GitVersion[];
  };
}

/**
 * What Git's list of versions leaves the log: the details of each version the
 * log has met. The rest exist only in Git, and go with it. A world whose Main
 * is one of those makes the version it is open on its Main (`renamed`).
 */
export function carryCatalog(options: {
  /** Undefined in a world that never had a checkpoint. */
  readonly catalog: GitRefs["catalog"] | undefined;
  readonly met: ReadonlySet<string>;
  readonly at: number;
}): {
  readonly active: string;
  /** The ID the active version had, when it becomes Main. */
  readonly renamed: string | null;
  readonly versions: readonly WorldVersion[];
  readonly dropped: DroppedVersions | null;
} {
  const { catalog, met, at } = options;
  const drafts = catalog?.drafts ?? [];
  const active = catalog?.active ?? MAIN;
  const renamed = met.has(MAIN) || active === MAIN ? null : active;
  const kept = new Set([...met, active]);
  const versions = [...kept].map((id): WorldVersion => {
    const place = drafts.findIndex((draft) => draft.id === id);
    const draft = drafts[place];
    const common = {
      ...mainVersion(at),
      note: draft?.proposal ?? null,
      // Git's list has no times, but it is in the order they were made.
      createdAt: at + (place === -1 ? drafts.length : place),
    };
    if (id === renamed)
      return { ...common, was: { id, name: draft?.name ?? "Unnamed version" } };
    return id === MAIN
      ? common
      : {
          ...common,
          id,
          // Restoring an older Activity entry could hide a version the log
          // has, and its name with it.
          name: draft?.name ?? "Unnamed version",
          archived: draft?.archived ?? false,
        };
  });
  const names = drafts.filter(({ id }) => !kept.has(id)).map((d) => d.name);
  return {
    active: renamed === null ? active : MAIN,
    renamed,
    versions,
    // Without a version there was never a checkpoint either.
    dropped: drafts.length === 0 ? null : { names },
  };
}

// ------------------------------------------------------------------ A backup

/** One device's entries, with what a reader of them needs. */
export interface LogArchive {
  readonly device: string;
  readonly entries: readonly HistoryEntry[];
  /** Who made each of their changes, and why. */
  readonly changes: readonly ChangeMade[];
  /** The version is said, since one opened from the server has no entry. */
  readonly starts: readonly (StartState & { readonly version: string })[];
}

/**
 * The whole change log of a world, for its backup (`world-file.ts`). What the
 * log is looked up by is left out: a restore works it out again.
 */
export interface WorldHistory {
  readonly active: string;
  readonly versions: readonly WorldVersion[];
  readonly moments: readonly NamedMoment[];
  /** This device's log, under every ID it has had (`LineStep`). */
  readonly log: LogArchive & { readonly line: readonly LineStep[] };
  /** What it holds of other devices' logs. */
  readonly others: readonly LogArchive[];
  /** The records of versions that aren't open, where it set them aside. */
  readonly parked: readonly {
    readonly version: string;
    readonly state: WorldState;
  }[];
  /** What `WorldVersion.bases` names, by its change; absent when none is. */
  readonly bases?: readonly {
    readonly change: string;
    readonly state: WorldState;
  }[];
}
