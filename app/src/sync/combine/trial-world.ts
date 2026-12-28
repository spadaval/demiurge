/**
 * A small world for the trials, with one of everything decision 3 names, and
 * the checks the app makes when it loads one.
 */
import {
  EMPTY_STATE,
  type LoggedCollectionName,
  splitRecord,
} from "../../storage/change-log";
import type { JsonValue, StoredStoryRecord } from "../../storage/types";
import { emptyTimeline } from "../../time/timeline";
import { isKnown, recordProblem, storyProblem } from "./loads";
import { type Held, nameOf, recordOf, type World, worldOf } from "./world";

export type Json = { [key: string]: JsonValue };

export const paragraph = (id: string, text: string): Json => ({
  type: "p",
  id,
  children: [{ text }],
});

export const segment = (id: string, blocks: readonly Json[]): Json => ({
  type: "ai_segment",
  id,
  status: "ready",
  children: [...blocks],
});

export const documentRecord = (
  id: string,
  title: string,
  content: readonly Json[],
  updatedAt = 1,
) => ({ id, title, content: [...content], updatedAt });

export const storyRecord = (
  id: string,
  data: JsonValue,
  updatedAt = 1,
): StoredStoryRecord => ({
  id,
  kind: id.split("/")[0] as string,
  data,
  updatedAt,
});

export const sceneRecord = (id: string, more: Json = {}) =>
  storyRecord(`scene/${id}`, {
    id,
    title: `Scene ${id}`,
    summary: "",
    actors: [],
    depicts: [],
    pressures: [],
    ...more,
  });

export const beat = (id: string, summary: string): Json => ({
  id,
  name: id,
  summary,
  purpose: "",
  learns: "",
  holdsBack: "",
  createdAt: 1,
  updatedAt: 1,
});

export const reading = (
  id: string,
  text: string,
  isOriginal = false,
): Json => ({
  id,
  label: id,
  isOriginal,
  blocks: [paragraph(`${id}-text`, text)],
  source: { kind: "writer" },
  createdAt: 1,
  updatedAt: 1,
});

export const branch = (
  id: string,
  versions: readonly Json[],
  active: string,
): Json => ({
  id,
  kind: "blocks",
  scope: { kind: "blocks", blockIds: ["b1"] },
  originalVersionId: String(versions[0]?.id),
  activeVersionId: active,
  versions: [...versions],
  createdAt: 1,
  updatedAt: 1,
});

/** A beat as a record of its scene, with the fields it holds nothing in left out. */
export const beatRecord = (
  sceneId: string,
  id: string,
  summary: string,
  updatedAt = 1,
) =>
  storyRecord(
    `beat/${sceneId}/${id}`,
    { id, sceneId, name: id, summary, purpose: "", createdAt: 1, updatedAt },
    updatedAt,
  );

export const beatsRecord = (
  beats: readonly Json[],
  anchors: Json = {},
  documentId = "d1",
) => ({
  id: `passage-beats:${documentId}`,
  documentId,
  kind: "passage_beats",
  data: { version: 1, beats: [...beats], anchors },
  updatedAt: 1,
});

export const branchesRecord = (branches: readonly Json[]) => ({
  id: "passage-branches:d1",
  documentId: "d1",
  kind: "passage_branches",
  data: { version: 1, branches: [...branches] },
  updatedAt: 1,
});

const treeRecord = (part: string, kind: string, data: Json) => ({
  id: `tree1/${part}`,
  treeId: "tree1",
  kind,
  data: { version: 1, ...data },
  updatedAt: 1,
});

export const nodeRecord = (id: string, parent: string | null, text: string) =>
  treeRecord(`node/${id}`, "node", {
    id,
    parent,
    direction: "",
    text,
    createdAt: 1,
  });

export const messageAt = (index: number, body: string) => {
  const id = `talk1/message/${String(index).padStart(6, "0")}`;
  return {
    id,
    topicId: "talk1",
    kind: "message",
    data: {
      version: 1,
      id,
      topic: "talk1",
      index,
      author: { kind: "human" },
      body,
      calls: [],
      createdAt: index,
    },
    updatedAt: index,
  };
};

export const pendingAt = (index: number, run: number): Json => ({
  messageId: messageAt(index, "").id,
  run,
  request: { systemPrompt: "", model: null, sampler: null },
  context: {
    packet: { scope: { kind: "world" }, sections: [] },
    text: "",
  },
});

export const topicRecord = (messages: number, more: Json = {}) => ({
  id: "talk1/topic",
  topicId: "talk1",
  kind: "topic",
  data: {
    version: 1,
    id: "talk1",
    title: "Why the light went out",
    scope: { kind: "world" },
    status: "open",
    startedBy: { kind: "human" },
    session: "session1",
    messages,
    answered: 1,
    createdAt: 1,
    updatedAt: 1,
    closedAt: null,
    ...more,
  },
  updatedAt: 1,
});

