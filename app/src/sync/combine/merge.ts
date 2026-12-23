/**
 * Combining what two devices wrote apart: decision 3 of mission
 * worldcrafter-ezlm, on plain records.
 *
 * `agreed` is the state both started from, `server` what the server holds now
 * and `local` this device's. This device's text stays in place where both
 * changed the same thing. A record only one side changed is taken as it is.
 */
import {
  type LoggedCollectionName,
  splitRecord,
} from "../../storage/change-log";
import type { JsonValue } from "../../storage/types";
import {
  type Conflict,
  combineTexts,
  conflictName,
  conflictRecord,
  GONE,
  readConflict,
  sameText,
  type Text,
  type Texts,
  THERE,
  type Unit,
  unitOfConflict,
} from "./conflicts";
import { mergedMembers, mergeList } from "./lists";
import { isDiscussion, isMessage, mergeDiscussion } from "./talk";
import {
  type Held,
  isTime,
  nameOf,
  namesIn,
  type Parts,
  type RecordName,
  recordOf,
  same,
  sameParts,
  type World,
} from "./world";

// ------------------------------------------------------------------ Units

/**
 * Fields that mean nothing apart, so they are kept from one device together.
 * The app refuses a count with both a total and an `of`, and a position that
 * ends before it starts; a chapter belongs to one book; a discussion is
 * closed at the time its status changed.
 */
const TOGETHER: Readonly<Record<string, readonly (readonly string[])[]>> = {
  "storyRecords/count": [["data:total", "data:of"]],
  "storyRecords/position": [["data:start", "data:end", "data:precision"]],
  "storyRecords/scene": [["data:bookId", "data:chapterId"]],
  "talkRecords/topic": [["data:status", "data:closedAt"]],
};

function partsOfUnit(
  collection: LoggedCollectionName,
  kind: JsonValue | undefined,
  part: string,
): readonly string[] {
  const groups = TOGETHER[`${collection}/${String(kind)}`];
  return groups?.find((group) => group.includes(part)) ?? [part];
}

const WHOLE: ReadonlySet<string> = new Set(["content", "data"]);

/** What a unit of several parts, or of one, says in a record. */
function textIn(held: Held, unit: readonly string[]): Text {
  const { parts } = held;
  const [only] = unit;
  if (unit.length === 1 && only !== undefined) {
    const value = (WHOLE.has(only) ? wholeParts(held) : parts).get(only);
    return value === undefined ? GONE : { value };
  }
  return {
    value: Object.fromEntries(
      unit.flatMap((part) => {
        const value = parts.get(part);
        return value === undefined ? [] : [[part, value]];
      }),
    ),
  };
}

/** The list an item of a list holds itself, or the item a part belongs to. */
const branchOfVersion = (part: string) =>
  part.startsWith("version:")
    ? `branch:${part.slice("version:".length, part.indexOf("/"))}`
    : null;

/** One state's records, or a cluster of them as combined. */
type Side = Pick<ReadonlyMap<RecordName, Held | undefined>, "get">;

/** What a unit says on one device; null when it went with something larger. */
export function placeOf(
  { key, collection, unit }: Unit,
  side: Side,
): Text | null {
  const name = nameOf(collection, key);
  const held = side.get(name);
  if (unit === null) return held === undefined ? GONE : THERE;
  if (held === undefined) return null;
  const owner = branchOfVersion(unit);
  if (owner !== null && !held.parts.has(owner)) return null;
  return textIn(held, unit.split("+"));
}

/** Records with no writing in them. Two devices' marks are as good as each other. */
const isMark = ({ collection }: { collection: LoggedCollectionName }) =>
  collection === "agentRecords";

// ------------------------------------------------------------------ Values

type Clash = (unit: string) => void;

