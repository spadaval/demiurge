/**
 * Beats written before they were story records, and the one way they become
 * such records.
 *
 * They were kept with a scene's document, in the annotation record
 * `passage-beats:<documentId>`, beside which paragraph belongs to which beat:
 * `{ version: 1, beats, anchors }`. Now a beat is a record of its scene
 * (`Beat` in `./story.ts`), `Scene.beats` has their order, and the annotation
 * keeps the anchors with `beats: []`.
 *
 * Nothing is moved by reading. `mergeLegacyAnnotationBeats` shows both as one.
 * The first write that changes a scene's beats moves all of them, in its own
 * batch (`ensureSceneBeatsMigrated`). So a beat that is still in a scene's
 * annotation is one nobody has moved or deleted, and this never has to ask
 * whether an ID was deleted before. Combining and Undo keep it so: they take
 * an older change to an annotation's beats as one to the records
 * (`sync/combine/beats.ts`, `undo/beats.ts`).
 *
 * The beats are the scene's from then on, whichever document it is linked to
 * later. So the emptied annotation says which scene has them (`movedTo`), and
 * an older change to them finds that scene and not the one linked by then. A
 * scene that has beats takes none from another document it is linked to: those
 * stay in that document's annotation, and show again once no scene with beats
 * of its own is linked to it.
 *
 * A document that is no scene's prose, such as an article or a loose draft,
 * has no scene to give its beats to. They stay in its annotation.
 */
import { errAsync, ok, okAsync, Result, ResultAsync } from "neverthrow";
import { canonicalJson } from "../storage/canonical";
import type {
  AnnotationRecord,
  BatchWrite,
  JsonValue,
  StorageAdapter,
  StorageError,
} from "../storage/types";
import { mergeList } from "../sync/combine/lists";
import {
  type Beat,
  beatsOfScene,
  parseBeat,
  type Scene,
  type Story,
  trimBeat,
  withBeats,
} from "./story";

export const PASSAGE_BEATS_KIND = "passage_beats";

export const beatsAnnotationId = (documentId: string): string =>
  `passage-beats:${documentId}`;

type Json = { readonly [key: string]: JsonValue };
const isJson = (value: JsonValue | undefined): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const TEXTS = ["name", "summary", "purpose", "learns", "holdsBack"] as const;
const isTime = (value: JsonValue | undefined): value is number =>
  typeof value === "number" && Number.isFinite(value);

/**
 * The scene's record for a beat an annotation holds; null for data the beat
 * editor couldn't read either (`parseBeatsRecord` in `app/passages-model.ts`).
 */
export function beatFromLegacy(
  sceneId: string,
  value: JsonValue | undefined,
): Beat | null {
  if (!isJson(value)) return null;
  const { id, createdAt, updatedAt, outdated } = value;
  const [name, summary, purpose, learns, holdsBack] = TEXTS.map(
    (field) => value[field],
  );
  if (
    typeof id !== "string" ||
    id === "" ||
    typeof name !== "string" ||
    typeof summary !== "string" ||
    typeof purpose !== "string" ||
    typeof learns !== "string" ||
    typeof holdsBack !== "string" ||
    !isTime(createdAt) ||
    !isTime(updatedAt)
  )
    return null;
  return trimBeat({
    id,
    sceneId,
    name,
    summary,
    purpose,
    learns,
    holdsBack,
    ...(outdated === true ? { outdated } : {}),
    // The story takes no time before 1970. A beat is worth more than one.
    ...(createdAt >= 0 ? { createdAt } : {}),
    ...(updatedAt >= 0 ? { updatedAt } : {}),
  });
}

/** A beat as an annotation holds it, for a document that is no scene's. */
export const beatToLegacy = (beat: Beat): Json => ({
  id: beat.id,
  name: beat.name,
  summary: beat.summary,
  purpose: beat.purpose,
  learns: beat.learns ?? "",
  holdsBack: beat.holdsBack ?? "",
  ...(beat.outdated ? { outdated: true } : {}),
  createdAt: beat.createdAt ?? 0,
  updatedAt: beat.updatedAt ?? 0,
});

type Annotation = Pick<AnnotationRecord, "documentId" | "kind" | "data">;

/** The beats still in an annotation; null when it holds none that can be read. */
export function legacyBeats(
  { kind, data }: Pick<Annotation, "kind" | "data">,
  sceneId: string,
): Beat[] | null {
  if (kind !== PASSAGE_BEATS_KIND || !isJson(data) || !isJson(data.anchors))
    return null;
  if (!Array.isArray(data.beats) || data.beats.length === 0) return null;
  const beats: Beat[] = [];
  for (const value of data.beats) {
    const beat = beatFromLegacy(sceneId, value);
    if (beat === null || beats.some(({ id }) => id === beat.id)) return null;
    beats.push(beat);
  }
  return beats;
}

