/**
 * What must hold in the random runs, on simulated devices (`trial.ts`) and on
 * real storage (`stored-trial.ts`): mission worldcrafter-ezlm, criteria 1 and 2.
 *
 * A text is looked for wherever it could be, so the checks know nothing of how
 * merging works. A field such as a number or a choice has no such text, so what
 * each side made of it is followed at every combination (`checkFields`).
 */

import { canonicalJson } from "../../storage/canonical";
import {
  type HistoryEntry,
  type PartChange,
  splitRecord,
} from "../../storage/change-log";
import type { JsonValue } from "../../storage/types";
import {
  type Conflict,
  conflictName,
  GONE,
  isConflictKey,
  isSettled,
  type ListedText,
  listedKey,
  readConflict,
  sameText,
  type Text,
  type Unit,
} from "./conflicts";
import { jsonOf } from "./loads";
import { clusterOf, clustersChanged, openConflict, placeOf } from "./merge";
import { loadProblem } from "./trial-world";
import {
  type Held,
  isObject,
  isTime,
  type KeptWorld,
  meaning,
  nameOf,
  namesIn,
  type RecordName,
  recordOf,
  remember,
  replay,
  same,
  type World,
} from "./world";

// ------------------------------------------------------------------ Texts

const TEXT = /‹[^›]+›/g;
const textsOf = new WeakMap<Held, readonly string[]>();
export function textsIn(world: World): Set<string> {
  const found = new Set<string>();
  const search = (said: unknown) => JSON.stringify(said).match(TEXT) ?? [];
  for (const held of world.values()) {
    let texts = textsOf.get(held);
    // What a conflict says stood in place is a note, and offers no text. Nor
    // does one that has ended.
    if (isConflictKey(held.key))
      texts = search(openConflict(held, world)?.texts ?? []);
    if (texts === undefined) {
      texts = search([...held.parts.values()]);
      textsOf.set(held, texts);
    }
    for (const text of texts) found.add(text);
  }
  return found;
}

/** The texts that are still to settle. */
const listedIn = (world: World): Set<string> =>
  new Set(
    [...world.values()].flatMap(
      (held) =>
        JSON.stringify(openConflict(held, world)?.texts ?? []).match(TEXT) ??
        [],
    ),
  );

export const withoutConflicts = (world: World): World =>
  new Map([...world].filter(([, held]) => readConflict(held) === null));

const written = (name: string, part: string, value: JsonValue | undefined) =>
  JSON.stringify([name, part, value === undefined ? null : meaning(value)]);

/** Whether it takes a listed text or dismisses one. */
const settlesIn = ({ records }: HistoryEntry) =>
  records.some(({ key }) => isConflictKey(key));

const isUndo = (change: string) => change.startsWith("undo/");

/** A text taken out of a device's world by something done there. */
interface Replaced {
  readonly text: string;
  readonly device: string;
  readonly entry: string;
  /** Entries that had replaced it elsewhere by then, as this device knew. */
  readonly after: readonly string[];
  /** What the same step wrote in its place. */
  readonly by: readonly string[];
  /** Whether the whole record it was in was deleted. */
  readonly whole: boolean;
  /**
   * The record, when deleting it is all that was done to the text: nobody
   * wrote over it, dismissed it, or undid what had made the record.
   */
  readonly went: RecordName | null;
}

/** A text that a device wrote or put back, and that may not be lost. */
interface Put {
  readonly text: string;
  readonly entry: string;
  /** Every entry its device had before it. */
  readonly known: ReadonlySet<string>;
  /** Whether it stood there already when its device last synced. */
  readonly again?: boolean;
  /** For an undo, the entry it took back. */
  readonly undoes?: string | undefined;
}

/** What a device did to a text that stood in place or was listed there. */
interface Taken extends Put {
  /**
   * `over`: something else was written there, or what had put it was undone.
   * `went`: the record it stood in was deleted, and nothing else.
   * `dismissed`: it was taken off the list, and not put in place.
   */
  readonly how: "over" | "went" | "dismissed";
  /**
   * The record that was deleted, or what the conflict was about when that was
   * gone by the time it was dismissed.
   */
  readonly gone: Unit | null;
}

/** A write to one record, as the device that made it saw it. */
interface Wrote {
  readonly entry: string;
  /** Every entry its device had before it. */
  readonly known: ReadonlySet<string>;
  readonly undo: boolean;
  readonly before: Held | undefined;
  readonly after: Held | undefined;
}

/** A conflict ended on a device, by a dismissal or by taking a text. */
interface Ended {
  readonly conflict: Conflict;
  readonly entry: string;
  /** Every entry its device had then. */
  readonly known: ReadonlySet<string>;
  /** What stood in place there from then on. */
  readonly place: Text | null;
  /**
   * Whether the record or passage it was about was already gone, or went from
   * its device before it had sent this.
   */
  gone: boolean;
  /** Whether it was listed again there, another device having kept the record. */
  kept: boolean;
}

/** Texts a combination listed that its device had not listed before. */
interface Listed {
  /** The conflict's name. */
  readonly name: RecordName;
  readonly texts: readonly Text[];
  readonly entry: string;
  /** Every entry its device had then. */
  readonly known: ReadonlySet<string>;
}

interface Remade {
  readonly entry: string;
  readonly record: Held | undefined;
}

/** An entry as the server took it, and its records on either side of it. */
interface Landed {
  readonly entry: string;
  readonly before: World;
  readonly after: World;
}

// ------------------------------------------------------------------ Watching

/** A device as the checks see it, simulated or read back from storage. */
export interface DeviceView {
  readonly id: string;
  readonly world: World;
  readonly agreed: { readonly rev: number; readonly world: World };
  /** Entries known to be on the server, its own and received. */
  readonly landed: readonly HistoryEntry[];
  readonly unsent: readonly HistoryEntry[];
}

export interface RunStats {
  readonly entries: number;
  readonly revisions: number;
  /** Combinations that had unsent entries to rebase. */
  readonly rebases: number;
  /** Combinations of entries that an earlier one had already rebased. */
  readonly retries: number;
  /** Entries that listed conflicts, retries included. */
  readonly conflicts: number;
  /** Pushes another device's got ahead of. */
  readonly refused: number;
  /** Pushes that landed unheard, and were found by a pull. */
  readonly found: number;
  /** Conflicts that were dismissed and are listed again for no known reason. */
  readonly returned: number;
}

export class TrialError extends Error {}
export const fail = (message: string): never => {
  throw new TrialError(message);
};