/** One value both sides may have changed. This device's wins a clash. */
function mergeUnit(
  agreed: Parts,
  server: Parts,
  local: Parts,
  unit: readonly string[],
  into: Map<string, JsonValue>,
  clash: Clash,
): void {
  const equal = (a: Parts, b: Parts) =>
    unit.every((part) => same(a.get(part), b.get(part)));
  let from = local;
  if (equal(local, agreed) || equal(local, server)) from = server;
  else if (!equal(server, agreed)) {
    clash(unit.join("+"));
    // An edit stays when the other device deleted what it edited.
    if (unit.every((part) => !local.has(part))) from = server;
  }
  for (const part of unit) {
    const value = from.get(part);
    if (value !== undefined) into.set(part, value);
  }
}

/** Whether an item is in the result, when a list's items are parts. */
function survives(
  item: string,
  agreed: Parts,
  server: Parts,
  local: Parts,
  clash: Clash,
): boolean {
  if (server.has(item) && local.has(item)) return true;
  const left = server.get(item) ?? local.get(item);
  if (left === undefined) return false;
  if (!agreed.has(item)) return true;
  if (same(left, agreed.get(item))) return false;
  clash(item);
  return true;
}

const listIn = (parts: Parts, list: string) => namesIn(parts.get(list)) ?? [];

// ------------------------------------------------------------------ Documents

/** The list each block is in: `order`, or an AI segment's `children:<id>`. */
function homesIn(parts: Parts): Map<string, string> {
  const homes = new Map<string, string>();
  for (const [part, ids] of parts)
    if (part === "order" || part.startsWith("children:"))
      for (const id of namesIn(ids) ?? []) homes.set(id, part);
  return homes;
}

/**
 * Blocks and where they are. A block is in one list, whichever lists the two
 * sides had it in. An AI segment is only the frame around its blocks and holds
 * no writing, so it is there exactly while a block is still in it: accepting a
 * segment takes the frame away, and a block the other device added to it
 * meanwhile, which nobody has accepted, keeps it.
 */
function mergeBlocks(
  agreed: Parts,
  server: Parts,
  local: Parts,
  into: Map<string, JsonValue>,
  clash: Clash,
): void {
  const was = homesIn(agreed);
  const theirs = homesIn(server);
  const ours = homesIn(local);
  const isFrame = (id: string) =>
    server.has(`children:${id}`) || local.has(`children:${id}`);
  const members = new Map<string, Set<string>>([["order", new Set()]]);
  const enter = (list: string, id: string) => {
    const held = members.get(list) ?? new Set();
    members.set(list, held.add(id));
  };
  const ids = new Set([...theirs.keys(), ...ours.keys()]);
  for (const id of ids) {
    const part = `block:${id}`;
    if (isFrame(id) || !survives(part, agreed, server, local, clash)) continue;
    if (server.has(part) && local.has(part))
      mergeUnit(agreed, server, local, [part], into, clash);
    else into.set(part, (server.get(part) ?? local.get(part)) as JsonValue);
    const here = ours.get(id);
    const there = theirs.get(id);
    const moved = here !== undefined && here !== was.get(id);
    enter((moved ? here : (there ?? here)) as string, id);
  }
  for (const id of ids) {
    if (!isFrame(id)) continue;
    const list = `children:${id}`;
    const empty = [server, local].every(
      (side) => side.has(list) && listIn(side, list).length === 0,
    );
    if (!members.has(list) && !empty) continue;
    if (empty) members.set(list, members.get(list) ?? new Set());
    enter("order", id);
    const part = `block:${id}`;
    const mine = local.get(part);
    const frame =
      mine !== undefined && !same(mine, agreed.get(part))
        ? mine
        : (server.get(part) ?? mine);
    if (frame !== undefined) into.set(part, frame);
  }
  for (const [list, held] of members)
    into.set(
      list,
      mergeList(
        listIn(agreed, list),
        listIn(server, list),
        listIn(local, list),
        held,
      ),
    );
}

const isBlockPart = (part: string) => /^(order$|block:|children:)/.test(part);

// ------------------------------------------------------------------ Passages

const isPassagePart = (part: string) =>
  /^(beats$|beat:|branches$|branch:|versions:|version:)/.test(part);

