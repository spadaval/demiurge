import type { SavedPage } from "~/manuscript/saved-view";
import {
  savedMetadata,
  type WritingMetadataSource,
} from "~/workspace/writing-metadata";
import { articleDraftKey } from "./article-drafts";
import { documentDraftKey } from "./draft-key";
import type { AppServices } from "./hooks";
import type { PageField } from "./page-field";

/** Read the same drafts as the sheets, including competing sidebar/page names. */
export function createWritingMetadata({
  titleDrafts,
  manuscriptPages,
  sidebar,
  articles,
  folders,
}: Pick<
  AppServices,
  "titleDrafts" | "manuscriptPages" | "sidebar" | "articles" | "folders"
>): WritingMetadataSource {
  return {
    changes: [
      titleDrafts.changed,
      manuscriptPages.changed,
      sidebar.planDrafts.changed,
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
      let otherName: string | null = null;
      if (page.kind === "book" || page.kind === "chapter") {
        name = field(manuscriptPages.peek(page.kind, page.id, "title"));
        detail =
          field(manuscriptPages.peek(page.kind, page.id, "synopsis")) ?? detail;
      }
      if (
        page.kind === "scene" ||
        page.kind === "book" ||
        page.kind === "chapter"
      ) {
        const plan = sidebar.planDrafts
          .peek({ kind: page.kind, id: page.id })
          ?.state.get();
        if (plan?.rename) {
          otherName = plan.rename.to;
          pending = true;
          failed ||= !!plan.problem;
        }
      }
      if (page.kind === "article")
        detail = field(articles.peekSummary(page.ref)) ?? detail;
      if (page.kind === "folder") name = field(folders.peek(page.id, "name"));
      return {
        names: [
          ...new Set(
            name !== null || otherName !== null
              ? [name, otherName].filter((n): n is string => n !== null)
              : saved.names,
          ),
        ],
        detail,
        status: failed ? "failed" : pending ? "unsaved" : "saved",
      };
    },
  };
}
