import { activeStory } from "../story/trash";
/**
 * Data and pure helpers for `<Sources />`:
 * - Scene ↔ World Wiki links using the same story commands as the story agent.
 * - Live article-name and alias detection in active prose for suggested links.
 * - Passage-attached citations persisted via `StorageAdapter.annotations`
 *   (so they sync and round-trip in world exports automatically).
 * - Safe editor change subscription and passage navigation without requiring
 *   a surrounding `<Plate>` React context.
 */

import type { ResultAsync } from "neverthrow";
import { ElementApi, type Path, type Point, type TElement } from "platejs";
import { canonicalize } from "~/content/canonicalize";
import { projectProse } from "~/content/projections";
import { type ContentDocument, validateDocument } from "~/content/schema";
import { type ContextEntry, findMentions } from "~/context/builder";
import { extractAliases, mergeAliases } from "~/context/gather";
import { ChangePlugin, type DocumentEditor } from "~/editor/document-editor";
import { textBlocks } from "~/editor/layer-plugin";
import type {
  AnnotationRecord,
  JsonValue,
  StorageAdapter,
  StorageError,
} from "~/storage/types";
import type { ArticleRef, StoryCommand } from "~/story/commands";
import { entityBacklinks, type SceneBacklink } from "~/story/queries";
import { formatRef, parseRef } from "~/story/refs";
import {
  type Article,
  type Ref,
  refExists,
  resolveRef,
  SCENE_LINK_KINDS,
  type Scene,
  type SceneLinkKind,
  type Story,
  WORLD_ENTITY_KIND_WORDS,
} from "~/story/story";
import { refLabel } from "~/story/touches";
import { type PassageAnchor, passageSpans } from "~/talk/passage";
import { FACTS_VERSION } from "~/world/facts";
import { canonicalizeName, displayNameKey } from "~/world/names";
import type { LegacyAliases } from "./world";

// ── Citations ────────────────────────────────────────────────────────────────

export const CITATION_KIND = "citation";
export const CITATION_VERSION = 1;

export const CITATION_STANCES = ["support", "dispute", "inspiration"] as const;

export type CitationStance = (typeof CITATION_STANCES)[number];

export const CITATION_STANCE_LABELS: Record<CitationStance, string> = {
  support: "Support",
  dispute: "Dispute",
  inspiration: "Inspiration",
};

export type CitationSource =
  | { readonly kind: "url"; readonly url: string }
  | { readonly kind: "internal"; readonly ref: string };