/** A list whose items are parts: the list and every item in it. */
function mergeItems(
  agreed: Parts,
  server: Parts,
  local: Parts,
  list: string,
  item: string,
  into: Map<string, JsonValue>,
  clash: Clash,
): void {
  const theirs = listIn(server, list);
  const ours = listIn(local, list);
  const members = new Set(
    [...theirs, ...ours].filter((id) =>
      survives(item + id, agreed, server, local, clash),
    ),
  );
  for (const id of members)
    mergeUnit(
      server.has(item + id) && local.has(item + id) ? agreed : new Map(),
      server.has(item + id) ? server : local,
      local.has(item + id) ? local : server,
      [item + id],
      into,
      clash,
    );
  into.set(list, mergeList(listIn(agreed, list), theirs, ours, members));
}

/** The parts of one passage and of its alternatives. */
const branchParts = (parts: Parts, id: string): Parts =>
  new Map(
    [...parts].filter(
      ([part]) =>
        part === `branch:${id}` ||
        part === `versions:${id}` ||
        part.startsWith(`version:${id}/`),
    ),
  );

/** A passage both sides hold: its choice of alternative, and each of them. */
function mergeBranch(
  agreed: Parts,
  server: Parts,
  local: Parts,
  id: string,
  into: Map<string, JsonValue>,
  clash: Clash,
): void {
  const part = `branch:${id}`;
  mergeUnit(agreed, server, local, [part], into, clash);
  mergeItems(
    agreed,
    server,
    local,
    `versions:${id}`,
    `version:${id}/`,
    into,
    clash,
  );
  // An alternative one device deleted while the other chose it is in use.
  const chosen = into.get(part);
  for (const field of ["originalVersionId", "activeVersionId"]) {
    const version = (chosen as Record<string, unknown> | undefined)?.[field];
    const name = `version:${id}/${String(version)}`;
    if (typeof version !== "string" || into.has(name)) continue;
    const value = local.get(name) ?? server.get(name);
    if (value === undefined) continue;
    into.set(name, value);
    clash(name);
    const list = `versions:${id}`;
    into.set(
      list,
      mergeList(
        listIn(agreed, list),
        listIn(server, list),
        listIn(local, list),
        new Set([...listIn(into, list), version]),
      ),
    );
  }
}

function mergeBranches(
  agreed: Parts,
  server: Parts,
  local: Parts,
  into: Map<string, JsonValue>,
  clash: Clash,
  /** The passages each side has deleted, as they last stood there. */
  last: { readonly [Side in keyof Last]: Parts | undefined },
): void {
  const theirs = listIn(server, "branches");
  const ours = listIn(local, "branches");
  const members = new Set<string>();
  for (const id of new Set([...theirs, ...ours])) {
    const part = `branch:${id}`;
    if (!server.has(part) || !local.has(part)) {
      // Deleted on one side: the passage and its alternatives go or stay as one.
      const kept = server.has(part);
      const left = branchParts(kept ? server : local, id);
      members.add(id);
      if (agreed.has(part)) {
        const was = branchParts(agreed, id);
        if (sameParts(left, was)) {
          members.delete(id);
          continue;
        }
        clash(part);
        const deleted = kept ? last.local : last.server;
        if (deleted?.has(part)) {
          mergeBranch(was, branchParts(deleted, id), left, id, into, clash);
          continue;
        }
      }
      for (const [name, value] of left) into.set(name, value);
      continue;
    }
    members.add(id);
    mergeBranch(agreed, server, local, id, into, clash);
  }
  into.set(
    "branches",
    mergeList(listIn(agreed, "branches"), theirs, ours, members),
  );
}

// ------------------------------------------------------------------ Records

/** How a record's content was taken apart: into which kind of parts. */
function shapeOf({ parts }: Held): string {
  for (const shape of ["content", "order", "beats", "branches", "data"])
    if (parts.has(shape)) return shape;
  return "fields";
}

