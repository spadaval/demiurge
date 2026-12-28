/**
 * The steps of the random runs: what three devices write in a small world, and
 * when they sync.
 *
 * Each step does what its numbers say to whatever the world then holds, so a
 * step still means something once others are taken out, and a failing run can
 * be cut down to the steps that make it fail (`reduce`).
 *
 * Every text written is unlike any other (`‹12›`), so whether a text is still
 * somewhere is a search.
 */

import { canonicalJson } from "../../storage/canonical";
import type { HistoryEntry, RecordChange } from "../../storage/change-log";
import type { JsonValue } from "../../storage/types";
import { readConflict, type Text } from "./conflicts";
import { openConflict } from "./merge";
import { settle } from "./settle";
import { type DeviceView, withoutConflicts } from "./trial-checks";
import {
  beat,
  beatRecord,
  documentRecord,
  edited,
  type Json,
  loadProblem,
  messageAt,
  nodeRecord,
  paragraph,
  pendingAt,
  reading,
  sceneRecord,
  segment,
  storyRecord,
} from "./trial-world";
import {
  type Held,
  isObject,
  nameOf,
  recordOf,
  same,
  type World,
} from "./world";

export interface Step {
  readonly id: number;
  readonly device: number;
  readonly act: Act;
  readonly pick: readonly [number, number, number];
}

export const DEVICES = ["A", "B", "C"] as const;

// ------------------------------------------------------------------ Writing

export type Write = (world: World, step: Step, at: number, own: Own) => World;

/** What a device remembers besides its world. */
export interface Own {
  readonly device: Pick<DeviceView, "landed" | "unsent">;
  /** Earlier states it could restore. */
  readonly past: World[];
}

export const choose = <T>(items: readonly T[], pick: number): T | undefined =>
  items.length === 0 ? undefined : items[pick % items.length];

const jsons = (value: JsonValue | undefined): Json[] =>
  Array.isArray(value) ? (value as Json[]) : [];

const keysOf = (
  world: World,
  collection: Held["collection"],
  prefix = "",
): string[] =>
  [...world.values()]
    .filter((held) => held.collection === collection)
    .map(({ key }) => key)
    .filter((key) => key.startsWith(prefix))
    .sort();

const textOf = (step: Step) => `‹${step.id}›`;
const shift = <T>(items: T[], from: number, to: number) => {
  const [item] = items.splice(from % items.length, 1);
  if (item !== undefined) items.splice(to % (items.length + 1), 0, item);
};

/** Every list of blocks in a document, the top one first. */
const blockLists = (content: Json[]): Json[][] => [
  content,
  ...content
    .filter(({ type }) => type === "ai_segment")
    .map(({ children }) => jsons(children)),
];

const inDocument =
  (
    change: (content: Json[], step: Step, record: Json) => Json[] | undefined,
  ): Write =>
  (world, step, at) => {
    const key = choose(keysOf(world, "documents"), step.pick[0]);
    if (key === undefined) return world;
    return edited(world, "documents", key, at, (record) => {
      const content = change(jsons(record.content), step, record);
      return { ...record, ...(content ? { content } : {}), updatedAt: at };
    });
  };

const inPassages =
  (key: string, change: (data: Json, step: Step) => void): Write =>
  (world, step, at) =>
    world.has(nameOf("annotations", key))
      ? edited(world, "annotations", key, at, (record) => {
          change(record.data as Json, step);
          return record;
        })
      : world;

const inStory =
  (prefix: string, change: (data: Json, step: Step) => void): Write =>
  (world, step, at) => {
    const key = choose(keysOf(world, "storyRecords", prefix), step.pick[0]);
    if (key === undefined) return world;
    return edited(world, "storyRecords", key, at, (record) => {
      change(record.data as Json, step);
      return record;
    });
  };

/**
 * A rule of the world: a new one, or one changed a field at a time or removed.
 * Like the other steps that make something, it never uses an ID again: a
 * record made anew under the ID of a deleted one, while another device undoes
 * that deletion, can lose the older text whatever its kind.
 */
