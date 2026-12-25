/**
 * Long random runs of Main, a version started from it and a third started
 * from that one, and what must hold after each merge between two of them
 * (docs/rebuild/history.md, "Worldlines"). The steps are those of sync's
 * three-device runs. `modelled` tries how versions combine and which base
 * counts, fast enough for thousands of seeds. `stored` does the same through
 * the app's own storage, undo and restore.
 *
 * A run keeps for itself which texts each version's writer took out. So a
 * merge that starts from the wrong base is noticed: it takes a text for one
 * that the other version deleted, and nobody did.
 */

import type { ResultAsync } from "neverthrow";
import { branchesAnnotationId } from "../app/passages-model";
import type { HistoryEntry, RecordChange } from "../storage/change-log";
import { recordedAs } from "../storage/origin";
import type { StorageAdapter } from "../storage/types";
import {
  basesOf,
  broughtId,
  doubted,
  goesBack,
  isBrought,
  MAIN,
  type MergeBase,
  reaches,
  type VersionList,
  type WorldVersion,
  withBase,
} from "../storage/versions";
import {
  type Ended,
  isConflictKey,
  isSettled,
  listedKey,
  readConflict,
  sameText,
} from "../sync/combine/conflicts";
import { openConflict, placeOf } from "../sync/combine/merge";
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
  type Held,
  nameOf,
  type RecordName,
  recordOf,
  replay,
  same,
  stateOfWorld,
  type World,
  worldOf,
} from "../sync/combine/world";
import { agreedBase, withSettledByBoth } from "./agreed";
import { doubtBases, type Reach, reachOfRestore } from "./bases";
import {
  type Around,
  aroundChange,
  bringChange,
  bringProblem,
  combineChange,
} from "./bring";
import { combineVersions, mergeProblem, mergeVersion } from "./merge";
import { readingsBack } from "./passages";
import {
  endsAgain,
  isContentPart,
  listAgain,
  relist,
  restoreMoment,
  rootOf,
  settledBy,
  undoChange,
} from "./undo";
import { makeMain, mergeable, restoreWorld } from "./world";

type Side = 0 | 1 | 2;
/** Each but the first is started from the one before it. */
const SIDES = [MAIN, "version", "branch"] as const;
/** A version that was started from another. */
type Child = 1 | 2;

const each = <T>(make: (side: Side) => T): [T, T, T] => [
  make(0),
  make(1),
  make(2),
];

/** The versions, however they are kept. */
interface Kept {
  /**
   * Starts `child` from what its source says now, or said right after change
   * `at`. One that wrote nothing is no moment, so that is as now.
   */
  start(child: Child, at?: string): Promise<void>;
  /** What each says now. */
  worlds(): Promise<[World, World, World]>;
  /** What the next merge between `child` and its source starts from. */
  base(child: Child): Promise<World>;
  write(side: Side, next: World, at: number, change: string): Promise<void>;
  /** Takes `change` back. Gives the change that did, if anything did. */
  undo(side: Side, change: string, at: number): Promise<string | null>;
  /**
   * Back to right after change `to` of version `of`, itself or another. Null
   * when `to` wrote nothing, so the log has no such moment.
   */
  restore(side: Side, of: Side, to: string, at: number): Promise<string | null>;
  /** Takes one document back to right after `to`, if it can. */
  restoreDocument(
    side: Side,
    to: string,
    document: string,
    at: number,
  ): Promise<string | null>;
  /** Brings `from`'s changes into `side`. Gives the merge's change. */
  merge(side: Side, from: Side, at: number): Promise<string>;
  /**
   * Brings what `changes` of `from` did into `side`, as if they were one. Null
   * when the app refuses it, and then nothing has changed.
   */
  bring(
    side: Side,
    from: Side,
    changes: readonly string[],
    at: number,
  ): Promise<Brought | null>;
  /** Makes Main say what `from` says. */
  makeMain(from: Child, at: number): Promise<string>;
}

interface Brought {
  /** Null when there was nothing to write. */
  readonly change: string | null;
  /** What several changes, taken as one, did in their version. */
  readonly around?: Around;
}

/** What a change did where it was made: its version before and after it. */
interface Wrote {
  readonly side: Side;
  readonly before: World;
  readonly after: World;
}

// ------------------------------------------------------------------ The rule

