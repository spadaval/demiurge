import {
  activeStory,
  inTrash,
  isActiveStory,
  ownedDocuments,
  parseTrash,
  trashedDocuments,
} from "./trash";
import { validTrashRecord } from "./trash-record";
/**
 * Persists a world's story bible through the storage adapter, one record per
 * item (`StorageAdapter.storyRecords`), and links scenes to the Plate
 * documents that hold their prose.
 *
 * Each record's ID is built from the item's own identity, so the same item
 * keeps the same ID on every device and a sync can merge the bible record by
 * record: `actor/mara`, `cause/storm/wreck`, `position/storm/world`. Parts
 * are URI-encoded, so a `/` inside an ID can't make two items collide.
 * Singletons include `story` (version and premise), `worldMetadata`
 * (optional craft defaults and authored times), `timeline`
 * (its version and world unit), `sceneOrder` (the scene IDs in telling
 * order, since scenes are kept one per record), `eraConfig` (the world's
 * named eras, once it has any; `./eras.ts`) and `wikiSeeded` (present once
 * the starter folders were made; `./wiki.ts`). A `migratedEntry`
 * record per document marks a legacy world entry already made a record, and
 * an `alias` record per record folded into another names the one it went to.
 *
 * Saving writes only the records whose content changed, with the caller's
 * time as `updatedAt`, and deletes the records of items the story no longer
 * has, all in one batch. Loading assembles the records into the story file's
 * shape and checks it with the same checks as a story file (`storyFromJson`),
 * so a stored bible is held to the file's rules.
 *
 * Commands on one adapter run one at a time, so each sees the previous one's
 * result. Other tabs are not coordinated: last write wins.
 */

import {
  err,
  errAsync,
  ok,
  okAsync,
  type Result,
  ResultAsync,
} from "neverthrow";
import { hashRecord } from "../storage/canonical";
import { failure } from "../storage/internal";
import { MAX_KEY_LENGTH } from "../storage/limits";
import { rootStorage } from "../storage/origin";
import { createCommandQueue } from "../storage/queue";
import type {
  AnnotationRecord,
  BatchWrite,
  JsonValue,
  StorageAdapter,
  StorageError,
  StoredAgentRecord,
  StoredDocument,
  StoredStoryRecord,
} from "../storage/types";
import { emptyTimeline } from "../time/timeline";
import { articleDocumentId, articleNotes, linkText } from "./article-text";
import {
  annotationWrites,
  applyAnchorsEdit,
  applyBeatsEdit,
  type BeatsEdit,
  type BeatsMigrated,
  beatsAnnotationId,
  beatToLegacy,
  changesBeats,
  ensureSceneBeatsMigrated,
  legacyBeats,
  movedTo,
  sceneOfBeats,
  withSceneBeats,
} from "./beats-migration";
import {
  type ArticleRef,
  applyStoryCommand,
  applyStoryCommands,
  type StoryChange,
  type StoryCommand,
  withoutRefs,
} from "./commands";
import {
  containerPosition,
  type RemovedContainer,
  restoreContainer,
} from "./containers";
import { CRAFT_FIELDS, TIME_FIELDS } from "./metadata";
import {
  isScratchpadId,
  SCRATCHPAD_ID,
  SCRATCHPAD_PURPOSE,
  validScratchpadOwnerKey,
} from "./scratchpad-id";
import {
  BEAT_KEY,
  beatsOfScene,
  ENTITY_STATE_KEY,
  ETUDE_LINK_KEY,
  newStory,
  normalizedRelationship,
  normalizeStateAttribute,
  type Ref,
  refParts,
  type Scene,
  STORY_VERSION,
  type Story,
  type StoryError,
  storyFromJson,
} from "./story";
import { holdsOnlyStarterRecords } from "./wiki";

export type StoryStoreError = StorageError | StoryError;

/** Every kind of story record, in the order a story lists them. */
export const STORY_RECORD_KINDS = [
  "story",
  "worldMetadata",
  "trash",
  "scratchpad",
  "eraConfig",
  "actor",
  "drive",
  "fact",
  "readerQuestion",
  "scene",
  "beat",
  "rule",
  "sceneOrder",
  "book",
  "chapter",
  "openQuestion",
  "cause",
  "deliberateGap",
  "version",
  "knowledge",
  "object",
  "participant",
  "count",
  "relationship",
  "entityState",
  "etude",
  "etudeLink",
  "membership",
  "entity",
  "folder",
  "wikiSeeded",
  "migratedEntry",
  "alias",
  "timeline",
  "event",
  "position",
  "constraint",
  "placement",
  "frame",
  "correspondence",
  "follow",
  "reveal",
] as const;

export type StoryRecordKind = (typeof STORY_RECORD_KINDS)[number];

/** A story record before storage stamps it with a time. */
export type StoryRecord = {
  id: string;
  kind: StoryRecordKind;
  data: JsonValue;
};

/** `kind/part/...`, each part URI-encoded. */
export function storyRecordId(
  kind: StoryRecordKind,
  ...parts: readonly string[]
): string {
  return [kind, ...parts.map(encodeURIComponent)].join("/");
}

const worldFields = { ...CRAFT_FIELDS, ...TIME_FIELDS };

/** A copy that is plain JSON: absent optional fields are dropped. */
const json = (value: unknown): JsonValue => JSON.parse(JSON.stringify(value));

/** JSON with object keys sorted, so equal values give equal text. */
export function canonical(value: JsonValue): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const keys = Object.keys(value).sort();
  return `{${keys
    .map((key) => {
      const item = value[key];
      return item === undefined
        ? ""
        : `${JSON.stringify(key)}:${canonical(item)}`;
    })
    .filter((part) => part !== "")
    .join(",")}}`;
}

/**
 * The story as records, one per item. Refuses a story with two items that
 * would share a record, such as two actors with one ID, since storing it
 * would keep only one of them.
 */
