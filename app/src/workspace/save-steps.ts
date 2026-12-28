/**
 * What an open document's next save writes, in order. A save covers whatever
 * changed since the last one, and that can be several people's work: typing, a
 * command, text a model is still writing. Each is a step with an origin of its
 * own, so the change log can tell them apart (docs/rebuild/history.md).
 */
import type { ChangeOrigin } from "~/storage/change-log";
import type { AnnotationRecord, JsonValue } from "~/storage/types";
import type { BeatsEdit } from "~/story/beats-migration";

/** A generation streaming into the document. */
export interface LiveGeneration {
  readonly segmentId: string;
  /** The segment it replaces, if it replaces one. */
  readonly replaces: string | null;
  readonly origin: ChangeOrigin;
}

/** The document at one moment, and who made what changed since the last step. */
export interface SaveStep {
  /** Slate never edits a tree in place, so keeping it is enough. */
  readonly children: readonly unknown[];
  readonly title: string;
  readonly origin: ChangeOrigin;
  /** Set when a generation was writing then: only its segment is its own. */
  readonly live: LiveGeneration | null;
  readonly annotations: ReadonlyMap<string, AnnotationRecord>;
  /** What the step did to the document's beats (`SidecarWrites.beats`). */
  readonly beats?: BeatsEdit | undefined;
}

const idOf = (block: JsonValue): unknown =>
  typeof block === "object" && block !== null && !Array.isArray(block)
    ? block.id
    : undefined;

/**
 * `content` as it would be if only the writer had changed `saved`: the
 * generating segment as it was last saved, or the segment it replaces in its
 * place, or nothing there. Null when neither holds a generating segment.
 */
export function withoutGeneration(
  content: readonly JsonValue[],
  saved: readonly JsonValue[],
  live: LiveGeneration,
): JsonValue[] | null {
  const at = content.findIndex((block) => idOf(block) === live.segmentId);
  if (at === -1) return null;
  const before =
    saved.find((block) => idOf(block) === live.segmentId) ??
    (live.replaces === null
      ? undefined
      : saved.find((block) => idOf(block) === live.replaces));
  return [
    ...content.slice(0, at),
    ...(before === undefined ? [] : [before]),
    ...content.slice(at + 1),
  ];
}