/**
 * The scene whose beats a document's are. Two scenes share a document only
 * after devices linked it apart: then it is the one that has beats already, or
 * the first by ID, so that every device chooses the same.
 */
export function sceneOfBeats<
  S extends Pick<Scene, "id" | "documentId" | "beats">,
>(story: { readonly scenes: readonly S[] }, documentId: string): S | undefined {
  const linked = story.scenes
    .filter((scene) => scene.documentId === documentId)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  return linked.find(({ beats }) => beats?.length) ?? linked[0];
}

/** The story with one scene's beats these, in this order. */
export function withSceneBeats(
  story: Story,
  sceneId: string,
  beats: readonly Beat[],
): Story {
  return {
    ...story,
    scenes: story.scenes.map((scene) =>
      scene.id === sceneId
        ? withBeats(
            scene,
            beats.map(({ id }) => id),
          )
        : scene,
    ),
    beats: [
      ...story.beats.filter((beat) => beat.sceneId !== sceneId),
      ...beats,
    ],
  };
}

/** The scene that has the beats an annotation held; undefined if none does. */
export const movedTo = (data: JsonValue | undefined): string | undefined =>
  isJson(data) && typeof data.movedTo === "string" ? data.movedTo : undefined;

/** Whether the beats still in an annotation are its linked scene's to show. */
const takes = (
  sceneId: string,
  own: readonly Beat[],
  { data }: Pick<Annotation, "data">,
): boolean => own.length === 0 || movedTo(data) === sceneId;

/** What the scene lists, then the old ones in their order, then the rest. */
export function joinedBeats(
  scene: Pick<Scene, "beats">,
  own: readonly Beat[],
  old: readonly Beat[],
): Beat[] {
  const listed = new Set(scene.beats);
  const ids = new Set(own.map(({ id }) => id));
  return [
    ...own.filter(({ id }) => listed.has(id)),
    ...old.filter(({ id }) => !ids.has(id)),
    ...own.filter(({ id }) => !listed.has(id)),
  ];
}

/**
 * The story with the beats `annotations` still hold among its own, for scenes
 * that have none yet. This is for reading: saving the result without emptying
 * the annotation would leave each beat in two places.
 */
export function mergeLegacyAnnotationBeats(
  story: Story,
  annotations: readonly Annotation[],
): Story {
  let next = story;
  for (const annotation of annotations) {
    const scene = sceneOfBeats(next, annotation.documentId);
    const old = scene && legacyBeats(annotation, scene.id);
    if (!old) continue;
    const own = beatsOfScene(next, scene.id);
    if (!takes(scene.id, own, annotation)) continue;
    next = withSceneBeats(next, scene.id, joinedBeats(scene, own, old));
  }
  return next;
}

/** The story and every beat in it, wherever each is kept, read by `load`. */
export const loadBeats = <E>(
  storage: StorageAdapter,
  load: (storage: StorageAdapter) => ResultAsync<Story, E>,
): ResultAsync<Story, E | StorageError> =>
  // In this order: beats moved in between are then in both, and not in neither.
  storage.annotations
    .list()
    .mapErr((error): E | StorageError => error)
    .andThen((annotations) =>
      load(storage).map((story) =>
        mergeLegacyAnnotationBeats(story, annotations),
      ),
    );

/** What stored story records say of scenes, for `sceneOfBeats`. */
export const linkedScenes = (
  rows: Iterable<{ readonly kind: string; readonly data: JsonValue }>,
) =>
  [...rows].flatMap(({ kind, data }) =>
    kind === "scene" && isJson(data) && typeof data.id === "string"
      ? [
          {
            id: data.id,
            documentId:
              typeof data.documentId === "string" ? data.documentId : "",
            beats: (Array.isArray(data.beats) ? data.beats : []).filter(
              (id) => typeof id === "string",
            ),
          },
        ]
      : [],
  );

/** The beats of a stored story couldn't be read. */
export interface BeatsUnreadable {
  readonly kind: "beats_unreadable";
  readonly reason: string;
}

/**
 * A document's beats in order, wherever they are kept, for an editor of it.
 * `annotation` is the read of the document's, already begun: the three reads
 * are asked for in one go and in this order, so that no write falls between
 * them, and opening a document takes no longer for it. Reads only what it
 * needs of the story, since every open document asks.
 */