export function storyToRecords(
  story: Story,
): Result<StoryRecord[], StoryError> {
  if (isActiveStory(story))
    return err({
      kind: "invalid_story",
      message:
        "An active story projection cannot be saved. Load the canonical story before editing.",
    });
  const records: StoryRecord[] = [];
  const add = (kind: StoryRecordKind, parts: string[], data: unknown) => {
    records.push({ id: storyRecordId(kind, ...parts), kind, data: json(data) });
  };
  const each = <T>(
    kind: StoryRecordKind,
    items: readonly T[],
    parts: (item: T) => string[],
  ) => {
    for (const item of items) add(kind, parts(item), item);
  };
  const byId = ({ id }: { id: string }) => [id];
  const { timeline } = story;

  add("story", [], { version: story.version, premise: story.premise });
  // Older writers discard extra fields on "story" during startup. A separate
  // record makes them refuse the edit and leaves the original data intact.
  const world = Object.fromEntries(
    Object.keys(worldFields)
      .filter((key) => Object.hasOwn(story, key))
      .map((key) => [key, Reflect.get(story, key)]),
  );
  if (Object.keys(world).length) add("worldMetadata", [], world);
  // Separate keys let offline devices remove different records independently.
  each("trash", story.trash ?? [], (target) => [target.kind, target.id]);
  if (story.scratchpad) add("scratchpad", [], story.scratchpad);
  // Older builds refuse a kind they don't know, so only a world with eras
  // has this record.
  if (story.eraConfig) add("eraConfig", [], story.eraConfig);
  each("actor", story.actors, byId);
  each("drive", story.drives, byId);
  each("fact", story.facts, byId);
  each("readerQuestion", story.readerQuestions, byId);
  each("scene", story.scenes, byId);
  // As with eras, only a world that has beats changed since, or
  // rules, has these.
  each("beat", story.beats, BEAT_KEY);
  each("rule", story.rules, byId);
  each("book", story.books, byId);
  each("chapter", story.chapters, byId);
  add(
    "sceneOrder",
    [],
    story.scenes.map((scene) => scene.id),
  );
  each("openQuestion", story.openQuestions, byId);
  each("cause", story.causes, ({ cause, effect }) => [cause, effect]);
  each("deliberateGap", story.deliberateGaps, ({ gap, ref }) => [
    gap,
    ...(ref === null ? [] : refParts(ref)),
  ]);
  each("version", story.versions, byId);
  each("knowledge", story.knowledge, byId);
  each("object", story.objects, byId);
  each("participant", story.participants, ({ event, who }) => [
    event,
    ...refParts(who),
  ]);
  each("count", story.counts, byId);
  each("relationship", story.relationships.map(normalizedRelationship), byId);
  each(
    "entityState",
    story.entityStates.map((state) => ({
      ...state,
      attribute: normalizeStateAttribute(state.attribute),
    })),
    ENTITY_STATE_KEY,
  );
  each("etude", story.etudes, byId);
  each("etudeLink", story.etudeLinks, ETUDE_LINK_KEY);
  each("membership", story.memberships, byId);
  each("entity", story.entities, byId);
  each("folder", story.folders, byId);
  // Every device that seeds writes this same record, so their seeds merge.
  if (story.wikiSeeded) add("wikiSeeded", [], true);
  each("migratedEntry", story.migratedEntries, (documentId) => [documentId]);
  each("alias", story.aliases, ({ kind, from }) => [kind, from]);
  add("timeline", [], {
    version: timeline.version,
    worldUnit: timeline.worldUnit,
  });
  each("event", timeline.events, byId);
  each("position", timeline.positions, ({ event, frame }) => [event, frame]);
  each("constraint", timeline.constraints, byId);
  each("placement", timeline.placements, ({ scene }) => [scene]);
  each("frame", timeline.frames, byId);
  each("correspondence", timeline.correspondences, byId);
  each("follow", timeline.follows, ({ entity }) => [entity]);
  each("reveal", timeline.reveals, byId);

  const seen = new Set<string>();
  for (const { id } of records) {
    if (seen.has(id)) {
      return err({
        kind: "invalid_story",
        message: `two items would be stored as ${id}`,
      });
    }
    seen.add(id);
  }
  return storyFromJson(json(story)).map(() => records);
}

const KIND_SET: ReadonlySet<string> = new Set(STORY_RECORD_KINDS);
const isKind = (kind: string): kind is StoryRecordKind => KIND_SET.has(kind);

const isRecord = (value: JsonValue): value is { [key: string]: JsonValue } =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Assembles stored records into a story and checks it as a story file is
 * checked. No records at all is an empty story. A missing `story` or
 * `timeline` record reads as an empty premise or a new timeline's unit, and
 * the scene order lists any scene it doesn't name last, by ID, so a bible
 * whose records arrived apart (from a sync, say) still loads.
 */
export function storyFromRecords(
  records: readonly Pick<StoredStoryRecord, "id" | "kind" | "data">[],
): Result<Story, StoryError> {
  if (records.length === 0) return ok(newStory(""));
  const invalid = (message: string) =>
    err<never, StoryError>({ kind: "invalid_story", message });
  const lists = new Map<StoryRecordKind, JsonValue[]>(
    STORY_RECORD_KINDS.map((kind) => [kind, []]),
  );
  for (const record of records) {
    if (!isKind(record.kind)) {
      return invalid(
        `record ${record.id} has unsupported kind ${record.kind}. Reload this tab to update the app. Keep an old-format backup before opening an older world in the updated app.`,
      );
    }
    if (!validTrashRecord(record))
      return invalid("Trash records must match their typed identity.");
    if (!validScratchpadOwnerKey(record.id, record.kind))
      return invalid("The Scratchpad owner must use its reserved record key.");
    lists.get(record.kind)?.push(record.data);
  }
  const all = (kind: StoryRecordKind) => lists.get(kind) ?? [];
  const single = (
    kind: StoryRecordKind,
  ): Result<JsonValue | null, StoryError> => {
    const found = all(kind);
    if (found.length > 1)
      return invalid(`there are ${found.length} ${kind} records`);
    return ok(found[0] ?? null);
  };

  const [scratchpad, duplicatePad] = all("scratchpad");
  if (duplicatePad !== undefined)
    return invalid("duplicate scratchpad records");
  const [eraConfig, duplicateEras] = all("eraConfig");
  if (duplicateEras !== undefined)
    return invalid("duplicate eraConfig records");
  const [world, duplicate] = all("worldMetadata");
  if (duplicate !== undefined)
    return invalid("duplicate worldMetadata records");
  if (
    world !== undefined &&
    (!isRecord(world) ||
      Object.keys(world).some((key) => !Object.hasOwn(worldFields, key)))
  )
    return invalid(
      "record worldMetadata must contain only world metadata fields",
    );
  return single("story").andThen((meta) =>
    single("timeline").andThen((timelineMeta) =>
      single("sceneOrder").andThen((order) => {
        const seeded = all("wikiSeeded").length > 0;
        if (meta !== null && !isRecord(meta)) {
          return invalid("record story must be an object");
        }
        if (timelineMeta !== null && !isRecord(timelineMeta)) {
          return invalid("record timeline must be an object");
        }
        if (
          order !== null &&
          !(Array.isArray(order) && order.every((id) => typeof id === "string"))
        ) {
          return invalid("record sceneOrder must be a list of scene IDs");
        }
        if (
          meta?.version === 1 &&
          (all("book").length || all("chapter").length)
        )
          return invalid(
            "Story v1 has v2 container records. Reload to finish syncing before editing; no data was rewritten.",
          );
        const scenes = inTellingOrder(all("scene"), order ?? []);
        // Record sync can deliver a v2 child before its parents and marker.
        // An explicit version still wins so mixed formats fail validation.
        const version =
          meta?.version ??
          (all("book").length ||
          all("chapter").length ||
          scenes.some((s) => isRecord(s) && ("bookId" in s || "chapterId" in s))
            ? STORY_VERSION
            : 1);
        return storyFromJson({
          version,
          premise: meta?.premise ?? "",
          ...world,
          ...(scratchpad === undefined ? {} : { scratchpad }),
          ...(eraConfig === undefined ? {} : { eraConfig }),
          ...(all("trash").length ? { trash: all("trash") } : {}),
          actors: all("actor"),
          drives: all("drive"),
          facts: all("fact"),
          readerQuestions: all("readerQuestion"),
          scenes,
          beats: all("beat"),
          ...(all("rule").length ? { rules: all("rule") } : {}),
          ...(version === 1
            ? {}
            : { books: all("book"), chapters: all("chapter") }),
          openQuestions: all("openQuestion"),
          causes: all("cause"),
          deliberateGaps: all("deliberateGap"),
          versions: all("version"),
          knowledge: all("knowledge"),
          objects: all("object"),
          participants: all("participant"),
          counts: all("count"),
          relationships: all("relationship"),
          entityStates: all("entityState"),
          etudes: all("etude"),
          etudeLinks: all("etudeLink"),
          memberships: all("membership"),
          entities: all("entity"),
          folders: all("folder"),
          wikiSeeded: seeded,
          migratedEntries: all("migratedEntry"),
          aliases: all("alias"),
          timeline: {
            version: timelineMeta?.version ?? emptyTimeline.version,
            worldUnit: timelineMeta?.worldUnit ?? emptyTimeline.worldUnit,
            events: all("event"),
            positions: all("position"),
            constraints: all("constraint"),
            placements: all("placement"),
            frames: all("frame"),
            correspondences: all("correspondence"),
            follows: all("follow"),
            reveals: all("reveal"),
          },
        });
      }),
    ),
  );
}

/**
 * Scenes in the order `order` names them; a name with no scene, or a repeat,
 * is skipped, and scenes it doesn't name follow, by ID.
 */
