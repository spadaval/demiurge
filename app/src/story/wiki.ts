import { activeStory, inTrash, trashedDocuments } from "./trash";
/**
 * The World Wiki's place in the story bible: the starter folders a world
 * begins with, the one-time move of legacy world entries into bible records,
 * and the folder tree as a reader sees it.
 *
 * An article is an actor, an object or a world entity (`Article` in
 * `./story.ts`); its prose is the Plate document its `documentId` names.
 * Folders are `WikiFolder` records, kept in `storyRecords` like every other
 * part of the bible, so they sync and go into the world file with it.
 *
 * Both one-time steps run when a world opens (`prepareWiki`) and are safe to
 * run on every open and on every device:
 * - Starter folders are made only while the bible has no `wikiSeeded` mark
 *   and no folders, and the mark is set either way, so deleting them never
 *   brings them back. Their IDs and the mark's are the same on every
 *   device, so two devices that each seed an empty world merge into one set.
 * - Each legacy entry (`WorldEntry`, keyed by its document) becomes one
 *   record linked to the same document, and its document ID is marked
 *   migrated, so a record the writer later removes isn't made again. The
 *   entry itself is left in place: its fields, relations and aliases have
 *   no home in the bible yet, and the world-facts store still reads them.
 * - Two devices can migrate one entry differently: each links an actor of
 *   the same name it holds and the other doesn't, or one makes
 *   `entry-<documentId>` where the other linked. Once their records merge,
 *   two records link one document, and every open folds one into the other
 *   (`reconcileArticles`), so both devices settle on the same single record.
 *   Only a shared document makes records duplicates, never a shared name.
 */

import { errAsync, okAsync, ResultAsync } from "neverthrow";
import type {
  JsonValue,
  StorageAdapter,
  StorageError,
  StoredStoryRecord,
  WorldEntry,
} from "../storage/types";
import { redirectArticle } from "./commands";
import { isScratchpadId } from "./scratchpad-id";
import { canonical, storyToRecords, updateStory } from "./store";
import {
  type Actor,
  type ActorKind,
  type Article,
  type ArticleAlias,
  describeRef,
  ENTITY_STATE_KEY,
  type EntityState,
  newStory,
  type Ref,
  refExists,
  resolveRef,
  type Story,
  type StoryObject,
  type StoryView,
  type WikiFolder,
  WORLD_ENTITY_KINDS,
  type WorldEntity,
  type WorldEntityKind,
} from "./story";

/** The folders a new world starts with, in the order they are shown. */
export const STARTER_FOLDERS: readonly WikiFolder[] = (
  [
    ["people", "People"],
    ["organizations", "Organizations"],
    ["places", "Places"],
    ["cultures", "Cultures"],
    ["magic", "Magic"],
    ["objects", "Objects"],
    ["history", "History"],
  ] as const
).map(([slug, name], order) => ({
  id: starterFolderId(slug),
  name,
  parentId: null,
  order,
}));

/** The ID of a starter folder: the same on every device. */
export function starterFolderId(slug: string): string {
  return `starter-${slug}`;
}

/**
 * The story with the starter folders, if it has never had them and has no
 * folders, and marked as seeded either way.
 */
export function seedStarterFolders(story: Story): Story {
  if (story.wikiSeeded) return story;
  return {
    ...story,
    wikiSeeded: true,
    folders: story.folders.length === 0 ? [...STARTER_FOLDERS] : story.folders,
  };
}

/**
 * The records an empty world's bible holds once the starter folders are
 * made, by ID, as canonical JSON of their kind and data. Made on first use:
 * `./store.ts` and this module import each other.
 */
let starterRecords: ReadonlyMap<string, string> | null = null;
const STARTER_RECORDS = (): ReadonlyMap<string, string> => {
  starterRecords ??= new Map(
    storyToRecords(seedStarterFolders(newStory("")))
      // A new story always makes its records; none would match nothing.
      .unwrapOr([])
      .map(({ id, kind, data }) => [id, canonical({ kind, data })]),
  );
  return starterRecords;
};

/**
 * Whether stored story records hold nothing the writer made: only what a
 * new world starts with (the starter folders as made, their seeded mark,
 * and the empty story and timeline), or fewer of them, as when the writer
 * deleted a starter folder. A renamed or moved starter folder is the
 * writer's.
 */
