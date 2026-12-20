import type { ArticleRef } from "~/story/commands";
import { isScratchpadId } from "~/story/scratchpad-id";
import type { Story } from "~/story/story";
import { activeStory, ownedDocuments, trashedDocuments } from "~/story/trash";
import type { WikiArticle } from "~/story/wiki";
import type { DocumentSummary } from "~/workspace/workspace";

export interface RecentWriting {
  readonly id: string;
  readonly title: string;
  readonly kind: "Scene" | "Article" | "Draft";
  readonly updatedAt: number;
  readonly article?: ArticleRef;
}

/** Fail closed while ownership cannot be read. Never fall back to a hidden
 * document's title, including a marker delivered ahead of its owner. */
export function homeRecents(
  source: Story,
  documents: readonly DocumentSummary[],
  pending: ReadonlyMap<string, ArticleRef>,
) {
  const story = activeStory(source);
  const owned = ownedDocuments(story);
  const hidden = trashedDocuments(story);
  const articles: WikiArticle[] = [
    ...story.actors.map((record): WikiArticle => ({ kind: "actor", record })),
    ...story.objects.map((record): WikiArticle => ({ kind: "object", record })),
    ...story.entities.map(
      (record): WikiArticle => ({ kind: "entity", record }),
    ),
  ];
  const writing: RecentWriting[] = [];
  for (const document of documents) {
    if (isScratchpadId(document.id) || hidden.has(document.id)) continue;
    const scenes = story.scenes.filter((s) => s.documentId === document.id);
    const linked = articles.filter((a) => a.record.documentId === document.id);
    const temporary = pending.get(document.id);
    const article =
      temporary &&
      articles.find(
        (a) => a.kind === temporary.kind && a.record.id === temporary.id,
      );
    // A first link may be newer than the bible. A missing or conflicting
    // owner must not turn that document into an apparently loose draft.
    if (
      temporary &&
      (!article ||
        (article.record.documentId !== undefined &&
          article.record.documentId !== document.id))
    )
      continue;
    if (article && !linked.includes(article)) linked.push(article);
    if (scenes.length + linked.length > 1) continue;
    const scene = scenes[0];
    const owner = linked[0];
    if (!scene && !owner && (owned.has(document.id) || temporary)) continue;
    writing.push({
      ...document,
      title: scene?.title ?? owner?.record.name ?? document.title,
      kind: scene ? "Scene" : owner ? "Article" : "Draft",
      updatedAt: Math.max(
        document.updatedAt,
        scene?.updatedAt ?? 0,
        owner?.record.updatedAt ?? 0,
      ),
      ...(owner ? { article: { kind: owner.kind, id: owner.record.id } } : {}),
    });
  }
  writing.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
  const time = (a: WikiArticle) =>
    Math.max(
      a.record.updatedAt ?? 0,
      writing.find(
        (w) => w.article?.kind === a.kind && w.article.id === a.record.id,
      )?.updatedAt ?? 0,
    );
  articles.sort(
    (a, b) =>
      time(b) - time(a) ||
      a.record.name.localeCompare(b.record.name) ||
      a.record.id.localeCompare(b.record.id),
  );
  return { writing, articles };
}
