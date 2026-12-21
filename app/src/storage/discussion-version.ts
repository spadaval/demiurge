/** Payload version boundaries shared by JSON, Git and both sync peers. */

import { agentScopeProblem } from "../agent/scope";
import { topicScopeShapeProblem } from "../talk/records";

const object = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

export function needsDiscussionV6(kind: string, data: unknown): boolean {
  if (kind !== "topic" && kind !== "session") return false;
  if (!object(data)) return false;
  return (
    data.version === 2 ||
    (object(data.scope) && data.scope.kind === "chapter") ||
    (object(data.pending) &&
      object(data.pending.context) &&
      object(data.pending.context.packet) &&
      object(data.pending.context.packet.scope) &&
      data.pending.context.packet.scope.kind === "chapter") ||
    (Array.isArray(data.runs) &&
      data.runs.some(
        (r) =>
          object(r) &&
          object(r.context) &&
          object(r.context.scope) &&
          r.context.scope.kind === "chapter",
      ))
  );
}

export function discussionVersionProblem(
  kind: string,
  data: unknown,
): string | undefined {
  if (kind !== "topic" && kind !== "session") return undefined;
  if (!object(data)) return undefined; // Historical opaque payloads remain data.
  if (data.version !== undefined && data.version !== 1 && data.version !== 2)
    return "unsupported discussion record version";
  const scopeProblem = (scope: unknown) => {
    return kind === "topic"
      ? topicScopeShapeProblem(scope, data.version)
      : agentScopeProblem(scope, data.version);
  };
  if (data.version === 2 || needsDiscussionV6(kind, data)) {
    if (data.version !== 2) return "chapter scopes require record version 2";
    if (scopeProblem(data.scope)) return "invalid discussion scope";
  }
  if (
    object(data.pending) &&
    object(data.pending.context) &&
    object(data.pending.context.packet) &&
    agentScopeProblem(data.pending.context.packet.scope, data.version)
  )
    return "invalid pending context scope";
  if (
    Array.isArray(data.runs) &&
    data.runs.some(
      (r) =>
        object(r) &&
        object(r.context) &&
        agentScopeProblem(r.context.scope, data.version),
    )
  )
    return "invalid run context scope";
  return undefined;
}
