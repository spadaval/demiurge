/**
 * What clashed between devices, and the two ways to end it
 * (`docs/rebuild/sync.md`, "Conflicts"). A conflict is a record like any
 * other, so either way ends it on every device.
 */
import { ok, type ResultAsync } from "neverthrow";
import { EMPTY_STATE, type LoggedCollectionName } from "~/storage/change-log";
import { recordedAs } from "~/storage/origin";
import type {
  AnnotationRecord,
  StorageAdapter,
  StorageError,
  StoredTalkRecord,
} from "~/storage/types";
import type { RecordName, RecordPlan } from "~/undo/plan";
import {
  defaultId,
  Halt,
  inQueues,
  NOTHING_WRITTEN,
  permit,
  run,
  settled,
  take,
  type UndoError,
  type UndoHooks,
  type Undone,
  writesOf,
} from "~/undo/undo";
import { worldOf as undoWorldOf } from "~/undo/world";
import {
  CONFLICT_KIND,
  type Conflict,
  conflictName,
  openPart,
  readConflict,
  type Text,
} from "./combine/conflicts";
import { combinedProblem } from "./combine/loads";
import { openConflict, placeOf } from "./combine/merge";
import { settle } from "./combine/settle";
import {
  changesBetween,
  nameOf,
  recordOf,
  type World,
  worldOf,
} from "./combine/world";

export type { Conflict, ListedText, Text } from "./combine/conflicts";

export interface OpenConflict {
  /** The ID of its record. */
  readonly id: string;
  readonly conflict: Conflict;
  /** What is in place now; null when the record it was in is gone. */
  readonly now: Text | null;
}

/**
 * The conflicts to settle. One that lists only that something was deleted
 * needs nothing more once it is gone.
 */
export const listConflicts = (
  storage: StorageAdapter,
): ResultAsync<readonly OpenConflict[], StorageError> =>
  storage.annotations.list().andThen((annotations) => {
    if (!annotations.some(({ kind }) => kind === CONFLICT_KIND)) return ok([]);
    return storage.versions
      .list()
      .andThen(({ active }) => storage.versions.state(active))
      .map((state) => {
        const world = state ? worldOf(state) : new Map();
        return [...world.values()].flatMap((held): OpenConflict[] => {
          const conflict = openConflict(held, world);
          if (conflict === null) return [];
          const now = placeOf(conflict, world);
          const gone = now === null || "gone" in now;
          return gone && conflict.texts.every((text) => "gone" in text)
            ? []
            : [{ id: held.key, conflict, now }];
        });
      });
  });

/** The conflicts in the prose or title of one document. */
export const conflictsOf = (
  storage: Pick<StorageAdapter, "annotations">,
  document: string,
): ResultAsync<readonly Conflict[], StorageError> =>
  storage.annotations
    .listForDocument(document)
    .map((annotations) => annotations.flatMap((record) => read(record) ?? []));

const read = (record: AnnotationRecord): Conflict | null => {
  if (record.kind !== CONFLICT_KIND) return null;
  const [held] = worldOf({ ...EMPTY_STATE, annotations: [record] }).values();
  const conflict = readConflict(held);
  return conflict && openPart(conflict, false);
};

/**
 * Ends a conflict: `text`, one of those it lists, goes in place of what is
 * there, or nothing changes when it is null. The record stays and says how each
 * text ended. One already ended somewhere else is left so. Open editors have to be held, as for an undo (`UndoHooks`).
 */
export function settleConflict(
  storage: StorageAdapter,
  conflict: Conflict,
  text: Text | null,
  hooks: UndoHooks = {},
): ResultAsync<Undone, UndoError> {
  const now = hooks.now?.() ?? Date.now();
  const id = (hooks.newId ?? defaultId)();
  const outcome = (outcome: Undone["outcome"], written = NOTHING_WRITTEN) => ({
    outcome,
    change: outcome === "undone" ? id : null,
    stayed: [],
    written,
  });
  let tried: Undone | null = null;
  const attempt = (current: StorageAdapter) =>
    run(async (): Promise<Undone> => {
      if (tried && (await take(current.history.entries(id))).length > 0)
        return tried;
      const { active } = await take(current.versions.list());
      const live = await take(current.versions.state(active));
      if (live === null) throw new Error("the open version has no records");
      const world = worldOf(live);
      const held = world.get(conflictName(conflict));
      if (!held || !openConflict(held, world)) return outcome("already");
      const next = settle(world, conflict, text, now);
      // Its place is gone, or something else still needs what is there.
      if (next === null)
        throw new Halt<UndoError>({ kind: "refused", reason: "missing" });
      if (combinedProblem(next, world, world))
        throw new Halt<UndoError>({ kind: "refused", reason: "unreadable" });

      const records = new Map<RecordName, RecordPlan>();
      const talk: StoredTalkRecord[] = [];
      for (const { collection, key } of changesBetween(world, next)) {
        const name = nameOf(collection, key);
        const json = (of: World) => {
          const held = of.get(name);
          return held && recordOf(held);
        };
        const after = json(next);
        if (collection === "talkRecords") {
          // Nothing in the app deletes a discussion.
          if (after === undefined)
            throw new Halt<UndoError>({ kind: "refused", reason: "needed" });
          talk.push(after as unknown as StoredTalkRecord);
        } else
          records.set(name, {
            collection,
            key,
            created: false,
            current: json(world),
            next: after,
          });
      }
      const { writes, written } = await writesOf(
        settled({ records, stayed: [] }, id),
        undoWorldOf(live),
        now,
      );
      for (const record of talk)
        writes.push({ kind: "saveTalkRecord", record });
      permit(written, hooks);
      tried = outcome("undone", written);
      await take(
        recordedAs(current, {
          who: "writer",
          label: text ? "takeConflictText" : "dismissConflict",
          change: id,
        }).batch(writes),
      );
      return tried;
    });
  return inQueues(
    storage,
    new Set<LoggedCollectionName>([conflict.collection, "annotations"]),
    attempt,
  );
}
