/**
 * Combining a scene's beats where only some of the states have them as
 * records (`story/beats-migration.ts`).
 *
 * One device moves the beats out of the document's annotation, while another
 * goes on changing them there or moves them too. Compared as they are stored,
 * a moved beat would look deleted from one place and made anew in the other:
 * a beat one of them deleted would come back, and an edit would be lost in a
 * place nobody reads. So all the states are first said as if the beats had
 * always been records, and combined as those.
 */
import type { HistoryEntry, RecordChange } from "../../storage/change-log";
import type { JsonValue } from "../../storage/types";
import {
  beatFromLegacy,
  beatsAnnotationId,
  sceneOfBeats,
} from "../../story/beats-migration";
import {
  changeBetween,
  type Kept,
  type KeptWorld,
  liveOf,
  nameOf,
  namesIn,
  type Parts,
  type RecordName,
  type Remembered,
  remember,
  type World,
} from "./world";

const PREFIX = nameOf("annotations", beatsAnnotationId(""));
export const sceneName = (id: string): RecordName =>
  nameOf("storyRecords", `scene/${encodeURIComponent(id)}`);
export const beatName = (scene: string, id: string): RecordName =>
  nameOf(
    "storyRecords",
    `beat/${encodeURIComponent(scene)}/${encodeURIComponent(id)}`,
  );

/** The part of an annotation that says which scene has its beats. */
const OWNER = "data:movedTo";

const isBeat = (part: string) => part.startsWith("beat:");
const beatsIn = (parts: Parts | undefined) =>
  [...(parts ?? [])].filter(([part]) => isBeat(part));

/** A document's annotation, its scene, and the start of its beats' names. */
interface Outline {
  readonly annotation: RecordName;
  readonly scene: string;
  readonly rows: string;
}

/** What one state says of who has the beats of an annotation. */
interface Links {
  /** The scene each emptied annotation gave its beats to. */
  readonly owners: ReadonlyMap<RecordName, string>;
  readonly scenes: readonly {
    readonly id: string;
    readonly documentId: string;
    readonly beats: string[];
  }[];
  /** The scenes with beats of their own. */
  readonly withBeats: ReadonlySet<string>;
}

function linksIn(world: KeptWorld): Links {
  const owners = new Map<RecordName, string>();
  const scenes: { id: string; documentId: string; beats: string[] }[] = [];
  const withBeats = new Set<string>();
  for (const [name, { key, parts, deleted }] of world) {
    const owner = parts.get(OWNER);
    if (name.startsWith(PREFIX) && typeof owner === "string")
      owners.set(name, owner);
    if (!name.startsWith("storyRecords/")) continue;
    const [kind, of = ""] = key.split("/");
    const id = decodeURIComponent(of);
    if (kind === "beat" && !deleted) withBeats.add(id);
    if (kind !== "scene") continue;
    const beats = namesIn(parts.get("data:beats")) ?? [];
    if (beats.length > 0) withBeats.add(id);
    const documentId = parts.get("data:documentId");
    scenes.push({
      id,
      documentId: typeof documentId === "string" ? documentId : "",
      beats,
    });
  }
  return { owners, scenes, withBeats };
}

/**
 * The outlines that some of these states hold in one way and some in the
 * other. Whose the beats of one are, is what the state that moved them says.
 * Where none did, they are of the scene linked to the document in a state in
 * which that scene has no others: a link made or changed since says nothing
 * of beats from before it. `agreed` is the state the others began from, if
 * there is one. What an annotation got after it gave its beats away was put
 * there in a document that was no scene's by then, and stays.
 */
function outlinesMoved(
  worlds: readonly KeptWorld[],
  agreed?: KeptWorld,
): Outline[] {
  const legacy = new Set<RecordName>();
  for (const world of worlds)
    for (const [name, held] of world)
      if (
        name.startsWith(PREFIX) &&
        !held.deleted &&
        beatsIn(held.parts).length > 0
      )
        legacy.add(name);
  if (legacy.size === 0) return [];
  const links = worlds.map(linksIn);
  const owners = new Map(links.flatMap(({ owners }) => [...owners]));
  const owning = new Set(owners.values());
  const moved = new Set(links.flatMap(({ withBeats }) => [...withBeats]));
  const sceneOf = (annotation: RecordName): string | undefined => {
    const owner = owners.get(annotation);
    if (owner !== undefined) return owner;
    for (const { scenes, withBeats } of links) {
      const scene = sceneOfBeats({ scenes }, annotation.slice(PREFIX.length));
      if (
        scene &&
        moved.has(scene.id) &&
        !withBeats.has(scene.id) &&
        // Its beats came from another document, so these are not its own.
        !owning.has(scene.id)
      )
        return scene.id;
    }
    return undefined;
  };
  return [...legacy].flatMap((annotation) => {
    const scene = sceneOf(annotation);
    if (scene === undefined) return [];
    // A world taken back to before the move holds them again, and the scene
    // linked to the document has none. Any others came after.
    const documentId = annotation.slice(PREFIX.length);
    const isOlder =
      !agreed?.get(annotation)?.parts.has(OWNER) ||
      worlds.some(
        (world, at) =>
          !links[at]?.withBeats.has(scene) &&
          sceneOfBeats({ scenes: links[at]?.scenes ?? [] }, documentId)?.id ===
            scene &&
          !world.get(annotation)?.deleted &&
          beatsIn(world.get(annotation)?.parts).length > 0,
      );
    if (!isOlder) return [];
    // One that can't be read is left where it is, as moving them does.
    const isRead = worlds.every((world) => {
      const held = world.get(annotation);
      return [...beatsIn(held?.parts), ...beatsIn(held?.lost)].every(
        ([, beat]) => beatFromLegacy(scene, beat) !== null,
      );
    });
    return isRead ? [{ annotation, scene, rows: beatName(scene, "") }] : [];
  });
}

