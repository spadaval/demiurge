/**
 * Undo and History of beats, across the move out of a document's annotation
 * (`story/beats-migration.ts`).
 *
 * The log keeps what was written, so an older entry has a scene's beats as
 * parts of `passage-beats:<document>`, and the entry that moved them has both.
 * Here both are said the same way: as changes to the scene's `beat` records
 * and `Scene.beats`, with the anchors left where they are. So a change from
 * before the move is undone on what holds the beats now, moving them is no
 * change of its own, and undoing never puts a beat back in the annotation.
 */
import {
  diffRecord,
  type HistoryEntry,
  type PartChange,
  type RecordChange,
  splitRecord,
} from "../storage/change-log";
import type {
  AnnotationRecord,
  JsonValue,
  StoredStoryRecord,
} from "../storage/types";
import {
  beatFromLegacy,
  beatsAnnotationId,
  emptiedOfBeats,
  joinedBeats,
  legacyBeats,
  linkedScenes,
  movedTo,
  sceneOfBeats,
} from "../story/beats-migration";
import { storyRecordId } from "../story/store";
import { type Beat, beatsOfScene, parseBeat } from "../story/story";
import type { StoryRow } from "./references";

const PREFIX = beatsAnnotationId("");

/** A beat as its story record. */
export const beatRow = (beat: Beat, at: number): StoredStoryRecord => ({
  id: storyRecordId("beat", beat.sceneId, beat.id),
  kind: "beat",
  // A beat is plain data (`checkBeat`).
  data: JSON.parse(JSON.stringify(beat)) as JsonValue,
  updatedAt: at,
});

/** The scene of a beat's record, from its key; null for another record. */
export function sceneOfBeatKey(key: string): string | null {
  const [kind, scene] = key.split("/");
  return kind === "beat" && scene !== undefined
    ? decodeURIComponent(scene)
    : null;
}

/** The scenes whose beats a change to story records is about. */
function scenesTouched(records: readonly RecordChange[]): Set<string> {
  const scenes = new Set<string>();
  for (const { collection, key, parts } of records) {
    if (collection !== "storyRecords") continue;
    const scene = sceneOfBeatKey(key);
    if (scene !== null) scenes.add(scene);
    const [kind, id] = key.split("/");
    if (kind === "scene" && id && parts.some((p) => p.part === "data:beats"))
      scenes.add(decodeURIComponent(id));
  }
  return scenes;
}

const holdsBeats = ({ part }: PartChange) =>
  part === "beats" || part.startsWith("beat:");
const OWNER = "data:movedTo";

/** What an annotation says now of the beats it holds or held. */
interface Keeper {
  /** The scene that has them (`movedTo`). */
  readonly scene: string | undefined;
  readonly holds: boolean;
}
/** By the annotations' IDs. */
export type Keepers = ReadonlyMap<string, Keeper>;

export const keepersOf = (annotations: Iterable<AnnotationRecord>): Keepers =>
  new Map(
    [...annotations]
      .filter(({ id }) => id.startsWith(PREFIX))
      .map((record) => [
        record.id,
        {
          scene: movedTo(record.data),
          holds: legacyBeats(record, "") !== null,
        },
      ]),
  );

/** The annotations with a beat in `entries`, as `load` finds them now. */
export async function loadKeepers(
  entries: readonly HistoryEntry[],
  load: (id: string) => Promise<AnnotationRecord | undefined>,
): Promise<Keepers> {
  const keys = entries.flatMap(({ records }) =>
    records
      .filter(
        ({ collection, key, parts }) =>
          collection === "annotations" &&
          key.startsWith(PREFIX) &&
          parts.some(holdsBeats),
      )
      .map(({ key }) => key),
  );
  const found: AnnotationRecord[] = [];
  for (const key of new Set(keys))
    found.push(...[(await load(key)) ?? []].flat());
  return keepersOf(found);
}

export interface BeatEntries {
  readonly entries: readonly HistoryEntry[];
  /** The scenes with a change to their records among these entries. */
  readonly scenes: ReadonlySet<string>;
}

/**
 * `entries` with each scene's beats said as its records. A scene whose beats
 * nobody has moved, in the story `rows` or by these entries, is left as the
 * log has it: its annotation is still what holds them. `keepers` are those
 * annotations as they are, since the scene linked to a document now need not
 * be the one that has its beats.
 */