const rule: Write = (world, step, at) => {
  const [which, act, to] = step.pick;
  const key = choose(keysOf(world, "storyRecords", "rule/"), which);
  if (key === undefined || act % 6 === 4) {
    const id = `q${step.id}`;
    const made = `rule/${id}`;
    return edited(world, "storyRecords", made, at, () => ({
      ...storyRecord(
        made,
        {
          id,
          name: "",
          description: "",
          enabled: true,
          code: textOf(step),
          createdAt: at,
          updatedAt: at,
        },
        at,
      ),
    }));
  }
  if (act % 6 === 0)
    return edited(world, "storyRecords", key, at, () => undefined);
  return edited(world, "storyRecords", key, at, (record) => {
    const data = record.data as Json;
    if (act % 6 === 1) data.enabled = data.enabled !== true;
    else if (act % 6 === 2) data.tags = [textOf(step)];
    else if (act % 6 === 3) delete data.tags;
    else data[to % 3 === 0 ? "name" : "code"] = textOf(step);
    data.updatedAt = at;
    return record;
  });
};

const inOrder = (
  world: World,
  at: number,
  change: (order: string[]) => string[],
): World =>
  edited(world, "storyRecords", "sceneOrder", at, (record) => ({
    ...record,
    data: change([...(record.data as string[])]),
  }));

const inTopic = (
  world: World,
  at: number,
  change: (topic: Json) => Json,
): World =>
  edited(world, "talkRecords", "talk1/topic", at, (record) => ({
    ...record,
    data: { ...change(record.data as Json), updatedAt: at },
  }));

const topicIn = (world: World): Json | undefined => {
  const held = world.get("talkRecords/talk1/topic");
  return held && (Reflect.get(recordOf(held), "data") as Json);
};

function say(
  world: World,
  at: number,
  text: string,
  change: (topic: Json, index: number) => Json,
  /** What the message is about, when not the discussion's subject. */
  about?: Json,
): World {
  const topic = topicIn(world);
  if (topic === undefined) return world;
  const index = Number(topic.messages) + 1;
  const message = messageAt(index, text);
  return edited(
    inTopic(world, at, (data) => ({
      ...change(data, index),
      messages: index,
    })),
    "talkRecords",
    message.id,
    at,
    () => ({
      ...message,
      data: { ...message.data, createdAt: at, ...(about ? { about } : {}) },
      updatedAt: at,
    }),
  );
}

/** A beat of a document that is no scene's: it is kept with the anchors. */
const looseBeat = inPassages("passage-beats:d1", (data, step) => {
  const beats = jsons(data.beats);
  const [act, at, to] = step.pick;
  const found = choose(beats, at);
  if (act % 5 === 0) beats.push(beat(`x${step.id}`, textOf(step)));
  else if (act % 5 === 1 && beats.length > 0)
    beats.splice(at % beats.length, 1);
  else if (act % 5 === 2 && beats.length > 0) shift(beats, at, to);
  else if (act % 5 === 3 && found)
    (data.anchors as Json)[`b${1 + (to % 3)}`] = found.id ?? null;
  else if (found) {
    found.summary = textOf(step);
    found.updatedAt = step.id;
  }
});

/**
 * A beat of a scene: a record of its own, with the order in the scene and what
 * paragraphs it has in the annotation, all in one change.
 */