/** Is told of all that happens in one run, and throws on what doesn't hold. */
export class Witness {
  readonly stats = { rebases: 0, retries: 0, conflicts: 0, returned: 0 };
  private replaced: Replaced[] = [];
  /** Every text ever saved, with the devices that put it in place. */
  private readonly authors: Map<string, Set<string>>;
  private readonly puts: Put[] = [];
  private readonly taken: Taken[] = [];
  /** Each change's entry, and the parts it wrote in when it was first written. */
  private readonly entries = new Map<string, string>();
  /** Each place a change wrote in, and what it left there. */
  private readonly wroteIn = new Map<string, ReadonlyMap<string, string>>();
  private readonly writes = new Map<RecordName, Wrote[]>();
  private readonly ended: Ended[] = [];
  private readonly listed: Listed[] = [];
  /** Records that a rebased entry made anew, after another's deletion. */
  private readonly remade: Remade[] = [];
  /** Entries that have been rebased, by name. */
  private readonly moved = new Set<string>();
  /** Every value each device put in a part itself (`written`). */
  private readonly made = new Map<string, Set<string>>();
  /** How much of the log each device had when it last combined. */
  private readonly heard = new Map<string, number>();
  /** What `deletedTexts` found at each revision. */
  private readonly deleted = new Map<number, Set<string>>();
  /** The server's records at each revision it has had since the start. */
  private readonly states = new Map<number, World>();

  constructor(
    private readonly first: number,
    start: World,
  ) {
    this.states.set(first, start);
    this.authors = new Map(
      [...textsIn(start)].map((text) => [text, new Set<string>()]),
    );
  }

  private madeBy(id: string): Set<string> {
    const made = this.made.get(id) ?? new Set<string>();
    this.made.set(id, made);
    return made;
  }

  /** The server took a push. */
  revision(rev: number, records: World): void {
    this.states.set(rev, records);
  }

  /** `device`, as it is now, says it holds what the server had at a revision. */
  agreed({ id, agreed }: Pick<DeviceView, "id" | "agreed">): void {
    const held = this.states.get(agreed.rev);
    if (!held || !sameWorld(agreed.world, held))
      fail(`${id} agreed on something the server never held`);
  }

  /** `device`, as it is now, wrote `entry` where `before` stood. */
  wrote(device: DeviceView, before: World, entry: HistoryEntry): void {
    const next = device.world;
    const own = this.madeBy(device.id);
    for (const { collection, key, parts } of entry.records)
      for (const { part, after } of parts)
        own.add(written(nameOf(collection, key), part, after));
    const old = textsIn(before);
    const now = textsIn(next);
    const known = new Set(
      [...device.landed, ...device.unsent].map(nameOfEntry),
    );
    const earlier = new Set(known);
    earlier.delete(nameOfEntry(entry));
    for (const { collection, key } of entry.records) {
      const name = nameOf(collection, key);
      const [was, is] = [before.get(name), next.get(name)];
      const made = {
        entry: nameOfEntry(entry),
        undo: isUndo(entry.change),
        known: earlier,
        before: was,
        after: is,
      };
      this.writes.set(name, [...(this.writes.get(name) ?? []), made]);
      const listedThen = was && openConflict(was, before);
      const still = (is && openConflict(is, next))?.texts ?? [];
      const over = listedThen?.texts.filter(
        (text) => !still.some((other) => sameText(other, text)),
      );
      if (listedThen && over?.length) {
        const conflict = { ...listedThen, texts: over };
        // Where its record is gone, the text that stood there went with it.
        const about = nameOf(conflict.collection, conflict.key);
        const went = (this.writes.get(about) ?? [])
          .filter(({ entry, after }) => !after && known.has(entry))
          .at(-1);
        const held =
          next.get(about) ??
          (conflict.unit === null ? undefined : went?.before);
        this.ended.push({
          conflict,
          entry: nameOfEntry(entry),
          gone: placeOf(conflict, next) === null,
          kept: false,
          place: placeOf(conflict, new Map(held ? [[about, held]] : [])),
          known: earlier,
        });
      }
    }
    // A text put back is in use again, whatever this device knew of its end.
    // Only what had ended it before the edit this takes back still has.
    // Nor is it where an undo or a restore takes back a deletion that had been
    // sent: what the deleted record last said is no writing of its own.
    const lastSaid = settlesIn(entry)
      ? new Set<string>()
      : this.deletedTexts(device);
    const back = [...now].filter(
      (text) => !old.has(text) && !lastSaid.has(text),
    );
    const placed = textsIn(withoutConflicts(before));
    // Taking a listed text puts it in place too.
    for (const text of textsIn(withoutConflicts(next)))
      if (!placed.has(text))
        this.authors.set(
          text,
          (this.authors.get(text) ?? new Set()).add(device.id),
        );
    this.follow(before, next, entry, earlier, device);
    const undone = this.replaced.filter(
      ({ text, entry }) => back.includes(text) && known.has(entry),
    );
    this.replaced = this.replaced.filter(
      (end) =>
        !undone.includes(end) ||
        // An edit and its undo leave what was there, and that went with the
        // record another device deleted, though this one kept the record for
        // something else.
        (end.whole && end.device !== device.id) ||
        undone.some(
          ({ text, after }) => text === end.text && after.includes(end.entry),
        ),
    );
    for (const text of old) {
      if (now.has(text)) continue;
      const [from, ...others] = entry.records.filter(({ parts }) =>
        parts.some(({ before }) =>
          JSON.stringify(before ?? null).includes(text),
        ),
      );
      const went =
        from?.after === null &&
        others.length === 0 &&
        !isConflictKey(from.key) &&
        // Its number may be another message's by now.
        from.collection !== "talkRecords" &&
        !isUndo(entry.change);
      this.replaced.push({
        went: went ? nameOf(from.collection, from.key) : null,
        after: this.replaced
          .filter((end) => end.text === text && known.has(end.entry))
          .map(({ entry }) => entry),
        text,
        device: device.id,
        entry: nameOfEntry(entry),
        whole: entry.records.some(
          ({ after, parts }) =>
            after === null && JSON.stringify(parts).includes(text),
        ),
        by: entry.records.flatMap(({ parts }) =>
          parts.flatMap(({ before, after }) =>
            JSON.stringify(before ?? null).includes(text)
              ? (JSON.stringify(after ?? null).match(TEXT) ?? [])
              : [],
          ),
        ),
      });
    }
  }

  /** What was deleted by the time `device` last synced, as it last said. */
  private deletedTexts({ landed, agreed }: DeviceView): Set<string> {
    const known = this.deleted.get(agreed.rev);
    if (known) return known;
    const start = this.states.get(this.first) as World;
    const found = new Set<string>();
    this.deleted.set(agreed.rev, found);
    for (const held of remember(start, landed).world.values()) {
      if (isConflictKey(held.key)) continue;
      const parts = held.deleted ? held.parts : held.lost;
      for (const text of JSON.stringify([...(parts?.values() ?? [])]).match(
        TEXT,
      ) ?? [])
        found.add(text);
    }
    return found;
  }

