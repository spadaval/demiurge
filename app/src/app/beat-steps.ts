/**
 * What one change did to a scene's beats, as a step that Ctrl+Z takes back
 * and Redo makes again. A step holds only what it changed, so whatever else
 * happened to the beats since, such as a link the co-author made, stays.
 */
import { canonicalJson } from "~/storage/canonical";
import { mergeList } from "~/sync/combine/lists";
import type { Beat, BeatsData } from "./passages-model";

type Outline = Pick<BeatsData, "beats" | "anchors">;
type Field = keyof Beat;

export interface BeatsStep {
  /** The beats with this change taken back, or made again. */
  readonly replay: (now: Outline, direction: "undo" | "redo") => Outline;
}

const same = (a: unknown, b: unknown) =>
  canonicalJson(a ?? null) === canonicalJson(b ?? null);

/** The fields that differ, but for when it was changed. */
const changedFields = (from: Beat, to: Beat): Field[] =>
  ([...new Set([...Object.keys(from), ...Object.keys(to)])] as Field[]).filter(
    (field) => field !== "updatedAt" && !same(from[field], to[field]),
  );

/** A list of links with a change from `from` to `to` made to it as it is. */
function mergeLinks(
  from: readonly unknown[],
  now: readonly unknown[],
  to: readonly unknown[],
): unknown[] {
  const items = new Map(
    [...now, ...to].map((item) => [canonicalJson(item), item] as const),
  );
  const keys = (list: readonly unknown[]) => list.map(canonicalJson);
  const [was, there, wanted] = [keys(from), keys(now), keys(to)];
  const members = new Set(
    [...items.keys()].filter((key) =>
      was.includes(key)
        ? wanted.includes(key) && there.includes(key)
        : wanted.includes(key) || there.includes(key),
    ),
  );
  return mergeList(was, there, wanted, members).map((key) => items.get(key));
}

/** The step from one state of the beats to the next; null if nothing differs. */
export function beatsStep(before: Outline, after: Outline): BeatsStep | null {
  const was = new Map(before.beats.map((beat) => [beat.id, beat]));
  const is = new Map(after.beats.map((beat) => [beat.id, beat]));
  const fields = new Map<string, readonly Field[]>();
  for (const [id, beat] of is) {
    const old = was.get(id);
    const changed = old && old !== beat ? changedFields(old, beat) : [];
    if (changed.length > 0) fields.set(id, changed);
  }
  const blocks = [
    ...new Set([...Object.keys(before.anchors), ...Object.keys(after.anchors)]),
  ].filter(
    (id) => (before.anchors[id] ?? null) !== (after.anchors[id] ?? null),
  );
  const ids = (outline: Outline) => outline.beats.map(({ id }) => id);
  if (
    fields.size === 0 &&
    blocks.length === 0 &&
    ids(before).join("\0") === ids(after).join("\0")
  )
    return null;
  /** The beats this took away, as they were when it did. */
  const kept = new Map(was);
  /** The paragraphs that were on them. */
  const dropped = new Map<string, string>();
  return {
    replay: (now, direction) => {
      const [from, to] =
        direction === "undo" ? [after, before] : [before, after];
      const [old, wanted] = direction === "undo" ? [is, was] : [was, is];
      const beats = new Map<string, Beat>();
      for (const beat of now.beats) {
        if (old.has(beat.id) && !wanted.has(beat.id)) {
          kept.set(beat.id, beat);
          continue;
        }
        const target = wanted.get(beat.id);
        const next = { ...beat };
        for (const field of (target && fields.get(beat.id)) ?? []) {
          const value = target?.[field];
          const was = old.get(beat.id)?.[field];
          const [a, b] = [was ?? [], beat[field] ?? []];
          const links =
            Array.isArray(a) && Array.isArray(b) && Array.isArray(value ?? []);
          // Changed again since, by the co-author or another device.
          if (!links && field !== "outdated" && !same(beat[field], was))
            continue;
          Reflect.set(
            next,
            field,
            links ? mergeLinks(a, b, (value ?? []) as unknown[]) : value,
          );
          if (next[field] === undefined) Reflect.deleteProperty(next, field);
        }
        beats.set(beat.id, next);
      }
      for (const [id, beat] of wanted)
        if (!old.has(id) && !beats.has(id)) beats.set(id, kept.get(id) ?? beat);
      const order = mergeList(
        ids(from),
        ids(now),
        ids(to),
        new Set(beats.keys()),
      );
      const anchors: Record<string, string | null> = { ...now.anchors };
      for (const id of blocks)
        if ((anchors[id] ?? null) === (from.anchors[id] ?? null))
          anchors[id] = to.anchors[id] ?? null;
      // Text written under a beat keeps it through both being undone and
      // made again, though its own steps say nothing of the beat.
      for (const [id, beat] of Object.entries(anchors))
        if (beat !== null && !beats.has(beat)) {
          dropped.set(id, beat);
          anchors[id] = null;
        }
      for (const [id, beat] of dropped)
        if (beats.has(beat)) {
          anchors[id] ??= beat;
          dropped.delete(id);
        }
      return { beats: order.flatMap((id) => beats.get(id) ?? []), anchors };
    },
  };
}
