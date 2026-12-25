/**
 * Long random runs of two versions, and what must hold after each merge
 * between them (docs/rebuild/history.md, "Versions"). The steps are those of
 * sync's three-device runs. `rulePair` tries how versions combine and which
 * base counts, fast enough for thousands of seeds. `storedPair` does the same
 * through the app's own storage, undo and restore.
 *
 * A run keeps for itself which texts each version's writer took out. So a
 * merge that starts from the wrong base is noticed: it takes a text for one
 * that the other version deleted, and nobody did.
 */

import type { ResultAsync } from "neverthrow";
import type { HistoryEntry, RecordChange } from "../storage/change-log";
import { recordedAs } from "../storage/origin";
import type { StorageAdapter } from "../storage/types";
import {
  baseOf,
  MAIN,
  type MergeBase,
  type WorldVersion,
  withBase,
  withoutBases,
} from "../storage/versions";
import { isConflictKey, readConflict } from "../sync/combine/conflicts";
import { openConflict } from "../sync/combine/merge";
import { writesBetween } from "../sync/combine/stored-trial";
import {
  fail,
  TrialError,
  textsIn,
  withoutConflicts,
} from "../sync/combine/trial-checks";
import {
  type Act,
  choose,
  PAST,
  printSteps,
  reduceLater,
  type Step,
  stepsFrom,
  undoEntry,
  undoOf,
  WRITES,
} from "../sync/combine/trial-steps";
import { baseWorld, loadProblem } from "../sync/combine/trial-world";
import {
  changesBetween,
  same,
  stateOfWorld,
  type World,
  worldOf,
} from "../sync/combine/world";
import { combineVersions, mergeProblem, mergeVersion } from "./merge";
import { rootOf, undoChange } from "./undo";
import { makeMain, mergeable, restoreWorld } from "./world";

type Side = 0 | 1;
const SIDES = [MAIN, "version"] as const;
const other = (side: Side): Side => (side === 0 ? 1 : 0);

/** Main and a version started from it, however they are kept. */
interface Pair {
  /** What each says now. */
  worlds(): Promise<readonly [World, World]>;
  /** What the next merge starts from. */
  base(): Promise<World>;
  write(side: Side, next: World, at: number, change: string): Promise<void>;
  /** Takes `change` back. Gives the change that did, if anything did. */
  undo(side: Side, change: string, at: number): Promise<string | null>;
  /** Back to right after `to`, or to the start when it is null. */
  restore(side: Side, to: string | null, at: number): Promise<string>;
  /** Brings the other one's changes into `side`. Gives the merge's change. */
  merge(side: Side, at: number): Promise<string>;
  /** Makes Main say what the version says. */
  makeMain(at: number): Promise<string>;
}

// ------------------------------------------------------------------ The rule

function rulePair(start: World): Pair {
  const worlds: [World, World] = [start, start];
  const logs: [HistoryEntry[], HistoryEntry[]] = [[], []];
  /** Of each base. */
  const states = new Map<string, World>();
  /** What a side said right after each change. */
  const after = new Map<string, World>();
  let seq = 0;
  let details: WorldVersion = {
    id: SIDES[1],
    name: "Version",
    archived: false,
    note: null,
    base: null,
    createdAt: 1,
    updatedAt: 1,
  };
  const save = (side: Side, next: World, at: number, change: string) => {
    const records: RecordChange[] = changesBetween(worlds[side], next);
    after.set(change, next);
    if (records.length === 0) return;
    logs[side].push({
      kind: "edit",
      device: SIDES[side],
      seq: ++seq,
      change,
      version: SIDES[side],
      at,
      records,
      links: [],
    });
    worlds[side] = next;
  };
  const drop = (side: Side, after: number) => {
    const left = withoutBases(details, after, SIDES[side], 1);
    if (left) details = left.version;
  };
  const setBase = (side: Side, change: string, state: World) => {
    const base: MergeBase = { change, into: SIDES[side], seq: seq + 1 };
    details = withBase(details, base, 1);
    states.set(change, state);
  };
  const base = () => {
    const last = baseOf(details);
    return last ? (states.get(last.change) as World) : start;
  };
  return {
    worlds: async () => [...worlds],
    base: async () => base(),
    async write(side, next, at, change) {
      save(side, next, at, change);
    },
    async undo(side, change, at) {
      const own = { landed: logs[side], unsent: [] };
      const entry = logs[side].find((made) => made.change === change);
      if (!entry || isUndone(change, logs[side])) return null;
      const next = undoEntry(worlds[side], entry, at);
      if (loadProblem(next, worlds[side]) !== null) return null;
      if (changesBetween(worlds[side], next).length === 0) return null;
      const root = rootOf(change);
      const first = logs[side].find((made) => made.change === root)?.seq ?? 0;
      if (!isEdit(root)) drop(side, first - 1);
      const undo = undoOf(change, own);
      save(side, next, at, undo);
      return undo;
    },
    async restore(side, to, at) {
      const next = withConflicts(
        (to === null ? undefined : after.get(to)) ?? start,
        worlds[side],
      );
      drop(side, logs[side].find((e) => e.change === to)?.seq ?? 0);
      save(side, next, at, `restore-${at}`);
      return `restore-${at}`;
    },
    async merge(side, at) {
      const change = `merge-${at}`;
      const [into, from] = [worlds[side], worlds[other(side)]];
      const began = base();
      const merged = combineVersions({
        base: began,
        change,
        into,
        intoId: SIDES[side],
        from,
        fromId: SIDES[other(side)],
        now: at,
      });
      const problem = mergeProblem(merged, into, from);
      if (problem) fail(`the merge was refused: ${problem}`);
      if (changesBetween(began, from).length > 0) setBase(side, change, from);
      save(side, merged, at, change);
      return change;
    },
    async makeMain(at) {
      const change = `main-${at}`;
      setBase(0, change, withConflicts(worlds[1], base()));
      save(0, withConflicts(worlds[1], worlds[0]), at, change);
      return change;
    },
  };
}