  /** Notes what one write did to every text. */
  private follow(
    before: World,
    next: World,
    entry: HistoryEntry,
    known: ReadonlySet<string>,
    device: DeviceView,
  ): void {
    const name = nameOfEntry(entry);
    const [stood, stands] = [before, next].map((world) =>
      textsIn(withoutConflicts(world)),
    ) as [Set<string>, Set<string>];
    const [was, is] = [before, next].map((world) => listedIn(world)) as [
      Set<string>,
      Set<string>,
    ];
    // Deleting a record is no writing in its parts, nor is it for a passage.
    const edits = entry.records.flatMap(({ collection, key, ...change }) =>
      change.after === null
        ? []
        : change.parts
            .filter(({ part }) => {
              const passage = part.replace(/^version:(.*?)\/.*$/, "branch:$1");
              if (!passage.startsWith("branch:")) return true;
              return !change.parts.some(
                (other) => other.part === passage && other.after === undefined,
              );
            })
            .map((part) => ({
              place: JSON.stringify([collection, key, part.part]),
              before: JSON.stringify(part.before ?? null),
              after: JSON.stringify(part.after ?? null),
            })),
    );
    this.entries.set(entry.change, name);
    const undone = /^undo\/\d+\/(.*)$/s.exec(entry.change)?.[1];
    const undoes = undone && this.entries.get(undone);
    const there =
      undone === undefined
        ? undefined
        : (this.wroteIn.get(undone) ?? new Map<string, string>());
    // Undoing an undo is about what the first of them was about, too, and two
    // devices' undos of one change have one name.
    this.wroteIn.set(
      entry.change,
      new Map([
        ...(this.wroteIn.get(entry.change) ?? []),
        ...edits.map(({ place, after }) => [place, after] as const),
      ]),
    );
    // One that stands again where it did when its device last synced counts as
    // never written over: nobody else hears of either.
    const old = new Set([
      ...textsIn(withoutConflicts(device.agreed.world)),
      ...(settlesIn(entry) ? [] : this.deletedTexts(device)),
    ]);
    // A lost answer can hide that they have, so it is still noted.
    for (const text of stands)
      if (!stood.has(text))
        this.puts.push({
          text,
          entry: name,
          known,
          undoes,
          again: old.has(text),
        });
    for (const text of stood) {
      if (stands.has(text)) continue;
      const from = entry.records.filter(({ parts }) =>
        JSON.stringify(parts.map((part) => part.before ?? null)).includes(text),
      );
      const deleted = from.every(({ after }) => after === null);
      const [one] = from;
      const went =
        deleted && one && one.collection !== "talkRecords" && !undone;
      this.taken.push({
        text,
        entry: name,
        known,
        how: went ? "went" : "over",
        gone: went
          ? { collection: one.collection, key: one.key, unit: null }
          : null,
      });
      // An undo takes back what its change did, and leaves the paragraphs its
      // change had not written in to those who have. If one goes, it is listed.
      // Taking an item out that the change had kept is no writing over it.
      const out = edits.find(
        ({ before, after }) =>
          before.includes(text) && !after.includes(text) && after !== "null",
      );
      const others = [...(this.authors.get(text) ?? [])].some(
        (author) => author !== entry.device,
      );
      if (
        there &&
        out &&
        others &&
        !there.get(out.place)?.includes(text) &&
        !is.has(text)
      )
        fail(
          `${entry.change} took out ${text}, which its change hadn't put there`,
        );
    }
    // One dismissed while its record was gone is off the list once that is
    // gone again, which is nobody's doing.
    const settles = settlesIn(entry);
    for (const text of was)
      if (settles && !is.has(text) && !stands.has(text) && !stood.has(text))
        this.taken.push({
          text,
          entry: name,
          known,
          how: "dismissed",
          gone: dismissedWhenGone(entry, before, next, text),
        });
  }

  /**
   * `device`, as it is now, took in what others sent. `before` was its world,
   * `from` the agreed one with all of its own that had landed, and `waiting`
   * its entries that hadn't.
   */
  combined(
    device: DeviceView,
    before: World,
    from: World,
    waiting: readonly HistoryEntry[],
  ): void {
    const { stats } = this;
    this.agreed(device);
    if (waiting.length > 0 && !sameWorld(from, device.agreed.world)) {
      stats.rebases += 1;
      if (waiting.some((entry) => this.moved.has(nameOfEntry(entry))))
        stats.retries += 1;
      for (const entry of waiting) this.moved.add(nameOfEntry(entry));
    }
    if (device.unsent.length > waiting.length) stats.conflicts += 1;
    const known = new Set(
      [...device.landed, ...device.unsent.slice(0, waiting.length)].map(
        nameOfEntry,
      ),
    );
    // What each waiting entry says now can differ from what it said when its
    // device wrote it: a deletion that arrived comes before it.
    let state = device.agreed.world;
    for (const entry of device.unsent) {
      const next = replay(state, [entry]);
      for (const end of this.ended)
        if (end.entry === nameOfEntry(entry)) {
          if (end.gone && placeOf(end.conflict, device.world) !== null)
            end.kept = true;
          if (placeOf(end.conflict, next) === null) end.gone = true;
        }
      for (const { collection, key } of entry.records)
        if (!state.has(nameOf(collection, key)))
          this.remade.push({
            entry: nameOfEntry(entry),
            record: next.get(nameOf(collection, key)),
          });
      state = next;
    }
    for (const entry of device.unsent)
      for (const { collection, key } of entry.records) {
        if (!isConflictKey(key)) continue;
        const name = nameOf(collection, key);
        // What the server lists too was listed by another device before.
        const openIn = (world: World) => {
          const held = world.get(name);
          return (held && openConflict(held, world))?.texts ?? [];
        };
        const old = openIn(device.agreed.world);
        const texts = openIn(device.world).filter(
          (text) => !old.some((other) => sameText(other, text)),
        );
        this.listed.push({ name, texts, entry: nameOfEntry(entry), known });
      }
    const heard = this.heard.get(device.id) ?? 0;
    this.heard.set(device.id, device.landed.length);
    checkRebase(from, device, waiting, device.landed.slice(heard));
    checkDeletions(from, device.agreed.world, before, device.world);
    const heardOf = new Set(device.landed.map(nameOfEntry));
    const writesIn = (name: RecordName) =>
      (this.writes.get(name) ?? []).filter(({ entry }) => heardOf.has(entry));
    const own = new Set(waiting.map(nameOfEntry));
    checkFields(
      from,
      device.agreed.world,
      before,
      device.world,
      writesIn,
      (name) =>
        (this.writes.get(name) ?? []).filter(({ entry }) => own.has(entry)),
    );
    checkPlaces(
      device,
      this.madeBy(device.id),
      device.agreed.world,
      before,
      device.landed.slice(heard),
      writesIn,
    );
  }