export function holdsOnlyStarterRecords(
  records: readonly Pick<StoredStoryRecord, "id" | "kind" | "data">[],
): boolean {
  return records.every(
    ({ id, kind, data }) =>
      STARTER_RECORDS().get(id) === canonical({ kind, data }),
  );
}

/** What a legacy world entry tells the bible: its document, kind and name. */
export type LegacyEntry = {
  documentId: string;
  kind: LegacyKind;
  /** The document's title, or the entry's canonical name without one. */
  name: string;
};

/** The kinds a legacy entry can have (`KINDS` in `src/world/kinds.ts`). */
export type LegacyKind = ActorKind | WorldEntityKind | "scene";

const LEGACY_KINDS: readonly LegacyKind[] = [
  "person",
  "organization",
  "scene",
  ...WORLD_ENTITY_KINDS,
];

/** The starter folder each kind of record is filed in, while that folder exists. */
const KIND_FOLDERS: Partial<Record<ArticleKind, string>> = {
  person: starterFolderId("people"),
  organization: starterFolderId("organizations"),
  place: starterFolderId("places"),
  culture: starterFolderId("cultures"),
  magic_system: starterFolderId("magic"),
  object: starterFolderId("objects"),
};

/** The kinds a World Wiki article has: an actor's, an entity's, or `object`. */
export type ArticleKind = ActorKind | WorldEntityKind | "object";

/**
 * The folder a new record of `kind` is filed in when nobody names one: its
 * starter folder (a person in People, a place in Places, an object in
 * Objects), or null, the top level, for a kind with no starter folder
 * (technology, natural law, species, note) or when that folder was removed.
 * The story agent's add commands and the human's new article both use it.
 */
export function defaultFolder(story: Story, kind: ArticleKind): string | null {
  const folder = KIND_FOLDERS[kind];
  return folder !== undefined && story.folders.some((f) => f.id === folder)
    ? folder
    : null;
}

const sameName = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** `base`, or `base-2`, `base-3`… if that is taken. */
function freeId(base: string, items: readonly { id: string }[]): string {
  const taken = new Set(items.map((item) => item.id));
  let id = base;
  for (let n = 2; taken.has(id); n += 1) id = `${base}-${n}`;
  return id;
}

/**
 * The story with each legacy entry not yet migrated made a record linked to
 * its document: an actor for a person or organization, an entity for the
 * other kinds. An actor or entity of the same kind and name that has no
 * document yet is linked instead of made twice, and an entry whose document
 * a record already links is only marked. A scene entry is skipped: scenes
 * are linked to their documents by `Scene.documentId`.
 */
export function migrateWorldEntries(
  story: Story,
  entries: readonly LegacyEntry[],
): Story {
  let next = story;
  const migrated = new Set(story.migratedEntries);
  const hidden = trashedDocuments(story);
  const sorted = [...entries].sort((a, b) =>
    a.documentId < b.documentId ? -1 : a.documentId > b.documentId ? 1 : 0,
  );
  for (const entry of sorted) {
    if (
      isScratchpadId(entry.documentId) ||
      entry.kind === "scene" ||
      hidden.has(entry.documentId) ||
      migrated.has(entry.documentId)
    )
      continue;
    migrated.add(entry.documentId);
    next = migrateEntry(next, entry);
  }
  return { ...next, migratedEntries: [...migrated] };
}

function migrateEntry(story: Story, entry: LegacyEntry): Story {
  const { documentId, kind, name } = entry;
  if (kind === "scene") return story;
  const linked = (record: { documentId?: string }) =>
    record.documentId === documentId;
  if (
    story.actors.some(linked) ||
    story.objects.some(linked) ||
    story.entities.some(linked)
  ) {
    return story;
  }
  const folder = defaultFolder(story, kind);
  const filed = folder === null ? {} : { folderId: folder };
  const base = migratedId(documentId);
  if (kind === "person" || kind === "organization") {
    const match = story.actors.find(
      (a) =>
        a.kind === kind && a.documentId === undefined && sameName(a.name, name),
    );
    if (match !== undefined) {
      return {
        ...story,
        actors: story.actors.map(
          (a): Actor => (a === match ? { ...a, documentId } : a),
        ),
      };
    }
    const actor: Actor = {
      id: freeId(base, story.actors),
      name,
      kind,
      notes: "",
      documentId,
      ...filed,
    };
    return { ...story, actors: [...story.actors, actor] };
  }
  const match = story.entities.find(
    (e) =>
      e.kind === kind && e.documentId === undefined && sameName(e.name, name),
  );
  if (match !== undefined) {
    return {
      ...story,
      entities: story.entities.map(
        (e): WorldEntity => (e === match ? { ...e, documentId } : e),
      ),
    };
  }
  const entity: WorldEntity = {
    id: freeId(base, story.entities),
    name,
    kind,
    notes: "",
    documentId,
    ...filed,
  };
  return { ...story, entities: [...story.entities, entity] };
}