/** The parts that only order others. */
const isList = (part: string) =>
  /^(order$|children:|beats$|branches$|versions:)/.test(part);

/** A part that isn't of the record's content or data. */
const isRecordField = (part: string) =>
  part === "title" || part.startsWith("field:");

/** The record with its content or data as one part. */
function wholeParts(held: Held): Parts {
  const field = held.collection === "documents" ? "content" : "data";
  if (held.parts.has(field)) return held.parts;
  const value = recordOf(held)[field];
  const kept = [...held.parts].filter(
    ([part]) =>
      isRecordField(part) || (field === "content" && !isBlockPart(part)),
  );
  return new Map([...kept, [field, value as JsonValue]]);
}

/**
 * Whether the three states can't be compared part by part: one of them is
 * kept whole, or an ID names an AI segment in one and a paragraph in another.
 */
function differInShape(sides: readonly Held[]): boolean {
  if (new Set(sides.map(shapeOf)).size > 1) return true;
  return sides.some(({ parts }) =>
    [...parts.keys()].some(
      (part) =>
        part.startsWith("children:") &&
        sides.some(
          (other) =>
            other.parts.has(`block:${part.slice("children:".length)}`) &&
            !other.parts.has(part),
        ),
    ),
  );
}

/** Lists of names that every device adds to: what a removed tree or branch hid. */
const isMarkerList = (kind: JsonValue | undefined, part: string) =>
  part === "data:nodes" && (kind === "removed" || kind === "pruned");

/** A record both sides hold and both changed. */
function mergeHeld(
  agreed: Held | undefined,
  server: Held,
  local: Held,
  clash: Clash,
  last: Last = {},
): Held {
  const sides = [server, local, ...(agreed ? [agreed] : [])];
  const whole = differInShape(sides);
  const partsOf = (held: Held) => (whole ? wholeParts(held) : held.parts);
  const old: Parts = agreed ? partsOf(agreed) : new Map();
  const theirs = partsOf(server);
  const ours = partsOf(local);
  const kind = theirs.get("field:kind");
  const report: Clash = isMark(server) ? () => {} : clash;
  const parts = new Map<string, JsonValue>();

  if (theirs.has("order")) mergeBlocks(old, theirs, ours, parts, report);
  if (theirs.has("beats"))
    mergeItems(old, theirs, ours, "beats", "beat:", parts, report);
  if (theirs.has("branches"))
    mergeBranches(old, theirs, ours, parts, report, {
      server: last.server?.parts,
      local: last.local?.parts,
    });
  const done = new Set<string>();
  for (const part of [...theirs.keys(), ...ours.keys()]) {
    if (done.has(part)) continue;
    if (theirs.has("order") && isBlockPart(part)) continue;
    if (server.collection === "annotations" && isPassagePart(part)) continue;
    if (isTime(part)) {
      const times = [theirs.get(part), ours.get(part)].map(Number);
      parts.set(part, Math.max(...times.filter(Number.isFinite)));
      continue;
    }
    if (isMarkerList(kind, part)) {
      const lists = [old, theirs, ours].map((side) => listIn(side, part));
      const [a = [], s = [], l = []] = lists;
      parts.set(part, mergeList(a, s, l, mergedMembers(a, s, l)));
      continue;
    }
    const unit = partsOfUnit(server.collection, kind, part);
    for (const name of unit) done.add(name);
    mergeUnit(old, theirs, ours, unit, parts, report);
  }
  // Nothing of this device's is left in it, so it is the server's.
  if (sameParts(parts, server.parts)) return server;
  const merged = { ...server, at: Math.max(server.at, local.at), parts };
  // Storage takes every record apart again when it next reads one.
  return whole
    ? { ...merged, parts: splitRecord(server.collection, recordOf(merged)) }
    : merged;
}

/** A record on each side as it last stood, when that side has deleted it. */
interface Last {
  readonly server?: Held | undefined;
  readonly local?: Held | undefined;
}

