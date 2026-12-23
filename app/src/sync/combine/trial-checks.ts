/**
 * What must hold in the random runs, on simulated devices (`trial.ts`) and on
 * real storage (`stored-trial.ts`): mission worldcrafter-ezlm, criteria 1 and 2.
 *
 * A text is looked for wherever it could be, so the checks know nothing of how
 * merging works. A field such as a number or a choice has no such text, so what
 * each side made of it is followed at every combination (`checkFields`).
 */

import { canonicalJson } from "../../storage/canonical";
import { type HistoryEntry, splitRecord } from "../../storage/change-log";
import type { JsonValue } from "../../storage/types";
import {
  type Conflict,
  conflictName,
  isConflictKey,
  readConflict,
  sameText,
  type Text,
} from "./conflicts";
import { jsonOf } from "./loads";
import { clusterOf, clustersChanged, placeOf } from "./merge";
import { loadProblem } from "./trial-world";
import {
  type Held,
  isObject,
  isTime,
  meaning,
  nameOf,
  namesIn,
  type RecordName,
  recordOf,
  replay,
  same,
  type World,
} from "./world";

// ------------------------------------------------------------------ Texts

const TEXT = /‹[^›]+›/g;
const textsOf = new WeakMap<Held, readonly string[]>();
function textsIn(world: World): Set<string> {
  const found = new Set<string>();
  for (const held of world.values()) {
    let texts = textsOf.get(held);
    if (texts === undefined) {
      // What a conflict says stood in place is a note, and offers no text.
      const said = readConflict(held)?.texts ?? [...held.parts.values()];
      texts = JSON.stringify(said).match(TEXT) ?? [];
      textsOf.set(held, texts);
    }
    for (const text of texts) found.add(text);
  }
  return found;
}

export const withoutConflicts = (world: World): World =>
  new Map([...world].filter(([, held]) => readConflict(held) === null));

const written = (name: string, part: string, value: JsonValue | undefined) =>
  JSON.stringify([name, part, value === undefined ? null : meaning(value)]);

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
  /** Whether the record or passage it was about was already gone. */
  readonly gone: boolean;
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
}

export class TrialError extends Error {}
export const fail = (message: string): never => {
  throw new TrialError(message);
};

/** Is told of all that happens in one run, and throws on what doesn't hold. */
export class Witness {
  readonly stats = { rebases: 0, retries: 0, conflicts: 0 };
  private replaced: Replaced[] = [];
  /** Every text ever saved, with the devices that put it in place. */
  private readonly authors: Map<string, Set<string>>;
  private readonly writes = new Map<RecordName, Wrote[]>();
  private readonly ended: Ended[] = [];
  private readonly listed: Listed[] = [];
  /** Entries that have been rebased, by name. */
  private readonly moved = new Set<string>();
  /** Every value each device put in a part itself (`written`). */
  private readonly made = new Map<string, Set<string>>();
  /** How much of the log each device had when it last combined. */
  private readonly heard = new Map<string, number>();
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
      const conflict = readConflict(was);
      if (conflict && !is) {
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
          place: placeOf(conflict, new Map(held ? [[about, held]] : [])),
          known: earlier,
        });
      }
    }
    // A text put back is in use again, whatever this device knew of its end.
    // Only what had ended it before the edit this takes back still has.
    const back = [...now].filter((text) => !old.has(text));
    const placed = textsIn(withoutConflicts(before));
    // Taking a listed text puts it in place too.
    for (const text of textsIn(withoutConflicts(next)))
      if (!placed.has(text))
        this.authors.set(
          text,
          (this.authors.get(text) ?? new Set()).add(device.id),
        );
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
    for (const entry of device.unsent.slice(waiting.length))
      for (const { collection, key } of entry.records) {
        const name = nameOf(collection, key);
        const old = readConflict(before.get(name))?.texts ?? [];
        const texts = (
          readConflict(device.world.get(name))?.texts ?? []
        ).filter((text) => !old.some((other) => sameText(other, text)));
        this.listed.push({ name, texts, entry: nameOfEntry(entry), known });
      }
    const heard = this.heard.get(device.id) ?? 0;
    this.heard.set(device.id, device.landed.length);
    checkRebase(from, device, waiting, device.landed.slice(heard));
    checkDeletions(from, device.agreed.world, before, device.world);
    // Every state the server had until then, for what it said of something
    // before it was deleted and made anew.
    const past = [...this.states].flatMap(([rev, world]) =>
      rev <= device.agreed.rev ? [world] : [],
    );
    checkFields(from, device.agreed.world, before, device.world, past);
    checkPlaces(device, this.madeBy(device.id), device.agreed.world, before);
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
    checkLog(this.first, this.states, final, log);
    checkTexts(final, this.replaced, this.authors, this.writes);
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
    checkEnded(final, this.ended, this.writes, this.listed, landed);
  }
}