const isRecord = (value: JsonValue): value is { [key: string]: JsonValue } =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The kind and canonical name a legacy entry's facts hold, or null when they
 * hold no known kind. Only these two are read, so an entry whose other
 * facts are malformed still migrates.
 */
export function legacyEntryKind(
  entry: WorldEntry,
): { kind: LegacyKind; canonicalName: string } | null {
  const { facts } = entry;
  if (!isRecord(facts)) return null;
  const kind = LEGACY_KINDS.find((k) => k === facts.kind);
  if (kind === undefined) return null;
  const canonicalName =
    typeof facts.canonicalName === "string" ? facts.canonicalName : "";
  return { kind, canonicalName };
}

/**
 * Seeds the starter folders and migrates legacy world entries in the stored
 * bible, as one step against other commands on this adapter. Run when a
 * world opens, by a tab that may write; when there is nothing to do, it
 * writes nothing. Only the documents of entries still to migrate are read.
 */
export function prepareWiki(storage: StorageAdapter, now: number = Date.now()) {
  return updateStory(
    storage,
    (story) =>
      pendingEntries(storage, story).map((entries) =>
        reconcileArticles(
          migrateWorldEntries(seedStarterFolders(story), entries),
        ),
      ),
    now,
  );
}

function pendingEntries(
  storage: StorageAdapter,
  story: Story,
): ResultAsync<LegacyEntry[], StorageError> {
  const migrated = new Set([
    ...story.migratedEntries,
    ...trashedDocuments(story),
  ]);
  return storage.worldEntries.list().andThen((stored) => {
    const pending = stored.flatMap((entry) => {
      const read = legacyEntryKind(entry);
      return isScratchpadId(entry.documentId) ||
        read === null ||
        read.kind === "scene" ||
        migrated.has(entry.documentId)
        ? []
        : [{ entry, ...read }];
    });
    return ResultAsync.combine(
      pending.map(({ entry, kind, canonicalName }) =>
        storage.documents
          .load(entry.documentId)
          .map((document) => document.title)
          .orElse((error) =>
            error.kind === "not_found"
              ? okAsync<string, StorageError>("")
              : errAsync(error),
          )
          .map(
            (title): LegacyEntry => ({
              documentId: entry.documentId,
              kind,
              name: title.trim() === "" ? canonicalName : title.trim(),
            }),
          ),
      ),
    );
  });
}

/** A folder and what it holds, as `wikiTree` gives it. */
export type WikiTreeFolder = {
  folder: WikiFolder;
  folders: WikiTreeFolder[];
  articles: WikiArticle[];
};

/** An article as the tree lists it. */
export type WikiArticle =
  | { kind: "actor"; record: Actor }
  | { kind: "object"; record: StoryObject }
  | { kind: "entity"; record: WorldEntity };

/** The Wiki's top level: folders, then articles in no folder. */
export type WikiTree = {
  folders: WikiTreeFolder[];
  articles: WikiArticle[];
};

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The folders as a tree, each with its articles: folders by `order` then ID,
 * articles by name then ID. A folder whose parent is missing, or which a
 * merge left in a loop of parents, is shown at the top (what is inside it
 * stays inside it), and so is an article
 * whose folder is missing, so nothing the bible holds is hidden.
 */
