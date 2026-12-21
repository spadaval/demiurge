/** Scopes shared by live sessions, context packets and their storage boundary. */
export type AgentScope =
  | { kind: "world" }
  | { kind: "scene"; scene: string }
  | { kind: "record"; ref: string }
  | { kind: "chapter"; chapter: string };

export const scopeVersion = (scope: AgentScope): 1 | 2 =>
  scope.kind === "chapter" ? 2 : 1;

export function agentScopeProblem(
  value: unknown,
  version: unknown,
): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return "no scope";
  const scope = value as Record<string, unknown>;
  if (scope.kind === "world") return undefined;
  if (scope.kind === "scene" && typeof scope.scene === "string")
    return undefined;
  if (scope.kind === "record" && typeof scope.ref === "string")
    return undefined;
  if (
    version === 2 &&
    scope.kind === "chapter" &&
    typeof scope.chapter === "string" &&
    scope.chapter.length > 0
  )
    return undefined;
  return "invalid or unsupported scope";
}