/**
 * A text that somebody settled is listed again only if it was written again,
 * or by someone the settling device hadn't heard from. Nor does a dismissal
 * reach a listing its device didn't know of, by one that didn't know of the
 * dismissal either: neither came first, and listing it twice loses nothing.
 */
function checkEnded(
  final: World,
  ended: readonly Ended[],
  wrote: ReadonlyMap<RecordName, readonly Wrote[]>,
  listed: readonly Listed[],
  landed: readonly Landed[],
): void {
  for (const { conflict, entry: end, known, place, gone } of ended) {
    const open = readConflict(final.get(conflictName(conflict)));
    const name = nameOf(conflict.collection, conflict.key);
    const says = (held: Held | undefined) =>
      placeOf(conflict, new Map(held ? [[name, held]] : []));
    for (const text of open?.texts ?? []) {
      if (!conflict.texts.some((other) => sameText(other, text))) continue;
      // It stood there then, so it is listed once somebody replaces it. Until
      // they do, only the settled conflict itself can say it.
      const stands = placeOf(conflict, final);
      const replaced = !(stands && sameText(stands, text));
      // Someone who hadn't heard deleted the record it stood in, and so left
      // the list as the only place that said it. A third may keep the record.
      const deleted = (wrote.get(name) ?? []).some(
        ({ entry, after }) => !known.has(entry) && after === undefined,
      );
      if (place && sameText(place, text) && (replaced || deleted)) continue;
      const writes = wrote.get(name) ?? [];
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
      // said, which only the entry as it landed shows.
      const kept = back.some(({ after }) => {
        const is = says(after.get(name));
        return is !== null && !("gone" in is) && sameText(is, text);
      });
      // One dismissed because the record was gone is listed again once another
      // device keeps the record.
      const anew = gone && back.length > 0;
      if (!again && !apart && !kept && !anew)
        fail(`${canonicalJson(text)} of ${name} was settled, and is back`);
    }
  }
}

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

