/**
 * Takes one recorded change back, record by record and part by part
 * (docs/rebuild/history.md, "Undoing a change"). A part goes back only while
 * it still says what the change left. Otherwise the newer version stays, and
 * the older one is listed.
 *
 * This works on records alone and does no I/O. What one record needs of
 * another is `undo.ts`'s to decide: it holds records back with `keep`.
 */

import { canonicalJson } from "../storage/canonical";
import {
  type HistoryEntry,
  joinRecord,
  type LoggedCollectionName,
  type PartChange,
  type RecordChange,
  splitRecord,
} from "../storage/change-log";
import type { JsonValue } from "../storage/types";
import { isConflictKey } from "../sync/combine/conflicts";
import { emptyTimeline } from "../time/timeline";
import { type Keepers, withBeatRows } from "./beats";
import type { StoryRow } from "./references";

/** Why something a change did is still there after an undo. */
export type StayReason =
  /** It was changed again since. */
  | "changed"
  /** It is gone, so there is nothing to put the older text in. */
  | "removed"
  /** Something written since uses it. */
  | "needed"
  /** Putting it back would point at something that is gone. */
  | "missing"
  /** Its writing is in Trash. */
  | "trashed"
  /** Without it the app couldn't read the result. */
  | "unreadable";

/**
 * Something an undo left as it was. It names the part and holds none of what
 * the part said: that is the log's, which may still be rewritten until a
 * server has it. `withOlder` reads it.
 */
export interface StayedPart {
  readonly collection: LoggedCollectionName;
  readonly key: string;
  /** A part (`splitRecord`), or null for the whole record. */
  readonly part: string | null;
  readonly reason: StayReason;
}

export interface Stayed extends StayedPart {
  /** What it said before the change; null when it wasn't there. */
  readonly older: JsonValue | null;
}

export type RecordName = `${LoggedCollectionName}/${string}`;
export const recordName = (
  collection: LoggedCollectionName,
  key: string,
): RecordName => `${collection}/${key}`;

export interface RecordPlan {
  readonly collection: LoggedCollectionName;
  readonly key: string;
  /** The change made it, so taking the change back would remove it. */
  readonly created: boolean;
  /** As it is; undefined when it isn't there. */
  readonly current: unknown;
  /** As it should be; undefined to remove it. */
  readonly next: unknown;
}

export interface UndoPlan {
  readonly records: ReadonlyMap<RecordName, RecordPlan>;
  readonly stayed: readonly Stayed[];
}

type Parts = Map<string, JsonValue>;

/**
 * Whether undo may touch a record. Conversations are kept as they were said.
 * Requests and agent sessions are never in an entry's records, and the
 * story's identity markers are written anew with the story records they mark.
 * A conflict between two devices ends only when someone settles it, whatever
 * else goes back.
 */
export const undoable = (collection: LoggedCollectionName, key: string) =>
  collection !== "talkRecords" &&
  collection !== "agentRecords" &&
  !(collection === "annotations" && isConflictKey(key));

const isObject = (
  value: unknown,
): value is { readonly [key: string]: JsonValue } =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Moves with every edit of its record, so it isn't an edit of its own. */
const isTime = (part: string) => part === "data:updatedAt";

const comparable = (value: JsonValue | undefined) => {
  if (!isObject(value) || !("updatedAt" in value)) return canonicalJson(value);
  const { updatedAt: _, ...rest } = value;
  return canonicalJson(rest);
};
/** Whether two versions of a part say the same, whenever each was saved. */
export const samePart = (a: JsonValue | undefined, b: JsonValue | undefined) =>
  a === undefined || b === undefined
    ? a === b
    : comparable(a) === comparable(b);

const list = (value: JsonValue | undefined): string[] =>
  Array.isArray(value) ? value.map(String) : [];

// ------------------------------------------------------------------ Lists

/** The lists of a record whose items are parts of their own. */
const isList = (part: string) =>
  part === "order" ||
  part === "beats" ||
  part === "branches" ||
  part.startsWith("children:") ||
  part.startsWith("versions:");

/** Whether a part is a list whose items are kept on their own. */
export const isListPart = (
  collection: LoggedCollectionName,
  key: string,
  part: string,
) =>
  isList(part) ||
  (collection === "storyRecords" && key === "sceneOrder" && part === "data") ||
  isBeatOrder(collection, key, part);

/** A scene's list of its beats, each of which is a record of its own. */
const isBeatOrder = (
  collection: LoggedCollectionName,
  key: string,
  part: string,
) =>
  collection === "storyRecords" &&
  key.startsWith("scene/") &&
  part === "data:beats";

