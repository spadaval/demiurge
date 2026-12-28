/**
 * What a merge starts from when some of its bases are in doubt
 * (docs/rebuild/history.md, "Worldlines"): what all of them say alike. A part
 * they differ on isn't in it, so the merge takes it for one that both versions
 * wrote. If both have it, the one brought in goes in place and the other is
 * listed. If one has it, it stays.
 */
import type { JsonValue } from "../storage/types";
import { basesAsRecords, beatName, sceneName } from "../sync/combine/beats";
import {
  conflictRecord,
  type ListedText,
  listedKey,
  readConflict,
} from "../sync/combine/conflicts";
import { partsOfUnit, placeOf } from "../sync/combine/merge";
import {
  type Held,
  isTime,
  nameOf,
  namesIn,
  type Parts,
  type RecordName,
  same,
  type World,
} from "../sync/combine/world";

/**
 * What a merge between `sides` starts from: what `states` say alike, and
 * nothing at all when there are none.
 */
export function agreedBase(
  states: readonly World[],
  sides: readonly [World, World],
): World {
  const [first, ...rest] = basesAsRecords(states);
  if (first && rest.length === 0) return first;
  return withSettled(rest.reduce(agreeOn, first ?? new Map()), states, sides);
}

/**
 * `agreed` with what it has to say of conflicts for a text that one side
 * settled and the other lists to stay listed, unless every base says the same
 * of it. The other may list it again since, by undoing that.
 */
function withSettled(
  agreed: World,
  states: readonly World[],
  [one, other]: readonly [World, World],
): World {
  const next = new Map(agreed);
  for (const [name, held] of one) {
    const [here, there] = [held, other.get(name)].map(readConflict);
    if (!here || !there) continue;
    const theirs = byKey(there.texts);
    // One dismissed for want of a place is listed where the place still is.
    const waits = [one, other].map((world) => placeOf(here, world) === null);
    const isOpen = ({ ended }: ListedText, side: 0 | 1) =>
      !ended || (ended === "gone" && !waits[side]);
    const known = states.map((state) =>
      byKey(readConflict(state.get(name))?.texts ?? []),
    );
    const texts = here.texts.flatMap((text): ListedText[] => {
      const key = listedKey(text);
      const match = theirs.get(key);
      if (!match) return [];
      const [was, ...rest] = known.map((texts) => texts.get(key));
      if (was && rest.every((each) => each && each.ended === was.ended))
        return [was];
      // It was settled before either began, so listing it is what is new.
      const isListed = isOpen(text, 0);
      if (isListed !== isOpen(match, 1)) return [isListed ? match : text];
      return [];
    });
    if (texts.length === 0) next.delete(name);
    else {
      const kept = readConflict(agreed.get(name))?.kept;
      const { collection, key, unit } = here;
      next.set(
        name,
        conflictRecord(
          { collection, key, unit, texts, ...(kept ? { kept } : {}) },
          held.at,
        ),
      );
    }
  }
  return next;
}

/**
 * What two versions have in common when a base is set without merging them, as
 * by Use as Main: `agreed`, and each listed text that both had settled by then.
 * Without that, undoing one's settling would lose to the other's at the next
 * merge, which would look like the newer of the two.
 */
export function withSettledByBoth(
  agreed: World,
  [one, other]: readonly [World, World],
): World {
  const next = new Map(agreed);
  for (const [name, held] of one) {
    const [here, there] = [held, other.get(name)].map(readConflict);
    if (!here || !there) continue;
    const theirs = byKey(there.texts);
    const known = readConflict(agreed.get(name));
    const had = byKey(known?.texts ?? []);
    const settled = here.texts.filter((text) => {
      const key = listedKey(text);
      return text.ended && theirs.get(key)?.ended && !had.has(key);
    });
    if (settled.length === 0) continue;
    const { collection, key, unit } = here;
    const kept = known?.kept;
    next.set(
      name,
      conflictRecord(
        {
          collection,
          key,
          unit,
          texts: [...had.values(), ...settled],
          ...(kept ? { kept } : {}),
        },
        held.at,
      ),
    );
  }
  return next;
}

const byKey = (texts: readonly ListedText[]) =>
  new Map(texts.map((text) => [listedKey(text), text]));

const SCENE_ORDER: RecordName = nameOf("storyRecords", "sceneOrder");
const SCENES = nameOf("storyRecords", "scene/");
const BEATS = "data:beats";