export function withBeatRows(
  entries: readonly HistoryEntry[],
  rows: Iterable<StoryRow>,
  keepers: Keepers,
): BeatEntries {
  const all = [...rows];
  const scenes = linkedScenes(all);
  const moved = new Set(
    all
      .flatMap(({ id }) => sceneOfBeatKey(id) ?? [])
      .concat(
        scenes.filter(({ beats }) => beats.length > 0).map(({ id }) => id),
      ),
  );
  const touched = new Set<string>();
  /** The scene each annotation gave its beats to, now or in these entries. */
  const owners = new Map<string, string>();
  for (const { records } of entries) {
    for (const id of scenesTouched(records)) touched.add(id);
    for (const { collection, key, parts } of records) {
      if (collection !== "annotations") continue;
      const said = parts.find(({ part }) => part === OWNER);
      const owner = said?.after ?? said?.before;
      if (typeof owner === "string") owners.set(key, owner);
    }
  }
  for (const [key, { scene }] of keepers) if (scene) owners.set(key, scene);
  const sceneOf = (key: string): string | undefined => {
    const owner = owners.get(key);
    if (owner !== undefined) return owner;
    const linked = sceneOfBeats({ scenes }, key.slice(PREFIX.length))?.id;
    if (linked === undefined) return undefined;
    // One with beats of its own took none of those the annotation has.
    if (moved.has(linked)) return keepers.get(key)?.holds ? undefined : linked;
    return touched.has(linked) ? linked : undefined;
  };
  const said = entries.map((entry) => {
    let records = entry.records;
    for (const change of entry.records) {
      if (change.collection !== "annotations" || !change.key.startsWith(PREFIX))
        continue;
      if (!change.parts.some(holdsBeats)) continue;
      const scene = sceneOf(change.key);
      if (scene === undefined) continue;
      records = asRows(records, change, scene, entry.at) ?? records;
    }
    return records === entry.records ? entry : { ...entry, records };
  });
  return {
    entries: said,
    scenes: new Set(said.flatMap(({ records }) => [...scenesTouched(records)])),
  };
}

const ids = (value: JsonValue | undefined): string[] =>
  Array.isArray(value) ? value.map(String) : [];
const union = (a: readonly string[], b: readonly string[]) => [
  ...new Set([...a, ...b]),
];

/** One entry's records so; null when a beat in it can't be read. */
function asRows(
  records: readonly RecordChange[],
  annotation: RecordChange,
  scene: string,
  at: number,
): RecordChange[] | null {
  const next = new Map(
    records.map((change) => [`${change.collection}/${change.key}`, change]),
  );
  const times = {
    before: annotation.before ?? at,
    after: annotation.after ?? at,
  };
  /** A row on one side of the entry, from its own parts. */
  const rowOf = (change: RecordChange, side: "before" | "after") => ({
    id: change.key,
    kind: "beat",
    data: Object.fromEntries(
      change.parts.flatMap(({ part, [side]: value }) =>
        part.startsWith("data:") && value !== undefined
          ? [[part.slice("data:".length), value]]
          : [],
      ),
    ),
    updatedAt: change[side],
  });
  for (const change of annotation.parts) {
    if (!change.part.startsWith("beat:")) continue;
    const old = (side: "before" | "after") => {
      const value = change[side];
      if (value === undefined) return undefined;
      const beat = beatFromLegacy(scene, value);
      return beat && beatRow(beat, times[side]);
    };
    const [was, is] = [old("before"), old("after")];
    if (was === null || is === null) return null;
    const key = storyRecordId("beat", scene, change.part.slice("beat:".length));
    const name = `storyRecords/${key}`;
    const row = next.get(name);
    // A record on one side of the entry says more than the annotation there.
    if (row && row.before !== null && row.after !== null) continue;
    const both = diffRecord(
      "storyRecords",
      key,
      row && row.before !== null ? rowOf(row, "before") : was,
      row && row.after !== null ? rowOf(row, "after") : is,
    );
    if (both && both.parts.length > 0) next.set(name, both);
    else next.delete(name);
  }
  const list = annotation.parts.find(({ part }) => part === "beats");
  if (list) {
    const key = storyRecordId("scene", scene);
    const name = `storyRecords/${key}`;
    const change = next.get(name);
    const own = change?.parts.find(({ part }) => part === "data:beats");
    const before = union(ids(own?.before), ids(list.before));
    const after = union(ids(own?.after), ids(list.after));
    const parts = [
      ...(change?.parts ?? []).filter(({ part }) => part !== "data:beats"),
      ...(before.join("\0") === after.join("\0")
        ? []
        : [
            {
              part: "data:beats",
              ...(before.length > 0 ? { before } : {}),
              ...(after.length > 0 ? { after } : {}),
            },
          ]),
    ];
    if (parts.length > 0)
      next.set(name, {
        collection: "storyRecords",
        key,
        ...(change ? { before: change.before, after: change.after } : times),
        parts,
      });
    else next.delete(name);
  }
  const { before, after } = annotation;
  const parts = annotation.parts.flatMap((change): PartChange[] => {
    // Whose they are is not taken back: they don't go back in there.
    if (change.part === OWNER && before !== null && after !== null) return [];
    if (!holdsBeats(change)) return [change];
    // An annotation that came or went still says it holds beats (`plan.ts`).
    if (change.part !== "beats" || (before !== null && after !== null))
      return [];
    return [
      {
        part: "beats",
        ...(before === null ? {} : { before: [] }),
        ...(after === null ? {} : { after: [] }),
      },
    ];
  });
  const name = `annotations/${annotation.key}`;
  if (parts.length > 0) next.set(name, { ...annotation, parts });
  else next.delete(name);
  return [...next.values()];
}

