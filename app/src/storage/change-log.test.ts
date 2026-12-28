import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { versionsOf } from "~/test/versions";
import type { WorldMoment } from "~/undo/world";
import {
  type ChangeOrigin,
  diffRecord,
  isLinked,
  joinRecord,
  type LoggedCollectionName,
  splitRecord,
  stateDigest,
  stateOf,
  type WorldState,
} from "./change-log";
import { contentFixture, emptyWorld } from "./contract";
import { openIndexedDbStorage } from "./indexeddb";
import { createMemoryStorage } from "./memory";
import type { BatchWrite, JsonValue, StorageAdapter } from "./types";

const text = (id: string, words: string): JsonValue => ({
  type: "p",
  id,
  children: [{ text: words }],
});

describe("a record's parts", () => {
  const document = (content: JsonValue) => ({
    id: "d",
    purpose: "world-scratchpad",
    title: "One",
    content,
    updatedAt: 1,
  });
  const passages = (kind: string, data: JsonValue) => ({
    id: "n",
    documentId: "d",
    kind,
    data,
    updatedAt: 1,
  });
  const beats = {
    version: 1,
    beats: [{ id: "b1", text: "She waits." }],
    anchors: { p1: "b1" },
  };
  const branches = {
    version: 1,
    branches: [
      { id: "x", block: "p1", versions: [{ id: "v1", text: "Or not." }] },
      { id: "y", versions: [] },
    ],
  };
  const records: [
    string,
    LoggedCollectionName,
    Record<string, unknown>,
    string[],
  ][] = [
    [
      "a document",
      "documents",
      document(contentFixture),
      [
        "title",
        "order",
        "block:seg_01",
        "children:seg_01",
        "block:b_gen1",
        "field:purpose",
      ],
    ],
    ["an empty document", "documents", document([]), ["order"]],
    [
      "content that isn't blocks",
      "documents",
      document({ not: "blocks" }),
      ["content"],
    ],
    [
      "blocks that share an ID",
      "documents",
      document([text("a", "1"), text("a", "2")]),
      ["content"],
    ],
    [
      "a block that shares an ID with one in a segment",
      "documents",
      document([
        text("a", "1"),
        { type: "ai_segment", id: "s", children: [text("a", "2")] },
      ]),
      ["content"],
    ],
    [
      "a block without an ID",
      "documents",
      document([{ type: "p", children: [] }]),
      ["content"],
    ],
    [
      "beats",
      "annotations",
      passages("passage_beats", beats),
      ["beats", "beat:b1", "anchor:p1", "data:version", "field:kind"],
    ],
    [
      "the paragraphs of beats that are story records",
      "annotations",
      passages("passage_beats", { ...beats, beats: [] }),
      ["beats", "anchor:p1", "data:version", "field:kind"],
    ],
    [
      "a beat",
      "storyRecords",
      {
        id: "beat/s/b1",
        kind: "beat",
        data: { id: "b1", sceneId: "s", name: "", reveals: [] },
        updatedAt: 1,
      },
      ["data:id", "data:sceneId", "data:name", "data:reveals", "field:kind"],
    ],
    [
      "alternatives",
      "annotations",
      passages("passage_branches", branches),
      ["branches", "branch:x", "versions:x", "version:x/v1", "versions:y"],
    ],
    [
      "beats in another shape",
      "annotations",
      passages("passage_beats", { beats: "?" }),
      ["data"],
    ],
    [
      "alternatives in another shape",
      "annotations",
      passages("passage_branches", { version: 9 }),
      ["data"],
    ],
    [
      "provenance",
      "annotations",
      passages("ai_provenance", { requestId: "r" }),
      ["data"],
    ],
    [
      "a story record",
      "storyRecords",
      { id: "k/1", kind: "k", data: { a: 1, b: null }, updatedAt: 1 },
      ["data:a", "data:b", "field:kind"],
    ],
    [
      "a story record without fields",
      "storyRecords",
      { id: "k/1", kind: "k", data: {}, updatedAt: 1 },
      ["field:kind"],
    ],
    [
      "a story record that isn't an object",
      "storyRecords",
      { id: "k/1", kind: "k", data: [1], updatedAt: 1 },
      ["data"],
    ],
    [
      "facts",
      "worldEntries",
      { documentId: "d", facts: { a: 1 }, updatedAt: 1 },
      ["field:facts"],
    ],
    [
      "an outline",
      "outlines",
      { id: "o", books: [], updatedAt: 1 },
      ["field:books"],
    ],
  ];
  test.each(
    records,
  )("%s comes back from its parts", (_, name, record, expected) => {
    const parts = splitRecord(name, record);
    expect([...parts.keys()]).toEqual(expect.arrayContaining(expected));
    const key = String(record.id ?? record.documentId);
    expect(joinRecord(name, key, 1, parts)).toEqual(
      record as Record<string, JsonValue>,
    );
  });

  test("moving a block changes the order and no block", () => {
    const [a, b, c] = [text("a", "1"), text("b", "2"), text("c", "3")] as const;
    const change = diffRecord(
      "documents",
      "d",
      document([a, b, c]),
      document([c, a, b]),
    );
    expect(change?.parts).toEqual([
      { part: "order", before: ["a", "b", "c"], after: ["c", "a", "b"] },
    ]);
  });

  test("a digest tells states apart, whatever the order of fields", () => {
    const state = (data: JsonValue): WorldState =>
      stateOf({
        ...emptyWorld,
        storyRecords: [{ id: "k/1", kind: "k", data, updatedAt: 1 }],
      });
    expect(stateDigest(state({ a: 1, b: 2 }))).toBe(
      stateDigest(state({ b: 2, a: 1 })),
    );
    expect(stateDigest(state({ a: 1, b: 2 }))).not.toBe(
      stateDigest(state({ a: 1, b: 3 })),
    );
  });

  test("story identity markers are the only agent records the log holds", () => {
    expect(isLinked("agentRecords", "s1/session")).toBe(true);
    expect(isLinked("requests", "story-identities/x")).toBe(true);
    expect(isLinked("agentRecords", "story-identities/x")).toBe(false);
  });
});