/** `world`, with the conflicts of `now`: only settling one changes it. */
function withConflicts(world: World, now: World): World {
  const next = new Map(withoutConflicts(world));
  for (const [name, held] of now)
    if (isConflictKey(held.key)) next.set(name, held);
  return next;
}

/** Whether a change is a writer's, and not one of the whole world. */
const isEdit = (change: string) => /^c\d+$/.test(change);

/** Whether the last undo of `change` stands. */
function isUndone(change: string, log: readonly HistoryEntry[]): boolean {
  let last: string | null = null;
  for (let nth = 1; ; nth++) {
    const undo = `undo/${nth}/${change}`;
    if (!log.some((entry) => entry.change === undo)) break;
    last = undo;
  }
  return last !== null && !isUndone(last, log);
}

// ------------------------------------------------------------------ Storage

const value = async <T, E>(result: ResultAsync<T, E>): Promise<T> =>
  (await result).match(
    (held) => held,
    (error) => fail(`unexpected: ${JSON.stringify(error)}`),
  );

/** `storage` is a new world's, which this fills. */
export async function storedPair(
  storage: StorageAdapter,
  start: World,
): Promise<Pair> {
  const { versions, history, sync } = storage;
  await value(storage.batch(writesBetween(new Map(), start)));
  const main = (await value(sync.place())).last;
  await value(
    versions.create({
      id: SIDES[1],
      name: "Version",
      from: { version: MAIN },
    }),
  );
  const starts = [main, main + 1] as const;
  const state = async (side: Side) => {
    const found = await value(versions.state(SIDES[side]));
    return found ? worldOf(mergeable(found)) : fail("a version is gone");
  };
  const open = async (side: Side) => {
    const { device, last, version } = await value(sync.place());
    if (version !== SIDES[side])
      await value(versions.open(SIDES[side], { device, seq: last, version }));
  };
  let renames = 0;
  return {
    worlds: async () => [await state(0), await state(1)],
    async base() {
      const found = await value(versions.base(SIDES[1]));
      return found ? worldOf(mergeable(found)) : fail("a base is gone");
    },
    async write(side, next, _, change) {
      await open(side);
      const writes = writesBetween(await state(side), next);
      if (writes.length > 0)
        await value(
          recordedAs(storage, { who: "writer", change }).batch(writes),
        );
    },
    async undo(side, change, at) {
      await open(side);
      return undoChange(storage, change, { now: () => at }).match(
        ({ outcome, change }) => (outcome === "undone" ? change : null),
        // The app refuses some, and then nothing has changed.
        (error) =>
          error.kind === "refused" || error.kind === "no_change"
            ? null
            : fail(`unexpected: ${JSON.stringify(error)}`),
      );
    },
    async restore(side, to, at) {
      await open(side);
      const version = SIDES[side];
      const entries = to === null ? [] : await value(history.entries(to));
      const seq = entries.at(-1)?.seq ?? starts[side];
      const hooks = { now: () => at, newId: () => `restore-${at}` };
      await value(restoreWorld(storage, { version, seq }, hooks));
      return `world/restore-${at}`;
    },
    async merge(side, at) {
      await open(side);
      // A copied browser profile gives this device's log another ID.
      if (at % 30 === 0) {
        const { device: was, last } = await value(sync.place());
        const device = `renamed-${++renames}`;
        await value(sync.rename({ was, device, after: last - 1 }));
      }
      const hooks = { now: () => at, newId: () => `merge-${at}` };
      await value(mergeVersion(storage, SIDES[other(side)], hooks));
      return `world/merge-${at}`;
    },
    async makeMain(at) {
      await open(0);
      const hooks = { now: () => at, newId: () => `main-${at}` };
      await value(makeMain(storage, SIDES[1], hooks));
      return `world/main-${at}`;
    },
  };
}