export const BASE_RECORDS: {
  readonly [Name in LoggedCollectionName]: readonly object[];
} = {
  ...EMPTY_STATE,
  documents: [
    documentRecord("d1", "The lighthouse", [
      paragraph("b1", "‹b1›"),
      paragraph("b2", "‹b2›"),
      segment("g1", [paragraph("c1", "‹c1›"), paragraph("c2", "‹c2›")]),
      paragraph("b3", "‹b3›"),
    ]),
    documentRecord("d2", "The keeper", [
      paragraph("e1", "‹e1›"),
      paragraph("e2", "‹e2›"),
    ]),
  ],
  worldEntries: [{ documentId: "d2", facts: { born: "‹born›" }, updatedAt: 1 }],
  annotations: [
    beatsRecord([beat("x1", "‹x1›"), beat("x2", "‹x2›")], {
      b1: "x1",
      b2: null,
    }),
    // The beats of `d2` are records of its scene, and only its anchors are here.
    beatsRecord([], { e1: "y1", e2: null }, "d2"),
    branchesRecord([
      branch("r1", [reading("v1", "‹v1›", true), reading("v2", "‹v2›")], "v1"),
    ]),
  ],
  outlines: [
    {
      id: "o1",
      books: [{ id: "k", title: "‹o1›", chapters: [] }],
      updatedAt: 1,
    },
  ],
  storyRecords: [
    storyRecord("story", { version: 2, premise: "‹premise›" }),
    storyRecord("timeline", {
      version: emptyTimeline.version,
      worldUnit: emptyTimeline.worldUnit,
    }),
    storyRecord("sceneOrder", ["s1", "s2", "s3", "s4"]),
    ...["s1", "s2", "s3", "s4"].map((id) =>
      sceneRecord(id, {
        bookId: "k1",
        chapterId: "h1",
        ...(id === "s2" ? { documentId: "d2", beats: ["y1", "y2"] } : {}),
      }),
    ),
    beatRecord("s2", "y1", "‹y1›"),
    beatRecord("s2", "y2", "‹y2›"),
    storyRecord("count/n1", {
      id: "n1",
      label: "Votes",
      notes: "‹n1›",
      values: [],
    }),
    storyRecord("position/e1/world", {
      event: "e1",
      frame: "world",
      start: 10,
      end: 20,
      precision: null,
      authority: { level: "asserted" },
    }),
  ],
  talkRecords: [topicRecord(2), messageAt(1, "‹m1›"), messageAt(2, "‹m2›")],
  treeRecords: [
    treeRecord("tree", "tree", { id: "tree1", title: "‹tree›", createdAt: 1 }),
    nodeRecord("n1", null, "‹node1›"),
    nodeRecord("n2", "n1", "‹node2›"),
  ],
};

export const worldFrom = (
  records: { readonly [Name in LoggedCollectionName]?: readonly object[] },
): World =>
  worldOf({
    ...EMPTY_STATE,
    ...(records as unknown as Partial<typeof EMPTY_STATE>),
  });

export const baseWorld = (): World => worldFrom(BASE_RECORDS);

export const heldOf = (
  collection: LoggedCollectionName,
  key: string,
  record: object,
  at: number,
): Held => ({ collection, key, at, parts: splitRecord(collection, record) });

/** `world` with one record written: `change` gets its JSON to edit. */
export function edited(
  world: World,
  collection: LoggedCollectionName,
  key: string,
  at: number,
  change: (record: Json) => Json | undefined,
): World {
  const name = nameOf(collection, key);
  const held = world.get(name);
  const record = change(held ? structuredClone({ ...recordOf(held) }) : {});
  const next = new Map(world);
  if (record === undefined) next.delete(name);
  else next.set(name, heldOf(collection, key, record, at));
  return next;
}

// ------------------------------------------------------------------ Loading

/** Why the app couldn't load `held`; a kind it doesn't know is no trial's. */
const strictProblem = (held: Held): string | null =>
  recordProblem(held) ??
  (isKnown(held) ? null : `the trial wrote a ${held.collection} of no kind`);

/** Why the app couldn't load `world`; null when it can. */
export function loadProblem(world: World, before?: World): string | null {
  const story: Held[] = [];
  let changed = before === undefined;
  for (const [name, held] of world) {
    if (held.collection === "storyRecords") {
      story.push(held);
      if (before?.get(name) !== held) changed = true;
    }
    const problem = strictProblem(held);
    if (problem !== null) return `${name}: ${problem}`;
  }
  // A deleted record only takes items away, but may leave what named it.
  if (!changed && before)
    for (const [name, { collection }] of before)
      if (collection === "storyRecords" && !world.has(name)) changed = true;
  if (!changed) return null;
  return storyProblem(story);
}