function sceneBeat(world: World, step: Step, at: number, own: Own): World {
  const [, which, to] = step.pick;
  // Its first number is odd, or the step were about a loose document's.
  const act = ((step.pick[0] >> 1) + to) % 5;
  const scene = "scene/s2";
  if (!world.has(nameOf("storyRecords", scene))) return world;
  const keys = keysOf(world, "storyRecords", "beat/s2/");
  const key = choose(keys, which);
  const id = key?.slice("beat/s2/".length);
  const ordered = (change: (beats: string[]) => string[], on = world) =>
    edited(on, "storyRecords", scene, at, (record) => {
      const { beats: had, ...data } = record.data as Json;
      const beats = change([...((had as string[] | undefined) ?? [])]);
      return {
        ...record,
        data: { ...data, ...(beats.length > 0 ? { beats } : {}) },
      };
    });
  const anchored = (change: (anchors: Json) => void, on: World) =>
    inPassages("passage-beats:d2", (data) => change(data.anchors as Json))(
      on,
      step,
      at,
      own,
    );
  if (act === 0 || key === undefined || id === undefined) {
    const made = `y${step.id}`;
    return ordered(
      (beats) => [
        ...beats.slice(0, to % (beats.length + 1)),
        made,
        ...beats.slice(to % (beats.length + 1)),
      ],
      edited(world, "storyRecords", `beat/s2/${made}`, at, () => ({
        ...beatRecord("s2", made, textOf(step), at),
      })),
    );
  }
  if (act === 1)
    return anchored(
      (anchors) => {
        for (const [paragraph, on] of Object.entries(anchors))
          if (on === id) anchors[paragraph] = null;
      },
      ordered(
        (beats) => beats.filter((other) => other !== id),
        edited(world, "storyRecords", key, at, () => undefined),
      ),
    );
  if (act === 2)
    return ordered((beats) => {
      if (beats.length > 0) shift(beats, which, to);
      return beats;
    });
  if (act === 3)
    return anchored((anchors) => {
      anchors[`e${1 + (to % 2)}`] = id;
    }, world);
  return edited(world, "storyRecords", key, at, (record) => {
    const data = record.data as Json;
    data.summary = textOf(step);
    data.updatedAt = at;
    return record;
  });
}