export function wikiTree(story: StoryView): WikiTree {
  story = activeStory(story);
  const byId = new Map(story.folders.map((f) => [f.id, f]));
  /** Whether the folder's parents lead back to it. */
  const inLoop = (folder: WikiFolder): boolean => {
    const seen = new Set<string>();
    let at = folder.parentId;
    while (at !== null && !seen.has(at)) {
      if (at === folder.id) return true;
      seen.add(at);
      at = byId.get(at)?.parentId ?? null;
    }
    return false;
  };
  /**
   * The parent a folder is shown in: null when it is missing or the folder
   * is in a loop. Cutting each loop there leaves no loop to show.
   */
  const shownParent = (folder: WikiFolder): string | null =>
    folder.parentId === null || !byId.has(folder.parentId) || inLoop(folder)
      ? null
      : folder.parentId;
  const articles: WikiArticle[] = [
    ...story.actors.map((record): WikiArticle => ({ kind: "actor", record })),
    ...story.objects.map((record): WikiArticle => ({ kind: "object", record })),
    ...story.entities.map(
      (record): WikiArticle => ({ kind: "entity", record }),
    ),
  ].sort(
    (a, b) =>
      compare(a.record.name, b.record.name) ||
      compare(a.record.id, b.record.id),
  );
  const articlesIn = (folderId: string | null) =>
    articles.filter(({ record }) => {
      const at =
        record.folderId !== undefined && byId.has(record.folderId)
          ? record.folderId
          : null;
      return at === folderId;
    });
  const foldersIn = (parentId: string | null): WikiTreeFolder[] =>
    story.folders
      .filter((f) => shownParent(f) === parentId)
      .sort((a, b) => a.order - b.order || compare(a.id, b.id))
      .map((folder) => ({
        folder,
        folders: foldersIn(folder.id),
        articles: articlesIn(folder.id),
      }));
  return { folders: foldersIn(null), articles: articlesIn(null) };
}

/** The ID migration gives the record it makes for a document's entry. */
const migratedId = (documentId: string) => `entry-${documentId}`;

/** Whether migration made this record: its ID is built from its document. */
function madeByMigration(record: Article & { id: string }): boolean {
  const { documentId, id } = record;
  if (documentId === undefined) return false;
  const base = migratedId(documentId);
  if (id === base) return true;
  // `freeId` adds `-2`, `-3`… when the ID was taken.
  const suffix = id.startsWith(`${base}-`) ? id.slice(base.length + 1) : "";
  return /^[0-9]+$/.test(suffix);
}

type Identity = Actor | StoryObject | WorldEntity;

/**
 * Two records of one collection that link the same document, and the one
 * the other folds into. One document is one article (`setArticleDocument`
 * refuses a second), so two only meet when a merge brings them together:
 * two devices that migrated one legacy entry differently, each linking a
 * record the other didn't hold. A record migration didn't make is kept,
 * then the lowest ID, so every device picks the same one. Names are never
 * compared: records that share a name are namesakes, not duplicates.
 */
function duplicate<T extends Identity>(
  records: readonly T[],
): { from: T; into: T } | null {
  const byDocument = new Map<string, T[]>();
  for (const record of records) {
    if (record.documentId === undefined || isScratchpadId(record.documentId))
      continue;
    const linked = byDocument.get(record.documentId) ?? [];
    linked.push(record);
    byDocument.set(record.documentId, linked);
  }
  const documents = [...byDocument.keys()].sort(compare);
  for (const documentId of documents) {
    const linked = (byDocument.get(documentId) ?? []).sort(
      (a, b) =>
        Number(madeByMigration(a)) - Number(madeByMigration(b)) ||
        compare(a.id, b.id),
    );
    const [into, from] = linked;
    if (into !== undefined && from !== undefined) return { from, into };
  }
  return null;
}

/** `into` with what `from` adds: its folder and notes. */
function folded<T extends Identity>(into: T, from: T): T {
  const notes = [into.notes, from.notes]
    .map((n) => n.trim())
    .filter((n, i, all) => n !== "" && all.indexOf(n) === i)
    .join("\n\n");
  const folderId = into.folderId ?? from.folderId;
  const aliases = [
    ...new Set([...(into.aliases ?? []), ...(from.aliases ?? [])]),
  ];
  const tags = [...new Set([...(into.tags ?? []), ...(from.tags ?? [])])];
  const summary = [into.summary, from.summary]
    .filter((s, i, all) => s !== undefined && s !== "" && all.indexOf(s) === i)
    .join("\n\n");
  return {
    ...into,
    notes,
    ...(folderId === undefined ? {} : { folderId }),
    ...(into.summary === undefined && from.summary === undefined
      ? {}
      : { summary }),
    ...(into.aliases === undefined && from.aliases === undefined
      ? {}
      : { aliases }),
    ...(into.tags === undefined && from.tags === undefined ? {} : { tags }),
    ...(into.status === undefined && from.status !== undefined
      ? { status: from.status }
      : {}),
  };
}