function inTellingOrder(
  scenes: readonly JsonValue[],
  order: readonly JsonValue[],
): JsonValue[] {
  const idOf = (scene: JsonValue) =>
    isRecord(scene) && typeof scene.id === "string" ? scene.id : undefined;
  const byId = new Map<string, JsonValue>();
  const rest: JsonValue[] = [];
  for (const scene of scenes) {
    const id = idOf(scene);
    // A scene without a string ID is left for the checks to name.
    if (id === undefined || byId.has(id)) rest.push(scene);
    else byId.set(id, scene);
  }
  const ordered: JsonValue[] = [];
  for (const id of order) {
    if (typeof id !== "string") continue;
    const scene = byId.get(id);
    if (scene === undefined) continue;
    ordered.push(scene);
    byId.delete(id);
  }
  const unnamed = [...byId.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, scene]) => scene);
  return [...ordered, ...unnamed, ...rest];
}

/** What a save wrote: the IDs of the records it saved and deleted. */
/**
 * A record a save changed, as storage held it before (null: it is new) and
 * holds it after (null: it was deleted).
 */
export type StoryRecordChange = {
  readonly id: string;
  readonly kind: string;
  readonly before: JsonValue | null;
  readonly after: JsonValue | null;
};

export interface StorySaved {
  readonly saved: readonly string[];
  readonly deleted: readonly string[];
  /** Each record written or deleted, in the order of the writes. */
  readonly changes: readonly StoryRecordChange[];
}

/**
 * The writes that turn `stored` into `next`: a save for each record that is
 * new or whose content changed, stamped `now`, and a delete for each record
 * `next` doesn't have.
 */
export async function storyWrites(
  stored: readonly StoredStoryRecord[],
  next: readonly StoryRecord[],
  now: number,
): Promise<BatchWrite[]> {
  const before = new Map(stored.map((record) => [record.id, record]));
  const writes: (BatchWrite | Promise<BatchWrite>)[] = [];
  for (const record of next) {
    const old = before.get(record.id);
    before.delete(record.id);
    if (
      old !== undefined &&
      old.kind === record.kind &&
      canonical(old.data) === canonical(record.data)
    ) {
      continue;
    }
    // Identity markers use the existing inert agent envelope. Starter records
    // need none until deletion; legacy records retain absence across edits.
    if (old === undefined && !holdsOnlyStarterRecords([record]))
      writes.push(identityWrite(record.id, now));
    writes.push({
      kind: "saveStoryRecord",
      record: {
        ...record,
        updatedAt: now,
      },
    });
  }
  for (const id of before.keys()) {
    writes.push(identityWrite(id, now), { kind: "deleteStoryRecord", id });
  }
  return Promise.all(writes);
}

const identitySession = "story-identities";
// Story IDs already escape each component. Escaping the whole key again
// can push a valid ID past the sync limit and block every other change.
// The literal slash in long/ cannot occur in an encoded short key.
async function storyIdentityId(recordId: string) {
  const key = `${identitySession}/${encodeURIComponent(recordId)}`;
  return key.length <= MAX_KEY_LENGTH
    ? key
    : `${identitySession}/long/${await hashRecord(recordId)}`;
}
async function identityWrite(
  recordId: string,
  now: number,
): Promise<BatchWrite> {
  return {
    kind: "saveAgentRecord",
    record: {
      id: await storyIdentityId(recordId),
      sessionId: identitySession,
      kind: "story-identity",
      data: { recordId, token: crypto.randomUUID() },
      updatedAt: now,
    },
  };
}

/** Absent markers are legacy identities, never authoring timestamps. */
export function loadStoryIdentities(storage: StorageAdapter) {
  return storage.agentRecords
    .listForSession(identitySession)
    .andThen((records) => {
      const identities: Record<string, string | null> = {};
      const checks: { recordId: string; key: string }[] = [];
      const invalid = {
        kind: "invalid_story" as const,
        message: "Invalid story identity marker.",
      };
      for (const r of records) {
        // Session IDs are caller supplied; another inert kind is not a marker.
        if (r.kind !== "story-identity") continue;
        if (
          !isRecord(r.data) ||
          typeof r.data.recordId !== "string" ||
          typeof r.data.token !== "string" ||
          !r.data.token
        )
          return err(invalid);
        checks.push({ recordId: r.data.recordId, key: r.id });
        identities[r.data.recordId] = r.data.token;
      }
      return ResultAsync.fromPromise(
        Promise.all(
          checks.map(
            async ({ recordId, key }) =>
              (await storyIdentityId(recordId)) === key,
          ),
        ),
        onThrow,
      ).andThen((matches) =>
        matches.every(Boolean) ? ok(identities) : err(invalid),
      );
    });
}

const serialised = createCommandQueue();

const onThrow = (cause: unknown) =>
  failure({ operation: "save", collection: "storyRecords" }, cause);

function loadNow(storage: StorageAdapter) {
  return storage.storyRecords
    .list()
    .andThen((records) => storyFromRecords(records));
}

type BeatsListener = (documentIds: readonly string[]) => void;
const beatsListeners = new WeakMap<StorageAdapter, BeatsListener>();
/**
 * Told, after each story edit on this adapter that changed the beats of a
 * document's scene, or which scene it is, so that an open editor shows them.
 * An editor's own save isn't told of, nor what is written under held editors.
 */
export function watchBeats(storage: StorageAdapter, listener: BeatsListener) {
  beatsListeners.set(rootStorage(storage), listener);
}

function tellBeats(
  storage: StorageAdapter,
  story: Story,
  changes: readonly StoryRecordChange[],
) {
  const listener = beatsListeners.get(rootStorage(storage));
  if (!listener) return;
  const documents = new Set<string>();
  const field = (data: JsonValue | null, name: string) =>
    data !== null && isRecord(data) ? data[name] : undefined;
  for (const { kind, before, after } of changes) {
    if (kind === "beat") {
      const id = field(after ?? before, "sceneId");
      const scene = story.scenes.find((scene) => scene.id === id);
      if (scene?.documentId) documents.add(scene.documentId);
    } else if (kind === "scene") {
      const said = ["beats", "documentId"].map((name) =>
        [before, after].map((data) => json(field(data, name) ?? null)),
      );
      if (
        said.every(
          ([was, is]) => canonical(was ?? null) === canonical(is ?? null),
        )
      )
        continue;
      for (const id of said[1] ?? [])
        if (typeof id === "string") documents.add(id);
    }
  }
  if (documents.size > 0) listener([...documents]);
}

/** `writeStory`, and tells whoever shows beats of those it changed. */
const saveNow = (...args: Parameters<typeof writeStory>) =>
  writeStory(...args).map((saved) => {
    tellBeats(args[0], args[1], saved.changes);
    return saved;
  });