/** What rebasing promises of each entry (`architecture.md`, "Combining"). */
function checkRebase(
  from: World,
  device: DeviceView,
  entries: readonly HistoryEntry[],
  arrived: readonly HistoryEntry[],
): void {
  const server = device.agreed.world;
  const contested = clustersChanged(from, server);
  // A record can have been made and deleted again in between.
  for (const { device: other, records } of arrived)
    if (other !== entries[0]?.device)
      for (const { collection, key } of records)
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
    checkMeaning(server, old, entry, next);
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

const ITEM = /^(block|beat|branch|version):/;

/** What one device deleted and is still there says so in a conflict. */
function checkDeletions(
  agreed: World,
  server: World,
  local: World,
  combined: World,
): void {
  const lists = ({ collection, key }: Held, unit: string | null) =>
    readConflict(
      combined.get(conflictName({ collection, key, unit })),
    )?.texts.some((text) => "gone" in text) ?? false;
  for (const [name, held] of agreed) {
    const now = combined.get(name);
    // Of a discussion, the topic says it for its messages.
    if (!now || readConflict(held) || name.includes("/message/")) continue;
    const [there, here] = [server.get(name), local.get(name)];
    if (there === undefined || here === undefined) {
      if (!lists(held, null)) fail(`${name} outlived its deletion, unlisted`);
      continue;
    }
    for (const part of held.parts.keys()) {
      if (!ITEM.test(part) || !now.parts.has(part)) continue;
      if (there.parts.has(part) && here.parts.has(part)) continue;
      // An AI segment is only a frame, and a passage says it for its versions.
      if (now.parts.has(part.replace("block:", "children:"))) continue;
      const passage = part.replace(/^version:(.*?)\/.*$/, "branch:$1");
      if (!lists(held, part) && !lists(held, passage))
        fail(`${part} of ${name} outlived its deletion, unlisted`);
    }
  }
}

/** The conflicts of a world that are about parts, by the record's name. */
function conflictsIn(world: World): Map<RecordName, Conflict[]> {
  const found = new Map<RecordName, Conflict[]>();
  for (const held of world.values()) {
    const conflict = readConflict(held);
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
  past: readonly World[],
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
      past.flatMap((world) => world.get(name) ?? []),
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

function checkListed(
  name: string,
  now: Held,
  open: readonly Conflict[],
  [was, theirs, ours]: readonly [View, View, View],
  /** The record at every revision until then. */
  past: readonly Held[],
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
        const replaced = !inView(other, unit, text);
        if (replaced && inView(was, unit, text)) continue;
        // The agreed records can lack what it is in, deleted by then. It is
        // back on the server, where somebody has replaced this text since.
        const stood = past.some((held) =>
          inView({ held, conflicts: [] }, unit, text),
        );
        if (replaced && side === ours && hasOwner(theirs.held, unit) && stood)
          continue;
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
): void {
  const [theirs, ours] = [conflictsIn(server), conflictsIn(before)];
  for (const [name, conflicts] of conflictsIn(device.world))
    for (const { unit, texts } of conflicts) {
      const held = device.world.get(name);
      if (unit === null || held === undefined) continue;
      const known = [...(theirs.get(name) ?? []), ...(ours.get(name) ?? [])]
        .filter((other) => other.unit === unit)
        .flatMap((other) => other.texts.map(canonicalJson));
      const found = texts.filter(
        (text) => !("gone" in text) && !known.includes(canonicalJson(text)),
      );
      if (found.length === 0) continue;
      const parts = unit.split("+");
      // The other device's edit stands, and what is listed is this one's.
      const there = server.get(name);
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
  /^data:(nodes|messages|answered|session|pending|id|index)$/.test(part);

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
    // one had said before that stands again (decision 14).
    if (change.after === null && isUndo(old.change)) continue;
    if (key === "sceneOrder" || key.startsWith("sync-conflict:")) continue;
    if (collection === "talkRecords" && key.includes("/message/")) continue;
    const name = nameOf(collection, key);
    for (const { part, after } of change.parts) {
      const kept = now.get(name)?.parts.find((other) => other.part === part);
      if (kept === undefined || isComposed(part)) continue;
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

/** No text is gone that nobody replaced, or back in place of a newer one. */
function checkTexts(
  final: World,
  replaced: readonly Replaced[],
  authors: ReadonlyMap<string, ReadonlySet<string>>,
  wrote: ReadonlyMap<RecordName, readonly Wrote[]>,
): void {
  const there = textsIn(final);
  const ends = new Set(replaced.map(({ text }) => text));
  for (const text of authors.keys())
    if (!there.has(text) && !ends.has(text))
      fail(`${text} was saved, and is nowhere`);
  // Deleting a record says nothing of the texts in it: they are there as long
  // as another device's edit keeps the record.
  for (const text of ends) {
    if (there.has(text)) continue;
    const all = replaced.filter((end) => end.text === text);
    // Someone who saw it go may have made the record anew without it.
    const chosen = (name: RecordName) =>
      wrote
        .get(name)
        ?.some(
          ({ before, known }) =>
            !before && all.some(({ entry }) => known.has(entry)),
        );
    const kept = all.find(
      ({ went }) => went && final.has(went) && !chosen(went),
    );
    if (kept && all.every(({ went }) => went))
      fail(`${text} went with ${kept.went}, which is still there`);
  }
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