  /** Every device has sent and received all there is. */
  finished(
    final: World,
    log: readonly { readonly rev: number; readonly entry: HistoryEntry }[],
    devices: readonly DeviceView[],
  ): void {
    for (const device of devices) {
      if (device.unsent.length > 0) fail(`${device.id} never got to send`);
      const differs = difference(final, device.world);
      if (differs) fail(`${device.id} and the server differ in ${differs}`);
    }
    checkBeatOrders(final);
    checkLog(this.first, this.states, final, log);
    const { world: kept } = remember(
      this.states.get(this.first) as World,
      log.map(({ entry }) => entry),
    );
    // Somebody took an item out with this in it, and it was listed still.
    const items = [...kept.values()].flatMap(
      ({ lost }) =>
        JSON.stringify([...(lost?.values() ?? [])]).match(TEXT) ?? [],
    );
    const gone = new Set([
      ...saidWhenDeleted(kept),
      ...dismissedWithWhole(final),
      ...items.filter((text) =>
        this.taken.some((end) => end.text === text && end.how === "over"),
      ),
    ]);
    checkTexts(final, gone, this.replaced, this.authors);
    const start = [...textsIn(this.states.get(this.first) as World)].map(
      (text): Put => ({ text, entry: "", known: new Set() }),
    );
    checkPuts(final, gone, [...start, ...this.puts], this.taken, this.writes);
    let world = this.states.get(this.first) as World;
    const landed = log.map(({ entry }): Landed => {
      const before = world;
      world = replay(world, [entry]);
      return {
        entry: nameOfEntry(entry),
        before,
        after: world,
      };
    });
    this.stats.returned = countReturned(
      final,
      this.ended,
      this.writes,
      this.listed,
      landed,
      this.remade,
    );
  }
}

/**
 * How many texts are listed again after somebody settled them, without a
 * reason to be. That is a nuisance to the writer and loses nothing, so a run
 * counts them and goes on (decision 16 of mission worldcrafter-ezlm).
 *
 * A text that somebody settled should be listed again only if it was written again,
 * or by someone the settling device hadn't heard from. Nor does a dismissal
 * reach a listing its device didn't know of, by one that didn't know of the
 * dismissal either: neither came first, and listing it twice loses nothing.
 */
function countReturned(
  final: World,
  ended: readonly Ended[],
  wrote: ReadonlyMap<RecordName, readonly Wrote[]>,
  listed: readonly Listed[],
  landed: readonly Landed[],
  remade: readonly Remade[],
): number {
  let returned = 0;
  for (const { conflict, entry: end, known, place, gone, kept: was } of ended) {
    const listing = final.get(conflictName(conflict));
    const open = listing && openConflict(listing, final);
    const name = nameOf(conflict.collection, conflict.key);
    const says = (held: Held | undefined) =>
      placeOf(conflict, new Map(held ? [[name, held]] : []));
    for (const text of open?.texts ?? []) {
      if (!conflict.texts.some((other) => sameText(other, text))) continue;
      // It stood there then, so it is listed once somebody who hadn't heard has
      // something else there. Until they do, only the settled conflict itself
      // can say it. What stands for a deleted record or passage is that it is
      // gone, and any edit that keeps it has something else there.
      const stands = placeOf(conflict, final);
      const replaced =
        !(stands && sameText(stands, text)) &&
        (wrote.get(name) ?? []).some(({ entry, before, after }) => {
          const [was, is] = [says(before), says(after)];
          return (
            !known.has(entry) &&
            after !== undefined &&
            !(is && sameText(is, text)) &&
            (isWhole(conflict) || !(was && is && sameText(was, is)))
          );
        });
      // Someone who hadn't heard deleted the record while it stood there, and so
      // left the list as the only place that said it. A third may keep the
      // record.
      const deleted = (wrote.get(name) ?? []).some(
        ({ entry, before, after }) =>
          !known.has(entry) &&
          after === undefined &&
          sameText(says(before) ?? GONE, text),
      );
      if (place && sameText(place, text) && (replaced || deleted)) continue;
      const writes = wrote.get(name) ?? [];
      // Another device's dismissal of it had landed first, and says it all.
      const ending = landed.find(({ entry }) => entry === end);
      const listedBy = ending?.before.get(conflictName(conflict));
      const listedThen =
        ending && listedBy && openConflict(listedBy, ending.before)?.texts;
      if (ending && !listedThen?.some((other) => sameText(other, text)))
        continue;
      const again = writes.some(
        ({ entry, known: had, undo, before, after }) => {
          // An undo that takes the record away says again what was said last
          // before the record was made.
          const last = writes.filter(
            (other) => other.after === undefined && had.has(other.entry),
          );
          // Of the record itself, it says that it is gone.
          const back = undo && !after && conflict.unit !== null;
          const [was, is] = [
            says(before),
            says(back ? last.at(-1)?.before : after),
          ];
          return (
            !known.has(entry) &&
            is !== null &&
            sameText(is, text) &&
            !(was && sameText(was, text))
          );
        },
      );
      const apart = listed.some(
        (other) =>
          other.name === conflictName(conflict) &&
          !known.has(other.entry) &&
          !other.known.has(end) &&
          other.texts.some((one) => sameText(one, text)),
      );
      const later = landed.filter(({ entry }) => !known.has(entry));
      const back = later.filter(
        ({ before, after }) =>
          says(before.get(name)) === null && says(after.get(name)) !== null,
      );
      // A deleted record that an edit elsewhere in it kept says again all it
      // said, which only the entry as it was rebased shows.
      const kept = [
        ...back.map(({ after }) => after.get(name)),
        ...remade.flatMap(({ entry, record }) =>
          record &&
          nameOf(record.collection, record.key) === name &&
          !known.has(entry)
            ? [record]
            : [],
        ),
      ].some((held) => {
        const is = says(held);
        return is !== null && !("gone" in is) && sameText(is, text);
      });
      // One dismissed because the record was gone is listed again once another
      // device keeps the record.
      // The log can't tell whether its device had heard that the record was
      // gone, so one that landed after the deletion counts as such too.
      const standing = ending && says(ending.after.get(name)) !== null;
      const anew = was || (standing ? gone : back.length > 0);
      if (!again && !apart && !kept && !anew) returned += 1;
    }
  }
  return returned;
}