/** Saves `story`, with `alongside` written first in the same batch. */
function writeStory(
  storage: StorageAdapter,
  story: Story,
  now: number,
  alongside: readonly BatchWrite[] = [],
  prepareLog?: (
    changes: readonly StoryRecordChange[],
  ) => ResultAsync<readonly StoredAgentRecord[], StoryStoreError>,
  beforeCommit?: () => Result<void, StoryStoreError>,
) {
  if (
    alongside.some(
      (w) =>
        w.kind === "saveDocument" &&
        w.record.purpose !== undefined &&
        !isScratchpadId(w.record.id),
    )
  ) {
    return errAsync<StorySaved, StoryStoreError>({
      kind: "invalid_story",
      message: "Scratchpad prose cannot become scene or article text.",
    });
  }
  return storyToRecords(story)
    .asyncAndThen((next) =>
      storage.storyRecords
        .list()
        .andThen((stored) =>
          storyFromRecords(stored).asyncAndThen(() =>
            ResultAsync.fromPromise(
              storyWrites(stored, next, now),
              onThrow,
            ).map((writes) => ({ stored, writes })),
          ),
        ),
    )
    .andThen(({ stored, writes }) => {
      const saved = writes.flatMap((write) =>
        write.kind === "saveStoryRecord" ? [write.record.id] : [],
      );
      const deleted = writes.flatMap((write) =>
        write.kind === "deleteStoryRecord" ? [write.id] : [],
      );
      const old = new Map(stored.map((record) => [record.id, record]));
      const changes = writes.flatMap((write): StoryRecordChange[] => {
        if (write.kind === "saveStoryRecord") {
          const { id, kind, data } = write.record;
          return [{ id, kind, before: old.get(id)?.data ?? null, after: data }];
        }
        if (write.kind === "deleteStoryRecord") {
          const was = old.get(write.id);
          return [
            {
              id: write.id,
              kind: was?.kind ?? "",
              before: was?.data ?? null,
              after: null,
            },
          ];
        }
        return [];
      });
      const done: StorySaved = { saved, deleted, changes };
      const commit = (log: readonly StoredAgentRecord[]) => {
        const permitted = beforeCommit?.();
        if (permitted?.isErr())
          return errAsync<StorySaved, StoryStoreError>(permitted.error);
        const all: BatchWrite[] = [...alongside, ...writes];
        for (const record of log) all.push({ kind: "saveAgentRecord", record });
        return all.length === 0
          ? okAsync(done)
          : storage.batch(all).map(() => done);
      };
      return prepareLog ? prepareLog(changes).andThen(commit) : commit([]);
    });
}

/**
 * `loadStory` for an `inStoryQueue` attempt, on the adapter it was given:
 * `loadStory` there would wait for the attempt it is in, forever.
 */
export const loadStoryInQueue = (storage: StorageAdapter) => loadNow(storage);

/** The world's story bible. An empty store holds an empty story. */
export function loadStory(storage: StorageAdapter) {
  return serialised(storage, () => loadNow(storage), onThrow);
}

/**
 * Stores `story` as the world's bible, replacing what was stored: records it
 * doesn't have are deleted. Only records that changed are written, stamped
 * `now`; saving an unchanged story writes nothing.
 */
export function saveStory(
  storage: StorageAdapter,
  story: Story,
  now: number = Date.now(),
) {
  return serialised(storage, () => saveNow(storage, story, now), onThrow);
}

/**
 * Gives the stored bible to `change` and saves the story it resolves with,
 * as one step against other commands on this adapter, so nothing written
 * between the read and the save is lost. `change` may read other
 * collections; only the bible is written.
 */
export function updateStory<E>(
  storage: StorageAdapter,
  change: (story: Story) => ResultAsync<Story, E>,
  now: number = Date.now(),
) {
  return serialised(
    storage,
    () =>
      loadNow(storage)
        .andThen((story) => change(story))
        .andThen((next) => saveNow(storage, next, now)),
    onThrow,
  );
}

/** Prepare companion records and a canonical story under the existing writer
 * queue. Use the callback's adapter for reads; never queue story work there.
 * A connected adapter repeats preparation after one storage failure, with the
 * same queue held. Revalidate reviewed content and reconcile any saved outcome:
 * failure can mean the commit succeeded but its acknowledgement was lost.
 * Reserve effect identities before entering, never during preparation.
 * `beforeCommit` checks live editor/lifetime state after asynchronous write
 * preparation on every attempt. Both story and companions commit together. */
export function transactStory<T, E extends { readonly kind: string }>(
  storage: StorageAdapter,
  prepare: (
    story: Story,
    storage: StorageAdapter,
  ) => ResultAsync<
    {
      story: Story;
      alongside: readonly BatchWrite[];
      value: T;
    },
    E
  >,
  now: number = Date.now(),
  beforeCommit?: () => Result<void, StoryStoreError>,
) {
  const attempt = (current: StorageAdapter) =>
    loadNow(current).andThen((before) => {
      const baseline = canonical(json(before));
      return prepare(before, current).andThen(({ story, alongside, value }) => {
        const permitted = beforeCommit?.();
        if (permitted?.isErr()) return errAsync(permitted.error);
        return (
          canonical(json(story)) === baseline
            ? alongside.length
              ? current.batch(alongside)
              : okAsync([])
            : saveNow(current, story, now, alongside, undefined, beforeCommit)
        ).map(() => value);
      });
    });
  return serialised(
    storage,
    () =>
      storage.guardedWrite ? storage.guardedWrite(attempt) : attempt(storage),
    onThrow,
  );
}

/**
 * Runs `attempt` as one step against every story command and document save on
 * this adapter, for a write that isn't a story edit alone (`undo/undo.ts`).
 * `transactStory`'s rules hold: read through the adapter given, never queue
 * story work inside, and expect to run twice when a commit's answer was lost.
 */
export function inStoryQueue<T, E extends { readonly kind: string }>(
  storage: StorageAdapter,
  attempt: (current: StorageAdapter) => ResultAsync<T, E | StorageError>,
): ResultAsync<T, E | StorageError> {
  return serialised(
    storage,
    () =>
      storage.guardedWrite ? storage.guardedWrite(attempt) : attempt(storage),
    onThrow,
  );
}

/**
 * A command's change, with the bible as it was before it and the records the
 * save changed.
 */
export type StoryExecuted = StoryChange & {
  before: Story;
  changes: readonly StoryRecordChange[];
};

/** App integrations flush pending/open editors before removal, then close after commit. */
export type PreparedRemoval = {
  afterCommit(): Promise<void>;
  rollback(): Promise<void>;
};
type TrashGuard = (
  command: StoryCommand,
) => ResultAsync<PreparedRemoval, StoryStoreError>;
const trashGuards = new WeakMap<StorageAdapter, TrashGuard>();
export function registerTrashGuard(storage: StorageAdapter, guard: TrashGuard) {
  trashGuards.set(rootStorage(storage), guard);
}

/** What closes the editors of what `command` removes, if it can have any. */
const removalGuard = (storage: StorageAdapter, command: StoryCommand) =>
  command.type === "removeScene" ||
  command.type === "removeActor" ||
  command.type === "removeObject" ||
  command.type === "removeEntity" ||
  command.type === "removeDocument"
    ? trashGuards.get(rootStorage(storage))
    : undefined;

/** Prepare the agent's exact answer under the writer queue, before the
 * combined save. Only read documents here, never queue a second command. */
type CommandLog = (
  edit: StoryExecuted,
) => ResultAsync<readonly StoredAgentRecord[], StoryStoreError>;

/**
 * Applies `command` to the stored bible and saves the result, as one step
 * against other commands on this adapter. The result holds the bible from
 * before, so what the command did can be reported (`./edit-report.ts`).
 */
export const executeStoryCommand = (
  storage: StorageAdapter,
  command: StoryCommand,
  now: number = Date.now(),
  log?: CommandLog,
) => executeStoryCommands(storage, [command], now, log);

/**
 * The same, when `refusal` finds nothing against it in the bible as it is
 * just before the save. No other command can come between the two.
 */
export const executeStoryCommandIf = (
  storage: StorageAdapter,
  command: StoryCommand,
  refusal: (before: Story) => string | null,
) =>
  executeStoryCommand(storage, command, Date.now(), ({ before }) => {
    const message = refusal(before);
    return message === null
      ? okAsync([])
      : errAsync({
          kind: "invalid_command" as const,
          command: command.type,
          message,
        });
  });

