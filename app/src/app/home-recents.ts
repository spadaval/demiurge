import type { ArticleRef } from "~/story/commands";
import { formatRef } from "~/story/refs";
import { isScratchpadId } from "~/story/scratchpad-id";
import type { Scene, Story } from "~/story/story";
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
  storedProseId?: (sceneId: string) => string | undefined,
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
  // Index both kinds together so even a cross-kind collision stays hidden.
  // A temporary first link and its confirmed record can name the same owner.
  const owners = new Map<string, Scene | WikiArticle | null>();
  const claim = (id: string, owner: Scene | WikiArticle) => {
    const prior = owners.get(id);
    owners.set(id, prior === undefined || prior === owner ? owner : null);
  };
  for (const scene of story.scenes) {
    // After startProse commits, the manuscript can know the new document
    // before the bible refresh finishes. Only active scenes can claim it.
    const id = scene.documentId ?? storedProseId?.(scene.id);
    if (id !== undefined) claim(id, scene);
  }
  const byRef = new Map<string, WikiArticle>();
  for (const article of articles) {
    const { id, documentId } = article.record;
    if (documentId !== undefined) claim(documentId, article);
    if (pending.size) byRef.set(formatRef({ kind: article.kind, id }), article);
  }
  for (const [id, ref] of pending) {
    const article = byRef.get(formatRef(ref));
    if (
      !article ||
      (article.record.documentId !== undefined &&
        article.record.documentId !== id)
    )
      owners.set(id, null);
    else claim(id, article);
  }

  const times = new Map<WikiArticle, number>();
  const writing: RecentWriting[] = [];
  for (const document of documents) {
    if (isScratchpadId(document.id) || hidden.has(document.id)) continue;
    const entry = owners.get(document.id);
    if (entry === null || (!entry && owned.has(document.id))) continue;
    const owner = entry && "record" in entry ? entry : undefined;
    const scene = entry && !("record" in entry) ? entry : undefined;
    if (owner)
      times.set(
        owner,
        Math.max(
          times.get(owner) ?? 0,
          document.updatedAt,
          owner.record.updatedAt ?? 0,
        ),
      );
    writing.push({
      ...document,
      title: scene?.title ?? owner?.record.name ?? document.title,
      kind: scene ? "Scene" : owner ? "Article" : "Draft",
      // When it was last written: moving or renaming its record isn't that.
      updatedAt: document.updatedAt,
      ...(owner ? { article: { kind: owner.kind, id: owner.record.id } } : {}),
    });
  }
  writing.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
  const time = (a: WikiArticle) => times.get(a) ?? a.record.updatedAt ?? 0;
  articles.sort(
    (a, b) =>
      time(b) - time(a) ||
      a.record.name.localeCompare(b.record.name) ||
      a.record.id.localeCompare(b.record.id),
  );
  return { writing, articles };
}