export const loadOutline = (
  storage: StorageAdapter,
  documentId: string,
  annotation: ResultAsync<AnnotationRecord | null, StorageError>,
): ResultAsync<Beat[], StorageError | BeatsUnreadable> =>
  ResultAsync.combine([
    annotation,
    storage.storyRecords.listOfKind("scene"),
    storage.storyRecords.listOfKind("beat"),
  ])
    .mapErr((error): StorageError | BeatsUnreadable => error)
    .andThen(([record, rows, stored]) => {
      const scenes = linkedScenes(rows);
      const scene = sceneOfBeats({ scenes }, documentId);
      const old = record ? (legacyBeats(record, scene?.id ?? "") ?? []) : [];
      if (scene === undefined) return ok(old);
      return Result.combine(
        stored
          .filter(({ data }) => isJson(data) && data.sceneId === scene.id)
          .map(({ data }) => parseBeat(data)),
      )
        .map((beats) => {
          const own = beatsOfScene({ scenes, beats }, scene.id);
          return record && takes(scene.id, own, record)
            ? joinedBeats(scene, own, old)
            : own;
        })
        .mapErr(
          (reason): BeatsUnreadable => ({ kind: "beats_unreadable", reason }),
        );
    });

/** The annotation with its beats given to a scene and its anchors as they were. */
export const emptiedOfBeats = (data: JsonValue, sceneId: string): JsonValue =>
  isJson(data) ? { ...data, beats: [], movedTo: sceneId } : data;

/** The beat each block of a document was written for, from its annotation. */
export const blockBeats = (data: JsonValue): Map<string, string> =>
  new Map(
    Object.entries(
      isJson(data) && isJson(data.anchors) ? data.anchors : {},
    ).flatMap(([block, beat]) =>
      typeof beat === "string" ? [[block, beat] as const] : [],
    ),
  );

/** A beat without the scene it is in, as an editor of one document has it. */
export type OutlineBeat = Omit<Beat, "sceneId">;

/** Which beat each paragraph is on, by the paragraph's ID. */
type Anchors = Readonly<Record<string, string | null>>;

/** What an editor did to a document's beats: as it had them, and has now. */
export interface BeatsEdit {
  readonly base: readonly OutlineBeat[];
  readonly outline: readonly OutlineBeat[];
  /** The same of its paragraphs. Without it, those saved replace the stored. */
  readonly anchors?: { readonly base: Anchors; readonly now: Anchors };
}

/** Whether an edit changed a beat or their order, and not only paragraphs. */
export const changesBeats = ({ base, outline }: BeatsEdit): boolean =>
  base !== outline && canonicalJson(base) !== canonicalJson(outline);

/** Two edits of one editor, the second made on what the first left, as one. */
export const joinBeatsEdits = (
  first: BeatsEdit | undefined,
  second: BeatsEdit | undefined,
): BeatsEdit | undefined =>
  first && second
    ? {
        base: first.base,
        outline: second.outline,
        ...(first.anchors && second.anchors
          ? { anchors: { base: first.anchors.base, now: second.anchors.now } }
          : {}),
      }
    : (second ?? first);

/**
 * The stored paragraphs' beats with an editor's edit of them made: only the
 * paragraphs it moved. One moved to a beat that is gone by now (`isGone`)
 * stays where it is.
 */
export function applyAnchorsEdit(
  stored: JsonValue | undefined,
  { base, now }: NonNullable<BeatsEdit["anchors"]>,
  isGone: (beat: string) => boolean,
): Json {
  const next: Record<string, JsonValue> = isJson(stored) ? { ...stored } : {};
  for (const id of new Set([...Object.keys(base), ...Object.keys(now)])) {
    const beat = now[id];
    if (beat === base[id]) continue;
    if (beat === undefined) delete next[id];
    else if (beat === null || !isGone(beat)) next[id] = beat;
  }
  return next;
}

/**
 * `stored` with an edit made to it. Only what the edit changed is changed, so
 * what an editor doesn't show, or something else wrote since it read the
 * beats, stays.
 */
export function applyBeatsEdit(
  sceneId: string,
  stored: readonly Beat[],
  edit: BeatsEdit,
): Beat[] {
  const byId = (beats: readonly OutlineBeat[]) =>
    new Map(
      beats.map((beat) => [beat.id, trimBeat({ ...beat, sceneId })] as const),
    );
  const [was, now] = [byId(edit.base), byId(edit.outline)];
  const beats = new Map(stored.map((beat) => [beat.id, beat]));
  for (const id of was.keys()) if (!now.has(id)) beats.delete(id);
  for (const [id, beat] of now) {
    const before = was.get(id);
    const fields = new Set([
      ...Object.keys(before ?? {}),
      ...Object.keys(beat),
    ]) as Set<keyof Beat>;
    fields.delete("updatedAt");
    const changed = [...fields].filter(
      (field) =>
        canonicalJson(before?.[field] ?? null) !==
        canonicalJson(beat[field] ?? null),
    );
    if (changed.length === 0) continue;
    const held = beats.get(id);
    // One taken away meanwhile comes back whole: it is being worked on.
    if (held === undefined) {
      beats.set(id, beat);
      continue;
    }
    const next = { ...held };
    for (const field of [...changed, "updatedAt"] as const)
      if (beat[field] === undefined) Reflect.deleteProperty(next, field);
      else Reflect.set(next, field, beat[field]);
    beats.set(id, trimBeat(next));
  }
  const order = mergeList(
    [...was.keys()],
    stored.map(({ id }) => id),
    [...now.keys()],
    new Set(beats.keys()),
  );
  return order.flatMap((id) => beats.get(id) ?? []);
}