/** What a text was dismissed for, if that was gone by then. */
function dismissedWhenGone(
  { records }: HistoryEntry,
  before: World,
  next: World,
  text: string,
): Unit | null {
  for (const { collection, key } of records) {
    const conflict = readConflict(before.get(nameOf(collection, key)));
    if (!conflict || !JSON.stringify(conflict.texts).includes(text)) continue;
    if (placeOf(conflict, next) === null) return conflict;
  }
  return null;
}

/** Whether others go or stay with it. */
const isWhole = ({ unit }: Unit) => unit === null || unit.startsWith("branch:");

const nameOfEntry = ({ device, seq }: Pick<HistoryEntry, "device" | "seq">) =>
  `${device}/${seq}`;

const said = new WeakMap<Held, string>();
const saying = (held: Held | undefined): string => {
  if (held === undefined) return "nothing";
  let text = said.get(held);
  if (text === undefined) {
    text = canonicalJson(jsonOf(held));
    said.set(held, text);
  }
  return text;
};
function difference(a: World, b: World): string | null {
  for (const name of new Set([...a.keys(), ...b.keys()])) {
    const [x, y] = [a.get(name), b.get(name)];
    if (x !== y && saying(x) !== saying(y))
      return `${name}: ${saying(x)} and ${saying(y)}`;
  }
  return null;
}
const sameWorld = (a: World, b: World) => difference(a, b) === null;

export function checkDevice(device: Pick<DeviceView, "world">): void {
  const units = new Set<string>();
  for (const [name, held] of device.world) {
    const conflict = readConflict(held);
    if (conflict === null) continue;
    const { collection, key, unit, texts } = conflict;
    const about = JSON.stringify([collection, key, unit]);
    if (units.has(about)) fail(`${about} has two open conflicts`);
    units.add(about);
    if (name !== conflictName(conflict) || texts.length === 0)
      fail(`${name} is not a conflict`);
    if (new Set(texts.map(canonicalJson)).size !== texts.length)
      fail(`${name} lists a text twice`);
  }
}

const isLostItem = ({ part, after }: PartChange) =>
  ITEM.test(part) && after === undefined;

/** What rebasing promises of each entry (`architecture.md`, "Combining"). */
function checkRebase(
  from: World,
  device: DeviceView,
  entries: readonly HistoryEntry[],
  arrived: readonly HistoryEntry[],
): void {
  const server = device.agreed.world;
  const contested = clustersChanged(from, server);
  // A record or an item can have been made and deleted again in between.
  for (const { device: other, records } of arrived)
    if (other !== entries[0]?.device)
      for (const { collection, key, after, parts } of records)
        if (after === null || parts.some(isLostItem))
          contested.add(clusterOf(collection, key));
  let world = server;
  entries.forEach((old, index) => {
    const entry =
      device.unsent[index] ?? fail(`${nameOfEntry(old)} is missing`);
    const { records: _, ...name } = entry;
    const { records: __, ...oldName } = old;
    if (canonicalJson(name) !== canonicalJson(oldName))
      fail(`${nameOfEntry(old)} became ${canonicalJson(name)}`);
    const free = old.records.every(
      ({ collection, key }) => !contested.has(clusterOf(collection, key)),
    );
    if (free && entry !== old && canonicalJson(entry) !== canonicalJson(old))
      fail(`${nameOfEntry(old)} changed, and nobody touched its records`);
    checkEntry(world, entry);
    const next = replay(world, [entry]);
    checkMeaning(server, old, entry, next, device.world);
    const problem = loadProblem(next, world);
    if (problem) fail(`after ${nameOfEntry(entry)}: ${problem}`);
    world = next;
  });
  const listed = device.unsent.slice(entries.length);
  if (listed.length > 1) fail("conflicts took more than one entry");
  for (const [name, held] of device.world) checkParted(name, held);
  const differs = difference(replay(world, listed), device.world);
  if (differs)
    fail(`${device.id} doesn't hold what its entries say: ${differs}`);
}

const parted = new WeakSet<Held>();
/** Storage reads a record's parts anew, so the log has to name those. */
function checkParted(name: string, held: Held): void {
  if (parted.has(held)) return;
  parted.add(held);
  const parts = splitRecord(held.collection, recordOf(held));
  const said = (of: Held["parts"]) => canonicalJson(Object.fromEntries(of));
  if (said(parts) !== said(held.parts))
    fail(`${name} is in other parts once stored`);
}

/** Orders of a scene's beats join without a clash, and name each beat once. */
function checkBeatOrders(world: World): void {
  for (const held of world.values()) {
    if (openConflict(held, world)?.unit === "data:beats")
      fail(`the order of beats is in conflict: ${held.key}`);
    const beats = held.key.startsWith("scene/")
      ? held.parts.get("data:beats")
      : undefined;
    if (Array.isArray(beats) && new Set(beats).size !== beats.length)
      fail(`${held.key} has a beat twice`);
  }
}

const ITEM = /^(block|beat|branch|version):/;

/** What one device deleted and is still there says so in a conflict. */
function checkDeletions(
  agreed: World,
  server: World,
  local: World,
  combined: World,
): void {
  const lists = ({ collection, key }: Held, unit: string | null) => {
    const held = combined.get(conflictName({ collection, key, unit }));
    const open = held && openConflict(held, combined);
    return open?.texts.some((text) => "gone" in text) ?? false;
  };
  for (const [name, held] of agreed) {
    const now = combined.get(name);
    // Of a discussion, the topic says it for its messages.
    if (!now || readConflict(held) || name.includes("/message/")) continue;
    const [there, here] = [server.get(name), local.get(name)];
    if (there === undefined || here === undefined) {
      if (!lists(held, null))
        fail(`${name} was deleted and is there, unlisted`);
      continue;
    }
    for (const part of held.parts.keys()) {
      if (!ITEM.test(part) || !now.parts.has(part)) continue;
      if (there.parts.has(part) && here.parts.has(part)) continue;
      // An AI segment is only a frame, and a passage says it for its versions.
      if (now.parts.has(part.replace("block:", "children:"))) continue;
      const passage = part.replace(/^version:(.*?)\/.*$/, "branch:$1");
      if (!lists(held, part) && !lists(held, passage))
        fail(`${part} of ${name} was deleted and is there, unlisted`);
    }
  }
}

/** The conflicts of a world that are about parts, by the record's name. */
function conflictsIn(world: World): Map<RecordName, Conflict[]> {
  const found = new Map<RecordName, Conflict[]>();
  for (const held of world.values()) {
    const conflict = openConflict(held, world);
    if (conflict === null || conflict.unit === null) continue;
    const name = nameOf(conflict.collection, conflict.key);
    found.set(name, [...(found.get(name) ?? []), conflict]);
  }
  return found;
}

