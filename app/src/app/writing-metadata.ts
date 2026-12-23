import type { SavedPage } from "~/manuscript/saved-view";
import {
  savedMetadata,
  type WritingMetadataSource,
} from "~/workspace/writing-metadata";
import { articleDraftKey } from "./article-drafts";
import { documentDraftKey } from "./draft-key";
import type { AppServices } from "./hooks";
import { objectKey } from "./objects";
import type { PageField } from "./page-field";
import type { Renames } from "./renames";

/** Read the same drafts as the sheets, so Find sees names not saved yet: a
 * page's own, and the one its sidebar row may be getting meanwhile. */
export function createWritingMetadata({
  titleDrafts,
  manuscriptPages,
  renames,
  articles,
  folders,
}: Pick<
  AppServices,
  "titleDrafts" | "manuscriptPages" | "articles" | "folders"
> & { renames: Renames }): WritingMetadataSource {
  return {
    changes: [
      titleDrafts.changed,
      manuscriptPages.changed,
      renames.changed,
      articles.changed,
      folders.changed,
    ],
    read(page: SavedPage) {
      const saved = savedMetadata(page);
      let failed = false;
      let pending = false;
      const field = (draft: PageField | undefined) => {
        const state = draft?.state.get();
        failed ||= !!state?.problem;
        pending ||= !!state?.dirty || !!state?.saving;
        return state?.text ?? null;
      };
      const key =
        page.kind === "article"
          ? articleDraftKey(page.ref)
          : page.kind === "draft"
            ? documentDraftKey(page.id)
            : page.kind === "scene" && page.body.kind === "ready"
              ? documentDraftKey(page.body.documentId)
              : null;
      const title = key === null ? undefined : titleDrafts.peek(key);
      const titleState = title?.state.get();
      failed ||= !!titleState?.problem;
      pending ||= title?.hasPending() ?? false;
      let name = titleState?.text ?? null;
      let detail = saved.detail;
      if (page.kind === "book" || page.kind === "chapter") {
        name = field(manuscriptPages.peek(page.kind, page.id, "title"));
        detail =
          field(manuscriptPages.peek(page.kind, page.id, "synopsis")) ?? detail;
      }
      if (page.kind === "article")
        detail = field(articles.peekSummary(page.ref)) ?? detail;
      if (page.kind === "folder") name = field(folders.peek(page.id, "name"));
      const renamed = renames
        .peek(
          page.kind === "article"
            ? objectKey({ kind: "article", ref: page.ref })
            : `${page.kind}:${page.id}`,
        )
        ?.state.get();
      failed ||= !!renamed?.problem;
      pending ||= (renamed?.to ?? null) !== null;
      const unsaved = [name, renamed?.to ?? null].filter((n) => n !== null);
      return {
        names: unsaved.length === 0 ? saved.names : [...new Set(unsaved)],
        detail,
        status: failed ? "failed" : pending ? "unsaved" : "saved",
      };
    },
  };
}