const sameHeld = (a: Held | undefined, b: Held | undefined) =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    a.at === b.at &&
    a.parts.size === b.parts.size &&
    sameParts(a.parts, b.parts) &&
    a.parts.get("data:updatedAt") === b.parts.get("data:updatedAt"));

/**
 * A deletion says that the record goes, and nothing about the texts in it. So
 * when the other device's edit keeps the record, what it said when it was
 * deleted combines with that edit like any other text: it stays where only it
 * had changed, and is listed where both had. Whoever deleted it can undo that,
 * and would otherwise look for a text that is nowhere.
 */
function mergeRecord(
  agreed: Held | undefined,
  server: Held | undefined,
  local: Held | undefined,
  clash: (unit: string | null) => void,
  last: Last = {},
  /** What was agreed on before the record was deleted (`stillHeld`). */
  outlived?: Held,
): Held | undefined {
  if (server && local) {
    if (sameHeld(server, agreed)) return local;
    if (sameHeld(local, agreed)) return server;
    return mergeHeld(agreed, server, local, clash, last);
  }
  const left = server ?? local;
  const was = agreed ?? outlived;
  const said = (deleted: Held | undefined): deleted is Held =>
    deleted !== undefined && !(was && sameParts(deleted.parts, was.parts));
  if (left === undefined) {
    // Both deleted it. A third device can still keep it, and the log only has
    // what this one said last.
    if (said(last.server) && said(last.local))
      mergeHeld(was, last.server, last.local, clash);
    return undefined;
  }
  if (agreed !== undefined) {
    if (sameParts(left.parts, agreed.parts)) return undefined;
    if (!isMark(left)) clash(null);
  }
  const deleted = server ? last.local : last.server;
  if (!said(deleted)) return left;
  // The edit is what stands, whichever side it is on.
  return { ...mergeHeld(was, deleted, left, clash), at: left.at };
}

// ------------------------------------------------------------------ Clusters

/**
 * Records that combine together: a discussion with its messages, and the
 * scenes with their order. A conflict goes with the record it is about.
 */
export function clusterOf(
  collection: LoggedCollectionName,
  key: string,
): string {
  const about = unitOfConflict(collection, key);
  if (about !== null) return clusterOf(about.collection, about.key);
  if (collection === "talkRecords")
    return `talk:${key.replace(/\/(topic|message\/\d+)$/, "")}`;
  if (collection === "storyRecords" && isSceneRecord(key)) return "scenes";
  return nameOf(collection, key);
}

const SCENE_ORDER = "sceneOrder";
const sceneName = (id: string) =>
  nameOf("storyRecords", `scene/${encodeURIComponent(id)}`);
const isSceneRecord = (key: string) =>
  key === SCENE_ORDER || key.startsWith("scene/");

/** The scene order, which keeps a scene that outlived its deletion. */
function mergeSceneOrder(
  agreed: World,
  server: World,
  local: World,
  scenes: ReadonlyMap<RecordName, Held | undefined>,
): Held | undefined {
  const name = nameOf("storyRecords", SCENE_ORDER);
  const [was, theirs, ours] = [agreed, server, local].map((side) =>
    side.get(name),
  );
  const plain = () => mergeRecord(was, theirs, ours, () => {});
  if (theirs === undefined || ours === undefined) return plain();
  const old = was === undefined ? [] : namesIn(was.parts.get("data"));
  const there = namesIn(theirs.parts.get("data"));
  const here = namesIn(ours.parts.get("data"));
  if (old === null || there === null || here === null) return plain();
  const outlived = (id: string, removedBy: "server" | "local") => {
    const scene = sceneName(id);
    return (
      scenes.get(scene) !== undefined &&
      !(removedBy === "server" ? server : local).has(scene)
    );
  };
  const members = mergedMembers(old, there, here, outlived);
  const order = mergeList(old, there, here, members);
  if (same(order, here) && sameHeld(theirs, was)) return ours;
  if (same(order, there)) return theirs;
  return {
    ...theirs,
    at: Math.max(theirs.at, ours.at),
    parts: new Map([...theirs.parts, ["data", order]]),
  };
}

