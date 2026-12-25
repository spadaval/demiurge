import {
  discussionVersionProblem,
  needsDiscussionV6,
} from "./discussion-version";
/**
 * The world file: a whole world as one JSON document, the exact export and
 * import of docs/rebuild/data-model-boundaries.md (Boundary 3). It holds
 * every record of every `StorageAdapter` collection as storage keeps it, so
 * importing a file into an empty store and exporting again gives the same
 * file: block IDs, annotations, story-bible records and all. The exceptions are
 * `snapshots`, below, and the model settings of a world that syncs, which hold
 * API keys and are never in a file (`model-settings.ts`).
 *
 *     {
 *       "format": "demiurge-world",
 *       "version": 3,
 *       "records": { "documents": [...], ..., "talkRecords": [...] }
 *     }
 *
 * `records` has one array per collection its version holds
 * (`worldFileCollections`), in the shape of `WorldRecords`. `version` is the version of this file format, not of the
 * database (`DB_VERSION`): bump it when the shape of a record changes, and
 * teach `parseWorldFile` to read the older version.
 *
 * `records.snapshots` is where builds before the change log put copies of
 * documents. A file still has the key, empty, because older builds refuse one
 * without it. What an older file has there is not brought in: a document's
 * past is in `history`.
 *
 * Import checks the file's structure: every record has exactly its storage
 * fields with the right types, and no two records of a collection share a
 * key. It does not check what lives in the JSON fields (content trees, facts,
 * story data, timelines): the modules that own those check them on load, as
 * they do for stored data. A stored document may be outside the content
 * schema on purpose.
 *
 * The readable, one-way export of a document is `exportReadableMarkdown` in
 * `content/markdown.ts`.
 */

import { err, errAsync, ok, type Result, type ResultAsync } from "neverthrow";
import {
  isScratchpadId,
  SCRATCHPAD_PURPOSE,
  validScratchpadOwnerKey,
} from "../story/scratchpad-id";
import { validTrashRecord } from "../story/trash-record";
import {
  arrayOf,
  type Check,
  type Checker,
  checkKeys,
  expect,
  invalid,
  isRecord,
  join,
  json,
  nullableString,
  shape,
  string,
  time,
  type WorldFileError,
} from "./file-checks";
import { checkHistory } from "./history-file";
import { withoutModelSettings } from "./model-settings";
import {
  type AnnotationRecord,
  COLLECTION_NAMES,
  type CollectionName,
  type CollectionRecords,
  type OutlineBook,
  type OutlineChapter,
  type RestoreError,
  type StorageAdapter,
  type StorageError,
  type StoredAgentRecord,
  type StoredDocument,
  type StoredOutline,
  type StoredRequest,
  type StoredStoryRecord,
  type StoredTalkRecord,
  type StoredTimeline,
  type StoredTreeRecord,
  type WorldEntry,
  type WorldRecords,
} from "./types";
import type { WorldHistory } from "./versions";

export const WORLD_FILE_FORMAT = "demiurge-world";
/**
 * 1: every collection up to `storyRecords`. 2: adds `agentRecords`; a version
 * 1 file reads as having none. 3: adds `talkRecords`; an older file reads as
 * having none. 4: Scratchpad ownership changes the document shape. Write
 * v3 for ordinary worlds. 5: Trash markers hide documents which earlier
 * readers would expose at ordinary document links. 6: v2 discussion scopes.
 * 7: adds `treeRecords`, only in a world that has some. Older readers refuse
 * a collection they don't know even when it is empty, so a file of version 3
 * to 6 leaves the key out. 8: adds `history`, the change log of every version
 * (`history-file.ts`), beside records in the shape of version 7. 9: the
 * history has merges between versions. Write the lowest version the file
 * requires.
 */