/** Small and seeded, so that a failure can be run again. */
function random(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const below = (n: number) => Math.floor(next() * n);
  return {
    below,
    chance: (p: number) => next() < p,
    pick: <T>(items: readonly T[]): T => items[below(items.length)] as T,
  };
}

type Block = { id: string; type: string; children: JsonValue[] };

/** One random edit of a document's blocks, as the editor could make it. */
function mutate(
  r: ReturnType<typeof random>,
  content: readonly Block[],
  newId: () => string,
): Block[] {
  const blocks = [...content];
  const paragraph = () =>
    text(newId(), `Words ${r.below(1_000)}`) as unknown as Block;
  const at = r.below(Math.max(1, blocks.length));
  const block = blocks[at];
  if (block === undefined) return [paragraph()];
  switch (r.below(8)) {
    case 0:
      blocks.splice(at, 0, paragraph());
      break;
    case 1:
      blocks.splice(at, 1);
      break;
    case 2:
      blocks.splice(at, 1);
      blocks.splice(r.below(blocks.length + 1), 0, block);
      break;
    case 3:
      blocks.splice(at, 0, {
        type: "ai_segment",
        id: newId(),
        children: [paragraph(), paragraph()] as unknown as JsonValue[],
      });
      break;
    case 4:
      // Accepts a segment: its blocks take its place.
      if (block.type === "ai_segment")
        blocks.splice(at, 1, ...(block.children as unknown as Block[]));
      break;
    default:
      blocks[at] =
        block.type === "ai_segment"
          ? {
              ...block,
              children: mutate(
                r,
                (block.children as unknown as Block[]).filter(
                  (child) => child.type !== "ai_segment",
                ),
                newId,
              ).flatMap((child) =>
                child.type === "ai_segment"
                  ? child.children
                  : [child as unknown as JsonValue],
              ),
            }
          : { ...block, children: [{ text: `Edited ${r.below(1_000)}` }] };
  }
  return blocks;
}

/**
 * A long run of what a world goes through. After every entry a copy of the
 * world is kept; at the end each is rebuilt from the log and compared.
 */