/** The part that holds item `id` of `list`. */
function itemPart(of: string, id: string): string {
  if (of === "beats") return `beat:${id}`;
  if (of === "branches") return `branch:${id}`;
  if (of.startsWith("versions:"))
    return `version:${of.slice("versions:".length)}/${id}`;
  return `block:${id}`;
}

/** The list an item can hold: an AI segment's blocks, a passage's versions. */
function nestedList(item: string): string | null {
  if (item.startsWith("block:")) return `children:${item.slice(6)}`;
  if (item.startsWith("branch:")) return `versions:${item.slice(7)}`;
  return null;
}

/**
 * `current` with what a change did to the list taken back. `gone` items leave
 * and `back` items return beside a neighbour they had. When the change moved
 * items and nobody has moved them since, they go back too.
 */
export function restoreList(
  current: readonly string[],
  before: readonly string[],
  after: readonly string[],
  gone: ReadonlySet<string>,
  back: ReadonlySet<string>,
): { readonly items: string[]; readonly movedSince: boolean } {
  let items = current.filter((id) => !gone.has(id));
  const inBefore = new Set(before);
  const inAfter = new Set(after);
  const common = new Set(
    items.filter((id) => inBefore.has(id) && inAfter.has(id)),
  );
  const only = (ids: readonly string[]) => ids.filter((id) => common.has(id));
  const was = only(before);
  const left = only(after);
  let movedSince = false;
  if (was.join("\0") !== left.join("\0")) {
    const now = only(items).join("\0");
    if (now === left.join("\0")) {
      const order = was.values();
      items = items.map((id) =>
        common.has(id) ? (order.next().value ?? id) : id,
      );
    } else if (now !== was.join("\0")) movedSince = true;
  }
  before.forEach((id, index) => {
    if (!back.has(id) || items.includes(id)) return;
    for (let i = index - 1; i >= 0; i--) {
      const at = items.indexOf(before[i] as string);
      if (at === -1) continue;
      items.splice(at + 1, 0, id);
      return;
    }
    for (let i = index + 1; i < before.length; i++) {
      const at = items.indexOf(before[i] as string);
      if (at === -1) continue;
      items.splice(at, 0, id);
      return;
    }
    items.push(id);
  });
  return { items, movedSince };
}

const NONE: ReadonlySet<string> = new Set();

/**
 * `now` with the items it shares with `older` in their older order, or null
 * when they are in it already. Whatever was added since keeps its place, and
 * nothing that has gone comes back.
 */
export function olderOrder(
  now: JsonValue | undefined,
  older: JsonValue | undefined,
): string[] | null {
  const current = list(now);
  const { items } = restoreList(current, list(older), current, NONE, NONE);
  return items.join("\0") === current.join("\0") ? null : items;
}

// ------------------------------------------------------------------ One record

/** What a part said when the change that made its record began. */
function beginning(
  collection: LoggedCollectionName,
  key: string,
  { part, after }: PartChange,
  passages: boolean,
): JsonValue | undefined {
  // Every story has these, so making one is only writing its fields.
  if (collection === "storyRecords" && isSingle(key))
    return SINGLE_FIELDS[part] ?? after;
  if (!passages) return undefined;
  if (part === "beats" || part === "branches") return [];
  return part.startsWith("field:") || part.startsWith("data:")
    ? after
    : undefined;
}

/** Holds everything about one document's passages, which come and go. */
const isPassages = (
  collection: LoggedCollectionName,
  { parts }: RecordChange,
) =>
  collection === "annotations" &&
  parts.some(({ part }) => part === "beats" || part === "branches");

/** What each part said before a change. `changes` is oldest first. */
function partsBefore(
  changes: readonly RecordChange[],
): ReadonlyMap<string, JsonValue | undefined> {
  const before = new Map<string, JsonValue | undefined>();
  changes.forEach((change, index) => {
    const { collection, key } = change;
    const made = index === 0 && change.before === null;
    const passages = isPassages(collection, change);
    for (const part of change.parts)
      if (!before.has(part.part))
        before.set(
          part.part,
          made ? beginning(collection, key, part, passages) : part.before,
        );
  });
  return before;
}

/** What a part, or the whole record, said before; null when it wasn't there. */
function olderOf(
  changes: readonly RecordChange[],
  part: string | null,
): JsonValue | null {
  const before = partsBefore(changes);
  if (part !== null) return before.get(part) ?? null;
  return changes.length === 0 || changes[0]?.before === null
    ? null
    : Object.fromEntries(
        [...before].flatMap(([name, value]) =>
          value === undefined ? [] : [[name, value]],
        ),
      );
}