/** A unit that others go or stay with. */
const isWhole = ({ unit }: Unit) => unit === null || unit.startsWith("branch:");

// ------------------------------------------------------------------ Outlived

/** What a device must know of the past, besides the state last agreed on. */
export interface Memory {
  /** See `stillHeld`. */
  readonly outlived: World;
  /** What each side has deleted since they agreed, as it last stood. */
  readonly server: World;
  readonly local: World;
}

/** Notes in `last` what a change deletes, before it is gone. */
export function noteDeleted(
  last: Map<RecordName, Held>,
  name: RecordName,
  before: Held | undefined,
  after: Held | undefined,
): void {
  if (before === undefined || before === after) return;
  if (after === undefined) {
    last.set(name, before);
    return;
  }
  const lost = lostParts(before, after);
  if (lost.size === 0) return;
  const parts = new Map(last.get(name)?.parts);
  // A passage says all there was in it, without what it lost before.
  for (const id of branchesIn(lost))
    for (const part of branchParts(parts, id).keys()) parts.delete(part);
  for (const [part, value] of lost) parts.set(part, value);
  last.set(name, { ...before, parts });
}

const branchesIn = (parts: Parts): string[] =>
  [...parts.keys()]
    .filter((part) => part.startsWith("branch:"))
    .map((part) => part.slice("branch:".length));

/**
 * The passages and alternatives of a record that `held` had and `now` hasn't.
 * They can be kept by a device that wrote nothing in them: an alternative
 * for being in use, a passage for an edit to another of its alternatives.
 */
function lostParts(held: Held, now: Held): Parts {
  const lost = new Map<string, JsonValue>();
  for (const id of branchesIn(held.parts))
    if (!now.parts.has(`branch:${id}`))
      for (const [part, value] of branchParts(held.parts, id))
        lost.set(part, value);
  for (const [part, value] of held.parts)
    if (part.startsWith("version:") && !now.parts.has(part))
      lost.set(part, value);
  return lost;
}

/** Those of `lost` whose passage or alternative every one of `holders` has. */
const heldBy = (lost: Parts, ...holders: readonly Held[]): Parts =>
  new Map(
    [...lost].filter(([part]) => {
      const owner = part.replace(/^versions:/, "branch:");
      return holders.every(({ parts }) => parts.has(owner));
    }),
  );

/**
 * What the server no longer holds and this device still does, as it was last
 * agreed on. Two devices can each keep a deleted document for an edit of their
 * own. The agreed state has forgotten the document by then, and without its
 * old text the second would take every paragraph it never touched for its own
 * writing, and put it over the other's.
 *
 * Messages are left out. They are never edited, and a number used again is
 * another message, which the old one would pass for one already agreed on.
 */
export function stillHeld(
  /** The new agreed state. */
  agreed: World,
  world: World,
  /** The agreed state before it, and what outlived deletions until then. */
  before: World,
  outlived: World,
): World {
  const kept = new Map<RecordName, Held>();
  for (const [name, held] of [...outlived, ...before]) {
    const here = world.get(name);
    const now = agreed.get(name);
    if (
      here === undefined ||
      isMessage(name) ||
      unitOfConflict(held.collection, held.key)
    )
      continue;
    if (now === undefined) {
      kept.set(name, held);
      continue;
    }
    const lost = heldBy(lostParts(held, now), here);
    if (lost.size === 0) continue;
    const parts = new Map([...(kept.get(name)?.parts ?? []), ...lost]);
    kept.set(name, { ...held, parts });
  }
  return kept;
}

/**
 * What this device and the server last had in common of each record the server
 * deleted. The server's last text counts where this device has it in view once
 * the two are combined, in place or listed: if it is neither later on, that is
 * this device's doing. Any other text of the server's is one this device has
 * yet to see, and what was agreed before still holds.
 */