export const WRITES = {
  editBlock: inDocument((content, step) => {
    const block = choose(blockLists(content).flat(), step.pick[1]);
    if (!block || block.type === "ai_segment") return undefined;
    block.children = [{ text: textOf(step) }];
    return content;
  }),
  addBlock: inDocument((content, step) => {
    const list = choose(blockLists(content), step.pick[1]);
    list?.splice(
      step.pick[2] % (list.length + 1),
      0,
      paragraph(`n${step.id}`, textOf(step)),
    );
    return content;
  }),
  deleteBlock: inDocument((content, step) => {
    const list = choose(blockLists(content), step.pick[1]);
    if (!list || (list !== content && list.length < 2)) return undefined;
    list.splice(step.pick[2] % Math.max(1, list.length), 1);
    return content;
  }),
  moveBlock: inDocument((content, step) => {
    shift(content, step.pick[1], step.pick[2]);
    return content;
  }),
  addSegment: inDocument((content, step) => {
    content.splice(
      step.pick[1] % (content.length + 1),
      0,
      segment(`g${step.id}`, [
        paragraph(`i${step.id}`, `‹${step.id}i›`),
        paragraph(`j${step.id}`, `‹${step.id}j›`),
      ]),
    );
    return content;
  }),
  accept: inDocument((content, step) => {
    const found = choose(
      content.filter(({ type }) => type === "ai_segment"),
      step.pick[1],
    );
    return found
      ? content.flatMap((block) =>
          block === found ? jsons(block.children) : [block],
        )
      : undefined;
  }),
  reject: inDocument((content, step) => {
    const found = choose(
      content.filter(({ type }) => type === "ai_segment"),
      step.pick[1],
    );
    return found ? content.filter((block) => block !== found) : undefined;
  }),
  title: inDocument((_, step, record) => {
    record.title = textOf(step);
    return undefined;
  }),
  addDocument: (world, step, at) =>
    edited(world, "documents", `d${step.id}`, at, () =>
      documentRecord(`d${step.id}`, `‹${step.id}t›`, [
        paragraph(`p${step.id}`, textOf(step)),
      ]),
    ),
  deleteDocument: (world, step, at) => {
    const key = choose(keysOf(world, "documents"), step.pick[0]);
    return key === undefined
      ? world
      : edited(world, "documents", key, at, () => undefined);
  },
  editScene: inStory("scene/", (data, step) => {
    const field = choose(["title", "summary", "viewpoint"], step.pick[1]);
    if (field === "viewpoint" && step.pick[2] % 3 === 0) delete data.viewpoint;
    else data[field as string] = textOf(step);
  }),
  placeScene: inStory("scene/", (data, step) => {
    data.bookId = `k${step.pick[1] % 2}`;
    data.chapterId = `${data.bookId}h${step.pick[2] % 2}`;
  }),
  addScene: (world, step, at) => {
    const id = `s${step.id}`;
    const scene = sceneRecord(id, { title: textOf(step) });
    return inOrder(
      edited(world, "storyRecords", scene.id, at, () => ({ ...scene })),
      at,
      (order) => {
        order.splice(step.pick[1] % (order.length + 1), 0, id);
        return order;
      },
    );
  },
  deleteScene: (world, step, at) => {
    const key = choose(keysOf(world, "storyRecords", "scene/"), step.pick[0]);
    if (key === undefined) return world;
    // Its beats go with it.
    let next = edited(world, "storyRecords", key, at, () => undefined);
    for (const beat of keysOf(world, "storyRecords", `beat/${key.slice(6)}/`))
      next = edited(next, "storyRecords", beat, at, () => undefined);
    return inOrder(next, at, (order) =>
      order.filter((id) => `scene/${id}` !== key),
    );
  },
  moveScene: (world, step, at) =>
    inOrder(world, at, (order) => {
      shift(order, step.pick[1], step.pick[2]);
      return order;
    }),
  count: inStory("count/", (data, step) => {
    delete data.total;
    delete data.of;
    if (step.pick[1] % 3 === 0) data.notes = textOf(step);
    else if (step.pick[1] % 3 === 1) data.total = step.pick[2] % 9;
    else data.of = "voters";
  }),
  position: inStory("position/", (data, step) => {
    // One end at a time: two devices can each move one past the other.
    if (step.pick[1] % 2) data.start = Number(data.end) - (step.pick[2] % 30);
    else data.end = Number(data.start) + (step.pick[2] % 30);
  }),
  premise: inStory("story", (data, step) => {
    data.premise = textOf(step);
  }),
  rule,
  beat: (world, step, at, own) =>
    (step.pick[0] % 2 ? sceneBeat : looseBeat)(world, step, at, own),
  alternative: inPassages("passage-branches:d1", (data, step) => {
    const branches = jsons(data.branches);
    const [act, at, to] = step.pick;
    const found = choose(branches, at);
    if (act % 6 === 0 || !found) {
      const first = reading(`v${step.id}`, textOf(step), true);
      branches.push({
        id: `r${step.id}`,
        kind: "blocks",
        scope: { kind: "blocks", blockIds: ["b2"] },
        originalVersionId: `v${step.id}`,
        activeVersionId: `v${step.id}`,
        versions: [first],
        createdAt: step.id,
        updatedAt: step.id,
      });
      return;
    }
    const versions = jsons(found.versions);
    const version = choose(versions, to) as Json;
    const used = [found.originalVersionId, found.activeVersionId];
    if (act % 6 === 1) versions.push(reading(`v${step.id}`, textOf(step)));
    else if (act % 6 === 2) found.activeVersionId = version.id ?? null;
    else if (act % 6 === 3) {
      if (!used.includes(version.id as string))
        versions.splice(versions.indexOf(version), 1);
    } else if (act % 6 === 4) {
      if (step.pick[2] % 3 === 0) branches.splice(at % branches.length, 1);
    } else {
      version.blocks = [paragraph(`${version.id}-text`, textOf(step))];
      version.updatedAt = step.id;
    }
  }),
  tree: (world, step, at) => {
    const nodes = keysOf(world, "treeRecords", "tree1/node/");
    const [act, which] = step.pick;
    const key = choose(nodes, which) as string;
    const parent = key.slice("tree1/node/".length);
    if (act % 4 === 0)
      return edited(world, "treeRecords", `tree1/node/t${step.id}`, at, () =>
        nodeRecord(`t${step.id}`, parent, textOf(step)),
      );
    if (act % 4 === 1) {
      const marker = `tree1/pruned/${parent}`;
      const gone = world.has(nameOf("treeRecords", marker));
      return edited(world, "treeRecords", marker, at, () =>
        gone
          ? undefined
          : {
              id: marker,
              treeId: "tree1",
              kind: "pruned",
              data: { version: 1, nodes: [parent] },
              updatedAt: at,
            },
      );
    }
    return edited(world, "treeRecords", key, at, (record) => {
      const data = record.data as Json;
      data[act % 4 === 2 ? "text" : "direction"] = textOf(step);
      return record;
    });
  },
  outline: (world, step, at) =>
    edited(world, "outlines", "o1", at, (record) => ({
      ...record,
      books: [{ id: "k", title: textOf(step), chapters: [] }],
    })),
  facts: (world, step, at) =>
    edited(world, "worldEntries", "d2", at, (record) => ({
      ...record,
      facts: { born: textOf(step) },
    })),
  reply: (world, step, at) => {
    const about =
      step.pick[2] % 2
        ? { kind: "chapter", chapter: `c${step.id}` }
        : undefined;
    const pending = topicIn(world)?.pending;
    // Another message joins the turn that is running.
    if (isObject(pending))
      return say(
        world,
        at,
        textOf(step),
        (topic, index) => ({
          ...topic,
          pending: {
            ...pending,
            first: pending.first ?? pending.messageId,
            messageId: messageAt(index, "").id,
          } as Json,
        }),
        about,
      );
    return say(
      world,
      at,
      textOf(step),
      (topic, index) => ({
        ...topic,
        session: topic.session ?? `session${step.id}`,
        ...(step.pick[1] % 2
          ? { pending: pendingAt(index, Number(topic.answered) + 1) }
          : {}),
      }),
      about,
    );
  },
  answer: (world, step, at) => {
    const pending = topicIn(world)?.pending;
    if (!isObject(pending)) return world;
    return say(world, at, textOf(step), ({ pending: _, ...topic }) => ({
      ...topic,
      answered: pending.run ?? 0,
    }));
  },
  topic: (world, step, at) =>
    topicIn(world) === undefined
      ? world
      : inTopic(world, at, (topic) =>
          step.pick[1] % 2
            ? { ...topic, title: textOf(step) }
            : topic.status === "open"
              ? {
                  ...topic,
                  status: step.pick[2] % 2 ? "resolved" : "archived",
                  closedAt: at,
                }
              : { ...topic, status: "open", closedAt: null },
        ),
  undo: (world, step, at, { device }) => undo(world, step, at, device),
  restore: (world, step, at, { past }) => {
    const before = choose(past, step.pick[0]);
    if (before === undefined) return world;
    // An earlier state says nothing of what has clashed since.
    const next = new Map(withoutConflicts(before));
    for (const [name, held] of world)
      if (readConflict(held) !== null) next.set(name, held);
    for (const [name, held] of next)
      if (!same0(held, world.get(name))) next.set(name, { ...held, at });
      else next.set(name, world.get(name) as Held);
    return next;
  },
  settle: (world, step, at) => {
    const open = [...world.values()].flatMap(
      (held) => openConflict(held, world) ?? [],
    );
    const conflict = choose(open, step.pick[0]);
    if (!conflict) return world;
    const text = choose(conflict.texts, step.pick[2]) as Text;
    // A text that can't be taken leaves everything as it is, as in the app.
    return (
      settle(world, conflict, step.pick[1] % 3 === 0 ? null : text, at) ?? world
    );
  },
} satisfies Record<string, Write>;