/**
 * What stayed when the change with `entries` was undone, with what it said.
 * `rows` are the story's records as they are, and `keepers` the annotations
 * that held beats (`loadKeepers`), by which a beat's part can be
 * one that the log has in its document's annotation (`./beats.ts`).
 */
export function withOlder(
  entries: readonly HistoryEntry[],
  stayed: readonly StayedPart[],
  rows: Iterable<StoryRow>,
  keepers: Keepers,
): Stayed[] {
  const logged = changedRecords(entries);
  const said = changedRecords(withBeatRows(entries, rows, keepers).entries);
  return stayed.map(({ collection, key, part, reason }) => {
    const name = recordName(collection, key);
    const has = (changes: readonly RecordChange[] | undefined) =>
      changes?.some(
        ({ parts }) => part === null || parts.some((p) => p.part === part),
      );
    const changes = has(said.get(name)) ? said.get(name) : logged.get(name);
    return {
      collection,
      key,
      part,
      reason,
      older: olderOf(changes ?? [], part),
    };
  });
}

/** Undoes a record's changes, newest first. */
function undoRecord(
  collection: LoggedCollectionName,
  key: string,
  current: unknown,
  changes: readonly RecordChange[],
  /** Blocks that have to stay at the top of the text (`planUndo`). */
  used: ReadonlySet<string>,
  /** Parts that stay as they are, because something written since uses them. */
  needed: ReadonlySet<string>,
  /** Whether a beat of this scene is there once its own record is undone. */
  hasBeat: (id: string) => boolean,
) {
  let state: Parts | null =
    current === undefined ? null : new Map(splitRecord(collection, current));
  const initial = state && new Map(state);
  const blocked = new Map<string, StayReason>(
    [...needed].map((part) => [part, "needed"]),
  );
  let whole: StayReason | null = null;
  const isOrder = collection === "storyRecords" && key === "sceneOrder";

  const block = (part: string, reason: StayReason) => {
    if (!blocked.has(part)) blocked.set(part, reason);
  };

  const plain = (parts: Parts, { part, before, after }: PartChange) => {
    const now = parts.get(part);
    if (blocked.has(part)) return;
    if (samePart(now, before)) return;
    if (!samePart(now, after)) {
      if (!isTime(part)) block(part, now === undefined ? "removed" : "changed");
      return;
    }
    if (before === undefined) parts.delete(part);
    else parts.set(part, before);
  };

  /** Undoes what a change did to the lists, and to what they list. */
  const structure = (parts: Parts, changed: readonly PartChange[]) => {
    const lists = changed.filter(({ part }) => isList(part));
    if (lists.length === 0) return;
    const was = new Map(changed.map(({ part, before }) => [part, before]));
    const left = new Map(changed.map(({ part, after }) => [part, after]));
    /** Which list holds each item, on one side. */
    const places = (side: Iterable<readonly [string, JsonValue | undefined]>) =>
      new Map(
        [...side].flatMap(([part, ids]) =>
          isList(part)
            ? list(ids).map((id) => [itemPart(part, id), part] as const)
            : [],
        ),
      );
    const before = places(was);
    const after = places(left);
    const now = places(parts);
    const leaves = new Set<string>();
    const returns = new Set<string>();
    const created = [...after.keys()].filter((item) => !before.has(item));
    const removed = [...before.keys()].filter((item) => !after.has(item));
    const usedHere = (item: string) =>
      now.get(item) === "order" && used.has(idOfItem(item));
    const moved = [...before.keys()].filter(
      (item) =>
        after.has(item) &&
        after.get(item) !== before.get(item) &&
        !usedHere(item),
    );

    for (const item of created) {
      if (!now.has(item)) blocked.delete(item);
      else if (blocked.has(item) || !samePart(parts.get(item), left.get(item)))
        block(item, "changed");
      else leaves.add(item);
    }
    for (const item of removed) {
      if (!now.has(item)) returns.add(item);
      else if (!samePart(parts.get(item), was.get(item)))
        block(item, "changed");
    }
    for (const item of moved)
      if (now.get(item) === after.get(item)) {
        leaves.add(item);
        returns.add(item);
      }

    // A list whose owner is gone for good can't be put back, so what it held
    // stays where it is.
    const ownerOf = (part: string) =>
      part.startsWith("children:")
        ? `block:${part.slice("children:".length)}`
        : part.startsWith("versions:")
          ? `branch:${part.slice("versions:".length)}`
          : null;
    const homeless = new Set(
      lists.flatMap(({ part }) => {
        const owner = ownerOf(part);
        return parts.has(part) || owner === null || returns.has(owner)
          ? []
          : [part];
      }),
    );
    for (const item of [...returns])
      if (homeless.has(before.get(item) ?? "")) {
        returns.delete(item);
        // One the change took out is lost with its list. The rest only moved.
        if (!leaves.delete(item)) block(item, "removed");
      }

    // Something the change made stays while something in it, or something
    // that names it, does.
    const stays = (item: string) => leaves.has(item) && !returns.has(item);
    const keep = (item: string) => {
      leaves.delete(item);
      block(item, "needed");
    };
    for (const item of created) {
      if (!stays(item)) continue;
      const held = nestedList(item);
      const inside = held === null ? [] : list(parts.get(held));
      if (usedHere(item)) {
        keep(item);
        // It is used with all it says.
        for (const id of inside) {
          const child = itemPart(held as string, id);
          if (leaves.delete(child) && !returns.delete(child))
            block(child, "needed");
        }
        continue;
      }
      const rest = inside.filter(
        (id) => !leaves.has(itemPart(held as string, id)),
      );
      if (rest.length > 0) keep(item);
    }
    for (const [item, place] of now) {
      const held = nestedList(item);
      if (held === null || !parts.has(held) || leaves.has(item)) continue;
      const inside = list(parts.get(held)).map((id) => itemPart(held, id));
      // A passage the change made is one choice between its versions: when it
      // stays, they all do. And nothing may be left holding nothing.
      const together = item.startsWith("branch:") && created.includes(item);
      if (
        inside.length > 0 &&
        place !== undefined &&
        (together || inside.every((id) => leaves.has(id))) &&
        ![...returns].some((id) => before.get(id) === held)
      )
        // Said once, of the passage, when it stays with all its versions.
        for (const id of inside)
          if (leaves.delete(id) && !returns.delete(id) && !together)
            block(id, "needed");
    }
    for (const item of created) {
      if (!stays(item)) continue;
      if (item.startsWith("beat:")) {
        const id = item.slice("beat:".length);
        const named = [...parts].some(
          ([part, value]) => part.startsWith("anchor:") && value === id,
        );
        if (named) keep(item);
      } else if (item.startsWith("version:")) {
        const [, branch = "", id = ""] =
          /^version:([^/]*)\/(.*)$/.exec(item) ?? [];
        const owner = parts.get(`branch:${branch}`);
        if (
          !leaves.has(`branch:${branch}`) &&
          isObject(owner) &&
          (owner.activeVersionId === id || owner.originalVersionId === id)
        )
          keep(item);
      }
    }

    // What returns needs its content first, and a list to go in.
    for (const item of returns) {
      const old = was.get(item);
      if (old !== undefined && !now.has(item)) parts.set(item, old);
    }
    for (const { part, before: old, after: next } of lists) {
      if (homeless.has(part) || (!parts.has(part) && old === undefined))
        continue;
      const ids = (value: Iterable<string>, at: ReadonlyMap<string, string>) =>
        new Set(
          [...value].filter((item) => at.get(item) === part).map(idOfItem),
        );
      const { items, movedSince } = restoreList(
        list(parts.get(part)),
        list(old),
        list(next),
        ids(leaves, now),
        ids(returns, before),
      );
      if (movedSince) block(part, "changed");
      parts.set(part, items);
    }
    for (const item of created) {
      if (!stays(item) || !now.has(item)) continue;
      parts.delete(item);
      const held = nestedList(item);
      if (held !== null) parts.delete(held);
    }
    // A segment whose blocks have all gone elsewhere since isn't put back.
    for (const item of removed) {
      const held = nestedList(item);
      if (
        held === null ||
        !returns.has(item) ||
        !parts.has(held) ||
        list(parts.get(held)).length > 0
      )
        continue;
      parts.delete(item);
      parts.delete(held);
      const at = before.get(item) as string;
      parts.set(
        at,
        list(parts.get(at)).filter((id) => itemPart(at, id) !== item),
      );
    }
  };

  /** The parts one entry changed. */
  const undoParts = (parts: Parts, changed: readonly PartChange[]) => {
    if (isOrder) {
      for (const { part, before, after } of changed)
        if (part === "data") {
          const { items, movedSince } = restoreList(
            list(parts.get(part)),
            list(before),
            list(after),
            NONE,
            new Set(list(before)),
          );
          if (movedSince) block(part, "changed");
          parts.set(part, items);
        }
      return;
    }
    // Something listed is judged with its list when the change added or
    // removed it, since then it is there or not as a whole.
    const listed = new Set(
      changed.flatMap(({ part, before, after }) =>
        isList(part)
          ? [...list(before), ...list(after)].map((id) => itemPart(part, id))
          : [],
      ),
    );
    for (const change of changed) {
      const { part, before, after } = change;
      if (isList(part)) continue;
      if (isBeatOrder(collection, key, part)) {
        const [was, left] = [list(before), list(after)];
        const { items, movedSince } = restoreList(
          list(parts.get(part)),
          was,
          left,
          new Set(left.filter((id) => !was.includes(id) && !hasBeat(id))),
          new Set(was.filter((id) => !left.includes(id) && hasBeat(id))),
        );
        if (movedSince) block(part, "changed");
        if (items.length > 0) parts.set(part, items);
        else parts.delete(part);
        continue;
      }
      if (listed.has(part) && (before === undefined || after === undefined))
        continue;
      plain(parts, change);
    }
    structure(parts, changed);
  };

  for (const change of changes) {
    const made = change.before === null;
    const deleted = change.after === null;
    if (whole !== null) continue;
    const begun = () =>
      change.parts.map(({ before: _, ...part }) => {
        const before = beginning(
          collection,
          key,
          part,
          isPassages(collection, change),
        );
        return before === undefined ? part : { ...part, before };
      });
    if (state === null) {
      if (deleted)
        state = new Map(
          change.parts.flatMap(({ part, before }) =>
            before === undefined ? [] : [[part, before]],
          ),
        );
      else if (!made)
        for (const { part } of change.parts)
          if (!isTime(part) && !isList(part)) block(part, "removed");
      if (made) blocked.clear();
      continue;
    }
    if (deleted) {
      // It is there again, so someone made it anew since.
      whole = "changed";
      continue;
    }
    if (made && isPassages(collection, change)) {
      undoParts(state, begun());
      const root = state.has("beats") ? "beats" : "branches";
      const assigned = [...state].some(
        ([part, value]) => part.startsWith("anchor:") && value !== null,
      );
      if (list(state.get(root)).length === 0 && !assigned) state = null;
      continue;
    }
    if (made && collection === "storyRecords" && isSingle(key)) {
      undoParts(state, begun());
      continue;
    }
    if (made) {
      const left = new Map(
        change.parts.map(({ part, after }) => [part, after]),
      );
      const names = new Set([...left.keys(), ...state.keys()]);
      const untouched =
        blocked.size === 0 &&
        [...names].every(
          (part) =>
            isTime(part) ||
            samePart((state as Parts).get(part), left.get(part)),
        );
      if (untouched) state = null;
      else whole = "changed";
      continue;
    }
    undoParts(state, change.parts);
  }

  if (whole !== null) {
    const older = olderOf([...changes].reverse(), null);
    const kept: Stayed = { collection, key, part: null, reason: whole, older };
    return { state: initial, stayed: [kept] };
  }
  const left = lastLeft(changes);
  const was = partsBefore([...changes].reverse());
  const stayed = [...blocked].flatMap(([part, reason]): Stayed[] => {
    // Nothing is lost when it says that already, or never said otherwise.
    const now = initial?.get(part);
    const older = was.get(part) ?? null;
    if (isListPart(collection, key, part))
      return olderOrder(now, older ?? undefined) === null
        ? []
        : [{ collection, key, part, reason, older }];
    if (samePart(now, older ?? undefined)) return [];
    if (samePart(left.get(part), older ?? undefined)) return [];
    return [{ collection, key, part, reason, older }];
  });
  return { state, stayed };
}

