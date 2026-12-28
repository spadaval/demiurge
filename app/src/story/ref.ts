/**
 * How one record names another, and the check for a stored one. It imports
 * nothing of the story, so that `../time/timeline.ts`, which the story is
 * made of, can hold refs as well.
 */
import { err, ok, type Result } from "neverthrow";
import type { JsonValue } from "../storage/types";

export type RefKind =
  | "actor"
  | "drive"
  | "fact"
  | "readerQuestion"
  | "event"
  | "scene"
  | "openQuestion"
  | "version"
  | "knowledge"
  | "object"
  | "entity"
  | "count"
  | "rule";

/**
 * The kinds a stored link can name. A rule is about the story and no part of
 * it, so nothing links to one: `rule:<id>` only says which rule to read,
 * write or remove.
 */
export const REF_KINDS: readonly RefKind[] = [
  "actor",
  "drive",
  "fact",
  "readerQuestion",
  "event",
  "scene",
  "openQuestion",
  "version",
  "knowledge",
  "object",
  "entity",
  "count",
];

export type Ref =
  | { kind: RefKind; id: string }
  | { kind: "candidate"; questionId: string; id: string }
  /** A beat's ID is only unique in its scene. */
  | { kind: "beat"; sceneId: string; id: string };

/** A stored ref, with no key a ref doesn't have. */
export function checkRef(
  v: { [key: string]: JsonValue },
  at: string,
): Result<Ref, string> {
  const { kind, id, questionId, sceneId, ...others } = v;
  const [unknown] = [
    ...Object.keys(others),
    ...(kind !== "candidate" && questionId !== undefined ? ["questionId"] : []),
    ...(kind !== "beat" && sceneId !== undefined ? ["sceneId"] : []),
  ];
  if (unknown !== undefined)
    return err(`${at}.${unknown} is not a known field`);
  if (typeof id !== "string") return err(`${at}.id must be a string`);
  if (kind === "candidate")
    return typeof questionId === "string"
      ? ok({ kind, questionId, id })
      : err(`${at}.questionId must be a string`);
  if (kind === "beat")
    return typeof sceneId === "string"
      ? ok({ kind, sceneId, id })
      : err(`${at}.sceneId must be a string`);
  const found = REF_KINDS.find((each) => each === kind);
  return found === undefined
    ? err(`${at}.kind must be one of ${REF_KINDS.join(", ")}`)
    : ok({ kind: found, id });
}
