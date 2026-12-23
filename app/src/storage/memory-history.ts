/** The change log of `createMemoryStorage`: `indexeddb-history.ts` in arrays. */
import {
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
  type LoggedCollectionName,
  newChangeId,
  recordSubject,
  replayRecord,
  subjectOf,
  type WorldState,
} from "./change-log";
import { syncedKey } from "./internal";
import type { CollectionRecords } from "./types";

/** In-memory storage has no Versions, so it is always this one. */
export const MEMORY_VERSION = "main";

export function createMemoryHistory() {
  const device = newChangeId();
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
      mark: { head: null, exact: false, snapshot: null },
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
      if (!met(version) || seq < 1) return null;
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
      // An entry this log doesn't have, as IndexedDB answers.
      if (ref.device !== device || !entries[ref.seq - 1]) return null;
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
  };
}