async function longRun(
  seed: number,
  steps: number,
  storage: StorageAdapter,
  versions?: { checkout(r: ReturnType<typeof random>): Promise<void> },
) {
  const r = random(seed);
  let ids = 0;
  let now = 0;
  const newId = () => `b${++ids}`;
  const copies = new Map<
    number,
    { version: string; state: WorldState; device: string }
  >();
  let seen = 0;
  const keep = async () => {
    const entries = (
      await storage.history.log({ after: seen })
    )._unsafeUnwrap();
    // Each step here is one transaction, so nothing is missed in between.
    expect(entries.length).toBeLessThanOrEqual(1);
    for (const { seq, version, device } of entries) {
      seen = seq;
      // A version just started isn't the one that is open.
      const { active } = (await storage.versions.list())._unsafeUnwrap();
      const state =
        version === active
          ? stateOf((await storage.dump())._unsafeUnwrap())
          : (await storage.versions.state(version))._unsafeUnwrap();
      if (state === null) throw new Error("the version is missing");
      copies.set(seq, { version, state, device });
    }
  };
  const runs = [0, 1, 2].map(
    (i): ChangeOrigin => ({
      who: "agent",
      change: `agent-run:s${i}/0`,
      why: { session: `s${i}` },
    }),
  );
  await keep();
  for (let step = 0; step < steps; step++) {
    now += 1;
    const id = `d${r.below(3)}`;
    const held = await storage.documents.load(id);
    const document = held.isOk()
      ? held.value
      : { id, title: "New", content: [] as JsonValue, updatedAt: 0 };
    const edited: BatchWrite = {
      kind: "saveDocument",
      record: {
        ...document,
        title: r.chance(0.1) ? `Title ${now}` : document.title,
        content: mutate(
          r,
          document.content as unknown as Block[],
          newId,
        ) as unknown as JsonValue,
        updatedAt: now,
      },
    };
    const row = (key: string) => ({
      id: key,
      kind: "k",
      data: {
        id: key,
        words: `w${r.below(9)}`,
        ...(r.chance(0.5) ? { extra: [r.below(5)] } : {}),
      } as JsonValue,
      updatedAt: now,
    });
    const story = `k/${r.below(6)}`;
    const passages = (): BatchWrite => ({
      kind: "saveAnnotation",
      record: {
        id: `${id}:beats`,
        documentId: id,
        kind: "passage_beats",
        data: {
          version: 1,
          beats: Array.from({ length: r.below(4) }, (_, i) => ({
            id: `x${i}`,
            text: `beat ${r.below(5)}`,
          })),
          anchors: { [`b${r.below(9)}`]: `x${r.below(4)}` },
        },
        updatedAt: now,
      },
    });
    const writer: ChangeOrigin = {
      who: "writer",
      burst: { id: `open-${id}`, document: id },
    };
    const roll = r.below(20);
    if (roll < 7) await storage.batch([edited], writer);
    else if (roll < 9) await storage.batch([edited, passages()], writer);
    else if (roll < 10) await storage.documents.delete(id);
    else if (roll < 14) {
      const run = r.pick(runs);
      const session = run.why?.session ?? "";
      await storage.batch(
        [
          r.chance(0.3)
            ? { kind: "deleteStoryRecord", id: story }
            : { kind: "saveStoryRecord", record: row(story) },
          ...(r.chance(0.3) ? [edited] : []),
          {
            kind: "saveAgentRecord",
            record: {
              ...row(`${session}/step/${now}`),
              sessionId: session,
            },
          },
          {
            kind: "saveAgentRecord",
            record: {
              ...row(`story-identities/${r.below(4)}`),
              sessionId: "story-identities",
            },
          },
        ],
        run,
      );
    } else if (roll < 16)
      await storage.batch([
        {
          kind: "saveTreeRecord",
          record: { ...row(`t/${r.below(4)}`), treeId: "t" },
        },
        { kind: "deleteTreeRecord", id: `t/${r.below(4)}` },
        {
          kind: "saveTalkRecord",
          record: { ...row(`t/${r.below(3)}`), topicId: "t" },
        },
      ]);
    else if (roll < 17)
      await storage.timelines.save({
        id: "timeline",
        timeline: { at: now },
        updatedAt: now,
      });
    else if (roll < 18) await storage.annotations.delete(`${id}:beats`);
    else if (versions) await versions.checkout(r);
    await keep();
  }
  expect(copies.size).toBeGreaterThan(steps * 0.8);
  for (const [seq, { version, state, device }] of copies) {
    expect(
      (await storage.history.worldAt({ version, seq }))._unsafeUnwrap(),
    ).toEqual(state);
    for (const key of ["d0", "d1", "d2"])
      expect(
        (
          await storage.history.recordAt({ device, seq }, "documents", key)
        )._unsafeUnwrap(),
      ).toEqual(state.documents.find((d) => d.id === key) ?? null);
  }
  const { changes } = (
    await storage.history.changes({ limit: 1_000 })
  )._unsafeUnwrap();
  // However its writes were spread, a run is one change in a version.
  for (const { change } of runs)
    expect(changes.filter((c) => c.id === change).length).toBeLessThan(2);
}

describe("the world rebuilt after every entry is the world as it was", () => {
  test.each([1, 2])("in memory, seed %i", async (seed) => {
    await longRun(seed, 300, createMemoryStorage());
  });

  test.each([
    3, 4, 5,
  ])("in IndexedDB with versions started from any moment and switched, seed %i", async (seed) => {
    const name = `run-${seed}`;
    const factory = new IDBFactory();
    const storage = (
      await openIndexedDbStorage({ name, factory })
    )._unsafeUnwrap();
    const versions = versionsOf(storage);
    const kinds = new Set<string>();
    /** Moments of each version that the run can start another from. */
    const moments: WorldMoment[] = [];
    await longRun(seed, 200, storage, {
      async checkout(r) {
        const now = await versions.now();
        moments.push(now);
        const { active, versions: all } = (
          await storage.versions.list()
        )._unsafeUnwrap();
        const others = all.filter(({ id }) => id !== active);
        if (all.length < 3 || (all.length < 6 && r.chance(0.3))) {
          await versions.start(`Version ${all.length}`, r.pick(moments));
          kinds.add("start");
        } else {
          await versions.open(r.pick(others).id);
          kinds.add("switch");
        }
      },
    });
    expect(kinds.size).toBe(2);
  }, 30_000);
});
