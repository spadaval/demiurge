/**
 * Brings one change from another version into the open one, as a change of its
 * own that `undoChange` can take back (docs/rebuild/history.md, "Bringing one
 * change across").
 *
 * It is a merge of three states, by the rule of `merge.ts`: the other version
 * as it was before the change, as it was after it, and the open version now.
 * The change goes in place where the two clash, and what it wrote over is
 * listed. This only adds to the open version's list. What the change had listed
 * in its own version stays that version's to settle.
 */
import type { ResultAsync } from "neverthrow";
import {
  type ChangeWhy,
  type HistoryChange,
  type HistoryEntry,
  type HistoryReader,
  LOGGED_COLLECTIONS,
  type LoggedCollectionName,
  type RecordChange,
} from "../storage/change-log";
import { recordedAs } from "../storage/origin";
import type { JsonValue, StorageAdapter } from "../storage/types";
import {
  broughtId,
  isBrought,
  reaches,
  rootOf,
  type VersionList,
  type WorldVersion,
} from "../storage/versions";
import {
  conflictName,
  conflictRecord,
  isConflictKey,
  joinTexts,
  type ListedText,
  readConflict,
  unitOfConflict,
} from "../sync/combine/conflicts";
import { rebase } from "../sync/combine/rebase";
import {
  changesBetween,
  type Held,
  isObject,
  nameOf,
  type RecordName,
  remember,
  replay,
  same,
  type World,
  worldOf,
} from "../sync/combine/world";
import { loadLogged } from "./bases";
import { listedMore, type Merged, mergeProblem, planBetween } from "./merge";
import { missingBlocks } from "./passages";
import { documentOf, namesOf, referencesOf, type StoryRow } from "./references";
import {
  defaultId,
  Halt,
  inQueues,
  listAgain,
  NOTHING_WRITTEN,
  permit,
  run,
  settled,
  take,
  type UndoError,
  type UndoHooks,
  undoState,
  writesOf,
} from "./undo";
import { gainedTalk, mergeable, worldOf as undoWorldOf } from "./world";

/** A change of a version that isn't open. */
export interface ChangeOf {
  readonly version: string;
  readonly change: string;
}

const blocked = (message: string) =>
  new Halt<UndoError>({ kind: "blocked", message });

// ------------------------------------------------------------------ The change

/** What a change did to its version, apart from whatever else was written. */
export interface Around {
  readonly before: World;
  /** `before` with the change alone. */
  readonly after: World;
  /** The version as it was right after the change, with everything in it. */
  readonly last: World;
}

const isPlain = ({ key }: { readonly key: string }) => !isConflictKey(key);
const plain = (world: World): World =>
  new Map([...world].filter(([, held]) => isPlain(held)));

/** One entry for all that leads from one state to another. */
const asEntry = (
  device: string,
  change: string,
  records: readonly RecordChange[],
): HistoryEntry => ({
  kind: "edit",
  device,
  seq: 1,
  change,
  version: device,
  at: 0,
  records,
  links: [],
});

const merge3 = (
  base: World,
  into: { readonly world: World; readonly entry: readonly [string, string] },
  from: { readonly world: World; readonly entry: readonly [string, string] },
) =>
  rebase(
    base,
    remember(base, [asEntry(...into.entry, changesBetween(base, into.world))]),
    [asEntry(...from.entry, changesBetween(base, from.world))],
    { compared: true },
  );

/**
 * What the change `isOf` tells of did, from `start`, the version as it was
 * right before its first entry. `entries` are the version's from there to the
 * change's last. Null when they don't lead on from `start`: something they
 * wrote over isn't in this device's log.
 *
 * Where something else was written between two of its entries, each part of the
 * change is brought onto the parts before it, by the same rule: that leaves out
 * what the others wrote, unless the change went on to write in it.
 */
export function aroundChange(
  start: World,
  entries: readonly HistoryEntry[],
  isOf: (entry: HistoryEntry) => boolean,
): Around | null {
  const before = plain(start);
  let world = start;
  let after: World | null = null;
  let part: World | null = null;
  const close = () => {
    if (part === null) return;
    const [was, is] = [plain(part), plain(world)];
    // By itself, as almost always, the change is just what the log says.
    after =
      after === null
        ? is
        : merge3(
            was,
            { world: after, entry: ["change", "before"] },
            { world: is, entry: ["change", "after"] },
          ).world;
    part = null;
  };
  for (const entry of entries) {
    if (entry.kind === "start") return null;
    const records = entry.records.filter(isMergeable);
    if (!isOf(entry)) close();
    else {
      for (const { collection, key, before, after, parts } of records) {
        const held = world.get(nameOf(collection, key));
        // The time alone agrees again after one more save here, though what
        // another device wrote in the other parts is still missing.
        if (
          (held?.at ?? null) !== before ||
          parts.some(
            ({ part, before }) => !same(held?.parts.get(part), before),
          ) ||
          // A deletion names every part, so one it doesn't was gone already.
          (after === null && held?.parts.size !== parts.length)
        )
          return null;
      }
      part ??= world;
    }
    world = replay(world, [{ records }]);
  }
  close();
  return after && { before, after, last: world };
}