/** What a conflict's text says of one part of its unit. */
function valueIn(text: Text, unit: string, part: string) {
  if ("gone" in text) return undefined;
  if (!unit.includes("+")) return text.value;
  return isObject(text.value) ? text.value[part] : undefined;
}

/** Content or data taken as one piece, as the merge does when shapes differ. */
const wholeOf = (held: Held, unit: string) =>
  Reflect.get(jsonOf(held), unit) as JsonValue | undefined;

/**
 * Whatever a device made of a part, be it a text, a number or a choice, is in
 * place after combining or listed for that part. A text in a conflict stays
 * there unless the other device, which had it in view, did away with it.
 */
function checkFields(
  agreed: World,
  server: World,
  local: World,
  combined: World,
  /** What devices wrote in a record, of what the server has taken. */
  writesIn: (name: RecordName) => readonly Wrote[],
  /** What this device wrote in it and hasn't sent. */
  unsentIn: (name: RecordName) => readonly Wrote[],
): void {
  const was = conflictsIn(agreed);
  const theirs = conflictsIn(server);
  const ours = conflictsIn(local);
  const listed = conflictsIn(combined);
  for (const [name, now] of combined) {
    const old = agreed.get(name);
    const there = server.get(name);
    const here = local.get(name);
    // `checkDeletions` has the records one of them lacks.
    if (!old || !there || !here || now.collection === "agentRecords") continue;
    if (there === old && here === old) continue;
    if (readConflict(now) || now.key === "sceneOrder") continue;
    // Messages are numbered again, not combined. Their texts are followed.
    if (name.includes("/message/")) continue;
    const open = listed.get(name) ?? [];
    const sides: [string, Held][] = [
      ["the server", there],
      ["this device", here],
    ];
    const kept = (side: Held, part: string) => {
      const value = side.parts.get(part);
      if (same(now.parts.get(part), value)) return true;
      return open.some(({ unit, texts }) => {
        if (unit === null) return false;
        if (unit === "content" || unit === "data") {
          const whole = wholeOf(side, unit);
          return (
            same(whole, wholeOf(now, unit)) ||
            texts.some((text) => same(valueIn(text, unit, unit), whole))
          );
        }
        return (
          unit.split("+").includes(part) &&
          texts.some((text) => same(valueIn(text, unit, part), value))
        );
      });
    };
    for (const part of new Set(
      [old, there, here].flatMap(({ parts }) => [...parts.keys()]),
    )) {
      if (isComposed(part) || isFrame([old, there, here], part)) continue;
      const holders = [old, there, here].filter(({ parts }) => parts.has(part));
      // `checkDeletions` has the items one of them lacks.
      if (ITEM.test(part) && holders.length < 3) continue;
      for (const [who, side] of sides)
        if (
          !same(side.parts.get(part), old.parts.get(part)) &&
          !kept(side, part)
        )
          fail(
            `${part} of ${name}, which ${who} made ${canonicalJson(side.parts.get(part) ?? null)}, is neither in place nor listed`,
          );
    }
    checkListed(
      name,
      now,
      open,
      [
        { held: old, conflicts: was.get(name) ?? [] },
        { held: there, conflicts: theirs.get(name) ?? [] },
        { held: here, conflicts: ours.get(name) ?? [] },
      ],
      writesIn(name),
      unsentIn(name),
      (unit, text) =>
        readConflict(local.get(conflictName({ ...now, unit })))?.texts.some(
          (one) => isSettled(one.ended) && listedKey(one) === listedKey(text),
        ) ?? false,
    );
  }
}
const isFrame = (sides: readonly Held[], part: string) =>
  part.startsWith("block:") &&
  sides.some(({ parts }) => parts.has(part.replace("block:", "children:")));

/** What a part or a coupled few say in a record, as a conflict would put it. */
function textAt(held: Held, unit: string): Text {
  const names = unit.split("+");
  const value =
    names.length > 1
      ? Object.fromEntries(
          names.flatMap((part) => {
            const one = held.parts.get(part);
            return one === undefined ? [] : [[part, one]];
          }),
        )
      : unit === "content" || unit === "data"
        ? wholeOf(held, unit)
        : held.parts.get(unit);
  return value === undefined ? { gone: true } : { value };
}

const hasOwner = ({ parts }: Held, unit: string) =>
  !unit.startsWith("version:") ||
  parts.has(unit.replace(/^version:(.*?)\/.*$/, "branch:$1"));

interface View {
  readonly held: Held;
  readonly conflicts: readonly Conflict[];
}

const listed = (view: View, unit: string, text: ListedText) =>
  view.conflicts.some(
    (other) =>
      other.unit === unit &&
      other.texts.some((one) => listedKey(one) === listedKey(text)),
  );

/** `view` without what it lists in the words of `text` from another change. */
const listingOnly = (view: View, unit: string, text: ListedText): View => ({
  ...view,
  conflicts: view.conflicts
    .filter((other) => other.unit === unit)
    .map((other) => ({
      ...other,
      texts: other.texts.filter((one) => listedKey(one) === listedKey(text)),
    })),
});