function validateLooseCommand(
  storage: StorageAdapter,
  story: Story,
  command: StoryCommand,
): ResultAsync<void, StoryStoreError> {
  if (command.type === "removeDocument" || command.type === "restoreDocument") {
    return storage.worldEntries.list().andThen((entries) =>
      storage.documents.load(command.id).andThen((doc) => {
        if (
          ownedDocuments(story).has(command.id) ||
          entries.some((e) => e.documentId === command.id) ||
          isScratchpadId(command.id) ||
          doc.purpose !== undefined
        )
          return errAsync<void, StoryStoreError>({
            kind: "invalid_command",
            command: command.type,
            message:
              "Only loose documents can be removed or restored directly. Use the scene or article owner.",
          });
        return okAsync(undefined);
      }),
    );
  }
  return okAsync(undefined);
}

/** Inside a book or chapter, at its end, or directly after another scene. */
export type SceneDestination = {
  kind: "book" | "chapter" | "after";
  id: string;
};

/** What a new scene starts with besides its name and its place. */
export interface ScenePlan {
  readonly summary?: string;
  /** Who is in it. */
  readonly actors?: readonly string[];
  /** What earlier scenes set up and this one uses. */
  readonly paysOff?: readonly Ref[];
}

/**
 * Adds a scene at the end of the telling order whose prose is `document`, a
 * new document: the scene takes the document's ID and title, and continues
 * the last scene's book and chapter. An explicit destination instead appends
 * within that current book or chapter, including its empty boundary, or puts
 * the scene directly after another, in its book and chapter. A book
 * destination creates a direct child. The document and the scene's records are
 * written in one batch, so either both are stored or neither is.
 */
export function addSceneWithDocument(
  storage: StorageAdapter,
  document: StoredDocument,
  now: number = Date.now(),
  destination?: SceneDestination,
  plan: ScenePlan = {},
) {
  return serialised(
    storage,
    () =>
      loadNow(storage).andThen((story) => {
        const id = document.id;
        if (trashedDocuments(story).has(id))
          return errAsync<StoryExecuted, StoryStoreError>({
            kind: "invalid_story",
            message: "This prose belongs to Trash. Restore its owner first.",
          });
        const last = story.scenes.at(-1);
        let bookId = last?.bookId ?? null;
        let chapterId = last?.chapterId ?? null;
        let index = activeStory(story).scenes.length;
        if (destination?.kind === "after") {
          const scenes = activeStory(story).scenes;
          const at = scenes.findIndex((s) => s.id === destination.id);
          const before = scenes[at];
          if (!before)
            return errAsync<StoryExecuted, StoryStoreError>({
              kind: "invalid_command",
              command: "addScene",
              message: "The scene to add this after is unavailable.",
            });
          bookId = before.bookId ?? null;
          chapterId = before.chapterId ?? null;
          index = at + 1;
        } else if (destination) {
          const container = (
            destination.kind === "book" ? story.books : story.chapters
          ).find((c) => c.id === destination.id);
          if (!container)
            return errAsync<StoryExecuted, StoryStoreError>({
              kind: "invalid_command",
              command: "addScene",
              message: `The chosen ${destination.kind} is unavailable.`,
            });
          const chapter =
            destination.kind === "chapter"
              ? story.chapters.find((c) => c.id === container.id)
              : undefined;
          bookId =
            destination.kind === "book"
              ? container.id
              : (chapter?.bookId ?? null);
          chapterId = chapter?.id ?? null;
          const key = destination.kind === "book" ? "bookId" : "chapterId";
          const end = story.scenes.reduce(
            (end, scene, i) => (scene[key] === container.id ? i + 1 : end),
            -1,
          );
          const boundary =
            end === -1
              ? containerPosition(story, container, destination.kind)
              : end;
          const visible = new Set(activeStory(story).scenes.map((s) => s.id));
          index = story.scenes
            .slice(0, boundary)
            .filter((s) => visible.has(s.id)).length;
        }
        const commands: StoryCommand[] = [
          {
            type: "addScene",
            id,
            title: document.title,
            summary: plan.summary ?? "",
          },
          { type: "setSceneDocument", id, documentId: id },
          ...(!destination && bookId === null && chapterId === null
            ? []
            : [
                {
                  type: "moveScene" as const,
                  id,
                  index,
                  bookId,
                  chapterId,
                },
              ]),
          ...(plan.actors?.length
            ? [
                {
                  type: "setSceneActors" as const,
                  id,
                  actors: [...plan.actors],
                },
              ]
            : []),
          ...(plan.paysOff?.length
            ? [
                {
                  type: "setSceneLinks" as const,
                  id,
                  how: "paysOff" as const,
                  refs: [...plan.paysOff],
                },
              ]
            : []),
        ];
        const change = applyStoryCommands(story, commands, now);
        if (change.isErr()) {
          return errAsync<StoryExecuted, StoryStoreError>(change.error);
        }
        const { value } = change;
        return saveNow(storage, value.story, now, [
          { kind: "saveDocument", record: document },
        ]).map(
          ({ changes }): StoryExecuted => ({
            ...value,
            before: story,
            changes,
          }),
        );
      }),
    onThrow,
  );
}

/**
 * Undoes `removeBook` or `removeChapter`: the record comes back as it was,
 * with what it held that hasn't been filed elsewhere. `whole` is false when
 * its scenes have since moved apart, so it came back empty.
 */
export function restoreRemovedContainer(
  storage: StorageAdapter,
  removed: RemovedContainer,
  now: number = Date.now(),
) {
  return transactStory<{ whole: boolean }, StoryStoreError>(
    storage,
    (story) =>
      restoreContainer(story, removed).match(
        ({ story, whole }) =>
          okAsync({ story, alongside: [], value: { whole } }),
        (message) =>
          errAsync<never, StoryStoreError>({
            kind: "invalid_command",
            command: removed.kind === "book" ? "addBook" : "addChapter",
            message,
          }),
      ),
    now,
  );
}

/** Start prose on an existing scene. Reopens its owner instead of replacing it.
 * The link and initial document commit together under the story writer queue. */
export function startSceneDocument(
  storage: StorageAdapter,
  sceneId: string,
  document: StoredDocument,
) {
  return serialised(
    storage,
    () =>
      loadNow(storage).andThen((story) => {
        const scene = story.scenes.find((s) => s.id === sceneId);
        if (!scene || inTrash(story, { kind: "scene", id: sceneId }))
          return errAsync<string, StoryStoreError>({
            kind: "invalid_command",
            command: "setSceneDocument",
            message: `scene ${sceneId} does not exist`,
          });
        if (isScratchpadId(scene.documentId))
          return errAsync<string, StoryStoreError>({
            kind: "invalid_story",
            message:
              "Scene links the reserved Scratchpad. Unlink it before writing prose.",
          });
        if (scene.documentId !== undefined) return okAsync(scene.documentId);
        return storage.documents.list().andThen((documents) => {
          if (documents.some((d) => d.id === document.id))
            return errAsync<string, StoryStoreError>({
              kind: "invalid_command",
              command: "setSceneDocument",
              message: "The new document ID is already in use.",
            });
          const change = applyStoryCommand(
            story,
            {
              type: "setSceneDocument",
              id: sceneId,
              documentId: document.id,
            },
            document.updatedAt,
          );
          if (change.isErr())
            return errAsync<string, StoryStoreError>(change.error);
          return saveNow(storage, change.value.story, document.updatedAt, [
            {
              kind: "saveDocument",
              record: { ...document, title: scene.title },
            },
          ]).map(() => document.id);
        });
      }),
    onThrow,
  );
}

/** Applies the commands in order as one atomic edit, with the log's records. */
export const executeStoryCommands = (
  storage: StorageAdapter,
  commands: readonly StoryCommand[],
  now: number = Date.now(),
  log?: CommandLog,
) =>
  executeStoryPlan(storage, {
    removals: commands,
    plan: () => ok(commands),
    now,
    log,
  });

/**
 * Plans an edit on the bible as it is and saves it, as one step against
 * other commands on this adapter. `removals` are what the plan may take
 * away, since the editors of those close before the bible is read.
 */