function modelled(start: World): Kept {
  const worlds = each(() => start);
  const logs = each((): HistoryEntry[] => []);
  /** Of each base. */
  const states = new Map<string, World>();
  /** What a side said right after each change. */
  const after = each(() => new Map<string, World>());
  let seq = 0;
  /** Where a brought change was made, and as which. */
  const origins = new Map<string, readonly [Side, readonly string[]]>();
  const starts: Record<string, number> = {};
  const begun: [World, World] = [start, start];
  let versions = [MAIN].map(
    (id): WorldVersion => ({
      id,
      name: id,
      archived: false,
      note: null,
      base: null,
      createdAt: 1,
      updatedAt: 1,
    }),
  );
  const save = (side: Side, next: World, at: number, change: string) => {
    const records: RecordChange[] = changesBetween(worlds[side], next);
    if (records.length === 0) {
      after[side].set(change, worlds[side]);
      return;
    }
    logs[side].push({
      kind: "edit",
      device: "device",
      seq: ++seq,
      change,
      version: SIDES[side],
      at,
      records,
      links: [],
    });
    // Storage keeps nothing of what a merge remembers as deleted (`lost`).
    worlds[side] = new Map(
      [...next].map(([name, { collection, key, at, parts }]) => [
        name,
        { collection, key, at, parts },
      ]),
    );
    after[side].set(change, worlds[side]);
  };
  /** Which bases are in doubt is the app's own rule. */
  const doubt = (side: Side, reach: Reach, but?: Child) => {
    const list: VersionList = {
      active: SIDES[side],
      versions: versions.filter((_, index) => index !== but),
      moments: [],
      dropped: null,
      sources: { [SIDES[1]]: SIDES[0], [SIDES[2]]: SIDES[1] },
      starts,
    };
    for (const write of doubtBases(list, reach))
      if (write.kind === "doubtBases")
        versions = versions.map((version) =>
          write.versions.includes(version.id)
            ? (doubted(version, write.after, starts[version.id] ?? 0, 1) ??
              version)
            : version,
        );
  };
  /** `next` with the texts listed that going to it from `was` leaves nowhere. */
  const relistIn = (next: Map<RecordName, Held>, was: World, at: number) => {
    const conflicts = [...next.values()].filter(({ key }) =>
      isConflictKey(key),
    );
    for (const [key, data] of listAgain(conflicts, was, next)) {
      const name = nameOf("annotations", key);
      const held = next.get(name) as Held;
      next.set(name, {
        ...held,
        at,
        parts: new Map(held.parts).set("data", data),
      });
    }
    return next;
  };
  const setBase = (child: Child, side: Side, change: string, state: World) => {
    const base: MergeBase = { change, into: SIDES[side], seq: seq + 1 };
    versions = versions.map((version, index) =>
      index === child ? withBase(version, base, 1) : version,
    );
    states.set(change, state);
  };
  const base = (child: Child) => {
    const bases = basesOf(versions[child] as WorldVersion);
    return agreedBase(
      bases.map((base) =>
        base === "start"
          ? (begun[child - 1] as World)
          : (states.get(base.change) as World),
      ),
      [worlds[child], worlds[child - 1] as World],
    );
  };
  /** Where a change stands in the log; null when it wrote nothing. */
  const seqOf = (side: Side, change: string) =>
    logs[side].find((entry) => entry.change === change)?.seq ?? null;
  return {
    async start(child, at) {
      const id = SIDES[child] as string;
      const source = (child - 1) as Side;
      const from = at === undefined ? null : seqOf(source, at);
      const since = logs[source].filter((made) => made.seq > (from ?? seq));
      const isBack = goesBack(
        since.map(({ change }) => ({ id: change, label: labelOf(change) })),
        labelOf,
      );
      starts[id] = ++seq;
      versions = [
        ...versions,
        {
          ...(versions[0] as WorldVersion),
          id,
          ...(isBack ? { startInDoubt: true as const } : {}),
        },
      ];
      worlds[child] =
        (from !== null && at !== undefined && after[source].get(at)) ||
        (worlds[source] as World);
      begun[child - 1] = worlds[child];
    },
    worlds: async () => [...worlds],
    base: async (child) => base(child),
    async write(side, next, at, change) {
      save(side, next, at, change);
    },
    async undo(side, change, at) {
      const own = { landed: logs[side], unsent: [] };
      const entry = logs[side].find((made) => made.change === change);
      if (!entry || isUndone(change, logs[side])) return null;
      const next = new Map(undoEntry(worlds[side], entry, at));
      for (const [key, changed] of settledBy([entry])) {
        const name = nameOf("annotations", key);
        const held = next.get(name);
        if (!held) continue;
        const ends = endsAgain(held, changed, [entry], worlds[side], next);
        const data = relist(held.parts.get("data") ?? null, ends);
        if (data)
          next.set(name, {
            ...held,
            at,
            parts: new Map(held.parts).set("data", data),
          });
      }
      const root = rootOf(change);
      if (!isEdit(root)) relistIn(next, worlds[side], at);
      if (loadProblem(next, worlds[side]) !== null) return null;
      if (changesBetween(worlds[side], next).length === 0) return null;
      const first = seqOf(side, root);
      doubt(
        side,
        !reaches(root, labelOf(root))
          ? "edit"
          : first === null
            ? "unknown"
            : first - 1,
      );
      const undo = undoOf(change, own);
      save(side, next, at, undo);
      return undo;
    },
    async restore(side, of, to, at) {
      const [then, seq] = [after[of].get(to), seqOf(of, to)];
      if (!then || seq === null) return null;
      const next = withConflicts(then, worlds[side]);
      relistIn(next, worlds[side], at);
      doubt(side, of === side ? seq : "unknown");
      save(side, next, at, `restore-${at}`);
      return `restore-${at}`;
    },
    async restoreDocument(side, to, document, at) {
      const [now, then] = [worlds[side], after[side].get(to)];
      const back = then && documentBack(now, then, document, at);
      const next = back && relistIn(new Map(back), now, at);
      if (!next || loadProblem(next, now) !== null) return null;
      const changes = changesBetween(now, next);
      if (changes.length === 0) return null;
      const json = (world: World, name: ReturnType<typeof nameOf>) => {
        const held = world.get(name);
        return held && recordOf(held);
      };
      const records = changes.map(({ collection, key }) => {
        const name = nameOf(collection, key);
        const [current, after] = [json(now, name), json(next, name)];
        return { collection, key, current, next: after };
      });
      doubt(
        side,
        reachOfRestore(seqOf(side, to), records, (...of) =>
          json(then, nameOf(...of)),
        ),
      );
      save(side, next, at, `document-${at}`);
      return `document-${at}`;
    },
    async merge(side, other, at) {
      const change = `merge-${at}`;
      const [into, from] = [worlds[side], worlds[other]];
      const child = Math.max(side, other) as Child;
      const began = base(child);
      const merged = combineVersions({
        base: began,
        change,
        into,
        intoId: SIDES[side],
        from,
        fromId: SIDES[other],
        now: at,
      });
      const problem = mergeProblem(merged, into, from);
      if (problem) fail(`the merge was refused: ${problem}`);
      if (
        basesOf(versions[child] as WorldVersion).length !== 1 ||
        changesBetween(began, from).length > 0
      )
        setBase(child, side, change, from);
      save(side, merged, at, change);
      return change;
    },
    async bring(side, other, asked, at) {
      const [from, changes] = origins.get(asked[0] as string) ?? [other, asked];
      if (from === side) return null;
      const all = new Set(changes);
      const log = logs[from];
      const places = log.flatMap(({ change }, n) =>
        all.has(change) ? [n] : [],
      );
      const [first, last] = [places[0], places.at(-1)];
      if (first === undefined || last === undefined) return null;
      const began = from === 0 ? start : (begun[from - 1] as World);
      const around = aroundChange(
        replay(began, log.slice(0, first)),
        log.slice(first, last + 1),
        (entry) => all.has(entry.change),
      );
      if (!around) return fail("the log doesn't lead to the change");
      const brought = changes[0] as string;
      const change = broughtId(`${at}`, brought);
      const into = worlds[side];
      const merged = combineChange({
        around,
        from: { version: SIDES[from], change: brought },
        into,
        intoId: SIDES[side],
        change,
        now: at,
      });
      if (bringProblem(merged, into, around) !== null) return null;
      const wrote = changesBetween(into, merged).length > 0;
      if (wrote) save(side, merged, at, change);
      origins.set(change, [from, changes]);
      return { change: wrote ? change : null, around };
    },
    async makeMain(from, at) {
      const change = `main-${at}`;
      const agreed = withSettledByBoth(base(1), [worlds[0], worlds[1]]);
      // Of the pair itself, the base set now takes the place of the others.
      doubt(0, "unknown", from);
      if (from === 1)
        setBase(1, 0, change, withConflicts(worlds[from], agreed));
      const next = withConflicts(worlds[from], worlds[0]);
      save(0, relistIn(next, worlds[0], at), at, change);
      return change;
    },
  };
}