/**
 * Re-key states after an article fold, including links arriving after the
 * fold via sync. Index the destination first so it wins in either input
 * order. Keep the other value and its explanation alongside the winner.
 */
export function foldEntityStates(
  rows: readonly EntityState[],
  from: Ref,
  redirect: (ref: Ref) => Ref,
): EntityState[] {
  const states = new Map<string, EntityState>();
  const moving: EntityState[] = [];
  for (const row of rows) {
    const value =
      typeof row.value === "string" ? row.value : redirect(row.value);
    const state = { ...row, value };
    if (row.subject.kind === from.kind && row.subject.id === from.id)
      moving.push({ ...state, subject: redirect(row.subject) });
    else states.set(JSON.stringify(ENTITY_STATE_KEY(state)), state);
  }
  for (const state of moving) {
    const key = JSON.stringify(ENTITY_STATE_KEY(state));
    const target = states.get(key);
    if (!target) {
      states.set(key, state);
      continue;
    }
    const value =
      typeof state.value === "string" ? state.value : describeRef(state.value);
    states.set(key, {
      ...target,
      note: [target.note, `From ${describeRef(from)}: ${value}`, state.note]
        .filter(Boolean)
        .join("\n"),
    });
  }
  return [...states.values()];
}

/** Folds `from` into `into` in the collection `kind` names. */
function fold(
  story: Story,
  kind: ArticleAlias["kind"],
  from: Identity,
  into: Identity,
): Story {
  const merge = <T extends Identity>(items: readonly T[]): T[] =>
    items
      .filter((item) => item.id !== from.id)
      .map((item) => (item.id === into.id ? folded(item, from as T) : item));
  const without = {
    ...story,
    ...(kind === "actor"
      ? { actors: merge(story.actors) }
      : kind === "object"
        ? { objects: merge(story.objects) }
        : { entities: merge(story.entities) }),
    aliases: [
      // An alias to `from` now leads on to `into`.
      ...story.aliases
        .filter((a) => !(a.kind === kind && a.from === from.id))
        .map((a) =>
          a.kind === kind && a.to === from.id ? { ...a, to: into.id } : a,
        ),
      { kind, from: from.id, to: into.id },
    ],
  };
  return redirectArticle(without, kind, from.id, into.id);
}

/**
 * The story with each record that shares a document with another folded
 * into it (see `duplicate`): what names it names the other instead, its
 * notes and folder are kept, and an alias records where it went, so a talk
 * topic or agent session scoped to it still finds the article
 * (`resolveRef`). A ref to a folded record that arrives later, from a
 * device that hadn't folded it yet, is pointed on the same way. Running it
 * again changes nothing.
 */
export function reconcileArticles(story: Story): Story {
  let next = story;
  for (;;) {
    const actors = duplicate(
      next.actors.filter((r) => !inTrash(next, { kind: "actor", id: r.id })),
    );
    const objects =
      actors === null
        ? duplicate(
            next.objects.filter(
              (r) => !inTrash(next, { kind: "object", id: r.id }),
            ),
          )
        : null;
    const entities =
      actors === null && objects === null
        ? duplicate(
            next.entities.filter(
              (r) => !inTrash(next, { kind: "entity", id: r.id }),
            ),
          )
        : null;
    if (actors !== null) next = fold(next, "actor", actors.from, actors.into);
    else if (objects !== null)
      next = fold(next, "object", objects.from, objects.into);
    else if (entities !== null)
      next = fold(next, "entity", entities.from, entities.into);
    else break;
  }
  for (const alias of next.aliases) {
    const ref = { kind: alias.kind, id: alias.from };
    if (refExists(next, ref)) continue;
    const to = resolveRef(next, ref);
    if (to.id !== alias.from && to.kind === alias.kind) {
      next = redirectArticle(next, alias.kind, alias.from, to.id);
    }
  }
  return next;
}
