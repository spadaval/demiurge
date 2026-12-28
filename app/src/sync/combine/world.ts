/**
 * A world as combining reads it: every record the change log keeps, already
 * taken apart by `splitRecord`. Records are never changed in place, so two
 * states share the ones they have in common and compare them by identity.
 */

import { canonicalJson } from "../../storage/canonical";
import {
  type HistoryEntry,
  joinRecord,
  LOGGED_COLLECTIONS,
  type LoggedCollectionName,
  type PartChange,
  type RecordChange,
  splitRecord,
  type WorldState,
} from "../../storage/change-log";
import { type JsonValue, SYNC_FIELDS } from "../../storage/types";

export type Parts = ReadonlyMap<string, JsonValue>;

/** A record sync keeps, whether it is there or deleted. */
export interface Kept {
  readonly collection: LoggedCollectionName;
  readonly key: string;
  /** The record's change time (`SYNC_FIELDS`). It is never compared. */
  readonly at: number;
  /** What it says, or said when it was deleted. */
  readonly parts: Parts;
  readonly deleted?: true;
  /** The paragraphs, beats, passages and alternatives deleted from it. */
  readonly lost?: Parts;
}
/** A record that is there. */
export interface Held extends Kept {
  readonly deleted?: never;
}

export type RecordName = `${LoggedCollectionName}/${string}`;
export const nameOf = (
  collection: LoggedCollectionName,
  key: string,
): RecordName => `${collection}/${key}`;

export type World = ReadonlyMap<RecordName, Held>;
/** A world with what was deleted from it (`remember`). */
export type KeptWorld = ReadonlyMap<RecordName, Kept>;

export const liveOf = (kept: Kept | undefined): Held | undefined =>
  kept?.deleted ? undefined : (kept as Held | undefined);
export const liveWorld = (world: KeptWorld): Map<RecordName, Held> =>
  new Map(
    [...world].filter((one): one is [RecordName, Held] => !one[1].deleted),
  );

export interface HeldRecord {
  readonly collection: LoggedCollectionName;
  readonly record: JsonValue;
}

/** Records as a state, as `createReplay` starts from. */
export function stateFrom(records: readonly HeldRecord[]): WorldState {
  const state = Object.fromEntries(
    LOGGED_COLLECTIONS.map((name): [string, JsonValue[]] => [name, []]),
  );
  for (const { collection, record } of records) state[collection]?.push(record);
  // Storage or `checkStoredRecord` vouches for each record's shape.
  return state as unknown as WorldState;
}

export function worldOf(state: WorldState): World {
  const world = new Map<RecordName, Held>();
  for (const collection of LOGGED_COLLECTIONS)
    for (const record of state[collection]) {
      const fields = SYNC_FIELDS[collection];
      const key = String(Reflect.get(record, fields.key));
      world.set(nameOf(collection, key), {
        collection,
        key,
        at: Number(Reflect.get(record, fields.changedAt)),
        parts: splitRecord(collection, record),
      });
    }
  return world;
}

export const recordOf = ({ collection, key, at, parts }: Kept) =>
  joinRecord(collection, key, at, parts);

/** The records of a world, ascending by key, as storage lists them. */
export function stateOfWorld(world: World): WorldState {
  const held = [...world.values()].sort((a, b) =>
    a.key < b.key ? -1 : a.key > b.key ? 1 : 0,
  );
  // Each record is what `splitRecord` was given, so it has its type.
  return Object.fromEntries(
    LOGGED_COLLECTIONS.map((name) => [
      name,
      held.filter(({ collection }) => collection === name).map(recordOf),
    ]),
  ) as unknown as WorldState;
}

export const isObject = (
  value: unknown,
): value is { readonly [key: string]: JsonValue } =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A list of names, or null when the value is anything else. */
export const namesIn = (value: JsonValue | undefined): string[] | null =>
  Array.isArray(value) && value.every((item) => typeof item === "string")
    ? (value as string[])
    : null;

/** What a value says. A beat or alternative's own `updatedAt` isn't part of it. */
export function meaning(value: JsonValue): string {
  if (!isObject(value) || !("updatedAt" in value)) return canonicalJson(value);
  const { updatedAt: _, ...rest } = value;
  return canonicalJson(rest);
}

export const same = (a: JsonValue | undefined, b: JsonValue | undefined) =>
  a === b || (a !== undefined && b !== undefined && meaning(a) === meaning(b));

/** Moves with every save of its record, so it is no edit of its own. */
export const isTime = (part: string) => part === "data:updatedAt";

/** Whether two records say the same, whenever each was saved. */
export function sameParts(a: Parts, b: Parts): boolean {
  if (a === b) return true;
  for (const [part, value] of a)
    if (!isTime(part) && !same(value, b.get(part))) return false;
  for (const part of b.keys()) if (!isTime(part) && !a.has(part)) return false;
  return true;
}