/** `now` with what one document says as `then` had it (`restoreMoment`). */
function documentBack(
  now: World,
  then: World,
  document: string,
  at: number,
): World | null {
  const name = nameOf("documents", document);
  const [held, older] = [now.get(name), then.get(name)];
  if (!held || !older) return null;
  const parts = new Map(
    [...held.parts].filter(([part]) => !isContentPart(part)),
  );
  for (const [part, value] of older.parts)
    if (isContentPart(part)) parts.set(part, value);
  const next = new Map(now);
  next.set(name, { ...held, at, parts });
  const key = branchesAnnotationId(document);
  const passages = nameOf("annotations", key);
  const [was, before] = [now.get(passages), then.get(passages)];
  const back = readingsBack(
    before?.parts ?? new Map(),
    was?.parts ?? new Map(),
    parts,
  );
  if (back.size > 0)
    next.set(passages, {
      collection: "annotations",
      key,
      at,
      parts: new Map(back),
    });
  // AI text that comes back is waiting again.
  for (const part of older.parts.keys()) {
    if (!part.startsWith("children:") || held.parts.has(part)) continue;
    const record = nameOf("annotations", part.slice("children:".length));
    const waited = then.get(record);
    if (waited) next.set(record, waited);
  }
  return next;
}

/** `world`, with the conflicts of `now`: only settling one changes it. */
function withConflicts(world: World, now: World): Map<RecordName, Held> {
  const next = new Map(withoutConflicts(world));
  for (const [name, held] of now)
    if (isConflictKey(held.key)) next.set(name, held);
  return next;
}

/** What the app would label a change of the model's (`REACHING`). */
const labelOf = (change: string) =>
  ({
    merge: "mergeVersion",
    restore: "restoreWorld",
    main: "useAsMain",
    document: "restoreText",
  })[/^(\w+)-\d+$/.exec(change)?.[1] ?? ""] ?? null;

/** Whether a change is a writer's, and not one of the whole world. */
const isEdit = (change: string) => /^c\d+$/.test(change);

