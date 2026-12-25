/**
 * Bringing one version's changes into another, as one change that
 * `undoChange` can take back (docs/rebuild/history.md, "Versions").
 *
 * It is what sync does for two devices that wrote apart (`sync/combine`),
 * with the version brought in as the device that combines. What both started
 * from is what the two last had in common: what the newer one began with, or
 * the version that the last merge between them brought in, as it was then.
 * Where one of them has gone back since, it is what several such states say
 * alike (`agreed.ts`).
 */
import type { ResultAsync } from "neverthrow";
import {
  type HistoryEntry,
  LOGGED_COLLECTIONS,
  type LoggedCollectionName,
  type RecordChange,
} from "../storage/change-log";
import { recordedAs } from "../storage/origin";
import type { StorageAdapter } from "../storage/types";
import { MAIN, type VersionList, type WorldVersion } from "../storage/versions";
import { checkStoredRecord } from "../storage/world-file";
import { combinedProblem } from "../sync/combine/loads";
import { openConflict } from "../sync/combine/merge";
import { conflictChanges, rebase } from "../sync/combine/rebase";
import {
  changesBetween,
  nameOf,
  recordOf,
  remember,
  replay,
  type World,
  worldOf,
} from "../sync/combine/world";
import { agreedBase } from "./agreed";
import type { ReachingLabel } from "./bases";
import type { RecordName, RecordPlan } from "./plan";
import {
  defaultId,
  Halt,
  inQueues,
  NOTHING_WRITTEN,
  permit,
  run,
  settled,
  take,
  type UndoError,
  type UndoHooks,
  type Undone,
  wholeId,
  writesOf,
} from "./undo";
import { gainedTalk, mergeable, worldOf as undoWorldOf } from "./world";

export interface Merged extends Undone {
  /** How many conflicts to settle it listed, or added a text to. */
  readonly listed: number;
}

/** The two versions of a merge: `child` was started from the other. */
export interface MergePair {
  readonly child: WorldVersion;
  /** The version the changes come from. */
  readonly from: WorldVersion;
}

/** What makes `id` impossible to bring into the open version, or the pair. */
export function mergePair(
  { active, versions, sources }: VersionList,
  id: string,
): MergePair | { readonly problem: string; readonly unknown?: boolean } {
  const named = (id: string) => versions.find((version) => version.id === id);
  const [into, from] = [named(active), named(id)];
  if (!into || !from) return { problem: "That version isn't there any more." };
  if (sources[id] === active) return { child: from, from };
  if (sources[active] === id) return { child: into, from };
  const unknown = [from, into].find(
    (version) => version.id !== MAIN && !(version.id in sources),
  );
  return {
    problem: unknown
      ? `“${unknown.name}” is from before Demiurge kept what a version began with, so it can't tell what has changed since. Nothing was brought in.`
      : "Only a version and the one it was started from can be brought together.",
    unknown: unknown !== undefined,
  };
}

const blocked = (message: string) =>
  new Halt<UndoError>({ kind: "blocked", message });

export interface MergeInput {
  /** What the two last had in common. */
  readonly base: World;
  /** The merge's change. The texts it lists say they are from it. */
  readonly change: string;
  /** The version that changes. */
  readonly into: World;
  readonly intoId: string;
  /** The version that is brought in. Where both changed a thing, it stays. */
  readonly from: World;
  readonly fromId: string;
  readonly now: number;
}

/** What `into` says once `from`'s changes since `base` are in it. */
export function combineVersions(input: MergeInput): World {
  const { base, now } = input;
  // One entry for all each wrote. It has this merge's name, so a text that
  // was dismissed and stands again, as when a merge is undone, is a new one.
  const entry = (
    version: string,
    records: readonly RecordChange[],
  ): HistoryEntry => ({
    kind: "edit",
    device: version,
    seq: 1,
    change: input.change,
    version,
    at: now,
    records,
    links: [],
  });
  const { world, conflicts } = rebase(
    base,
    remember(base, [entry(input.intoId, changesBetween(base, input.into))]),
    [entry(input.fromId, changesBetween(base, input.from))],
    { compared: true },
  );
  return replay(world, [{ records: conflictChanges(world, conflicts, now) }]);
}

/** Why the app couldn't load what a merge made, or null when it can. */
export function mergeProblem(
  merged: World,
  into: World,
  from: World,
): string | null {
  const problem = combinedProblem(merged, into, from);
  if (problem) return problem.reason;
  for (const [name, held] of merged) {
    if (into.get(name) === held || from.get(name) === held) continue;
    const checked = checkStoredRecord(held.collection, recordOf(held));
    if (checked.isErr()) return JSON.stringify(checked.error);
  }
  return null;
}