export const WORLD_FILE_VERSION = 9;
/** The first version with a history. */
const RECORDED = 8;
export function worldFileVersion(
  records: WorldRecords,
  history: WorldHistory | null = null,
) {
  if (history)
    return history.versions.some(
      ({ bases, startInDoubt }) => bases || startInDoubt,
    )
      ? WORLD_FILE_VERSION
      : RECORDED;
  if (records.treeRecords.length > 0) return 7;
  if (
    [...records.agentRecords, ...records.talkRecords].some((r) =>
      needsDiscussionV6(r.kind, r.data),
    )
  )
    return 6;
  if (records.storyRecords.some((r) => r.kind === "trash")) return 5;
  return records.documents.some((d) => d.purpose !== undefined) ||
    records.storyRecords.some((r) => r.kind === "scratchpad")
    ? 4
    : 3;
}

/** The key of what is no longer kept (see the top of this file). */
const SNAPSHOTS = "snapshots";

/** The collections a file of each version holds. */
const VERSION_3 = COLLECTION_NAMES.filter((name) => name !== "treeRecords");
const VERSION_COLLECTIONS: Record<number, readonly CollectionName[]> = {
  1: VERSION_3.filter(
    (name) => name !== "agentRecords" && name !== "talkRecords",
  ),
  2: VERSION_3.filter((name) => name !== "talkRecords"),
  3: VERSION_3,
  4: VERSION_3,
  5: VERSION_3,
  6: VERSION_3,
  7: COLLECTION_NAMES,
  8: COLLECTION_NAMES,
  9: COLLECTION_NAMES,
};

/** The collections a file of `version` holds; undefined if this build can't read it. */
export const worldFileCollections = (
  version: unknown,
): readonly CollectionName[] | undefined =>
  typeof version === "number" ? VERSION_COLLECTIONS[version] : undefined;

export type { WorldFileError };
export type WorldImportError =
  | WorldFileError
  /**
   * Import only fills a store that holds nothing the writer made; this
   * collection holds something.
   */
  | RestoreError;

/** A world as a file holds it. */
export interface WorldFileContents {
  readonly records: WorldRecords;
  /** Null for a file made without it, or by a build before there was any. */
  readonly history: WorldHistory | null;
}

/**
 * Every record of the world in `storage`, as world-file JSON; with `history`,
 * its change log too, which can hold text the writer has deleted.
 */
export function exportWorld(
  storage: StorageAdapter,
  options: { readonly history?: boolean } = {},
): ResultAsync<string, StorageError> {
  return options.history
    ? storage.versions
        .archive()
        .map(({ records, history }) => serializeWorldFile(records, history))
    : storage.dump().map((records) => serializeWorldFile(records));
}

/** A world as world-file JSON, without its model settings and their keys. */
export function serializeWorldFile(
  world: WorldRecords,
  past: WorldHistory | null = null,
): string {
  const { records, history } = withoutModelSettings(world, past);
  const { treeRecords, ...others } = records;
  // The key goes where older builds put it (see the top of this file).
  const rest = Object.fromEntries(
    Object.entries(others).flatMap(([name, held]) =>
      name === "requests"
        ? [
            [name, held],
            [SNAPSHOTS, []],
          ]
        : [[name, held]],
    ),
  );
  if (history !== null)
    return JSON.stringify({
      format: WORLD_FILE_FORMAT,
      version: worldFileVersion(records, history),
      records: { ...rest, treeRecords },
      history,
    });
  return JSON.stringify({
    format: WORLD_FILE_FORMAT,
    version: worldFileVersion(records),
    // `rest` keeps the order `records` lists its collections in, so a world
    // without trees gives the bytes it gave before there were any.
    records: treeRecords.length > 0 ? { ...rest, treeRecords } : rest,
  });
}

export interface ImportOptions {
  /**
   * Whether the story records `storage` already holds may be replaced: true
   * for records the writer didn't make, such as a new world's starter
   * folders (`holdsOnlyStarterRecords` in `story/wiki.ts`). By default none
   * may. Every other collection must be empty either way.
   */
  readonly replaceableStory?: (
    records: readonly StoredStoryRecord[],
  ) => boolean;
}

/**
 * Writes the world in `text` into `storage`, which must hold nothing but
 * story records `options.replaceableStory` accepts. The check and the write
 * are one atomic step (`StorageAdapter.restore`), and the story records the
 * file lacks are removed in it, so the world afterwards is exactly the
 * file's. Resolves with the records written.
 */
