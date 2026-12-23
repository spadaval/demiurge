/** The saved writing shared by manuscript tools and Find. See docs/rebuild/saved-writing.md. */

import type { ResultAsync } from "neverthrow";
import { type ContentDocument, validateDocument } from "~/content/schema";
import type {
  StorageAdapter,
  StorageError,
  WritingRecords,
} from "~/storage/types";
import { storyNumbers } from "~/story/scene-numbers";
import { hasScratchpadPurpose, isScratchpadId } from "~/story/scratchpad-id";
import { storyFromRecords } from "~/story/store";
import type { Story, StoryError } from "~/story/story";
import { inTrash, trashedDocuments } from "~/story/trash";
import { legacyEntryKind, type WikiArticle } from "~/story/wiki";
import { parseEntryFacts } from "~/world/facts";

export type WritingPageRef = {
  readonly kind: "scene" | "actor" | "object" | "entity" | "draft";
  readonly id: string;
  readonly title: string;
};

export type WritingProblem = {
  /** Absent for a legacy claim with no current page. Never identifies a hidden owner. */
  readonly page?: WritingPageRef;
  readonly documentId: string;
  readonly reason:
    | "missing"
    | "invalid_content"
    | "disputed"
    | "reserved"
    | "removed"
    | "legacy_claim";
};

export type SavedBody =
  | { readonly kind: "unlinked" }
  | {
      readonly kind: "ready";
      readonly documentId: string;
      readonly content: ContentDocument;
      readonly updatedAt: number;
    }
  | { readonly kind: "problem"; readonly problem: WritingProblem };

export type SavedScene = {
  readonly kind: "scene";
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  /** Index in saved telling order, including plans and affected active scenes. */
  readonly index: number;
  /** What the writer knows it by: "4.2". */
  readonly number: string;
  readonly bookId?: string;
  readonly chapterId?: string;
  readonly body: SavedBody;
};

export type SavedArticle = {
  readonly kind: "article";
  readonly ref: WritingPageRef & {
    readonly kind: "actor" | "object" | "entity";
  };
  readonly articleKind: string;
  readonly summary: string;
  readonly aliases: readonly string[];
  readonly folderId?: string;
  readonly body: SavedBody;
};

export type SavedPage =
  | SavedScene
  | SavedArticle
  | {
      readonly kind: "book";
      readonly id: string;
      readonly title: string;
      readonly synopsis: string;
    }
  | {
      readonly kind: "chapter";
      readonly id: string;
      readonly title: string;
      readonly synopsis: string;
      readonly bookId?: string;
    }
  | {
      readonly kind: "folder";
      readonly id: string;
      readonly title: string;
      readonly description: string;
      readonly parentId: string | null;
    }
  | {
      readonly kind: "draft";
      readonly id: string;
      readonly title: string;
      readonly body: SavedBody;
    };

export type SavedWriting = {
  /** Explicitly saved, never a claim about an open editor's current text. */
  readonly kind: "saved";
  readonly scenes: readonly SavedScene[];
  readonly pages: readonly SavedPage[];
  readonly problems: readonly WritingProblem[];
  readonly manuscriptComplete: boolean;
  readonly searchComplete: boolean;
};

/** No cached fallback: a failed read/invalid bible returns no current selection. */
export function readSavedWriting(
  storage: StorageAdapter,
): ResultAsync<SavedWriting, StorageError | StoryError> {
  return storage.readWriting().andThen((records) =>
    storyFromRecords(records.storyRecords)
      .mapErr(
        (): StoryError => ({
          kind: "invalid_story",
          message: "The saved story could not be read. Refresh to try again.",
        }),
      )
      .map((story) => selectWriting(records, story)),
  );
}