/** What `mergeable` keeps of a state, for one record's change. */
function isMergeable({ collection, key }: RecordChange): boolean {
  const about = unitOfConflict(collection, key)?.collection ?? collection;
  return about !== "talkRecords" && about !== "agentRecords";
}

// ------------------------------------------------------------------ Bringing it

export interface BringInput {
  readonly around: Around;
  /** The change that is brought. */
  readonly from: ChangeOf;
  readonly into: World;
  readonly intoId: string;
  /** The change that brings it. The texts it writes over say they are its. */
  readonly change: string;
  readonly now: number;
}

/** What `into` says with the change in it. */
export function combineChange(input: BringInput): World {
  const { around, from, into, intoId, change, now } = input;
  const { world, conflicts } = merge3(
    around.before,
    { world: plain(into), entry: [intoId, change] },
    // Named as it always was, so that bringing it twice lists nothing twice.
    { world: around.after, entry: [from.version, from.change] },
  );
  const next = new Map(world);
  for (const [name, held] of into) if (!isPlain(held)) next.set(name, held);
  for (const conflict of conflicts) {
    const name = conflictName(conflict);
    const held = readConflict(next.get(name));
    const listed: readonly ListedText[] = held?.texts ?? [];
    const texts = joinTexts([], listed, conflict.texts);
    if (JSON.stringify(texts) === JSON.stringify(listed)) continue;
    const kept = conflict.kept ?? held?.kept;
    next.set(
      name,
      conflictRecord({ ...conflict, texts, ...(kept ? { kept } : {}) }, now),
    );
  }
  // A text that stood in place may have been taken off the list for that.
  const listings = [...next.values()].filter((held) => !isPlain(held));
  for (const [key, data] of listAgain(listings, into, next)) {
    const name = nameOf("annotations", key);
    const held = next.get(name) as Held;
    next.set(name, {
      ...held,
      at: now,
      parts: new Map(held.parts).set("data", data),
    });
  }
  return next;
}

/** Why the change can't go into `into`, or null when `merged` is sound. */
export function bringProblem(
  merged: World,
  into: World,
  { after, last }: Around,
): string | null {
  const problem = mergeProblem(merged, into, last);
  const had = linksIn(into);
  const [is, was, there] = [merged, into, after].map(danglingIn) as [
    ReadonlySet<string>,
    ReadonlySet<string>,
    ReadonlySet<string>,
  ];
  // What names nothing in either version is no worse for being brought.
  const lost = [...is].filter((link) => !was.has(link) && !there.has(link));
  if (lost.some((link) => had.has(targetOf(link))))
    return "This version still uses something that change takes out, so nothing was changed.";
  const owned = ownedIn(merged);
  const loose = [...ownedIn(after)].some(
    (name) => merged.has(name) && !into.has(name) && !owned.has(name),
  );
  if (lost.length > 0 || loose)
    return "That change builds on something this version doesn't have, so nothing was changed. Bring in the change that made it first.";
  return (
    problem &&
    `With that change, this version would hold something Demiurge can't open, so nothing was changed. It may build on a change that isn't here. (${problem})`
  );
}

const rowsIn = (world: World): StoryRow[] =>
  [...world.values()].flatMap(({ collection, key, parts }) => {
    if (collection !== "storyRecords") return [];
    const fields = [...parts].flatMap(([part, value]) =>
      part.startsWith("data:") ? [[part.slice("data:".length), value]] : [],
    );
    const data: JsonValue = parts.get("data") ?? Object.fromEntries(fields);
    return [{ id: key, kind: String(parts.get("field:kind")), data }];
  });

/** The documents that are a scene's or an article's prose. */
const ownedIn = (world: World): ReadonlySet<RecordName> =>
  new Set(
    rowsIn(world).flatMap((row) => {
      const document = row.kind === "trash" ? null : documentOf(row);
      return document === null ? [] : [nameOf("documents", document)];
    }),
  );

const linkTo = (by: string, target: string) => JSON.stringify([by, target]);
const targetOf = (link: string) => (JSON.parse(link) as string[])[1] as string;

/** Everything in a world that something can name. */
function linksIn(world: World): ReadonlySet<string> {
  const names = new Set(
    rowsIn(world).flatMap((row) => namesOf(row).map((name) => `story/${name}`)),
  );
  for (const [name, { collection, key, parts }] of world) {
    if (collection !== "documents") continue;
    names.add(name);
    for (const part of parts.keys())
      if (part.startsWith("block:")) names.add(`${key}/${part}`);
  }
  return names;
}