const same0 = (a: Held, b: Held | undefined) =>
  b !== undefined &&
  a.parts.size === b.parts.size &&
  [...a.parts].every(
    ([part, value]) =>
      canonicalJson(value) === canonicalJson(b.parts.get(part) ?? null),
  );

/**
 * Takes one change back, as worldcrafter-cphx does: only where the part still
 * says what the change left. A record goes back whole or not at all, but for
 * a document's paragraphs, which go back one by one.
 */
export function undoEntry(
  world: World,
  entry: Pick<HistoryEntry, "records">,
  at: number,
): World {
  const next = new Map(world);
  for (const change of entry.records) {
    const { collection, key, parts } = change;
    const name = nameOf(collection, key);
    const held = next.get(name);
    if (collection === "talkRecords" || collection === "agentRecords") continue;
    if (key.startsWith("sync-conflict:")) continue;
    const stands = parts.every(({ part, after }) =>
      same(held?.parts.get(part), after),
    );
    const old = undoneParts(held?.parts ?? new Map(), parts);
    if (change.after === null) {
      if (held === undefined)
        next.set(name, { collection, key, at, parts: old });
    } else if (held === undefined) continue;
    else if (change.before === null) {
      if (stands && parts.length === held.parts.size) next.delete(name);
    } else if (stands) next.set(name, { ...held, at, parts: old });
    else if (collection === "documents") {
      const plain = parts.filter(
        ({ part, before, after }) =>
          (part === "title" || part.startsWith("block:")) &&
          before !== undefined &&
          after !== undefined &&
          same(held.parts.get(part), after),
      );
      if (plain.length > 0)
        next.set(name, { ...held, at, parts: undoneParts(held.parts, plain) });
    }
  }
  return next;
}