/** Records a story always has (`story/store.ts`), and how it begins. */
const isSingle = (key: string) =>
  key === "story" || key === "timeline" || key === "sceneOrder";
const SINGLE_FIELDS: Readonly<Record<string, JsonValue>> = {
  "data:premise": "",
  "data:worldUnit": emptyTimeline.worldUnit,
};

const idOfItem = (item: string) =>
  item.startsWith("version:")
    ? item.slice(item.indexOf("/") + 1)
    : item.slice(item.indexOf(":") + 1);

/** What the change left each part saying. `changes` is newest first. */
function lastLeft(changes: readonly RecordChange[]) {
  const left = new Map<string, JsonValue | undefined>();
  for (const { parts } of changes)
    for (const { part, after } of parts)
      if (!left.has(part)) left.set(part, after);
  return left;
}

// ------------------------------------------------------------------ The change

/** Every record a change wrote that undo may touch, each oldest entry first. */
export function changedRecords(
  entries: readonly HistoryEntry[],
): Map<RecordName, RecordChange[]> {
  const found = new Map<RecordName, RecordChange[]>();
  for (const { records } of entries)
    for (const change of records) {
      const { collection, key } = change;
      if (!undoable(collection, key)) continue;
      const name = recordName(collection, key);
      found.set(name, [...(found.get(name) ?? []), change]);
    }
  return found;
}

