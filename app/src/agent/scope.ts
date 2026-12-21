/** A saved disclosure choice, never a reference granting access to a document. */
export type ScratchpadScope = {
  kind: "scratchpad";
  choice: "selection" | "whole-page";
  excerpt: string;
};

export function scratchpadScopeProblem(
  value: Record<string, unknown>,
): string | undefined {
  return (value.choice === "selection" || value.choice === "whole-page") &&
    typeof value.excerpt === "string" &&
    value.excerpt.trim().length > 0
    ? undefined
    : "Scratchpad scope requires an explicit nonempty excerpt and choice";
}

/** Scopes shared by live sessions, context packets and their storage boundary. */
export type AgentScope =
  | ScratchpadScope
  | { kind: "world" }
  | { kind: "scene"; scene: string }
  | { kind: "record"; ref: string }
  | { kind: "chapter"; chapter: string };

export const scopeVersion = (scope: AgentScope): 1 | 2 =>
  scope.kind === "chapter" || scope.kind === "scratchpad" ? 2 : 1;

export function agentScopeProblem(
  value: unknown,
  version: unknown,
): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return "no scope";
  const scope = value as Record<string, unknown>;
  if (scope.kind === "scratchpad")
    return version === 2
      ? scratchpadScopeProblem(scope)
      : "invalid Scratchpad scope version";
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

/** Preserve excerpt identity where the printable scope label is insufficient. */
export function sameAgentScope(a: AgentScope, b: AgentScope): boolean {
  if (a.kind === "scratchpad" || b.kind === "scratchpad")
    return (
      a.kind === "scratchpad" &&
      b.kind === "scratchpad" &&
      a.choice === b.choice &&
      a.excerpt === b.excerpt
    );
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "world":
      return true;
    case "chapter":
      return b.kind === "chapter" && a.chapter === b.chapter;
    case "scene":
      return b.kind === "scene" && a.scene === b.scene;
    case "record":
      return b.kind === "record" && a.ref === b.ref;
  }
}

/** A Scratchpad packet cannot borrow another excerpt or an ordinary scope. */
export function scratchpadScopeMismatch(a: unknown, b: unknown): boolean {
  const object = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);
  if (!object(a) || !object(b)) return false; // Shape readers report missing scopes.
  if (a.kind !== "scratchpad" && b.kind !== "scratchpad") return false;
  return a.kind !== b.kind || a.choice !== b.choice || a.excerpt !== b.excerpt;
}
