/**
 * The part of `scripts/measure-history.ts` that runs in the browser: writes
 * days of a heavy writing year through the app's own storage, checkpoints and
 * snapshot rule, and reports what each store grew by and how long the saves
 * took. It is built against this checkout and against the last build without
 * a change log, so it may only use what both have; `~/storage/origin` is
 * stubbed for the older one.
 */
import type { ResultAsync } from "neverthrow";
import { Repository } from "~/history/repository";
import { openIndexedDbStorage, openRevisionStorage } from "~/storage/indexeddb";
import { recordedAs } from "~/storage/origin";
import type { JsonValue, StorageAdapter } from "~/storage/types";
import { saveActiveDocumentWrites } from "~/story/store";

/** A heavy day's writing. */
const NEW_WORDS_A_DAY = 2000;
const PARAGRAPH_WORDS = 80;
/** Paragraphs of the day's scene gone back over, each in a few saves. */
const REVISED_A_DAY = 40;
const RECORD_EDITS_A_DAY = 10;
const SITTINGS_A_DAY = 3;
const WORDS_A_MINUTE = 25;

const value = async <T, E>(result: ResultAsync<T, E>): Promise<T> => {
  const settled = await result;
  if (settled.isErr()) throw new Error(JSON.stringify(settled.error));
  return settled.value;
};

/** Repeatable "random" numbers from 0 to 1. */
function random(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Block = { type: "p"; id: string; children: { text: string }[] };

const encoder = new TextEncoder();
/** Bytes as stored: objects as their JSON, Git objects as they are. */
function sizeOf(item: unknown): number {
  if (item instanceof ArrayBuffer) return item.byteLength;
  if (ArrayBuffer.isView(item)) return item.byteLength;
  return encoder.encode(JSON.stringify(item) ?? "").byteLength;
}

/** The size of every store of database `name`, keys included. */
async function storeSizes(name: string): Promise<Record<string, number>> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    // biome-ignore lint/style/noRestrictedGlobals: reads the raw stores' sizes, which no adapter gives.
    const open = indexedDB.open(name);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  const sizes: Record<string, number> = {};
  for (const store of db.objectStoreNames) {
    sizes[store] = await new Promise((resolve, reject) => {
      let total = 0;
      const cursor = db.transaction(store).objectStore(store).openCursor();
      cursor.onerror = () => reject(cursor.error);
      cursor.onsuccess = () => {
        const at = cursor.result;
        if (!at) return resolve(total);
        total += sizeOf(at.key) + sizeOf(at.value);
        at.continue();
      };
    });
  }
  db.close();
  return sizes;
}

const difference = (
  after: Record<string, number>,
  before: Record<string, number>,
) =>
  Object.fromEntries(
    Object.entries(after).map(([key, size]) => [
      key,
      size - (before[key] ?? 0),
    ]),
  );

export interface DayResult {
  readonly day: number;
  readonly saves: number;
  readonly checkpoints: number;
  readonly snapshots: number;
  /** What the day's writing added to each store, in bytes. */
  readonly grew: Record<string, number>;
  /** Milliseconds each save of the scene took. */
  readonly times: number[];
}

function writer(words: readonly string[], seed: number) {
  const next = random(seed);
  const pick = (count: number) =>
    Array.from(
      { length: count },
      () => words[Math.floor(next() * words.length)] ?? "",
    ).join(" ");
  const id = () => next().toString(36).slice(2, 12).padEnd(10, "0");
  const block = (text: string): Block => ({
    type: "p",
    id: id(),
    children: [{ text }],
  });
  const scene = (count: number) =>
    Array.from({ length: Math.ceil(count / PARAGRAPH_WORDS) }, () =>
      block(pick(PARAGRAPH_WORDS)),
    );
  return { next, pick, id, block, scene };
}

const documentOf = (id: string, content: readonly Block[]) => ({
  id,
  title: `Scene ${id}`,
  content: content as unknown as JsonValue,
  updatedAt: Date.now(),
});

/** Saves a scene as an open document does, and says how long it took. */
async function saveScene(
  storage: StorageAdapter,
  sitting: string,
  id: string,
  content: readonly Block[],
) {
  const record = documentOf(id, content);
  const started = performance.now();
  await value(
    saveActiveDocumentWrites(
      recordedAs(storage, {
        who: "writer",
        burst: { id: sitting, document: id },
      }),
      id,
      [{ kind: "saveDocument", record }],
    ),
  );
  return performance.now() - started;
}

async function world(name: string, days: number, words: readonly string[]) {
  const storage = await value(openIndexedDbStorage({ name }));
  const w = writer(words, days + 1);
  await value(
    storage.batch([
      ...Array.from({ length: days }, (_, day) => ({
        kind: "saveDocument" as const,
        record: documentOf(`scene-${day}`, w.scene(NEW_WORDS_A_DAY)),
      })),
      ...Array.from({ length: 100 }, (_, i) => ({
        kind: "saveStoryRecord" as const,
        record: {
          id: `actor/a${i}`,
          kind: "actor",
          data: { id: `a${i}`, name: w.pick(2), notes: w.pick(60) },
          updatedAt: Date.now(),
        },
      })),
    ]),
  );
  return { storage, w };
}

/**
 * Writes day `day` of the year in a world that holds the days before it.
 * `ready` is called before the day's first save, and `saved` after each.
 */
