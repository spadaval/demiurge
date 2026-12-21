import type { SavedPage } from "~/manuscript/saved-view";
import type { Store } from "./store";

/** Only fields authorized for Find. Draft stores must not create fields to read. */
export interface WritingMetadata {
  readonly names: readonly string[];
  readonly detail: string;
  readonly status: "saved" | "unsaved" | "failed";
}
export interface WritingMetadataSource {
  readonly changes: readonly Store<number>[];
  read(page: SavedPage): WritingMetadata;
}
export function savedMetadata(page: SavedPage): WritingMetadata {
  return {
    names: [page.kind === "article" ? page.ref.title : page.title],
    detail:
      page.kind === "article"
        ? page.summary
        : page.kind === "book" || page.kind === "chapter"
          ? page.synopsis
          : "",
    status: "saved",
  };
}
