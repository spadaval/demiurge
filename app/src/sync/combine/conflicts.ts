/**
 * What clashed, as records (decisions 3 and 16 of mission
 * worldcrafter-ezlm).
 *
 * A conflict lists the other texts of one *unit*: a part of a record, a few
 * fields that only make sense together, or the record itself (`unit: null`).
 * Its key comes from the unit, so a unit never has two.
 *
 * Each text is known by the change it came from, and none is ever taken off
 * the list: dismissing or taking it marks it as ended. So a text that is
 * missing is one a device never heard of, and two devices' lists combine by
 * putting them together (`joinTexts`). The same words written by another
 * change are another text, which nobody has dismissed yet.
 *
 * Storage keeps a conflict as an annotation of a kind of its own, about the
 * document when there is one. So it is recorded, sent, exported and restored
 * from a file like any other record, and needs no store:
 *
 *     id          sync-conflict:<collection>/<key>[/<unit>], each URI-encoded
 *     kind        sync_conflict
 *     documentId  the document's ID, or "" for a unit of any other record
 *     data        { collection, key, unit, texts, kept }
 *
 * It stays when all its texts have ended, and then no reader lists it.
 *
 * `docs/rebuild/sync.md`, "Conflicts", has the fields. Undo, restores and
 * emptied Trash leave these records alone (`isConflictKey`).
 */
import type { LoggedCollectionName } from "../../storage/change-log";
import type { JsonValue } from "../../storage/types";
import {
  type Held,
  isObject,
  type Kept,
  meaning,
  nameOf,
  type RecordName,
  type TextSource,
} from "./world";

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
/**
 * How a text came to be off the list. `gone` is dismissed too, but at a time
 * when what it is about was deleted and there was nothing to put it in. Should
 * another device have kept that, it is listed again.
 */
export type Ended = "gone" | "dismissed" | "taken";
/** `from` is absent when nothing that was combined had written the text. */
export type ListedText = Text & {
  readonly from?: TextSource;
  readonly ended?: Ended;
};
export const GONE: Text = { gone: true };
export const THERE: Text = { value: true };