export function importWorld(
  storage: StorageAdapter,
  text: string,
  options: ImportOptions = {},
): ResultAsync<WorldRecords, WorldImportError> {
  const parsed = readWorldFile(text);
  if (parsed.isErr()) return errAsync(parsed.error);
  const { records, history } = parsed.value;
  return storage
    .restore(
      records,
      {
        ...(history ? { history } : {}),
        ...(options.replaceableStory
          ? { replaceableStory: options.replaceableStory }
          : {}),
      },
      { who: "writer", label: "importWorld" },
    )
    .map(() => records);
}

/** The records of a world file, checked. */
export const parseWorldFile = (
  text: string,
): Result<WorldRecords, WorldFileError> =>
  readWorldFile(text).map(({ records }) => records);

/** Reads and checks world-file JSON. */
export function readWorldFile(
  text: string,
): Result<WorldFileContents, WorldFileError> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (cause) {
    return err({
      kind: "invalid_world_file",
      path: "(root)",
      reason: `not JSON: ${cause instanceof Error ? cause.message : String(cause)}`,
    });
  }
  if (!isRecord(value) || value.format !== WORLD_FILE_FORMAT) {
    return invalid("format", `expected "${WORLD_FILE_FORMAT}"`);
  }
  const names = worldFileCollections(value.version);
  if (names === undefined) {
    return err({ kind: "unsupported_world_version", version: value.version });
  }
  const recorded = Number(value.version) >= RECORDED;
  const keys = checkKeys(
    value,
    ["format", "version", "records", ...(recorded ? ["history"] : [])],
    "",
  );
  if (keys.isErr()) return err(keys.error);
  const records = checkRecords(value.records, names);
  if (records.isOk()) {
    const required = worldFileVersion(records.value);
    if (required > 3 && Number(value.version) < required)
      return invalid(
        "version",
        required === 4
          ? "Scratchpad records require world file version 4"
          : required === 5
            ? "Trash records require world file version 5"
            : "New discussion scopes require world file version 6",
      );
  }
  return records.andThen((records) =>
    recorded
      ? checkHistory(value.history, "history").andThen((history) =>
          worldFileVersion(records, history) > Number(value.version)
            ? invalid(
                "version",
                "Merged worldlines require world file version 9",
              )
            : ok({ records, history }),
        )
      : ok({ records, history: null }),
  );
}

// ------------------------------------------------------------------ checks

const chapter = shape<OutlineChapter>({
  id: string,
  title: string,
  scenes: arrayOf(string),
});
const book = shape<OutlineBook>({
  id: string,
  title: string,
  chapters: arrayOf(chapter),
});

const documentShape = shape<StoredDocument>(
  {
    id: string,
    title: string,
    content: json,
    purpose: expect(
      (v) => v === undefined || v === SCRATCHPAD_PURPOSE,
      "expected world-scratchpad or absent",
    ),
    updatedAt: time,
  },
  ["purpose"],
);

const storyRecordShape = shape<StoredStoryRecord>({
  id: string,
  kind: string,
  data: json,
  updatedAt: time,
});