/** The open texts each conflict in `world` lists. */
const openTexts = (world: World): ReadonlyMap<RecordName, number> =>
  new Map(
    [...world].flatMap(([name, held]) => {
      const texts = openConflict(held, world)?.texts.length;
      return texts === undefined ? [] : [[name, texts] as const];
    }),
  );

/** How many conflicts list more open texts in `after` than in `before`. */
export function listedMore(before: World, after: World): number {
  const was = openTexts(before);
  return [...openTexts(after)].filter(
    ([name, texts]) => texts > (was.get(name) ?? 0),
  ).length;
}

/**
 * Brings the changes of version `id` into the open one. One of the two has to
 * have been started from the other. `id` itself isn't changed.
 */
export function mergeVersion(
  storage: StorageAdapter,
  id: string,
  hooks: UndoHooks = {},
): ResultAsync<Merged, UndoError> {
  const now = hooks.now?.() ?? Date.now();
  const blankId = (hooks.newId ?? defaultId)();
  const change = wholeId(blankId);
  /** What this call wrote, should storage lose the answer. */
  let tried: Merged | null = null;
  const attempt = (current: StorageAdapter) =>
    run(async (): Promise<Merged> => {
      if (tried && (await take(current.history.entries(change))).length > 0)
        return tried;
      const list = await take(current.versions.list());
      const pair = mergePair(list, id);
      if ("problem" in pair) throw blocked(pair.problem);
      const { child, from } = pair;
      const bases = await take(current.versions.bases(child.id));
      if (bases === null)
        throw blocked(
          (await take(current.sync.state()))?.log
            ? "This world's history is still arriving. Try again in a moment."
            : "The history doesn't have what these versions last had in common.",
        );
      const live = await take(current.versions.state(list.active));
      const theirs = await take(current.versions.state(id));
      if (live === null || theirs === null)
        throw new Error("a version has no records");

      const brought = mergeable(theirs);
      const [into, other] = [worldOf(mergeable(live)), worldOf(brought)];
      const began = agreedBase(
        bases.map((base) => worldOf(mergeable(base))),
        [into, other],
      );
      const merged = combineVersions({
        base: began,
        change,
        into,
        intoId: list.active,
        from: other,
        fromId: id,
        now,
      });
      const problem = mergeProblem(merged, into, other);
      if (problem !== null)
        throw blocked(
          `Combined, these versions would hold something Demiurge can't open, so nothing was changed. (${problem})`,
        );

      const { writes, written } = await writesOf(
        settled({ records: planBetween(into, merged), stayed: [] }, blankId),
        undoWorldOf(live),
        now,
      );
      for (const record of gainedTalk(
        live.talkRecords,
        theirs.talkRecords,
        from,
      ))
        writes.push({ kind: "saveTalkRecord", record });
      const wrote = writes.length > 0;
      // With nothing new in the other version, a sure base is what it was.
      if (bases.length !== 1 || changesBetween(began, other).length > 0)
        writes.push({
          kind: "saveBase",
          version: child.id,
          change,
          state: brought,
        });
      if (writes.length === 0)
        return {
          outcome: "already",
          change: null,
          stayed: [],
          written: NOTHING_WRITTEN,
          listed: 0,
        };
      permit(written, hooks);
      const done: Merged = {
        outcome: wrote ? "undone" : "already",
        change: wrote ? change : null,
        stayed: [],
        written,
        listed: listedMore(into, merged),
      };
      if (wrote) tried = done;
      await take(
        recordedAs(current, {
          who: "writer",
          label: "mergeVersion" satisfies ReachingLabel,
          change,
        }).batch(writes),
      );
      return done;
    });
  return inQueues(
    storage,
    new Set<LoggedCollectionName>(LOGGED_COLLECTIONS),
    attempt,
  );
}

/** The records that differ, as what stands and what is to stand. */
export function planBetween(
  now: World,
  next: World,
): Map<RecordName, RecordPlan> {
  const json = (world: World, name: RecordName) => {
    const held = world.get(name);
    return held && recordOf(held);
  };
  return new Map(
    changesBetween(now, next).map(({ collection, key }) => {
      const name = nameOf(collection, key);
      return [
        name,
        {
          collection,
          key,
          created: false,
          current: json(now, name),
          next: json(next, name),
        },
      ];
    }),
  );
}