/** A scene's beats, taken out of its annotation for a write to change. */
export interface MovedBeats {
  /** Every story record there is once they are moved. */
  readonly story: ReadonlyMap<string, StoredStoryRecord>;
  /** The annotations they were in, without them. */
  readonly emptied: readonly AnnotationRecord[];
}

/**
 * The world's story records with the beats that these scenes' annotations
 * still hold among them, as `ensureSceneBeatsMigrated` moves them.
 */
export function moveBeats(
  story: ReadonlyMap<string, StoredStoryRecord>,
  annotations: readonly AnnotationRecord[],
  only: ReadonlySet<string>,
  now: number,
): MovedBeats {
  const next = new Map(story);
  const emptied: AnnotationRecord[] = [];
  const scenes = linkedScenes(story.values());
  const beats = [...story.values()].flatMap(({ kind, data }) =>
    kind === "beat" ? parseBeat(data).unwrapOr([]) : [],
  );
  for (const annotation of annotations) {
    const scene = sceneOfBeats({ scenes }, annotation.documentId);
    if (!scene || !only.has(scene.id)) continue;
    const old = legacyBeats(annotation, scene.id);
    if (!old) continue;
    const own = beatsOfScene({ scenes, beats }, scene.id);
    // As `mergeLegacyAnnotationBeats`: a scene with beats takes no others.
    if (own.length > 0 && movedTo(annotation.data) !== scene.id) continue;
    const all = joinedBeats(scene, own, old);
    for (const beat of old) {
      const row = beatRow(beat, now);
      if (!next.has(row.id)) next.set(row.id, row);
    }
    const key = storyRecordId("scene", scene.id);
    const row = next.get(key) as StoredStoryRecord;
    next.set(key, {
      ...row,
      data: {
        ...(row.data as { readonly [field: string]: JsonValue }),
        beats: all.map(({ id }) => id),
      },
      updatedAt: now,
    });
    emptied.push({
      ...annotation,
      data: emptiedOfBeats(annotation.data, scene.id),
      updatedAt: now,
    });
  }
  return { story: next, emptied };
}

/** The documents of the scenes whose beats differ between two stories. */
export function documentsOfBeats(
  before: ReadonlyMap<string, StoryRow>,
  after: ReadonlyMap<string, StoryRow>,
): string[] {
  const listed = (row: StoryRow | undefined) =>
    row ? (linkedScenes([row])[0]?.beats.join("\0") ?? "") : "";
  const touched = new Set<string>();
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const [was, is] = [before.get(key), after.get(key)];
    if (was === is) continue;
    const scene = sceneOfBeatKey(key);
    if (scene !== null) touched.add(scene);
    else if (key.startsWith("scene/") && listed(was) !== listed(is))
      touched.add(decodeURIComponent(key.slice("scene/".length)));
  }
  if (touched.size === 0) return [];
  const documents = linkedScenes([...before.values(), ...after.values()])
    .filter(({ id, documentId }) => touched.has(id) && documentId !== "")
    .map(({ documentId }) => documentId);
  return [...new Set(documents)];
}

/** The beats a paragraph of `document` can be on, wherever each is kept. */
export function beatsAt(
  document: string,
  story: Iterable<StoryRow>,
  annotation: unknown,
): ReadonlySet<string> {
  const rows = [...story];
  const scene = sceneOfBeats({ scenes: linkedScenes(rows) }, document)?.id;
  return new Set([
    ...ids(splitRecord("annotations", annotation).get("beats")),
    ...rows.flatMap(({ kind, data }) =>
      kind === "beat"
        ? parseBeat(data).match(
            (beat) => (beat.sceneId === scene ? [beat.id] : []),
            () => [],
          )
        : [],
    ),
  ]);
}