export interface Citation {
  readonly id: string;
  readonly documentId: string;
  readonly title: string;
  readonly source: CitationSource | null;
  /** Quote or locator inside the source (page, chapter, excerpt, note). */
  readonly locator: string;
  readonly stance: CitationStance;
  /** The passage in this document the citation is attached to. */
  readonly passage: PassageAnchor;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export function newCitationId(): string {
  return `cite-${crypto.randomUUID()}`;
}

/**
 * Normalises an external URL for a citation, accepting only `http:` and
 * `https:` URLs. Returns null when blank or invalid.
 */
export function normalizeCitationUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

export function citationToAnnotation(citation: Citation): AnnotationRecord {
  const passage: { [key: string]: JsonValue } = {
    blockId: citation.passage.blockId,
    quote: citation.passage.quote,
    ...(citation.passage.occurrence === undefined
      ? {}
      : { occurrence: citation.passage.occurrence }),
    ...(citation.passage.through === undefined
      ? {}
      : { through: citation.passage.through }),
  };
  const source: JsonValue =
    citation.source === null
      ? null
      : citation.source.kind === "url"
        ? { kind: "url", url: citation.source.url }
        : { kind: "internal", ref: citation.source.ref };
  return {
    id: citation.id,
    documentId: citation.documentId,
    kind: CITATION_KIND,
    data: {
      version: CITATION_VERSION,
      title: citation.title,
      source,
      locator: citation.locator,
      stance: citation.stance,
      passage,
      createdAt: citation.createdAt,
    },
    updatedAt: citation.updatedAt,
  };
}

function isJsonRecord(value: JsonValue | undefined): value is {
  [key: string]: JsonValue;
} {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStance(value: JsonValue | undefined): value is CitationStance {
  return CITATION_STANCES.some((stance) => stance === value);
}

export function parseCitationRecord(record: AnnotationRecord): Citation | null {
  if (record.kind !== CITATION_KIND) return null;
  const { data } = record;
  if (!isJsonRecord(data)) return null;
  if (data.version !== CITATION_VERSION) return null;
  if (typeof data.title !== "string" || typeof data.locator !== "string") {
    return null;
  }
  if (!isStance(data.stance)) return null;
  if (typeof data.createdAt !== "number" || !Number.isFinite(data.createdAt)) {
    return null;
  }
  let source: CitationSource | null = null;
  if (data.source !== null && data.source !== undefined) {
    if (!isJsonRecord(data.source)) return null;
    if (data.source.kind === "url" && typeof data.source.url === "string") {
      const safe = normalizeCitationUrl(data.source.url);
      if (safe === null) return null;
      source = { kind: "url", url: safe };
    } else if (
      data.source.kind === "internal" &&
      typeof data.source.ref === "string" &&
      data.source.ref.trim() !== ""
    ) {
      source = { kind: "internal", ref: data.source.ref };
    } else {
      return null;
    }
  }
  if (!isJsonRecord(data.passage)) return null;
  if (
    typeof data.passage.blockId !== "string" ||
    typeof data.passage.quote !== "string"
  ) {
    return null;
  }
  const occurrence =
    typeof data.passage.occurrence === "number" &&
    Number.isInteger(data.passage.occurrence) &&
    data.passage.occurrence >= 1
      ? data.passage.occurrence
      : undefined;
  const through =
    typeof data.passage.through === "string" ? data.passage.through : undefined;
  const passage: PassageAnchor = {
    blockId: data.passage.blockId,
    quote: data.passage.quote,
    ...(occurrence === undefined ? {} : { occurrence }),
    ...(through === undefined ? {} : { through }),
  };
  return {
    id: record.id,
    documentId: record.documentId,
    title: data.title,
    source,
    locator: data.locator,
    stance: data.stance,
    passage,
    createdAt: data.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function listDocumentCitations(
  storage: StorageAdapter,
  documentId: string,
): ResultAsync<Citation[], StorageError> {
  return storage.annotations.listForDocument(documentId).map((records) =>
    records
      .flatMap((record) => {
        const parsed = parseCitationRecord(record);
        return parsed === null ? [] : [parsed];
      })
      .sort((a, b) => a.createdAt - b.createdAt || compare(a.id, b.id)),
  );
}

export function saveDocumentCitation(
  storage: StorageAdapter,
  citation: Citation,
): ResultAsync<Citation, StorageError> {
  return storage.annotations
    .save(citationToAnnotation(citation))
    .map(() => citation);
}

export function deleteDocumentCitation(
  storage: StorageAdapter,
  citationId: string,
): ResultAsync<void, StorageError> {
  return storage.annotations.delete(citationId);
}

// ── Scene ↔ Wiki links & backlinks ───────────────────────────────────────────

export type ArticleLinkKind = "actor" | "viewpoint" | SceneLinkKind;

export const ARTICLE_LINK_LABELS: Record<ArticleLinkKind, string> = {
  actor: "in scene",
  viewpoint: "viewpoint",
  reveals: "reveals",
  implies: "implies",
  withholds: "withholds",
  plants: "plants",
  paysOff: "pays off",
};

const ACTOR_LINK_KINDS: readonly ArticleLinkKind[] = [
  "actor",
  "viewpoint",
  ...SCENE_LINK_KINDS,
];

const GENERAL_LINK_KINDS: readonly ArticleLinkKind[] = [...SCENE_LINK_KINDS];

export function availableLinkKinds(
  kind: ArticleRef["kind"],
): readonly ArticleLinkKind[] {
  return kind === "actor" ? ACTOR_LINK_KINDS : GENERAL_LINK_KINDS;
}

export function defaultLinkKind(kind: ArticleRef["kind"]): ArticleLinkKind {
  return kind === "actor" ? "actor" : "reveals";
}

export interface WikiArticleItem {
  readonly ref: ArticleRef;
  readonly key: string;
  readonly name: string;
  readonly kindLabel: string;
  readonly documentId?: string;
  readonly aliases: readonly string[];
  readonly sceneCount: number;
}

export interface SceneArticleLink {
  readonly ref: ArticleRef;
  readonly key: string;
  readonly name: string;
  readonly kindLabel: string;
  readonly kinds: readonly ArticleLinkKind[];
  readonly sceneCount: number;
}

export interface ProseSuggestion {
  readonly ref: ArticleRef;
  readonly key: string;
  readonly name: string;
  readonly kindLabel: string;
  readonly matchedName: string;
  readonly viaAlias: boolean;
}

export interface InternalSourceOption {
  readonly ref: Ref;
  readonly key: string;
  readonly label: string;
  readonly group: "Wiki" | "Scenes";
  readonly kindLabel: string;
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const sameRef = (a: Ref, b: Ref) =>
  a.kind === b.kind &&
  a.id === b.id &&
  (a.kind !== "candidate" ||
    (b.kind === "candidate" && a.questionId === b.questionId));

function kindLabelOf(story: Story, ref: ArticleRef): string {
  if (ref.kind === "actor") {
    return story.actors.find((a) => a.id === ref.id)?.kind === "organization"
      ? "Organization"
      : "Character";
  }
  if (ref.kind === "object") return "Object";
  const entity = story.entities.find((e) => e.id === ref.id);
  return entity ? WORLD_ENTITY_KIND_WORDS[entity.kind] : "Entity";
}

function factsAbout(story: Story, ref: ArticleRef): string[] {
  return story.facts
    .filter((fact) =>
      fact.about.some((target) => sameRef(resolveRef(story, target), ref)),
    )
    .map((fact) => fact.text);
}

/** Every World Wiki article in `story`, with aliases and live scene backlink counts. */
export function listWikiArticles(
  story: Story,
  legacyAliases: LegacyAliases = new Map(),
): WikiArticleItem[] {
  story = activeStory(story);
  const build = (
    ref: ArticleRef,
    {
      name,
      notes,
      documentId,
      aliases,
    }: Article & { name: string; notes: string },
  ): WikiArticleItem => {
    const legacy =
      documentId === undefined ? [] : (legacyAliases.get(documentId) ?? []);
    const extracted = extractAliases([notes, ...factsAbout(story, ref)], name);
    return {
      ref,
      key: formatRef(ref),
      name: name.trim() || ref.id,
      kindLabel: kindLabelOf(story, ref),
      ...(documentId === undefined ? {} : { documentId }),
      aliases: mergeAliases([...legacy, ...(aliases ?? [])], extracted, name),
      sceneCount: entityBacklinks(story, ref).scenes.length,
    };
  };

  return [
    ...story.actors.map((a) => build({ kind: "actor", id: a.id }, a)),
    ...story.objects.map((o) => build({ kind: "object", id: o.id }, o)),
    ...story.entities.map((e) => build({ kind: "entity", id: e.id }, e)),
  ].sort(
    (a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) ||
      compare(a.key, b.key),
  );
}

/** Every internal target a writer can pick as a citation source (Wiki articles and scenes). */
export function listInternalSources(
  story: Story,
  legacyAliases: LegacyAliases = new Map(),
): InternalSourceOption[] {
  story = activeStory(story);
  const wiki: InternalSourceOption[] = listWikiArticles(
    story,
    legacyAliases,
  ).map((article) => ({
    ref: article.ref,
    key: article.key,
    label: article.name,
    group: "Wiki",
    kindLabel: article.kindLabel,
  }));
  const scenes: InternalSourceOption[] = story.scenes.map((scene, index) => ({
    ref: { kind: "scene", id: scene.id },
    key: formatRef({ kind: "scene", id: scene.id }),
    label: `${index + 1} ${scene.title.trim() || scene.id}`,
    group: "Scenes",
    kindLabel: "Scene",
  }));
  return [...wiki, ...scenes];
}

/** Resolves an internal citation source ref against `story`. */
export function resolveInternalSource(
  story: Story,
  refText: string,
): {
  readonly ref: Ref;
  readonly label: string;
  readonly documentId?: string;
} | null {
  story = activeStory(story);
  const parsed = parseRef(refText);
  if (parsed.isErr()) return null;
  const resolved = resolveRef(story, parsed.value);
  if (!refExists(story, resolved)) return null;
  if (resolved.kind === "scene") {
    const index = story.scenes.findIndex((s) => s.id === resolved.id);
    const scene = index === -1 ? undefined : story.scenes[index];
    if (!scene) return null;
    return {
      ref: resolved,
      label: `${index + 1} ${scene.title.trim() || scene.id}`,
      ...(scene.documentId === undefined
        ? {}
        : { documentId: scene.documentId }),
    };
  }
  return {
    ref: resolved,
    label: refLabel(story, resolved),
  };
}

/** Wiki articles currently linked to `scene`, with each link kind and live backlink count. */
export function sceneArticleLinks(
  story: Story,
  scene: Scene,
): SceneArticleLink[] {
  story = activeStory(story);
  const byKey = new Map<
    string,
    { ref: ArticleRef; kinds: ArticleLinkKind[] }
  >();
  const add = (raw: Ref, kind: ArticleLinkKind) => {
    const resolved = resolveRef(story, raw);
    if (
      resolved.kind !== "actor" &&
      resolved.kind !== "object" &&
      resolved.kind !== "entity"
    ) {
      return;
    }
    const articleRef: ArticleRef = { kind: resolved.kind, id: resolved.id };
    if (!refExists(story, articleRef)) return;
    const key = formatRef(articleRef);
    const entry = byKey.get(key) ?? { ref: articleRef, kinds: [] };
    if (!entry.kinds.includes(kind)) entry.kinds.push(kind);
    byKey.set(key, entry);
  };

  for (const actorId of scene.actors) {
    add({ kind: "actor", id: actorId }, "actor");
  }
  if (scene.viewpoint !== undefined) {
    add({ kind: "actor", id: scene.viewpoint }, "viewpoint");
  }
  for (const kind of SCENE_LINK_KINDS) {
    for (const ref of scene[kind]) add(ref, kind);
  }

  return [...byKey.entries()]
    .map(
      ([key, { ref, kinds }]): SceneArticleLink => ({
        ref,
        key,
        name: refLabel(story, ref),
        kindLabel: kindLabelOf(story, ref),
        kinds,
        sceneCount: entityBacklinks(story, ref).scenes.length,
      }),
    )
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) ||
        compare(a.key, b.key),
    );
}

/** Live scene backlinks for a World Wiki article. */
export function articleSceneBacklinks(
  story: Story,
  ref: ArticleRef,
): readonly SceneBacklink[] {
  return entityBacklinks(story, ref).scenes;
}

/**
 * The story command that links `ref` to `scene` as `how`, or null if that
 * link is already recorded. Uses the exact commands the story agent runs.
 */
export function linkArticleCommand(
  story: Story,
  scene: Scene,
  ref: ArticleRef,
  how: ArticleLinkKind,
): StoryCommand | null {
  if (how === "actor") {
    if (ref.kind !== "actor") return null;
    if (scene.actors.includes(ref.id)) return null;
    return {
      type: "setSceneActors",
      id: scene.id,
      actors: [...scene.actors, ref.id],
    };
  }
  if (how === "viewpoint") {
    if (ref.kind !== "actor") return null;
    if (scene.viewpoint === ref.id) return null;
    return {
      type: "setSceneViewpoint",
      id: scene.id,
      actor: ref.id,
    };
  }
  const current = scene[how];
  if (current.some((existing) => sameRef(resolveRef(story, existing), ref))) {
    return null;
  }
  return {
    type: "setSceneLinks",
    id: scene.id,
    how,
    refs: [...current, ref],
  };
}

/**
 * The story commands that unlink `ref` from `scene` (one specific link kind,
 * or every link kind when `how` is omitted). Uses the exact commands the
 * story agent runs.
 */
export function unlinkArticleCommands(
  story: Story,
  scene: Scene,
  ref: ArticleRef,
  how?: ArticleLinkKind,
): StoryCommand[] {
  const commands: StoryCommand[] = [];
  if ((how === undefined || how === "actor") && ref.kind === "actor") {
    const next = scene.actors.filter((id) => {
      const resolved = resolveRef(story, { kind: "actor", id });
      return !sameRef(resolved, ref);
    });
    if (next.length !== scene.actors.length) {
      commands.push({ type: "setSceneActors", id: scene.id, actors: next });
    }
  }
  if ((how === undefined || how === "viewpoint") && ref.kind === "actor") {
    if (
      scene.viewpoint !== undefined &&
      sameRef(resolveRef(story, { kind: "actor", id: scene.viewpoint }), ref)
    ) {
      commands.push({ type: "setSceneViewpoint", id: scene.id, actor: null });
    }
  }
  const linkKinds =
    how === undefined
      ? SCENE_LINK_KINDS
      : how === "actor" || how === "viewpoint"
        ? []
        : [how];
  for (const kind of linkKinds) {
    const next = scene[kind].filter(
      (existing) => !sameRef(resolveRef(story, existing), ref),
    );
    if (next.length !== scene[kind].length) {
      commands.push({
        type: "setSceneLinks",
        id: scene.id,
        how: kind,
        refs: next,
      });
    }
  }
  return commands;
}

// ── Prose mention detection ──────────────────────────────────────────────────

/** Active prose from an open editor (excluding writer notes and generating AI segments). */
export function activeEditorProse(editor: DocumentEditor): string {
  const valid = validateDocument(canonicalize(editor.children));
  if (valid.isErr()) return "";
  const kept: ContentDocument = valid.value.filter(
    (block) => !(block.type === "ai_segment" && block.status === "generating"),
  );
  const projected = projectProse(kept);
  return projected.isOk() ? projected.value.text : "";
}

/**
 * Detects World Wiki articles named in `proseText` by primary name or alias
 * (using the same `findMentions` matcher as generation context), skipping the
 * current document itself and any keys in `excludeKeys`.
 */
export function detectProseSuggestions(
  story: Story,
  documentId: string,
  proseText: string,
  legacyAliases: LegacyAliases = new Map(),
  excludeKeys: ReadonlySet<string> = new Set(),
): ProseSuggestion[] {
  if (proseText.trim() === "") return [];
  const articles = listWikiArticles(story, legacyAliases).filter(
    (article) =>
      article.documentId !== documentId && !excludeKeys.has(article.key),
  );
  if (articles.length === 0) return [];
  const byKey = new Map(articles.map((article) => [article.key, article]));
  const entries: ContextEntry[] = articles.map((article) => ({
    documentId: article.key,
    title: article.name,
    version: FACTS_VERSION,
    kind: "note",
    template: null,
    canonicalName: canonicalizeName(article.name),
    formerNames: [],
    aliases: [...article.aliases],
    tags: [],
    fields: {},
    relations: [],
  }));
  return findMentions(proseText, entries).flatMap((mention) => {
    const article = byKey.get(mention.entry);
    if (article === undefined) return [];
    return [
      {
        ref: article.ref,
        key: article.key,
        name: article.name,
        kindLabel: article.kindLabel,
        matchedName: mention.name,
        viaAlias: displayNameKey(mention.name) !== displayNameKey(article.name),
      },
    ];
  });
}

// ── Editor subscription & passage navigation ─────────────────────────────────

const editorListeners = new WeakMap<DocumentEditor, Set<() => void>>();

/**
 * Subscribes to content and selection batches on `editor` without requiring a
 * `<Plate>` context and without displacing `DocumentSession`'s own listener.
 */
export function subscribeEditor(
  editor: DocumentEditor,
  listener: () => void,
): () => void {
  let set = editorListeners.get(editor);
  if (set === undefined) {
    set = new Set();
    editorListeners.set(editor, set);
    const base = editor.getOption(ChangePlugin, "onChange");
    const listeners = set;
    editor.setOption(ChangePlugin, "onChange", () => {
      base();
      for (const fn of listeners) fn();
    });
  }
  set.add(listener);
  return () => {
    set.delete(listener);
  };
}

/** Finds the Slate path of the element carrying `blockId`. */
function findBlockPath(
  nodes: readonly unknown[],
  blockId: string,
  prefix: readonly number[] = [],
): Path | null {
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    if (!ElementApi.isElement(node)) continue;
    const path = [...prefix, i];
    if (node.id === blockId) return path;
    if (Array.isArray(node.children)) {
      const nested = findBlockPath(node.children, blockId, path);
      if (nested !== null) return nested;
    }
  }
  return null;
}

/** Maps a character offset in a block's text to a Slate `Point`. */
function pointAtBlockOffset(
  element: TElement,
  blockPath: Path,
  targetOffset: number,
): Point | null {
  const leaves: { path: Path; length: number }[] = [];
  const collect = (children: readonly unknown[], prefix: Path) => {
    for (let i = 0; i < children.length; i += 1) {
      const child = children[i];
      const path = [...prefix, i];
      if (
        typeof child === "object" &&
        child !== null &&
        "text" in child &&
        typeof (child as { text: unknown }).text === "string"
      ) {
        leaves.push({
          path,
          length: (child as { text: string }).text.length,
        });
      } else if (ElementApi.isElement(child) && Array.isArray(child.children)) {
        collect(child.children, path);
      }
    }
  };
  collect(element.children, blockPath);
  if (leaves.length === 0) return null;
  let pos = 0;
  for (const leaf of leaves) {
    const end = pos + leaf.length;
    if (targetOffset <= end) {
      return { path: leaf.path, offset: Math.max(0, targetOffset - pos) };
    }
    pos = end;
  }
  const last = leaves[leaves.length - 1];
  return last ? { path: last.path, offset: last.length } : null;
}

/**
 * Locates `passage` in `editor`, selects its exact span, focuses the editor,
 * and scrolls the block into view when rendered. Returns false when the
 * passage's text is no longer found in the document.
 */
export function selectPassageInEditor(
  editor: DocumentEditor,
  passage: PassageAnchor,
): boolean {
  const spans = passageSpans(textBlocks(editor.children), passage);
  if (spans === null || spans.length === 0) return false;
  const first = spans[0];
  const last = spans[spans.length - 1];
  if (first === undefined || last === undefined) return false;
  const firstPath = findBlockPath(editor.children, first.blockId);
  const lastPath = findBlockPath(editor.children, last.blockId);
  if (firstPath === null || lastPath === null) return false;
  const firstEntry = editor.api.node(firstPath);
  const lastEntry = editor.api.node(lastPath);
  if (!firstEntry || !lastEntry) return false;
  if (
    !ElementApi.isElement(firstEntry[0]) ||
    !ElementApi.isElement(lastEntry[0])
  ) {
    return false;
  }
  const anchor = pointAtBlockOffset(firstEntry[0], firstPath, first.start);
  const focus = pointAtBlockOffset(lastEntry[0], lastPath, last.end);
  if (anchor === null || focus === null) return false;
  editor.tf.select({ anchor, focus });
  try {
    editor.tf.focus();
  } catch {
    // Editor may not be mounted to DOM in headless tests.
  }
  try {
    const dom = editor.api.toDOMNode(firstEntry[0]);
    if (dom && typeof dom.scrollIntoView === "function") {
      dom.scrollIntoView({ block: "center" });
    }
  } catch {
    // Not rendered to DOM.
  }
  return true;
}