/** One legacy beat as its record. */
function rowOf(scene: string, value: JsonValue): Kept | null {
  const beat = beatFromLegacy(scene, value);
  return (
    beat && {
      collection: "storyRecords",
      key: beatName(scene, beat.id).slice("storyRecords/".length),
      at: beat.updatedAt ?? 0,
      parts: new Map<string, JsonValue>([
        ["field:kind", "beat"],
        ...Object.entries(beat).map(
          ([field, said]) => [`data:${field}`, said] as [string, JsonValue],
        ),
      ]),
    }
  );
}

/** The state with the beats of `outlines` as records. */
function withRows(world: KeptWorld, outlines: readonly Outline[]): KeptWorld {
  const next = new Map(world);
  for (const { annotation, scene } of outlines) {
    const held = world.get(annotation);
    if (held === undefined) continue;
    const here = new Set<string>();
    for (const [part, value] of beatsIn(held.parts)) {
      const name = beatName(scene, part.slice("beat:".length));
      const row = rowOf(scene, value);
      if (!row) continue;
      if (held.deleted) {
        if (!next.has(name)) next.set(name, { ...row, deleted: true });
      } else {
        here.add(part.slice("beat:".length));
        if (!liveOf(next.get(name))) next.set(name, row);
      }
    }
    for (const [part, value] of beatsIn(held.lost)) {
      const name = beatName(scene, part.slice("beat:".length));
      const row = rowOf(scene, value);
      // Moving a beat takes it out of the annotation too. That deleted none.
      if (row && !next.has(name)) next.set(name, { ...row, deleted: true });
    }
    const { lost, ...rest } = held;
    const without = (parts: Parts) =>
      new Map([...parts].filter(([part]) => !isBeat(part)));
    const left = without(lost ?? new Map());
    next.set(annotation, {
      ...rest,
      // The same in every state, so that saying it is no change in any.
      parts: held.parts.has("beats")
        ? without(held.parts).set("beats", []).set(OWNER, scene)
        : held.parts,
      ...(left.size > 0 ? { lost: left } : {}),
    });
    const owner = next.get(sceneName(scene));
    if (!owner || here.size === 0) continue;
    const own = namesIn(owner.parts.get("data:beats")) ?? [];
    const old = (namesIn(held.parts.get("beats")) ?? []).filter((id) =>
      here.has(id),
    );
    next.set(sceneName(scene), {
      ...owner,
      parts: new Map(owner.parts).set("data:beats", [
        ...new Set([...own, ...old]),
      ]),
    });
  }
  return next;
}

/** `entries` from `start` on, saying of those beats what they did to records. */
function entriesWithRows(
  start: KeptWorld,
  entries: readonly HistoryEntry[],
  outlines: readonly Outline[],
): HistoryEntry[] {
  const names = new Set(
    outlines.flatMap(({ annotation, scene }) => [annotation, sceneName(scene)]),
  );
  const isOf = (name: RecordName) =>
    names.has(name) || outlines.some(({ rows }) => name.startsWith(rows));
  let stored: KeptWorld = new Map([...start].filter(([name]) => isOf(name)));
  let said = withRows(stored, outlines);
  return entries.map((entry) => {
    const of = ({ collection, key }: RecordChange) =>
      isOf(nameOf(collection, key));
    const records = entry.records.filter(of);
    if (records.length === 0) return entry;
    stored = remember(stored, [{ ...entry, records }]).world;
    const was = said;
    said = withRows(stored, outlines);
    const changes = [...new Set([...was.keys(), ...said.keys()])].flatMap(
      (name) => {
        const change = changeBetween(
          liveOf(was.get(name)),
          liveOf(said.get(name)),
        );
        // Moving a beat saves its record anew, which is no change to it.
        return change &&
          (change.parts.length > 0 ||
            change.before === null ||
            change.after === null ||
            records.some((one) => nameOf(one.collection, one.key) === name))
          ? [change]
          : [];
      },
    );
    return {
      ...entry,
      records: [...entry.records.filter((one) => !of(one)), ...changes],
    };
  });
}

/** What there is to combine, with every beat a record. */
export interface AsRecords {
  readonly agreed: KeptWorld;
  readonly server: Remembered;
  readonly entries: readonly HistoryEntry[];
  /**
   * The records that say where these beats are. A state holds each beat once
   * only when all of them are written together.
   */
  readonly together: ReadonlySet<RecordName>;
}

/** Null when all the states hold every scene's beats the same way. */
export function beatsAsRecords(
  agreed: KeptWorld,
  server: Remembered,
  entries: readonly HistoryEntry[],
  end: KeptWorld,
): AsRecords | null {
  const outlines = outlinesMoved([server.world, end, agreed], agreed);
  if (outlines.length === 0) return null;
  const from = withRows(agreed, outlines);
  return {
    agreed: from,
    server: remember(from, entriesWithRows(agreed, server.entries, outlines)),
    entries: entriesWithRows(agreed, entries, outlines),
    together: new Set(
      outlines.flatMap(({ annotation, scene }) => [
        annotation,
        sceneName(scene),
      ]),
    ),
  };
}

/** Several bases of one merge, with beats as records if any has them so. */
export function basesAsRecords(states: readonly World[]): readonly World[] {
  const outlines = outlinesMoved(states);
  return outlines.length === 0
    ? states
    : // Nothing is deleted in these, so nothing is in what this makes of them.
      states.map((state) => withRows(state, outlines) as World);
}