export function executeStoryPlan<E extends { readonly kind: string } = never>(
  storage: StorageAdapter,
  {
    removals,
    plan,
    beatsOf = [],
    alongside,
    now,
    log,
  }: {
    removals: readonly StoryCommand[];
    /**
     * Scenes whose beats the plan needs to see. Those an older build wrote
     * are in the story it is given, and move only if a command names one.
     */
    beatsOf?: readonly string[];
    plan: (story: Story) => Result<readonly StoryCommand[], E>;
    /** What else goes in the same batch, given the bible before the edit. */
    alongside?: (story: Story) => readonly BatchWrite[];
    now: number;
    log?: CommandLog | undefined;
  },
): ResultAsync<StoryExecuted, E | StoryStoreError> {
  type Failure = E | StoryStoreError;
  const migrate = (story: Story, scenes: readonly string[]) =>
    ensureSceneBeatsMigrated(storage, story, scenes, now).mapErr(
      (error): Failure => error,
    );
  const planned = (story: Story) =>
    plan(story).mapErr((error): Failure => error);
  const apply = (
    moved: BeatsMigrated,
    commands: readonly StoryCommand[],
  ): ResultAsync<StoryExecuted, Failure> => {
    const { story } = moved;
    return validateLoose(storage, story, commands).andThen(() => {
      const change = applyStoryCommands(story, commands, now);
      if (change.isErr()) return errAsync<StoryExecuted, Failure>(change.error);
      const executed = (
        changes: readonly StoryRecordChange[],
      ): StoryExecuted => ({ ...change.value, before: story, changes });
      const beside = alongside?.(story) ?? [];
      // A script gives the annotation as its own copy of this left it.
      const given = new Set(
        beside.flatMap((write) =>
          write.kind === "saveAnnotation" ? [write.record.id] : [],
        ),
      );
      return saveNow(
        storage,
        change.value.story,
        now,
        [
          ...annotationWrites(moved, change.value.story, now).filter(
            (write) =>
              write.kind !== "saveAnnotation" || !given.has(write.record.id),
          ),
          ...beside,
        ],
        log ? (changes) => log(executed(changes)) : undefined,
      )
        .map(({ changes }) => executed(changes))
        .mapErr((error): Failure => error);
    });
  };
  const save = (story: Story): ResultAsync<StoryExecuted, Failure> =>
    migrate(story, beatsOf).andThen((seen) =>
      planned(seen.story).asyncAndThen((commands) => {
        const scenes = scenesOfBeats(commands);
        if (scenes.every((id) => beatsOf.includes(id)))
          return migrate(story, scenes).andThen((moved) =>
            apply(moved, commands),
          );
        // Planned again with these scenes' beats all in the story.
        return migrate(story, [...beatsOf, ...scenes]).andThen((moved) =>
          moved.story === seen.story
            ? apply(moved, commands)
            : planned(moved.story).asyncAndThen((again) => apply(moved, again)),
        );
      }),
    );
  return withRemovals<StoryExecuted, E>(storage, removals, () =>
    serialised(
      storage,
      () =>
        loadNow(storage)
          .mapErr((error): Failure => error)
          .andThen((story) => save(story)),
      onThrow,
    ),
  );
}

/** The scenes whose beats `value`, a command or its parts, changes or names. */
export function scenesOfBeats(value: unknown): string[] {
  const scenes = new Set<string>();
  const visit = (each: unknown) => {
    if (typeof each !== "object" || each === null) return;
    const { type, kind, sceneId }: { [key: string]: unknown } = { ...each };
    if (
      typeof sceneId === "string" &&
      (kind === "beat" || (typeof type === "string" && BEAT_COMMANDS.has(type)))
    )
      scenes.add(sceneId);
    for (const part of Object.values(each)) visit(part);
  };
  visit(value);
  return [...scenes];
}

const BEAT_COMMANDS: ReadonlySet<string> = new Set([
  "addBeat",
  "setBeat",
  "setBeatLinks",
  "setBeatEvents",
  "setBeatPressures",
  "moveBeat",
  "removeBeat",
] satisfies StoryCommand["type"][]);

/**
 * Closes the editors of what `removals` take away, runs `work`, and lets go of
 * them as it went. Closing one saves every open editor first, so nothing may
 * hold an editor by now: a write under held ones (`Workspace.writeOutside`)
 * goes inside `work`.
 */
export function withRemovals<T, E extends { readonly kind: string } = never>(
  storage: StorageAdapter,
  removals: readonly StoryCommand[],
  work: () => ResultAsync<T, E | StoryStoreError>,
): ResultAsync<T, E | StoryStoreError> {
  type Failure = E | StoryStoreError;
  const closers: PreparedRemoval[] = [];
  let preparing: ResultAsync<void, StoryStoreError> = okAsync(undefined);
  // One with no editor to close waits for nothing here, so edits are saved in
  // the order they were made, whether or not they name what they remove.
  for (const command of removals) {
    const prepare = removalGuard(storage, command);
    if (!prepare) continue;
    preparing = preparing.andThen(() =>
      prepare(command).map((next) => {
        closers.push(next);
        return undefined;
      }),
    );
  }
  return preparing
    .mapErr((error): Failure => error)
    .andThen(work)
    .orElse((error) =>
      ResultAsync.fromSafePromise(
        (async () => {
          for (const close of [...closers].reverse()) await close.rollback();
        })(),
      ).andThen(() => errAsync<T, Failure>(error)),
    )
    .andThen((result) =>
      ResultAsync.fromSafePromise(
        (async () => {
          for (const close of closers) await close.afterCommit();
        })(),
      ).map(() => result),
    );
}

/** Checks the commands on loose documents, each on the story it will meet. */
function validateLoose(
  storage: StorageAdapter,
  story: Story,
  commands: readonly StoryCommand[],
): ResultAsync<unknown, StoryStoreError> {
  const loose = ({ type }: StoryCommand) =>
    type === "removeDocument" || type === "restoreDocument";
  let validated: ResultAsync<Story, StoryStoreError> = okAsync(story);
  if (!commands.some(loose)) return validated;
  for (const command of commands)
    validated = validated.andThen((current) =>
      validateLooseCommand(storage, current, command).andThen(() =>
        applyStoryCommand(current, command).map((change) => change.story),
      ),
    );
  return validated;
}

/**
 * Gives the World Wiki article `ref` (an actor, object or entity) its prose:
 * stores `document`, a new document, and links it with `setArticleDocument`,
 * in one batch, so either both are stored or neither is. An article that
 * links a document already is refused: its prose is that document, and a
 * second write must not replace the link.
 *
 * `madeOf` are the notes the document was started from. The same batch clears
 * them, unless they say something else by now: then the article keeps them
 * beside its text, and nothing that was written is lost.
 */
export function addArticleDocument(
  storage: StorageAdapter,
  ref: ArticleRef,
  document: StoredDocument,
  now: number = Date.now(),
  madeOf = "",
) {
  return serialised(
    storage,
    () =>
      loadNow(storage).andThen((story) => {
        const linked = articleDocument(story, ref);
        if (linked !== undefined) {
          return errAsync<StoryExecuted, StoryStoreError>({
            kind: "invalid_command",
            command: "setArticleDocument",
            message: `${ref.kind} ${ref.id} already links document ${linked}`,
          });
        }
        const notes = articleNotes(story, ref);
        const change = applyStoryCommands(
          story,
          linkText(ref, document.id, notes === madeOf ? notes : ""),
          now,
        );
        if (change.isErr()) {
          return errAsync<StoryExecuted, StoryStoreError>(change.error);
        }
        const { value } = change;
        return saveNow(storage, value.story, now, [
          { kind: "saveDocument", record: document },
        ]).map(
          ({ changes }): StoryExecuted => ({
            ...value,
            before: story,
            changes,
          }),
        );
      }),
    onThrow,
  );
}