export interface BeatsMigrated {
  /** The story to save, with these scenes' beats as records. */
  readonly story: Story;
  /** The scenes' annotations, as they are once it is saved. */
  readonly annotations: ReadonlyMap<string, AnnotationRecord>;
  /** The annotations this emptied, for the same batch as the story. */
  readonly moved: ReadonlySet<string>;
}

const loadAnnotation = (
  storage: StorageAdapter,
  id: string,
): ResultAsync<AnnotationRecord | null, StorageError> =>
  storage.annotations
    .load(id)
    .map((record): AnnotationRecord | null => record)
    .orElse((error) =>
      error.kind === "not_found" ? okAsync(null) : errAsync(error),
    );

/**
 * Moves the old beats of these scenes into the story, for a write that
 * changes their beats. The caller saves `story` and every annotation in
 * `moved` in that write's own batch, in the story queue, or saves nothing.
 */
export function ensureSceneBeatsMigrated(
  storage: StorageAdapter,
  story: Story,
  sceneIds: Iterable<string>,
  now: number,
): ResultAsync<BeatsMigrated, StorageError> {
  const documents = new Set(
    [...sceneIds].flatMap(
      (id) => story.scenes.find((scene) => scene.id === id)?.documentId ?? [],
    ),
  );
  return ResultAsync.combine(
    [...documents].map((id) => loadAnnotation(storage, beatsAnnotationId(id))),
  ).map((found) => {
    const annotations = new Map<string, AnnotationRecord>();
    const moved = new Set<string>();
    let next = story;
    for (const record of found) {
      if (record === null) continue;
      const merged = mergeLegacyAnnotationBeats(next, [record]);
      if (merged === next) annotations.set(record.id, record);
      else {
        const scene = sceneOfBeats(next, record.documentId) as Scene;
        annotations.set(record.id, {
          ...record,
          data: emptiedOfBeats(record.data, scene.id),
          updatedAt: now,
        });
        moved.add(record.id);
        next = merged;
      }
    }
    return { story: next, annotations, moved };
  });
}

/** `loadOutline` with the document's annotation as it is stored. */
export const loadDocumentBeats = (
  storage: StorageAdapter,
  documentId: string,
): ResultAsync<Beat[], StorageError | BeatsUnreadable> =>
  loadOutline(
    storage,
    documentId,
    loadAnnotation(storage, beatsAnnotationId(documentId)),
  );

/** The annotation writes that go with a story saved after `migrated`. */
export function annotationWrites(
  migrated: BeatsMigrated,
  saved: Story,
  now: number,
): BatchWrite[] {
  const kept = new Set(
    saved.beats.map(({ sceneId, id }) => JSON.stringify([sceneId, id])),
  );
  return [...migrated.annotations.values()].flatMap((record): BatchWrite[] => {
    const scene = sceneOfBeats(saved, record.documentId);
    // A paragraph leaves a beat that goes in this write.
    const gone = migrated.story.beats.filter(
      ({ sceneId, id }) =>
        sceneId === scene?.id && !kept.has(JSON.stringify([sceneId, id])),
    );
    const data = withoutAnchorsTo(
      record.data,
      new Set(gone.map(({ id }) => id)),
    );
    return data === record.data && !migrated.moved.has(record.id)
      ? []
      : [
          {
            kind: "saveAnnotation",
            record: { ...record, data, updatedAt: now },
          },
        ];
  });
}

function withoutAnchorsTo(
  data: JsonValue,
  gone: ReadonlySet<string>,
): JsonValue {
  if (!isJson(data) || !isJson(data.anchors)) return data;
  const { anchors } = data;
  const isGone = (beat: JsonValue | undefined) =>
    typeof beat === "string" && gone.has(beat);
  if (!Object.values(anchors).some(isGone)) return data;
  return {
    ...data,
    anchors: Object.fromEntries(
      Object.entries(anchors).map(([block, beat]) => [
        block,
        isGone(beat) ? null : beat,
      ]),
    ),
  };
}
