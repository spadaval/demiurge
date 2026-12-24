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
import {
  type Conflict,
  conflictName,
  conflictRecord,
  type Dismissed,
  type ListedText,
  readConflict,
  type Settled,
  sameText,
  type Text,
  type TextSource,
  THERE,
  textKey,
  type Unit,
  unitOfConflict,
} from "./conflicts";
import {
  clusterOf,
  clustersChanged,
  inCommon,
  mergeCluster,
  namesByCluster,
  noteDeleted,
  placeOf,
  stillHeld,
} from "./merge";
import {
  applyChange,
  changeBetween,
  type Held,
  nameOf,
  put,
  type RecordName,
  replay,
  same,
  sameParts,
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
  arrived: readonly Pick<HistoryEntry, "records" | "device" | "change">[],
  entries: readonly HistoryEntry[],
  /** What `outlived` was after the last one (`stillHeld`). */
  outlived: World = new Map(),
): Rebased {
  const deleted = {
    server: new Map<RecordName, Held>(),
    local: new Map<RecordName, Held>(),
  };
  const settled = {
    server: new Map<RecordName, Changing>(),
    local: new Map<RecordName, Changing>(),
  };
  /** What was in a record its device made and then took back altogether. */
  const undone = new Map<RecordName, Held>();
  /** The conflicts there are or were about each record. */
  const about = new Map<RecordName, Map<RecordName, Unit>>();
  const isAbout = (collection: LoggedCollectionName, key: string) => {
    const unit = unitOfConflict(collection, key);
    if (unit === null) return;
    const name = nameOf(unit.collection, unit.key);
    const all = about.get(name) ?? new Map<RecordName, Unit>();
    about.set(name, all.set(nameOf(collection, key), unit));
  };
  for (const { collection, key } of agreed.values()) isAbout(collection, key);
  for (const { records } of [...arrived, ...entries])
    for (const { collection, key } of records) isAbout(collection, key);
  const stepOn = (
    side: Map<RecordName, Held>,
    last: Map<RecordName, Held>,
    settled: Map<RecordName, Changing>,
  ) => {
    /** What was last said of records before they were made anew. */
    const earlier = new Map<RecordName, Held | undefined>();
    /** The same, as it was when a change deleted one: its undo goes back. */
    const deletions = new Map<string, Held | undefined>();
    const step = (made: string, change: RecordChange) => {
      const name = nameOf(change.collection, change.key);
      const before = side.get(name);
      const after = applyChange(before, change);
      const old = earlier.get(name);
      const deletion = JSON.stringify([name, undoneBy(made) ?? made]);
      const undoes = isUndo(made) && deletions.has(deletion);
      if (before === undefined)
        earlier.set(
          name,
          undoes
            ? deletions.get(deletion)
            : (last.get(name) ?? outlived.get(name)),
        );
      // An undo that takes a record away takes back what made it, texts and
      // all. Not if it only does again a deletion that had been undone.
      if (before && !after && isUndo(made) && !undoes && old)
        last.set(name, old);
      else if (before && !after && takesBack(made)) {
        // What it said before it was made is long forgotten.
        last.delete(name);
        if (side === server) undone.set(name, before);
      } else {
        noteDeleted(last, name, before, after);
        if (before && after === undefined) deletions.set(deletion, old);
      }
      put(side, name, after);
    };
    /** Who wrote last where each conflict is, and what stood there before. */
    const found = new Map<RecordName, { device: string; place: string }>();
    /** What seems to have been taken where that isn't known. */
    const guessed = new Map<RecordName, string>();
    return ({
      change: made,
      records,
      device,
    }: Pick<HistoryEntry, "change" | "records" | "device">) => {
      const names = records.map(({ collection, key }) =>
        nameOf(collection, key),
      );
      const touched = new Map(
        names.flatMap((name, index) => {
          const { collection, key } = records[index] as RecordChange;
          const unit = unitOfConflict(collection, key);
          return unit ? [[name, unit] as const] : [...(about.get(name) ?? [])];
        }),
      );
      const texts = (name: RecordName, unit: Unit) => {
        const place = placeOf(unit, side);
        return {
          place: place && textKey(place),
          listed: new Map(
            readConflict(side.get(name))?.texts.map((text) => [
              textKey(text),
              text,
            ]),
          ),
        };
      };
      const stood = new Map(
        [...touched].map(([name, unit]) => [name, texts(name, unit)]),
      );
      for (const change of records) step(made, change);
      for (const [name, unit] of touched) {
        const [was, is] = [stood.get(name), texts(name, unit)];
        const { taken, dismissed } = settled.get(name) ?? {
          taken: new Set<string>(),
          dismissed: new Map<string, Dismissed>(),
        };
        settled.set(name, { taken, dismissed });
        // One that is there again with its document is not taken from the list,
        // nor is one that its device put back where it had found it.
        const before = was?.place;
        if (is.place && before && is.place !== before) {
          const last = found.get(name);
          const first = last?.device === device ? last.place : before;
          found.set(name, { device, place: first });
          if (is.place !== first) taken.add(is.place);
        }
        // In a document made anew after a deletion, nothing says what stood
        // there. A listed text that stands there now was taken, as far as this
        // device can tell, until the document is deleted again.
        if (is.place === null) taken.delete(guessed.get(name) ?? "");
        else if (!before && was?.listed.has(is.place)) {
          if (!taken.has(is.place)) guessed.set(name, is.place);
          taken.add(is.place);
        }
        for (const [key, text] of was?.listed ?? [])
          if (!is.listed.has(key) && is.place !== key)
            dismissed.set(key, { text, whenGone: is.place === null });
        // One that is listed or stands there again is not dismissed any more.
        for (const key of [...is.listed.keys(), is.place])
          if (key !== null) dismissed.delete(key);
      }
    };
  };
  const server = new Map(agreed);
  const local = new Map(agreed);
  const onServer = stepOn(server, deleted.server, settled.server);
  const onLocal = stepOn(local, deleted.local, settled.local);
  for (const entry of arrived) onServer(entry);
  const memory = {
    ...deleted,
    outlived,
    settled,
    inTheEnd: replay(agreed, entries),
  };
  const contested = clustersChanged(agreed, server);
  // One made and deleted again since is as it was, but for what it said last.
  for (const { collection, key } of deleted.server.values())
    contested.add(clusterOf(collection, key));
  const names = namesByCluster(contested, [agreed, server, deleted.server]);
  const idle = idleEdits(agreed, server, entries);
  const world = new Map(server);
  const conflicts = new Map<string, readonly Conflict[]>();
  const rebased = entries.map((entry, index): HistoryEntry => {
    const touched = new Set<string>();
    const records: RecordChange[] = [];
    onLocal(entry);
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
    const ours = new Map(local);
    for (const name of idle.get(index) ?? []) put(ours, name, agreed.get(name));
    for (const cluster of touched) {
      const held = names.get(cluster) ?? new Set<RecordName>();
      const merged = mergeCluster(cluster, agreed, server, ours, held, memory);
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
  const found = [...conflicts.values()].flat();
  return {
    entries: rebased,
    world,
    conflicts: found.map((conflict) => {
      const theirs = createSources(conflict, agreed, arrived);
      const ours = createSources(conflict, agreed, entries);
      const kept = placeOf(conflict, world);
      const signed = (text: ListedText, ...sides: Sources[]): ListedText => {
        const from = text.from ?? sourceOf(text, sides);
        return from ? { ...text, from } : text;
      };
      return {
        ...conflict,
        texts: conflict.texts.map((text) => signed(text, theirs, ours)),
        ...(kept ? { kept: signed(kept, ours, theirs) } : {}),
      };
    }),
    server,
    outlived: stillHeld(
      server,
      world,
      inCommon(
        agreed,
        server,
        new Map([...inBoth(undone, world), ...deleted.server]),
      ),
      outlived,
    ),
  };
}

/** `Settled`, while it is being worked out. */
interface Changing extends Settled {
  readonly taken: Set<string>;
  readonly dismissed: Map<string, Dismissed>;
}

/**
 * Records as they stood when their device took them back, without what this
 * device doesn't say too. Nothing else tells what they said before they were
 * first deleted, once every device has forgotten that.
 */
const inBoth = (undone: World, world: World): World =>
  new Map(
    [...undone].flatMap(([name, held]) => {
      const here = world.get(name);
      if (here === undefined) return [];
      const isList = (part: string) =>
        /^(order|beats|branches|children:.*|versions:.*)$/.test(part);
      const parts = [...held.parts].filter(
        ([part, value]) => isList(part) || same(value, here.parts.get(part)),
      );
      return [[name, { ...held, parts: new Map(parts) }]];
    }),
  );

/**
 * Whether a change is an undo of an edit, and not an undo of an undo, which
 * does the edit again.
 */
const takesBack = (change: string) =>
  (/^(?:undo\/\d+\/)*/.exec(change)?.[0].match(/undo/g) ?? []).length % 2 === 1;
const isUndo = (change: string) => change.startsWith("undo/");
/** The change an undo is about, also when it undoes another undo of it. */
const undoneBy = (change: string) => /^(?:undo\/\d+\/)+(.+)$/.exec(change)?.[1];

/**
 * Edits to records the server has deleted that this device then took back
 * without an undo, by typing the old text again or going back to an earlier
 * state: for each entry, the records it should leave deleted. Nothing in the
 * log would tell another device that they were taken back. It would see a
 * record made anew and deleted again, and take the text for the last it said.
 * What was listed against such an edit goes with it, or taking the listed text
 * would look like dismissing it.
 */
function idleEdits(
  agreed: World,
  server: World,
  entries: readonly HistoryEntry[],
): Map<number, RecordName[]> {
  const idle = new Map<number, RecordName[]>();
  const local = new Map<RecordName, Held>();
  /** The conflicts about each record that these entries wrote. */
  const listed = new Map<RecordName, Set<RecordName>>();
  /** Since which entry each record has said something else. */
  const since = new Map<RecordName, number>();
  entries.forEach(({ change: made, records }, index) => {
    for (const change of records) {
      const name = nameOf(change.collection, change.key);
      const unit = unitOfConflict(change.collection, change.key);
      if (unit) {
        const about = nameOf(unit.collection, unit.key);
        listed.set(about, (listed.get(about) ?? new Set()).add(name));
      }
      const was = agreed.get(name);
      if (was === undefined || server.has(name)) continue;
      const now = applyChange(local.get(name) ?? was, change);
      put(local, name, now);
      const from = since.get(name);
      if (now && !sameParts(now.parts, was.parts)) {
        if (from === undefined) since.set(name, index);
        continue;
      }
      since.delete(name);
      if (now === undefined || from === undefined || takesBack(made)) continue;
      for (let at = from; at < index; at++)
        idle.set(at, [
          ...(idle.get(at) ?? []),
          name,
          ...(listed.get(name) ?? []),
        ]);
    }
  });
  return idle;
}

/** What one side's entries made of a unit, in order. */
interface Sources {
  readonly texts: readonly { text: Text; from: TextSource }[];
  /** The last change to its record, whatever it did there. */
  readonly last: TextSource | null;
}

function createSources(
  unit: Unit,
  agreed: World,
  entries: readonly Pick<HistoryEntry, "records" | "device" | "change">[],
): Sources {
  const name = nameOf(unit.collection, unit.key);
  const texts: { text: Text; from: TextSource }[] = [];
  let last: TextSource | null = null;
  let held = agreed.get(name);
  const say = () => placeOf(unit, new Map(held ? [[name, held]] : []));
  let was = say();
  for (const { device, change, records } of entries)
    for (const record of records) {
      if (nameOf(record.collection, record.key) !== name) continue;
      last = { device, change };
      held = applyChange(held, record);
      const now = say();
      if (now && !(was && sameText(now, was)))
        texts.push({ text: now, from: last });
      was = now;
    }
  return { texts, last };
}

/** The change `text` came from: the first of `sides` that wrote it says. */
function sourceOf(
  text: Text,
  sides: readonly Sources[],
): TextSource | undefined {
  for (const { texts } of sides)
    for (const other of [...texts].reverse())
      if (sameText(other.text, text)) return other.from;
  // A record kept for an edit in it says only that it is there.
  return sameText(text, THERE)
    ? (sides.find(({ last }) => last)?.last ?? undefined)
    : undefined;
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