/**
 * The ID a text made of an article's notes gets. The usual one is taken when
 * the article had such a text before and let go of it: that text stays as it
 * is, and the next is numbered.
 */
export function freeArticleDocumentId(
  storage: StorageAdapter,
  ref: ArticleRef,
  attempt = 1,
): ResultAsync<string, StorageError> {
  const id = articleDocumentId(ref, attempt);
  return storage.documents
    .load(id)
    .map(() => false)
    .orElse((error) =>
      error.kind === "not_found" ? okAsync(true) : errAsync(error),
    )
    .andThen((free) =>
      free ? okAsync(id) : freeArticleDocumentId(storage, ref, attempt + 1),
    );
}

/** The document an actor, object or entity links as its article, if any. */
export function articleDocument(story: Story, ref: Ref): string | undefined {
  story = activeStory(story);
  switch (ref.kind) {
    case "actor":
      return story.actors.find((a) => a.id === ref.id)?.documentId;
    case "object":
      return story.objects.find((o) => o.id === ref.id)?.documentId;
    case "entity":
      return story.entities.find((e) => e.id === ref.id)?.documentId;
    default:
      return undefined;
  }
}

/**
 * The actor, object or entity whose article `documentId` is, with its name:
 * the name a linked document shows (one name per linked record).
 */
export function articleOfDocument(
  story: Story,
  documentId: string,
): { readonly ref: ArticleRef; readonly name: string } | undefined {
  story = activeStory(story);
  const actor = story.actors.find((a) => a.documentId === documentId);
  if (actor) return { ref: { kind: "actor", id: actor.id }, name: actor.name };
  const object = story.objects.find((o) => o.documentId === documentId);
  if (object) {
    return { ref: { kind: "object", id: object.id }, name: object.name };
  }
  const entity = story.entities.find((e) => e.documentId === documentId);
  return entity
    ? { ref: { kind: "entity", id: entity.id }, name: entity.name }
    : undefined;
}

/** Where one scene's prose stands. */
export type SceneProse =
  | {
      readonly kind: "linked";
      readonly scene: Scene;
      readonly document: StoredDocument;
    }
  /** The scene names no document yet. */
  | { readonly kind: "unlinked"; readonly scene: Scene }
  /** The scene names a document the store doesn't have. */
  | {
      readonly kind: "missing";
      readonly scene: Scene;
      readonly documentId: string;
    };

export interface SceneDocuments {
  /** One per scene, in telling order. */
  readonly scenes: readonly SceneProse[];
  /** Documents more than one scene names, with those scenes in telling order. */
  readonly shared: readonly {
    readonly documentId: string;
    readonly scenes: readonly string[];
  }[];
}

/**
 * Each scene's prose document. A bible links cleanly when every scene is
 * `linked` and no document is shared.
 */
export function sceneDocuments(
  storage: StorageAdapter,
  story: Story,
): ResultAsync<SceneDocuments, StorageError> {
  story = activeStory(story);
  const byDocument = new Map<string, string[]>();
  for (const scene of story.scenes) {
    if (scene.documentId === undefined) continue;
    const scenes = byDocument.get(scene.documentId) ?? [];
    scenes.push(scene.id);
    byDocument.set(scene.documentId, scenes);
  }
  const shared = [...byDocument.entries()]
    .filter(([, scenes]) => scenes.length > 1)
    .map(([documentId, scenes]) => ({ documentId, scenes }));
  return ResultAsync.combine(
    story.scenes.map((scene): ResultAsync<SceneProse, StorageError> => {
      const { documentId } = scene;
      if (documentId === undefined || isScratchpadId(documentId))
        return okAsync({ kind: "unlinked", scene });
      return storage.documents
        .load(documentId)
        .map((document): SceneProse => ({ kind: "linked", scene, document }))
        .orElse((error) =>
          error.kind === "not_found"
            ? okAsync<SceneProse, StorageError>({
                kind: "missing",
                scene,
                documentId,
              })
            : errAsync(error),
        );
    }),
  ).map((scenes) => ({ scenes, shared }));
}

/** True when unrelated canonical records already reserve this ID. */
export function scratchpadHasOtherOwner(story: Story): boolean {
  return [
    ...story.scenes,
    ...story.actors,
    ...story.objects,
    ...story.entities,
  ].some((record) => isScratchpadId(record.documentId));
}

/** Both halves must be present and agree. Missing halves are unknown, not empty. */
export function loadScratchpad(
  storage: StorageAdapter,
): ResultAsync<StoredDocument | null, StorageError> {
  return serialised(storage, () => loadScratchpadNow(storage), onThrow).mapErr(
    scratchpadError,
  );
}

function loadScratchpadNow(
  storage: StorageAdapter,
): ResultAsync<StoredDocument | null, StoryStoreError> {
  return loadNow(storage).andThen((story) =>
    storage.documents
      .load(SCRATCHPAD_ID)
      .map((doc): StoredDocument | null => doc)
      .orElse((error) =>
        error.kind === "not_found"
          ? okAsync<StoredDocument | null, StorageError>(null)
          : errAsync(error),
      )
      .andThen((doc) =>
        storage.worldEntries.list().andThen((entries) => {
          const collision =
            scratchpadHasOtherOwner(story) ||
            entries.some((e) => isScratchpadId(e.documentId));
          if (!collision && !story.scratchpad && doc === null)
            return okAsync(null);
          if (
            !collision &&
            story.scratchpad &&
            doc?.purpose === SCRATCHPAD_PURPOSE
          )
            return okAsync(doc);
          return errAsync<StoredDocument | null, StoryStoreError>({
            kind: "invalid_story",
            message:
              "The Scratchpad owner and document do not agree, or its reserved ID is in use. Finish syncing or restore a complete backup. Existing prose was kept.",
          });
        }),
      ),
  );
}

/** First edit: never claim or overwrite an existing document, including a partial sync. */
export function addScratchpadDocument(
  storage: StorageAdapter,
  document: StoredDocument,
) {
  return serialised(
    storage,
    () =>
      loadNow(storage).andThen((story) =>
        ResultAsync.combine([
          storage.documents.list(),
          storage.worldEntries.list(),
        ]).andThen(([documents, entries]) => {
          if (
            document.id !== SCRATCHPAD_ID ||
            document.purpose !== SCRATCHPAD_PURPOSE ||
            story.scratchpad ||
            scratchpadHasOtherOwner(story) ||
            documents.some((d) => isScratchpadId(d.id)) ||
            entries.some((e) => isScratchpadId(e.documentId))
          ) {
            return errAsync<void, StoryStoreError>({
              kind: "invalid_story",
              message:
                "The Scratchpad reserved ID is already in use or awaiting sync. Existing prose was kept.",
            });
          }
          return saveNow(
            storage,
            { ...story, scratchpad: { documentId: SCRATCHPAD_ID } },
            document.updatedAt,
            [{ kind: "saveDocument", record: document }],
          ).map(() => undefined);
        }),
      ),
    onThrow,
  );
}

/** Recheck ownership under the writer queue before a held session saves. */
export function saveScratchpadWrites(
  storage: StorageAdapter,
  writes: readonly BatchWrite[],
): ResultAsync<void, StorageError> {
  return serialised(
    storage,
    () =>
      loadScratchpadNow(storage).andThen((doc) =>
        doc === null
          ? errAsync<void, StoryStoreError>({
              kind: "invalid_story",
              message:
                "Scratchpad ownership is missing. Existing prose was kept.",
            })
          : storage.batch(writes).map(() => undefined),
      ),
    onThrow,
  ).mapErr(scratchpadError);
}

function scratchpadError(error: StoryStoreError): StorageError {
  switch (error.kind) {
    case "failure":
    case "not_found":
    case "read_only":
    case "ownership_conflict":
      return error;
    default:
      return { kind: "ownership_conflict", message: error.message };
  }
}

