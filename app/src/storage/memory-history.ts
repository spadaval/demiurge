/** The change log of `createMemoryStorage`: `indexeddb-history.ts` in arrays. */
import {
  type ChangeMade,
  type ChangeOrigin,
  composeEntry,
  createReplay,
  documentSubject,
  EMPTY_STATE,
  type EntryDraft,
  type HistoryChange,
  type HistoryEntry,
  type HistoryPage,
  type HistoryQuery,
  type LineStep,
  type LoggedCollectionName,
  NO_MARK,
  newChangeId,
  receiveEntry,
  recordSubject,
  replayRecord,
  subjectOf,
  type WorldState,
} from "./change-log";
import { syncedKey } from "./internal";
import {
  checkRebased,
  documentsIn,
  type EntryDetails,
  type RebasedEntries,
  type ReceivedEntries,
  touchesOf,
} from "./sync-store";
import type { CollectionRecords } from "./types";
import {
  cleanName,
  type LogArchive,
  listVersions,
  MAIN,
  mainVersion,
  type NamedMoment,
  type NewMoment,
  NO_MOMENT,
  NO_VERSION,
  ONE_VERSION,
  type VersionList,
  VersionProblem,
  type WorldHistory,
} from "./versions";

/** In-memory storage has no Versions, so it is always this one. */
export const MEMORY_VERSION = MAIN;

/** What this device holds of another device's log. */
interface OtherLog {
  readonly entries: Map<number, HistoryEntry>;
  /** By version and ID (`changeKey`). */
  readonly changes: Map<string, HistoryChange>;
  readonly starts: Map<number, WorldState>;
}
const changeKey = (version: string, id: string) => `${version}\n${id}`;