// ------------------------------------------------------------------ A run

export interface MergeStats {
  /** Changes written in the two versions. */
  edits: number;
  merges: number;
  /** Merges, and what they brought, taken back by an undo or a restore. */
  undone: number;
  /** Conflicts open after the first merge, which has the most to combine. */
  first: number;
  /** The first merges that listed any. */
  listing: number;
}

const TALK: ReadonlySet<string> = new Set(["reply", "answer", "topic"]);

const openIn = (world: World) =>
  [...world.values()].filter((held) => openConflict(held, world)).length;

/** A text where a side has it: in place, or listed in an open conflict. */
type Copy = `${"placed" | "listed"} ${string}`;
const textOf = (copy: Copy) => copy.slice(copy.indexOf(" ") + 1);

const textsOf = (said: unknown): readonly string[] =>
  JSON.stringify(said).match(/‹[^›]+›/g) ?? [];

const copiesIn = (world: World): ReadonlySet<Copy> => {
  const placed = textsIn(withoutConflicts(world));
  const listed = [...world.values()].flatMap((held) =>
    textsOf(openConflict(held, world)?.texts ?? []),
  );
  return new Set<Copy>([
    ...[...placed].map((text): Copy => `placed ${text}`),
    ...listed.map((text): Copy => `listed ${text}`),
  ]);
};

/** What a side's writer had cut, as of some moment. */
type Cut = ReadonlySet<Copy>;

/** A change a side has. */
interface Done {
  readonly change: string;
  /** What the writer had cut before the change, and right after it. */
  readonly cut: readonly [before: Cut, after: Cut];
  /** Of a merge: the texts it brought. */
  readonly brought?: ReadonlySet<Copy>;
}

/** Not the undoing of one, which has what the first one brought. */
const isFirst = ({ change }: Done) => rootOf(change) === change;