function agreeOn(a: World, b: World): World {
  const agreed = new Map<RecordName, Held>();
  for (const [name, held] of a) {
    const other = b.get(name);
    if (other === undefined) continue;
    const parts =
      name === SCENE_ORDER
        ? agreedOrder(held.parts, other.parts)
        : agreedParts(held, other);
    if (parts)
      agreed.set(name, parts === held.parts ? held : { ...held, parts });
  }
  // A scene has the beats that both say it has, and that they agree on.
  for (const [name, held] of agreed) {
    if (!name.startsWith(SCENES)) continue;
    const lists = [a, b].map(
      (world) => namesIn(world.get(name)?.parts.get(BEATS)) ?? [],
    ) as [string[], string[]];
    const id = decodeURIComponent(held.key.slice("scene/".length));
    const beats = both(...lists).filter((beat) =>
      agreed.has(beatName(id, beat)),
    );
    if (beats.length === lists[0].length && held === a.get(name)) continue;
    const parts = new Map(held.parts).set(BEATS, beats);
    if (beats.length === 0) parts.delete(BEATS);
    agreed.set(name, { ...held, parts });
  }
  // A scene they differ on has no place in the order either.
  const order = agreed.get(SCENE_ORDER);
  const scenes = namesIn(order?.parts.get("data"));
  if (order && scenes) {
    const data = scenes.filter((id) => agreed.has(sceneName(id)));
    if (data.length < scenes.length)
      agreed.set(SCENE_ORDER, {
        ...order,
        parts: new Map(order.parts).set("data", data),
      });
  }
  return agreed;
}

const both = (a: readonly string[], b: readonly string[]) => {
  const has = new Set(b);
  return a.filter((id) => has.has(id));
};

function agreedOrder(a: Parts, b: Parts): Parts | null {
  const [one, other] = [namesIn(a.get("data")), namesIn(b.get("data"))];
  return one && other ? new Map(a).set("data", both(one, other)) : null;
}

/**
 * The part each item of a list is, by the list. Null for a part that is no
 * list of items.
 */
function itemsOf(part: string): string | null {
  if (part === "order" || part.startsWith("children:")) return "block:";
  if (part === "beats") return "beat:";
  if (part === "branches") return "branch:";
  return part.startsWith("versions:")
    ? `version:${part.slice("versions:".length)}/`
    : null;
}

/** How a record's content was taken apart, as `shapeOf` in `merge.ts`. */
const shapeOf = (parts: Parts) =>
  ["content", "order", "beats", "branches", "data"].find((part) =>
    parts.has(part),
  );

/** Null when they can't be compared part by part, and don't say the same. */
function agreedParts(
  { collection, parts: a }: Held,
  { parts: b }: Held,
): Parts | null {
  if (a === b) return a;
  const shape = shapeOf(a);
  if (shape !== shapeOf(b)) return null;
  if (
    (shape === "content" || shape === "data") &&
    !same(a.get(shape), b.get(shape))
  )
    return null;
  const parts = new Map<string, JsonValue>();
  /** An ID that is an AI segment in one and a paragraph in the other. */
  const isMixed = (part: string) => {
    if (!part.startsWith("block:")) return false;
    const list = part.replace("block:", "children:");
    return a.has(list) !== b.has(list);
  };
  const kind = a.get("field:kind");
  /** Of fields that mean nothing apart, all are alike or none counts. */
  const isSplit = (part: string) => {
    const unit = partsOfUnit(collection, kind, part);
    return (
      unit.length > 1 && !unit.every((one) => same(a.get(one), b.get(one)))
    );
  };
  for (const [part, value] of a) {
    if (itemsOf(part) !== null) continue;
    const other = b.get(part);
    if (other === undefined || isMixed(part) || isSplit(part)) continue;
    // Never compared, and `joinRecord` wants one.
    if (isTime(part) || same(value, other)) parts.set(part, value);
    else if (isMarkers(a, part)) {
      // What each tree hid: a list that is only added to.
      const [one, two] = [namesIn(value), namesIn(other)];
      if (one && two) parts.set(part, both(one, two));
    }
  }
  // The alternatives of a passage they differ on have nothing to belong to: the
  // merge would take each for one that was deleted.
  const isOrphan = (part: string) => {
    const [, passage] = part.match(/^versions?:([^/]+)/) ?? [];
    return passage !== undefined && !parts.has(`branch:${passage}`);
  };
  for (const part of [...parts.keys()]) if (isOrphan(part)) parts.delete(part);
  // A list has the items that all of the bases have and say alike, in the
  // order of the oldest.
  for (const [part, value] of a) {
    const item = itemsOf(part);
    const [one, other] = [namesIn(value), namesIn(b.get(part))];
    if (item === null || !one || !other || isOrphan(part)) continue;
    parts.set(
      part,
      both(one, other).filter((id) => parts.has(item + id)),
    );
  }
  return parts;
}

const isMarkers = (parts: Parts, part: string) =>
  part === "data:nodes" &&
  ["removed", "pruned"].includes(String(parts.get("field:kind")));