/** Whether a change can be brought across by itself, by what it is. */
const isBringable = (change: string) =>
  isBrought(change) || isEdit(rootOf(change));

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
export async function stored(
  storage: StorageAdapter,
  start: World,
): Promise<Kept> {
  const { versions, history, sync } = storage;
  const open = async (side: Side) => {
    const { device, last, version } = await value(sync.place());
    if (version !== SIDES[side])
      await value(versions.open(SIDES[side], { device, seq: last, version }));
  };
  await value(storage.batch(writesBetween(new Map(), start)));
  const state = async (side: Side) => {
    const found = await value(versions.state(SIDES[side]));
    // One that isn't started yet says what Main began with.
    return found ? worldOf(mergeable(found)) : start;
  };
  /** The last entry of a change. One that wrote nothing has none. */
  const entryOf = async (side: Side, change: string) =>
    (await value(history.entries(change, SIDES[side]))).at(-1);
  let renames = 0;
  return {
    async start(child, at) {
      const source = (child - 1) as Side;
      const seq = at && (await entryOf(source, at))?.seq;
      await value(
        versions.create({
          id: SIDES[child],
          name: SIDES[child],
          from: { version: SIDES[source], ...(seq ? { seq } : {}) },
        }),
      );
    },
    worlds: async () => [await state(0), await state(1), await state(2)],
    async base(child) {
      const found = await value(versions.bases(SIDES[child]));
      return found
        ? agreedBase(
            found.map((each) => worldOf(mergeable(each))),
            [await state(child), await state((child - 1) as Side)],
          )
        : fail("a base is gone");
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
    async restore(side, of, to, at) {
      await open(side);
      const found = await entryOf(of, to);
      if (!found) return null;
      const moment = { version: SIDES[of], seq: found.seq };
      const hooks = { now: () => at, newId: () => `restore-${at}` };
      await value(restoreWorld(storage, moment, hooks));
      return `world/restore-${at}`;
    },
    async restoreDocument(side, to, document, at) {
      await open(side);
      const entry = await entryOf(side, to);
      if (!entry) return null;
      const hooks = { now: () => at, newId: () => `document-${at}` };
      return restoreMoment(storage, { document, entry }, hooks).match(
        ({ outcome, change }) => (outcome === "undone" ? change : null),
        (error) =>
          error.kind === "refused"
            ? null
            : fail(`unexpected: ${JSON.stringify(error)}`),
      );
    },
    async merge(side, from, at) {
      await open(side);
      // A copied browser profile gives this device's log another ID.
      if (at % 30 === 0) {
        const { device: was, last } = await value(sync.place());
        const device = `renamed-${++renames}`;
        await value(sync.rename({ was, device, after: last - 1 }));
      }
      const hooks = { now: () => at, newId: () => `merge-${at}` };
      await value(mergeVersion(storage, SIDES[from], hooks));
      return `world/merge-${at}`;
    },
    async bring(side, from, [change], at) {
      await open(side);
      // Each is by itself here: `bring.test.ts` has one with others in between.
      const source = { version: SIDES[from], change: change as string };
      const hooks = { now: () => at, newId: () => `${at}` };
      const done = await bringChange(storage, source, hooks);
      return done.match(
        ({ change }) => ({ change }),
        (error) =>
          error.kind === "blocked"
            ? null
            : fail(`unexpected: ${JSON.stringify(error)}`),
      );
    },
    async makeMain(from, at) {
      await open(0);
      const hooks = { now: () => at, newId: () => `main-${at}` };
      await value(makeMain(storage, SIDES[from], hooks));
      return `world/main-${at}`;
    },
  };
}

// ------------------------------------------------------------------ A run

export interface MergeStats {
  /** Changes written in the versions. */
  edits: number;
  merges: number;
  /** Merges, and what they brought, taken back by an undo or a restore. */
  undone: number;
  /** Single changes brought across, refused, and taken back by an undo. */
  brought: number;
  refused: number;
  broughtUndone: number;
  /** Conflicts open after the first merge, which has the most to combine. */
  first: number;
  /** The first merges that listed any. */
  listing: number;
  /** Conflicts open in Main at the end, settled ones left out. */
  open: number;
}

const TALK: ReadonlySet<string> = new Set(["reply", "answer", "topic"]);

const openIn = (world: World) =>
  [...world.values()].filter((held) => openConflict(held, world)).length;

/** A text where a side has it: in place, or listed in an open conflict. */
type Copy = `${"placed" | "listed"} ${string}`;
const textOf = (copy: string) => copy.slice(copy.indexOf(" ") + 1);

/**
 * What was taken out: a copy, or the `spare` listing of a text that stood in
 * place. Who dismisses that refuses nothing, and still has the text.
 */
type Taken = Copy | `spare ${string}`;
/** Whether a side that says `copies` has again what was taken out. */
const isBack = (copies: ReadonlySet<Copy>, taken: Taken) =>
  copies.has(
    (taken.startsWith("spare ") ? `listed ${textOf(taken)}` : taken) as Copy,
  );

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

/**
 * The other sides something was taken out by, before a merge took it out
 * here: the one whose writer did it, and any it came through. None where this
 * side's own writer did.
 */
type Through = ReadonlySet<Side>;
const OWN: Through = new Set();

/** A record deleted whole, with the texts it said then: no others went. */
interface Deleted {
  readonly through: Through;
  readonly said: ReadonlySet<string>;
}

/** What was taken out of a side, as of some moment. */
type Cut = ReadonlyMap<Taken, Through>;

/**
 * Whether merging a side that lacks `what` may take it from `side`. Not where
 * it went from `side` first: that has it again, so its writer went back on it.
 */
const mayTake = <T>(by: ReadonlyMap<T, Through>, what: T, side: Side) =>
  by.get(what)?.has(side) === false;

/** `through`, once `to` says what `from` did. */
const passed = (through: Through, from: Side, to: Side): Through => {
  const next = new Set(through).add(from);
  next.delete(to);
  return next;
};

/** A change a side has. */
interface Done {
  readonly change: string;
  /** What the writer had cut before the change, and right after it. */
  readonly cut: readonly [before: Cut, after: Cut];
  /** What its version had right after it. */
  readonly said: ReadonlySet<Copy>;
  /** Of a merge: the texts it brought. */
  readonly brought?: ReadonlySet<Copy>;
  /** Of the writer's own: the listings it settled (`listingsOf`), and how. */
  readonly settled?: ReadonlyMap<string, Ended>;
}

/** Not the undoing of one, which has what the first one brought. */
const isFirst = ({ change }: Done) => rootOf(change) === change;

async function run(
  pair: Kept,
  steps: readonly Step[],
  /** Whether the versions start only shortly before they first meet. */
  late: boolean,
): Promise<MergeStats> {
  const stats = {
    edits: 0,
    merges: 0,
    undone: 0,
    brought: 0,
    refused: 0,
    broughtUndone: 0,
    first: 0,
    listing: 0,
    open: 0,
  };
  /** The texts taken out of each side on purpose. */
  const removed = each(() => new Map<Taken, Through>());
  const clearBack = (side: Side, is: ReadonlySet<Copy>) => {
    for (const taken of removed[side].keys())
      if (isBack(is, taken)) removed[side].delete(taken);
  };
  /** The records each side's writer deleted whole, or a merge did for one. */
  const deleted = each(() => new Map<string, Deleted>());
  const noteDeleted = (
    side: Side,
    before: World,
    by: (name: RecordName) => Deleted | undefined = (name) => ({
      through: OWN,
      said: new Set(textsOf([...(before.get(name)?.parts ?? [])])),
    }),
  ) => {
    for (const name of before.keys()) {
      const gone = now(side).has(name) ? undefined : by(name);
      if (gone) deleted[side].set(name, gone);
    }
    for (const name of now(side).keys()) deleted[side].delete(name);
  };
  const done = each((): Done[] => []);
  /** By change, also by each that brought it. The trial's own record. */
  const wrote = new Map<string, Wrote>();
  /** Whether a version has gone back, which puts bases in doubt. */
  let wentBack = false;
  let worlds = await pair.worlds();
  const now = (side: Side) => worlds[side];
  const noteDone = (side: Side, made: Omit<Done, "said">) =>
    done[side].push({ ...made, said: copiesIn(now(side)) });
  const read = async () => {
    worlds = await pair.worlds();
  };
  /** Notes what went from a side that said `before`, but for `given`. */
  const note = (
    side: Side,
    before: World,
    given: ReadonlySet<Copy>,
    /** Whom a merge had it from; otherwise the side's own writer did it. */
    from?: Side,
  ) => {
    const [was, is] = [copiesIn(before), copiesIn(now(side))];
    for (const copy of was) {
      if (is.has(copy) || given.has(copy)) continue;
      const text = textOf(copy);
      const spare: Taken = `spare ${text}`;
      const theirs = from === undefined ? undefined : removed[from];
      const taken =
        copy.startsWith("listed ") &&
        (is.has(`placed ${text}`) || (theirs?.has(spare) && !theirs.has(copy)))
          ? spare
          : copy;
      removed[side].set(
        taken,
        from === undefined
          ? OWN
          : passed(theirs?.get(copy) ?? theirs?.get(spare) ?? OWN, from, side),
      );
      // Its writer settled the listing and then wrote over the text too.
      const over = theirs?.get(`placed ${text}`);
      if (
        from !== undefined &&
        taken === spare &&
        over &&
        !is.has(`placed ${text}`)
      )
        removed[side].set(`placed ${text}`, passed(over, from, side));
    }
    clearBack(side, is);
  };

  /** Notes a change that `changed`, as a merge, brought the other's texts. */
  const joined = (
    side: Side,
    other: Side,
    before: World,
    change: string,
    base: World,
  ) => {
    const had = copiesIn(before);
    const has = textsIn(now(side));
    const cut = new Map(removed[side]);
    // One that a merge took from its place and listed wasn't taken out. One
    // that was listed before is there still, whoever took it from its place.
    // And one that the other's writer dismissed is off the list, though the
    // same words are in place.
    const isListed = (copy: Copy) =>
      has.has(textOf(copy)) &&
      !(
        (copy.startsWith("listed ") || had.has(`listed ${textOf(copy)}`)) &&
        (mayTake(removed[other], copy, side) ||
          (copy.startsWith("listed ") &&
            mayTake(removed[other], `spare ${textOf(copy)}`, side)))
      );
    note(side, before, new Set([...had].filter(isListed)), other);
    // Two versions' writers can each have taken out the same one. It counts as
    // taken out for a third unless both ways lead through that.
    for (const [copy, through] of removed[side]) {
      const theirs = removed[other].get(copy);
      if (through === OWN || !theirs) continue;
      const way = passed(theirs, other, side);
      removed[side].set(copy, new Set([...through].filter((s) => way.has(s))));
    }
    for (const copy of removed[side].keys())
      if (
        copy.startsWith("listed ") &&
        settledApart(base, [before, now(other)], textOf(copy))
      )
        removed[side].set(copy, new Set());
    noteDone(side, {
      change,
      cut: [cut, new Map(removed[side])],
      brought: new Set([...copiesIn(now(side))].filter((c) => !had.has(c))),
    });
  };
  const merge = async (side: Side, other: Side, at: number) => {
    const [into, from] = [now(side), now(other)];
    const base = await pair.base(Math.max(side, other) as Child);
    const change = await pair.merge(side, other, at);
    await read();
    const merged = now(side);
    if (changesBetween(from, now(other)).length > 0)
      fail("a merge changed the version it brought in");
    checkMerge({
      base,
      wentBack,
      into,
      from,
      merged,
      sides: { into: side, from: other },
      cutInto: removed[side],
      cutFrom: removed[other],
      deletedInto: deleted[side],
      deletedFrom: deleted[other],
    });
    joined(side, other, into, change, base);
    noteDeleted(side, into, (name) => {
      const gone = deleted[other].get(name);
      return gone && { ...gone, through: passed(gone.through, other, side) };
    });
    if (stats.merges++ === 0) {
      stats.first = openIn(merged);
      stats.listing = stats.first > 0 ? 1 : 0;
    }
    // Nothing has changed since, so there is nothing to bring.
    await pair.merge(side, other, at + 1);
    await read();
    if (changesBetween(merged, now(side)).length > 0)
      fail("the same merge, made twice, wrote something the second time");
  };
  /**
   * Notes that a side went back to when `cut` was cut from it, past `since`.
   * Going back cuts nothing, whoever had written it: what went from here stays
   * wherever else it is.
   */
  const wentTo = (
    side: Side,
    before: World,
    cut: Cut,
    since: readonly Done[],
  ) => {
    const had = new Map(removed[side]);
    const is = copiesIn(now(side));
    clearBack(side, is);
    // What this side's own writer took out too stays theirs.
    for (const [copy, through] of cut)
      if (!isBack(is, copy) && had.get(copy) !== OWN)
        removed[side].set(copy, through);
    wentBack = true;
    noteDeleted(side, before, () => undefined);
    if (since.some(({ brought }) => brought)) stats.undone++;
  };
  /**
   * Notes the texts the writer settled after a merge that is now undone, while
   * that merge listed the same words once more. They were still listed then,
   * so only now are they off the list. Who took one, or still has it in place,
   * refused only the spare listing.
   */
  const noteSettledSince = (
    side: Side,
    before: World,
    since: readonly Done[],
  ) => {
    const settled = new Map(since.flatMap((made) => [...(made.settled ?? [])]));
    const is = copiesIn(now(side));
    for (const copy of copiesIn(before)) {
      if (!copy.startsWith("listed ") || is.has(copy)) continue;
      const text = textOf(copy);
      const how = listingsOf(now(side), text).flatMap(({ id, ended }) =>
        isSettled(ended) ? (settled.get(id) ?? []) : [],
      );
      if (how.length === 0) continue;
      const refused = how.includes("dismissed") && !is.has(`placed ${text}`);
      removed[side].set(refused ? copy : `spare ${text}`, OWN);
    }
  };
  /** What `from` had cut, for `to` that now says the same. */
  const cutOf = (from: Side, to: Side, cut: Cut): Cut =>
    new Map(
      [...cut].map(([copy, through]) => [copy, passed(through, from, to)]),
    );
  const undo = async (side: Side, target: Done | undefined, at: number) => {
    if (!target) return;
    const before = now(side);
    const had = new Map(removed[side]);
    const change = await pair.undo(side, target.change, at);
    if (change === null) return;
    await read();
    const root = rootOf(change);
    if (isEdit(root)) noteDeleted(side, before);
    else noteDeleted(side, before, () => undefined);
    if (isEdit(root)) {
      note(side, before, new Set());
      wrote.set(change, { side, before, after: now(side) });
    } else {
      const first = done[side].findIndex((made) => made.change === root);
      // An undo that is undone in turn does the change again.
      const undos = change.slice(0, -root.length).match(/undo\//g);
      const again = (undos?.length ?? 0) % 2 === 0;
      const since = done[side].slice(first);
      const [asBefore, asMade] = (since[0] as Done).cut;
      // Doing it again goes back to right before it was undone, with what the
      // writer had taken off the list by then. That is all it leaves settled.
      const settled = [...target.cut[0]].filter(
        ([copy]) => !copy.startsWith("placed "),
      );
      const cut = again ? new Map([...asMade, ...settled]) : asBefore;
      wentTo(side, before, cut, since.filter(isFirst));
      if (!again) noteSettledSince(side, before, since.slice(1));
      if (isBrought(root)) stats.broughtUndone++;
    }
    const { settled: _, ...first } = target;
    noteDone(side, {
      ...first,
      change,
      cut: [had, new Map(removed[side])],
      ...(isEdit(root) ? { settled: settledIn(before, now(side)) } : {}),
    });
  };

  /**
   * Brings one change of `other`'s last few, or in the model also two or three
   * with others between them. To the version it is an edit like its own.
   */
  const bring = async (side: Side, other: Side, { pick }: Step, at: number) => {
    const able = done[other].filter(({ change }) => isBringable(change));
    const recent = able.slice(-PAST);
    const first = choose(recent, pick[0]);
    if (!first) return;
    const others =
      pick[2] % 3 === 0 ? recent.filter((_, n) => n % 2 === 0) : [];
    const changes = isBrought(first.change)
      ? [first]
      : [
          first,
          ...others.filter((made) => made !== first && !isBrought(made.change)),
        ];
    const names = changes.map(({ change }) => change);
    const [before, from] = [now(side), now(other)];
    const cut = new Map(removed[side]);
    const made = await pair.bring(side, other, names, at);
    await read();
    if (changesBetween(from, now(other)).length > 0)
      fail("bringing a change across changed the version it is from");
    if (!made?.change) {
      if (changesBetween(before, now(side)).length > 0)
        fail("a change that wasn't brought wrote something");
      if (!made) stats.refused++;
      return;
    }
    stats.brought++;
    const origin = wrote.get(first.change);
    if (!origin) return fail(`${first.change} was brought, and never written`);
    if (origin.side === side) fail("a change came back to where it was made");
    // Several can only be told apart from what came between by the rule itself.
    const did: Wrote =
      changes.length > 1 && made.around
        ? { ...origin, ...made.around }
        : origin;
    checkBring(before, now(side), did);
    wrote.set(made.change, did);
    note(side, before, new Set());
    noteDeleted(side, before);
    const had = copiesIn(before);
    noteDone(side, {
      change: made.change,
      cut: [cut, new Map(removed[side])],
      brought: new Set([...copiesIn(now(side))].filter((c) => !had.has(c))),
    });
    const once = now(side);
    const twice = await pair.bring(side, other, names, at + 1);
    await read();
    // Where this version had some of what the change adds in another order, the
    // second time can settle on the change's.
    const more = changesBetween(once, now(side)).flatMap(({ parts }) => parts);
    if (more.some(({ before, after }) => !isReordered(before, after)))
      fail("the same change, brought twice, wrote something the second time");
    if ((twice?.change != null) !== more.length > 0)
      fail("a change was made that wrote nothing, or the other way round");
  };

  const last = steps.at(-1)?.id ?? 0;
  /** How many of the versions have started. */
  let started = 0;
  /** Every other one from a moment that its source may have gone back past. */
  const startTo = async (count: number, pick?: number) => {
    for (; started < count; started++) {
      const past = pick !== undefined && pick % 2 === 0;
      const to = past
        ? choose((done[started] as Done[]).slice(-PAST), pick >> 1)
        : undefined;
      await pair.start((started + 1) as Child, to?.change);
    }
    await read();
  };
  if (!late) await startTo(2);
  for (const step of steps) {
    const { id, act, device, pick } = step;
    const through = (id - 100) / (last - 100);
    if (started < 2 && through > 0.66)
      await startTo(through > 0.68 ? 2 : 1, pick[1]);
    if (device > started) continue;
    const side = device as Side;
    const at = 1000 + id * 10;
    const before = now(side);
    // Most of a run is written before the versions first meet.
    const meeting = id > 100 + (last - 100) * 0.7;
    const recent = done[side].slice(-PAST);
    if (act === "send") {
      // From any other version, also one it can't be merged with.
      const other = ((side + 1 + (pick[1] % 2)) % 3) as Side;
      if (other <= started && (meeting || pick[2] % 4 === 0))
        await bring(side, other, step, at);
    } else if (act === "sync") {
      // The one in the middle meets both others.
      const other = side === 1 ? (pick[2] % 2 === 0 ? 0 : 2) : 1;
      if (meeting) await merge(side, other, at);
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
      const from = pick[2] % 2 === 0 ? 1 : 2;
      const was = now(0);
      const cut = new Map(removed[0]);
      const change = await pair.makeMain(from, at);
      await read();
      const had = copiesIn(was);
      wentTo(0, was, cutOf(from, 0, removed[from]), []);
      noteDone(0, {
        change,
        cut: [cut, new Map(removed[0])],
        brought: new Set([...copiesIn(now(0))].filter((c) => !had.has(c))),
      });
    } else if (act === "restore" || act === "arrive") {
      // Of itself, or of another version.
      const of = (
        act === "restore" ? side : (side + 1 + (pick[1] % 2)) % 3
      ) as Side;
      if (of !== side && (!meeting || pick[2] % 3 !== 0)) continue;
      const to = choose(done[of].slice(-PAST), pick[0]);
      if (!to) continue;
      const cut = new Map(removed[side]);
      const then =
        of === side ? new Map(to.cut[1]) : cutOf(of, side, to.cut[1]);
      const change = await pair.restore(side, of, to.change, at);
      if (change === null) continue;
      await read();
      const since =
        of === side ? done[side].slice(done[side].indexOf(to) + 1) : [];
      wentTo(side, before, then, since.filter(isFirst));
      // What was cut since then is no longer cut. An undo leaves that be, and
      // a restore leaves a conflict settled. It also leaves a passage's
      // alternatives as they were edited since (`readingsBack`), so what stood
      // then and isn't back is still cut.
      for (const copy of removed[side].keys())
        if (copy.startsWith("placed ") && !then.has(copy))
          if (of !== side || !to.said.has(copy as Copy))
            removed[side].delete(copy);
      noteDone(side, { change, cut: [cut, new Map(removed[side])] });
    } else if (act === "pull") {
      const to = choose(recent, pick[0]);
      const documents = [...before.values()].filter(
        ({ collection }) => collection === "documents",
      );
      const document = choose(documents, pick[1])?.key;
      if (!to || !document || !meeting) continue;
      const cut = new Map(removed[side]);
      const change = await pair.restoreDocument(side, to.change, document, at);
      if (change === null) continue;
      await read();
      const since = done[side].slice(done[side].indexOf(to) + 1);
      wentTo(side, before, to.cut[1], since.filter(isFirst));
      noteDone(side, { change, cut: [cut, new Map(removed[side])] });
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
      wrote.set(change, { side, before, after: now(side) });
      stats.edits++;
      const cut = new Map(removed[side]);
      note(side, before, new Set());
      noteDeleted(side, before);
      noteDone(side, {
        change,
        cut: [cut, new Map(removed[side])],
        settled: settledIn(before, now(side)),
      });
    }
  }
  await startTo(2);
  const at = 1000 + (last + 10) * 10;
  for (const [nth, [side, other]] of (
    [
      [1, 2],
      [0, 1],
      [1, 0],
      [2, 1],
    ] as const
  ).entries())
    await merge(side, other, at + nth * 10);
  stats.open = openIn(now(0));
  return stats;
}

const endedAs = (as: Ended, world: World) =>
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

/**
 * Texts that `side` had settled and `merged` lists again, for a record that
 * `side` deleted since and that `base` has them in place in. A merge can't know
 * whether they stood there to the end, so it offers them once more.
 */
const offeredAgain = (base: World, side: World, merged: World) =>
  [...side].flatMap(([name, held]) => {
    const conflict = readConflict(held);
    if (!conflict || side.has(nameOf(conflict.collection, conflict.key)))
      return [];
    const stood = placeOf(conflict, base);
    const is = merged.get(name);
    const open = (is && openConflict(is, merged)?.texts) ?? [];
    return conflict.texts
      .filter(
        (text) =>
          (text.ended === "taken" || text.ended === "dismissed") &&
          stood !== null &&
          sameText(text, stood) &&
          open.some((again) => sameText(again, text)),
      )
      .flatMap(textsOf);
  });

/** The records that have a text in place. */
const placesOf = (world: World, text: string): RecordName[] =>
  [...withoutConflicts(world)].flatMap(([name, held]) =>
    JSON.stringify([...held.parts]).includes(text) ? [name] : [],
  );

/** The listed copies of a text, by the text and the change it came from. */
const listingsOf = (world: World, text: string) =>
  [...world].flatMap(([name, held]) =>
    (readConflict(held)?.texts ?? []).flatMap((listed) =>
      textsOf(listed).includes(text)
        ? [{ id: `${name} ${listedKey(listed)}`, ended: listed.ended }]
        : [],
    ),
  );

/** The listings that were open in `before` and settled in `after`, and how. */
const settledIn = (before: World, after: World): ReadonlyMap<string, Ended> =>
  new Map(
    [...before].flatMap(([name, held]) => {
      const is = new Map(
        readConflict(after.get(name))?.texts.map((text) => [
          listedKey(text),
          text.ended,
        ]),
      );
      return (readConflict(held)?.texts ?? []).flatMap((text) => {
        const ended = is.get(listedKey(text));
        return !text.ended && ended && isSettled(ended)
          ? [[`${name} ${listedKey(text)}`, ended] as const]
          : [];
      });
    }),
  );

/**
 * Whether every place that lists `text` in `side` is in a record its own writer
 * deleted while the text stood there too, the merge keeps it deleted, and
 * `other` had settled each of those listings. Then only a second mention of
 * what the writer deleted goes.
 */
function wentWithRecord(
  side: World,
  other: World,
  merged: World,
  deleted: ReadonlyMap<string, Deleted>,
  text: string,
): boolean {
  const settled = new Map(
    listingsOf(other, text).map(({ id, ended }) => [id, ended]),
  );
  let found = false;
  const all = [...side].every(([name, held]) => {
    const conflict = readConflict(held);
    if (!conflict) return true;
    // Open as `openConflict` has it, but with every listing of the same words.
    const isThere = placeOf(conflict, side) !== null;
    const listings = conflict.texts.filter(
      (listed) =>
        (!listed.ended || (listed.ended === "gone" && isThere)) &&
        textsOf(listed).includes(text),
    );
    if (listings.length === 0) return true;
    found = true;
    const about = nameOf(conflict.collection, conflict.key);
    const gone = deleted.get(about);
    return (
      gone?.through === OWN &&
      gone.said.has(text) &&
      !merged.has(about) &&
      listings.every((listed) =>
        isSettled(settled.get(`${name} ${listedKey(listed)}`)),
      )
    );
  });
  return found && all;
}

/**
 * Whether the same words were listed more than once, and since `base` one side
 * settled each copy that the other still lists.
 */
function settledApart(
  base: World,
  sides: readonly [World, World],
  text: string,
) {
  const [one, other] = sides.map(
    (world) => new Map(listingsOf(world, text).map((l) => [l.id, l.ended])),
  ) as [Map<string, Ended | undefined>, Map<string, Ended | undefined>];
  const was = listingsOf(base, text).filter(({ ended }) => !ended);
  return (
    was.length > 1 &&
    [one, other].every((side) => was.some(({ id }) => side.get(id))) &&
    was.every(({ id }) => one.get(id) || other.get(id)) &&
    [...one.keys(), ...other.keys()].every((id) => one.get(id) || other.get(id))
  );
}

/** Of a unit's text, where it is: the record and its part. */
const spotsOf = (world: World): ReadonlyMap<string, ReadonlySet<string>> => {
  const spots = new Map<string, Set<string>>();
  for (const [name, { key, parts }] of world)
    if (!isConflictKey(key))
      for (const [part, said] of parts)
        for (const text of textsOf(said))
          spots.set(
            text,
            (spots.get(text) ?? new Set()).add(`${name} ${part}`),
          );
  return spots;
};

/** Whether two values are lists of the same things in another order. */
const isReordered = (one: unknown, other: unknown): boolean =>
  Array.isArray(one) &&
  Array.isArray(other) &&
  same([...one].sort(), [...other].sort());

/** What must hold once a single change was brought into `into`. */
function checkBring(into: World, merged: World, did: Wrote): void {
  const problem = loadProblem(merged);
  if (problem) fail(`the world doesn't load with the change: ${problem}`);
  const [ours, now] = [copiesIn(into), textsIn(merged)];
  const placed = textsIn(withoutConflicts(merged));
  const [was, is] = [did.before, did.after].map(spotsOf) as [
    ReadonlyMap<string, ReadonlySet<string>>,
    ReadonlyMap<string, ReadonlySet<string>>,
  ];
  const spots = spotsOf(into);
  for (const copy of ours) {
    const text = textOf(copy);
    if (now.has(text)) continue;
    // Listed again once what it is about is back, as after a merge.
    if (copy.startsWith("listed ") && waiting(merged).has(text)) continue;
    // The change can only have taken it from where it stood in both. What was
    // listed stays listed, whatever the change did.
    const taken =
      copy.startsWith("placed ") &&
      !is.has(text) &&
      [...(spots.get(text) ?? [])].every((spot) => was.get(text)?.has(spot));
    if (!taken) fail(`${copy} is lost, and the change didn't take it out`);
  }
  for (const text of is.keys())
    if (!was.has(text) && !placed.has(text))
      fail(`${text} is what the change wrote, and isn't in place`);
  // And it brings nothing but itself: of what it didn't write, only what is in
  // a record it did write in.
  const wrote = new Set(
    changesBetween(did.before, did.after).map(({ collection, key }) =>
      nameOf(collection, key),
    ),
  );
  const had = textsIn(into);
  for (const text of now)
    if (
      !had.has(text) &&
      !waiting(into).has(text) &&
      !(is.has(text) && placesOf(merged, text).every((name) => wrote.has(name)))
    )
      fail(`${text} came with a change that didn't write it`);
}

/** What must hold of a merge, whatever the rule says of each part. */
function checkMerge(options: {
  readonly base: World;
  /** Whether a version has gone back, which puts bases in doubt. */
  readonly wentBack: boolean;
  readonly into: World;
  readonly from: World;
  readonly merged: World;
  readonly sides: { readonly into: Side; readonly from: Side };
  /** What was taken out of each. */
  readonly cutInto: Cut;
  readonly cutFrom: Cut;
  /** The records deleted whole from each. */
  readonly deletedInto: ReadonlyMap<string, Deleted>;
  readonly deletedFrom: ReadonlyMap<string, Deleted>;
}): void {
  const { base, wentBack, into, from, merged, cutInto, cutFrom } = options;
  const { deletedInto, deletedFrom, sides } = options;
  const problem = loadProblem(merged);
  if (problem) fail(`the merged world doesn't load: ${problem}`);
  const [ours, theirs, now] = [into, from, merged].map(textsIn) as [
    Set<string>,
    Set<string>,
    Set<string>,
  ];
  const gone = (text: string) => !now.has(text) && !waiting(merged).has(text);
  // Only the other version's writer can have taken it out. One that is listed
  // is also refused by writing over it where it stood there, and one that
  // stands by dismissing it where a merge had listed it.
  for (const [world, side, by, whole, other, own] of [
    [into, sides.into, cutFrom, deletedFrom, from, deletedInto],
    [from, sides.from, cutInto, deletedInto, into, deletedFrom],
  ] as const) {
    for (const copy of copiesIn(world))
      if (
        gone(textOf(copy)) &&
        !mayTake(by, `listed ${textOf(copy)}`, side) &&
        !mayTake(by, `placed ${textOf(copy)}`, side) &&
        !(
          copy.startsWith("placed ") &&
          placesOf(world, textOf(copy)).every((name) => {
            const gone = whole.get(name);
            return gone?.said.has(textOf(copy)) && !gone.through.has(side);
          })
        ) &&
        !(
          copy.startsWith("listed ") &&
          mayTake(by, `spare ${textOf(copy)}`, side)
        ) &&
        !(
          copy.startsWith("listed ") &&
          settledApart(base, [into, from], textOf(copy))
        ) &&
        !(
          copy.startsWith("listed ") &&
          wentWithRecord(world, other, merged, own, textOf(copy))
        )
      )
        fail(`${copy} is lost, and nobody took it out`);
  }
  const known = new Set([
    ...ours,
    ...theirs,
    ...waiting(into),
    ...waiting(from),
    // With a base in doubt, one that both took out since can be listed again.
    // It is rare: three seeds of a long sweep with deletions had it.
    ...(wentBack ? textsIn(base) : []),
  ]);
  const offered = new Set([
    ...offeredAgain(base, into, merged),
    ...offeredAgain(base, from, merged),
  ]);
  const placed = textsIn(withoutConflicts(merged));
  for (const text of now)
    if (!known.has(text) && !(offered.has(text) && !placed.has(text)))
      fail(`${text} is back, though it was gone or settled in both`);
  // A passage that one deleted and the other keeps is there as that one has it:
  // deleting it said nothing of its alternatives.
  for (const [name, { parts }] of merged) {
    const [a, b] = [into, from].map((w) => w.get(name)?.parts);
    for (const part of parts.keys()) {
      if (!part.startsWith("branch:") || a?.has(part) === b?.has(part))
        continue;
      const kept = `version:${part.slice("branch:".length)}/`;
      for (const version of (a?.has(part) ? a : b)?.keys() ?? [])
        if (version.startsWith(kept) && !parts.has(version))
          fail(`${name} ${version} is lost from a passage that stays`);
    }
  }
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

/** Little but going back and merging: where a base is most often wrong. */
export const RESTORES: readonly Act[] = [
  "editBlock",
  "addBlock",
  "deleteBlock",
  "alternative",
  "alternative",
  "editScene",
  "sync",
  "sync",
  "sync",
  "restore",
  "arrive",
  "pull",
  "undo",
  "undo",
  "lose",
  "hear",
  "settle",
];

/** Mostly going back and settling: where a listing is a text's only record. */
export const DISMISSALS: readonly Act[] = [
  "editBlock",
  "premise",
  "sync",
  "restore",
  "pull",
  "undo",
  "lose",
  "hear",
  "settle",
];

export interface MergeTrialOptions {
  /** A new world's storage; without it, the rule alone is tried. */
  readonly open?: () => Promise<StorageAdapter>;
  readonly only?: readonly Act[];
  /** Whether the versions start late (`run`). By default every other seed. */
  readonly late?: boolean;
}

async function outcomeOf(
  steps: readonly Step[],
  { open, late = false }: MergeTrialOptions,
): Promise<{ readonly stats: MergeStats } | { readonly failure: string }> {
  try {
    const start = worldOf(mergeable(stateOfWorld(baseWorld())));
    const pair = open ? await stored(await open(), start) : modelled(start);
    return { stats: await run(pair, steps, late) };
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
  { late = seed % 2 === 0, ...rest }: MergeTrialOptions = {},
): Promise<MergeStats> {
  const options = { ...rest, late };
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
