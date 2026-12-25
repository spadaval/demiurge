/**
 * Takes the whole world to a moment, or makes another version Main's text, as
 * one change that `undoChange` can take back (docs/rebuild/history.md,
 * "Worldlines"). What the world should be is read from the log in the step that
 * writes, so nothing can be written between the two.
 *
 * Conversations, requests and agent sessions are never taken away: they are
 * what was said and asked, and the text may still name them.
 */
import { err, ok, type Result, ResultAsync } from "neverthrow";
import { branchesAnnotationId } from "../app/passages-model";
import {
  EMPTY_STATE,
  joinRecord,
  LOGGED_COLLECTIONS,
  type LoggedCollectionName,
  splitRecord,
  type WorldState,
} from "../storage/change-log";
import { syncedKey } from "../storage/internal";
import { recordedAs } from "../storage/origin";
import type {
  BatchWrite,
  StorageAdapter,
  StorageError,
  StoredTalkRecord,
} from "../storage/types";
import {
  displayWorldlineName,
  MAIN,
  type VersionList,
} from "../storage/versions";
import { storyFromRecords } from "../story/store";
import { trashedDocuments } from "../story/trash";
import { isConflictKey, unitOfConflict } from "../sync/combine/conflicts";
import {
  type World as CombineWorld,
  stateOfWorld,
  worldOf as worldIn,
} from "../sync/combine/world";
import {
  messageRecord,
  messageRecordId,
  readTopic,
  type TalkMessage,
  type Topic,
  topicRecord,
} from "../talk/records";
import { agreedBase, withSettledByBoth } from "./agreed";
import { doubtBases, type ReachingLabel, reachOfRestore } from "./bases";
import { readingsBack } from "./passages";
import {
  type RecordName,
  type RecordPlan,
  recordName,
  sameRecord,
  type UndoPlan,
  undoable,
} from "./plan";
import {
  defaultId,
  Halt,
  inQueues,
  listedAgain,
  permit,
  readable,
  run,
  settled,
  take,
  trashedRecord,
  type UndoError,
  type UndoHooks,
  type Undone,
  type World,
  wholeId,
  writesOf,
} from "./undo";

/** A version as it was right after one entry. */
export interface WorldMoment {
  readonly version: string;
  readonly seq: number;
}

/** Takes the open version back to a moment, of itself or of another. */
export const restoreWorld = (
  storage: StorageAdapter,
  moment: WorldMoment,
  hooks: UndoHooks = {},
): ResultAsync<Undone, UndoError> =>
  becomes(
    storage,
    {
      label: "restoreWorld",
      target: (current) => take(current.history.worldAt(moment)),
      // Alternatives made since are choices the writer still has.
      keepAlternatives: true,
      talk: () => [],
      bases(list, { records, then }) {
        const held = new Map(
          LOGGED_COLLECTIONS.flatMap((collection) =>
            then[collection].map((record) => [
              recordName(collection, syncedKey(collection, record)),
              record as unknown,
            ]),
          ),
        );
        const seq = moment.version === list.active ? moment.seq : null;
        return doubtBases(
          list,
          reachOfRestore(seq, records.values(), (...of) =>
            held.get(recordName(...of)),
          ),
        );
      },
    },
    hooks,
  );

/**
 * Makes Main say what version `id` says now. Main has to be the open one.
 * Its own conversations stay, and it gains the version's.
 */