export function inCommon(
  deleted: World,
  /** This device's records, with what combining has just listed. */
  world: World,
  agreed: World,
  outlived: World,
): World {
  const common = new Map<RecordName, Held>();
  const listed = new Map<RecordName, Conflict[]>();
  for (const held of world.values()) {
    const conflict = readConflict(held);
    if (conflict === null || conflict.unit === null) continue;
    const name = nameOf(conflict.collection, conflict.key);
    listed.set(name, [...(listed.get(name) ?? []), conflict]);
  }
  for (const [name, last] of deleted) {
    const here = world.get(name)?.parts ?? new Map();
    const was = (agreed.get(name) ?? outlived.get(name))?.parts ?? new Map();
    const seen = (listed.get(name) ?? []).flatMap(({ unit, texts }) => {
      const names = (unit ?? "").split("+");
      const text = textIn(last, names);
      return texts.some((other) => sameText(other, text)) ? names : [];
    });
    const inView = (part: string) =>
      seen.some((name) =>
        WHOLE.has(name) ? !isRecordField(part) : name === part,
      );
    const parts = new Map<string, JsonValue>();
    for (const part of new Set([...was.keys(), ...last.parts.keys()])) {
      // A list says where things are, and is no text. Without its lists the
      // record would seem to be kept whole.
      const value =
        same(last.parts.get(part), here.get(part)) ||
        inView(part) ||
        (isList(part) && !was.has(part))
          ? last.parts.get(part)
          : was.get(part);
      if (value !== undefined) parts.set(part, value);
    }
    common.set(name, { ...last, parts });
  }
  return common;
}

/** The agreed state, with what outlived a deletion on both devices put back. */
function remembering(
  agreed: World,
  outlived: World,
  server: World,
  local: World,
  names: Iterable<RecordName>,
): World {
  let next: Map<RecordName, Held> | null = null;
  for (const name of names) {
    const old = outlived.get(name);
    const [there, here] = [server.get(name), local.get(name)];
    if (!old || !there || !here) continue;
    const was = agreed.get(name);
    let held: Held = old;
    if (was !== undefined) {
      const lost = heldBy(lostParts(old, was), there, here);
      held = { ...was, parts: new Map([...was.parts, ...lost]) };
    }
    next ??= new Map(agreed);
    next.set(name, held);
  }
  return next ?? agreed;
}

