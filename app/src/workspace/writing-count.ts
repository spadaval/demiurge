import type { WritingPage, WritingState } from "./writing";

export type WritingScope =
  | { readonly kind: "world" }
  | { readonly kind: "scene" | "book" | "chapter"; readonly id: string }
  | { readonly kind: "document"; readonly id: string };

/** Select by durable identity from the shared read, never by title or sums of
 * chapter totals. Container pages fall back to these same scene assignments
 * when grouping is split, missing or conflicting. Filtering retains order and
 * counts each active scene once, including direct prose and zero-word plans. */
export function writingCount(state: WritingState, scope: WritingScope) {
  if (state.kind !== "ready") return state;
  const scenes = state.scenes.filter(({ page }) => {
    if (page.kind !== "scene") return false;
    switch (scope.kind) {
      case "world":
        return true;
      case "scene":
        return page.id === scope.id;
      case "book":
        return page.bookId === scope.id;
      case "chapter":
        return page.chapterId === scope.id;
      case "document":
        return page.body.kind === "ready"
          ? page.body.documentId === scope.id
          : page.body.kind === "problem" &&
              page.body.problem.documentId === scope.id;
    }
    return false;
  });
  const exists =
    scope.kind === "world" || scope.kind === "document"
      ? scope.kind === "world" || scenes.length > 0
      : state.pages.some(
          ({ page }) =>
            page.kind === scope.kind && "id" in page && page.id === scope.id,
        );
  if (!exists) return { kind: "unavailable" as const };
  const pages = scope.kind === "world" ? state.pages : scenes;
  return {
    kind: "ready" as const,
    scenes,
    pages,
    words: scenes.reduce((sum, p) => sum + (p.projection?.count.words ?? 0), 0),
    approximate: scenes.some((p) => p.projection?.count.approximate),
    complete: scenes.every((p) => !p.incomplete),
    status: pages.some((p) => p.status === "failed")
      ? ("failed" as const)
      : pages.some((p) => p.status === "unsaved")
        ? ("unsaved" as const)
        : ("saved" as const),
  };
}

export function countProblem(
  { page, projection, checking }: WritingPage,
  readOnly: boolean,
) {
  if (checking) return "Checking saved writing…";
  if ("body" in page && page.body.kind === "problem") {
    return page.body.problem.reason === "missing"
      ? "Saved writing is missing."
      : page.body.problem.reason === "invalid_content"
        ? "Saved writing could not be read."
        : "Ownership could not be confirmed.";
  }
  if (projection?.complete === false)
    return readOnly
      ? "Unfinished generation. Ask the writer to reopen and save it, then refresh."
      : "Unfinished generation. Reopen and save it, then refresh.";
  return "Writing could not be read.";
}