function checkListed(
  name: string,
  now: Held,
  open: readonly Conflict[],
  [was, theirs, ours]: readonly [View, View, View],
  writes: readonly Wrote[],
  unsent: readonly Wrote[],
  /** Whether this device had that very text off its list. */
  ended: (unit: string, text: ListedText) => boolean,
): void {
  const says = (a: Text, b: Text) =>
    "gone" in a || "gone" in b
      ? "gone" in a && "gone" in b
      : same(a.value, b.value);
  const inView = (view: View, unit: string, text: Text) =>
    // An alternative that went with its passage was not itself deleted.
    (hasOwner(view.held, unit) && says(textAt(view.held, unit), text)) ||
    view.conflicts.some(
      (other) => other.unit === unit && other.texts.some((t) => says(t, text)),
    );
  for (const [side, other] of [
    [theirs, ours],
    [ours, theirs],
  ] as const)
    for (const { unit, texts } of side.conflicts)
      for (const text of texts) {
        if (unit === null) continue;
        if (inView({ held: now, conflicts: open }, unit, text)) continue;
        // The other device may list the same words again as another change's.
        // This listing of them is still one it settled.
        const replaced = !inView(listingOnly(other, unit, text), unit, text);
        if (replaced && inView(was, unit, text)) continue;
        // It was deleted when both last agreed. The other device put the item
        // back with other words since, as a restore does, or had written over
        // this text where it stood.
        if (replaced && "gone" in textAt(was.held, unit)) {
          const back = !("gone" in textAt(other.held, unit));
          const done = [...writes, ...unsent].some(
            ({ before, after }) =>
              before &&
              inView({ held: before, conflicts: [] }, unit, text) &&
              (back || (after && !("gone" in textAt(after, unit)))) &&
              !(after && says(textAt(after, unit), text)),
          );
          if (done) continue;
        }
        // The item was deleted while it said this, so sync still has it there
        // (decision 16), and somebody settled the listing of it.
        const wentWithIt =
          "gone" in textAt(now, unit) &&
          [...writes, ...unsent].some(
            ({ before, after }) =>
              before &&
              after &&
              inView({ held: before, conflicts: [] }, unit, text) &&
              "gone" in textAt(after, unit),
          );
        if (wentWithIt && !listed(other, unit, text)) continue;
        // The agreed records can lack what it is in, deleted by then. It is
        // back on the server, and somebody wrote over this text where it stood.
        const over = writes.some(
          ({ before, after }) =>
            before &&
            after &&
            hasOwner(after, unit) &&
            inView({ held: before, conflicts: [] }, unit, text) &&
            !says(textAt(after, unit), text),
        );
        if (replaced && side === ours && !hasOwner(was.held, unit) && over)
          continue;
        // Somebody wrote over it where it stood, and this device took it off
        // its list for that. A device that still had it in place, though
        // dismissed, listed it again meanwhile, which says nothing new
        // (docs/rebuild/sync.md, "Conflicts").
        if (side === theirs && over && ended(unit, text)) continue;
        fail(`${canonicalJson(text)} was listed for ${unit} of ${name}`);
      }
}

/**
 * When a clash is found, what stands is something this device put there.
 * Otherwise a text it never touched is in place of the other device's edit,
 * which is then only listed.
 */
function checkPlaces(
  device: DeviceView,
  wrote: ReadonlySet<string>,
  server: World,
  before: World,
  arrived: readonly HistoryEntry[],
  writesIn: (name: RecordName) => readonly Wrote[],
): void {
  // One listed and dismissed again since is no clash this device found.
  const passing = arrived.flatMap(({ records }) =>
    records.flatMap(({ collection, key, parts }) =>
      isConflictKey(key)
        ? parts.flatMap(({ part, before }) =>
            part === "data" && isObject(before) && Array.isArray(before.texts)
              ? before.texts.map((text) =>
                  JSON.stringify([
                    nameOf(collection, key),
                    canonicalJson(text),
                  ]),
                )
              : [],
          )
        : [],
    ),
  );
  const [theirs, ours] = [conflictsIn(server), conflictsIn(before)];
  for (const [name, conflicts] of conflictsIn(device.world))
    for (const { unit, texts } of conflicts) {
      const held = device.world.get(name);
      if (unit === null || held === undefined) continue;
      const known = [...(theirs.get(name) ?? []), ...(ours.get(name) ?? [])]
        .filter((other) => other.unit === unit)
        .flatMap((other) => other.texts.map(canonicalJson));
      const found = texts.filter(
        (text) =>
          !("gone" in text) &&
          !known.includes(canonicalJson(text)) &&
          !passing.includes(
            JSON.stringify([
              conflictName({
                collection: held.collection,
                key: held.key,
                unit,
              }),
              canonicalJson(text),
            ]),
          ),
      );
      if (found.length === 0) continue;
      const parts = unit.split("+");
      // The other device's edit stands, and what is listed is this one's.
      // Of a record or an item the server deleted, that is what it said last.
      const there =
        server.get(name) ??
        writesIn(name)
          .filter(({ after }) => after === undefined)
          .at(-1)?.before;
      if (there && "gone" in textAt(there, unit)) continue;
      if (
        there &&
        canonicalJson(textAt(there, unit)) === canonicalJson(textAt(held, unit))
      )
        continue;
      if (
        !parts.some((part) =>
          wrote.has(written(name, part, held.parts.get(part))),
        )
      )
        fail(
          `${device.id} never wrote ${canonicalJson(textAt(held, unit))}, which stands over ${canonicalJson(found[0])} in ${unit} of ${name}`,
        );
    }
}

/** Each `before` is what stood there. */
function checkEntry(world: World, entry: HistoryEntry): void {
  for (const { collection, key, before, parts } of entry.records) {
    const held = world.get(nameOf(collection, key));
    if ((held?.at ?? null) !== before)
      fail(`${nameOfEntry(entry)} has the wrong time before ${key}`);
    for (const change of parts)
      if (
        canonicalJson(held?.parts.get(change.part)) !==
        canonicalJson(change.before)
      )
        fail(`${nameOfEntry(entry)} says ${change.part} was something else`);
  }
}

/** Parts whose value a merge composes from both devices'. */
const isComposed = (part: string) =>
  isTime(part) ||
  /^(order|beats|branches|children:.*|versions:.*)$/.test(part) ||
  /^data:(beats|nodes|messages|answered|session|pending|id|index)$/.test(part);

/**
 * A rebased entry still says what its change did: each part it kept is left
 * as the change left it, or, where the change took this device's own work
 * back, as the server has it.
 */
function checkMeaning(
  server: World,
  old: HistoryEntry,
  entry: HistoryEntry,
  next: World,
  end: World,
): void {
  const now = new Map(
    entry.records.map((change) => [
      nameOf(change.collection, change.key),
      change,
    ]),
  );
  for (const change of entry.records)
    for (const { part, after } of change.parts) {
      const held = next.get(nameOf(change.collection, change.key));
      if (!same(held?.parts.get(part), after))
        fail(`${nameOfEntry(entry)} doesn't leave ${part} as it says`);
    }
  for (const change of old.records) {
    const { collection, key } = change;
    // It took back what made the record. For another device's edit, what this
    // one had said before that stands again.
    if (change.after === null && isUndo(old.change)) continue;
    if (key === "sceneOrder" || key.startsWith("sync-conflict:")) continue;
    if (collection === "talkRecords" && key.includes("/message/")) continue;
    const name = nameOf(collection, key);
    for (const { part, after } of change.parts) {
      const kept = now.get(name)?.parts.find((other) => other.part === part);
      if (kept === undefined || isComposed(part)) continue;
      // The same for which alternative of a passage an undo puts back in use.
      // The alternatives themselves are parts of their own.
      if (isUndo(old.change) && part.startsWith("branch:")) continue;
      // What went again before this was sent says what the server's last said.
      if (
        /^(block|beat|version):/.test(part) &&
        !end.get(name)?.parts.has(part)
      )
        continue;
      // One that is deleted there comes back with what was said in it last.
      // `checkPuts` follows what this device wrote.
      if (
        ITEM.test(part) &&
        server.has(name) &&
        !server.get(name)?.parts.has(part)
      )
        continue;
      // What it deleted is there for another device's edit to it.
      const there = server.get(name)?.parts;
      const passage = /^version:([^/]+)/.exec(part)?.[1];
      if (!there || (passage && !there.has(`branch:${passage}`))) continue;
      // The frame of an AI segment goes once the two devices emptied it.
      const inFrame = change.parts.find(
        (other) => other.part === `children:${part.slice("block:".length)}`,
      );
      const left = next.get(name)?.parts;
      if (
        kept.after === undefined &&
        inFrame &&
        (namesIn(inFrame.after) ?? []).every((id) => !left?.has(`block:${id}`))
      )
        continue;
      if (!same(kept.after, after) && !same(kept.after, there.get(part)))
        fail(
          `${nameOfEntry(entry)} left ${part} of ${key} as ${canonicalJson(kept.after)}, not ${canonicalJson(after)}`,
        );
    }
  }
}

