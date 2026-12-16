/**
 * Pure data model, storage codecs, beat-order rules, and formatting-preserving
 * inline/block helpers for per-document beat outlines and passage alternatives.
 *
 * All persistent state lives in `StorageAdapter.annotations` under
 * document-scoped colon-prefixed IDs (`passage-beats:<documentId>` and
 * `passage-branches:<documentId>`), which cannot collide with `BLOCK_ID_CHARS`.
 * Only the active prose lives in the Plate content tree, so projections
 * (`prose`, `addressable`, `plain+map`), writing tools, and readable markdown
 * export see only the active prose, while exact world-file export/import
 * preserves every beat, anchor, and alternative losslessly.
 */

import { err, ok, type Result } from "neverthrow";
import { parseGeneratedText } from "~/content/generated-text";
import {
  type Block,
  type Inline,
  type Link,
  sameMarks,
  type Text,
  type TopBlock,
  validateDocument,
} from "~/content/schema";
import type { AnnotationRecord, JsonValue } from "~/storage/types";

export const PASSAGE_BEATS_KIND = "passage_beats";
export const PASSAGE_BRANCHES_KIND = "passage_branches";
export const PASSAGES_SCHEMA_VERSION = 1;

export const beatsAnnotationId = (documentId: string): string =>
  `passage-beats:${documentId}`;

export const branchesAnnotationId = (documentId: string): string =>
  `passage-branches:${documentId}`;

