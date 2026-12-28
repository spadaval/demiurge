/**
 * Pure data model, storage codecs, beat-order rules, and formatting-preserving
 * inline/block helpers for per-document beat outlines and passage alternatives.
 *
 * Which paragraph is on which beat, and the alternatives, live in
 * `StorageAdapter.annotations` under document-scoped colon-prefixed IDs
 * (`passage-beats:<documentId>` and `passage-branches:<documentId>`), a prefix
 * no block ID starts with. The beats of a scene are records of the story once
 * anything has changed them, and were in the first of those annotations
 * before (`story/beats-migration.ts`).
 * Only the active prose lives in the Plate content tree, so projections
 * (`prose`, `addressable`, `plain+map`), writing tools, and readable markdown
 * export see only the active prose, while exact world-file export/import
 * preserves every beat, anchor, and alternative losslessly.
 */

import { err, ok, type Result } from "neverthrow";
import { nanoid } from "platejs";
import { parseGeneratedText } from "~/content/generated-text";
import { inlinesText, normalizeInlines, sliceInlines } from "~/content/inlines";
import {
  type Block,
  type Inline,
  type Link,
  type TopBlock,
  validateDocument,
} from "~/content/schema";
import type { AnnotationRecord, JsonValue } from "~/storage/types";
import {
  beatsAnnotationId,
  movedTo,
  type OutlineBeat,
  PASSAGE_BEATS_KIND,
} from "~/story/beats-migration";

export { beatsAnnotationId, PASSAGE_BEATS_KIND };

export {
  inlinesText,
  normalizeInlines,
  sliceInlines,
  spliceInlines,
} from "~/content/inlines";

export const PASSAGE_BRANCHES_KIND = "passage_branches";
export const PASSAGES_SCHEMA_VERSION = 1;

export const branchesAnnotationId = (documentId: string): string =>
  `passage-branches:${documentId}`;

/**
 * A beat as the editor of its document has it. It carries what the editor
 * doesn't show, such as its links, so that a beat deleted and put back is
 * whole.
 */
export type Beat = Readonly<
  OutlineBeat &
    Required<
      Pick<OutlineBeat, "learns" | "holdsBack" | "createdAt" | "updatedAt">
    >
>;

export const outlineBeat = ({
  sceneId: _,
  ...beat
}: OutlineBeat & { readonly sceneId?: string }): Beat => ({
  ...beat,
  learns: beat.learns ?? "",
  holdsBack: beat.holdsBack ?? "",
  createdAt: beat.createdAt ?? 0,
  updatedAt: beat.updatedAt ?? 0,
});

export interface BeatInput {
  /** A new one's, chosen before it is saved so that a retry is the same beat. */
  readonly id?: string;
  readonly name: string;
  readonly summary?: string;
  readonly purpose?: string;
  readonly learns?: string;
  readonly holdsBack?: string;
}

export type BeatPatch = Partial<Omit<BeatInput, "id">> & {
  readonly outdated?: boolean;
};

/** Top-level block ID -> beat ID, or `null` when anchored to the document. */
export type AnchorMap = Readonly<Record<string, string | null>>;

export interface BeatsData {
  readonly version: typeof PASSAGES_SCHEMA_VERSION;
  readonly beats: readonly Beat[];
  readonly anchors: AnchorMap;
  /** The scene that has the beats this held (`story/beats-migration.ts`). */
  readonly movedTo?: string;
}

