/**
 * A small world for the trials, with one of everything decision 3 names, and
 * the checks the app makes when it loads one.
 */
import {
  parseBeatsRecord,
  parseBranchesRecord,
} from "../../app/passages-model";
import { validateDocument } from "../../content/schema";
import {
  EMPTY_STATE,
  type LoggedCollectionName,
  splitRecord,
} from "../../storage/change-log";
import type {
  AnnotationRecord,
  JsonValue,
  StoredStoryRecord,
  StoredTalkRecord,
  StoredTreeRecord,
} from "../../storage/types";
import { storyFromRecords } from "../../story/store";
import { readMessage, readTopic } from "../../talk/records";
import { emptyTimeline } from "../../time/timeline";
import { parseTreeRecord } from "../../trees/records";
import { readConflict } from "./conflicts";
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

export const beatsRecord = (beats: readonly Json[], anchors: Json = {}) => ({
  id: "passage-beats:d1",
  documentId: "d1",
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
      sceneRecord(id, { bookId: "k1", chapterId: "h1" }),
    ),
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

const joined = new WeakMap<Held, Json>();
/** `recordOf`, once for each record: a run asks for the same ones often. */
export function jsonOf(held: Held): Json {
  let record = joined.get(held);
  if (record === undefined) {
    record = recordOf(held);
    joined.set(held, record);
  }
  return record;
}

const loaded = new WeakMap<Held, string | null>();

/** Why the app couldn't load `held`; null when it can. */
function recordProblem(held: Held): string | null {
  const record: unknown = jsonOf(held);
  const problem = (): string | null => {
    switch (held.collection) {
      case "documents": {
        const { content } = record as { content: JsonValue };
        return validateDocument(content).match(
          () => null,
          (error) => JSON.stringify(error),
        );
      }
      case "annotations": {
        const annotation = record as AnnotationRecord;
        if (annotation.kind === "passage_beats")
          return parseBeatsRecord(annotation).match(
            () => null,
            (reason) => reason,
          );
        if (annotation.kind === "passage_branches")
          return parseBranchesRecord(annotation).match(
            () => null,
            (reason) => reason,
          );
        return readConflict(held) === null ? "not a conflict" : null;
      }
      case "talkRecords": {
        const talk = record as StoredTalkRecord;
        if (talk.kind === "topic")
          return readTopic(talk).match(
            () => null,
            ({ message }) => message,
          );
        return readMessage(talk).match(
          (message) => (message.id === talk.id ? null : "misnamed message"),
          ({ message }) => message,
        );
      }
      case "treeRecords":
        return parseTreeRecord(record as StoredTreeRecord) === null
          ? "unreadable tree record"
          : null;
      default:
        return null;
    }
  };
  let known = loaded.get(held);
  if (known === undefined) {
    known = problem();
    loaded.set(held, known);
  }
  return known;
}

/** Why the app couldn't load `world`; null when it can. */
export function loadProblem(world: World, before?: World): string | null {
  const story: Held[] = [];
  let changed = before === undefined;
  for (const [name, held] of world) {
    if (held.collection === "storyRecords") {
      story.push(held);
      if (before?.get(name) !== held) changed = true;
    }
    const problem = recordProblem(held);
    if (problem !== null) return `${name}: ${problem}`;
  }
  // A deleted record only takes items away, but may leave what named it.
  if (!changed && before)
    for (const [name, { collection }] of before)
      if (collection === "storyRecords" && !world.has(name)) changed = true;
  if (!changed) return null;
  return storyFromRecords(
    story.map((held) => jsonOf(held) as unknown as StoredStoryRecord),
  ).match(
    () => null,
    (error) => error.message,
  );
}