function undoneParts(parts: Held["parts"], changed: RecordChange["parts"]) {
  const next = new Map(parts);
  for (const { part, before } of changed)
    if (before === undefined) next.delete(part);
    else next.set(part, before);
  return next;
}

/** The entry an undo takes back: one of the last few this device has. */
export function undoneBy(
  step: Step,
  { landed, unsent }: Own["device"],
): HistoryEntry | undefined {
  const entries = [...landed, ...unsent];
  return entries[entries.length - 1 - (step.pick[0] % 6)];
}

/** Whether the last undo of `change` stands, and so the app has none to do. */
function isUndone(change: string, made: ReadonlySet<string>): boolean {
  let last: string | null = null;
  for (let nth = 1; made.has(`undo/${nth}/${change}`); nth++)
    last = `undo/${nth}/${change}`;
  return last !== null && !isUndone(last, made);
}

/** What the app calls the next undo of `change` (`undo/undo.ts`). */
export function undoOf(
  change: string,
  { landed, unsent }: Own["device"],
): string {
  const made = new Set([...landed, ...unsent].map((entry) => entry.change));
  for (let nth = 1; ; nth++) {
    const name = `undo/${nth}/${change}`;
    if (!made.has(name)) return name;
  }
}

function undo(
  world: World,
  step: Step,
  at: number,
  device: Own["device"],
): World {
  const entry = undoneBy(step, device);
  const { landed, unsent } = device;
  const made = new Set([...landed, ...unsent].map(({ change }) => change));
  if (entry === undefined || isUndone(entry.change, made)) return world;
  const next = undoEntry(world, entry, at);
  // The app holds back what it couldn't read afterwards.
  return loadProblem(next, world) === null ? next : world;
}

// ------------------------------------------------------------------ Steps

const SYNCS = [
  /** All of it, unless the request or the answer is lost on the way. */
  "sync",
  /** One leg at a time, with anything in between. */
  "pull",
  "send",
  "arrive",
  "hear",
  "lose",
] as const;

/** Earlier states a device could still restore. */
export const PAST = 6;

/** Clocks disagree, by more than the time between steps. */
export const timeOf = ({ id, device }: Pick<Step, "id" | "device">) =>
  1000 + id * 10 + device * 500;

export type Act = keyof typeof WRITES | (typeof SYNCS)[number];

/** How often each happens, out of all of them. */
const WEIGHTS: Readonly<Record<Act, number>> = {
  editBlock: 14,
  addBlock: 4,
  deleteBlock: 4,
  moveBlock: 4,
  addSegment: 2,
  accept: 3,
  reject: 1,
  title: 2,
  addDocument: 1,
  deleteDocument: 1,
  editScene: 5,
  placeScene: 2,
  addScene: 2,
  deleteScene: 2,
  moveScene: 3,
  count: 3,
  position: 3,
  premise: 2,
  rule: 7,
  beat: 7,
  alternative: 7,
  tree: 5,
  outline: 2,
  facts: 2,
  reply: 5,
  answer: 4,
  topic: 3,
  undo: 10,
  restore: 1,
  settle: 6,
  sync: 22,
  pull: 6,
  send: 6,
  arrive: 6,
  hear: 4,
  lose: 2,
};