export interface Beat {
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  readonly purpose: string;
  readonly learns: string;
  readonly holdsBack: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface BeatInput {
  readonly name: string;
  readonly summary?: string;
  readonly purpose?: string;
  readonly learns?: string;
  readonly holdsBack?: string;
}

export type BeatPatch = Partial<BeatInput>;

/** Top-level block ID -> beat ID, or `null` when anchored to the document. */
export type AnchorMap = Readonly<Record<string, string | null>>;

export interface BeatsData {
  readonly version: typeof PASSAGES_SCHEMA_VERSION;
  readonly beats: readonly Beat[];
  readonly anchors: AnchorMap;
}

export type AlternativeSource =
  | { readonly kind: "writer" }
  | {
      readonly kind: "rewrite";
      readonly model?: string;
      readonly prompt?: string;
    };

export interface BlockBranchScope {
  readonly kind: "blocks";
  /** Ordered live top-level block IDs currently representing this branch. */
  readonly blockIds: readonly string[];
  /** Optional beat ID this branch was created from. */
  readonly beatId?: string;
}

export interface InlineBranchScope {
  readonly kind: "inline";
  /** Top-level block ID containing the branched inline span. */
  readonly blockId: string;
  /** Up to 32 characters before the span, for resilient quote matching. */
  readonly prefix: string;
  /** Up to 32 characters after the span, for resilient quote matching. */
  readonly suffix: string;
  /** Last known UTF-16 start offset of the active version in the block. */
  readonly startOffset: number;
  /** Last known UTF-16 end offset of the active version in the block. */
  readonly endOffset: number;
}

export type BranchScope = BlockBranchScope | InlineBranchScope;

export interface BlockBranchVersion {
  readonly id: string;
  readonly label: string;
  readonly isOriginal: boolean;
  readonly blocks: readonly TopBlock[];
  readonly source: AlternativeSource;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface InlineBranchVersion {
  readonly id: string;
  readonly label: string;
  readonly isOriginal: boolean;
  readonly inlines: readonly Inline[];
  readonly source: AlternativeSource;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export type BranchVersion = BlockBranchVersion | InlineBranchVersion;

export type PassageBranch =
  | {
      readonly id: string;
      readonly kind: "blocks";
      readonly scope: BlockBranchScope;
      readonly originalVersionId: string;
      readonly activeVersionId: string;
      readonly versions: readonly BlockBranchVersion[];
      readonly createdAt: number;
      readonly updatedAt: number;
    }
  | {
      readonly id: string;
      readonly kind: "inline";
      readonly scope: InlineBranchScope;
      readonly originalVersionId: string;
      readonly activeVersionId: string;
      readonly versions: readonly InlineBranchVersion[];
      readonly createdAt: number;
      readonly updatedAt: number;
    };

export interface BranchesData {
  readonly version: typeof PASSAGES_SCHEMA_VERSION;
  readonly branches: readonly PassageBranch[];
}

export interface PassageProblems {
  /** True when anchored blocks in document order do not follow `beats` order. */
  readonly outOfOrder: boolean;
  /** Block IDs anchored to a beat ID that no longer exists in `beats`. */
  readonly danglingBlockIds: readonly string[];
}

export type PassageError =
  | { readonly kind: "read_only" }
  | { readonly kind: "unreadable_data"; readonly reason: string }
  | { readonly kind: "invalid_beat"; readonly reason: string }
  | { readonly kind: "invalid_order"; readonly reason: string }
  | {
      readonly kind: "not_found";
      readonly entity: "beat" | "branch" | "version" | "block";
      readonly id: string;
    }
  | { readonly kind: "empty_target"; readonly reason: string }
  | { readonly kind: "anchor_not_found"; readonly reason: string }
  | { readonly kind: "original_protected"; readonly reason: string }
  | { readonly kind: "storage"; readonly message: string };

export const EMPTY_BEATS: BeatsData = {
  version: PASSAGES_SCHEMA_VERSION,
  beats: [],
  anchors: {},
};

export const EMPTY_BRANCHES: BranchesData = {
  version: PASSAGES_SCHEMA_VERSION,
  branches: [],
};

// ------------------------------------------------------------------ Beat order

/**
 * Reconciles a stored anchor map against the live top-level block IDs when a
 * session opens (while undo history is empty): drops stale IDs and records any
 * missing live top-level block as `null` so newly created blocks in the session
 * are unambiguously absent from the map.
 */
export function pruneAnchorsOnOpen(
  anchors: AnchorMap,
  liveTopBlockIds: readonly string[],
): AnchorMap {
  const next: Record<string, string | null> = {};
  for (const id of liveTopBlockIds) {
    next[id] = id in anchors ? (anchors[id] ?? null) : null;
  }
  return next;
}

/**
 * Checks whether anchored blocks follow `beats` in document order (which also
 * detects a beat's passage split into two runs) and reports blocks anchored to
 * removed beats.
 */
export function checkPassageOrder(
  liveTopBlockIds: readonly string[],
  beats: readonly Beat[],
  anchors: AnchorMap,
): PassageProblems {
  const rank = new Map(beats.map((beat, index) => [beat.id, index]));
  let maxRank = -1;
  let outOfOrder = false;
  const danglingBlockIds: string[] = [];

  for (const blockId of liveTopBlockIds) {
    const beatId = anchors[blockId];
    if (beatId === undefined || beatId === null) continue;
    const beatRank = rank.get(beatId);
    if (beatRank === undefined) {
      danglingBlockIds.push(blockId);
      continue;
    }
    if (beatRank < maxRank) {
      outOfOrder = true;
    } else {
      maxRank = beatRank;
    }
  }

  return { outOfOrder, danglingBlockIds };
}

/**
 * Computes the target top-level block ID order for a beat reorder:
 * - Leading blocks with no current beat stay at the top.
 * - Each anchored block joins its beat's group in current document order.
 * - Unanchored blocks (or blocks on a removed beat) after an anchored block
 *   ride with the beat of the block before them.
 */
export function planBeatReorder(
  liveTopBlockIds: readonly string[],
  anchors: AnchorMap,
  newBeatOrder: readonly string[],
): string[] {
  const validBeats = new Set(newBeatOrder);
  const leading: string[] = [];
  const groups = new Map<string, string[]>();
  for (const beatId of newBeatOrder) groups.set(beatId, []);

  let currentBeat: string | null = null;
  for (const blockId of liveTopBlockIds) {
    const rawAnchor = anchors[blockId] ?? null;
    if (rawAnchor !== null && validBeats.has(rawAnchor)) {
      currentBeat = rawAnchor;
      groups.get(rawAnchor)?.push(blockId);
    } else if (currentBeat !== null) {
      groups.get(currentBeat)?.push(blockId);
    } else {
      leading.push(blockId);
    }
  }

  const ordered: string[] = [...leading];
  for (const beatId of newBeatOrder) {
    const ids = groups.get(beatId);
    if (ids) ordered.push(...ids);
  }
  return ordered;
}

/** Returns true when `next` is an exact permutation of `current`. */
export function isBeatPermutation(
  current: readonly Beat[],
  next: readonly string[],
): boolean {
  if (current.length !== next.length) return false;
  const expected = new Set(current.map((b) => b.id));
  const seen = new Set<string>();
  for (const id of next) {
    if (!expected.has(id) || seen.has(id)) return false;
    seen.add(id);
  }
  return seen.size === expected.size;
}

// ------------------------------------------------------------------ Inline helpers

export const CONTEXT_WINDOW = 32;

/** Plain UTF-16 text of an inline array (including link label text). */
export function inlinesText(inlines: readonly Inline[]): string {
  let out = "";
  for (const node of inlines) {
    if ("type" in node) {
      for (const leaf of node.children) out += leaf.text;
    } else {
      out += node.text;
    }
  }
  return out;
}

/** Plain text of any top-level block (paragraphs, headings, quotes, AI segments, etc.). */
export function topBlockText(block: TopBlock): string {
  switch (block.type) {
    case "hr":
      return "* * *";
    case "placeholder":
      return block.children[0].text;
    case "ai_segment":
      return block.children.map((child) => topBlockText(child)).join("\n");
    case "p":
    case "h1":
    case "h2":
    case "h3":
    case "blockquote":
      return inlinesText(block.children);
  }
}

/** Plain text preview of a branch version. */
export function versionPlainText(version: BranchVersion): string {
  if ("blocks" in version) {
    return version.blocks.map(topBlockText).join("\n\n");
  }
  return inlinesText(version.inlines);
}

function cleanTextLeaf(leaf: Text): Text {
  const out: Text = { text: leaf.text };
  if (leaf.bold) out.bold = true;
  if (leaf.italic) out.italic = true;
  if (leaf.strikethrough) out.strikethrough = true;
  if (leaf.code) out.code = true;
  return out;
}

/**
 * Normalises inline children into the exact canonical form `validateDocument`
 * requires: merges adjacent same-mark leaves, strips stray empty leaves, and
 * ensures every link has text on both sides and non-empty normalised leaves.
 */
export function normalizeInlines(inlines: readonly Inline[]): Inline[] {
  const out: Inline[] = [];
  const pushText = (raw: Text) => {
    if (raw.text === "") return;
    const leaf = cleanTextLeaf(raw);
    if (leaf.code && leaf.text.includes("\n")) {
      leaf.text = leaf.text.replace(/\n/g, " ");
    }
    const last = out.at(-1);
    if (last && !("type" in last) && last.text === "") {
      out[out.length - 1] = leaf;
    } else if (last && !("type" in last) && sameMarks(last, leaf)) {
      out[out.length - 1] = { ...last, text: last.text + leaf.text };
    } else {
      out.push(leaf);
    }
  };

  for (const part of inlines) {
    if (!("type" in part)) {
      pushText(part);
      continue;
    }
    const linkLeaves: Text[] = [];
    for (const child of part.children) {
      if (child.text === "") continue;
      const leaf = cleanTextLeaf(child);
      if (leaf.code && leaf.text.includes("\n")) {
        leaf.text = leaf.text.replace(/\n/g, " ");
      }
      const prev = linkLeaves.at(-1);
      if (prev && sameMarks(prev, leaf)) {
        linkLeaves[linkLeaves.length - 1] = {
          ...prev,
          text: prev.text + leaf.text,
        };
      } else {
        linkLeaves.push(leaf);
      }
    }
    if (linkLeaves.length === 0) continue;
    if (out.length === 0 || "type" in (out.at(-1) as Inline)) {
      out.push({ text: "" });
    }
    out.push({ type: "a", url: part.url, children: linkLeaves });
  }

  if (out.length === 0 || "type" in (out.at(-1) as Inline)) {
    out.push({ text: "" });
  }
  return out;
}

/**
 * Extracts a formatting-preserving slice `[start, end)` from `inlines`.
 * Preserves bold, italic, strikethrough, code marks and inline links.
 */
export function sliceInlines(
  inlines: readonly Inline[],
  start: number,
  end: number,
): Inline[] {
  if (end <= start) return [{ text: "" }];
  const parts: Inline[] = [];
  let offset = 0;

  for (const node of inlines) {
    if (!("type" in node)) {
      const len = node.text.length;
      const nodeEnd = offset + len;
      if (nodeEnd > start && offset < end) {
        const from = Math.max(0, start - offset);
        const to = Math.min(len, end - offset);
        if (to > from) {
          parts.push(
            cleanTextLeaf({ ...node, text: node.text.slice(from, to) }),
          );
        }
      }
      offset = nodeEnd;
    } else {
      const linkLeaves: Text[] = [];
      for (const leaf of node.children) {
        const len = leaf.text.length;
        const leafEnd = offset + len;
        if (leafEnd > start && offset < end) {
          const from = Math.max(0, start - offset);
          const to = Math.min(len, end - offset);
          if (to > from) {
            linkLeaves.push(
              cleanTextLeaf({ ...leaf, text: leaf.text.slice(from, to) }),
            );
          }
        }
        offset = leafEnd;
      }
      if (linkLeaves.length > 0) {
        parts.push({ type: "a", url: node.url, children: linkLeaves });
      }
    }
  }

  return normalizeInlines(parts);
}

/**
 * Splices `replacement` in place of `[start, end)` inside `inlines`, keeping
 * all formatting before, inside, and after the span intact and schema-valid.
 */
export function spliceInlines(
  inlines: readonly Inline[],
  start: number,
  end: number,
  replacement: readonly Inline[],
): Inline[] {
  const total = inlinesText(inlines).length;
  const before = start > 0 ? sliceInlines(inlines, 0, start) : [];
  const after = end < total ? sliceInlines(inlines, end, total) : [];
  return normalizeInlines([...before, ...replacement, ...after]);
}

/**
 * Resolves the live `[start, end)` range of `activeText` inside `blockText`,
 * checking the stored offsets first and falling back to prefix/suffix context
 * scoring when edits shifted the span within the same block.
 */
export function resolveInlineSpan(
  blockText: string,
  activeText: string,
  scope: InlineBranchScope,
): { readonly start: number; readonly end: number } | null {
  if (
    scope.startOffset >= 0 &&
    scope.endOffset <= blockText.length &&
    scope.endOffset >= scope.startOffset &&
    blockText.slice(scope.startOffset, scope.endOffset) === activeText
  ) {
    return { start: scope.startOffset, end: scope.endOffset };
  }

  if (activeText === "") {
    // Try exact prefix+suffix boundary.
    if (scope.prefix !== "" || scope.suffix !== "") {
      const needle = scope.prefix + scope.suffix;
      const idx = blockText.indexOf(needle);
      if (idx !== -1) {
        const pos = idx + scope.prefix.length;
        return { start: pos, end: pos };
      }
    }
    if (scope.startOffset <= blockText.length) {
      return { start: scope.startOffset, end: scope.startOffset };
    }
    return null;
  }

  const candidates: number[] = [];
  let from = 0;
  while (from <= blockText.length - activeText.length) {
    const idx = blockText.indexOf(activeText, from);
    if (idx === -1) break;
    candidates.push(idx);
    from = idx + 1;
  }
  if (candidates.length === 0) {
    // Fallback when the writer edited the active inline text in place: if
    // both surrounding context strings still uniquely bracket a span, use it.
    if (scope.prefix !== "" && scope.suffix !== "") {
      const pIdx = blockText.indexOf(scope.prefix);
      if (pIdx !== -1 && blockText.indexOf(scope.prefix, pIdx + 1) === -1) {
        const start = pIdx + scope.prefix.length;
        const sIdx = blockText.indexOf(scope.suffix, start);
        if (sIdx !== -1 && blockText.indexOf(scope.suffix, sIdx + 1) === -1) {
          return { start, end: sIdx };
        }
      }
    }
    return null;
  }
  if (candidates.length === 1) {
    const start = candidates[0] as number;
    return { start, end: start + activeText.length };
  }

  let bestStart = candidates[0] as number;
  let bestScore = -1;
  for (const start of candidates) {
    const end = start + activeText.length;
    const left = blockText.slice(Math.max(0, start - CONTEXT_WINDOW), start);
    const right = blockText.slice(end, end + CONTEXT_WINDOW);
    const prefixMatch = commonSuffixLength(left, scope.prefix);
    const suffixMatch = commonPrefixLength(right, scope.suffix);
    const distance = Math.abs(start - scope.startOffset);
    const score = (prefixMatch + suffixMatch) * 1000 - distance;
    if (score > bestScore) {
      bestScore = score;
      bestStart = start;
    }
  }
  return { start: bestStart, end: bestStart + activeText.length };
}

function commonPrefixLength(a: string, b: string): number {
  const len = Math.min(a.length, b.length);
  let i = 0;
  while (i < len && a[i] === b[i]) i++;
  return i;
}

function commonSuffixLength(a: string, b: string): number {
  const len = Math.min(a.length, b.length);
  let i = 0;
  while (i < len && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
  return i;
}

/** Builds context prefix/suffix around `[start, end)` inside `blockText`. */
export function inlineContext(
  blockText: string,
  start: number,
  end: number,
): { readonly prefix: string; readonly suffix: string } {
  return {
    prefix: blockText.slice(Math.max(0, start - CONTEXT_WINDOW), start),
    suffix: blockText.slice(end, end + CONTEXT_WINDOW),
  };
}

/** Parses rewrite text into schema-valid paragraphs with fresh block IDs. */
export function parseTextToBlocks(
  text: string,
  makeId: () => string,
): TopBlock[] {
  const parsed = parseGeneratedText(text);
  if (parsed.length === 0) {
    return [{ type: "p", id: makeId(), children: [{ text: "" }] }];
  }
  return parsed.map((paragraph) => ({
    type: "p" as const,
    id: makeId(),
    children: normalizeInlines(paragraph.children),
  }));
}

/** Parses rewrite text into canonical inline children for an inline branch. */
export function parseTextToInlines(text: string): Inline[] {
  const parsed = parseGeneratedText(text);
  if (parsed.length === 0) return [{ text: "" }];
  const combined: Inline[] = [];
  parsed.forEach((paragraph, index) => {
    if (index > 0) combined.push({ text: " " });
    combined.push(...paragraph.children);
  });
  return normalizeInlines(combined);
}

/** Deep-clones `TopBlock[]` assigning fresh IDs to every block and child block. */
export function cloneBlocksWithFreshIds(
  blocks: readonly TopBlock[],
  makeId: () => string,
): TopBlock[] {
  return blocks.map((block): TopBlock => {
    const copy = structuredClone(block);
    if (copy.type === "ai_segment") {
      return {
        ...copy,
        id: makeId(),
        children: copy.children.map(
          (child): Block => ({
            ...child,
            id: makeId(),
          }),
        ),
      };
    }
    return { ...copy, id: makeId() };
  });
}

// ------------------------------------------------------------------ Storage codecs

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseSource(value: unknown): Result<AlternativeSource, string> {
  if (!isRecord(value)) return err("alternative source must be an object");
  if (value.kind === "writer") return ok({ kind: "writer" });
  if (value.kind === "rewrite") {
    const model = value.model === undefined ? undefined : asString(value.model);
    if (value.model !== undefined && model === null) {
      return err("rewrite source model must be a string");
    }
    const prompt =
      value.prompt === undefined ? undefined : asString(value.prompt);
    if (value.prompt !== undefined && prompt === null) {
      return err("rewrite source prompt must be a string");
    }
    return ok({
      kind: "rewrite",
      ...(model !== undefined && model !== null ? { model } : {}),
      ...(prompt !== undefined && prompt !== null ? { prompt } : {}),
    });
  }
  return err(`unknown alternative source kind "${String(value.kind)}"`);
}

export function serializeBeatsRecord(
  documentId: string,
  data: BeatsData,
  now: number,
): AnnotationRecord {
  return {
    id: beatsAnnotationId(documentId),
    documentId,
    kind: PASSAGE_BEATS_KIND,
    data: structuredClone(data) as unknown as JsonValue,
    updatedAt: now,
  };
}

export function parseBeatsRecord(
  record: AnnotationRecord,
): Result<BeatsData, string> {
  if (record.kind !== PASSAGE_BEATS_KIND) {
    return err(`expected kind "${PASSAGE_BEATS_KIND}", got "${record.kind}"`);
  }
  const { data } = record;
  if (!isRecord(data) || data.version !== PASSAGES_SCHEMA_VERSION) {
    return err(
      `passage beats must be a version ${PASSAGES_SCHEMA_VERSION} object`,
    );
  }
  if (!Array.isArray(data.beats)) {
    return err("passage beats must include a beats array");
  }
  if (!isRecord(data.anchors)) {
    return err("passage beats must include an anchors map");
  }

  const beats: Beat[] = [];
  const seenBeatIds = new Set<string>();
  for (const [i, item] of data.beats.entries()) {
    if (!isRecord(item)) return err(`beats[${i}] must be an object`);
    const id = asString(item.id);
    const name = asString(item.name);
    const summary = asString(item.summary);
    const purpose = asString(item.purpose);
    const learns = asString(item.learns);
    const holdsBack = asString(item.holdsBack);
    const createdAt = asFiniteNumber(item.createdAt);
    const updatedAt = asFiniteNumber(item.updatedAt);
    if (
      id === null ||
      id === "" ||
      name === null ||
      summary === null ||
      purpose === null ||
      learns === null ||
      holdsBack === null ||
      createdAt === null ||
      updatedAt === null
    ) {
      return err(`beats[${i}] is missing required fields`);
    }
    if (seenBeatIds.has(id)) return err(`duplicate beat id "${id}"`);
    seenBeatIds.add(id);
    beats.push({
      id,
      name,
      summary,
      purpose,
      learns,
      holdsBack,
      createdAt,
      updatedAt,
    });
  }

  const anchors: Record<string, string | null> = {};
  for (const [blockId, target] of Object.entries(data.anchors)) {
    if (target !== null && typeof target !== "string") {
      return err(`anchor for block "${blockId}" must be a string or null`);
    }
    anchors[blockId] = target;
  }

  return ok({ version: PASSAGES_SCHEMA_VERSION, beats, anchors });
}

export function serializeBranchesRecord(
  documentId: string,
  data: BranchesData,
  now: number,
): AnnotationRecord {
  return {
    id: branchesAnnotationId(documentId),
    documentId,
    kind: PASSAGE_BRANCHES_KIND,
    data: structuredClone(data) as unknown as JsonValue,
    updatedAt: now,
  };
}

function validateInlineArray(
  value: unknown,
  path: string,
): Result<Inline[], string> {
  const checked = validateDocument([
    { type: "p", id: "check_inline", children: value },
  ]);
  if (checked.isErr()) {
    return err(`${path}: ${checked.error.reason}`);
  }
  const first = checked.value[0];
  if (!first || first.type !== "p") {
    return err(`${path}: expected inline children`);
  }
  return ok(first.children);
}

export function parseBranchesRecord(
  record: AnnotationRecord,
): Result<BranchesData, string> {
  if (record.kind !== PASSAGE_BRANCHES_KIND) {
    return err(
      `expected kind "${PASSAGE_BRANCHES_KIND}", got "${record.kind}"`,
    );
  }
  const { data } = record;
  if (!isRecord(data) || data.version !== PASSAGES_SCHEMA_VERSION) {
    return err(
      `passage branches must be a version ${PASSAGES_SCHEMA_VERSION} object`,
    );
  }
  if (!Array.isArray(data.branches)) {
    return err("passage branches must include a branches array");
  }

  const branches: PassageBranch[] = [];
  const seenBranchIds = new Set<string>();

  for (const [i, raw] of data.branches.entries()) {
    const path = `branches[${i}]`;
    if (!isRecord(raw)) return err(`${path} must be an object`);
    const id = asString(raw.id);
    const originalVersionId = asString(raw.originalVersionId);
    const activeVersionId = asString(raw.activeVersionId);
    const createdAt = asFiniteNumber(raw.createdAt);
    const updatedAt = asFiniteNumber(raw.updatedAt);
    if (
      id === null ||
      id === "" ||
      originalVersionId === null ||
      activeVersionId === null ||
      createdAt === null ||
      updatedAt === null
    ) {
      return err(`${path} is missing required metadata`);
    }
    if (seenBranchIds.has(id)) return err(`duplicate branch id "${id}"`);
    seenBranchIds.add(id);

    if (!Array.isArray(raw.versions) || raw.versions.length === 0) {
      return err(`${path}.versions must be a non-empty array`);
    }
    if (!isRecord(raw.scope)) return err(`${path}.scope must be an object`);

    if (raw.kind === "blocks") {
      if (raw.scope.kind !== "blocks" || !Array.isArray(raw.scope.blockIds)) {
        return err(`${path}.scope must be a blocks scope`);
      }
      const blockIds: string[] = [];
      for (const bid of raw.scope.blockIds) {
        if (typeof bid !== "string" || bid === "") {
          return err(`${path}.scope.blockIds must be non-empty strings`);
        }
        blockIds.push(bid);
      }
      const beatId =
        raw.scope.beatId === undefined ? undefined : asString(raw.scope.beatId);
      if (raw.scope.beatId !== undefined && beatId === null) {
        return err(`${path}.scope.beatId must be a string`);
      }

      const versions: BlockBranchVersion[] = [];
      const seenVersionIds = new Set<string>();
      for (const [vi, rawVer] of raw.versions.entries()) {
        const vPath = `${path}.versions[${vi}]`;
        if (!isRecord(rawVer)) return err(`${vPath} must be an object`);
        const vid = asString(rawVer.id);
        const label = asString(rawVer.label);
        const vCreated = asFiniteNumber(rawVer.createdAt);
        const vUpdated = asFiniteNumber(rawVer.updatedAt);
        if (
          vid === null ||
          vid === "" ||
          label === null ||
          typeof rawVer.isOriginal !== "boolean" ||
          vCreated === null ||
          vUpdated === null
        ) {
          return err(`${vPath} is missing required fields`);
        }
        if (seenVersionIds.has(vid)) {
          return err(`duplicate version id "${vid}" in ${path}`);
        }
        seenVersionIds.add(vid);
        const source = parseSource(rawVer.source);
        if (source.isErr()) return err(`${vPath}: ${source.error}`);
        const blocks = validateDocument(rawVer.blocks);
        if (blocks.isErr()) {
          return err(`${vPath}.blocks: ${blocks.error.reason}`);
        }
        if (blocks.value.length === 0) {
          return err(`${vPath}.blocks must not be empty`);
        }
        versions.push({
          id: vid,
          label,
          isOriginal: rawVer.isOriginal,
          blocks: blocks.value,
          source: source.value,
          createdAt: vCreated,
          updatedAt: vUpdated,
        });
      }

      if (
        !seenVersionIds.has(originalVersionId) ||
        !seenVersionIds.has(activeVersionId)
      ) {
        return err(`${path} references a missing version id`);
      }

      branches.push({
        id,
        kind: "blocks",
        scope: {
          kind: "blocks",
          blockIds,
          ...(beatId !== undefined && beatId !== null ? { beatId } : {}),
        },
        originalVersionId,
        activeVersionId,
        versions,
        createdAt,
        updatedAt,
      });
    } else if (raw.kind === "inline") {
      if (raw.scope.kind !== "inline") {
        return err(`${path}.scope must be an inline scope`);
      }
      const blockId = asString(raw.scope.blockId);
      const prefix = asString(raw.scope.prefix);
      const suffix = asString(raw.scope.suffix);
      const startOffset = asFiniteNumber(raw.scope.startOffset);
      const endOffset = asFiniteNumber(raw.scope.endOffset);
      if (
        blockId === null ||
        blockId === "" ||
        prefix === null ||
        suffix === null ||
        startOffset === null ||
        endOffset === null ||
        startOffset < 0 ||
        endOffset < startOffset
      ) {
        return err(`${path}.scope is invalid`);
      }

      const versions: InlineBranchVersion[] = [];
      const seenVersionIds = new Set<string>();
      for (const [vi, rawVer] of raw.versions.entries()) {
        const vPath = `${path}.versions[${vi}]`;
        if (!isRecord(rawVer)) return err(`${vPath} must be an object`);
        const vid = asString(rawVer.id);
        const label = asString(rawVer.label);
        const vCreated = asFiniteNumber(rawVer.createdAt);
        const vUpdated = asFiniteNumber(rawVer.updatedAt);
        if (
          vid === null ||
          vid === "" ||
          label === null ||
          typeof rawVer.isOriginal !== "boolean" ||
          vCreated === null ||
          vUpdated === null
        ) {
          return err(`${vPath} is missing required fields`);
        }
        if (seenVersionIds.has(vid)) {
          return err(`duplicate version id "${vid}" in ${path}`);
        }
        seenVersionIds.add(vid);
        const source = parseSource(rawVer.source);
        if (source.isErr()) return err(`${vPath}: ${source.error}`);
        const inlines = validateInlineArray(rawVer.inlines, `${vPath}.inlines`);
        if (inlines.isErr()) return err(inlines.error);
        versions.push({
          id: vid,
          label,
          isOriginal: rawVer.isOriginal,
          inlines: inlines.value,
          source: source.value,
          createdAt: vCreated,
          updatedAt: vUpdated,
        });
      }

      if (
        !seenVersionIds.has(originalVersionId) ||
        !seenVersionIds.has(activeVersionId)
      ) {
        return err(`${path} references a missing version id`);
      }

      branches.push({
        id,
        kind: "inline",
        scope: {
          kind: "inline",
          blockId,
          prefix,
          suffix,
          startOffset,
          endOffset,
        },
        originalVersionId,
        activeVersionId,
        versions,
        createdAt,
        updatedAt,
      });
    } else {
      return err(`${path}.kind must be "blocks" or "inline"`);
    }
  }

  return ok({ version: PASSAGES_SCHEMA_VERSION, branches });
}

/** Type guard for blocks whose children are `Inline[]`. */
export function isTextTopBlock(
  block: TopBlock,
): block is Exclude<Block, { type: "hr" }> {
  return (
    block.type === "p" ||
    block.type === "h1" ||
    block.type === "h2" ||
    block.type === "h3" ||
    block.type === "blockquote"
  );
}

/** Renders an inline link's text leaves (helper for UI previews). */
export function isInlineLink(node: Inline): node is Link {
  return "type" in node && node.type === "a";
}