export async function writeDay(
  day: number,
  words: readonly string[],
  ready?: (storage: StorageAdapter) => Promise<void>,
  saved?: (storage: StorageAdapter) => Promise<void>,
): Promise<DayResult> {
  const name = `year-${day}`;
  const { storage, w } = await world(name, day, words);
  const revisions = await value(openRevisionStorage({ name }));
  const repo = new Repository(revisions, storage, {
    async flushAll() {},
    hasUnsavedChanges: () => false,
  });
  const id = `scene-${day}`;
  const content: Block[] = [w.block("")];
  await value(storage.documents.save(documentOf(id, content)));
  await value(repo.checkpoint());
  await ready?.(storage);
  const before = await storeSizes(name);

  const times: number[] = [];
  let checkpoints = 0;
  let snapshots = 0;
  let checkpointAt = Date.now();
  let snapshotAt = Date.now();
  let sitting = w.id();
  const snapshot = async () => {
    snapshots++;
    snapshotAt = Date.now();
    await value(
      storage.snapshots.save({
        documentId: id,
        reason: "periodic",
        content: structuredClone(content) as unknown as JsonValue,
      }),
    );
  };
  const checkpoint = async () => {
    checkpoints++;
    checkpointAt = Date.now();
    await value(repo.checkpoint());
  };
  /** Time passing: the checkpoints a visible tab makes each minute. */
  const pass = async (ms: number) => {
    clock += ms;
    if (Date.now() - checkpointAt >= 60_000) await checkpoint();
  };
  /** The editor saves 600 ms after the last key. */
  const save = async (typed: number) => {
    await pass((typed / WORDS_A_MINUTE) * 60_000 + 600);
    times.push(await saveScene(storage, sitting, id, content));
    await saved?.(storage);
    if (Date.now() - snapshotAt >= 5 * 60_000) await snapshot();
    // Now and then, a longer think.
    if (w.next() < 0.08) await pass(60_000 + w.next() * 180_000);
  };
  const setText = (at: number, text: string) => {
    content[at] = { ...(content[at] as Block), children: [{ text }] };
  };
  const textAt = (at: number) => content[at]?.children[0]?.text ?? "";

  const saves: (() => Promise<void>)[] = [];
  const typed = Math.ceil(NEW_WORDS_A_DAY / PARAGRAPH_WORDS);
  for (let p = 0; p < typed; p++) {
    saves.push(async () => {
      if (p > 0) content.push(w.block(""));
      for (let left = PARAGRAPH_WORDS; left > 0; ) {
        const count = Math.min(left, 4 + Math.floor(w.next() * 13));
        left -= count;
        const at = content.length - 1;
        setText(at, `${textAt(at)} ${w.pick(count)}`.trim());
        await save(count);
      }
    });
  }
  for (let r = 0; r < REVISED_A_DAY; r++) {
    saves.push(async () => {
      const at = Math.floor(w.next() * content.length);
      for (let i = 0; i < 1 + Math.floor(w.next() * 3); i++) {
        const said = textAt(at).split(" ");
        const from = Math.floor(w.next() * said.length);
        const count = 1 + Math.floor(w.next() * 12);
        said.splice(from, Math.floor(w.next() * 12), w.pick(count));
        setText(at, said.join(" "));
        await save(count);
      }
    });
  }
  for (const [i, step] of saves.entries()) {
    // A new sitting opens the document again, which snapshots it.
    if (i > 0 && i % Math.ceil(saves.length / SITTINGS_A_DAY) === 0) {
      await pass(60 * 60_000);
      sitting = w.id();
      await snapshot();
    }
    await step();
    if (i % Math.ceil(saves.length / RECORD_EDITS_A_DAY) === 0) {
      const actor = `a${Math.floor(w.next() * 100)}`;
      await value(
        recordedAs(storage, {
          who: "writer",
          label: "setArticleMetadata",
        }).storyRecords.save({
          id: `actor/${actor}`,
          kind: "actor",
          data: { id: actor, name: w.pick(2), notes: w.pick(60) },
          updatedAt: Date.now(),
        }),
      );
    }
  }
  await checkpoint();
  const grew = difference(await storeSizes(name), before);
  storage.close();
  revisions.close();
  return { day, saves: times.length, checkpoints, snapshots, grew, times };
}

/** Times `count` saves of one paragraph's edits in a scene of `length` words. */
async function timeSaves(
  length: number,
  count: number,
  words: readonly string[],
): Promise<number[]> {
  const { storage, w } = await world(`time-${length}`, 20, words);
  const content = w.scene(length);
  await value(storage.documents.save(documentOf("long", content)));
  const times: number[] = [];
  for (let i = 0; i < count; i++) {
    const at = Math.floor(w.next() * content.length);
    const block = content[at] as Block;
    content[at] = {
      ...block,
      children: [{ text: `${block.children[0]?.text} ${w.pick(8)}` }],
    };
    clock += 20_000;
    times.push(await saveScene(storage, "sitting", "long", content));
  }
  storage.close();
  return times;
}

/** The app reads the time from `Date.now`, so the year passes in there. */
let clock = Date.UTC(2026, 0, 1);
Date.now = () => clock;

Object.assign(window, { measured: { writeDay, timeSaves } });
