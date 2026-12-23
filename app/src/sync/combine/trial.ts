/**
 * Long random runs of three devices and a server, and what must hold after
 * them (mission worldcrafter-ezlm, criteria 1 and 2).
 *
 * A run is a list of steps. Each step does what its numbers say to whatever
 * the world then holds, so a step still means something once others are taken
 * out, and a failing run can be cut down to the steps that make it fail.
 *
 * Every text written is unlike any other (`‹12›`), so whether a text is still
 * somewhere is a search, and the check knows nothing of how merging works.
 * A field such as a number or a choice has no such text, so what each side
 * made of it is followed at every combination instead (`checkFields`).
 */

import { canonicalJson } from "../../storage/canonical";
import {
  type HistoryEntry,
  type RecordChange,
  splitRecord,
} from "../../storage/change-log";
import type { JsonValue } from "../../storage/types";
import {
  type Conflict,
  conflictName,
  readConflict,
  sameText,
  type Text,
} from "./conflicts";
import { jsonOf } from "./loads";
import { clusterOf, clustersChanged, placeOf } from "./merge";
import { type Answer, ModelDevice, ModelServer, type Push } from "./model";
import { takeText } from "./settle";
import {
  baseWorld,
  beat,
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
} from "./trial-world";
import {
  type Held,
  isObject,
  isTime,
  meaning,
  nameOf,
  type RecordName,
  recordOf,
  replay,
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

// ------------------------------------------------------------------ Texts

const TEXT = /‹[^›]+›/g;
const textsOf = new WeakMap<Held, readonly string[]>();
function textsIn(world: World): Set<string> {
  const found = new Set<string>();
  for (const held of world.values()) {
    let texts = textsOf.get(held);
    if (texts === undefined) {
      // What a conflict says stood in place is a note, and offers no text.
      const said = readConflict(held)?.texts ?? [...held.parts.values()];
      texts = JSON.stringify(said).match(TEXT) ?? [];
      textsOf.set(held, texts);
    }
    for (const text of texts) found.add(text);
  }
  return found;
}

const withoutConflicts = (world: World): World =>
  new Map([...world].filter(([, held]) => readConflict(held) === null));

/** A text taken out of a device's world by something done there. */
interface Replaced {
  readonly text: string;
  readonly device: string;
  readonly entry: string;
  /** Entries that had replaced it elsewhere by then, as this device knew. */
  readonly after: readonly string[];
  /** What the same step wrote in its place. */
  readonly by: readonly string[];
  /** Whether the whole record it was in was deleted. */
  readonly whole: boolean;
}

/** A write to one record, as the device that made it saw it. */
interface Wrote {
  readonly entry: string;
  readonly before: Held | undefined;
  readonly after: Held | undefined;
}

/** A conflict ended on a device, by a dismissal or by taking a text. */
interface Ended {
  readonly conflict: Conflict;
  /** Every entry its device had then. */
  readonly known: ReadonlySet<string>;
  /** What stood in place there from then on. */
  readonly place: Text | null;
}

// ------------------------------------------------------------------ Writing

type Write = (world: World, step: Step, at: number, own: Own) => World;

/** What a device remembers besides its world. */
interface Own {
  readonly device: ModelDevice;
  /** Earlier states it could restore. */
  readonly past: World[];
  /** Every value this device put in a part itself (`written`). */
  readonly wrote: Set<string>;
}

const written = (name: string, part: string, value: JsonValue | undefined) =>
  JSON.stringify([name, part, value === undefined ? null : meaning(value)]);

const choose = <T>(items: readonly T[], pick: number): T | undefined =>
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
      data: { ...message.data, createdAt: at },
      updatedAt: at,
    }),
  );
}

