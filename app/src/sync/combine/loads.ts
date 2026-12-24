/**
 * The checks the app makes when it loads a world, for one that combining made.
 * A kind of record this build doesn't know is no problem here: the app leaves
 * it alone. Only the story refuses one, because it is read as a whole.
 */
import {
  PASSAGE_BEATS_KIND,
  PASSAGE_BRANCHES_KIND,
  parseBeatsRecord,
  parseBranchesRecord,
} from "../../app/passages-model";
import { validateDocument } from "../../content/schema";
import type {
  AnnotationRecord,
  JsonValue,
  StoredStoryRecord,
  StoredTalkRecord,
  StoredTreeRecord,
} from "../../storage/types";
import { storyFromRecords } from "../../story/store";
import { readMessage, readTopic } from "../../talk/records";
import { parseTreeRecord, TREE_RECORD_KINDS } from "../../trees/records";
import { CONFLICT_KIND, readConflict } from "./conflicts";
import { type Held, type RecordName, recordOf, type World } from "./world";

type Json = { [key: string]: JsonValue };

const joined = new WeakMap<Held, Json>();
/** `recordOf`, once for each record: the same ones are often asked for. */
export function jsonOf(held: Held): Json {
  let record = joined.get(held);
  if (record === undefined) {
    record = recordOf(held);
    joined.set(held, record);
  }
  return record;
}

const KINDS: Partial<Record<Held["collection"], readonly string[]>> = {
  annotations: [PASSAGE_BEATS_KIND, PASSAGE_BRANCHES_KIND, CONFLICT_KIND],
  talkRecords: ["topic", "message"],
  treeRecords: TREE_RECORD_KINDS,
};

/** Whether `recordProblem` knows how a record of this kind should be. */
export const isKnown = ({ collection, parts }: Held): boolean =>
  KINDS[collection]?.includes(String(parts.get("field:kind"))) ?? true;

const loaded = new WeakMap<Held, string | null>();

/** Why the app couldn't read `held`; null when it can, or needn't. */
export function recordProblem(held: Held): string | null {
  let known = loaded.get(held);
  if (known === undefined) {
    known = isKnown(held) ? problemOf(held) : null;
    loaded.set(held, known);
  }
  return known;
}

const NONE = () => null;

function problemOf(held: Held): string | null {
  const record: unknown = jsonOf(held);
  switch (held.collection) {
    case "documents":
      return validateDocument((record as { content: JsonValue }).content).match(
        NONE,
        (error) => JSON.stringify(error),
      );
    case "annotations": {
      const annotation = record as AnnotationRecord;
      if (annotation.kind === PASSAGE_BEATS_KIND)
        return parseBeatsRecord(annotation).match(NONE, (reason) => reason);
      if (annotation.kind === PASSAGE_BRANCHES_KIND)
        return parseBranchesRecord(annotation).match(NONE, (reason) => reason);
      return readConflict(held) === null ? "not a conflict" : null;
    }
    case "talkRecords": {
      const talk = record as StoredTalkRecord;
      if (talk.kind === "topic")
        return readTopic(talk).match(NONE, ({ message }) => message);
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
}

/** Why the story records can't be read as one story; null when they can. */
export const storyProblem = (story: readonly Held[]): string | null =>
  storyFromRecords(
    story.map((held) => jsonOf(held) as unknown as StoredStoryRecord),
  ).match(NONE, ({ message }) => message);

export const storyIn = (world: World): Held[] =>
  [...world.values()].filter(({ collection }) => collection === "storyRecords");

/**
 * What the app couldn't read in `combined`: the first such record that
 * neither device had, or the story (`record: null`).
 */
export function combinedProblem(
  combined: World,
  server: World,
  local: World,
): { readonly record: RecordName | null; readonly reason: string } | null {
  for (const [name, held] of combined) {
    const sides = [server.get(name), local.get(name)];
    if (sides.includes(held)) continue;
    const reason = recordProblem(held);
    // One a device had already is no worse for having been combined.
    if (reason !== null && sides.every((side) => !side || !recordProblem(side)))
      return { record: name, reason };
  }
  const reason = storyProblem(storyIn(combined));
  return reason === null ? null : { record: null, reason };
}
