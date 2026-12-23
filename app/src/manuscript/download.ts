/** One-way manuscript formatting. Selection and save confirmation belong to the workspace. */
import { err, ok } from "neverthrow";
import { exportReadableMarkdownHeading } from "~/content/markdown";
import { projectManuscript } from "./projection";
import type { SavedPage, SavedWriting } from "./saved-view";

/** Exact owners whose headings contribute to the file, including flattened scenes. */
export type ManuscriptTitle =
  | { readonly kind: "scene"; readonly id: string; readonly documentId: string }
  | { readonly kind: "book" | "chapter"; readonly id: string };
export type ManuscriptFile = {
  text: string;
  notices: readonly string[];
  titles: readonly ManuscriptTitle[];
};

function titleOf(
  page: Extract<SavedPage, { kind: "book" | "chapter" | "scene" }>,
) {
  return page.title.trim() ? page.title : `Untitled ${page.kind}`;
}

export function manuscriptMarkdown(writing: SavedWriting) {
  const books = new Map(
    writing.pages.flatMap((p) =>
      p.kind === "book" ? [[p.id, p] as const] : [],
    ),
  );
  const chapters = new Map(
    writing.pages.flatMap((p) =>
      p.kind === "chapter" ? [[p.id, p] as const] : [],
    ),
  );
  const parts: string[] = [];
  const notices: string[] = [];
  const problems: string[] = [];
  const used = new Set<string>();
  const includedBooks = new Set<string>();
  const includedChapters = new Set<string>();
  const titles: ManuscriptTitle[] = [];
  let previousBook: string | undefined;
  let previousChapter: string | undefined;
  let omitted = 0;
  const heading = (
    page: Extract<SavedPage, { kind: "book" | "chapter" }>,
    level: number,
  ) => exportReadableMarkdownHeading(titleOf(page), level);
  for (const scene of writing.scenes) {
    const label = `${titleOf(scene)} (position ${scene.index + 1} in reading order)`;
    if (used.has(scene.id))
      return err([
        "The manuscript contains a repeated scene identity. Try the download again.",
      ]);
    used.add(scene.id);
    if (scene.body.kind === "problem") {
      problems.push(
        `${label}: ${scene.body.problem.reason === "missing" ? "saved writing is missing" : "writing or ownership could not be confirmed"}. Try the download again.`,
      );
      continue;
    }
    if (scene.body.kind === "unlinked") {
      omitted++;
      continue;
    }
    let book = scene.bookId === undefined ? undefined : books.get(scene.bookId);
    let chapter =
      scene.chapterId === undefined ? undefined : chapters.get(scene.chapterId);
    const unresolved =
      (scene.bookId !== undefined && !book) ||
      (scene.chapterId !== undefined && !chapter) ||
      (chapter !== undefined && chapter.bookId !== scene.bookId);
    if (unresolved) {
      // Do not invent a parent or silently relocate prose on inconsistent metadata.
      book = undefined;
      chapter = undefined;
    }
    const depth = book && chapter ? 3 : book || chapter ? 2 : 1;
    const projection = projectManuscript(scene.body.content, depth);
    if (projection.isErr() || !projection.value.complete) {
      problems.push(
        `${label}: ${projection.isErr() ? "saved writing could not be read" : "unfinished generation; a writer must reopen and save it, then refresh"}.`,
      );
      continue;
    }
    if (!projection.value.markdown.trim()) {
      omitted++;
      continue;
    }
    if (unresolved)
      notices.push(
        `${label}: parent assignments are missing or conflict. Included at level 1 in its telling position.`,
      );
    if (book && book.id !== previousBook) parts.push(heading(book, 1));
    titles.push({
      kind: "scene",
      id: scene.id,
      documentId: scene.body.documentId,
    });
    if (book && !includedBooks.has(book.id))
      titles.push({ kind: "book", id: book.id });
    if (chapter && !includedChapters.has(chapter.id))
      titles.push({ kind: "chapter", id: chapter.id });
    if (book) includedBooks.add(book.id);
    if (chapter) includedChapters.add(chapter.id);
    if (
      chapter &&
      (chapter.id !== previousChapter || book?.id !== previousBook)
    )
      parts.push(heading(chapter, book ? 2 : 1));
    parts.push(
      exportReadableMarkdownHeading(titleOf(scene), depth),
      projection.value.markdown.trimEnd(),
    );
    previousBook = book?.id;
    previousChapter = chapter?.id;
  }
  if (!writing.manuscriptComplete || problems.length)
    return err(
      problems.length
        ? problems
        : ["The manuscript is incomplete. Try the download again."],
    );
  if (!parts.length)
    return err([
      "There is no written manuscript to download. Plans and empty scenes have no readable prose.",
    ]);
  if (omitted)
    notices.unshift(
      `Skipped ${omitted} planned or empty ${omitted === 1 ? "scene" : "scenes"}.`,
    );
  const omittedSections =
    books.size + chapters.size - includedBooks.size - includedChapters.size;
  if (omittedSections)
    notices.push(
      `Skipped ${omittedSections} book or chapter ${omittedSections === 1 ? "section" : "sections"} without included scenes.`,
    );
  return ok<ManuscriptFile>({
    text: `${parts.join("\n\n").trimEnd()}\n`,
    notices,
    titles,
  });
}

export function manuscriptFileName(name: string | null) {
  const stem =
    Array.from(
      (name ?? "")
        .normalize("NFKC")
        .replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]+/gu, "-")
        .replace(/\s+/gu, " ")
        .replace(/^[.\s-]+|[.\s-]+$/g, ""),
    )
      .slice(0, 60)
      .join("")
      .replace(/[.\s-]+$/g, "") || "Untitled world";
  // Windows device names remain reserved even with an extension.
  return `${/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem) ? `_${stem}` : stem}.md`;
}