/** The change from one state of a record to another; null when there is none. */
export function changeBetween(
  before: Held | undefined,
  after: Held | undefined,
): RecordChange | null {
  const held = after ?? before;
  if (held === undefined || before === after) return null;
  const old: Parts = before?.parts ?? new Map();
  const next: Parts = after?.parts ?? new Map();
  const parts: PartChange[] = [];
  for (const [part, value] of old) {
    const now = next.get(part);
    if (now === undefined) parts.push({ part, before: value });
    else if (now !== value && JSON.stringify(now) !== JSON.stringify(value))
      parts.push({ part, before: value, after: now });
  }
  for (const [part, value] of next)
    if (!old.has(part)) parts.push({ part, after: value });
  const times = { before: before?.at ?? null, after: after?.at ?? null };
  return parts.length === 0 && times.before === times.after
    ? null
    : { collection: held.collection, key: held.key, ...times, parts };
}

export function changesBetween(before: World, after: World): RecordChange[] {
  const names = new Set([...before.keys(), ...after.keys()]);
  return [...names].flatMap(
    (name) => changeBetween(before.get(name), after.get(name)) ?? [],
  );
}

/** A record after a change; undefined when the change deleted it. */
export function applyChange(
  held: Held | undefined,
  { collection, key, after, parts }: RecordChange,
): Held | undefined {
  if (after === null) return undefined;
  const next = new Map(held?.parts);
  for (const change of parts) {
    if (change.after === undefined) next.delete(change.part);
    else next.set(change.part, change.after);
  }
  return { collection, key, at: after, parts: next };
}

export function put(
  world: Map<RecordName, Held>,
  name: RecordName,
  held: Held | undefined,
): void {
  if (held === undefined) world.delete(name);
  else world.set(name, held);
}

/** A world after `entries`, in order. */
export function replay(
  world: World,
  entries: readonly Pick<HistoryEntry, "records">[],
): World {
  const next = new Map(world);
  for (const { records } of entries)
    for (const change of records) {
      const name = nameOf(change.collection, change.key);
      put(next, name, applyChange(next.get(name), change));
    }
  return next;
}

// ------------------------------------------------------------------ Deleted

/** A part of a record that is deleted by itself. */
export const isItem = (part: string) =>
  /^(block|beat|branch|version):/.test(part);

/** The change a text came from, by the names the log has for them. */
export interface TextSource {
  readonly device: string;
  readonly change: string;
}
export interface Source {
  readonly source: TextSource;
  /** Its place in the row of changes, to tell which came later. */
  readonly nth: number;
}
/** The last change to each part, and to each record's being there. */
export type Sources = ReadonlyMap<string, Source>;
/** `part` is null for the record itself, and "*" for anything in it. */
export const sourceKey = (
  name: RecordName,
  part: string | null,
  is: "said" | "gone",
) => JSON.stringify([name, part, is]);

/** A record after a change, with what the change deleted. */
function keepChange(was: Kept | undefined, change: RecordChange): Kept {
  const { collection, key, before, parts } = change;
  const now = applyChange(liveOf(was), change);
  if (now === undefined) {
    // A log always says what it deletes, so this is only for one made anew.
    const said = new Map(
      parts.flatMap(({ part, before }) =>
        before === undefined ? [] : [[part, before] as const],
      ),
    );
    return {
      ...(was ?? { collection, key, at: before ?? 0, parts: said }),
      deleted: true,
    };
  }
  const lost = new Map(was?.lost);
  // An AI segment is only a frame around its blocks.
  const isFrame = (part: string) =>
    part.startsWith("block:") &&
    was?.parts.has(part.replace("block:", "children:"));
  for (const [part, value] of was?.parts ?? [])
    if ((isItem(part) && !isFrame(part)) || part.startsWith("versions:"))
      lost.set(part, value);
  for (const part of now.parts.keys()) lost.delete(part);
  return lost.size === 0 ? now : { ...now, lost };
}

/** What `remember` makes of a world and the changes to it. */
export interface Remembered {
  readonly world: KeptWorld;
  readonly sources: Sources;
  /** The entries that led there. */
  readonly entries: readonly HistoryEntry[];
}

/**
 * A world after `entries`, in order, as `replay` makes it, but nothing in it
 * is forgotten: what was deleted keeps its last contents.
 */
export function remember(
  world: KeptWorld,
  entries: readonly HistoryEntry[],
): Remembered {
  const next = new Map(world);
  const sources = new Map<string, Source>();
  let nth = 0;
  for (const { records, device, change } of entries)
    for (const record of records) {
      const name = nameOf(record.collection, record.key);
      const from = { source: { device, change }, nth: nth++ };
      const note = (part: string | null, isGone: boolean) =>
        sources.set(sourceKey(name, part, isGone ? "gone" : "said"), from);
      next.set(name, keepChange(next.get(name), record));
      note(null, record.after === null);
      if (record.after === null) continue;
      note("*", false);
      for (const { part, after } of record.parts)
        note(part, after === undefined);
    }
  return { world: next, sources, entries };
}