const WRITES = {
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
    return inOrder(
      edited(world, "storyRecords", key, at, () => undefined),
      at,
      (order) => order.filter((id) => `scene/${id}` !== key),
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
  beat: inPassages("passage-beats:d1", (data, step) => {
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
  }),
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
  reply: (world, step, at) =>
    // The app asks for the waiting question to be tried again first.
    isObject(topicIn(world)?.pending)
      ? world
      : say(world, at, textOf(step), (topic, index) => ({
          ...topic,
          session: topic.session ?? `session${step.id}`,
          ...(step.pick[1] % 2
            ? { pending: pendingAt(index, Number(topic.answered) + 1) }
            : {}),
        })),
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
      (held) => readConflict(held) ?? [],
    );
    const conflict = choose(open, step.pick[0]);
    if (!conflict) return world;
    const text = choose(conflict.texts, step.pick[2]) as Text;
    const next = new Map(
      step.pick[1] % 3 === 0 ? world : takeText(world, conflict, text, at),
    );
    next.delete(conflictName(conflict));
    return next;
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

function undo(
  world: World,
  step: Step,
  at: number,
  device: ModelDevice,
): World {
  const entries = [...device.landed, ...device.unsent];
  const entry = entries[entries.length - 1 - (step.pick[0] % 6)];
  if (entry === undefined) return world;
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
/** What every run has, whatever else it is about. */
const ALWAYS: ReadonlySet<Act> = new Set<Act>(["undo", "settle", ...SYNCS]);

/**
 * The steps of a seed. Two runs in three keep to a few kinds of change in a
 * few places, because devices that write all over a world seldom meet.
 */
export function stepsFrom(seed: number, length: number): Step[] {
  const random = randomFrom(seed);
  const focus = [0, 3, 8][random() % 3] ?? 0;
  const about = new Set(
    focus === 0
      ? ACTS
      : Array.from({ length: focus }, () => ACTS[random() % ACTS.length]),
  );
  const tickets = ACTS.filter(
    (act) => ALWAYS.has(act) || about.has(act),
  ).flatMap((act) => Array<Act>(WEIGHTS[act]).fill(act));
  const places = focus === 0 ? 1000 : ([6, 12, 60][random() % 3] ?? 6);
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

// ------------------------------------------------------------------ A run

export interface RunStats {
  readonly entries: number;
  readonly revisions: number;
  /** Combinations that had unsent entries to rebase. */
  readonly rebases: number;
  /** Combinations of entries that an earlier one had already rebased. */
  readonly retries: number;
  /** Entries that listed conflicts, retries included. */
  readonly conflicts: number;
  /** Pushes another device's got ahead of. */
  readonly refused: number;
  /** Pushes that landed unheard, and were found by a pull. */
  readonly found: number;
}

class TrialError extends Error {}
const fail = (message: string): never => {
  throw new TrialError(message);
};

interface InFlight {
  readonly own: Own;
  readonly push: Push;
  answer: Answer | null;
}

/** Runs `steps`, then syncs every device; throws on what doesn't hold. */
function run(steps: readonly Step[]): RunStats {
  const start = baseWorld();
  const server = new ModelServer(start);
  const states: World[] = [start];
  const owns = DEVICES.map(
    (id): Own => ({
      device: new ModelDevice(id, start),
      past: [start],
      wrote: new Set(),
    }),
  );
  let network: InFlight[] = [];
  let replaced: Replaced[] = [];
  const authors = new Map(
    [...textsIn(start)].map((text) => [text, new Set<string>()]),
  );
  const wrote = new Map<RecordName, Wrote[]>();
  const ended: Ended[] = [];
  const stats = { rebases: 0, retries: 0, conflicts: 0, refused: 0, found: 0 };
  const moved = new Set<string>();

  const write = (own: Own, step: Step, at: number) => {
    const { device } = own;
    const write: Write = WRITES[step.act as keyof typeof WRITES];
    const before = device.world;
    const next = write(before, step, at, own);
    const problem = loadProblem(next, before);
    if (problem) fail(`the trial itself wrote an unreadable world: ${problem}`);
    const entry = device.save(next, at);
    if (entry === null) return;
    for (const { collection, key, parts } of entry.records)
      for (const { part, after } of parts)
        own.wrote.add(written(nameOf(collection, key), part, after));
    const old = textsIn(before);
    const now = textsIn(next);
    const known = new Set(
      [...device.landed, ...device.unsent].map(nameOfEntry),
    );
    for (const { collection, key } of entry.records) {
      const name = nameOf(collection, key);
      const [was, is] = [before.get(name), next.get(name)];
      const made = { entry: nameOfEntry(entry), before: was, after: is };
      wrote.set(name, [...(wrote.get(name) ?? []), made]);
      const conflict = readConflict(was);
      if (conflict && !is)
        ended.push({
          conflict,
          place: placeOf(conflict, next),
          known: new Set([...known].filter((name) => name !== made.entry)),
        });
    }
    // A text put back is in use again, whatever this device knew of its end.
    // Only what had ended it before the edit this takes back still has.
    const back = [...now].filter((text) => !old.has(text));
    const placed = textsIn(withoutConflicts(before));
    // Taking a listed text puts it in place too.
    for (const text of textsIn(withoutConflicts(next)))
      if (!placed.has(text))
        authors.set(text, (authors.get(text) ?? new Set()).add(device.id));
    const undone = replaced.filter(
      ({ text, entry }) => back.includes(text) && known.has(entry),
    );
    replaced = replaced.filter(
      (end) =>
        !undone.includes(end) ||
        // An edit and its undo leave what was there, and that went with the
        // record another device deleted, though this one kept the record for
        // something else.
        (end.whole && end.device !== device.id) ||
        undone.some(
          ({ text, after }) => text === end.text && after.includes(end.entry),
        ),
    );
    for (const text of old)
      if (!now.has(text))
        replaced.push({
          after: replaced
            .filter((end) => end.text === text && known.has(end.entry))
            .map(({ entry }) => entry),
          text,
          device: device.id,
          entry: nameOfEntry(entry),
          whole: entry.records.some(
            ({ after, parts }) =>
              after === null && JSON.stringify(parts).includes(text),
          ),
          by: entry.records.flatMap(({ parts }) =>
            parts.flatMap(({ before, after }) =>
              JSON.stringify(before ?? null).includes(text)
                ? (JSON.stringify(after ?? null).match(TEXT) ?? [])
                : [],
            ),
          ),
        });
    own.past.push(before);
    if (own.past.length > 6) own.past.shift();
  };

  const pull = (own: Own, at: number) => {
    const { device } = own;
    const { agreed, unsent, sentUpTo, world: before } = device;
    device.take(server.pull(agreed.rev), at);
    if (device.agreed.rev === agreed.rev) return;
    if (!sameWorld(device.agreed.world, states[device.agreed.rev] as World))
      fail(`${device.id} agreed on something the server never held`);
    // What landed without this device hearing of it was agreed on first.
    const landed = unsent.filter(({ seq }) => seq <= device.sentUpTo);
    const from = replay(agreed.world, landed);
    const waiting = unsent.filter(({ seq }) => seq > device.sentUpTo);
    if (device.sentUpTo > sentUpTo) stats.found += 1;
    if (waiting.length > 0 && !sameWorld(from, device.agreed.world)) {
      stats.rebases += 1;
      if (waiting.some((entry) => moved.has(nameOfEntry(entry))))
        stats.retries += 1;
      for (const entry of waiting) moved.add(nameOfEntry(entry));
    }
    if (device.unsent.length > waiting.length) stats.conflicts += 1;
    checkRebase(from, device, waiting);
    checkDeletions(from, device.agreed.world, before, device.world);
    checkFields(from, device.agreed.world, before, device.world);
    checkPlaces(own, device.agreed.world, before);
  };

  const send = (own: Own): InFlight | null => {
    const push = own.device.build();
    return push && { own, push, answer: null };
  };
  const arrive = (request: InFlight) => {
    request.answer = server.push(request.push);
    if (request.answer.kind === "out_of_step")
      fail(`${request.push.device} sent entries out of step`);
    if (request.answer.kind === "moved") stats.refused += 1;
    if (request.answer.kind === "taken") states.push(server.records);
  };
  const hear = ({ own, push, answer }: InFlight) => {
    if (answer) own.device.hear(push, answer);
  };

  const act = (step: Step) => {
    const own = owns[step.device] as Own;
    // Clocks disagree, by more than the time between steps.
    const at = 1000 + step.id * 10 + step.device * 500;
    const { act, pick } = step;
    const take = (waiting: InFlight[]) => {
      const found = choose(waiting, pick[0]);
      if (found) network = network.filter((other) => other !== found);
      return found;
    };
    switch (act) {
      case "sync": {
        pull(own, at);
        const request = send(own);
        // Lost before the server has it, or while it takes it.
        if (request === null || pick[1] % 6 === 0) return;
        arrive(request);
        if (pick[1] % 6 !== 1) hear(request);
        return;
      }
      case "pull":
        return pull(own, at);
      case "send": {
        const request = send(own);
        if (request) network.push(request);
        return;
      }
      case "arrive": {
        const waiting = network.filter(({ answer }) => answer === null);
        const found = choose(waiting, pick[0]);
        if (found) arrive(found);
        return;
      }
      case "hear": {
        const found = take(network.filter(({ answer }) => answer !== null));
        if (found) hear(found);
        return;
      }
      case "lose":
        take(network);
        return;
      default:
        return write(own, step, at);
    }
  };

  for (const step of steps) {
    act(step);
    checkDevice((owns[step.device] as Own).device);
  }
  const last = (steps.at(-1)?.id ?? 0) + 1;
  for (let round = 0; round < 3; round++)
    owns.forEach((own, index) => {
      pull(own, 1000 + (last + round) * 10 + index * 500);
      const request = send(own);
      if (request) {
        arrive(request);
        hear(request);
      }
    });
  finish(server, states, owns, replaced, authors);
  checkEnded(server.records, ended, wrote);
  return {
    entries: server.log.length,
    revisions: server.rev,
    ...stats,
  };
}

/**
 * A text that somebody settled is listed again only if it was written again,
 * or by someone the settling device hadn't heard from.
 */
function checkEnded(
  final: World,
  ended: readonly Ended[],
  wrote: ReadonlyMap<RecordName, readonly Wrote[]>,
): void {
  for (const { conflict, known, place } of ended) {
    const open = readConflict(final.get(conflictName(conflict)));
    const name = nameOf(conflict.collection, conflict.key);
    const says = (held: Held | undefined) =>
      placeOf(conflict, new Map(held ? [[name, held]] : []));
    for (const text of open?.texts ?? []) {
      if (!conflict.texts.some((other) => sameText(other, text))) continue;
      // It stood there then, so it is listed once somebody replaces it. Until
      // they do, only the settled conflict itself can say it.
      const stands = placeOf(conflict, final);
      const replaced = !(stands && sameText(stands, text));
      if (place && sameText(place, text) && replaced) continue;
      const again = (wrote.get(name) ?? []).some(({ entry, before, after }) => {
        const [was, is] = [says(before), says(after)];
        return (
          !known.has(entry) &&
          is !== null &&
          sameText(is, text) &&
          !(was && sameText(was, text))
        );
      });
      if (!again)
        fail(`${canonicalJson(text)} of ${name} was settled, and is back`);
    }
  }
}

const nameOfEntry = ({ device, seq }: Pick<HistoryEntry, "device" | "seq">) =>
  `${device}/${seq}`;

const said = new WeakMap<Held, string>();
const saying = (held: Held | undefined): string => {
  if (held === undefined) return "nothing";
  let text = said.get(held);
  if (text === undefined) {
    text = canonicalJson(jsonOf(held));
    said.set(held, text);
  }
  return text;
};
function difference(a: World, b: World): string | null {
  for (const name of new Set([...a.keys(), ...b.keys()])) {
    const [x, y] = [a.get(name), b.get(name)];
    if (x !== y && saying(x) !== saying(y))
      return `${name}: ${saying(x)} and ${saying(y)}`;
  }
  return null;
}
const sameWorld = (a: World, b: World) => difference(a, b) === null;

function checkDevice(device: ModelDevice): void {
  const units = new Set<string>();
  for (const [name, held] of device.world) {
    const conflict = readConflict(held);
    if (conflict === null) continue;
    const { collection, key, unit, texts } = conflict;
    const about = JSON.stringify([collection, key, unit]);
    if (units.has(about)) fail(`${about} has two open conflicts`);
    units.add(about);
    if (name !== conflictName(conflict) || texts.length === 0)
      fail(`${name} is not a conflict`);
    if (new Set(texts.map(canonicalJson)).size !== texts.length)
      fail(`${name} lists a text twice`);
  }
}

/** What rebasing promises of each entry (`architecture.md`, "Combining"). */
function checkRebase(
  from: World,
  device: ModelDevice,
  entries: readonly HistoryEntry[],
): void {
  const server = device.agreed.world;
  const contested = clustersChanged(from, server);
  let world = server;
  entries.forEach((old, index) => {
    const entry =
      device.unsent[index] ?? fail(`${nameOfEntry(old)} is missing`);
    const { records: _, ...name } = entry;
    const { records: __, ...oldName } = old;
    if (canonicalJson(name) !== canonicalJson(oldName))
      fail(`${nameOfEntry(old)} became ${canonicalJson(name)}`);
    const free = old.records.every(
      ({ collection, key }) => !contested.has(clusterOf(collection, key)),
    );
    if (free && entry !== old)
      fail(`${nameOfEntry(old)} changed, and nobody touched its records`);
    checkEntry(world, entry);
    const next = replay(world, [entry]);
    checkMeaning(server, old, entry, next);
    const problem = loadProblem(next, world);
    if (problem) fail(`after ${nameOfEntry(entry)}: ${problem}`);
    world = next;
  });
  const listed = device.unsent.slice(entries.length);
  if (listed.length > 1) fail("conflicts took more than one entry");
  for (const [name, held] of device.world) checkParted(name, held);
  const differs = difference(replay(world, listed), device.world);
  if (differs)
    fail(`${device.id} doesn't hold what its entries say: ${differs}`);
}

const parted = new WeakSet<Held>();
/** Storage reads a record's parts anew, so the log has to name those. */
function checkParted(name: string, held: Held): void {
  if (parted.has(held)) return;
  parted.add(held);
  const parts = splitRecord(held.collection, recordOf(held));
  const said = (of: Held["parts"]) => canonicalJson(Object.fromEntries(of));
  if (said(parts) !== said(held.parts))
    fail(`${name} is in other parts once stored`);
}

const ITEM = /^(block|beat|branch|version):/;

/** What one device deleted and is still there says so in a conflict. */
function checkDeletions(
  agreed: World,
  server: World,
  local: World,
  combined: World,
): void {
  const lists = ({ collection, key }: Held, unit: string | null) =>
    readConflict(
      combined.get(conflictName({ collection, key, unit })),
    )?.texts.some((text) => "gone" in text) ?? false;
  for (const [name, held] of agreed) {
    const now = combined.get(name);
    // Of a discussion, the topic says it for its messages.
    if (!now || readConflict(held) || name.includes("/message/")) continue;
    const [there, here] = [server.get(name), local.get(name)];
    if (there === undefined || here === undefined) {
      if (!lists(held, null)) fail(`${name} outlived its deletion, unlisted`);
      continue;
    }
    for (const part of held.parts.keys()) {
      if (!ITEM.test(part) || !now.parts.has(part)) continue;
      if (there.parts.has(part) && here.parts.has(part)) continue;
      // An AI segment is only a frame, and a passage says it for its versions.
      if (now.parts.has(part.replace("block:", "children:"))) continue;
      const passage = part.replace(/^version:(.*?)\/.*$/, "branch:$1");
      if (!lists(held, part) && !lists(held, passage))
        fail(`${part} of ${name} outlived its deletion, unlisted`);
    }
  }
}

/** The conflicts of a world that are about parts, by the record's name. */
function conflictsIn(world: World): Map<RecordName, Conflict[]> {
  const found = new Map<RecordName, Conflict[]>();
  for (const held of world.values()) {
    const conflict = readConflict(held);
    if (conflict === null || conflict.unit === null) continue;
    const name = nameOf(conflict.collection, conflict.key);
    found.set(name, [...(found.get(name) ?? []), conflict]);
  }
  return found;
}

/** What a conflict's text says of one part of its unit. */
function valueIn(text: Text, unit: string, part: string) {
  if ("gone" in text) return undefined;
  if (!unit.includes("+")) return text.value;
  return isObject(text.value) ? text.value[part] : undefined;
}

/** Content or data taken as one piece, as the merge does when shapes differ. */
const wholeOf = (held: Held, unit: string) =>
  Reflect.get(jsonOf(held), unit) as JsonValue | undefined;

/**
 * Whatever a device made of a part, be it a text, a number or a choice, is in
 * place after combining or listed for that part. A text in a conflict stays
 * there unless the other device, which had it in view, did away with it.
 */
function checkFields(
  agreed: World,
  server: World,
  local: World,
  combined: World,
): void {
  const was = conflictsIn(agreed);
  const theirs = conflictsIn(server);
  const ours = conflictsIn(local);
  const listed = conflictsIn(combined);
  for (const [name, now] of combined) {
    const old = agreed.get(name);
    const there = server.get(name);
    const here = local.get(name);
    // `checkDeletions` has the records one of them lacks.
    if (!old || !there || !here || now.collection === "agentRecords") continue;
    if (there === old && here === old) continue;
    if (readConflict(now) || now.key === "sceneOrder") continue;
    // Messages are numbered again, not combined. Their texts are followed.
    if (name.includes("/message/")) continue;
    const open = listed.get(name) ?? [];
    const sides: [string, Held][] = [
      ["the server", there],
      ["this device", here],
    ];
    const kept = (side: Held, part: string) => {
      const value = side.parts.get(part);
      if (same(now.parts.get(part), value)) return true;
      return open.some(({ unit, texts }) => {
        if (unit === null) return false;
        if (unit === "content" || unit === "data") {
          const whole = wholeOf(side, unit);
          return (
            same(whole, wholeOf(now, unit)) ||
            texts.some((text) => same(valueIn(text, unit, unit), whole))
          );
        }
        return (
          unit.split("+").includes(part) &&
          texts.some((text) => same(valueIn(text, unit, part), value))
        );
      });
    };
    for (const part of new Set(
      [old, there, here].flatMap(({ parts }) => [...parts.keys()]),
    )) {
      if (isComposed(part) || isFrame([old, there, here], part)) continue;
      const holders = [old, there, here].filter(({ parts }) => parts.has(part));
      // `checkDeletions` has the items one of them lacks.
      if (ITEM.test(part) && holders.length < 3) continue;
      for (const [who, side] of sides)
        if (
          !same(side.parts.get(part), old.parts.get(part)) &&
          !kept(side, part)
        )
          fail(
            `${part} of ${name}, which ${who} made ${canonicalJson(side.parts.get(part) ?? null)}, is neither in place nor listed`,
          );
    }
    checkListed(name, now, open, [
      { held: old, conflicts: was.get(name) ?? [] },
      { held: there, conflicts: theirs.get(name) ?? [] },
      { held: here, conflicts: ours.get(name) ?? [] },
    ]);
  }
}
const isFrame = (sides: readonly Held[], part: string) =>
  part.startsWith("block:") &&
  sides.some(({ parts }) => parts.has(part.replace("block:", "children:")));

/** What a part or a coupled few say in a record, as a conflict would put it. */
function textAt(held: Held, unit: string): Text {
  const names = unit.split("+");
  const value =
    names.length > 1
      ? Object.fromEntries(
          names.flatMap((part) => {
            const one = held.parts.get(part);
            return one === undefined ? [] : [[part, one]];
          }),
        )
      : unit === "content" || unit === "data"
        ? wholeOf(held, unit)
        : held.parts.get(unit);
  return value === undefined ? { gone: true } : { value };
}

const hasOwner = ({ parts }: Held, unit: string) =>
  !unit.startsWith("version:") ||
  parts.has(unit.replace(/^version:(.*?)\/.*$/, "branch:$1"));

interface View {
  readonly held: Held;
  readonly conflicts: readonly Conflict[];
}

function checkListed(
  name: string,
  now: Held,
  open: readonly Conflict[],
  [was, theirs, ours]: readonly [View, View, View],
): void {
  const says = (a: Text, b: Text) =>
    "gone" in a || "gone" in b
      ? "gone" in a && "gone" in b
      : same(a.value, b.value);
  const inView = (view: View, unit: string, text: Text) =>
    // An alternative that went with its passage was not itself deleted.
    (hasOwner(view.held, unit) && says(textAt(view.held, unit), text)) ||
    view.conflicts.some(
      (other) => other.unit === unit && other.texts.some((t) => says(t, text)),
    );
  for (const [side, other] of [
    [theirs, ours],
    [ours, theirs],
  ] as const)
    for (const { unit, texts } of side.conflicts)
      for (const text of texts) {
        if (unit === null) continue;
        if (inView({ held: now, conflicts: open }, unit, text)) continue;
        if (inView(was, unit, text) && !inView(other, unit, text)) continue;
        fail(`${canonicalJson(text)} was listed for ${unit} of ${name}`);
      }
}

/**
 * When a clash is found, what stands is something this device put there.
 * Otherwise a text it never touched is in place of the other device's edit,
 * which is then only listed.
 */
function checkPlaces(
  { device, wrote }: Own,
  server: World,
  before: World,
): void {
  const [theirs, ours] = [conflictsIn(server), conflictsIn(before)];
  for (const [name, conflicts] of conflictsIn(device.world))
    for (const { unit, texts } of conflicts) {
      const held = device.world.get(name);
      if (unit === null || held === undefined) continue;
      const known = [...(theirs.get(name) ?? []), ...(ours.get(name) ?? [])]
        .filter((other) => other.unit === unit)
        .flatMap((other) => other.texts.map(canonicalJson));
      const found = texts.filter(
        (text) => !("gone" in text) && !known.includes(canonicalJson(text)),
      );
      if (found.length === 0) continue;
      const parts = unit.split("+");
      // The other device's edit stands, and what is listed is this one's.
      const there = server.get(name);
      if (
        there &&
        canonicalJson(textAt(there, unit)) === canonicalJson(textAt(held, unit))
      )
        continue;
      if (
        !parts.some((part) =>
          wrote.has(written(name, part, held.parts.get(part))),
        )
      )
        fail(
          `${device.id} never wrote ${canonicalJson(textAt(held, unit))}, which stands over ${canonicalJson(found[0])} in ${unit} of ${name}`,
        );
    }
}

/** Each `before` is what stood there. */
function checkEntry(world: World, entry: HistoryEntry): void {
  for (const { collection, key, before, parts } of entry.records) {
    const held = world.get(nameOf(collection, key));
    if ((held?.at ?? null) !== before)
      fail(`${nameOfEntry(entry)} has the wrong time before ${key}`);
    for (const change of parts)
      if (
        canonicalJson(held?.parts.get(change.part)) !==
        canonicalJson(change.before)
      )
        fail(`${nameOfEntry(entry)} says ${change.part} was something else`);
  }
}

/** Parts whose value a merge composes from both devices'. */
const isComposed = (part: string) =>
  isTime(part) ||
  /^(order|beats|branches|children:.*|versions:.*)$/.test(part) ||
  /^data:(nodes|messages|answered|session|pending|id|index)$/.test(part);

/**
 * A rebased entry still says what its change did: each part it kept is left
 * as the change left it, or, where the change took this device's own work
 * back, as the server has it.
 */
function checkMeaning(
  server: World,
  old: HistoryEntry,
  entry: HistoryEntry,
  next: World,
): void {
  const now = new Map(
    entry.records.map((change) => [
      nameOf(change.collection, change.key),
      change,
    ]),
  );
  for (const change of entry.records)
    for (const { part, after } of change.parts) {
      const held = next.get(nameOf(change.collection, change.key));
      if (!same(held?.parts.get(part), after))
        fail(`${nameOfEntry(entry)} doesn't leave ${part} as it says`);
    }
  for (const change of old.records) {
    const { collection, key } = change;
    if (key === "sceneOrder" || key.startsWith("sync-conflict:")) continue;
    if (collection === "talkRecords" && key.includes("/message/")) continue;
    const name = nameOf(collection, key);
    for (const { part, after } of change.parts) {
      const kept = now.get(name)?.parts.find((other) => other.part === part);
      if (kept === undefined || isComposed(part)) continue;
      // What it deleted is there for another device's edit to it.
      const there = server.get(name)?.parts;
      const passage = /^version:([^/]+)/.exec(part)?.[1];
      if (!there || (passage && !there.has(`branch:${passage}`))) continue;
      if (!same(kept.after, after) && !same(kept.after, there.get(part)))
        fail(
          `${nameOfEntry(entry)} left ${part} of ${key} as ${canonicalJson(kept.after)}, not ${canonicalJson(after)}`,
        );
    }
  }
}

function finish(
  server: ModelServer,
  states: readonly World[],
  owns: readonly Own[],
  replaced: readonly Replaced[],
  /** Every text ever saved, with the devices that put it in place. */
  authors: ReadonlyMap<string, ReadonlySet<string>>,
): void {
  const final = server.records;
  for (const { device } of owns) {
    if (device.unsent.length > 0) fail(`${device.id} never got to send`);
    const differs = difference(final, device.world);
    if (differs) fail(`${device.id} and the server differ in ${differs}`);
  }
  let world = states[0] as World;
  let rev = 0;
  const check = () => {
    const differs = difference(world, states[rev] as World);
    if (differs) fail(`the log and the records of revision ${rev}: ${differs}`);
  };
  for (const received of server.log) {
    if (received.rev !== rev) check();
    rev = received.rev;
    checkEntry(world, received.entry);
    const next = replay(world, [received.entry]);
    const problem = loadProblem(next, world);
    if (problem) fail(`after ${nameOfEntry(received.entry)}: ${problem}`);
    world = next;
  }
  check();
  const problem = loadProblem(final);
  if (problem) fail(`the final world doesn't load: ${problem}`);

  const there = textsIn(final);
  const ends = new Set(replaced.map(({ text }) => text));
  for (const text of authors.keys())
    if (!there.has(text) && !ends.has(text))
      fail(`${text} was saved, and is nowhere`);
  const inPlace = textsIn(withoutConflicts(final));
  // Another device may go back to an older text on purpose.
  const isOnly = (text: string, device: string) =>
    authors.get(text)?.size === 1 && authors.get(text)?.has(device);
  for (const { text, device, by } of replaced) {
    if (!inPlace.has(text) || !isOnly(text, device)) continue;
    for (const newer of by)
      if (isOnly(newer, device) && !inPlace.has(newer) && !ends.has(newer))
        fail(`${device}'s ${text} is back in place of its newer ${newer}`);
  }
}

// ------------------------------------------------------------------ Trials

type Outcome = { readonly stats: RunStats } | { readonly failure: string };

/** An unexpected throw is a failure too. */
function outcomeOf(steps: readonly Step[]): Outcome {
  try {
    return { stats: run(steps) };
  } catch (error) {
    if (error instanceof TrialError) return { failure: error.message };
    return {
      failure:
        error instanceof Error ? (error.stack ?? error.message) : `${error}`,
    };
  }
}

/** Why a run fails, or null. */
export function failureOf(steps: readonly Step[]): string | null {
  const outcome = outcomeOf(steps);
  return "failure" in outcome ? outcome.failure : null;
}

/** The fewest of `steps` that still fail, found by leaving out what can be. */
export function reduce(steps: readonly Step[]): Step[] {
  let kept = [...steps];
  for (let size = kept.length >> 1; size >= 1; ) {
    let smaller = false;
    for (let at = 0; at < kept.length; ) {
      const without = [...kept.slice(0, at), ...kept.slice(at + size)];
      if (failureOf(without) !== null) {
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

/** One seeded run. Throws with the seed and the shortest failing sequence. */
export function trial(seed: number, length: number): RunStats {
  const steps = stepsFrom(seed, length);
  const outcome = outcomeOf(steps);
  if ("stats" in outcome) return outcome.stats;
  const kept = reduce(steps);
  throw new Error(
    `seed ${seed}, ${length} steps: ${failureOf(kept)}\n` +
      `${kept.length} steps are enough:\n${printSteps(kept)}\n`,
  );
}
