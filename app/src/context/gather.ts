import { activeStory, trashedDocuments } from "../story/trash";
/**
 * Loads what the builder needs from the world for one document: every entry
 * (from the current World Wiki when `storage` is given, merged with any
 * legacy world entries) and the document's story position (from the legacy
 * timeline store first, falling back to the unified story bible's scenes).
 * A document that isn't a scene in either gets `{ kind: "none" }`.
 */

import { errAsync, okAsync, ResultAsync } from "neverthrow";
import {
  buildContextPacket,
  type ContextError,
  type ContextPacket,
} from "../agent/context";
import { projectProse } from "../content/projections";
import { type ContentDocument, validateDocument } from "../content/schema";
import type { StorageAdapter, StorageError } from "../storage/types";
import { drivesAt } from "../story/learning";
import { formatRef } from "../story/refs";
import { projectScene, sceneEvidence } from "../story/scene-evidence";
import { isScratchpadId } from "../story/scratchpad-id";
import {
  assertActiveDocument,
  loadStory,
  type StoryStoreError,
} from "../story/store";
import {
  BEAT_LINK_KINDS,
  normalizeStateAttribute,
  type Ref,
  resolveRef,
  type Scene,
  type SceneView,
  type Story,
  WORLD_ENTITY_KIND_WORDS,
} from "../story/story";
import type { TimelineStore, TimelineStoreError } from "../time/store";
import { FACTS_VERSION } from "../world/facts";
import { KIND_DEFINITIONS, type Kind } from "../world/kinds";
import { canonicalizeName, displayNameKey } from "../world/names";
import type { WorldStore } from "../world/store";
import { DEFAULT_WINDOW, SCENE_BREAK } from "./builder";
import type { ContextEntry, StoryPosition } from "./cards";

export type WorldContext = {
  entries: ContextEntry[];
  position: StoryPosition;
  /** This scene's title and synopsis. */
  about?: string;
  /** The end of the scenes told before this one, nearest last. */
  earlier?: string;
};

/** Maximum characters of an article's prose included on one World card. */
export const MAX_ARTICLE_PROSE_CHARS = 1200;

const ALIAS_LINE =
  /^(?:alias(?:es|e)?|aka|a\.k\.a\.|also known as)\s*:\s*(.+)$/i;

/**
 * Pulls alternate names from `Aliases: ...` / `AKA: ...` / `Also known as: ...`
 * lines in article notes, facts or prose. Kept conservative (entries of at
 * least two characters) so single-letter initials don't false-match prose.
 */