export function planUndo(
  entries: readonly HistoryEntry[],
  /**
   * Each record in `changedRecords(entries)` as it is, and every beat of the
   * scenes among them; absent when it isn't there.
   */
  current: ReadonlyMap<RecordName, unknown>,
  now: number,
  /** Records to leave as they are, and why. */
  keep: ReadonlyMap<RecordName, StayReason> = new Map(),
  /** By document, the blocks that something written since uses. */
  used: ReadonlyMap<RecordName, ReadonlySet<string>> = new Map(),
  /** By record, the parts that something written since uses. */
  needed: ReadonlyMap<RecordName, ReadonlySet<string>> = new Map(),
): UndoPlan {
  const records = new Map<RecordName, RecordPlan>();
  const stayed: Stayed[] = [];
  // A scene lists the beats that are there, so their records come first.
  const isScene = ([name]: readonly [RecordName, unknown]) =>
    Number(name.startsWith("storyRecords/scene/"));
  const changed = [...changedRecords(entries)].sort(
    (a, b) => isScene(a) - isScene(b),
  );
  for (const [name, changes] of changed) {
    const { collection, key } = changes[0] as RecordChange;
    const hasBeat = (id: string) => {
      const beat = recordName(
        "storyRecords",
        `${key.replace("scene/", "beat/")}/${encodeURIComponent(id)}`,
      );
      const planned = records.get(beat);
      return planned ? planned.next !== undefined : current.has(beat);
    };
    const held = current.get(name);
    const newestFirst = [...changes].reverse();
    const created = changes[0]?.before === null;
    const undone = undoRecord(
      collection,
      key,
      held,
      newestFirst,
      used.get(name) ?? NONE,
      needed.get(name) ?? NONE,
      hasBeat,
    );
    const reason = keep.get(name);
    let next: unknown =
      undone.state === null
        ? undefined
        : joinRecord(collection, key, now, undone.state);
    if (
      next !== undefined &&
      held !== undefined &&
      sameRecord(collection, held, next)
    )
      next = held;
    if (reason !== undefined && next !== held) {
      stayed.push(...heldBack(changes, held, reason));
      next = held;
    } else stayed.push(...undone.stayed);
    records.set(name, { collection, key, created, current: held, next });
  }
  return { records, stayed };
}