/** What names something that isn't there, as `linkTo` has it. */
function danglingIn(world: World): ReadonlySet<string> {
  const names = linksIn(world);
  const found = new Set<string>();
  const see = (by: string, target: string) => {
    if (!names.has(target)) found.add(linkTo(by, target));
  };
  for (const row of rowsIn(world)) {
    const { records, documents } = referencesOf(row);
    for (const id of records) see(row.id, `story/${id}`);
    const own = documentOf(row);
    for (const id of own === null ? documents : [...documents, own])
      see(row.id, nameOf("documents", id));
  }
  for (const [name, { collection, key, parts }] of world) {
    if (collection === "worldEntries") see(name, nameOf("documents", key));
    if (collection !== "annotations" || isConflictKey(key)) continue;
    const document = parts.get("field:documentId");
    if (typeof document !== "string" || document === "") continue;
    see(name, nameOf("documents", document));
    const text = world.get(nameOf("documents", document));
    if (!text) continue;
    for (const [passage, blocks] of missingBlocks(parts, text.parts))
      for (const block of blocks)
        found.add(linkTo(`${name}/${passage}`, `${document}/block:${block}`));
  }
  return found;
}

// ------------------------------------------------------------------ In storage

/**
 * Whether bringing a change is worth offering, by what a list has of it. The
 * rest is found out when it is brought.
 */
export const isOffered = ({
  id,
  who,
  label,
}: Pick<HistoryChange, "id" | "who" | "label">): boolean => {
  const root = rootOf(id);
  if (who === "app") return false;
  return root === id
    ? isBrought(id) || !reaches(id, label)
    : !isBrought(root) && !root.startsWith("world/");
};

/** Why a change is of a kind that can't be brought; null when it can. */
async function kindProblem(
  storage: Pick<StorageAdapter, "history">,
  { version, change }: ChangeOf,
  entries: readonly HistoryEntry[],
  { who, label }: HistoryChange,
): Promise<string | null> {
  if (entries.some(({ kind }) => kind !== "edit"))
    return "That is where a version was started or opened, and not a change to bring in.";
  if (who === "app")
    return "Demiurge made that change to keep its own records, so there is nothing to bring in.";
  const root = rootOf(change);
  const first =
    root === change
      ? { label }
      : (await take(loadLogged(storage, root, version))).made;
  // Brought once, it is an edit there like any other. Undoing that isn't.
  if (!isBrought(change) && (!first || reaches(root, first.label)))
    return "That change put an earlier or another state in place, or took one back. It can't be brought in by itself.";
  return null;
}

/** A change where it was made, as the log of that version has it. */
interface Made {
  readonly from: ChangeOf;
  readonly source: WorldVersion;
  readonly entries: readonly HistoryEntry[];
  readonly made: HistoryChange;
}

/**
 * The change that a brought one is a copy of, in the version it was made in.
 * The copy's own "before" is what it wrote over there, which the change never
 * meant to replace: by that, the same text elsewhere would go unlisted.
 */
async function originalOf(
  storage: Pick<StorageAdapter, "history">,
  { fromVersion: version, fromChange: change }: ChangeWhy,
  { active, versions }: VersionList,
): Promise<Made> {
  const source = versions.find(({ id }) => id === version);
  if (version === active && change !== undefined) {
    const { undone } = await take(undoState(storage, change));
    throw blocked(
      undone
        ? "That change was made in this version and undone here. Use Redo beside it instead."
        : "That change was made in this version, so it is already here.",
    );
  }
  if (source && change !== undefined) {
    const { entries, made } = await take(
      loadLogged(storage, change, source.id),
    );
    if (made)
      return { from: { version: source.id, change }, source, entries, made };
  }
  throw blocked(
    "That change was brought from another version, and this device's history doesn't have it there, so nothing was brought in.",
  );
}

/** Every entry of `version` from `first` to `last`, whoever made it. */
async function entriesFrom(
  history: HistoryReader,
  version: string,
  first: number,
  last: number,
): Promise<HistoryEntry[]> {
  const found: HistoryEntry[] = [];
  for (let after = first - 1; after < last; ) {
    const page = await take(history.log({ after, limit: 500 }));
    const end = page.at(-1);
    if (!end) break;
    for (const entry of page)
      if (entry.version === version && entry.seq <= last) found.push(entry);
    after = end.seq;
  }
  return found;
}