export const makeMain = (
  storage: StorageAdapter,
  id: string,
  hooks: UndoHooks = {},
): ResultAsync<Undone, UndoError> =>
  becomes(
    storage,
    {
      label: "useAsMain",
      async target(current) {
        const { active, versions } = await take(current.versions.list());
        if (active !== MAIN)
          throw new Halt<UndoError>({
            kind: "blocked",
            message: "Switch to Prime first.",
          });
        const name = versions.find((version) => version.id === id)?.name;
        const state = await take(current.versions.state(id));
        if (state === null || name === undefined) return null;
        const bases = (await take(current.versions.bases(id))) ?? [];
        const live = await take(current.versions.state(active));
        const [now, then] = [live ?? state, state].map((each) =>
          worldIn(mergeable(each)),
        ) as [CombineWorld, CombineWorld];
        const base = withSettledByBoth(
          agreedBase(
            bases.map((each) => worldIn(mergeable(each))),
            [now, then],
          ),
          [now, then],
        );
        const agreed = stateOfWorld(base).annotations.filter((record) =>
          isConflictKey(record.id),
        );
        return { ...state, from: { id, name }, agreed };
      },
      keepAlternatives: false,
      talk: (now, then) =>
        gainedTalk(now.talkRecords, then.talkRecords, then.from),
      // The two agree, as after a merge. Nothing else had a part in what Main
      // says now. The bases they had before stay as they are: they count only
      // once this one is in doubt, and Main is then back to where they stood.
      bases(list, { records, change, then: { agreed } }) {
        const versions = list.versions.filter((version) => version.id !== id);
        const writes = doubtBases({ ...list, versions }, "unknown");
        // The state is Main's and not the version's: a passage that names text
        // that is gone isn't copied, and in the base it would look deleted by
        // Main. Conflicts stay as they are in both, so what the two last had
        // in common of those is still what it was.
        if (list.sources[id] === list.active) {
          const now = stateIn(records);
          const annotations = [...now.annotations, ...agreed];
          const state = { ...now, annotations };
          writes.push({ kind: "saveBase", version: id, change, state });
        }
        return writes;
      },
    },
    hooks,
  );

/** Main and the version agree as of now, so its changes count from here. */
export const countFromHere = (
  storage: StorageAdapter,
  id: string,
): ResultAsync<void, StorageError> =>
  storage.sync
    .place()
    .andThen(({ last }) => storage.versions.edit(id, { base: last }));

/** More of Main's changes than this are said to be many. */
export const COUNTED = 100;

/**
 * How often Main has changed since entry `base`, up to `COUNTED` + 1. What the
 * app did, switches, and what was only said in a conversation don't count:
 * using a version as Main replaces none of those.
 */
export function mainChangesSince(
  storage: Pick<StorageAdapter, "history">,
  base: number,
): ResultAsync<number, StorageError> {
  const count = async (): Promise<Result<number, StorageError>> => {
    let found = 0;
    let before: number | undefined;
    while (found <= COUNTED) {
      const page = await storage.history.changes({
        version: MAIN,
        ...(before === undefined ? {} : { before }),
      });
      if (page.isErr()) return err(page.error);
      for (const change of page.value.changes) {
        if (change.lastSeq <= base) return ok(found);
        if (change.who === "app") continue;
        const entries = await storage.history.entries(change.id, MAIN);
        if (entries.isErr()) return err(entries.error);
        if (
          entries.value.some(
            ({ seq, records }) =>
              seq > base &&
              records.some(({ collection, key }) => undoable(collection, key)),
          )
        )
          found++;
      }
      if (page.value.next === null) break;
      before = page.value.next;
    }
    return ok(Math.min(found, COUNTED + 1));
  };
  return new ResultAsync(count());
}

/**
 * What a merge combines of a version. Conversations are added to and never
 * combined, and what the app keeps for itself stays with each version.
 */
export function mergeable(state: WorldState): WorldState {
  return {
    ...state,
    talkRecords: [],
    agentRecords: [],
    annotations: state.annotations.filter(({ id }) => {
      const about = unitOfConflict("annotations", id)?.collection;
      return about !== "talkRecords" && about !== "agentRecords";
    }),
  };
}

interface Becoming<Target extends WorldState> {
  readonly label: ReachingLabel;
  /** What the world should say; null when the log doesn't have it. */
  target(current: StorageAdapter): Promise<Target | null>;
  /** Passages keep the versions they have now, beside the older ones. */
  readonly keepAlternatives: boolean;
  /** Conversations to add. */
  talk(now: WorldState, then: Target): readonly StoredTalkRecord[];
  /** What becomes of the bases of merges, even when no record changes. */
  bases(
    list: VersionList,
    made: {
      readonly change: string;
      /** Every record that undo may touch, as it was and as it will be. */
      readonly records: UndoPlan["records"];
      readonly then: Target;
    },
  ): readonly BatchWrite[];
}