/** One cluster combined. `names` are all its records in the three states. */
export function mergeCluster(
  cluster: string,
  agreedOn: World,
  server: World,
  local: World,
  names: Iterable<RecordName>,
  memory: Memory,
): {
  readonly records: ReadonlyMap<RecordName, Held | undefined>;
  readonly conflicts: readonly Conflict[];
} {
  const agreed =
    memory.outlived.size === 0
      ? agreedOn
      : remembering(agreedOn, memory.outlived, server, local, names);
  const records = new Map<RecordName, Held | undefined>();
  const units = new Map<RecordName, Unit>();
  const clashed = new Set<RecordName>();
  const clashOn =
    (collection: LoggedCollectionName, key: string) =>
    (unit: string | null) => {
      const found = { collection, key, unit };
      units.set(conflictName(found), found);
      clashed.add(conflictName(found));
    };
  // One that both devices made and deleted again is in none of the three.
  const known = [agreed, server, local, memory.server, memory.local];
  const plain: RecordName[] = [];
  for (const name of names) {
    const held = known.find((world) => world.has(name))?.get(name);
    if (held === undefined) continue;
    const about = unitOfConflict(held.collection, held.key);
    if (about === null) plain.push(name);
    else units.set(name, about);
  }
  const merge = (
    name: RecordName,
    was = agreed.get(name),
    theirs = server.get(name),
    ours = local.get(name),
  ) => {
    const held = was ?? theirs ?? ours ?? memory.server.get(name);
    return held === undefined
      ? undefined
      : mergeRecord(
          was,
          theirs,
          ours,
          clashOn(held.collection, held.key),
          // A message is never deleted, and its number may be used again.
          isMessage(name)
            ? {}
            : {
                server: memory.server.get(name),
                local: memory.local.get(name),
              },
          memory.outlived.get(name),
        );
  };
  if (isDiscussion(cluster, plain)) {
    const talk = mergeDiscussion(agreed, server, local, plain, merge);
    if (talk.outlived !== null) clashOn("talkRecords", talk.outlived)(null);
    for (const [name, held] of talk.records) records.set(name, held);
  } else {
    const order = nameOf("storyRecords", SCENE_ORDER);
    for (const name of plain)
      if (name !== order) records.set(name, merge(name));
    if (cluster === "scenes")
      records.set(order, mergeSceneOrder(agreed, server, local, records));
  }

  const conflicts: Conflict[] = [];
  for (const [name, unit] of units) {
    const place =
      placeOf(unit, records) ??
      (clashed.has(name) ? placeOf(unit, memory.local) : null);
    // A side that deleted the record says what it said last: deleting it is not
    // taking a listed text off the list, for the record may yet be kept.
    const sideOf = (world: World, ...before: readonly World[]): Texts => ({
      place: [world, ...before].reduce<Text | null>(
        (found, side) => found ?? placeOf(unit, side),
        null,
      ),
      listed: readConflict(world.get(name))?.texts ?? [],
    });
    const { outlived } = memory;
    const theirs = sideOf(server, memory.server, outlived);
    const ours = sideOf(local, memory.local, outlived);
    const texts = combineTexts(
      // Whether something is there at all was agreed on, whatever it said.
      sideOf(isWhole(unit) ? agreedOn : agreed, outlived),
      theirs,
      ours,
      place,
      // One device may delete the record because a text is listed, and another
      // take it off the list because it stands in the record.
      place === null ||
        (clashed.has(name) &&
          [theirs, ours].some((side) => side.place && "gone" in side.place)),
    );
    // What this merge found is written after the rebased entries.
    const open = texts.filter((text) =>
      [...theirs.listed, ...ours.listed].some((other) => sameText(other, text)),
    );
    const at = Math.max(server.get(name)?.at ?? 0, local.get(name)?.at ?? 0);
    const kept = [server, local].flatMap(
      (world) => readConflict(world.get(name))?.kept ?? [],
    )[0];
    const matching = [server, local].find((world) => {
      const listed = readConflict(world.get(name))?.texts;
      return (
        listed?.length === open.length &&
        open.every((text, i) => sameText(text, listed[i] as Text))
      );
    });
    records.set(
      name,
      open.length === 0
        ? undefined
        : (matching?.get(name) ??
            conflictRecord(
              { ...unit, texts: open, ...(kept ? { kept } : {}) },
              at,
            )),
    );
    // Where nothing is in place, a last text nobody had listed has gone too.
    if (place !== null && texts.length > open.length)
      conflicts.push({ ...unit, texts });
  }
  return { records, conflicts };
}

/** The clusters whose records differ between `agreed` and any of `others`. */
export function clustersChanged(agreed: World, other: World): Set<string> {
  const changed = new Set<string>();
  for (const [name, held] of other)
    if (!sameHeld(held, agreed.get(name)))
      changed.add(clusterOf(held.collection, held.key));
  for (const [name, held] of agreed)
    if (!other.has(name)) changed.add(clusterOf(held.collection, held.key));
  return changed;
}

/** The records of `clusters` in any of `worlds`. */
export function namesByCluster(
  clusters: ReadonlySet<string>,
  worlds: readonly World[],
): Map<string, Set<RecordName>> {
  const found = new Map<string, Set<RecordName>>();
  for (const world of worlds)
    for (const [name, { collection, key }] of world) {
      const cluster = clusterOf(collection, key);
      if (!clusters.has(cluster)) continue;
      const names = found.get(cluster) ?? new Set();
      found.set(cluster, names.add(name));
    }
  return found;
}
