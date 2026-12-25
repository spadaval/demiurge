/**
 * Payload version boundaries shared by JSON, Git and what a device pulls. The
 * Worker checks none of them. What a message is about (`TalkMessage.about`)
 * isn't checked either: a build that can't read it still has the message.
 */

import { agentScopeProblem, scratchpadScopeMismatch } from "../agent/scope";
import { topicScopeShapeProblem } from "../talk/records";

const newScope = (scope: Record<string, unknown>) =>
  scope.kind === "chapter" || scope.kind === "scratchpad";

const object = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

export function needsDiscussionV6(kind: string, data: unknown): boolean {
  if (kind !== "topic" && kind !== "session") return false;
  if (!object(data)) return false;
  return (
    data.version === 2 ||
    (object(data.scope) && newScope(data.scope)) ||
    (object(data.pending) &&
      object(data.pending.context) &&
      object(data.pending.context.packet) &&
      object(data.pending.context.packet.scope) &&
      newScope(data.pending.context.packet.scope)) ||
    (Array.isArray(data.runs) &&
      data.runs.some(
        (r) =>
          object(r) &&
          object(r.context) &&
          object(r.context.scope) &&
          newScope(r.context.scope),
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
  // Old opaque rows can have neither field. A supplied scope must always
  // be readable, even when the payload predates the version field.
  const version = data.version ?? 1;
  if (data.scope !== undefined || data.version !== undefined) {
    const problem =
      kind === "topic"
        ? topicScopeShapeProblem(data.scope, version)
        : agentScopeProblem(data.scope, version);
    if (problem) return "invalid discussion scope";
  }
  if (
    object(data.pending) &&
    object(data.pending.context) &&
    object(data.pending.context.packet) &&
    (agentScopeProblem(data.pending.context.packet.scope, version) ||
      scratchpadScopeMismatch(data.scope, data.pending.context.packet.scope))
  )
    return "invalid pending context scope";
  if (
    Array.isArray(data.runs) &&
    data.runs.some(
      (r) =>
        object(r) &&
        object(r.context) &&
        (agentScopeProblem(r.context.scope, version) ||
          scratchpadScopeMismatch(data.scope, r.context.scope)),
    )
  )
    return "invalid run context scope";
  return undefined;
}