function becomes<Target extends WorldState>(
  storage: StorageAdapter,
  { label, target, keepAlternatives, talk, bases }: Becoming<Target>,
  hooks: UndoHooks,
): ResultAsync<Undone, UndoError> {
  const now = hooks.now?.() ?? Date.now();
  const id = (hooks.newId ?? defaultId)();
  const change = wholeId(id);
  /** What this call wrote, should storage lose the answer. */
  let tried: Undone | null = null;
  const attempt = (current: StorageAdapter) =>
    run(async (): Promise<Undone> => {
      if (tried && (await take(current.history.entries(change))).length > 0)
        return tried;
      const then = await target(current);
      if (then === null)
        throw new Halt<UndoError>({
          kind: "blocked",
          message: "The history doesn't have that moment.",
        });
      const list = await take(current.versions.list());
      const live = await take(current.versions.state(list.active));
      if (live === null) throw new Error("the open version has no records");
      const plan = settled(
        { records: planOf(live, then, now, keepAlternatives), stayed: [] },
        id,
      );
      if (
        [...plan.records.values()].some(
          (record) => record.next !== record.current && !readable(record),
        ) ||
        storyFromRecords([...then.storyRecords]).isErr()
      )
        throw new Halt<UndoError>({ kind: "refused", reason: "unreadable" });
      const { writes, written } = await writesOf(plan, worldOf(live), now);
      const said = talk(live, then);
      for (const record of said)
        writes.push({ kind: "saveTalkRecord", record });
      for (const record of listedAgain(live.annotations, plan, now))
        writes.push({ kind: "saveAnnotation", record });
      const wrote = writes.length > 0;
      writes.push(...bases(list, { change, records: plan.records, then }));
      if (wrote) permit(written, hooks);
      const done: Undone = wrote
        ? { outcome: "undone", change, stayed: [], written }
        : { outcome: "already", change: null, stayed: [], written };
      if (wrote) tried = done;
      if (writes.length > 0)
        await take(
          recordedAs(current, { who: "writer", label, change }).batch(writes),
        );
      return done;
    });
  return inQueues(storage, new Set(LOGGED_COLLECTIONS), attempt);
}

const stateIn = (records: UndoPlan["records"]): WorldState => {
  const state = structuredClone(EMPTY_STATE) as unknown as Record<
    LoggedCollectionName,
    unknown[]
  >;
  for (const { collection, next } of records.values())
    if (next !== undefined) state[collection].push(next);
  // Each is what `joinRecord` or storage gave.
  return state as unknown as WorldState;
};

/** Every record as it is and as it should be, but for what undo never touches. */
function planOf(
  live: WorldState,
  then: WorldState,
  now: number,
  keepAlternatives: boolean,
): Map<RecordName, RecordPlan> {
  const records = new Map<RecordName, RecordPlan>();
  for (const collection of LOGGED_COLLECTIONS) {
    const keyed = (state: WorldState) =>
      new Map<string, unknown>(
        state[collection].map((record) => [
          syncedKey(collection, record),
          record,
        ]),
      );
    const [was, is] = [keyed(then), keyed(live)];
    if (collection === "annotations")
      passagesOf(was, is, then, now, keepAlternatives);
    for (const key of new Set([...is.keys(), ...was.keys()])) {
      if (!undoable(collection, key)) continue;
      const current = is.get(key);
      const older = was.get(key);
      const next =
        older === undefined
          ? undefined
          : sameRecord(collection, current, older)
            ? current
            : joinRecord(collection, key, now, splitRecord(collection, older));
      records.set(recordName(collection, key), {
        collection,
        key,
        created: false,
        current,
        next,
      });
    }
  }
  return records;
}

/**
 * Puts in `was` the passages each document should have: every one names text
 * that is in the document as it will be.
 */
