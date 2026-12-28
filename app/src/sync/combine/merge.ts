/**
 * Combining what two devices wrote apart: decision 3 of mission
 * worldcrafter-ezlm, on plain records.
 *
 * `agreed` is the state both started from, `server` what the server holds now
 * and `local` this device's. A deleted record or item is in them with a mark
 * and what it last said, so one rule covers it: what a thing says merges three
 * ways, and so does whether it is there.
 *
 * - **What it says.** What one side changed stands, and where both did, this
 *   device's text stays and the other is listed.
 * - **Whether it is there.** An edit keeps what the other side deleted, and
 *   the deletion is listed.
 *
 * `local` can be any state on the way to this device's last one, `end`. Who
 * wins a clash is settled by `end` alone, for every state. What this device
 * left as it was agreed on, or deleted, is the server's to say all along, so
 * undoing or redoing a step can't put an old text over the other device's.
 */
import {
  type LoggedCollectionName,
  splitRecord,
} from "../../storage/change-log";
import type { JsonValue } from "../../storage/types";
import { beatName, sceneName } from "./beats";
import {
  type Conflict,
  combineTexts,
  conflictName,
  conflictRecord,
  GONE,
  joinTexts,
  type ListedText,
  openPart,
  readConflict,
  type Side,
  sameText,
  type Text,
  THERE,
  type Unit,
  unitOfConflict,
} from "./conflicts";
import { mergedMembers, mergeList } from "./lists";
import { isDiscussion, mergeDiscussion } from "./talk";
import {
  type Held,
  isItem,
  isTime,
  type Kept,
  type KeptWorld,
  liveOf,
  nameOf,
  namesIn,
  type Parts,
  type RecordName,
  type Remembered,
  recordOf,
  type Sources,
  same,
  sameParts,
  sourceKey,
  type World,
} from "./world";

// ------------------------------------------------------------------ Units

/**
 * Fields that mean nothing apart, so they are kept from one device together.
 * The app refuses a count with both a total and an `of`, and a position that
 * ends before it starts; a chapter belongs to one book; a discussion is
 * closed at the time its status changed.
 *
 * A world's eras need no line here: they are one field, so one device's list
 * is kept whole. Nor does what an event is part of, which goes with no other
 * field of it. Two events made part of each other are two records, and that
 * loop is cut as it is read (`time/hierarchy.ts`).
 */
const TOGETHER: Readonly<Record<string, readonly (readonly string[])[]>> = {
  // A tie's predicates describe its ordered endpoints. A note describes
  // the particular state value, and an outcome belongs to one ending.
  // Etude links are entirely identity, and count.about is one array field.
  "storyRecords/relationship": [
    ["data:from", "data:to", "data:kind", "data:inverseKind"],
  ],
  "storyRecords/entityState": [["data:value", "data:note"]],
  "storyRecords/etude": [["data:until", "data:outcome"]],
  "storyRecords/count": [["data:total", "data:of"]],
  "storyRecords/position": [["data:start", "data:end", "data:precision"]],
  "storyRecords/scene": [["data:bookId", "data:chapterId"]],
  "talkRecords/topic": [["data:status", "data:closedAt"]],
};

/** The fields kept together with `part` in a record of this kind, with it. */
export function partsOfUnit(
  collection: LoggedCollectionName,
  kind: JsonValue | undefined,
  part: string,
): readonly string[] {
  const groups = TOGETHER[`${collection}/${String(kind)}`];
  return groups?.find((group) => group.includes(part)) ?? [part];
}

const WHOLE: ReadonlySet<string> = new Set(["content", "data"]);