export function createMemoryHistory() {
  let device = newChangeId();
  /** Earlier parts of this log, under IDs it gave up (`LineStep`). */
  let line: LineStep[] = [];
  const others = new Map<string, OtherLog>();
  const entries: HistoryEntry[] = [];
  const changes = new Map<string, HistoryChange>();
  /** The last entry of each change to touch a subject, oldest first. */
  const touches = new Map<string, Map<string, number>>();
  const starts = new Map<number, WorldState>();
  const met = (version = MEMORY_VERSION) => version === MEMORY_VERSION;

  const add = (
    draft: EntryDraft,
    origin: ChangeOrigin,
    documentOf: (annotation: string) => string | undefined,
    state?: WorldState,
  ): void => {
    const latest =
      origin.burst &&
      [
        ...(touches.get(documentSubject(origin.burst.document))?.keys() ?? []),
      ].at(-1);
    const { entry, change, subjects } = composeEntry(
      draft,
      origin,
      {
        device,
        seq: entries.length + 1,
        named: changes.get(origin.change ?? ""),
        latest: changes.get(latest ?? ""),
      },
      documentOf,
    );
    entries.push(structuredClone(entry));
    changes.set(change.id, change);
    for (const subject of subjects) {
      const of = touches.get(subject) ?? new Map<string, number>();
      // Set again, not in place, so the newest comes last.
      of.delete(change.id);
      touches.set(subject, of.set(change.id, entry.seq));
    }
    if (state) starts.set(entry.seq, structuredClone(state));
  };
  add(
    {
      kind: "start",
      reason: "created",
      mark: NO_MARK,
      at: Date.now(),
      version: MEMORY_VERSION,
      records: [],
      links: [],
    },
    { who: "app" },
    () => undefined,
    EMPTY_STATE,
  );

  const startBefore = (seq: number) =>
    [...starts.keys()].filter((start) => start <= seq).at(-1) ?? 1;

  const receive = ({
    device: from,
    entries: received,
    changes: made,
    starts: states,
    about,
  }: ReceivedEntries): void => {
    const log: OtherLog = others.get(from) ?? {
      entries: new Map(),
      changes: new Map(),
      starts: new Map(),
    };
    others.set(from, log);
    for (const entry of received) {
      const key = changeKey(entry.version, entry.change);
      const of = made.find(({ version, id }) => changeKey(version, id) === key);
      if (!of) throw new Error(`entry ${from}/${entry.seq} has no change`);
      log.entries.set(entry.seq, entry);
      log.changes.set(
        key,
        receiveEntry(entry, of, log.changes.get(key), (id) => about[id]).change,
      );
    }
    for (const { seq, state } of states) log.starts.set(seq, state);
  };
  const isOwn = (of: string, seq: number) => entries[seq - 1]?.device === of;
  const main = mainVersion(Date.now());
  const moments = new Map<string, NamedMoment>();
  const list = (): VersionList =>
    listVersions(MEMORY_VERSION, [main], [...moments.values()], null);
  const madeBy = ({ id, version, who, why, label, burst }: HistoryChange) => ({
    id,
    version,
    who,
    why,
    label,
    burst,
  });
  const archiveOf = (
    of: string,
    held: Iterable<HistoryEntry>,
    made: Iterable<HistoryChange>,
    states: ReadonlyMap<number, WorldState>,
  ): LogArchive => {
    const all = [...held];
    return {
      device: of,
      entries: all,
      changes: [...made].map(madeBy),
      starts: [...states].map(([seq, state]) => ({
        seq,
        state,
        version:
          all.find((entry) => entry.seq === seq)?.version ?? MEMORY_VERSION,
      })),
    };
  };

  return {
    add,
    changes({ version, limit = 50, ...query }: HistoryQuery): HistoryPage {
      const before = query.before ?? Number.POSITIVE_INFINITY;
      const found = met(version)
        ? [...(touches.get(subjectOf(query)) ?? [])]
            .reverse()
            .filter(([, last]) => last < before)
        : [];
      return {
        changes: found
          .slice(0, limit)
          .flatMap(([change]) => changes.get(change) ?? []),
        next: found.length > limit ? (found[limit - 1]?.[1] ?? null) : null,
      };
    },
    entries: (change: string, version?: string): HistoryEntry[] =>
      met(version) ? entries.filter((entry) => entry.change === change) : [],
    log: ({ after = 0, limit = 500 } = {}): HistoryEntry[] =>
      entries.slice(after, after + limit),
    starts: (): HistoryEntry[] =>
      entries.filter((entry) => starts.has(entry.seq)),
    worldAt({
      version,
      seq = entries.length,
    }: {
      readonly version?: string;
      readonly seq?: number;
    }): WorldState | null {
      if (!met(version) || (seq < 1 && !starts.has(0))) return null;
      const start = startBefore(seq);
      const replay = createReplay(starts.get(start) ?? EMPTY_STATE);
      for (const entry of entries.slice(start, seq)) replay.apply(entry);
      return replay.state();
    },
    recordAt<Name extends LoggedCollectionName>(
      ref: { readonly device: string; readonly seq: number },
      collection: Name,
      key: string,
    ): CollectionRecords[Name] | null {
      if (!isOwn(ref.device, ref.seq)) {
        const log = others.get(ref.device);
        const version = log?.entries.get(ref.seq)?.version;
        // An entry this store doesn't have, as IndexedDB answers.
        if (!log || version === undefined) return null;
        const line = [...log.entries.values()]
          .filter((entry) => entry.version === version && entry.seq <= ref.seq)
          .sort((a, b) => a.seq - b.seq);
        const start = line.filter(({ kind }) => kind === "start").at(-1)?.seq;
        if (start === undefined) return null;
        const states: readonly CollectionRecords[Name][] =
          log.starts.get(start)?.[collection] ?? [];
        return replayRecord(
          collection,
          key,
          states.find((record) => syncedKey(collection, record) === key),
          line.filter(({ seq }) => seq > start),
        );
      }
      const start = startBefore(ref.seq);
      const touching = touches.get(recordSubject(collection, key));
      const held: readonly CollectionRecords[Name][] =
        starts.get(start)?.[collection] ?? [];
      return replayRecord(
        collection,
        key,
        held.find((record) => syncedKey(collection, record) === key),
        entries
          .slice(start, ref.seq)
          .filter(({ change }) => touching?.has(change)),
      );
    },

    // One version, so what needs another is refused; see `versions.ts`.
    list,
    mainVersion: main,
    known(version: string): void {
      if (!met(version)) throw new VersionProblem(NO_VERSION);
    },
    one(): never {
      throw new VersionProblem(ONE_VERSION);
    },
    name(moment: NewMoment): void {
      const entry = entries[moment.seq - 1];
      if (entry?.change !== moment.change || !met(moment.version))
        throw new VersionProblem(NO_MOMENT);
      moments.set(moment.id, {
        ...moment,
        name: cleanName(moment.name),
        at: entry.at,
        updatedAt: Date.now(),
      });
    },
    unname(id: string): void {
      moments.delete(id);
    },
    archive(): WorldHistory {
      const { active, versions, moments: named } = list();
      return {
        active,
        versions,
        moments: named,
        log: { ...archiveOf(device, entries, changes.values(), starts), line },
        others: [...others]
          .map(([of, log]) => {
            const held = [...log.entries.values()].filter(
              ({ seq }) => !isOwn(of, seq),
            );
            const wanted = new Set(
              held.map(({ version, change }) => changeKey(version, change)),
            );
            return archiveOf(
              of,
              held,
              [...log.changes]
                .filter(([key]) => wanted.has(key))
                .map(([, change]) => change),
              new Map([...log.starts].filter(([seq]) => !isOwn(of, seq))),
            );
          })
          .filter((log) => log.entries.length > 0 || log.starts.length > 0),
        parked: [],
      };
    },

    // What sync needs; see `sync-store.ts`.
    place: () => ({
      device,
      last: entries.length,
      version: MEMORY_VERSION,
      line,
    }),
    receive,
    /** Throws, having changed nothing, unless `rewrite` can take these. */
    checkRewrite: (of: readonly HistoryEntry[]): void => {
      for (const entry of of) checkRebased(entries[entry.seq - 1], entry);
    },
    /** Puts entries in place of the ones with their names. */
    rewrite({ entries: rebased, about }: RebasedEntries): void {
      for (const id of new Set(rebased.map(({ change }) => change))) {
        const of = () => entries.filter(({ change }) => change === id);
        const was = of();
        for (const entry of rebased) {
          if (entry.change !== id) continue;
          entries[entry.seq - 1] = entry;
          if (entry.kind !== "start") starts.delete(entry.seq);
        }
        const now = of();
        const documents = documentsIn([...was, ...now]);
        const documentOf = (key: string) => about[key] ?? documents.get(key);
        const left = touchesOf(now, documentOf);
        for (const subject of touchesOf(was, documentOf).keys())
          if (!left.has(subject)) touches.get(subject)?.delete(id);
        for (const [subject, last] of left) {
          const held = [...(touches.get(subject) ?? [])];
          touches.set(
            subject,
            new Map(
              [...held.filter(([key]) => key !== id), [id, last] as const].sort(
                ([, a], [, b]) => a - b,
              ),
            ),
          );
        }
      }
    },
    /** A world opened from the server: its log starts from `state`. */
    open(state: WorldState, as: string = device): void {
      device = as;
      entries.length = 0;
      changes.clear();
      touches.clear();
      starts.clear();
      starts.set(0, state);
    },
    rename(to: string, after: number): void {
      const was = device;
      const from = (line.at(-1)?.through ?? 0) + 1;
      const kept = entries.slice(from - 1, after);
      receive({
        device: was,
        entries: kept,
        changes: [...changes.values()],
        starts: kept.flatMap(({ seq }) => {
          const state = starts.get(seq);
          return state ? [{ seq, state }] : [];
        }),
        // Only used to index what others wrote, which this log doesn't.
        about: {},
      });
      device = to;
      line = [...line, { device: was, through: after }];
      for (let i = after; i < entries.length; i++)
        entries[i] = { ...(entries[i] as HistoryEntry), device: to };
      for (const [id, change] of changes)
        changes.set(id, { ...change, device: to });
    },
    details: (of: readonly HistoryEntry[]): EntryDetails => ({
      changes: [
        ...new Map(
          of.flatMap((entry): [string, ChangeMade][] => {
            const key = changeKey(entry.version, entry.change);
            const change = isOwn(entry.device, entry.seq)
              ? changes.get(entry.change)
              : others.get(entry.device)?.changes.get(key);
            if (!change) throw new Error(`no change ${entry.change}`);
            const { id, version, who, why, label, burst } = change;
            return [[key, { id, version, who, why, label, burst }]];
          }),
        ).values(),
      ],
      starts: of
        .filter(({ kind }) => kind === "start")
        .map(({ device: by, seq }) => ({
          seq,
          state:
            (isOwn(by, seq) ? starts : others.get(by)?.starts)?.get(seq) ??
            EMPTY_STATE,
        })),
    }),
    range: ({
      device: of,
      first,
      last,
    }: {
      readonly device: string;
      readonly first: number;
      readonly last: number;
    }): HistoryEntry[] =>
      [
        ...entries.filter((entry) => entry.device === of),
        ...[...(others.get(of)?.entries.values() ?? [])].filter(
          ({ seq }) => !isOwn(of, seq),
        ),
      ]
        .filter(({ seq }) => seq >= first && seq <= last)
        .sort((a, b) => a.seq - b.seq),
  };
}