export type AlternativeSource =
  | { readonly kind: "writer" }
  | {
      readonly kind: "rewrite";
      readonly model?: string;
      readonly prompt?: string;
      /** The stored request that wrote it. */
      readonly request?: string;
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
  /** One beat ID or null per paragraph, including never-activated copies.
   * Absent on readings saved before version-specific assignments. */
  readonly assignments?: readonly (string | null)[];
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
  /** A model is writing in the passage, so it can't be swapped or closed. */
  | { readonly kind: "generating"; readonly reason: string }
  | { readonly kind: "storage"; readonly message: string };

export function describePassageError(error: PassageError): string {
  switch (error.kind) {
    case "read_only":
      return "This document is read-only.";
    case "unreadable_data":
      return `Stored passage data could not be read: ${error.reason}`;
    case "invalid_beat":
    case "invalid_order":
    case "empty_target":
    case "anchor_not_found":
    case "original_protected":
    case "generating":
      return error.reason;
    case "not_found":
      return `Could not find ${error.entity} "${error.id}".`;
    case "storage":
      return `Not saved. ${error.message}`;
  }
}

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

/**
 * Whether a branch keeps its first text as an Original that can't change. One
 * a regeneration made doesn't: each of its versions is a result, to be edited
 * or discarded like the rest.
 */
export const hasOriginal = (branch: PassageBranch): boolean =>
  branch.versions.some((version) => version.isOriginal);

/** The branch whose live text is exactly these top-level blocks. */
export const branchOfBlocks = (
  branches: readonly PassageBranch[],
  ids: readonly string[],
): Extract<PassageBranch, { kind: "blocks" }> | undefined =>
  branches.find(
    (branch): branch is Extract<PassageBranch, { kind: "blocks" }> =>
      branch.kind === "blocks" &&
      branch.scope.blockIds.length === ids.length &&
      branch.scope.blockIds.every((id, i) => id === ids[i]),
  );

/** The branch whose live text is exactly AI segment `id`. */
export const branchOfSegment = (
  branches: readonly PassageBranch[],
  id: string,
) => branchOfBlocks(branches, [id]);

/** Plain text preview of a branch version. */
export function versionPlainText(version: BranchVersion): string {
  if ("blocks" in version) {
    return version.blocks.map(topBlockText).join("\n\n");
  }
  return inlinesText(version.inlines);
}

/** Never relocate a selection by searching for its text. An identical
 * word elsewhere in the paragraph is not evidence of identity. */
export function resolveInlineSpan(
  blockText: string,
  activeText: string,
  scope: InlineBranchScope,
): { readonly start: number; readonly end: number } | null {
  const { startOffset: start, endOffset: end } = scope;
  if (start < 0 || end < start || end > blockText.length) return null;
  const context = inlineContext(blockText, start, end);
  if (
    context.prefix !== scope.prefix ||
    context.suffix !== scope.suffix ||
    blockText.slice(start, end) !== activeText
  )
    return null;
  return { start, end };
}

/** Transform both ends through one UTF-16 edit. Insertion at either edge
 * extends this reading. Replacing an entire selection is a removal followed
 * by insertion at the collapsed boundary, including at offset zero. */
export function moveInlineScope(
  scope: InlineBranchScope,
  offset: number,
  removed: number,
  inserted: string,
  next: string,
): InlineBranchScope {
  const afterRemoval = (pos: number) =>
    pos <= offset ? pos : Math.max(offset, pos - removed);
  const start = afterRemoval(scope.startOffset);
  const end = afterRemoval(scope.endOffset);
  const startOffset = offset < start ? start + inserted.length : start;
  const endOffset = offset <= end ? end + inserted.length : end;
  return {
    ...scope,
    startOffset,
    endOffset,
    ...inlineContext(next, startOffset, endOffset),
  };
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

/**
 * Deep-clones `TopBlock[]` assigning fresh IDs to every block and child block.
 * `segmentId` gives an AI segment's, which its request is found by.
 */
export function cloneBlocksWithFreshIds(
  blocks: readonly TopBlock[],
  makeId: () => string,
  segmentId: (old: string) => string = makeId,
): TopBlock[] {
  return blocks.map((block): TopBlock => {
    const copy = structuredClone(block);
    if (copy.type === "ai_segment") {
      return {
        ...copy,
        id: segmentId(copy.id),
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

// ------------------------------------------------------------------ Live readings

export const makeVersionId = () => `ver_${nanoid(10)}`;

export function nextAlternativeLabel(
  versions: readonly { readonly isOriginal: boolean }[],
  requested?: string,
  source?: AlternativeSource,
): string {
  if (requested !== undefined && requested.trim() !== "") {
    return requested.trim();
  }
  if (source?.kind === "rewrite") {
    return source.model ? `AI rewrite · ${source.model}` : "AI rewrite";
  }
  const nonOriginalCount = versions.filter((v) => !v.isOriginal).length;
  return `Alternative ${nonOriginalCount + 1}`;
}

/** The replaced run must be exactly the set of blocks the writer chose.
 * Reject missing or separated IDs even when both endpoints still exist. */
export function blockRun(blocks: readonly TopBlock[], ids: readonly string[]) {
  const start = blocks.findIndex((b) => b.id === ids[0]);
  if (start < 0 || ids.some((id, i) => blocks[start + i]?.id !== id))
    return null;
  return { start, blocks: blocks.slice(start, start + ids.length) };
}

export function inlineRun(
  blocks: readonly TopBlock[],
  branch: Extract<PassageBranch, { kind: "inline" }>,
  expected?: string,
) {
  const block = blocks.find((b) => b.id === branch.scope.blockId);
  const current = branch.versions.find((v) => v.id === branch.activeVersionId);
  if (!block || !isTextTopBlock(block) || !current) return null;
  const span = resolveInlineSpan(
    inlinesText(block.children),
    expected ?? inlinesText(current.inlines),
    branch.scope,
  );
  return span
    ? {
        ...span,
        block,
        inlines: sliceInlines(block.children, span.start, span.end),
      }
    : null;
}

/** Preserve the frozen first reading. Typing into it starts an editable
 * revision. Subsequent edits follow that revision, even after reopening. */
export function editedReading<
  T extends BlockBranchVersion | InlineBranchVersion,
>(
  versions: readonly T[],
  active: T,
  revised: T,
  now: number,
  /** What wrote it, for a revision of the frozen one. */
  source: AlternativeSource = { kind: "writer" },
) {
  if (!active.isOriginal)
    return {
      versions: versions.map((v) =>
        v === active ? { ...revised, updatedAt: now } : v,
      ),
      activeVersionId: active.id,
    };
  const id = makeVersionId();
  return {
    versions: [
      ...versions,
      {
        ...revised,
        id,
        label: nextAlternativeLabel(versions, undefined, source),
        isOriginal: false,
        source,
        createdAt: now,
        updatedAt: now,
      },
    ],
    activeVersionId: id,
  };
}

/** What an edit made outside the editor did to a document's blocks. */
export interface BlocksEdited {
  readonly before: readonly TopBlock[];
  readonly after: readonly TopBlock[];
  /** New blocks and the one each was put after, null at the start. */
  readonly inserted: readonly {
    readonly id: string;
    readonly after: string | null;
  }[];
  readonly removed: ReadonlySet<string>;
  /** What changed in a block's text, as splices of its old text, in order. */
  readonly changed: ReadonlyMap<
    string,
    readonly {
      readonly offset: number;
      readonly removed: number;
      readonly inserted: string;
    }[]
  >;
}

/** The top-level block that holds, or is, each block. */
const topBlocks = (blocks: readonly TopBlock[]) =>
  new Map(
    blocks.flatMap((block) => [
      [block.id, block.id] as const,
      ...(block.type === "ai_segment"
        ? block.children.map((child) => [child.id, block.id] as const)
        : []),
    ]),
  );

/**
 * The beats after such an edit: a new paragraph is on the beat of the one it
 * was put after, even if that one went in the same edit, and at the start on
 * the beat of the one that was first. AI text has its segment's beat, so a
 * paragraph inside one needs none. What was removed keeps its beat, for an
 * undo to bring back. Null when nothing changes.
 */
export function editBeats(
  data: BeatsData,
  { before, after, inserted }: BlocksEdited,
): BeatsData | null {
  const top = topBlocks(before);
  const live = new Set(after.map(({ id }) => id));
  const added = inserted.flatMap(({ id, after: put }) => {
    const beside = put === null ? before[0]?.id : top.get(put);
    return live.has(id)
      ? [[id, data.anchors[beside ?? ""] ?? null] as const]
      : [];
  });
  return added.length > 0
    ? { ...data, anchors: { ...data.anchors, ...Object.fromEntries(added) } }
    : null;
}

/**
 * The alternatives after such an edit, which goes into the active reading of
 * what it touches as the writer's typing does: into the reading itself, or
 * into a new one when that is the kept Original. One whose place was already
 * lost is left alone. Null when nothing changes.
 */
export function editBranches(
  data: BranchesData,
  anchors: AnchorMap,
  { before, after, inserted, removed, changed }: BlocksEdited,
  now: number,
): BranchesData | null {
  const source: AlternativeSource = { kind: "rewrite" };
  let any = false;
  const branches = data.branches.map((branch): PassageBranch => {
    if (branch.kind === "blocks") {
      const current = branch.versions.find(
        (v) => v.id === branch.activeVersionId,
      );
      if (!current || !blockRun(before, branch.scope.blockIds)) return branch;
      const scope = {
        ...branch.scope,
        blockIds: followBlocks(branch.scope.blockIds, before, after, {
          inserted,
          removed,
        }),
      };
      const run = blockRun(after, scope.blockIds);
      if (!run)
        // All of it is gone: the caller closes it (`passagesLost`).
        return branch;
      if (JSON.stringify(current.blocks) === JSON.stringify(run.blocks))
        return branch;
      any = true;
      return {
        ...branch,
        scope,
        ...editedReading(
          branch.versions,
          current,
          {
            ...current,
            blocks: run.blocks,
            assignments: scope.blockIds.map((id) => anchors[id] ?? null),
          },
          now,
          source,
        ),
        updatedAt: now,
      };
    }
    const { blockId } = branch.scope;
    const current = branch.versions.find(
      (v) => v.id === branch.activeVersionId,
    );
    const splices = changed.get(blockId);
    const run = inlineRun(before, branch);
    const block = after.find((b) => b.id === blockId);
    if (!current || !splices || !run || !block || !isTextTopBlock(block))
      return branch;
    let { scope } = branch;
    let text = inlinesText(run.block.children);
    for (const { offset, removed: gone, inserted: words } of [
      ...splices,
    ].reverse()) {
      text = text.slice(0, offset) + words + text.slice(offset + gone);
      scope = moveInlineScope(scope, offset, gone, words, text);
    }
    any = true;
    const inlines = sliceInlines(
      block.children,
      scope.startOffset,
      scope.endOffset,
    );
    return {
      ...branch,
      scope,
      ...(JSON.stringify(inlines) === JSON.stringify(current.inlines)
        ? {}
        : editedReading(
            branch.versions,
            current,
            { ...current, inlines },
            now,
            source,
          )),
      updatedAt: now,
    };
  });
  return any ? { ...data, branches } : null;
}

/** A run of blocks after an edit: without what went, with what was put in it. */
function followBlocks(
  ids: readonly string[],
  before: readonly TopBlock[],
  after: readonly TopBlock[],
  { inserted, removed }: Pick<BlocksEdited, "inserted" | "removed">,
): readonly string[] {
  const top = topBlocks(before);
  const live = new Set(after.map(({ id }) => id));
  const next = ids.flatMap((id) => [
    ...(removed.has(id) ? [] : [id]),
    ...inserted
      .filter(
        (block) =>
          block.after !== null &&
          top.get(block.after) === id &&
          live.has(block.id),
      )
      .map((block) => block.id),
  ]);
  return next.length > 0 ? next : ids;
}

/** Every block ID the readings hold, on the page or not. */
export function branchBlockIds(data: BranchesData): string[] {
  return data.branches.flatMap((branch) =>
    branch.kind === "inline"
      ? []
      : branch.versions.flatMap(({ blocks }) =>
          blocks.flatMap((block) =>
            block.type === "ai_segment"
              ? [block.id, ...block.children.map(({ id }) => id)]
              : [block.id],
          ),
        ),
  );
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
    const request =
      value.request === undefined ? undefined : asString(value.request);
    if (request === null) {
      return err("rewrite source request must be a string");
    }
    return ok({
      kind: "rewrite",
      ...(model !== undefined && model !== null ? { model } : {}),
      ...(prompt !== undefined && prompt !== null ? { prompt } : {}),
      ...(request !== undefined ? { request } : {}),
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
      ...(item.outdated === true ? { outdated: true as const } : {}),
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

  const owner = movedTo(record.data);
  return ok({
    version: PASSAGES_SCHEMA_VERSION,
    beats,
    anchors,
    ...(owner === undefined ? {} : { movedTo: owner }),
  });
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
        const assignments = rawVer.assignments;
        if (
          assignments !== undefined &&
          (!Array.isArray(assignments) ||
            assignments.length !== blocks.value.length ||
            !assignments.every((a) => a === null || typeof a === "string"))
        ) {
          return err(
            `${vPath}.assignments must map each paragraph to a beat or null`,
          );
        }
        versions.push({
          id: vid,
          label,
          isOriginal: rawVer.isOriginal,
          blocks: blocks.value,
          ...(assignments !== undefined ? { assignments } : {}),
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