/** What a unit of several parts, or of one, says in a record. */
function textIn(held: Kept, unit: readonly string[]): Text {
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

/** The passage an alternative belongs to. */
const branchOfVersion = (part: string) =>
  part.startsWith("version:")
    ? `branch:${part.slice("version:".length, part.indexOf("/"))}`
    : null;

/** What a unit says on one device; null when it went with something larger. */
export function placeOf({ key, collection, unit }: Unit, world: World) {
  const held = world.get(nameOf(collection, key));
  if (unit === null) return held === undefined ? GONE : THERE;
  if (held === undefined) return null;
  const owner = branchOfVersion(unit);
  if (owner !== null && !held.parts.has(owner)) return null;
  return textIn(held, unit.split("+"));
}

/** What is still to settle of the conflict `held` is, if it is one. */
export function openConflict(held: Held, world: World): Conflict | null {
  const conflict = readConflict(held);
  return conflict && openPart(conflict, placeOf(conflict, world) === null);
}

/**
 * What a unit says or last said, with `GONE` if that is deleted. An alternative
 * that went with its passage wasn't itself deleted, so it doesn't say so.
 */
function saysOf(unit: Unit, world: KeptWorld): Text[] {
  const kept = world.get(nameOf(unit.collection, unit.key));
  if (unit.unit === null) return [kept && !kept.deleted ? THERE : GONE];
  if (kept === undefined) return [];
  const parts = saidIn(kept);
  const says = textIn({ ...kept, parts }, unit.unit.split("+"));
  const deleted = isItem(unit.unit) && !kept.parts.has(unit.unit);
  return deleted && !("gone" in says) && !wentWithPassage(kept, unit.unit)
    ? [says, GONE]
    : [says];
}

/** Whether an alternative is gone only because its whole passage is. */
function wentWithPassage(kept: Kept, unit: string): boolean {
  const owner = branchOfVersion(unit);
  if (owner === null || kept.parts.has(owner)) return false;
  const last = listIn(saidIn(kept), owner.replace("branch:", "versions:"));
  return last.includes(unit.slice(unit.indexOf("/") + 1));
}

/** Everything a record says and last said. */
const saidIn = ({ parts, lost }: Kept): Parts =>
  lost === undefined ? parts : new Map([...lost, ...parts]);

/** Records with no writing in them. Two devices' marks are as good as each other. */
const isMark = ({ collection }: { collection: LoggedCollectionName }) =>
  collection === "agentRecords";

// ------------------------------------------------------------------ Values

/** `text` of `unit`, which `side` said, is not what stands. */
type Clash = (
  unit: string | null,
  side: "server" | "local",
  text: Text,
) => void;

/**
 * Whether this device had written `part` of the record by the state that is
 * merged, or the record at all for null. What it says is then its own, even where
 * it is what was agreed on again: an undo doesn't put the other's text there.
 */
type Wrote = (part: string | null) => boolean;

/** One state of a record while it is merged. */
interface View {
  /** The parts that are there. */
  readonly parts: Parts;
  /** With what the items deleted from it last said. */
  readonly said: Parts;
}
interface Views {
  readonly agreed: View;
  readonly server: View;
  readonly local: View;
  /** This device's last state; `parts` is empty when that has no record. */
  readonly end: View;
  readonly wrote: Wrote;
  readonly into: Map<string, JsonValue>;
  readonly clash: Clash;
}

const sameIn = (a: Parts, b: Parts, unit: readonly string[]) =>
  unit.every((part) => same(a.get(part), b.get(part)));

/** What a unit says. */
function mergeText(views: Views, unit: readonly string[]): void {
  const { agreed, server, local, end, wrote, into, clash } = views;
  const equal = (a: View, b: View) => sameIn(a.said, b.said, unit);
  const textOf = ({ said }: View) => {
    const held = unit.filter((part) => said.has(part));
    const [only] = held;
    if (only === undefined) return GONE;
    const value = Object.fromEntries(
      held.map((part) => [part, said.get(part) as JsonValue]),
    );
    return { value: unit.length === 1 ? (said.get(only) as JsonValue) : value };
  };
  let from = server;
  if (equal(server, agreed)) from = local;
  else if (!equal(end, agreed) && !equal(end, server)) {
    // Not where this device deleted what the other one edited.
    const stays = unit.some((part) => end.parts.has(part));
    const name = unit.join("+");
    if (stays) clash(name, "server", textOf(server));
    else clash(name, "local", textOf(end));
    if (stays && unit.some(wrote)) from = local;
  }
  for (const part of unit) {
    let value = from.said.get(part);
    // An item that is there says something, whoever last said it.
    if (value === undefined && isItem(part))
      value = server.said.get(part) ?? local.said.get(part);
    if (value !== undefined) into.set(part, value);
  }
}

/**
 * Whether something both sides may have deleted or edited is there. What this
 * device wrote in and deleted in the end is there until it did, though it had
 * undone what it wrote: so its entry deletes it with what it said by then.
 */
function survives(
  is: Record<"agreed" | "server" | "local" | "end", boolean>,
  /** Whether that state of it says what was agreed on. */
  isAgreed: (state: "server" | "local" | "end") => boolean,
  /** Whether this device had written in it. */
  wrote: () => boolean,
  deletedBy: (side: "server" | "local") => void,
): boolean {
  if (is.server === is.local) return is.server;
  if (!is.agreed) return true;
  if (is.local && !is.end && wrote()) return true;
  if (isAgreed(is.server ? "server" : "local")) return false;
  if (is.local && is.end && isAgreed("end")) return false;
  deletedBy(is.server ? "local" : "server");
  return true;
}

const STATES = ["agreed", "server", "local", "end"] as const;
const each = <T>(of: (state: (typeof STATES)[number]) => T) =>
  ({
    agreed: of("agreed"),
    server: of("server"),
    local: of("local"),
    end: of("end"),
  }) as const;

/** Whether an item of a list is there. */
function itemSurvives(
  views: Views,
  item: string,
  /** The item with all that is part of it. */
  whole: (parts: Parts) => Parts = (parts) =>
    new Map([...parts].filter(([part]) => part === item)),
): boolean {
  return survives(
    each((state) => views[state].parts.has(item)),
    (state) => sameParts(whole(views[state].parts), whole(views.agreed.parts)),
    () => [...whole(views.local.parts).keys()].some(views.wrote),
    (side) => views.clash(item, side, GONE),
  );
}

const listIn = (parts: Parts, list: string) => namesIn(parts.get(list)) ?? [];

/** The list as both sides changed it, with these items in it. */
function putList(
  { agreed, server, local, into }: Views,
  list: string,
  members: ReadonlySet<string>,
): void {
  const [was, theirs, ours] = [agreed, server, local].map(({ parts }) =>
    listIn(parts, list),
  ) as [string[], string[], string[]];
  into.set(list, mergeList(was, theirs, ours, members));
}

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
function mergeBlocks(views: Views): void {
  const { into } = views;
  const [agreed, server, local] = [views.agreed, views.server, views.local].map(
    ({ parts }) => parts,
  ) as [Parts, Parts, Parts];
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
    if (isFrame(id) || !itemSurvives(views, part)) continue;
    mergeText(views, [part]);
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
  for (const [list, held] of members) putList(views, list, held);
}

const isBlockPart = (part: string) => /^(order$|block:|children:)/.test(part);

// ------------------------------------------------------------------ Passages

const isPassagePart = (part: string) =>
  /^(beats$|beat:|branches$|branch:|versions:|version:)/.test(part);

/** A list whose items are parts: the list and every item in it. */
function mergeItems(views: Views, list: string, item: string): void {
  const { server, local } = views;
  const members = new Set(
    [...listIn(server.parts, list), ...listIn(local.parts, list)].filter((id) =>
      itemSurvives(views, item + id),
    ),
  );
  for (const id of members) mergeText(views, [item + id]);
  putList(views, list, members);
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

/** `view` with a passage that was deleted from it, as it last stood there. */
function withBranch(view: View, id: string): View {
  const { parts, said } = view;
  if (parts.has(`branch:${id}`) || !said.has(`branch:${id}`)) return view;
  const versions = new Set(listIn(said, `versions:${id}`));
  const last = [...branchParts(said, id)].filter(
    ([part]) =>
      !part.startsWith("version:") ||
      versions.has(part.slice(`version:${id}/`.length)),
  );
  return { parts: new Map([...parts, ...last]), said };
}

/** A passage: its choice of alternative, and each of them. */
function mergeBranch(from: Views, id: string): void {
  // Deleting the passage said nothing of its alternatives.
  const views: Views = {
    ...from,
    agreed: withBranch(from.agreed, id),
    server: withBranch(from.server, id),
    local: withBranch(from.local, id),
  };
  const { server, local, into, clash } = views;
  const part = `branch:${id}`;
  mergeText(views, [part]);
  mergeItems(views, `versions:${id}`, `version:${id}/`);
  // An alternative one device deleted while the other chose it is in use.
  const chosen = into.get(part) as Record<string, unknown> | undefined;
  for (const field of ["originalVersionId", "activeVersionId"]) {
    const version = chosen?.[field];
    const name = `version:${id}/${String(version)}`;
    if (typeof version !== "string" || into.has(name)) continue;
    const holds = [server, local].some(({ parts }) => parts.has(name));
    if (!holds) continue;
    mergeText(views, [name]);
    clash(name, server.parts.has(name) ? "local" : "server", GONE);
    const list = `versions:${id}`;
    putList(views, list, new Set([...listIn(into, list), version]));
  }
}

function mergeBranches(views: Views): void {
  const { server, local } = views;
  const members = new Set(
    [
      ...listIn(server.parts, "branches"),
      ...listIn(local.parts, "branches"),
    ].filter((id) =>
      itemSurvives(views, `branch:${id}`, (parts) => branchParts(parts, id)),
    ),
  );
  for (const id of members) mergeBranch(views, id);
  putList(views, "branches", members);
}

// ------------------------------------------------------------------ Records

/** How a record's content was taken apart: into which kind of parts. */
function shapeOf({ parts }: Kept): string {
  for (const shape of ["content", "order", "beats", "branches", "data"])
    if (parts.has(shape)) return shape;
  return "fields";
}

/** A part that isn't of the record's content or data. */
const isRecordField = (part: string) =>
  part === "title" || part.startsWith("field:");

/** The record with its content or data as one part. */
function wholeParts(held: Kept): Parts {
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
function differInShape(sides: readonly Kept[]): boolean {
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

/** The four states of one record; undefined where it never was. */
type States = Readonly<
  Record<"agreed" | "server" | "local" | "end", Kept | undefined>
>;

/** What two states of a record say together, whether or not it is there. */
function mergeParts(
  states: States,
  server: Kept,
  wrote: Wrote,
  clash: Clash,
): Parts {
  const held = STATES.flatMap((state) => states[state] ?? []);
  const whole = differInShape(held);
  const nothing: Parts = new Map();
  const views: Views = {
    ...each((state): View => {
      const kept = states[state];
      if (kept === undefined) return { parts: nothing, said: nothing };
      const parts = whole ? wholeParts(kept) : kept.parts;
      return {
        parts: state === "end" && kept.deleted ? nothing : parts,
        said: whole ? parts : saidIn(kept),
      };
    }),
    wrote,
    into: new Map(),
    clash: isMark(server) ? () => {} : clash,
  };
  const [old, theirs, ours] = [views.agreed, views.server, views.local].map(
    ({ parts }) => parts,
  ) as [Parts, Parts, Parts];
  const { into } = views;
  const kind = theirs.get("field:kind");

  if (theirs.has("order")) mergeBlocks(views);
  if (theirs.has("beats")) mergeItems(views, "beats", "beat:");
  if (theirs.has("branches")) mergeBranches(views);
  const done = new Set<string>();
  for (const part of [...theirs.keys(), ...ours.keys()]) {
    if (done.has(part)) continue;
    if (theirs.has("order") && isBlockPart(part)) continue;
    if (server.collection === "annotations" && isPassagePart(part)) continue;
    if (isTime(part)) {
      const times = [theirs.get(part), ours.get(part)].map(Number);
      into.set(part, Math.max(...times.filter(Number.isFinite)));
      continue;
    }
    if (isMarkerList(kind, part) || (kind === "scene" && part === BEATS)) {
      const [a = [], s = [], l = []] = [old, theirs, ours].map((side) =>
        listIn(side, part),
      );
      into.set(part, mergeList(a, s, l, mergedMembers(a, s, l)));
      continue;
    }
    const unit = partsOfUnit(server.collection, kind, part);
    for (const name of unit) done.add(name);
    mergeText(views, unit);
  }
  // Nor may what this device wrote in an item both deleted go unlisted: an undo
  // or a third device can bring the item back with the other's text.
  for (const part of views.local.said.keys())
    if (
      isItem(part) &&
      ![into, theirs, views.end.parts].some((is) => is.has(part))
    )
      mergeText({ ...views, into: new Map() }, [part]);
  // Storage takes every record apart again when it next reads one.
  return whole
    ? splitRecord(server.collection, recordOf({ ...server, parts: into }))
    : into;
}

const sameKept = (a: Kept | undefined, b: Kept | undefined) =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    a.at === b.at &&
    a.deleted === b.deleted &&
    a.parts.size === b.parts.size &&
    sameParts(a.parts, b.parts) &&
    a.parts.get("data:updatedAt") === b.parts.get("data:updatedAt") &&
    sameParts(a.lost ?? new Map(), b.lost ?? new Map()));

function mergeRecord(
  states: States,
  wrote: Wrote,
  clash: Clash,
): Held | undefined {
  const { agreed, server, local, end } = states;
  if (sameKept(server, agreed)) return liveOf(local);
  if (local === undefined || (sameKept(local, agreed) && !wrote(null)))
    return liveOf(server);
  if (server === undefined) return liveOf(local);
  const there = survives(
    each((state) => liveOf(states[state]) !== undefined),
    (state) =>
      sameParts(states[state]?.parts ?? new Map(), agreed?.parts ?? new Map()),
    () => wrote(null),
    (side) => {
      if (!isMark(server)) clash(null, side, GONE);
    },
  );
  // A third device may still keep what both deleted, so it is merged then too.
  if (!there && !end?.deleted) return undefined;
  const parts = mergeParts(states, server, wrote, clash);
  if (!there) return undefined;
  const [theirs, ours] = [liveOf(server), liveOf(local)];
  if (theirs && sameParts(parts, theirs.parts)) return theirs;
  const { collection, key } = server;
  const at = Math.max(theirs?.at ?? 0, ours?.at ?? 0);
  return { collection, key, at, parts };
}

// ------------------------------------------------------------------ Clusters

/**
 * Records that combine together: a discussion with its messages, and the
 * scenes with their beats and their order. A conflict goes with the record it is about.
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
const SCENES = nameOf("storyRecords", "scene/");
/** A scene's list of its beats, each of which is a record (`mergeSceneBeats`). */
const BEATS = "data:beats";
const isSceneRecord = (key: string) =>
  key === SCENE_ORDER || key.startsWith("scene/") || key.startsWith("beat/");

/** The scene order, which has each scene that an edit kept. */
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
  const plain = () =>
    mergeRecord(
      { agreed: was, server: theirs, local: ours, end: ours },
      () => true,
      () => {},
    );
  if (theirs === undefined || ours === undefined) return plain();
  const old = was === undefined ? [] : namesIn(was.parts.get("data"));
  const there = namesIn(theirs.parts.get("data"));
  const here = namesIn(ours.parts.get("data"));
  if (old === null || there === null || here === null) return plain();
  const isKept = (id: string, removedBy: "server" | "local") => {
    const scene = sceneName(id);
    return (
      scenes.get(scene) !== undefined &&
      !(removedBy === "server" ? server : local).has(scene)
    );
  };
  const members = mergedMembers(old, there, here, isKept);
  const order = mergeList(old, there, here, members);
  if (same(order, here) && sameKept(theirs, was)) return ours;
  if (same(order, there)) return theirs;
  return {
    ...theirs,
    at: Math.max(theirs.at, ours.at),
    parts: new Map([...theirs.parts, ["data", order]]),
  };
}

/** A scene with every beat it has: each one added, and each an edit kept. */
function mergeSceneBeats(
  name: RecordName,
  agreed: World,
  server: World,
  local: World,
  records: ReadonlyMap<RecordName, Held | undefined>,
): Held | undefined {
  const scene = records.get(name);
  if (scene === undefined) return undefined;
  const id = decodeURIComponent(scene.key.slice("scene/".length));
  const listOf = (side: World) => {
    const held = side.get(name);
    if (held !== undefined) return listIn(held.parts, BEATS);
    // Whoever deleted the scene said nothing of its order: what it left of
    // the beats, and nothing else, stays in it.
    return listIn(agreed.get(name)?.parts ?? new Map(), BEATS).filter((beat) =>
      side.has(beatName(id, beat)),
    );
  };
  const [old, there, here] = [listOf(agreed), listOf(server), listOf(local)];
  const members = mergedMembers(old, there, here, (beat, removedBy) => {
    const row = beatName(id, beat);
    return (
      records.get(row) !== undefined &&
      !(removedBy === "server" ? server : local).has(row)
    );
  });
  const beats = mergeList(old, there, here, members);
  // A scene without beats has no list of them, rather than an empty one.
  const parts = new Map(scene.parts);
  if (beats.length === 0) parts.delete(BEATS);
  else parts.set(BEATS, beats);
  if (sameParts(scene.parts, parts)) return scene;
  return (
    [server, local]
      .map((side) => side.get(name))
      .find((held) => held && sameParts(held.parts, parts)) ?? {
      ...scene,
      parts,
    }
  );
}

// ------------------------------------------------------------------ Merging

/** What a merge starts from. */
export interface Merging {
  readonly agreed: KeptWorld;
  readonly server: KeptWorld;
  /** This device's last state. */
  readonly end: KeptWorld;
  /** Which changes led from `agreed` to `server`, and to `end`. */
  readonly sources: Readonly<Record<"server" | "local", Sources>>;
}

/** A text that `side` said, with the change that said it. */
function sign(
  sources: Sources,
  { collection, key, unit }: Unit,
  text: Text,
): ListedText {
  const { from: _, ended: __, ...plain } = text as ListedText;
  const is = "gone" in text ? "gone" : "said";
  const names =
    unit === null ? [null] : WHOLE.has(unit) ? ["*"] : unit.split("+");
  const found = names
    .flatMap(
      (part) => sources.get(sourceKey(nameOf(collection, key), part, is)) ?? [],
    )
    .sort((a, b) => b.nth - a.nth);
  const [last] = found;
  return { ...(plain as Text), ...(last ? { from: last.source } : {}) };
}

/**
 * One cluster combined, for this device's state `local` on the way to `end`.
 * `names` are all its records in any of the states.
 */
export function mergeCluster(
  cluster: string,
  merging: Merging,
  /** That state, and what this device wrote on the way to it. */
  { world: local, sources: wrote }: Pick<Remembered, "world" | "sources">,
  names: Iterable<RecordName>,
): {
  readonly records: ReadonlyMap<RecordName, Held | undefined>;
  /** The conflicts to write once `local` is `end`: what this merge found. */
  conflicts(): Conflict[];
} {
  const { agreed, server, end, sources } = merging;
  const records = new Map<RecordName, Held | undefined>();
  const units = new Map<RecordName, Unit>();
  const found = new Map<RecordName, ListedText[]>();
  const known = [agreed, server, local];
  const plain: RecordName[] = [];
  for (const name of names) {
    const held = known.find((world) => world.has(name))?.get(name);
    if (held === undefined) continue;
    const about = unitOfConflict(held.collection, held.key);
    if (about === null) plain.push(name);
    else units.set(name, about);
  }
  const live = (world: KeptWorld): World =>
    new Map(
      plain.flatMap((name) => {
        const held = liveOf(world.get(name));
        return held ? [[name, held] as const] : [];
      }),
    );
  const clashOn =
    (collection: LoggedCollectionName, key: string): Clash =>
    (part, side, text) => {
      const unit = { collection, key, unit: part };
      const name = conflictName(unit);
      units.set(name, unit);
      found.set(name, [
        ...(found.get(name) ?? []),
        sign(sources[side], unit, text),
      ]);
    };
  const merge = (
    name: RecordName,
    was = agreed.get(name),
    theirs = server.get(name),
    ours = local.get(name),
  ) => {
    const held = was ?? theirs ?? ours;
    return (
      held &&
      mergeRecord(
        { agreed: was, server: theirs, local: ours, end: end.get(name) },
        (part) => {
          const wroteIt = (one: string | null, is: "said" | "gone") =>
            wrote.has(sourceKey(name, one, is));
          return part === null
            ? wroteIt(null, "said") || wroteIt(null, "gone")
            : wroteIt(WHOLE.has(part) ? "*" : part, "said");
        },
        clashOn(held.collection, held.key),
      )
    );
  };
  if (isDiscussion(cluster, plain)) {
    const talk = mergeDiscussion(
      live(agreed),
      live(server),
      live(local),
      plain,
      merge,
    );
    if (talk.keptTopic !== null)
      clashOn("talkRecords", talk.keptTopic.key)(
        null,
        talk.keptTopic.deletedBy,
        GONE,
      );
    for (const [name, held] of talk.records) records.set(name, held);
  } else {
    const order = nameOf("storyRecords", SCENE_ORDER);
    for (const name of plain)
      if (name !== order) records.set(name, merge(name));
    if (cluster === "scenes") {
      const sides = [live(agreed), live(server), live(local)] as const;
      for (const name of plain)
        if (name.startsWith(SCENES))
          records.set(name, mergeSceneBeats(name, ...sides, records));
      records.set(order, mergeSceneOrder(...sides, records));
    }
  }

  const listedIn = (world: KeptWorld, name: RecordName) =>
    readConflict(world.get(name))?.texts ?? [];
  for (const [name, unit] of units) {
    const texts = joinTexts(
      listedIn(agreed, name),
      listedIn(server, name),
      listedIn(local, name),
    );
    const sides = [liveOf(server.get(name)), liveOf(local.get(name))];
    const says = JSON.stringify(texts);
    const as = sides.find(
      (held) => JSON.stringify(readConflict(held)?.texts) === says,
    );
    if (as) records.set(name, as);
    else if (texts.length > 0) {
      const [was, theirs, ours] = [agreed, server, local].map(
        (world) => readConflict(world.get(name))?.kept,
      );
      const same = JSON.stringify(ours) === JSON.stringify(was);
      const kept = same ? (theirs ?? ours) : ours;
      records.set(
        name,
        conflictRecord(
          { ...unit, texts, ...(kept ? { kept } : {}) },
          Math.max(...sides.map((held) => held?.at ?? 0)),
        ),
      );
    }
  }
  const conflicts = () =>
    [...units].flatMap(([name, unit]): Conflict[] => {
      const side = (world: KeptWorld): Side => ({
        listed: listedIn(world, name),
        says: saysOf(unit, world),
      });
      const place = placeOf(unit, records as World);
      const texts = combineTexts(
        side(agreed),
        side(server),
        side(local),
        place,
        found.get(name) ?? [],
        (text, by) => sign(sources[by], unit, text),
      );
      const before = readConflict(records.get(name))?.texts ?? [];
      if (JSON.stringify(texts) === JSON.stringify(before)) return [];
      if (place === null) return [{ ...unit, texts }];
      const [ours, theirs] = [sources.local, sources.server].map((by) =>
        sign(by, unit, place),
      ) as [ListedText, ListedText];
      const own = saysOf(unit, local).some((text) => sameText(text, place));
      return [{ ...unit, texts, kept: own && ours.from ? ours : theirs }];
    });
  return { records, conflicts };
}

/** The clusters whose records differ between `agreed` and any of `others`. */
export function clustersChanged(
  agreed: KeptWorld,
  other: KeptWorld,
): Set<string> {
  const changed = new Set<string>();
  for (const [name, held] of other)
    if (!sameKept(held, agreed.get(name)))
      changed.add(clusterOf(held.collection, held.key));
  for (const [name, held] of agreed)
    if (!other.has(name)) changed.add(clusterOf(held.collection, held.key));
  return changed;
}

/** The records of `clusters` in any of `worlds`. */
export function namesByCluster(
  clusters: ReadonlySet<string>,
  worlds: readonly KeptWorld[],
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
