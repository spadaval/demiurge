/**
 * The versions of a world and the moments in it that have a name
 * (docs/rebuild/history.md, "Worldlines"). Both belong to the change log: a
 * version is what its entries say, and the records here add what no entry
 * does. Like `change-log.ts` this is the format and the logic both adapters
 * share, and does no I/O.
 *
 * A version keeps its ID for good, whatever it is called, and Main's is
 * `MAIN` in every world.
 *
 * On screen a version is a worldline and Main is Prime (docs/glossary.md).
 * What is stored keeps the older words: Main's name stays "Main", and
 * `displayWorldlineName` says what to show for it.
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
   * direction, oldest first (`basesOf`). Absent when there were none.
   */
  readonly bases?: readonly MergeBase[];
  /** What it began with is in doubt too, as `MergeBase.inDoubt` says. */
  readonly startInDoubt?: true;
}

/**
 * Whether this is the worldline every world starts with, still under the name
 * it is stored with. What is shown for it and which names it keeps for itself
 * both go by this alone.
 */
const hasDefaultName = ({ id, name }: Pick<WorldVersion, "id" | "name">) =>
  id === MAIN && name === "Main";

/** What a worldline is called on screen. Its stored name stays as it is. */
export const displayWorldlineName = (
  version: Pick<WorldVersion, "id" | "name">,
): string => (hasDefaultName(version) ? "Prime" : version.name);

/** What the open worldline is called on screen. */
export function openWorldlineName({
  active,
  versions,
}: Pick<VersionList, "active" | "versions">): string {
  const open = versions.find(({ id }) => id === active);
  return displayWorldlineName(open ?? { id: MAIN, name: "Main" });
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
   * One of the two may not stand on it any more (`undo/bases.ts`). It never
   * counts alone again, and is compared with the others (`undo/agreed.ts`).
   */
  readonly inDoubt?: true;
}

/**
 * What the next merge of a version and the one it was started from goes by:
 * the newest base that is sure, or what the version began with, and every one
 * in doubt after it. None at all when even the start is in doubt.
 */
export function basesOf({
  bases = [],
  startInDoubt,
}: WorldVersion): readonly (MergeBase | "start")[] {
  const sure = bases.map(({ inDoubt }) => !inDoubt).lastIndexOf(true);
  if (sure !== -1) return bases.slice(sure);
  return startInDoubt ? [] : ["start", ...bases];
}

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
 * `version` with every base set after entry `after` in doubt. `start` is the
 * entry it began with. Null when that changes nothing.
 */
export function doubted(
  version: WorldVersion,
  after: number,
  start: number,
  now: number,
): WorldVersion | null {
  const { bases = [], startInDoubt } = version;
  const isNew = ({ seq, inDoubt }: MergeBase) => seq > after && !inDoubt;
  const begins = start > after && !startInDoubt;
  if (!begins && !bases.some(isNew)) return null;
  return {
    ...version,
    ...(version.bases && {
      bases: bases.map((base) =>
        isNew(base) ? { ...base, inDoubt: true } : base,
      ),
    }),
    ...(begins ? { startInDoubt: true } : {}),
    updatedAt: now,
  };
}

/** The labels of changes that aren't ordinary edits (`undo/bases.ts`). */
export const REACHING = [
  "mergeVersion",
  "restoreWorld",
  "useAsMain",
  "restoreText",
  "restoreParagraph",
  "putBack",
] as const;

/** The change that `change` takes back or does again, or else itself. */
export const rootOf = (change: string) => change.replace(/^(undo\/\d+\/)+/, "");

/**
 * Names a change brought from another version (`undo/bring.ts`). It has an ID
 * of its own each time, and still says which change it was made as, so whatever
 * finds an agent's run by its change finds this one's too.
 */
export const broughtId = (id: string, change: string) =>
  `brought/${id}/${madeAs(change)}`;
/** Whether a change was brought from another version. An undo of one wasn't. */
export const isBrought = (change: string) => change.startsWith("brought/");
/** The change that a brought one was first made as, or else itself. */
export const madeAs = (change: string) =>
  change.replace(/^(brought\/[^/]+\/)+/, "");

/**
 * Whether undoing or redoing `root` may take a version back past what a merge
 * brought. A brought change is in both versions without a merge, so undoing it
 * must not look like deleting what the other version wrote.
 */
export const reaches = (root: string, label: string | null): boolean =>
  isBrought(root) || REACHING.some((one) => one === label);

/**
 * Whether some of `changes` may have taken their version back past a moment
 * that came before them. A merge and a brought change only add to a version,
 * though undoing one goes back. `labelOf` gives the label of the change that an
 * undo is of, and undefined when it isn't known.
 */
export const goesBack = (
  changes: readonly Pick<ChangeMade, "id" | "label">[],
  labelOf: (root: string) => string | null | undefined,
): boolean =>
  changes.some(({ id, label }) => {
    const root = rootOf(id);
    if (root === id && (label === "mergeVersion" || isBrought(id)))
      return false;
    const made = root === id ? label : labelOf(root);
    return made === undefined || reaches(root, made);
  });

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
  /** The entry each of those began with, by its `seq`. */
  readonly starts: Readonly<Record<string, number>>;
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
   * The states that say what a version and the one it was started from last
   * had in common (`basesOf`); null when one isn't stored. A batch sets them
   * and puts them in doubt, in one step with the change that does.
   */
  bases(id: string): ResultAsync<readonly WorldState[] | null, StorageError>;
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
  "The world changed since you chose this. Open Worldlines and try again.";
export const NO_VERSION = "This worldline no longer exists.";
export const NO_MOMENT = "The history doesn't have that moment.";
export const ONE_VERSION =
  "This world is kept in memory and can't have other worldlines.";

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

/**
 * A name a writer gives a worldline, as it is kept, or a `VersionProblem`.
 * Neither name of the default worldline is free while it goes by them, in any
 * case: two would look the same in the list and in every question.
 */
export function worldlineName(
  text: string,
  versions: readonly WorldVersion[],
): string {
  const name = cleanName(text);
  if (
    ["prime", "main"].includes(name.toLowerCase()) &&
    versions.some(hasDefaultName)
  )
    throw new VersionProblem(
      `“${name}” would be mistaken for the worldline every world starts with. Choose another name.`,
    );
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
  { active, versions }: Pick<VersionList, "active" | "versions">,
  now: number,
): WorldVersion {
  if (version.id === MAIN)
    throw new VersionProblem("Prime can't be renamed or archived.");
  if (archived && version.id === active)
    throw new VersionProblem("Switch worldlines before archiving this one.");
  return {
    ...version,
    // One named before those names were kept can still be saved as it is.
    ...(name === undefined || name === version.name
      ? {}
      : { name: worldlineName(name, versions) }),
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
  starts: Readonly<Record<string, number>> = {},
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
  starts,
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