function passagesOf(
  was: Map<string, unknown>,
  is: ReadonlyMap<string, unknown>,
  then: WorldState,
  now: number,
  keepAlternatives: boolean,
): void {
  for (const document of then.documents) {
    const key = branchesAnnotationId(document.id);
    const older = splitRecord("annotations", was.get(key));
    const parts = readingsBack(
      older,
      keepAlternatives ? splitRecord("annotations", is.get(key)) : new Map(),
      splitRecord("documents", document),
    );
    if (parts.size > 0)
      was.set(key, joinRecord("annotations", key, now, parts));
  }
}

/** What `writesOf` needs to know of a world, when the plan names all it touches. */
export function worldOf(live: WorldState): World {
  const story = storyFromRecords([...live.storyRecords]);
  if (story.isErr())
    throw new Halt<UndoError>({
      kind: "invalid_story",
      message: story.error.message,
    });
  return {
    records: new Map(),
    story: new Map(live.storyRecords.map((record) => [record.id, record])),
    trashed: trashedDocuments(story.value),
    trash: (story.value.trash ?? []).map(trashedRecord),
    entries: new Map(live.worldEntries.map((e) => [e.documentId, e])),
    documents: new Set(live.documents.map((document) => document.id)),
    // Every annotation is in the plan by itself.
    annotations: [],
    trees: [],
  };
}

// ------------------------------------------------------------------ Conversations

type Source = { readonly id: string; readonly name: string };

/**
 * What Main's conversations gain from a version's. One Main doesn't have is
 * added, and one that only went on in the version goes on in Main. One that
 * went on in both is added beside Main's, so neither loses a word.
 */
export function gainedTalk(
  now: readonly StoredTalkRecord[],
  then: readonly StoredTalkRecord[],
  from: Source,
): readonly StoredTalkRecord[] {
  const has = byTopic(now);
  const added: StoredTalkRecord[] = [];
  for (const [id, theirs] of byTopic(then)) {
    const ours = has.get(id);
    if (!ours) {
      added.push(...theirs.values());
      continue;
    }
    const at = `${id}/topic`;
    const fresh = [...theirs].filter(
      ([key, record]) => key !== at && !same(ours.get(key), record),
    );
    if (fresh.length === 0) continue;
    const mine = topicIn(ours, at);
    const other = topicIn(theirs, at);
    // One the app can't read is left where it is: the version still has it.
    if (!mine || !other) continue;
    if (fresh.every(([key]) => !ours.has(key))) {
      const { pending: _, ...rest } = other;
      added.push(
        topicRecord({
          ...rest,
          title: mine.title,
          status: mine.status,
          closedAt: mine.closedAt,
        }),
        ...fresh.map(([, record]) => record),
      );
      continue;
    }
    // Named by where it came from, so using the version again adds to it.
    const copy = `${id}~${from.id.slice(0, 8)}`;
    const held = has.get(copy);
    const topic: Topic = {
      ...other,
      id: copy,
      title: `${other.title} (from ${displayWorldlineName(from)})`,
      // The agent goes on in Main's conversation. This one is for reading,
      // and a new question in it starts a session of its own.
      session: null,
      answered: 0,
    };
    delete topic.pending;
    const records = [
      topicRecord(topic),
      ...[...theirs].flatMap(([key, record]) => {
        if (key === at) return [];
        const message = record.data as unknown as TalkMessage;
        return [
          messageRecord({
            ...message,
            id: messageRecordId(copy, message.index),
            topic: copy,
          }),
        ];
      }),
    ];
    if (records.some((record) => !same(held?.get(record.id), record)))
      added.push(...records);
  }
  return added;
}

const same = (a: StoredTalkRecord | undefined, b: StoredTalkRecord) =>
  sameRecord("talkRecords" satisfies LoggedCollectionName, a, b);

const byTopic = (records: readonly StoredTalkRecord[]) => {
  const topics = new Map<string, Map<string, StoredTalkRecord>>();
  for (const record of records) {
    const of = topics.get(record.topicId) ?? new Map();
    topics.set(record.topicId, of.set(record.id, record));
  }
  return topics;
};

const topicIn = (
  records: ReadonlyMap<string, StoredTalkRecord>,
  key: string,
): Topic | null => {
  const record = records.get(key);
  return record ? readTopic(record).unwrapOr(null) : null;
};