/** What the log says a change did; null when it can't tell. */
async function loadAround(
  history: HistoryReader,
  { version, change }: ChangeOf,
  { firstSeq, lastSeq }: Pick<HistoryChange, "firstSeq" | "lastSeq">,
): Promise<Around | null> {
  const start = await take(history.worldAt({ version, seq: firstSeq - 1 }));
  return (
    start &&
    aroundChange(
      worldOf(mergeable(start)),
      await entriesFrom(history, version, firstSeq, lastSeq),
      (entry) => entry.change === change,
    )
  );
}

const NOTHING_NEW: Merged = {
  outcome: "already",
  change: null,
  stayed: [],
  written: NOTHING_WRITTEN,
  listed: 0,
};

/**
 * Brings one change of another version into the open one, whole. The other
 * version isn't changed. What comes of it has the change's author and request
 * and says where it came from (`ChangeWhy`). One that was itself brought is
 * brought from where it was made.
 */
export function bringChange(
  storage: StorageAdapter,
  asked: ChangeOf,
  hooks: UndoHooks = {},
): ResultAsync<Merged, UndoError> {
  const now = hooks.now?.() ?? Date.now();
  const blankId = (hooks.newId ?? defaultId)();
  const change = broughtId(blankId, asked.change);
  /** What this call wrote, should storage lose the answer. */
  let tried: Merged | null = null;
  const attempt = (current: StorageAdapter) =>
    run(async (): Promise<Merged> => {
      const { history, versions } = current;
      if (tried && (await take(history.entries(change))).length > 0)
        return tried;
      const list = await take(versions.list());
      const chosen = list.versions.find(({ id }) => id === asked.version);
      if (!chosen) throw blocked("That version isn't there any more.");
      if (chosen.id === list.active)
        throw blocked("That change was made in the version that is open.");
      const found = await take(
        loadLogged(current, asked.change, asked.version),
      );
      if (found.entries.length === 0)
        throw new Halt<UndoError>({ kind: "no_change", change: asked.change });
      if (!found.made) return NOTHING_NEW;
      const refused = await kindProblem(
        current,
        asked,
        found.entries,
        found.made,
      );
      if (refused !== null) throw blocked(refused);
      const { from, source, entries, made } = isBrought(asked.change)
        ? await originalOf(current, found.made.why, list)
        : { ...found, made: found.made, from: asked, source: chosen };

      const around = await loadAround(history, from, made);
      if (!around)
        throw blocked(
          "This device's history can't tell what was there before that change, so nothing was brought in.",
        );
      const live = await take(versions.state(list.active));
      const theirs = await take(versions.state(source.id));
      if (live === null || theirs === null)
        throw new Error("a version has no records");
      const into = worldOf(mergeable(live));
      const merged = combineChange({
        around,
        from,
        into,
        intoId: list.active,
        change,
        now,
      });
      const problem = bringProblem(merged, into, around);
      if (problem !== null) throw blocked(problem);

      const { writes, written } = await writesOf(
        settled({ records: planBetween(into, merged), stayed: [] }, blankId),
        undoWorldOf(live),
        now,
      );
      for (const record of gainedTalk(
        live.talkRecords,
        talkOf(theirs.talkRecords, entries, made.why),
        source,
      ))
        writes.push({ kind: "saveTalkRecord", record });
      if (writes.length === 0) return NOTHING_NEW;
      permit(written, hooks);
      tried = {
        outcome: "undone",
        change,
        stayed: [],
        written,
        listed: listedMore(into, merged),
      };
      // It takes nothing back itself, whatever the change did.
      const { undoes: _, ...why } = made.why;
      await take(
        recordedAs(current, {
          who: made.who,
          ...(made.label === null ? {} : { label: made.label }),
          change,
          why: { ...why, fromVersion: source.id, fromChange: from.change },
        }).batch(writes),
      );
      return tried;
    });
  return inQueues(
    storage,
    new Set<LoggedCollectionName>(LOGGED_COLLECTIONS),
    attempt,
  );
}

/**
 * The conversations a change belongs to: those it wrote in, the one it says it
 * is from, and the one its agent was answering. As they are now, so that none
 * comes across halfway through an answer.
 */
function talkOf<
  Talk extends {
    readonly topicId: string;
    readonly kind: string;
    readonly data: unknown;
  },
>(
  records: readonly Talk[],
  entries: readonly HistoryEntry[],
  { topic, session }: ChangeWhy,
): readonly Talk[] {
  const wrote = new Set(
    entries.flatMap((entry) =>
      entry.records.flatMap(({ collection, key }) =>
        collection === "talkRecords"
          ? [key.replace(/\/(topic|message\/\d+)$/, "")]
          : [],
      ),
    ),
  );
  if (topic !== undefined) wrote.add(topic);
  for (const { topicId, kind, data } of records)
    if (
      session !== undefined &&
      kind === "topic" &&
      isObject(data) &&
      data.session === session
    )
      wrote.add(topicId);
  return records.filter(({ topicId }) => wrote.has(topicId));
}