export interface Conflict extends Unit {
  /** The other texts, oldest first, with those that have ended; never empty. */
  readonly texts: readonly ListedText[];
  /**
   * The text that was left in place when `texts` were last listed. Writing
   * goes on there, so what is there now is the record's to say.
   */
  readonly kept?: ListedText;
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

/** Whether the annotation `key` is a conflict. */
export const isConflictKey = (key: string) => key.startsWith(PREFIX);

/** The unit a conflict's key names; null for the key of anything else. */
export function unitOfConflict(
  collection: LoggedCollectionName,
  key: string,
): Unit | null {
  if (collection !== "annotations" || !isConflictKey(key)) return null;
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
  const { collection, key, unit, texts, kept } = conflict;
  const data = {
    collection,
    key,
    unit,
    texts,
    ...(kept ? { kept } : {}),
  } as unknown as JsonValue;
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

export function readConflict(held: Kept | undefined): Conflict | null {
  if (held === undefined) return null;
  const unit = unitOfConflict(held.collection, held.key);
  const data = held.parts.get("data");
  if (unit === null || !isObject(data) || !Array.isArray(data.texts))
    return null;
  // `conflictRecord` wrote it.
  const { texts, kept } = data as unknown as Pick<Conflict, "texts" | "kept">;
  return { ...unit, texts, ...(kept ? { kept } : {}) };
}

/** What makes a listed text that one and no other. */
export const listedKey = (text: ListedText) =>
  JSON.stringify([textKey(text), text.from?.device, text.from?.change]);

/**
 * The texts still to settle, each said once; null when there are none. `gone`
 * says whether what the conflict is about is deleted.
 */
export function openPart(conflict: Conflict, gone: boolean): Conflict | null {
  const texts = new Map<string, ListedText>();
  for (const { ended, ...text } of conflict.texts as readonly ListedText[])
    if (!ended || (ended === "gone" && !gone))
      if (!texts.has(textKey(text as Text)))
        texts.set(textKey(text as Text), text as ListedText);
  return texts.size === 0 ? null : { ...conflict, texts: [...texts.values()] };
}

/** `conflict` once its writer has settled the texts in `seen`. */
export const endTexts = (
  conflict: Conflict,
  seen: readonly Text[],
  taken: Text | null,
  gone: boolean,
): Conflict => ({
  ...conflict,
  texts: conflict.texts.map((text) => {
    if (!seen.some((other) => sameText(other, text))) return text;
    const ended: Ended =
      taken && sameText(taken, text) ? "taken" : gone ? "gone" : "dismissed";
    return furthest(text.ended, ended) === text.ended
      ? text
      : { ...text, ended };
  }),
});

const ORDER = [undefined, "gone", "dismissed", "taken"] as const;
const furthest = (a: Ended | undefined, b: Ended | undefined) =>
  ORDER.indexOf(a) > ORDER.indexOf(b) ? a : b;

/** Off the list for good, and not only while its place is gone. */
const isSettled = (ended: Ended | undefined) =>
  ended === "dismissed" || ended === "taken";

const byKey = (texts: readonly ListedText[]) =>
  new Map(texts.map((text) => [listedKey(text), text]));
const withEnd = (
  { ended: _, ...text }: ListedText,
  ended: Ended | undefined,
): ListedText => ({ ...(text as ListedText), ...(ended ? { ended } : {}) });

/**
 * Two devices' lists as one: every text of both. Whether one has ended merges
 * three ways like anything else. If both ended it, taking it says more than
 * dismissing it. For the same reason a merge of versions can leave one with
 * "taken" where what they agree on says "dismissed". That is no new decision,
 * so it doesn't stand against the other listing the text again since.
 */
export function joinTexts(
  agreed: readonly ListedText[],
  server: readonly ListedText[],
  local: readonly ListedText[],
): ListedText[] {
  const [was, theirs, ours] = [agreed, server, local].map(byKey) as [
    Map<string, ListedText>,
    Map<string, ListedText>,
    Map<string, ListedText>,
  ];
  return [...new Map([...theirs, ...ours])].map(([key, text]) => {
    const [there, here] = [theirs.get(key), ours.get(key)];
    if (!there || !here) return text;
    const old = was.get(key)?.ended;
    if (there.ended === old) return here;
    if (here.ended === old) return there;
    if (isSettled(old) && isSettled(there.ended) !== isSettled(here.ended))
      return isSettled(there.ended) ? here : there;
    return withEnd(there, furthest(there.ended, here.ended));
  });
}

/** One device's view of a unit. */
export interface Side {
  readonly listed: readonly ListedText[];
  /** What it says there, deleted or not. A deletion says `GONE` as well. */
  readonly says: readonly Text[];
  /**
   * Whether `says` is only what was agreed on, of a record deleted since, as
   * in a merge of versions. That compares states, so it can't know what stood
   * there last, and a text that was settled needn't have been that.
   */
  readonly presumed?: boolean;
}

/** The texts a unit's conflict lists once two devices' changes are combined. */
export function combineTexts(
  agreed: Side,
  server: Side,
  local: Side,
  /** What the merge left in place, or null where the record is gone. */
  place: Text | null,
  /** The texts the merge left out though their device had written them. */
  found: readonly ListedText[],
  /** A text that a side has in place, with the change that put it there. */
  signed: (text: Text, side: "server" | "local") => ListedText,
): ListedText[] {
  const has = (texts: readonly Text[], text: Text) =>
    texts.some((other) => sameText(other, text));
  const open = (texts: readonly ListedText[]) =>
    texts.filter(({ ended }) => !ended);
  const texts = byKey(joinTexts(agreed.listed, server.listed, local.listed));
  const again: ListedText[] = [...found];
  for (const [side, other, name] of [
    [server, local, "server"],
    [local, server, "local"],
  ] as const) {
    const theirs = byKey(other.listed);
    const old = byKey(agreed.listed);
    for (const text of side.listed) {
      const key = listedKey(text);
      // It stood in place when both last agreed, and the other device then
      // wrote over it: nobody wants it any more. Where that device lists the
      // same words, it wrote before it had heard of them.
      if (
        !old.has(key) &&
        !theirs.has(key) &&
        has(agreed.says, text) &&
        !has(other.says, text) &&
        !has(open(other.listed), text)
      )
        texts.set(key, withEnd(text, furthest(text.ended, "dismissed")));
      // Taken, and still what stands there: listing it again offers nothing.
      if (
        text.ended === "taken" &&
        place !== null &&
        sameText(text, place) &&
        has(side.says, text)
      )
        texts.set(key, text);
      // One device settled it as what stands there, and the other, which may
      // have relied on the list, has something else there.
      const there = theirs.get(key)?.ended;
      if (
        text.ended === old.get(key)?.ended ||
        furthest(text.ended, there) === there ||
        !has(side.says, text) ||
        // It may not have stood there, and nobody relies on the list for it.
        (side.presumed &&
          isSettled(text.ended) &&
          (!theirs.has(key) || isSettled(there)))
      )
        continue;
      if (text.ended === "taken") again.push(signed(text, name));
      else if (!has(other.says, text)) again.push(text);
    }
  }
  // What stands in the document now needs no listing. One that is listed again
  // was put in place again since anybody dismissed it.
  for (const text of again)
    if (place === null || !sameText(text, place))
      texts.set(listedKey(text), withEnd(text, undefined));
  return [...texts.values()];
}
