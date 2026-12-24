/** What settling a conflict does to a world. */
import { splitRecord } from "../../storage/change-log";
import {
  type Conflict,
  conflictName,
  conflictRecord,
  endTexts,
  readConflict,
  type Text,
} from "./conflicts";
import { placeOf } from "./merge";
import { isObject, nameOf, recordOf, type World } from "./world";

/** Puts one of a conflict's texts in place, if its place is still there. */
export function takeText(
  world: World,
  { collection, key, unit }: Conflict,
  text: Text,
  at: number,
): World {
  const name = nameOf(collection, key);
  const held = world.get(name);
  if (held === undefined) return world;
  const next = new Map(world);
  if (unit === null) {
    next.delete(name);
    return next;
  }
  if ((unit === "content" || unit === "data") && !("gone" in text)) {
    // It was kept whole, and may be in parts now.
    const record = { ...recordOf(held), [unit]: text.value };
    next.set(name, { ...held, at, parts: splitRecord(collection, record) });
    return next;
  }
  const parts = new Map(held.parts);
  const names = unit.split("+");
  if ("gone" in text) {
    const [part = ""] = names;
    // An item leaves its list with it, unless something still needs it.
    const id = part.slice(part.search(/[:/][^:/]*$/) + 1);
    if (/^(block|beat|branch|version):/.test(part)) {
      for (const [list, ids] of parts) {
        if (
          !/^(order$|children:|beats$|branches$|versions:)/.test(list) ||
          !Array.isArray(ids) ||
          !ids.includes(id)
        )
          continue;
        const left = ids.filter((item) => item !== id);
        if (left.length === 0 && /^(children|versions):/.test(list))
          return world;
        parts.set(list, left);
      }
      if (part.startsWith("version:")) {
        const owner = part.slice("version:".length, part.indexOf("/"));
        const chosen = parts.get(`branch:${owner}`);
        if (
          isObject(chosen) &&
          [chosen.originalVersionId, chosen.activeVersionId].includes(id)
        )
          return world;
      }
      if (part.startsWith("branch:"))
        for (const other of [...parts.keys()])
          if (other === `versions:${id}` || other.startsWith(`version:${id}/`))
            parts.delete(other);
    }
    parts.delete(part);
  } else if (names.length === 1) {
    if (!parts.has(unit) && !unit.startsWith("data:")) return world;
    // A passage names the alternative in use, which may be gone since.
    const chosen = isObject(text.value) ? text.value : {};
    if (
      unit.startsWith("branch:") &&
      !parts.has(`version:${unit.slice(7)}/${String(chosen.activeVersionId)}`)
    )
      return world;
    parts.set(unit, text.value);
  } else if (isObject(text.value))
    for (const part of names) {
      const value = text.value[part];
      if (value === undefined) parts.delete(part);
      else parts.set(part, value);
    }
  next.set(name, { ...held, at, parts });
  return next;
}

/**
 * Settles the texts `conflict` lists: `text` goes in place, or all of them are
 * dismissed when it is null. Null when `text` can't go there.
 */
export function settle(
  world: World,
  conflict: Conflict,
  text: Text | null,
  at: number,
): World | null {
  const name = conflictName(conflict);
  const listed = readConflict(world.get(name));
  const taken = text ? takeText(world, conflict, text, at) : world;
  if (listed === null || (text && taken === world)) return null;
  const gone = placeOf(conflict, world) === null;
  const ended = endTexts(listed, conflict.texts, text, gone);
  return new Map(taken).set(name, conflictRecord(ended, at));
}