/** Mulberry32: small, and the same on every machine. */
export function randomFrom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}

const ACTS = Object.keys(WEIGHTS) as Act[];
/**
 * What an ordinary run may be about. A kind that came later is only in runs
 * that ask for it: one more kind here would change the steps of every seed,
 * and the seeds known to find a fault would no longer find it.
 */
const ORDINARY = ACTS.filter((act) => act !== "rule");
/** What every run has, whatever else it is about. */
const ALWAYS: ReadonlySet<Act> = new Set<Act>(["undo", "settle", ...SYNCS]);

/**
 * The steps of a seed. Two runs in three keep to a few kinds of change in a
 * few places, because devices that write all over a world seldom meet. With
 * `only`, a run keeps to those kinds in a few places.
 */
export function stepsFrom(
  seed: number,
  length: number,
  only?: readonly Act[],
): Step[] {
  const random = randomFrom(seed);
  const focus = [0, 3, 8][random() % 3] ?? 0;
  const about = new Set(
    only ??
      (focus === 0
        ? ORDINARY
        : Array.from(
            { length: focus },
            () => ORDINARY[random() % ORDINARY.length] as Act,
          )),
  );
  const tickets = ACTS.filter(
    (act) => ALWAYS.has(act) || about.has(act),
  ).flatMap((act) => Array<Act>(WEIGHTS[act]).fill(act));
  const places = focus === 0 && !only ? 1000 : ([6, 12, 60][random() % 3] ?? 6);
  // Devices write in stretches, as people do.
  let device = 0;
  return Array.from({ length }, (_, index) => {
    if (random() % 4 === 0) device = random() % DEVICES.length;
    return {
      // Unlike any number in the starting world.
      id: index + 101,
      device,
      act: tickets[random() % tickets.length] as Act,
      pick: [random() % places, random() % places, random() % places],
    };
  });
}

/** One device deletes what another writes in: where the rare faults are. */
export const DELETIONS: readonly Act[] = [
  "editBlock",
  "title",
  "deleteDocument",
  "editScene",
  "deleteScene",
];

/** A scene's beats and the scene and prose they are in. */
export const BEATS: readonly Act[] = [
  "beat",
  "editBlock",
  "editScene",
  "deleteScene",
  "restore",
];

/** The world's rules, beside other records of the story. */
export const RULES: readonly Act[] = [
  "rule",
  "editScene",
  "premise",
  "restore",
];

/** `reduce` for a run that has to be awaited. */
export async function reduceLater(
  steps: readonly Step[],
  fails: (steps: readonly Step[]) => Promise<boolean>,
): Promise<Step[]> {
  const search = reducing(steps);
  let next = search.next();
  while (!next.done) next = search.next(await fails(next.value));
  return next.value;
}

/** The fewest of `steps` that still fail, found by leaving out what can be. */
export function reduce(
  steps: readonly Step[],
  fails: (steps: readonly Step[]) => boolean,
): Step[] {
  const search = reducing(steps);
  let next = search.next();
  while (!next.done) next = search.next(fails(next.value));
  return next.value;
}

/** Asks of one list of steps after another whether it fails. */
function* reducing(
  steps: readonly Step[],
): Generator<readonly Step[], Step[], boolean> {
  let kept = [...steps];
  for (let size = kept.length >> 1; size >= 1; ) {
    let smaller = false;
    for (let at = 0; at < kept.length; ) {
      const without = [...kept.slice(0, at), ...kept.slice(at + size)];
      if (yield without) {
        kept = without;
        smaller = true;
      } else at += size;
    }
    if (size > 1) size >>= 1;
    else if (!smaller) break;
  }
  return kept;
}

export const printSteps = (steps: readonly Step[]) =>
  steps
    .map(
      ({ id, device, act, pick }) =>
        `  ${DEVICES[device]} ${act} ${pick.join(" ")}  (step ${id})`,
    )
    .join("\n");