function loadTrash(storage: StorageAdapter) {
  return storage.storyRecords.listOfKind("trash").andThen((records) => {
    if (!records.every(validTrashRecord))
      return err<never, StorageError>({
        kind: "ownership_conflict",
        message: "Trash records must match their typed identity.",
      });
    return parseTrash(records.map((r) => r.data)).mapErr(
      (message): StorageError => ({ kind: "ownership_conflict", message }),
    );
  });
}

/** Check removal markers and owners independently of a delayed or invalid bible read. */
export function assertActiveDocument(
  storage: StorageAdapter,
  id: string,
): ResultAsync<void, StorageError> {
  return loadTrash(storage).andThen((targets) => {
    const missing = () =>
      errAsync<void, StorageError>({
        kind: "not_found",
        collection: "documents",
        id,
      });
    if (
      targets.some(
        (t) => (t.kind === "document" && t.id === id) || t.documentId === id,
      )
    )
      return missing();
    // A partial sync can attach prose after an unlinked owner was removed.
    // Reserve the recorded prose and the owner's current prose in that case.
    return ResultAsync.combine(
      targets
        .filter((t) => t.kind !== "document")
        .map((t) =>
          storage.storyRecords
            .load(
              storyRecordId(
                t.kind as "scene" | "actor" | "object" | "entity",
                t.id,
              ),
            )
            .map((r) => r.data)
            .orElse((error) =>
              error.kind === "not_found"
                ? okAsync<JsonValue, StorageError>(null)
                : errAsync(error),
            ),
        ),
    ).andThen((owners) =>
      owners.some((owner) => isRecord(owner) && owner.documentId === id)
        ? missing()
        : okAsync(undefined),
    );
  });
}

/**
 * Held sessions recheck removal in the story writer queue before saving.
 *
 * `beats` is what the editor did to the document's beats since its last save.
 * They are the scene's, in the story, so it is made to them as they are now
 * and saved in the same batch, after moving any the annotation still held. An
 * annotation that comes with `writes` is saved for its anchors alone: which
 * beats it still holds is settled here too.
 */
export function saveActiveDocumentWrites(
  storage: StorageAdapter,
  id: string,
  writes: readonly BatchWrite[],
  beats?: BeatsEdit,
): ResultAsync<void, StorageError> {
  const holdsBeats = (write: BatchWrite) =>
    write.kind === "saveAnnotation" &&
    write.record.id === beatsAnnotationId(id);
  return serialised(
    storage,
    () =>
      assertActiveDocument(storage, id).andThen(() => {
        if (beats || writes.some(holdsBeats))
          return saveBeats(storage, id, writes, beats).mapErr(scratchpadError);
        const [write] = writes;
        return writes.length === 1 && write?.kind === "saveDocument"
          ? storage.documents.save(write.record)
          : storage.batch(writes).map(() => undefined);
      }),
    onThrow,
  );
}

/** `saveActiveDocumentWrites` for writes that hold beats or their anchors. */
function saveBeats(
  storage: StorageAdapter,
  documentId: string,
  writes: readonly BatchWrite[],
  edit: BeatsEdit | undefined,
): ResultAsync<void, StoryStoreError> {
  const key = beatsAnnotationId(documentId);
  const isMine = (write: BatchWrite) =>
    write.kind === "saveAnnotation" && write.record.id === key;
  const mine = writes.filter(isMine).at(-1);
  const others = writes.filter((write) => !isMine(write));
  const now = Math.max(
    0,
    ...writes.flatMap((write) =>
      "record" in write && "updatedAt" in write.record
        ? [write.record.updatedAt]
        : [],
    ),
  );
  const given = mine?.kind === "saveAnnotation" ? mine.record : undefined;
  /**
   * The stored annotation with the edit's paragraphs moved, beside the beats
   * it is to go on holding, or given to `scene`.
   */
  const held = (
    stored: AnnotationRecord | undefined,
    old: JsonValue,
    isGone: (beat: string) => boolean = () => false,
    scene?: string,
  ): BatchWrite[] => {
    const base = given ?? stored;
    if (base === undefined || !isRecord(base.data)) return [];
    const was = stored && isRecord(stored.data) ? stored.data : undefined;
    // Beats a document that is no scene's gets later are its own.
    const owner =
      scene ??
      (Array.isArray(old) && old.length > 0 ? undefined : movedTo(was));
    const { movedTo: _, ...data } = base.data;
    return [
      {
        kind: "saveAnnotation",
        record: {
          ...base,
          data: {
            ...data,
            ...(was && edit?.anchors
              ? { anchors: applyAnchorsEdit(was.anchors, edit.anchors, isGone) }
              : {}),
            beats: old,
            ...(owner === undefined ? {} : { movedTo: owner }),
          },
        },
      },
    ];
  };
  const oldIn = (stored: AnnotationRecord | undefined): JsonValue => {
    const data = stored?.data ?? null;
    return (isRecord(data) ? data.beats : undefined) ?? [];
  };
  const load = storage.annotations
    .load(key)
    .map((record): AnnotationRecord | undefined => record)
    .orElse((error) =>
      error.kind === "not_found" ? okAsync(undefined) : errAsync(error),
    );
  if (edit === undefined || !changesBeats(edit))
    return load.andThen((stored) =>
      storage
        .batch([...others, ...held(stored, oldIn(stored))])
        .map(() => undefined),
    );
  return load.andThen((stored) =>
    loadNow(storage).andThen((story) => {
      const scene = sceneOfBeats(story, documentId);
      if (scene === undefined) {
        const old = stored ? (legacyBeats(stored, "") ?? []) : [];
        const next = applyBeatsEdit("", old, edit).map(beatToLegacy);
        return storage
          .batch([...others, ...held(stored, next)])
          .map(() => undefined);
      }
      return ensureSceneBeatsMigrated(storage, story, [scene.id], now).andThen(
        ({ story: migrated, moved }) => {
          const was = beatsOfScene(migrated, scene.id);
          const beats = applyBeatsEdit(scene.id, was, edit);
          const there = new Set(beats.map(({ id }) => id));
          const gone = new Set(
            was.flatMap(({ id }) => (there.has(id) ? [] : [id])),
          );
          const edited = withSceneBeats(migrated, scene.id, beats);
          // As `removeBeat` does: what refers to one lets go of it.
          const next =
            gone.size === 0
              ? edited
              : withoutRefs(
                  edited,
                  (ref) =>
                    ref.kind === "beat" &&
                    ref.sceneId === scene.id &&
                    gone.has(ref.id),
                );
          const annotation = moved.has(key)
            ? held(stored, [], (id) => !there.has(id), scene.id)
            : // What no build can read stays, until the writer discards it, and
              // so do the beats a document has beside its scene's own.
              held(stored, oldIn(stored), (id) => !there.has(id));
          return writeStory(storage, next, now, [...others, ...annotation]).map(
            () => undefined,
          );
        },
      );
    }),
  );
}

/** The removal selection a request was assembled against, independent of clocks. */
export function loadTrashState(
  storage: StorageAdapter,
): ResultAsync<string, StorageError> {
  return loadTrash(storage).map((targets) =>
    targets.length
      ? canonical(
          json(
            [...targets].sort((a, b) =>
              `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`),
            ),
          ),
        )
      : "",
  );
}
export function validateModelRequest(
  storage: StorageAdapter,
  documentId: string,
  selection = "",
): ResultAsync<void, StorageError> {
  return assertActiveDocument(storage, documentId)
    .andThen(() => loadTrashState(storage))
    .andThen((current) =>
      current === selection
        ? okAsync(undefined)
        : errAsync<void, StorageError>({
            kind: "ownership_conflict",
            message:
              "Trash changed since this request was assembled. Assemble a new request before sending.",
          }),
    );
}