/** Everything one record's undo would have done, as what stayed. */
function heldBack(
  changes: readonly RecordChange[],
  held: unknown,
  reason: StayReason,
): Stayed[] {
  const first = changes[0] as RecordChange;
  const last = changes.at(-1) as RecordChange;
  const { collection, key } = first;
  if (first.before === null || last.after === null)
    // The order of the scenes says nothing without the scenes that came.
    return first.before === null && key === "sceneOrder"
      ? []
      : [
          {
            collection,
            key,
            part: null,
            reason,
            older: olderOf(changes, null),
          },
        ];
  const now = splitRecord(collection, held);
  return [...partsBefore(changes)].flatMap(([part, before]): Stayed[] =>
    isTime(part) ||
    (isListPart(collection, key, part)
      ? olderOrder(now.get(part), before) === null
      : samePart(now.get(part), before))
      ? []
      : [{ collection, key, part, reason, older: before ?? null }],
  );
}

/** Whether two states of a record say the same, whenever each was saved. */
export function sameRecord(
  collection: LoggedCollectionName,
  a: unknown,
  b: unknown,
): boolean {
  const said = (record: unknown) =>
    new Map(
      [...splitRecord(collection, record)].filter(([part]) => !isTime(part)),
    );
  const old = said(a);
  const next = said(b);
  return (
    old.size === next.size &&
    [...old].every(
      ([part, value]) =>
        next.has(part) &&
        canonicalJson(next.get(part)) === canonicalJson(value),
    )
  );
}