/** The log makes the server's records at every revision, and every step loads. */
function checkLog(
  first: number,
  states: ReadonlyMap<number, World>,
  final: World,
  log: readonly { readonly rev: number; readonly entry: HistoryEntry }[],
): void {
  let world = states.get(first) as World;
  let rev = first;
  const check = () => {
    const held = states.get(rev) ?? fail(`nobody saw revision ${rev} land`);
    const differs = difference(world, held);
    if (differs) fail(`the log and the records of revision ${rev}: ${differs}`);
  };
  for (const received of log) {
    if (received.rev !== rev) check();
    rev = received.rev;
    checkEntry(world, received.entry);
    const next = replay(world, [received.entry]);
    const problem = loadProblem(next, world);
    if (problem) fail(`after ${nameOfEntry(received.entry)}: ${problem}`);
    world = next;
  }
  check();
  const differs = difference(world, final);
  if (differs) fail(`the log and the final records: ${differs}`);
  const problem = loadProblem(final);
  if (problem) fail(`the final world doesn't load: ${problem}`);
}

/** Texts dismissed when what they are about was deleted, as it is now. */
const dismissedWithWhole = (world: World): string[] =>
  [...world.values()].flatMap((held) => {
    const conflict = readConflict(held);
    if (!conflict || placeOf(conflict, world) !== null) return [];
    const texts = conflict.texts.filter(({ ended }) => ended === "gone");
    return JSON.stringify(texts).match(TEXT) ?? [];
  });

/** What the deleted records of a world say, which sync keeps (decision 16). */
function saidWhenDeleted(world: KeptWorld): Set<string> {
  return textsIn(
    withoutConflicts(
      new Map(
        [...world].flatMap(([name, { deleted, ...held }]) =>
          deleted ? [[name, held] as const] : [],
        ),
      ),
    ),
  );
}

/** No text is gone that nobody replaced, or back in place of a newer one. */
function checkTexts(
  final: World,
  gone: ReadonlySet<string>,
  replaced: readonly Replaced[],
  authors: ReadonlyMap<string, ReadonlySet<string>>,
): void {
  const there = textsIn(final);
  const ends = new Set(replaced.map(({ text }) => text));
  for (const text of authors.keys())
    if (!there.has(text) && !gone.has(text) && !ends.has(text))
      fail(`${text} was saved, and is nowhere`);
  const inPlace = textsIn(withoutConflicts(final));
  // Another device may go back to an older text on purpose.
  const isOnly = (text: string, device: string) =>
    authors.get(text)?.size === 1 && authors.get(text)?.has(device);
  for (const { text, device, by } of replaced) {
    if (!inPlace.has(text) || !isOnly(text, device)) continue;
    for (const newer of by)
      if (isOnly(newer, device) && !inPlace.has(newer) && !ends.has(newer))
        fail(`${device}'s ${text} is back in place of its newer ${newer}`);
  }
}

/**
 * Every time a text was written or put back, something did away with it if it
 * is nowhere now:
 *
 * - somebody wrote over it, though not one who had done so before it was put
 *   back;
 * - or somebody dismissed it who knew of this. A dismissal says nothing of
 *   another device that has taken the text meanwhile, unless that only undid
 *   what the dismissing device never heard of;
 * - or the record it stood in was deleted, and is gone. That record still says
 *   it, so a dismissal elsewhere takes nothing more away. Deleting a record says
 *   nothing of its texts while another device's edit keeps it, and nor does
 *   dismissing them after that.
 */
function checkPuts(
  final: World,
  gone: ReadonlySet<string>,
  puts: readonly Put[],
  taken: readonly Taken[],
  wrote: ReadonlyMap<RecordName, readonly Wrote[]>,
): void {
  const there = textsIn(final);
  const ends = new Map<string, Taken[]>();
  for (const end of taken)
    ends.set(end.text, [...(ends.get(end.text) ?? []), end]);
  for (const { text, entry, known, undoes, again } of puts) {
    if (again || there.has(text) || gone.has(text)) continue;
    const all = ends.get(text) ?? [];
    // One device let it go with its record, and another didn't want it where
    // something else stood: nobody is left who does.
    const unwanted =
      all.some(({ how, gone }) => how === "dismissed" && gone === null) &&
      all.some(({ how, known }) => how === "went" && known.has(entry));
    const ended = all.some((end) => {
      if (end.how === "over") return !known.has(end.entry);
      // Two devices that took a text apart made one change: whoever knew of
      // either dismissed both.
      const knew = puts.some(
        (other) =>
          other.text === text &&
          end.known.has(other.entry) &&
          (other.entry === entry ||
            (!known.has(other.entry) && !other.known.has(entry))),
      );
      if (
        end.how === "dismissed" &&
        !knew &&
        !(undoes && !end.known.has(undoes))
      )
        return false;
      const { gone } = end;
      if (gone === null) return true;
      const name = nameOf(gone.collection, gone.key);
      const isIn = (held: Held | undefined) =>
        held !== undefined &&
        (gone.unit === null || placeOf(gone, new Map([[name, held]])) !== null);
      if (!isIn(final.get(name))) return true;
      // Someone who saw it go made the record anew without it.
      return wrote
        .get(name)
        ?.some(
          ({ known, before, after }) =>
            known.has(end.entry) && !isIn(before) && isIn(after),
        );
    });
    if (!ended && !unwanted)
      fail(
        `${text}, put there by ${entry || "nobody"}, is nowhere, and ${
          all.map((end) => `${end.entry} (${end.how})`).join(", ") || "nobody"
        } did away with it`,
      );
  }
}
