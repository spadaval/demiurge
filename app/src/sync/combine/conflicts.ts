/**
 * What clashed, as records (decision 3 of mission worldcrafter-ezlm).
 *
 * A conflict lists the other texts of one *unit*: a part of a record, a few
 * fields that only make sense together, or the record itself (`unit: null`).
 * Its key comes from the unit, so a unit never has two. It is open while the
 * record exists: taking a text or dismissing the conflict deletes the record.
 *
 * The rule treats a unit as a set of texts: the one in place and the ones
 * listed. Two devices' sets merge like any set. What either added is there,
 * what either replaced, took out or dismissed is gone. `combineTexts` is all
 * of it, and a retry needs nothing more: the text a refused push listed goes
 * once its writer has replaced it, and stays if what arrived was about
 * something else.
 *
 * Where and in what shape storage keeps conflicts is worldcrafter-tpzx's to
 * settle. Here they are annotations of a kind of their own.
 */
import type { LoggedCollectionName } from "../../storage/change-log";
import type { JsonValue } from "../../storage/types";
import { type Held, isObject, meaning, nameOf, type RecordName } from "./world";

export const CONFLICT_KIND = "sync_conflict";
const PREFIX = "sync-conflict:";

export interface Unit {
  readonly collection: LoggedCollectionName;
  readonly key: string;
  /** A part, several joined by "+", or null for the whole record. */
  readonly unit: string | null;
}

/**
 * What a unit said on one device. `gone` is a delete. The value of a whole
 * record is only `THERE`: its parts have units of their own.
 */
export type Text = { readonly value: JsonValue } | { readonly gone: true };
export const GONE: Text = { gone: true };
export const THERE: Text = { value: true };

export interface Conflict extends Unit {
  /** The other texts, oldest first; never empty. */
  readonly texts: readonly Text[];
}

export const textKey = (text: Text) =>
  "gone" in text ? "gone" : `value:${meaning(text.value)}`;
export const sameText = (a: Text, b: Text) => textKey(a) === textKey(b);

export const conflictKey = ({ collection, key, unit }: Unit) =>
  PREFIX +
  [collection, key, ...(unit === null ? [] : [unit])]
    .map(encodeURIComponent)
    .join("/");

export const conflictName = (unit: Unit): RecordName =>
  nameOf("annotations", conflictKey(unit));

/** The unit a conflict's key names; null for the key of anything else. */
export function unitOfConflict(
  collection: LoggedCollectionName,
  key: string,
): Unit | null {
  if (collection !== "annotations" || !key.startsWith(PREFIX)) return null;
  const [of, record, unit] = key
    .slice(PREFIX.length)
    .split("/")
    .map(decodeURIComponent);
  return of === undefined || record === undefined
    ? null
    : {
        collection: of as LoggedCollectionName,
        key: record,
        unit: unit ?? null,
      };
}

export function conflictRecord(conflict: Conflict, at: number): Held {
  const { collection, key, unit, texts } = conflict;
  const data = { collection, key, unit, texts } as unknown as JsonValue;
  return {
    collection: "annotations",
    key: conflictKey(conflict),
    at,
    parts: new Map<string, JsonValue>([
      ["field:documentId", collection === "documents" ? key : ""],
      ["field:kind", CONFLICT_KIND],
      ["data", data],
    ]),
  };
}

export function readConflict(held: Held | undefined): Conflict | null {
  if (held === undefined) return null;
  const unit = unitOfConflict(held.collection, held.key);
  const data = held.parts.get("data");
  if (unit === null || !isObject(data) || !Array.isArray(data.texts))
    return null;
  return { ...unit, texts: data.texts as unknown as Text[] };
}

/** A unit on one device: what is in place, and what its conflict lists. */
export interface Texts {
  /** Null when the record it was in is gone: that is the record's to say. */
  readonly place: Text | null;
  readonly listed: readonly Text[];
}

/** The texts a unit's conflict lists once two devices' changes are combined. */
export function combineTexts(
  agreed: Texts,
  server: Texts,
  local: Texts,
  /** What the merge left in place. */
  place: Text | null,
  /**
   * One side deleted what the other changed something in. Its own text may be
   * as it was, such as a document's with one paragraph edited.
   */
  outlived: boolean,
): Text[] {
  const texts = new Map<string, Text>();
  const setOf = ({ place, listed }: Texts) => {
    const keys = new Set<string>();
    for (const text of place === null ? listed : [...listed, place]) {
      keys.add(textKey(text));
      texts.set(textKey(text), text);
    }
    return keys;
  };
  const was = setOf(agreed);
  const theirs = setOf(server);
  const ours = setOf(local);
  const equal = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
    a.size === b.size && [...a].every((key) => b.has(key));
  const keyOf = (text: Text | null) => text && textKey(text);
  const moved = (side: Texts) => keyOf(side.place) !== keyOf(agreed.place);
  const listedIn = ({ listed }: Texts) => new Set(listed.map(textKey));
  // Compared apart from the text in place: a dismissal of a text that says the
  // same as the one in place is one too.
  const unmoved = (side: Texts) =>
    !moved(side) && equal(listedIn(side), listedIn(agreed));
  // What arrived was about something else, or nothing was done here.
  if (!outlived) {
    if (unmoved(server)) return [...local.listed];
    if (unmoved(local)) return [...server.listed];
  }
  const added = (side: Texts, key: string, keys: ReadonlySet<string>) =>
    keys.has(key) &&
    (!was.has(key) ||
      // A listed text that was taken was put there anew, whatever the other
      // device did with the list.
      (key === keyOf(side.place) && moved(side)));
  return [...texts]
    .filter(
      ([key]) =>
        key !== keyOf(place) &&
        ((theirs.has(key) && ours.has(key)) ||
          added(server, key, theirs) ||
          added(local, key, ours)),
    )
    .map(([, text]) => text);
}