export function extractAliases(
  texts: readonly string[],
  excludeName?: string,
): string[] {
  const seen = new Set<string>();
  if (excludeName !== undefined && excludeName.trim() !== "") {
    seen.add(displayNameKey(excludeName));
  }
  const found: string[] = [];
  for (const text of texts) {
    for (const rawLine of text.split(/\r?\n/)) {
      const match = ALIAS_LINE.exec(rawLine.trim());
      if (match?.[1] === undefined) continue;
      for (const piece of match[1].split(/[;,]/)) {
        const cleaned = piece.trim().replace(/^["'“”]+|["'“”]+$/g, "");
        if (cleaned.length < 2) continue;
        const key = displayNameKey(cleaned);
        if (seen.has(key)) continue;
        seen.add(key);
        found.push(cleaned);
      }
    }
  }
  return found;
}

/**
 * Merges legacy world-entry aliases (kept verbatim) with aliases extracted
 * from current Wiki notes, facts or prose, removing case-insensitive
 * duplicates and the article's own name.
 */
export function mergeAliases(
  legacy: readonly string[],
  extracted: readonly string[],
  excludeName?: string,
): string[] {
  const seen = new Set<string>();
  if (excludeName !== undefined && excludeName.trim() !== "") {
    seen.add(displayNameKey(excludeName));
  }
  const out: string[] = [];
  for (const candidate of [...legacy, ...extracted]) {
    const trimmed = candidate.trim();
    if (trimmed === "") continue;
    const key = displayNameKey(trimmed);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

export function gatherWorldContext(
  world: WorldStore,
  timeline: TimelineStore,
  documentId: string,
  storage?: StorageAdapter,
  /** The beat of the scene that is being written, if it is one. */
  beat?: string,
): ResultAsync<WorldContext, TimelineStoreError> {
  if (isScratchpadId(documentId))
    return okAsync({ entries: [], position: { kind: "none" } });
  const position = timeline
    .sceneContext(documentId, true)
    .map((context): StoryPosition => ({ kind: "scene", context }))
    .orElse((error) =>
      error.kind === "not_a_scene" && error.documentId === documentId
        ? okAsync<StoryPosition, TimelineStoreError>({ kind: "none" })
        : errAsync(error),
    );
  const entries = world
    .facts()
    .andThen((all) =>
      ResultAsync.combine(
        all
          .filter((e) => !isScratchpadId(e.documentId))
          .map(({ documentId: id }) => world.entry(id)),
      ),
    );
  const legacy = ResultAsync.combine([entries, position]).map(
    ([loaded, storyPosition]): WorldContext => ({
      entries: loaded,
      position: storyPosition,
    }),
  );
  if (storage === undefined) return legacy;
  return assertActiveDocument(storage, documentId)
    .andThen(() => legacy)
    .andThen((base) =>
      loadContextStory(storage).andThen((story) =>
        enrichWithStory(
          storage,
          activeStory(story),
          documentId,
          {
            ...base,
            entries: base.entries.filter(
              (e) => !trashedDocuments(story).has(e.documentId),
            ),
          },
          beat,
        ),
      ),
    );
}

function isStorageError(error: StoryStoreError): error is StorageError {
  return (
    error.kind === "ownership_conflict" ||
    error.kind === "failure" ||
    error.kind === "read_only" ||
    error.kind === "not_found"
  );
}

/** Malformed bibles cannot fall back to legacy entries that may be in Trash. */
function loadContextStory(
  storage: StorageAdapter,
): ResultAsync<Story, TimelineStoreError> {
  return loadStory(storage).mapErr((error) =>
    isStorageError(error)
      ? error
      : { kind: "ownership_conflict" as const, message: error.message },
  );
}

type ArticleSpec = {
  readonly ref: {
    readonly kind: "actor" | "object" | "entity";
    readonly id: string;
  };
  readonly name: string;
  readonly notes: string;
  readonly aliases: readonly string[];
  readonly tags: readonly string[];
  readonly summary: string;
  readonly documentId: string | undefined;
  readonly entryKind: Kind;
  readonly kindLabel: string;
};

function storyArticles(story: Story): ArticleSpec[] {
  const out: ArticleSpec[] = [];
  for (const actor of story.actors) {
    out.push({
      ref: { kind: "actor", id: actor.id },
      name: actor.name,
      notes: actor.notes,
      aliases: actor.aliases ?? [],
      tags: actor.tags ?? [],
      summary: actor.summary ?? "",
      documentId: actor.documentId,
      entryKind: actor.kind,
      kindLabel: KIND_DEFINITIONS[actor.kind].label,
    });
  }
  for (const obj of story.objects) {
    out.push({
      ref: { kind: "object", id: obj.id },
      name: obj.name,
      notes: obj.notes,
      aliases: obj.aliases ?? [],
      tags: obj.tags ?? [],
      summary: obj.summary ?? "",
      documentId: obj.documentId,
      entryKind: "note",
      kindLabel: "Object",
    });
  }
  for (const entity of story.entities) {
    out.push({
      ref: { kind: "entity", id: entity.id },
      name: entity.name,
      notes: entity.notes,
      aliases: entity.aliases ?? [],
      tags: entity.tags ?? [],
      summary: entity.summary ?? "",
      documentId: entity.documentId,
      entryKind: entity.kind,
      kindLabel: WORLD_ENTITY_KIND_WORDS[entity.kind],
    });
  }
  return out;
}

function enrichWithStory(
  storage: StorageAdapter,
  story: Story,
  documentId: string,
  base: WorldContext,
  beat: string | undefined,
): ResultAsync<WorldContext, TimelineStoreError> {
  const sceneIndex = story.scenes.findIndex((s) => s.documentId === documentId);
  const scene = sceneIndex === -1 ? undefined : story.scenes[sceneIndex];
  const projected = scene && projectScene(story, scene.id, beat);
  const evidence = projected && sceneEvidence(story, projected);
  const articles = storyArticles(story).filter(
    (article) =>
      article.documentId !== documentId && !isScratchpadId(article.documentId),
  );
  const byDocument = new Map(
    articles.map((a) => [a.documentId, formatRef(a.ref)]),
  );
  const shadowed = (doc: string, field: string) =>
    projected?.entityStates
      .get(byDocument.get(doc) ?? "")
      ?.has(normalizeStateAttribute(field));
  const excluded = trashedDocuments(story);
  if (base.position.kind === "scene") {
    const ctx = base.position.context;
    const activeFact = (f: {
      entry: string;
      fact: import("../world/facts").FactRef;
    }) =>
      !excluded.has(f.entry) &&
      !(f.fact.kind === "field" && shadowed(f.entry, f.fact.name)) &&
      !(f.fact.kind === "relation" && excluded.has(f.fact.target));
    const revealedBefore = ctx.revealedBefore.filter(
      (f) => activeFact(f) && !excluded.has(f.scene),
    );
    const key = (
      entry: string,
      fact: import("../world/facts").FactRef,
      since: string | null,
    ) => JSON.stringify([entry, fact, since]);
    const shown = new Set(
      revealedBefore.map((f) => key(f.entry, f.fact, f.since)),
    );
    const stillRevealed = (f: (typeof ctx.revealed)[number]) =>
      f.state.status === "holds" &&
      shown.has(key(f.entry, f.fact, f.state.since));
    base = {
      ...base,
      position: {
        kind: "scene",
        context: {
          ...ctx,
          revealed: ctx.revealed.filter(
            (f) => activeFact(f) && stillRevealed(f),
          ),
          unrevealed: [
            ...ctx.unrevealed,
            ...ctx.revealed.filter((f) => !stillRevealed(f)),
          ].filter(activeFact),
          uncertain: ctx.uncertain.filter(activeFact).map((f) => ({
            ...f,
            revealedSince: f.revealedSince.filter((since) =>
              shown.has(key(f.entry, f.fact, since)),
            ),
          })),
          revealedBefore,
        },
      },
    };
  }

  const position: StoryPosition =
    base.position.kind === "scene"
      ? base.position
      : scene !== undefined
        ? { kind: "bible_scene", scene: scene.id }
        : { kind: "none" };

  const docIds = [
    ...new Set(
      articles.flatMap((article) =>
        article.documentId === undefined ? [] : [article.documentId],
      ),
    ),
  ];

  return loadArticleProse(storage, docIds)
    .map((proseByDoc): WorldContext => {
      const wants = evidence?.drives ?? drivesAt(story, sceneIndex);
      const legacyByDoc = new Map(base.entries.map((e) => [e.documentId, e]));
      const coveredLegacy = new Set<string>();

      const linkedRefs =
        projected === undefined
          ? new Set<string>()
          : sceneLinkedRefs(story, projected.scene);

      const unified: ContextEntry[] = articles
        .filter((a) => !projected?.concealed.has(formatRef(a.ref)))
        .map((article) => {
          const legacy =
            article.documentId === undefined
              ? undefined
              : legacyByDoc.get(article.documentId);
          if (legacy !== undefined) coveredLegacy.add(legacy.documentId);

          const refText = formatRef(article.ref);
          const aboutFacts = story.facts.filter(
            (fact) =>
              !projected?.concealed.has(`fact:${fact.id}`) &&
              fact.about.some((target) => {
                const resolved = resolveRef(story, target);
                return (
                  resolved.kind === article.ref.kind &&
                  resolved.id === article.ref.id
                );
              }),
          );
          const revealedFacts: string[] = [];
          const plainFacts: string[] = [
            ...(evidence?.cards.get(refText) ?? []),
          ];
          for (const fact of aboutFacts) {
            const text = fact.text.trim();
            if (text === "") continue;
            if (projected?.known.has(`fact:${fact.id}`)) {
              revealedFacts.push(text);
            } else {
              plainFacts.push(text);
            }
          }

          const drives =
            article.ref.kind === "actor"
              ? wants
                  .filter((d) => d.actorId === article.ref.id)
                  .map((d) => {
                    const want = d.want.trim();
                    const stakes = d.stakes.trim();
                    return stakes !== "" ? `${want} (stakes: ${stakes})` : want;
                  })
                  .filter((line) => line !== "")
              : [];

          const rawProse =
            article.documentId === undefined
              ? ""
              : (proseByDoc.get(article.documentId) ?? "");
          const aliases = mergeAliases(
            [...(legacy?.aliases ?? []), ...article.aliases],
            extractAliases(
              [article.notes, ...aboutFacts.map((f) => f.text), rawProse],
              article.name,
            ),
            article.name,
          );

          const entryId = article.documentId ?? refText;
          const entry: ContextEntry = {
            documentId: entryId,
            title: article.name.trim() || legacy?.title || article.ref.id,
            version: FACTS_VERSION,
            kind: legacy?.kind ?? article.entryKind,
            template: legacy?.template ?? null,
            canonicalName:
              legacy?.canonicalName ??
              canonicalizeName(article.name || article.ref.id),
            formerNames: legacy?.formerNames ?? [],
            aliases,
            tags: [...new Set([...(legacy?.tags ?? []), ...article.tags])],
            fields: Object.fromEntries(
              Object.entries(legacy?.fields ?? {}).filter(
                ([key]) => !shadowed(entryId, key),
              ),
            ),
            relations: (legacy?.relations ?? []).filter(
              (r) => !excluded.has(r.target),
            ),
            wiki: {
              ref: refText,
              kindLabel: article.kindLabel,
              summary: article.summary.trim(),
              notes: article.notes.trim(),
              facts: plainFacts,
              revealedFacts,
              withheldFacts: [],
              drives,
              prose: truncateProse(rawProse, MAX_ARTICLE_PROSE_CHARS),
              linkedToScene: linkedRefs.has(refText),
            },
          };
          return entry;
        });

      // Preserve unmigrated legacy entries in old worlds.
      const remainingLegacy = base.entries.filter(
        (entry) =>
          !coveredLegacy.has(entry.documentId) &&
          !projected?.concealed.has(byDocument.get(entry.documentId) ?? "") &&
          entry.documentId !== documentId &&
          entry.kind !== "scene",
      );

      return {
        entries: [...unified, ...remainingLegacy].map((e) => ({
          ...e,
          relations: e.relations.filter((r) => !excluded.has(r.target)),
        })),
        position,
      };
    })
    .andThen((context) =>
      loadEarlierProse(
        storage,
        story.scenes.slice(0, Math.max(sceneIndex, 0)),
      ).map((earlier) => ({
        ...context,
        ...(scene ? { about: `${scene.title}\n${scene.summary}` } : {}),
        ...(earlier ? { earlier } : {}),
      })),
    );
}

/**
 * The text of these scenes, nearest last. It reads back from the last one, and
 * stops once it has as much as a request's window can use. A scene that can't
 * be read is left out, because the writing can go on without it.
 */
function loadEarlierProse(
  storage: StorageAdapter,
  scenes: readonly Scene[],
): ResultAsync<string, never> {
  const read = async () => {
    const texts: string[] = [];
    let length = 0;
    for (const { documentId } of [...scenes].reverse()) {
      if (length >= DEFAULT_WINDOW.preferred) break;
      if (documentId === undefined) continue;
      const loaded = await storage.documents.load(documentId);
      const text = loaded.isOk()
        ? extractActiveProse(loaded.value.content)
        : "";
      if (text === "") continue;
      texts.unshift(text);
      length += text.length;
    }
    return texts.join(SCENE_BREAK);
  };
  return ResultAsync.fromSafePromise(read());
}

function loadArticleProse(
  storage: StorageAdapter,
  documentIds: readonly string[],
): ResultAsync<Map<string, string>, TimelineStoreError> {
  return ResultAsync.combine(
    documentIds.map((id) =>
      storage.documents
        .load(id)
        .map((doc): readonly [string, string] => [
          id,
          extractActiveProse(doc.content),
        ])
        .orElse((error) =>
          error.kind === "not_found"
            ? okAsync<readonly [string, string], TimelineStoreError>([id, ""])
            : errAsync<readonly [string, string], TimelineStoreError>(error),
        ),
    ),
  ).map((pairs) => new Map(pairs));
}

function extractActiveProse(content: unknown): string {
  const valid = validateDocument(content);
  if (valid.isErr()) return "";
  const kept: ContentDocument = valid.value.filter(
    (block) => !(block.type === "ai_segment" && block.status === "generating"),
  );
  const projected = projectProse(kept);
  return projected.isOk() ? projected.value.text.trim() : "";
}

function truncateProse(prose: string, limit: number): string {
  const trimmed = prose.trim();
  if (trimmed.length <= limit) return trimmed;
  const slice = trimmed.slice(0, limit);
  const lastSpace = slice.search(/\s+\S*$/);
  const cut = lastSpace > limit * 0.5 ? slice.slice(0, lastSpace) : slice;
  return `${cut.trimEnd()}…`;
}

function sceneLinkedRefs(story: Story, scene: SceneView): Set<string> {
  const refs = new Set<string>();
  const add = (ref: Ref) => {
    const resolved = resolveRef(story, ref);
    if (
      resolved.kind === "actor" ||
      resolved.kind === "object" ||
      resolved.kind === "entity"
    ) {
      refs.add(formatRef(resolved));
    }
  };
  for (const actorId of scene.actors) add({ kind: "actor", id: actorId });
  if (scene.viewpoint !== undefined) {
    add({ kind: "actor", id: scene.viewpoint });
  }
  for (const kind of BEAT_LINK_KINDS) {
    for (const ref of scene[kind] ?? []) add(ref);
  }
  for (const { id, location } of story.timeline.events)
    if (location && scene.depicts.includes(id)) add(location);
  return refs;
}

/**
 * The story bible's context for one document: the scene context packet
 * (`agent/context.ts`, the one the story agent reads) of the scene whose
 * prose the document holds, without that scene's stored prose, since a
 * prose request carries the text before the cursor itself, and without what
 * the scene touches, which is for planning. Null when no scene links to the
 * document. Should more than one scene name it (sync can make that happen),
 * the first in telling order is taken. For `beat`, it is what that beat of
 * the scene may be written from.
 */
export function gatherBibleContext(
  storage: StorageAdapter,
  documentId: string,
  beat?: string,
): ResultAsync<ContextPacket | null, ContextError> {
  if (isScratchpadId(documentId)) return okAsync(null);
  return loadStory(storage)
    .map(activeStory)
    .mapErr((error): ContextError => error)
    .andThen((story) => {
      const scene = story.scenes.find((s) => s.documentId === documentId);
      return scene === undefined
        ? okAsync<ContextPacket | null, ContextError>(null)
        : buildContextPacket(
            storage,
            { kind: "scene", scene: scene.id },
            {
              prose: false,
              touches: false,
              forProse: true,
              ...(beat === undefined ? {} : { beat }),
            },
          );
    });
}