function selectWriting(records: WritingRecords, story: Story): SavedWriting {
  const documents = new Map(records.documents.map((d) => [d.id, d]));
  const entries = new Map(records.worldEntries.map((e) => [e.documentId, e]));
  const hidden = trashedDocuments(story);
  const claims = new Map<string, WritingPageRef[]>();
  const claim = (page: WritingPageRef, documentId: string | undefined) => {
    if (documentId === undefined) return;
    const owners = claims.get(documentId) ?? [];
    owners.push(page);
    claims.set(documentId, owners);
  };
  const articles: WikiArticle[] = [
    ...story.actors.map((record): WikiArticle => ({ kind: "actor", record })),
    ...story.objects.map((record): WikiArticle => ({ kind: "object", record })),
    ...story.entities.map(
      (record): WikiArticle => ({ kind: "entity", record }),
    ),
  ];
  // Count all owners before hiding any. A hidden collision cannot become loose writing.
  for (const scene of story.scenes)
    claim(
      { kind: "scene", id: scene.id, title: scene.title },
      scene.documentId,
    );
  for (const { kind, record } of articles)
    claim({ kind, id: record.id, title: record.name }, record.documentId);

  const problems: WritingProblem[] = [];
  const problem = (
    page: WritingPageRef | undefined,
    documentId: string,
    reason: WritingProblem["reason"],
  ): SavedBody => {
    const found: WritingProblem = {
      ...(page === undefined ? {} : { page }),
      documentId,
      reason,
    };
    problems.push(found);
    return { kind: "problem", problem: found };
  };
  const body = (
    page: WritingPageRef,
    documentId: string | undefined,
  ): SavedBody => {
    if (documentId === undefined) return { kind: "unlinked" };
    const document = documents.get(documentId);
    if (hidden.has(documentId)) return problem(page, documentId, "removed");
    if (isScratchpadId(documentId) || hasScratchpadPurpose(document))
      return problem(page, documentId, "reserved");
    if ((claims.get(documentId)?.length ?? 0) > 1)
      return problem(page, documentId, "disputed");
    const entry = entries.get(documentId);
    if (entry !== undefined) {
      const legacy = legacyEntryKind(entry);
      if (
        legacy === null ||
        (legacy.kind === "scene") !== (page.kind === "scene")
      )
        return problem(page, documentId, "disputed");
    }
    if (document === undefined) return problem(page, documentId, "missing");
    const content = validateDocument(document.content);
    if (content.isErr()) return problem(page, documentId, "invalid_content");
    return {
      kind: "ready",
      documentId,
      content: content.value,
      updatedAt: document.updatedAt,
    };
  };
  const numbers = storyNumbers(story).scenes;
  const scenes: SavedScene[] = story.scenes
    .filter((s) => !inTrash(story, { kind: "scene", id: s.id }))
    .map((scene, index) => ({
      kind: "scene",
      id: scene.id,
      title: scene.title,
      summary: scene.summary,
      index,
      number: numbers.get(scene.id) ?? String(index + 1),
      ...(scene.bookId === undefined ? {} : { bookId: scene.bookId }),
      ...(scene.chapterId === undefined ? {} : { chapterId: scene.chapterId }),
      body: body(
        { kind: "scene", id: scene.id, title: scene.title },
        scene.documentId,
      ),
    }));
  const pages: SavedPage[] = [
    ...scenes,
    ...story.books.map(
      ({ id, title, synopsis }): SavedPage => ({
        kind: "book",
        id,
        title,
        synopsis,
      }),
    ),
    ...story.chapters.map(
      ({ id, title, synopsis, bookId }): SavedPage => ({
        kind: "chapter",
        id,
        title,
        synopsis,
        ...(bookId === undefined ? {} : { bookId }),
      }),
    ),
    ...story.folders.map(
      ({ id, name, description, parentId }): SavedPage => ({
        kind: "folder",
        id,
        title: name,
        description: description ?? "",
        parentId,
      }),
    ),
  ];
  for (const { kind, record } of articles) {
    if (inTrash(story, { kind, id: record.id })) continue;
    const ref = { kind, id: record.id, title: record.name };
    const selected = body(ref, record.documentId);
    // A legacy alias is only evidence for this safe, uniquely linked article.
    const entry =
      record.documentId === undefined
        ? undefined
        : entries.get(record.documentId);
    const safeOwnership =
      selected.kind === "ready" ||
      (selected.kind === "problem" &&
        ["missing", "invalid_content"].includes(selected.problem.reason));
    const facts =
      safeOwnership && entry !== undefined
        ? parseEntryFacts(entry.facts)
        : undefined;
    pages.push({
      kind: "article",
      ref,
      articleKind: kind === "object" ? "object" : record.kind,
      summary: record.summary ?? "",
      aliases: [
        ...new Set([
          ...(record.aliases ?? []),
          ...(facts?.isOk() ? facts.value.aliases : []),
        ]),
      ],
      ...(record.folderId === undefined ? {} : { folderId: record.folderId }),
      body: selected,
    });
  }
  for (const document of records.documents) {
    if (
      claims.has(document.id) ||
      hidden.has(document.id) ||
      isScratchpadId(document.id) ||
      hasScratchpadPurpose(document)
    )
      continue;
    if (entries.has(document.id)) {
      problem(undefined, document.id, "legacy_claim");
      continue;
    }
    pages.push({
      kind: "draft",
      id: document.id,
      title: document.title,
      body: body(
        { kind: "draft", id: document.id, title: document.title },
        document.id,
      ),
    });
  }
  // Claims can arrive before the document. Do not silently call Find complete.
  for (const documentId of entries.keys())
    if (
      !documents.has(documentId) &&
      !claims.has(documentId) &&
      !hidden.has(documentId) &&
      !isScratchpadId(documentId)
    )
      problem(undefined, documentId, "legacy_claim");
  return {
    kind: "saved",
    scenes,
    pages,
    problems,
    manuscriptComplete: scenes.every((s) => s.body.kind !== "problem"),
    searchComplete: problems.length === 0,
  };
}