/** Each collection's record check and key. */
const COLLECTIONS: {
  readonly [Name in CollectionName]: {
    readonly check: Checker<CollectionRecords[Name]>;
    readonly key: (record: CollectionRecords[Name]) => string | number;
  };
} = {
  documents: {
    check: (value, path) =>
      documentShape(value, path).andThen((doc) =>
        doc.purpose === undefined || isScratchpadId(doc.id)
          ? ok(doc)
          : invalid(
              join(path, "purpose"),
              "only the reserved Scratchpad document can have a purpose",
            ),
      ),
    key: (record) => record.id,
  },
  worldEntries: {
    check: shape<WorldEntry>({
      documentId: string,
      facts: json,
      updatedAt: time,
    }),
    key: (record) => record.documentId,
  },
  annotations: {
    check: shape<AnnotationRecord>({
      id: string,
      documentId: string,
      kind: string,
      data: json,
      updatedAt: time,
    }),
    key: (record) => record.id,
  },
  requests: {
    check: shape<StoredRequest>({
      id: string,
      documentId: nullableString,
      request: json,
      createdAt: time,
    }),
    key: (record) => record.id,
  },
  outlines: {
    check: shape<StoredOutline>({
      id: string,
      books: arrayOf(book),
      updatedAt: time,
    }),
    key: (record) => record.id,
  },
  timelines: {
    check: shape<StoredTimeline>({
      id: string,
      timeline: json,
      updatedAt: time,
    }),
    key: (record) => record.id,
  },
  storyRecords: {
    check: (value, path) =>
      storyRecordShape(value, path).andThen((record) =>
        !validScratchpadOwnerKey(record.id, record.kind)
          ? invalid(join(path, "id"), "invalid Scratchpad owner key")
          : validTrashRecord(record)
            ? ok(record)
            : invalid(join(path, "id"), "invalid Trash identity"),
      ),
    key: (record) => record.id,
  },
  agentRecords: {
    check: discussionShape(
      shape<StoredAgentRecord>({
        id: string,
        sessionId: string,
        kind: string,
        data: json,
        updatedAt: time,
      }),
    ),
    key: (record) => record.id,
  },
  talkRecords: {
    check: discussionShape(
      shape<StoredTalkRecord>({
        id: string,
        topicId: string,
        kind: string,
        data: json,
        updatedAt: time,
      }),
    ),
    key: (record) => record.id,
  },
  treeRecords: {
    // Only the envelope: a kind or version this build doesn't know is kept.
    check: shape<StoredTreeRecord>({
      id: string,
      treeId: string,
      kind: string,
      data: json,
      updatedAt: time,
    }),
    key: (record) => record.id,
  },
};

/**
 * Checks one record of `name` the way import checks the records of a file:
 * exactly its storage fields, with the right types. For records that arrive
 * from elsewhere, such as from the sync backend (`src/sync/`).
 */
export function checkStoredRecord<Name extends CollectionName>(
  name: Name,
  value: unknown,
  path = "record",
): Result<CollectionRecords[Name], WorldFileError> {
  return COLLECTIONS[name].check(value, path);
}

function checkCollection<Name extends CollectionName>(
  name: Name,
  value: unknown,
): Check<CollectionRecords[Name][]> {
  const path = `records.${name}`;
  const { check, key } = COLLECTIONS[name];
  const records = arrayOf(check)(value, path);
  if (records.isErr()) return records;
  const seen = new Set<string | number>();
  for (const [i, record] of records.value.entries()) {
    const id = key(record);
    if (seen.has(id)) {
      return invalid(
        `${path}[${i}]`,
        `a second record with key ${JSON.stringify(id)}`,
      );
    }
    seen.add(id);
  }
  return records;
}

/** The records of a file holding the collections `names`; the rest are empty. */
function checkRecords(
  value: unknown,
  names: readonly CollectionName[],
): Check<WorldRecords> {
  if (!isRecord(value)) return invalid("records", "expected an object");
  const keys = checkKeys(value, [...names, SNAPSHOTS], "records");
  if (keys.isErr()) return err(keys.error);
  if (!Array.isArray(value[SNAPSHOTS]))
    return invalid(join("records", SNAPSHOTS), "expected an array");
  const records: Partial<Record<CollectionName, unknown[]>> = {};
  for (const name of COLLECTION_NAMES) {
    if (!names.includes(name)) {
      records[name] = [];
      continue;
    }
    const checked = checkCollection(name, value[name]);
    if (checked.isErr()) return err(checked.error);
    records[name] = checked.value;
  }
  // Every collection was filled above with its own record type.
  return ok(records as unknown as WorldRecords);
}

function discussionShape<T extends { kind: string; data: unknown }>(
  check: Checker<T>,
): Checker<T> {
  return (value, path) =>
    check(value, path).andThen((record) => {
      const problem = discussionVersionProblem(record.kind, record.data);
      return problem ? invalid(join(path, "data"), problem) : ok(record);
    });
}
