/**
 * Random documents, changes and later edits, held to what decision 4 promises
 * whatever they are. `undo.test.ts` has the cases worked out by hand.
 */
import { expect, test } from "bun:test";
import { validateDocument } from "~/content/schema";
import {
  diffRecord,
  type HistoryEntry,
  splitRecord,
} from "~/storage/change-log";
import type { JsonValue, StoredDocument } from "~/storage/types";
import {
  isListPart,
  planUndo,
  recordName,
  samePart,
  sameRecord,
  withOlder,
} from "./plan";

type Parts = ReadonlyMap<string, JsonValue>;

type Block = {
  id: string;
  type: string;
  children: JsonValue[];
  status?: string;
};

/** A small repeatable generator (mulberry32). */
function randomly(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { below: (n: number) => Math.floor(next() * n) };
}

function world(seed: number) {
  const { below } = randomly(seed);
  let made = 0;
  let words = 0;
  const paragraph = (): Block => ({
    type: "p",
    id: `p${made++}`,
    children: [{ text: `${words++}` }],
  });
  const segment = (): Block => ({
    type: "ai_segment",
    id: `s${made++}`,
    status: "ready",
    children: [paragraph(), paragraph()] as unknown as JsonValue[],
  });
  const edit = (blocks: readonly Block[]): Block[] => {
    const next = structuredClone([...blocks]);
    const at = below(next.length);
    const target = next[at] as Block;
    switch (below(6)) {
      case 0:
        next.splice(below(next.length + 1), 0, paragraph());
        break;
      case 1:
        next.splice(below(next.length + 1), 0, segment());
        break;
      case 2:
        if (next.length > 1) next.splice(at, 1);
        break;
      case 3: {
        next.splice(at, 1);
        next.splice(below(next.length + 1), 0, target);
        break;
      }
      case 4:
        if (target.type === "ai_segment")
          next.splice(at, 1, ...(target.children as unknown as Block[]));
        break;
      default: {
        const words_ = [{ text: `${words++}` }];
        if (target.type === "ai_segment")
          (target.children as unknown as Block[])[0] = {
            ...((target.children as unknown as Block[])[0] as Block),
            children: words_,
          };
        else target.children = words_;
      }
    }
    return next;
  };
  const edits = (blocks: Block[], times: number) => {
    let now = blocks;
    for (let i = 0; i < times; i++) now = edit(now);
    return now;
  };
  return {
    below,
    edits,
    first: [paragraph(), paragraph(), segment(), paragraph()],
  };
}

const document = (
  content: readonly Block[],
  updatedAt = 1,
): StoredDocument => ({
  id: "d",
  title: "d",
  content: content as unknown as JsonValue,
  updatedAt,
});

const entry = (before: Block[], after: Block[]): HistoryEntry => {
  const change = diffRecord(
    "documents",
    "d",
    document(before),
    document(after, 2),
  );
  return {
    kind: "edit",
    device: "x",
    seq: 1,
    at: 1,
    version: "main",
    change: "c",
    links: [],
    records: change ? [change] : [],
  };
};

const undone = (entries: HistoryEntry[], current: Block[]) => {
  const plan = planUndo(
    entries,
    new Map([[recordName("documents", "d"), document(current)]]),
    9,
  );
  const planned = plan.records.get(recordName("documents", "d"));
  return {
    stayed: plan.stayed,
    next: (planned ? planned.next : document(current)) as StoredDocument,
  };
};

const SEEDS = Array.from({ length: 3000 }, (_, i) => i);

test("a change nobody touched since goes back exactly", () => {
  for (const seed of SEEDS) {
    const { edits, first, below } = world(seed);
    const middle = edits(first, 1 + below(3));
    const last = edits(middle, below(3));
    const { next, stayed } = undone(
      [entry(first, middle), entry(middle, last)],
      last,
    );
    expect(stayed, `seed ${seed}`).toEqual([]);
    expect(sameRecord("documents", document(first), next), `seed ${seed}`).toBe(
      true,
    );
  }
});

test("what was written since is never lost, and the result can be read", () => {
  for (const seed of SEEDS) {
    const { edits, first, below } = world(seed);
    const agent = edits(first, 1 + below(4));
    const mine = edits(agent, 1 + below(4));
    const { next } = undone([entry(first, agent)], mine);
    const label = `seed ${seed}`;
    const read = validateDocument(next.content);
    expect(read.isOk() ? "" : JSON.stringify(read.error), label).toBe("");
    const left = splitRecord("documents", document(agent));
    const now = splitRecord("documents", document(mine));
    const result = splitRecord("documents", next);
    for (const [part, value] of now) {
      if (!part.startsWith("block:")) continue;
      if (JSON.stringify(left.get(part)) === JSON.stringify(value)) continue;
      // Written or changed since the change: it stays as it is.
      expect(result.get(part), `${label} ${part}`).toEqual(value);
    }
  }
});

test("whatever the change did that stays is listed, with what it said before", () => {
  for (const seed of SEEDS) {
    const { edits, first, below } = world(seed);
    const agent = edits(first, 1 + below(4));
    const mine = edits(agent, below(5));
    const entries = [entry(first, agent)];
    const { next, stayed } = undone(entries, mine);
    const label = `seed ${seed}`;
    const listed = new Set(stayed.map(({ part }) => part));
    const [was, left, now, result] = [
      document(first),
      document(agent),
      document(mine),
      next,
    ].map((record) => splitRecord("documents", record)) as [
      Parts,
      Parts,
      Parts,
      Parts,
    ];
    for (const part of new Set([...was.keys(), ...left.keys()])) {
      if (samePart(was.get(part), left.get(part))) continue;
      const expected = was.get(part);
      if (isListPart("documents", "d", part)) {
        // The change put what is still there in another order.
        const kept = (ids: JsonValue | undefined) =>
          (Array.isArray(ids) ? ids : []).filter((id) =>
            [was, left, result].every((parts) => {
              const held = parts.get(part);
              return Array.isArray(held) && held.includes(id);
            }),
          );
        const orders = [was, left, result].map((parts) =>
          kept(parts.get(part)).join(),
        );
        if (orders[0] !== orders[1] && orders[2] !== orders[0])
          expect(listed.has(part), `${label} ${part}`).toBe(true);
        continue;
      }
      // A segment is only the box around its paragraphs.
      if (part.startsWith("block:s")) continue;
      if (samePart(result.get(part), expected)) continue;
      // Something the change made, and that later went, leaves nothing.
      if (expected === undefined && !now.has(part)) continue;
      expect(listed.has(part), `${label} ${part}`).toBe(true);
    }
    expect(
      withOlder(
        entries,
        stayed.map(({ older: _, ...part }) => part),
        [],
        new Map(),
      ),
      label,
    ).toEqual([...stayed]);
  }
});