async function run(pair: Pair, steps: readonly Step[]): Promise<MergeStats> {
  const stats = { edits: 0, merges: 0, undone: 0, first: 0, listing: 0 };
  /** The texts each side's writer took out, on purpose. */
  const removed: [Set<Copy>, Set<Copy>] = [new Set(), new Set()];
  /** The texts each side's writer put there: typed, or took from a conflict. */
  const wrote: [Set<string>, Set<string>] = [new Set(), new Set()];
  const isTheirs = (side: Side, copy: Copy) =>
    wrote[other(side)].has(textOf(copy)) && !wrote[side].has(textOf(copy));
  const done: [Done[], Done[]] = [[], []];
  let [main, version] = await pair.worlds();
  const now = (side: Side) => (side === 0 ? main : version);
  const read = async () => {
    [main, version] = await pair.worlds();
  };
  /** Notes what went from a side that said `before`, but for `given`. */
  const note = (side: Side, before: World, given: ReadonlySet<Copy>) => {
    const [was, is] = [copiesIn(before), copiesIn(now(side))];
    for (const copy of was)
      if (!is.has(copy) && !given.has(copy)) removed[side].add(copy);
    for (const copy of is) removed[side].delete(copy);
  };

  /** Notes a change that `changed`, as a merge, brought the other's texts. */
  const joined = (side: Side, before: World, change: string) => {
    const had = copiesIn(before);
    const has = textsIn(now(side));
    const cut = new Set(removed[side]);
    // One that a merge took from its place and listed wasn't taken out.
    note(
      side,
      before,
      new Set([...had].filter((copy) => has.has(textOf(copy)))),
    );
    done[side].push({
      change,
      cut: [cut, new Set(removed[side])],
      brought: new Set([...copiesIn(now(side))].filter((c) => !had.has(c))),
    });
  };
  const merge = async (side: Side, at: number) => {
    const [into, from] = [now(side), now(other(side))];
    const base = await pair.base();
    const change = await pair.merge(side, at);
    await read();
    const merged = now(side);
    if (changesBetween(from, now(other(side))).length > 0)
      fail("a merge changed the version it brought in");
    const wentBack = stats.undone > 0;
    checkMerge({ base, wentBack, into, from, merged, removed, side });
    joined(side, into, change);
    if (stats.merges++ === 0) {
      stats.first = openIn(merged);
      stats.listing = stats.first > 0 ? 1 : 0;
    }
    // Nothing has changed since, so there is nothing to bring.
    await pair.merge(side, at + 1);
    await read();
    if (changesBetween(merged, now(side)).length > 0)
      fail("the same merge, made twice, wrote something the second time");
  };
  /**
   * Notes that a side went back to when its writer had cut `cut`, past
   * `since`. Its writer cut nothing of the other's by that, however the text
   * had come: by one of those merges, or by undoing an earlier way back. So
   * the next merge has to bring it again, and never take it from the other.
   */
  const wentTo = (
    side: Side,
    before: World,
    cut: Cut,
    since: readonly Done[],
  ) => {
    const merges = since.flatMap(({ brought }) => (brought ? [brought] : []));
    const theirs = (copy: Copy) => isTheirs(side, copy) && !cut.has(copy);
    note(
      side,
      before,
      new Set([
        ...merges.flatMap((brought) => [...brought]),
        ...[...copiesIn(before)].filter(theirs),
      ]),
    );
    const is = copiesIn(now(side));
    for (const copy of cut) if (!is.has(copy)) removed[side].add(copy);
    if (merges.length > 0) stats.undone++;
  };
  const undo = async (side: Side, target: Done | undefined, at: number) => {
    if (!target) return;
    const before = now(side);
    const had = new Set(removed[side]);
    const change = await pair.undo(side, target.change, at);
    if (change === null) return;
    await read();
    const root = rootOf(change);
    if (isEdit(root)) note(side, before, new Set());
    else {
      const first = done[side].findIndex((made) => made.change === root);
      // An undo that is undone in turn does the change again.
      const again = (change.match(/undo\//g)?.length ?? 0) % 2 === 0;
      const since = done[side].slice(first);
      const cut = (since[0] as Done).cut[again ? 1 : 0];
      wentTo(side, before, cut, since.filter(isFirst));
    }
    done[side].push({ ...target, change, cut: [had, new Set(removed[side])] });
  };

  const last = steps.at(-1)?.id ?? 0;
  for (const step of steps) {
    const { id, act, device, pick } = step;
    const side = (device === 2 ? id % 2 : device) as Side;
    const at = 1000 + id * 10;
    const before = now(side);
    // Most of a run is written before the versions first meet.
    const meeting = id > 100 + (last - 100) * 0.7;
    const recent = done[side].slice(-PAST);
    if (act === "sync" || act === "send") {
      if (meeting) await merge(side, at);
    } else if (act === "lose")
      await undo(
        side,
        choose(
          done[side].filter((d) => d.brought),
          pick[0],
        ),
        at,
      );
    else if (act === "undo") await undo(side, choose(recent, pick[0]), at);
    else if (act === "hear") {
      if (!meeting || pick[1] % 3 !== 0) continue;
      const was = now(0);
      const change = await pair.makeMain(at);
      await read();
      joined(0, was, change);
    } else if (act === "restore") {
      const to = choose(recent, pick[0]);
      if (!to) continue;
      const cut = new Set(removed[side]);
      const change = await pair.restore(side, to.change, at);
      await read();
      const since = done[side].slice(done[side].indexOf(to) + 1);
      wentTo(side, before, to.cut[1], since.filter(isFirst));
      // What was cut since then is no longer cut. An undo leaves that be, and
      // a restore leaves a conflict settled.
      for (const copy of removed[side])
        if (
          copy.startsWith("placed ") &&
          isTheirs(side, copy) &&
          !to.cut[1].has(copy)
        )
          removed[side].delete(copy);
      done[side].push({ change, cut: [cut, new Set(removed[side])] });
    } else if (act in WRITES && !TALK.has(act)) {
      const own = { device: { landed: [], unsent: [] }, past: [] };
      const next = WRITES[act as keyof typeof WRITES](before, step, at, own);
      if (changesBetween(before, next).length === 0) continue;
      const problem = loadProblem(next, before);
      if (problem)
        fail(`the trial itself wrote an unreadable world: ${problem}`);
      const change = `c${id}`;
      await pair.write(side, next, at, change);
      await read();
      stats.edits++;
      const had = copiesIn(before);
      for (const copy of copiesIn(now(side)))
        if (copy.startsWith("placed ") && !had.has(copy))
          wrote[side].add(textOf(copy));
      const cut = new Set(removed[side]);
      note(side, before, new Set());
      done[side].push({ change, cut: [cut, new Set(removed[side])] });
    }
  }
  const at = 1000 + (last + 10) * 10;
  await merge(0, at);
  await merge(1, at + 10);
  return stats;
}

const endedAs = (as: "gone" | "dismissed", world: World) =>
  new Set(
    [...world.values()].flatMap((held) =>
      (readConflict(held)?.texts ?? [])
        .filter(({ ended }) => ended === as)
        .flatMap(textsOf),
    ),
  );

/**
 * Texts dismissed while what they were about was gone. They are listed again
 * once that is back (`Ended`).
 */
const waiting = (world: World) => endedAs("gone", world);

/** What must hold of a merge, whatever the rule says of each part. */
function checkMerge(options: {
  readonly base: World;
  /** Whether the base may be an older one, since a merge was taken back. */
  readonly wentBack: boolean;
  readonly into: World;
  readonly from: World;
  readonly merged: World;
  readonly removed: readonly [ReadonlySet<Copy>, ReadonlySet<Copy>];
  readonly side: Side;
}): void {
  const { base, wentBack, into, from, merged, removed, side } = options;
  const problem = loadProblem(merged);
  if (problem) fail(`the merged world doesn't load: ${problem}`);
  const [ours, theirs, now] = [into, from, merged].map(textsIn) as [
    Set<string>,
    Set<string>,
    Set<string>,
  ];
  const gone = (text: string) => !now.has(text) && !waiting(merged).has(text);
  // Only the other version's writer can have taken it out. One that is listed
  // is also refused by writing over it where it stood there.
  for (const [world, by, against] of [
    [into, removed[other(side)], from],
    [from, removed[side], into],
  ] as const) {
    // From an older base, a dismissal that one side has stands, though the
    // other had taken it back (`docs/rebuild/history.md`, the known limits).
    const dismissed = wentBack ? endedAs("dismissed", against) : new Set();
    for (const copy of copiesIn(world))
      if (
        gone(textOf(copy)) &&
        !by.has(copy) &&
        !by.has(`placed ${textOf(copy)}`) &&
        !(copy.startsWith("listed ") && dismissed.has(textOf(copy)))
      )
        fail(`${copy} is lost, and nobody took it out`);
  }
  const known = new Set([
    ...ours,
    ...theirs,
    ...waiting(into),
    ...waiting(from),
    // From an older base, what both took out since can be listed again.
    ...(wentBack ? textsIn(base) : []),
  ]);
  for (const text of now)
    if (!known.has(text))
      fail(`${text} is back, though it was gone or settled in both`);
  // An older text never replaces a newer one.
  for (const [name, { key, parts }] of merged) {
    if (isConflictKey(key)) continue;
    const [was, a, b] = [base, into, from].map((w) => w.get(name)?.parts);
    if (!was || !a || !b) continue;
    for (const [part, says] of parts) {
      if (!/^(block:|title$|field:title$)/.test(part)) continue;
      const [old, left, right] = [was.get(part), a.get(part), b.get(part)];
      if (left === undefined || right === undefined) continue;
      const newer = same(right, old) ? left : right;
      if (!same(says, newer))
        fail(`${name} ${part} has an older text in place of a newer one`);
    }
  }
}

// ------------------------------------------------------------------ Trials

export interface MergeTrialOptions {
  /** A new world's storage; without it, the rule alone is tried. */
  readonly open?: () => Promise<StorageAdapter>;
  readonly only?: readonly Act[];
}

async function outcomeOf(
  steps: readonly Step[],
  { open }: MergeTrialOptions,
): Promise<{ readonly stats: MergeStats } | { readonly failure: string }> {
  try {
    const start = worldOf(mergeable(stateOfWorld(baseWorld())));
    const pair = open ? await storedPair(await open(), start) : rulePair(start);
    return { stats: await run(pair, steps) };
  } catch (error) {
    if (error instanceof TrialError) return { failure: error.message };
    return {
      failure:
        error instanceof Error ? (error.stack ?? error.message) : `${error}`,
    };
  }
}

/** One seeded run. Throws with the seed and the shortest failing sequence. */
export async function mergeTrial(
  seed: number,
  length: number,
  options: MergeTrialOptions = {},
): Promise<MergeStats> {
  const steps = stepsFrom(seed, length, options.only);
  const outcome = await outcomeOf(steps, options);
  if ("stats" in outcome) return outcome.stats;
  const kept = await reduceLater(
    steps,
    async (some) => "failure" in (await outcomeOf(some, options)),
  );
  const again = await outcomeOf(kept, options);
  throw new Error(
    `seed ${seed}, ${length} steps: ${"failure" in again ? again.failure : outcome.failure}\n` +
      `${kept.length} steps are enough:\n${printSteps(kept)}\n`,
  );
}
