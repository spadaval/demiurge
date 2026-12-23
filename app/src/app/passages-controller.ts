/**
 * Stateful per-session controller for per-document beat outlines and passage
 * alternatives (branching).
 *
 * One controller exists per `DocumentSession` (cached in a WeakMap), so
 * `<Passages session={session} />` and the exported `offerRewriteAlternative`
 * helper share one live store and never race on annotation saves.
 */

import {
  err,
  errAsync,
  ok,
  okAsync,
  type Result,
  ResultAsync,
} from "neverthrow";
import {
  type Descendant,
  ElementApi,
  NodeApi,
  nanoid,
  type Point,
  RangeApi,
} from "platejs";
import { canonicalize } from "~/content/canonicalize";
import { parseGeneratedText } from "~/content/generated-text";
import { type Inline, type TopBlock, validateDocument } from "~/content/schema";
import {
  type BoundaryChange,
  type PassageHooks,
  PassagePlugin,
  type PassageTransition,
  tagLastUndoBatch,
  withVersionReplacement,
} from "~/editor/passage-plugin";
import { copiedProvenance } from "~/generate/provenance";
import { type ChangeOrigin, newChangeId } from "~/storage/change-log";
import { describeStorageError } from "~/storage/describe";
import type { AnnotationRecord, StorageError } from "~/storage/types";
import type { DocumentSession } from "~/workspace/document-session";
import { createStore, type Store } from "~/workspace/store";
import {
  type AlternativeSource,
  type AnchorMap,
  type Beat,
  type BeatInput,
  type BeatPatch,
  type BeatsData,
  type BlockBranchScope,
  type BlockBranchVersion,
  type BranchesData,
  type BranchScope,
  type BranchVersion,
  beatsAnnotationId,
  blockRun,
  branchesAnnotationId,
  branchOfSegment,
  checkPassageOrder,
  cloneBlocksWithFreshIds,
  EMPTY_BEATS,
  EMPTY_BRANCHES,
  editedReading,
  hasOriginal,
  type InlineBranchScope,
  type InlineBranchVersion,
  inlineContext,
  inlineRun,
  inlinesText,
  isBeatPermutation,
  isTextTopBlock,
  makeVersionId,
  moveInlineScope,
  nextAlternativeLabel,
  normalizeInlines,
  PASSAGE_BEATS_KIND,
  PASSAGE_BRANCHES_KIND,
  PASSAGES_SCHEMA_VERSION,
  type PassageBranch,
  type PassageError,
  type PassageProblems,
  parseBeatsRecord,
  parseBranchesRecord,
  parseTextToBlocks,
  parseTextToInlines,
  planBeatReorder,
  pruneAnchorsOnOpen,
  resolveInlineSpan,
  serializeBeatsRecord,
  serializeBranchesRecord,
  sliceInlines,
  spliceInlines,
  topBlockText,
} from "./passages-model";

export type SelectionTarget =
  | {
      readonly kind: "blocks";
      readonly blockIds: readonly string[];
      readonly collapsed: boolean;
    }
  | {
      readonly kind: "inline";
      readonly blockId: string;
      readonly startOffset: number;
      readonly endOffset: number;
      readonly selectedText: string;
      readonly collapsed: false;
    };

export type RewriteTarget =
  | { readonly kind: "selection" }
  | { readonly kind: "blocks"; readonly blockIds: readonly string[] }
  | {
      readonly kind: "inline";
      readonly blockId: string;
      readonly startOffset: number;
      readonly endOffset: number;
    }
  | { readonly kind: "beat"; readonly beatId: string }
  | { readonly kind: "branch"; readonly branchId: string };

export interface OfferRewriteOptions {
  /** Who offers it and why, for the change log; a writer's command if absent. */
  readonly origin?: ChangeOrigin;
  /** Recheck a retained preview at the final synchronous apparatus mutation. */
  readonly valid?: () => boolean;
  /** Called exactly when the authorized alternative enters the pending save. */
  readonly onMutation?: (state: PassagesState) => void;
  /** Target prose to attach the rewrite alternative to. Defaults to current selection / caret block. */
  readonly target?: RewriteTarget;
  /** Generated rewrite text (parsed via `parseGeneratedText` for emphasis/links/paragraphs). */
  readonly text: string;
  /** Put it in as AI text, made by the request recorded under this ID. */
  readonly segment?: string;
  /** Human-readable label for the alternative (defaults to `"AI rewrite"` or `"AI rewrite · <model>"`). */
  readonly label?: string;
  /** Optional model identifier stored as apparatus provenance on the alternative. */
  readonly model?: string;
  /** Optional instruction/prompt summary that produced the rewrite. */
  readonly prompt?: string;
  /** The stored request that produced the rewrite. */
  readonly request?: string;
  /** Whether to immediately switch the live prose to the rewrite (default: `false`). */
  readonly activate?: boolean;
}

export interface OfferRewriteResult {
  readonly branchId: string;
  readonly versionId: string;
  readonly originalVersionId: string;
  readonly activeVersionId: string;
  readonly createdBranch: boolean;
}

export interface CreateBranchOptions {
  /** Who offers it and why, for the change log; a writer's command if absent. */
  readonly origin?: ChangeOrigin;
  /** Recheck a retained preview at the final synchronous apparatus mutation. */
  readonly valid?: () => boolean;
  /** Called exactly when the authorized alternative enters the pending save. */
  readonly onMutation?: (state: PassagesState) => void;
  readonly label?: string;
  readonly text?: string;
  readonly blocks?: readonly TopBlock[];
  readonly inlines?: readonly Inline[];
  readonly source?: AlternativeSource;
  readonly beatId?: string;
  /** Whether to switch the live document to the new alternative immediately (default: `true`). */
  readonly activate?: boolean;
}

/**
 * An alternative being written, before there is one: what it starts from.
 * Nothing is stored and the prose is untouched until `saveDraft`.
 */
export interface AlternativeDraft {
  readonly target: Exclude<RewriteTarget, { kind: "selection" }>;
  readonly version: BranchVersion;
  /** The words branched, when they are part of a paragraph. */
  readonly quote?: string;
}

export interface AddAlternativeOptions {
  /** Who offers it and why, for the change log; a writer's command if absent. */
  readonly origin?: ChangeOrigin;
  /** Recheck a retained preview at the final synchronous apparatus mutation. */
  readonly valid?: () => boolean;
  /** Called exactly when the authorized alternative enters the pending save. */
  readonly onMutation?: (state: PassagesState) => void;
  readonly label?: string;
  readonly text?: string;
  readonly blocks?: readonly TopBlock[];
  readonly inlines?: readonly Inline[];
  readonly source?: AlternativeSource;
  /** Whether to switch the live document to the new alternative immediately (default: `false`). */
  readonly activate?: boolean;
}

export interface UpdateAlternativeInput {
  readonly label?: string;
  readonly blocks?: readonly TopBlock[];
  readonly inlines?: readonly Inline[];
  readonly text?: string;
}

export interface PassagesState {
  readonly status: "loading" | "ready" | "error";
  readonly error: string | null;
  /** Non-null when an existing stored annotation was malformed (document remains editable). */
  readonly unreadable: {
    readonly beats?: string;
    readonly branches?: string;
  } | null;
  readonly beats: readonly Beat[];
  readonly anchors: AnchorMap;
  readonly branches: readonly PassageBranch[];
  readonly problems: PassageProblems;
  /** Live top-level blocks in document order, for rendering beat prose previews. */
  readonly liveBlocks: readonly TopBlock[];
  /** Current selection in the editor, or null when empty. */
  readonly selection: SelectionTarget | null;
  /** Bumped on every editor content or passage state change. */
  readonly revision: number;
}

/**
 * One regeneration of an AI segment: the text on the page becomes one version
 * and the new text another, in the same place. Every method answers with the
 * records to save together with the document's change.
 */
export interface Regeneration {
  /** Call once the new segment has taken the old one's place. */
  begin(segmentId: string, source: AlternativeSource): AnnotationRecord[];
  /** The editor is as it was before, and no result is kept. */
  withdraw(): AnnotationRecord[];
  /**
   * The writer deleted the new text and the old one was put back, as the
   * editor's last undo step. Undoing that step brings the result back.
   */
  putBack(): AnnotationRecord[];
}

export interface PassagesController {
  readonly session: DocumentSession;
  readonly state: Store<PassagesState>;
  /** Resolves once initial annotations have loaded (and anchors reconciled). */
  ready(): Promise<void>;
  /** Flushes any pending passage annotation writes. */
  flush(): Promise<void>;
  /** Discards malformed passage sidecar record(s) so fresh beats/branches can be created. */
  discardUnreadable(): ResultAsync<void, PassageError>;

  // Beat outline commands
  /** At `index` among the beats, or last without one. */
  createBeat(
    input: BeatInput,
    anchorBlockIds?: readonly string[],
    index?: number,
  ): ResultAsync<Beat, PassageError>;
  updateBeat(beatId: string, patch: BeatPatch): ResultAsync<Beat, PassageError>;
  deleteBeat(beatId: string): ResultAsync<void, PassageError>;
  /** Undoes `deleteBeat`: the same beat at `index`, anchored to those of
   * `blockIds` that nothing else has claimed since. The prose never moves. */
  restoreBeat(
    beat: Beat,
    index: number,
    blockIds: readonly string[],
  ): ResultAsync<void, PassageError>;
  anchorBlocks(
    blockIds: readonly string[],
    beatId: string | null,
    origin?: ChangeOrigin,
  ): ResultAsync<void, PassageError>;
  anchorSelection(beatId: string | null): ResultAsync<void, PassageError>;
  reorderBeats(newOrder: readonly string[]): ResultAsync<void, PassageError>;
  moveBeat(
    beatId: string,
    direction: "up" | "down",
  ): ResultAsync<void, PassageError>;
  repairOrder(): ResultAsync<void, PassageError>;

  // Branching / alternatives commands
  branchSelection(
    options?: CreateBranchOptions,
  ): ResultAsync<OfferRewriteResult, PassageError>;
  branchBlocks(
    blockIds: readonly string[],
    options?: CreateBranchOptions,
  ): ResultAsync<OfferRewriteResult, PassageError>;
  branchInline(
    blockId: string,
    startOffset: number,
    endOffset: number,
    options?: CreateBranchOptions,
  ): ResultAsync<OfferRewriteResult, PassageError>;
  branchBeat(
    beatId: string,
    options?: CreateBranchOptions,
  ): ResultAsync<OfferRewriteResult, PassageError>;
  /** What an alternative to `target` would start as. Writes nothing. */
  draftAlternative(
    target: RewriteTarget,
  ): ResultAsync<AlternativeDraft, PassageError>;
  /** Makes a draft the alternative. A new branch puts it in the text. */
  saveDraft(
    draft: AlternativeDraft,
    input: UpdateAlternativeInput,
  ): ResultAsync<OfferRewriteResult, PassageError>;
  addAlternative(
    branchId: string,
    options?: AddAlternativeOptions,
  ): ResultAsync<OfferRewriteResult, PassageError>;
  updateAlternative(
    branchId: string,
    versionId: string,
    input: UpdateAlternativeInput,
  ): ResultAsync<void, PassageError>;
  switchAlternative(
    branchId: string,
    versionId: string,
  ): ResultAsync<void, PassageError>;
  restoreOriginal(branchId: string): ResultAsync<void, PassageError>;
  deleteAlternative(
    branchId: string,
    versionId: string,
  ): ResultAsync<void, PassageError>;
  /**
   * Undoes `deleteAlternative`: the same version at `index`, not switched to.
   * Where deleting it left one version, and so no choice, the choice returns.
   */
  restoreAlternative(
    branchId: string,
    version: BranchVersion,
    index: number,
  ): ResultAsync<void, PassageError>;
  removeBranch(branchId: string): ResultAsync<void, PassageError>;
  offerRewrite(
    options: OfferRewriteOptions,
  ): ResultAsync<OfferRewriteResult, PassageError>;
  /**
   * Gets ready to regenerate AI segment `segmentId`, whose text `source`
   * wrote. Call after `ready`, and `begin` in the same tick. An error means
   * the text there couldn't be kept, so nothing may replace it.
   */
  regeneration(
    segmentId: string,
    source: AlternativeSource,
  ): Result<Regeneration, PassageError>;
  focusBlock(blockId: string): void;
}

const controllers = new WeakMap<DocumentSession, PassagesController>();

/** Returns the shared passages controller for `session`, creating it on first use. */
export function getPassagesController(
  session: DocumentSession,
): PassagesController {
  let existing = controllers.get(session);
  if (!existing) {
    existing = createPassagesController(session);
    controllers.set(session, existing);
  }
  return existing;
}

/**
 * Offers a generated rewrite as an independently editable alternative for the
 * targeted selection, blocks, inline span, beat, or existing branch.
 *
 * By default (`activate: false`) the writer's active prose stays untouched and
 * the rewrite is added as a switchable alternative while preserving the
 * original. Pass `activate: true` to switch immediately (undoable in one step).
 */
export function offerRewriteAlternative(
  session: DocumentSession,
  options: OfferRewriteOptions,
): ResultAsync<OfferRewriteResult, PassageError> {
  return getPassagesController(session).offerRewrite(options);
}

// ------------------------------------------------------------------ Helpers

/** A command of the writer's, for the change log. */
const command = (label: string): ChangeOrigin => ({ who: "writer", label });
const makeBlockId = () => nanoid(10);
export const makeBeatId = () => `beat_${nanoid(10)}`;
const makeBranchId = () => `branch_${nanoid(10)}`;

const fail = (error: PassageError): ResultAsync<never, PassageError> =>
  errAsync(error);
const done = (): ResultAsync<void, PassageError> =>
  okAsync<void, PassageError>(undefined);

function readLiveBlocks(session: DocumentSession): TopBlock[] {
  const canonical = canonicalize(session.editor.children);
  const validated = validateDocument(canonical);
  if (validated.isOk()) return validated.value;
  // Fall back to filtering structurally valid top-level elements so the UI
  // still renders even while a document is temporarily invalid.
  const fallback: TopBlock[] = [];
  for (const node of session.editor.children) {
    const one = validateDocument(canonicalize([node]));
    if (one.isOk() && one.value[0]) fallback.push(one.value[0]);
  }
  return fallback;
}

function liveTopBlockIds(session: DocumentSession): string[] {
  const ids: string[] = [];
  for (const node of session.editor.children) {
    if (ElementApi.isElement(node) && typeof node.id === "string") {
      ids.push(node.id);
    }
  }
  return ids;
}

function findTopBlockIndex(session: DocumentSession, blockId: string): number {
  return session.editor.children.findIndex(
    (node) => ElementApi.isElement(node) && node.id === blockId,
  );
}

function pointOffsetInTopBlock(
  session: DocumentSession,
  point: Point,
): {
  readonly blockId: string;
  readonly topIndex: number;
  readonly offset: number;
} | null {
  const topIndex = point.path[0];
  if (topIndex === undefined) return null;
  const node = session.editor.children[topIndex];
  if (!node || !ElementApi.isElement(node) || typeof node.id !== "string") {
    return null;
  }
  const start = session.editor.api.start([topIndex]);
  if (!start) return null;
  const offset = session.editor.api.string({
    anchor: start,
    focus: point,
  }).length;
  return { blockId: node.id, topIndex, offset };
}

function readSelectionTarget(session: DocumentSession): SelectionTarget | null {
  const { selection } = session.editor;
  if (!selection) return null;
  const [startPoint, endPoint] = RangeApi.edges(selection);
  const start = pointOffsetInTopBlock(session, startPoint);
  const end = pointOffsetInTopBlock(session, endPoint);
  if (!start || !end) return null;

  const collapsed = RangeApi.isCollapsed(selection);
  if (start.topIndex !== end.topIndex) {
    const ids: string[] = [];
    for (let i = start.topIndex; i <= end.topIndex; i++) {
      const node = session.editor.children[i];
      if (ElementApi.isElement(node) && typeof node.id === "string") {
        ids.push(node.id);
      }
    }
    return ids.length > 0
      ? { kind: "blocks", blockIds: ids, collapsed: false }
      : null;
  }

  if (collapsed) {
    return { kind: "blocks", blockIds: [start.blockId], collapsed: true };
  }

  const live = readLiveBlocks(session).find((b) => b.id === start.blockId);
  if (!live || !isTextTopBlock(live)) {
    return { kind: "blocks", blockIds: [start.blockId], collapsed: false };
  }

  const fullText = inlinesText(live.children);
  if (start.offset > 0 || end.offset < fullText.length) {
    const selectedText = fullText.slice(start.offset, end.offset);
    if (selectedText.trim() !== "") {
      return {
        kind: "inline",
        blockId: start.blockId,
        startOffset: start.offset,
        endOffset: end.offset,
        selectedText,
        collapsed: false,
      };
    }
  }
  return { kind: "blocks", blockIds: [start.blockId], collapsed: false };
}

/** One more than the highest "Version n", or than how many there are. */
function nextVersionLabel(versions: readonly { readonly label: string }[]) {
  const highest = versions.map(({ label }) =>
    Number(/^Version (\d+)$/.exec(label)?.[1] ?? 0),
  );
  return `Version ${Math.max(versions.length, ...highest) + 1}`;
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, i) => item === b[i]);
}

function isBranchScope(value: unknown): value is BranchScope {
  if (typeof value !== "object" || value === null) return false;
  const record = value as { kind?: unknown };
  return record.kind === "blocks" || record.kind === "inline";
}

const isGenerating = (block: TopBlock) =>
  block.type === "ai_segment" && block.status === "generating";
const separated: PassageError = {
  kind: "anchor_not_found",
  reason:
    "Select consecutive paragraphs. The branched blocks are missing, separated or out of order.",
};
const spanMissing: PassageError = {
  kind: "anchor_not_found",
  reason:
    "Could not identify the original selection in its paragraph. No text was replaced.",
};

/** When the two sides of a merge both belong to the branch, they
 * become one block. If only the left belongs, the missing right ID fences
 * off the merged paragraph until the writer undoes that outside join.
 * A switch must never consume the neighbour's text. */
function moveBlockBoundary(
  ids: readonly string[],
  change: BoundaryChange,
): readonly string[] {
  if (change.kind === "remove_empty") {
    // A missing sole block remains a fence: replacing it must refuse rather
    // than consume a neighbour. Undo restores the batch's exact prior scope.
    return ids.length > 1 && ids.includes(change.blockId)
      ? ids.filter((id) => id !== change.blockId)
      : ids;
  }
  if (change.kind === "lift")
    // Its emptied container goes next, as any blank does.
    return ids.flatMap((id) =>
      id === change.container ? [change.blockId, id] : [id],
    );
  const { whole, left, right } = change;
  const index = ids.indexOf(change.kind === "split" ? whole.id : left.id);
  if (index === -1) return ids;
  const next = [...ids];
  if (change.kind === "split") {
    if (next[index + 1] === right.id) next.splice(index, 2, left.id);
    else next.splice(index, 1, left.id, right.id);
  } else if (next[index + 1] === right.id) {
    next.splice(index, 2, whole.id);
  } else if (right.text.length > 0) {
    next.splice(index, 1, whole.id, right.id);
  }
  return next;
}

/** `scope` with `next` where it covers all of `previous`, a run of blocks. */
function replaceRun(
  scope: BlockBranchScope,
  previous: readonly string[],
  next: readonly string[],
): BlockBranchScope {
  const { blockIds } = scope;
  const at = blockIds.indexOf(previous[0] ?? "");
  if (at === -1 || !previous.every((id, i) => blockIds[at + i] === id))
    return scope;
  return {
    ...scope,
    blockIds: [
      ...blockIds.slice(0, at),
      ...next,
      ...blockIds.slice(at + previous.length),
    ],
  };
}

/** Move the range only if every selected character remains in one
 * paragraph. A split through a word must not retarget it to a fragment. */
function moveInlineBoundary(
  scope: InlineBranchScope,
  text: string,
  change: BoundaryChange,
): InlineBranchScope {
  if (change.kind === "remove_empty" || change.kind === "lift") return scope;
  const { whole, left, right } = change;
  const source =
    change.kind === "split" ? whole : scope.blockId === left.id ? left : right;
  if (
    source.id !== scope.blockId ||
    !resolveInlineSpan(source.text, text, scope)
  )
    return scope;
  const cut = left.text.length;
  const dest =
    change.kind === "merge" ? whole : scope.startOffset >= cut ? right : left;
  const shift =
    change.kind === "merge"
      ? source === right
        ? cut
        : 0
      : dest === right
        ? -cut
        : 0;
  const startOffset = scope.startOffset + shift;
  const endOffset = scope.endOffset + shift;
  if (dest.text.slice(startOffset, endOffset) !== text) return scope;
  return {
    ...scope,
    blockId: dest.id,
    startOffset,
    endOffset,
    ...inlineContext(dest.text, startOffset, endOffset),
  };
}

const stillGenerating: PassageError = {
  kind: "generating",
  reason: "Text is still being generated here. Stop it first.",
};

const mixedBeats: PassageError = {
  kind: "invalid_order",
  reason:
    "This selection spans different beat assignments. Keep the same paragraph count or branch one beat at a time.",
};

/** `branch` without a version, or null when that leaves nothing to choose. */
function withoutVersion(
  branch: PassageBranch,
  versionId: string,
): PassageBranch | null {
  const keep = <T extends PassageBranch["versions"][number]>(
    versions: readonly T[],
  ) => versions.filter((v) => v.id !== versionId);
  const next: PassageBranch =
    branch.kind === "blocks"
      ? { ...branch, versions: keep(branch.versions) }
      : { ...branch, versions: keep(branch.versions) };
  const first = next.versions[0];
  if (!first || (!hasOriginal(branch) && next.versions.length === 1))
    return null;
  return branch.originalVersionId === versionId
    ? { ...next, originalVersionId: first.id }
    : next;
}

// ------------------------------------------------------------------ Controller

function createPassagesController(
  session: DocumentSession,
): PassagesController {
  let beatsData: BeatsData = EMPTY_BEATS;
  let branchesData: BranchesData = EMPTY_BRANCHES;
  let hasBeatsRecord = false;
  let hasBranchesRecord = false;
  let unreadableBeats: string | undefined;
  let unreadableBranches: string | undefined;
  let loadStatus: "loading" | "ready" | "error" = "loading";
  let loadError: string | null = null;
  let storageError: StorageError | null = null;
  let disposed = false;
  // Keep semantic transitions in order, rather than guessing from the final
  // paragraph IDs. Undo, paste and a split at zero can all reuse an ID.
  const deferred: Array<() => void> = [];
  const afterLoad = (action: () => void) => {
    if (disposed) return;
    if (loadStatus !== "ready") deferred.push(action);
    else action();
  };
  let revision = 0;
  let pendingDirtyBeats = false;
  let pendingDirtyBranches = false;
  let flushScheduled = false;
  let pendingPersist: Promise<void> = Promise.resolve();
  let lastSelection: SelectionTarget | null = readSelectionTarget(session);
  let lastLiveIdsKey = liveTopBlockIds(session).join("\0");

  // A text operation proves where the changed reading is. Until the
  // batch ends this holds its expected text, including the empty string.
  const tracked = new Map<string, string>();
  let readingsDirty = false;
  let lastReadTree: unknown;
  const refreshReadings = () => {
    if (
      !hasBranchesRecord ||
      loadStatus !== "ready" ||
      disposed ||
      unreadableBranches !== undefined ||
      session.readOnly ||
      lastReadTree === session.editor.children
    )
      return;
    lastReadTree = session.editor.children;
    const live = readLiveBlocks(session);
    const now = session.now();
    const branches = branchesData.branches.map((branch): PassageBranch => {
      if (branch.kind === "blocks") {
        const current = branch.versions.find(
          (v) => v.id === branch.activeVersionId,
        );
        const run = blockRun(live, branch.scope.blockIds);
        if (
          !current ||
          !run ||
          // Read once it has ended: until then the page itself holds it.
          run.blocks.some(isGenerating) ||
          JSON.stringify(current.blocks) === JSON.stringify(run.blocks)
        )
          return branch;
        readingsDirty = true;
        return {
          ...branch,
          ...editedReading(
            branch.versions,
            current,
            {
              ...current,
              blocks: run.blocks,
              assignments: liveAssignments(branch.scope.blockIds),
            },
            now,
          ),
          updatedAt: now,
        };
      }
      const current = branch.versions.find(
        (v) => v.id === branch.activeVersionId,
      );
      const run = inlineRun(live, branch, tracked.get(branch.id));
      if (
        !current ||
        !run ||
        JSON.stringify(current.inlines) === JSON.stringify(run.inlines)
      )
        return branch;
      readingsDirty = true;
      return {
        ...branch,
        ...editedReading(
          branch.versions,
          current,
          { ...current, inlines: run.inlines },
          now,
        ),
        updatedAt: now,
      };
    });
    tracked.clear();
    if (readingsDirty) branchesData = { ...branchesData, branches };
  };
  const stopReadings = session.onSaving(() => {
    refreshReadings();
    if (!readingsDirty) return null;
    readingsDirty = false;
    return serializeBranchesRecord(
      session.documentId,
      branchesData,
      session.now(),
    );
  });
  const stopAnchors = session.onSaving(() => {
    if (!pendingDirtyBeats || unreadableBeats !== undefined) return null;
    pendingDirtyBeats = false;
    return serializeBeatsRecord(session.documentId, beatsData, session.now());
  });

  function trackEdit(
    blockId: string,
    old: string,
    offset: number,
    removed: number,
    inserted: string,
    except?: string,
  ) {
    const next = old.slice(0, offset) + inserted + old.slice(offset + removed);
    const branches = branchesData.branches.map((branch): PassageBranch => {
      if (
        branch.kind !== "inline" ||
        branch.scope.blockId !== blockId ||
        branch.id === except
      )
        return branch;
      const current = branch.versions.find(
        (v) => v.id === branch.activeVersionId,
      );
      if (
        !current ||
        !resolveInlineSpan(
          old,
          tracked.get(branch.id) ?? inlinesText(current.inlines),
          branch.scope,
        )
      )
        return branch;
      let scope: InlineBranchScope;
      // Replacing a neighbouring reading is not typing at this one's edge.
      if (
        except &&
        (offset + removed <= branch.scope.startOffset ||
          offset >= branch.scope.endOffset)
      ) {
        const delta =
          offset + removed <= branch.scope.startOffset
            ? inserted.length - removed
            : 0;
        const startOffset = branch.scope.startOffset + delta;
        const endOffset = branch.scope.endOffset + delta;
        scope = {
          ...branch.scope,
          startOffset,
          endOffset,
          ...inlineContext(next, startOffset, endOffset),
        };
      } else {
        scope = moveInlineScope(branch.scope, offset, removed, inserted, next);
      }
      tracked.set(branch.id, next.slice(scope.startOffset, scope.endOffset));
      readingsDirty = true;
      return { ...branch, scope };
    });
    branchesData = { ...branchesData, branches };
  }

  const computeState = (): PassagesState => {
    const liveBlocks = readLiveBlocks(session);
    const ids = liveBlocks.map((b) => b.id);
    const unreadable =
      unreadableBeats !== undefined || unreadableBranches !== undefined
        ? {
            ...(unreadableBeats !== undefined
              ? { beats: unreadableBeats }
              : {}),
            ...(unreadableBranches !== undefined
              ? { branches: unreadableBranches }
              : {}),
          }
        : null;
    return {
      status: loadStatus,
      error: loadError,
      unreadable,
      beats: beatsData.beats,
      anchors: beatsData.anchors,
      branches: branchesData.branches,
      problems: checkPassageOrder(ids, beatsData.beats, beatsData.anchors),
      liveBlocks,
      selection: readSelectionTarget(session) ?? lastSelection,
      revision,
    };
  };

  const store = createStore<PassagesState>(computeState());

  const emit = () => {
    revision++;
    store.set(computeState());
  };

  /** `origin` is a command's; what follows the writer's typing has none. */
  const persist = async (
    flags: {
      readonly beats?: boolean;
      readonly branches?: boolean;
    },
    origin?: ChangeOrigin,
  ): Promise<Result<void, PassageError>> => {
    if (session.readOnly || disposed) return err({ kind: "read_only" });
    const annotations: AnnotationRecord[] = [];
    const now = session.now();
    if (flags.beats) {
      hasBeatsRecord = true;
      annotations.push(
        serializeBeatsRecord(session.documentId, beatsData, now),
      );
    }
    if (flags.branches) {
      hasBranchesRecord = true;
      annotations.push(
        serializeBranchesRecord(session.documentId, branchesData, now),
      );
    }
    if (annotations.length === 0) return ok(undefined);
    const saveStatus = await session.saveWith({ annotations }, origin);
    if (copies.size > 0) await linkCopies(origin);
    if (saveStatus.kind === "failed") {
      return err({
        kind: "storage",
        message: describeStorageError(saveStatus.error),
      });
    }
    if (saveStatus.kind === "invalid") {
      return err({
        kind: "storage",
        message: saveStatus.error.reason,
      });
    }
    return ok(undefined);
  };

  /** Copies of AI text whose request isn't stored under their ID yet. */
  const copies = new Map<string, string>();
  const copyBlocks = (blocks: readonly TopBlock[]) =>
    cloneBlocksWithFreshIds(blocks, makeBlockId, (old) => {
      const id = makeBlockId();
      copies.set(id, old);
      return id;
    });
  /** A copy of AI text was written by the same request as the text itself. */
  const linkCopies = async (origin?: ChangeOrigin) => {
    const pending = [...copies];
    copies.clear();
    const annotations: AnnotationRecord[] = [];
    for (const [id, old] of pending) {
      const found = await session.connection.run((storage) =>
        storage.annotations.load(old),
      );
      // Text with no record has no request to link.
      const copy = found.isOk()
        ? copiedProvenance(found.value, id, session.now())
        : null;
      if (copy) annotations.push(copy);
      else if (found.isErr() && found.error.kind !== "not_found")
        copies.set(id, old);
    }
    if (annotations.length > 0) await session.saveWith({ annotations }, origin);
  };

  const generatingIn = (branch: PassageBranch) =>
    branch.kind === "blocks" &&
    session.editor.children.some(
      (node) =>
        node.type === "ai_segment" &&
        node.status === "generating" &&
        branch.scope.blockIds.includes(String(node.id)),
    );

  const scheduleAutoPersist = (flags: {
    readonly beats?: boolean;
    readonly branches?: boolean;
  }) => {
    if (session.readOnly || disposed) return;
    if (flags.beats && unreadableBeats === undefined) pendingDirtyBeats = true;
    if (flags.branches && unreadableBranches === undefined) {
      pendingDirtyBranches = true;
    }
    if (flushScheduled) return;
    flushScheduled = true;
    const job = Promise.resolve().then(async () => {
      flushScheduled = false;
      if (disposed) return;
      const writeBeats = pendingDirtyBeats;
      const writeBranches = pendingDirtyBranches;
      pendingDirtyBeats = false;
      pendingDirtyBranches = false;
      if (writeBeats || writeBranches) {
        await persist({ beats: writeBeats, branches: writeBranches });
      }
    });
    pendingPersist = pendingPersist.then(() => job);
  };

  const ensureAnchorsInitialized = () => {
    if (hasBeatsRecord) return;
    const next: Record<string, string | null> = {};
    for (const id of liveTopBlockIds(session)) {
      next[id] = null;
    }
    beatsData = { ...beatsData, anchors: next };
    hasBeatsRecord = true;
  };

  // These changes arrive synchronously during apply, including when
  // history runs the inverse operations. Collect the updated scopes with
  // the next document save after Slate has finished normalising the tree.
  const transformBranches = (
    move: (branch: PassageBranch) => PassageBranch,
  ) => {
    if (!hasBranchesRecord || unreadableBranches !== undefined) return;
    const branches = branchesData.branches.map(move);
    if (branches.some((b, i) => b !== branchesData.branches[i])) {
      branchesData = { ...branchesData, branches };
      readingsDirty = true;
    }
  };

  const liveAssignments = (ids: readonly string[]) =>
    ids.map((id) => beatsData.anchors[id] ?? null);

  // A new draft has no established paragraph identity. Pair it by
  // position, or inherit a single common assignment if lengths differ.
  const mapDraft = (anchors: readonly (string | null)[], count: number) => {
    if (count === anchors.length) return anchors;
    const first = anchors[0] ?? null;
    if (anchors.some((a) => a !== first)) return null;
    return Array.from({ length: count }, () => first);
  };

  // Saved readings own their assignments. Older files kept these on
  // paragraph IDs alone. Never resurrect a beat the writer deleted.
  const savedAssignments = (
    version: BlockBranchVersion,
    live: readonly (string | null)[],
  ) => {
    const ids = version.blocks.map((b) => b.id);
    const saved =
      version.assignments ??
      (ids.every((id) => Object.hasOwn(beatsData.anchors, id))
        ? liveAssignments(ids)
        : mapDraft(live, ids.length));
    return saved;
  };

  // Two revisions can share paragraph IDs but have different beat
  // assignments. Replay the mapping along with the prose on undo/redo.
  const restoreAssignments = (
    ids: readonly string[],
    assignments: readonly (string | null)[],
  ) => {
    if (!hasBeatsRecord || unreadableBeats !== undefined) return false;
    const valid = new Set(beatsData.beats.map((beat) => beat.id));
    const anchors = { ...beatsData.anchors };
    let changed = false;
    for (const [index, id] of ids.entries()) {
      const saved = assignments[index];
      const next = saved != null && valid.has(saved) ? saved : null;
      if (anchors[id] === next) continue;
      anchors[id] = next;
      changed = true;
    }
    if (changed) beatsData = { ...beatsData, anchors };
    return changed;
  };

  // History stores scope ownership, not a guessed inverse split. Snapshots
  // live only on the editor's bounded undo batches; stored formats stay intact.
  type ScopeSnapshot = readonly {
    id: string;
    scope: BranchScope;
    text?: string;
  }[];
  const scopeSnapshots = new WeakMap<object, ScopeSnapshot>();

  // A regeneration that came to nothing leaves no undo step, but steps taken
  // while it ran saved scopes that name its segment. That segment never
  // returns, so its ID stands for the one that took its place again.
  const withdrawn = new Map<string, string>();
  const replayable = <T extends BranchScope>(scope: T): T =>
    scope.kind === "blocks" && scope.blockIds.some((id) => withdrawn.has(id))
      ? {
          ...scope,
          blockIds: scope.blockIds.map((id) => withdrawn.get(id) ?? id),
        }
      : scope;

  // A version deleted while it was on the page went by a switch, which is an
  // undo step. Undoing it shows that text again, so its choice comes back too.
  const discarded = new Map<string, PassageBranch>();
  /** Branches that deleting a version closed, as they were with it. */
  const closed = new Map<string, PassageBranch>();
  const bringBackDiscarded = (branchId: string, versionId: string) => {
    const before = discarded.get(`${branchId}/${versionId}`);
    if (!before) return;
    const branch = branchesData.branches.find((b) => b.id === branchId);
    let branches: readonly PassageBranch[];
    if (!branch) branches = [...branchesData.branches, before];
    else if (branch.versions.some((v) => v.id === versionId)) return;
    else if (branch.kind === "blocks" && before.kind === "blocks")
      branches = branchesData.branches.map((b) =>
        b === branch
          ? {
              ...branch,
              versions: [
                ...branch.versions,
                ...before.versions.filter((v) => v.id === versionId),
              ],
            }
          : b,
      );
    else if (branch.kind === "inline" && before.kind === "inline")
      branches = branchesData.branches.map((b) =>
        b === branch
          ? {
              ...branch,
              versions: [
                ...branch.versions,
                ...before.versions.filter((v) => v.id === versionId),
              ],
            }
          : b,
      );
    else return;
    branchesData = { ...branchesData, branches };
  };

  // Register PassagePlugin hooks on this session's editor.
  const passageOptions: { hooks: PassageHooks } = {
    hooks: {
      captureScopes: (snapshot) => {
        scopeSnapshots.set(
          snapshot,
          branchesData.branches.map((branch) => {
            if (branch.kind === "blocks")
              return { id: branch.id, scope: branch.scope };
            const current = branch.versions.find(
              (v) => v.id === branch.activeVersionId,
            );
            return {
              id: branch.id,
              scope: branch.scope,
              text:
                tracked.get(branch.id) ??
                (current ? inlinesText(current.inlines) : ""),
            };
          }),
        );
      },
      restoreScopes: (snapshot) => {
        const saved = scopeSnapshots.get(snapshot);
        if (!saved) return;
        transformBranches((branch) => {
          const entry = saved.find((item) => item.id === branch.id);
          if (!entry) return branch;
          if (branch.kind === "blocks" && entry.scope.kind === "blocks")
            return { ...branch, scope: replayable(entry.scope) };
          if (branch.kind === "inline" && entry.scope.kind === "inline") {
            if (entry.text !== undefined) tracked.set(branch.id, entry.text);
            return { ...branch, scope: entry.scope };
          }
          return branch;
        });
      },
      hasAnchors: () => hasBeatsRecord && unreadableBeats === undefined,
      inheritAnchor: (blockId, sourceId) => {
        if (!hasBeatsRecord || unreadableBeats !== undefined) return;
        if (blockId in beatsData.anchors) return;
        const beatId = sourceId === null ? null : beatsData.anchors[sourceId];
        if (beatId === undefined) return;
        beatsData = {
          ...beatsData,
          anchors: { ...beatsData.anchors, [blockId]: beatId },
        };
        emit();
        scheduleAutoPersist({ beats: true });
      },
      onBoundary: (change) =>
        transformBranches((branch) => {
          if (branch.kind === "blocks") {
            const blockIds = moveBlockBoundary(branch.scope.blockIds, change);
            return blockIds === branch.scope.blockIds
              ? branch
              : { ...branch, scope: { ...branch.scope, blockIds } };
          }
          const current = branch.versions.find(
            (v) => v.id === branch.activeVersionId,
          );
          if (!current) return branch;
          const scope = moveInlineBoundary(
            branch.scope,
            tracked.get(branch.id) ?? inlinesText(current.inlines),
            change,
          );
          return scope === branch.scope ? branch : { ...branch, scope };
        }),
      // At offset zero the editor returns the original ID to the lower
      // paragraph. Undo restores it to the joined paragraph via set_node.
      onRename: (previous, next) =>
        transformBranches((branch) => {
          if (branch.kind === "blocks") {
            const ids = branch.scope.blockIds;
            if (!ids.includes(previous) || ids.includes(next)) return branch;
            return {
              ...branch,
              scope: {
                ...branch.scope,
                blockIds: ids.map((id) => (id === previous ? next : id)),
              },
            };
          }
          return branch.scope.blockId === previous
            ? { ...branch, scope: { ...branch.scope, blockId: next } }
            : branch;
        }),
      onTransition: (direction, transition: PassageTransition) => {
        if (transition.kind === "reorder") {
          if (unreadableBeats !== undefined) return;
          const targetOrder =
            direction === "undo" ? transition.before : transition.after;
          if (!isBeatPermutation(beatsData.beats, targetOrder)) {
            emit();
            return;
          }
          const byId = new Map(beatsData.beats.map((b) => [b.id, b]));
          const reordered = targetOrder
            .map((id) => byId.get(id))
            .filter((b): b is Beat => b !== undefined);
          beatsData = { ...beatsData, beats: reordered };
          emit();
          scheduleAutoPersist({ beats: true });
          return;
        }

        if (transition.kind === "result") {
          transition.replay(direction);
          return;
        }

        if (transition.kind === "branch_switch") {
          if (unreadableBranches !== undefined) return;
          bringBackDiscarded(
            transition.branchId,
            direction === "undo"
              ? transition.beforeVersionId
              : transition.afterVersionId,
          );
          const targetVersionId =
            direction === "undo"
              ? transition.beforeVersionId
              : transition.afterVersionId;
          const savedScope =
            direction === "undo"
              ? transition.beforeScope
              : transition.afterScope;
          if (!isBranchScope(savedScope)) return;
          const targetScope = replayable(savedScope);
          const label =
            direction === "undo"
              ? transition.beforeLabel
              : transition.afterLabel;
          const rename = <T extends BlockBranchVersion | InlineBranchVersion>(
            v: T,
          ) =>
            label !== undefined && v.id === targetVersionId
              ? { ...v, label }
              : v;
          let updated = false;
          const nextBranches = branchesData.branches.map((branch) => {
            if (branch.id !== transition.branchId) {
              const adjacent = transition.neighbours?.find(
                (n) => n.id === branch.id,
              );
              if (!adjacent) return branch;
              const scope =
                direction === "undo" ? adjacent.before : adjacent.after;
              if (!isBranchScope(scope)) return branch;
              // Theirs moves even if the switched branch was closed since.
              if (branch.kind === "blocks" && scope.kind === "blocks") {
                updated = true;
                return { ...branch, scope: replayable(scope) };
              }
              if (branch.kind === "inline" && scope.kind === "inline") {
                updated = true;
                return { ...branch, scope };
              }
              return branch;
            }
            if (!branch.versions.some((v) => v.id === targetVersionId)) {
              return branch;
            }
            if (branch.kind === "blocks" && targetScope.kind === "blocks") {
              const assignments =
                direction === "undo"
                  ? transition.beforeAssignments
                  : transition.afterAssignments;
              if (
                assignments &&
                restoreAssignments(targetScope.blockIds, assignments)
              )
                scheduleAutoPersist({ beats: true });
              updated = true;
              return {
                ...branch,
                scope: targetScope,
                activeVersionId: targetVersionId,
                versions: branch.versions.map(rename),
                updatedAt: session.now(),
              };
            }
            if (branch.kind === "inline" && targetScope.kind === "inline") {
              const block =
                session.editor.children[
                  findTopBlockIndex(session, targetScope.blockId)
                ];
              if (block)
                tracked.set(
                  branch.id,
                  NodeApi.string(block).slice(
                    targetScope.startOffset,
                    targetScope.endOffset,
                  ),
                );
              updated = true;
              return {
                ...branch,
                scope: targetScope,
                activeVersionId: targetVersionId,
                versions: branch.versions.map(rename),
                updatedAt: session.now(),
              };
            }
            return branch;
          });
          if (updated) {
            branchesData = { ...branchesData, branches: nextBranches };
            lastReadTree = undefined;
            refreshReadings();
            emit();
            scheduleAutoPersist({ branches: true });
          }
        }
      },
      hasInlineReadings: () =>
        hasBranchesRecord &&
        branchesData.branches.some((b) => b.kind === "inline"),
      onTextEdit: trackEdit,
      onEditorChange: () => {
        refreshReadings();
        const currentSel = readSelectionTarget(session);
        if (currentSel !== null) lastSelection = currentSel;
        const currentKey = liveTopBlockIds(session).join("\0");
        const idsChanged = currentKey !== lastLiveIdsKey;
        lastLiveIdsKey = currentKey;
        // Re-emit on selection or content changes so beat previews and actions stay current.
        if (
          idsChanged ||
          hasBeatsRecord ||
          hasBranchesRecord ||
          currentSel !== null
        ) {
          emit();
        }
      },
    },
  };
  const hooks = passageOptions.hooks;
  session.editor.setOptions(PassagePlugin, {
    hooks: {
      ...hooks,
      hasAnchors: () => loadStatus !== "ready" || hooks.hasAnchors(),
      hasInlineReadings: () =>
        loadStatus !== "ready" || hooks.hasInlineReadings(),
      captureScopes: (...args) =>
        afterLoad(() => hooks.captureScopes?.(...args)),
      restoreScopes: (...args) =>
        afterLoad(() => hooks.restoreScopes?.(...args)),
      inheritAnchor: (...args) => afterLoad(() => hooks.inheritAnchor(...args)),
      onBoundary: (...args) => afterLoad(() => hooks.onBoundary?.(...args)),
      onRename: (...args) => afterLoad(() => hooks.onRename?.(...args)),
      onTransition: (...args) => afterLoad(() => hooks.onTransition?.(...args)),
      onTextEdit: (...args) => afterLoad(() => hooks.onTextEdit?.(...args)),
    },
  });

  // Initial load from StorageAdapter.annotations
  const loadAnnotations = async () => {
    const result = await session.connection.run((storage) =>
      storage.annotations.listForDocument(session.documentId),
    );
    if (disposed) return;
    if (result.isErr()) {
      storageError = result.error;
      loadStatus = "error";
      loadError = describeStorageError(result.error);
      emit();
      return;
    }

    const beatsId = beatsAnnotationId(session.documentId);
    const branchesId = branchesAnnotationId(session.documentId);

    for (const record of result.value) {
      if (record.id === beatsId || record.kind === PASSAGE_BEATS_KIND) {
        const parsed = parseBeatsRecord(record);
        if (parsed.isOk()) {
          hasBeatsRecord = true;
          beatsData = parsed.value;
        } else {
          unreadableBeats = parsed.error;
        }
      } else if (
        record.id === branchesId ||
        record.kind === PASSAGE_BRANCHES_KIND
      ) {
        const parsed = parseBranchesRecord(record);
        if (parsed.isOk()) {
          hasBranchesRecord = true;
          branchesData = parsed.value;
        } else {
          unreadableBranches = parsed.error;
        }
      }
    }

    // Inactive readings also own their paragraph IDs. Prune only after
    // loading both sidecars so restoring one after a reopen keeps its beats.
    if (
      hasBeatsRecord &&
      !unreadableBranches &&
      session.editor.history.undos.length === 0
    ) {
      const ids = new Set(liveTopBlockIds(session));
      for (const branch of branchesData.branches) {
        if (branch.kind !== "blocks") continue;
        for (const version of branch.versions) {
          for (const block of version.blocks) {
            if (Object.hasOwn(beatsData.anchors, block.id)) ids.add(block.id);
          }
        }
      }
      beatsData = {
        ...beatsData,
        anchors: pruneAnchorsOnOpen(beatsData.anchors, [...ids]),
      };
    }

    loadStatus = "ready";
    loadError = null;
    storageError = null;
    for (const action of deferred.splice(0)) action();
    refreshReadings();
    emit();
  };
  const initialLoad = loadAnnotations();
  const stopPreparing = session.beforeSaving(async () => {
    await initialLoad;
    // A later save retries the failed metadata read, retaining all edits.
    if (storageError !== null) await loadAnnotations();
    return storageError === null ? ok(undefined) : err(storageError);
  });
  session.onDispose(() => {
    disposed = true;
    deferred.length = 0;
    session.editor.setOption(PassagePlugin, "hooks", null);
    stopReadings();
    stopAnchors();
    stopPreparing();
    stopOutside();
  });

  const stopOutside = session.onOutsideWrite(({ annotations, removed }) => {
    const beats = annotations.find((r) => r.kind === PASSAGE_BEATS_KIND);
    const branches = annotations.find((r) => r.kind === PASSAGE_BRANCHES_KIND);
    tracked.clear();
    if (beats || removed.includes(beatsAnnotationId(session.documentId))) {
      const read = beats ? parseBeatsRecord(beats) : ok(EMPTY_BEATS);
      hasBeatsRecord = beats !== undefined && read.isOk();
      beatsData = read.unwrapOr(EMPTY_BEATS);
      unreadableBeats = read.isErr() ? read.error : undefined;
      pendingDirtyBeats = false;
    }
    if (
      branches ||
      removed.includes(branchesAnnotationId(session.documentId))
    ) {
      const read = branches
        ? parseBranchesRecord(branches)
        : ok(EMPTY_BRANCHES);
      hasBranchesRecord = branches !== undefined && read.isOk();
      branchesData = read.unwrapOr(EMPTY_BRANCHES);
      unreadableBranches = read.isErr() ? read.error : undefined;
      pendingDirtyBranches = false;
      readingsDirty = false;
      lastReadTree = undefined;
    }
    emit();
  });
  /** Runs a command once the records are read and nothing holds the document. */
  const whenReady = <T>(
    work: () => ResultAsync<T, PassageError>,
  ): ResultAsync<T, PassageError> =>
    new ResultAsync(initialLoad.then(() => session.whenFree(work)));

  const guardWritable = (
    check: "beats" | "branches" | "both",
  ): PassageError | null => {
    if (session.readOnly || disposed) return { kind: "read_only" };
    if (loadStatus === "error")
      return { kind: "storage", message: loadError ?? "Cannot read passages." };
    refreshReadings();
    // Every command begins here: what came before it is typing.
    session.mark();
    if (
      (check === "beats" || check === "both") &&
      unreadableBeats !== undefined
    ) {
      return { kind: "unreadable_data", reason: unreadableBeats };
    }
    if (
      (check === "branches" || check === "both") &&
      unreadableBranches !== undefined
    ) {
      return { kind: "unreadable_data", reason: unreadableBranches };
    }
    return null;
  };

  // ------------------------------------------------------------------ Beat commands

  const createBeat = (
    input: BeatInput,
    anchorBlockIds?: readonly string[],
    index = beatsData.beats.length,
  ): ResultAsync<Beat, PassageError> =>
    whenReady(() => {
      const blocked = guardWritable("beats");
      if (blocked) return fail(blocked);
      const name = input.name.trim();
      if (name === "") {
        return fail({ kind: "invalid_beat", reason: "Beat name is required." });
      }
      ensureAnchorsInitialized();
      const now = session.now();
      // The outline has it even when the storage then refused it.
      const made = beatsData.beats.find((b) => b.id === input.id);
      const beat: Beat = {
        id: input.id ?? makeBeatId(),
        name,
        summary: (input.summary ?? "").trim(),
        purpose: (input.purpose ?? "").trim(),
        learns: (input.learns ?? "").trim(),
        holdsBack: (input.holdsBack ?? "").trim(),
        createdAt: made?.createdAt ?? now,
        updatedAt: now,
      };
      const liveSet = new Set(liveTopBlockIds(session));
      const nextAnchors: Record<string, string | null> = {
        ...beatsData.anchors,
      };
      for (const id of liveSet) {
        if (!(id in nextAnchors)) nextAnchors[id] = null;
      }
      // This try says what it is anchored to, not the refused one.
      if (made)
        for (const [id, beatId] of Object.entries(nextAnchors))
          if (beatId === made.id) nextAnchors[id] = null;
      for (const id of anchorBlockIds ?? []) {
        if (liveSet.has(id)) nextAnchors[id] = beat.id;
      }
      beatsData = {
        version: PASSAGES_SCHEMA_VERSION,
        beats: made
          ? beatsData.beats.map((b) => (b === made ? beat : b))
          : [
              ...beatsData.beats.slice(0, index),
              beat,
              ...beatsData.beats.slice(index),
            ],
        anchors: nextAnchors,
      };
      emit();
      return ResultAsync.fromSafePromise(
        persist({ beats: true }, command("createBeat")),
      ).andThen((saved) =>
        saved.isOk() ? okAsync(beat) : errAsync(saved.error),
      );
    });

  const updateBeat = (
    beatId: string,
    patch: BeatPatch,
  ): ResultAsync<Beat, PassageError> =>
    whenReady(() => {
      const blocked = guardWritable("beats");
      if (blocked) return fail(blocked);
      const existing = beatsData.beats.find((b) => b.id === beatId);
      if (!existing) {
        return fail({ kind: "not_found", entity: "beat", id: beatId });
      }
      const nextName =
        patch.name !== undefined ? patch.name.trim() : existing.name;
      if (nextName === "") {
        return fail({ kind: "invalid_beat", reason: "Beat name is required." });
      }
      const { outdated: before, ...rest } = existing;
      const outdated = patch.outdated ?? before === true;
      const updated: Beat = {
        ...rest,
        ...(outdated ? { outdated: true as const } : {}),
        name: nextName,
        summary:
          patch.summary !== undefined ? patch.summary.trim() : existing.summary,
        purpose:
          patch.purpose !== undefined ? patch.purpose.trim() : existing.purpose,
        learns:
          patch.learns !== undefined ? patch.learns.trim() : existing.learns,
        holdsBack:
          patch.holdsBack !== undefined
            ? patch.holdsBack.trim()
            : existing.holdsBack,
        updatedAt: session.now(),
      };
      beatsData = {
        ...beatsData,
        beats: beatsData.beats.map((b) => (b.id === beatId ? updated : b)),
      };
      emit();
      return ResultAsync.fromSafePromise(
        persist({ beats: true }, command("updateBeat")),
      ).andThen((saved) =>
        saved.isOk() ? okAsync(updated) : errAsync(saved.error),
      );
    });

  const deleteBeat = (beatId: string): ResultAsync<void, PassageError> =>
    whenReady(() => {
      const blocked = guardWritable("beats");
      if (blocked) return fail(blocked);
      if (!beatsData.beats.some((b) => b.id === beatId)) {
        return fail({ kind: "not_found", entity: "beat", id: beatId });
      }
      const nextAnchors: Record<string, string | null> = {};
      for (const [blockId, anchor] of Object.entries(beatsData.anchors)) {
        nextAnchors[blockId] = anchor === beatId ? null : anchor;
      }
      beatsData = {
        ...beatsData,
        beats: beatsData.beats.filter((b) => b.id !== beatId),
        anchors: nextAnchors,
      };
      emit();
      return ResultAsync.fromSafePromise(
        persist({ beats: true }, command("deleteBeat")),
      ).andThen((saved) => (saved.isOk() ? done() : errAsync(saved.error)));
    });

  const restoreBeat = (
    beat: Beat,
    index: number,
    blockIds: readonly string[],
  ): ResultAsync<void, PassageError> =>
    whenReady(() => {
      const blocked = guardWritable("beats");
      if (blocked) return fail(blocked);
      if (beatsData.beats.some((b) => b.id === beat.id)) return done();
      const nextAnchors: Record<string, string | null> = {
        ...beatsData.anchors,
      };
      const live = new Set(liveTopBlockIds(session));
      for (const id of blockIds)
        if (live.has(id) && (nextAnchors[id] ?? null) === null)
          nextAnchors[id] = beat.id;
      const beats = [...beatsData.beats];
      beats.splice(index, 0, beat);
      beatsData = { ...beatsData, beats, anchors: nextAnchors };
      emit();
      return ResultAsync.fromSafePromise(
        persist({ beats: true }, command("restoreBeat")),
      ).andThen((saved) => (saved.isOk() ? done() : errAsync(saved.error)));
    });

  const anchorBlocks = (
    blockIds: readonly string[],
    beatId: string | null,
    origin = command("anchorBlocks"),
  ): ResultAsync<void, PassageError> =>
    whenReady(() => {
      const blocked = guardWritable("beats");
      if (blocked) return fail(blocked);
      if (beatId !== null && !beatsData.beats.some((b) => b.id === beatId)) {
        return fail({ kind: "not_found", entity: "beat", id: beatId });
      }
      const liveSet = new Set(liveTopBlockIds(session));
      const targets = blockIds.filter((id) => liveSet.has(id));
      if (targets.length === 0) {
        return fail({
          kind: "empty_target",
          reason: "Select prose to anchor.",
        });
      }
      ensureAnchorsInitialized();
      const nextAnchors: Record<string, string | null> = {
        ...beatsData.anchors,
      };
      for (const id of liveSet) {
        if (!(id in nextAnchors)) nextAnchors[id] = null;
      }
      for (const id of targets) {
        nextAnchors[id] = beatId;
      }
      beatsData = { ...beatsData, anchors: nextAnchors };
      emit();
      return ResultAsync.fromSafePromise(
        persist({ beats: true }, origin),
      ).andThen((saved) => (saved.isOk() ? done() : errAsync(saved.error)));
    });

  const anchorSelection = (
    beatId: string | null,
  ): ResultAsync<void, PassageError> => {
    const sel = readSelectionTarget(session) ?? lastSelection;
    if (!sel) {
      return fail({
        kind: "empty_target",
        reason: "Place the cursor or select prose in the document first.",
      });
    }
    const blockIds = sel.kind === "inline" ? [sel.blockId] : [...sel.blockIds];
    return anchorBlocks(blockIds, beatId);
  };

  const reorderBeats = (
    newOrder: readonly string[],
  ): ResultAsync<void, PassageError> =>
    whenReady(() => {
      const blocked = guardWritable("beats");
      if (blocked) return fail(blocked);
      if (!isBeatPermutation(beatsData.beats, newOrder)) {
        return fail({
          kind: "invalid_order",
          reason: "Beat order must contain every beat exactly once.",
        });
      }
      const prevOrder = beatsData.beats.map((b) => b.id);
      const currentBlockIds = liveTopBlockIds(session);
      const targetBlockIds = planBeatReorder(
        currentBlockIds,
        beatsData.anchors,
        newOrder,
      );

      let moved = false;
      if (!sameStringArray(currentBlockIds, targetBlockIds)) {
        session.editor.tf.withNewBatch(() => {
          session.editor.tf.withoutNormalizing(() => {
            for (let dest = 0; dest < targetBlockIds.length; dest++) {
              const id = targetBlockIds[dest];
              if (id === undefined) continue;
              const currentIdx = findTopBlockIndex(session, id);
              if (currentIdx !== -1 && currentIdx !== dest) {
                session.editor.tf.moveNodes({
                  at: [currentIdx],
                  to: [dest],
                });
                moved = true;
              }
            }
          });
        });
        if (moved) {
          tagLastUndoBatch(session.editor, {
            kind: "reorder",
            before: prevOrder,
            after: [...newOrder],
          });
          session.editor.tf.setSplittingOnce(true);
        }
      }

      const byId = new Map(beatsData.beats.map((b) => [b.id, b]));
      const nextBeats = newOrder
        .map((id) => byId.get(id))
        .filter((b): b is Beat => b !== undefined);
      beatsData = { ...beatsData, beats: nextBeats };
      emit();
      return ResultAsync.fromSafePromise(
        persist({ beats: true }, command("reorderBeats")),
      ).andThen((saved) => (saved.isOk() ? done() : errAsync(saved.error)));
    });

  const moveBeat = (
    beatId: string,
    direction: "up" | "down",
  ): ResultAsync<void, PassageError> =>
    whenReady(() => {
      const index = beatsData.beats.findIndex((b) => b.id === beatId);
      if (index === -1) {
        return fail({ kind: "not_found", entity: "beat", id: beatId });
      }
      const targetIndex = direction === "up" ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= beatsData.beats.length) {
        return done();
      }
      const order = beatsData.beats.map((b) => b.id);
      const swap = order[targetIndex];
      const current = order[index];
      if (swap === undefined || current === undefined) return done();
      order[index] = swap;
      order[targetIndex] = current;
      return reorderBeats(order);
    });

  const repairOrder = (): ResultAsync<void, PassageError> =>
    whenReady(() => reorderBeats(beatsData.beats.map((b) => b.id)));

  // ------------------------------------------------------------------ Branching internals

  /**
   * Applies a block-level version switch to the live editor as one undoable
   * batch, returning the inserted block IDs and whether beat anchors updated.
   */
  const applyBlockSwitch = (
    branch: Extract<PassageBranch, { kind: "blocks" }>,
    targetVersion: BlockBranchVersion,
  ): Result<
    {
      readonly nextScope: BlockBranchScope;
      readonly nextVersions: readonly BlockBranchVersion[];
      readonly anchorsChanged: boolean;
    },
    PassageError
  > => {
    const liveBlocks = readLiveBlocks(session);
    const run = blockRun(liveBlocks, branch.scope.blockIds);
    if (!run || liveBlocks.length !== session.editor.children.length)
      return err(separated);
    const { start: startIdx, blocks: currentLiveSlice } = run;
    const removeCount = currentLiveSlice.length;

    const live = liveAssignments(branch.scope.blockIds);
    const anchors = savedAssignments(targetVersion, live);
    if (!anchors) return err(mixedBeats);
    const nextVersions = branch.versions.map((v) =>
      v.id === branch.activeVersionId ? { ...v, assignments: live } : v,
    );
    const replacementNodes = structuredClone(
      targetVersion.blocks,
    ) as unknown as Descendant[];

    withVersionReplacement(session.editor, () => {
      session.editor.tf.withNewBatch(() => {
        session.editor.tf.withoutNormalizing(() => {
          // Remove first within this unnormalised batch so a revision
          // sharing IDs with its Original can return those exact IDs.
          for (let i = removeCount - 1; i >= 0; i--) {
            session.editor.tf.removeNodes({ at: [startIdx + i] });
          }
          session.editor.tf.insertNodes(replacementNodes, { at: [startIdx] });
        });
      });
    });

    const insertedIds: string[] = [];
    for (
      let i = startIdx;
      i < startIdx + replacementNodes.length &&
      i < session.editor.children.length;
      i++
    ) {
      const node = session.editor.children[i];
      if (ElementApi.isElement(node) && typeof node.id === "string") {
        insertedIds.push(node.id);
      }
    }

    const anchorsChanged = restoreAssignments(insertedIds, anchors);

    const nextScope: BlockBranchScope = {
      kind: "blocks",
      blockIds: insertedIds,
      ...(branch.scope.beatId !== undefined
        ? { beatId: branch.scope.beatId }
        : {}),
    };

    // Passages around this one go on holding what is there.
    const neighbours = branchesData.branches.flatMap((b) => {
      if (b.id === branch.id || b.kind !== "blocks") return [];
      const after = replaceRun(b.scope, branch.scope.blockIds, insertedIds);
      return after === b.scope ? [] : [{ id: b.id, before: b.scope, after }];
    });
    branchesData = {
      ...branchesData,
      branches: branchesData.branches.map((b) => {
        const moved = neighbours.find(({ id }) => id === b.id);
        return moved && b.kind === "blocks" ? { ...b, scope: moved.after } : b;
      }),
    };

    // Keep target version's stored blocks aligned with the live inserted IDs if
    // BlockIdPlugin minted fresh IDs due to a collision.
    const insertedLiveBlocks = readLiveBlocks(session).slice(
      startIdx,
      startIdx + insertedIds.length,
    );
    const reconciledVersions = nextVersions.map((ver) => {
      if (ver.id !== targetVersion.id || ver.isOriginal) return ver;
      return insertedLiveBlocks.length > 0
        ? { ...ver, blocks: structuredClone(insertedLiveBlocks) }
        : ver;
    });

    tagLastUndoBatch(session.editor, {
      neighbours,
      kind: "branch_switch",
      branchId: branch.id,
      beforeVersionId: branch.activeVersionId,
      ...(targetVersion.id === branch.activeVersionId
        ? {
            beforeLabel:
              branch.versions.find((v) => v.id === targetVersion.id)?.label ??
              targetVersion.label,
            afterLabel: targetVersion.label,
          }
        : {}),
      afterVersionId: targetVersion.id,
      beforeScope: branch.scope,
      beforeAssignments: live,
      afterAssignments: anchors,
      afterScope: nextScope,
    });
    session.editor.tf.setSplittingOnce(true);

    return ok({
      nextScope,
      nextVersions: reconciledVersions,
      anchorsChanged,
    });
  };

  /**
   * Applies an inline-level version switch inside a single text block as one
   * undoable batch, preserving all marks and links outside and inside the span.
   */
  const applyInlineSwitch = (
    branch: Extract<PassageBranch, { kind: "inline" }>,
    targetVersion: InlineBranchVersion,
  ): Result<
    {
      readonly nextScope: InlineBranchScope;
      readonly nextVersions: readonly InlineBranchVersion[];
    },
    PassageError
  > => {
    const blockIdx = findTopBlockIndex(session, branch.scope.blockId);
    if (blockIdx === -1) {
      return err({
        kind: "anchor_not_found",
        reason:
          "The block containing this branched selection no longer exists.",
      });
    }
    const span = inlineRun(readLiveBlocks(session), branch);
    if (!span) return err(spanMissing);
    const liveBlock = span.block;
    const nextVersions = branch.versions;

    const nextChildren = spliceInlines(
      liveBlock.children,
      span.start,
      span.end,
      targetVersion.inlines,
    );
    const currentChildCount =
      (
        session.editor.children[blockIdx] as
          | { children?: unknown[] }
          | undefined
      )?.children?.length ?? 0;

    // This operation rebuilds the entire inline tree. Move the other
    // selections once, below, by the logical replacement only.
    withVersionReplacement(session.editor, () => {
      session.editor.tf.withNewBatch(() => {
        session.editor.tf.withoutNormalizing(() => {
          session.editor.tf.insertNodes(
            structuredClone(nextChildren) as unknown as Descendant[],
            { at: [blockIdx, currentChildCount] },
          );
          for (let i = currentChildCount - 1; i >= 0; i--) {
            session.editor.tf.removeNodes({ at: [blockIdx, i] });
          }
          // Keep selection valid if it was inside the replaced block.
          if (session.editor.selection?.anchor.path[0] === blockIdx) {
            const end = session.editor.api.end([blockIdx]);
            if (end) session.editor.tf.select(end);
          }
        });
      });
    });
    const nextFullText = inlinesText(nextChildren);
    const nextTargetText = inlinesText(targetVersion.inlines);
    const priorScopes = new Map(
      branchesData.branches.map((b) => [b.id, b.scope]),
    );
    trackEdit(
      branch.scope.blockId,
      inlinesText(liveBlock.children),
      span.start,
      span.end - span.start,
      nextTargetText,
      branch.id,
    );
    const neighbours = branchesData.branches.flatMap((b) => {
      const before = priorScopes.get(b.id);
      return before && before !== b.scope
        ? [{ id: b.id, before, after: b.scope }]
        : [];
    });
    const nextStart = span.start;
    const nextEnd = nextStart + nextTargetText.length;
    const ctx = inlineContext(nextFullText, nextStart, nextEnd);
    const nextScope: InlineBranchScope = {
      kind: "inline",
      blockId: branch.scope.blockId,
      prefix: ctx.prefix,
      suffix: ctx.suffix,
      startOffset: nextStart,
      endOffset: nextEnd,
    };

    tagLastUndoBatch(session.editor, {
      neighbours,
      kind: "branch_switch",
      branchId: branch.id,
      beforeVersionId: branch.activeVersionId,
      ...(targetVersion.id === branch.activeVersionId
        ? {
            beforeLabel:
              branch.versions.find((v) => v.id === targetVersion.id)?.label ??
              targetVersion.label,
            afterLabel: targetVersion.label,
          }
        : {}),
      afterVersionId: targetVersion.id,
      beforeScope: branch.scope,
      afterScope: nextScope,
    });
    session.editor.tf.setSplittingOnce(true);

    return ok({ nextScope, nextVersions });
  };

  // ------------------------------------------------------------------ Branch commands

  /** `origin` is the command's that switches as one of its steps. */
  const switchTo = (
    branchId: string,
    versionId: string,
    origin: ChangeOrigin,
  ): ResultAsync<void, PassageError> =>
    whenReady(() => {
      const blocked = guardWritable("branches");
      if (blocked) return fail(blocked);
      const branch = branchesData.branches.find((b) => b.id === branchId);
      if (!branch) {
        return fail({ kind: "not_found", entity: "branch", id: branchId });
      }
      if (branch.activeVersionId === versionId) return done();
      if (generatingIn(branch)) return fail(stillGenerating);

      let anchorsChanged = false;
      let updatedBranch: PassageBranch;

      if (branch.kind === "blocks") {
        const target = branch.versions.find((v) => v.id === versionId);
        if (!target) {
          return fail({
            kind: "not_found",
            entity: "version",
            id: versionId,
          });
        }
        const applied = applyBlockSwitch(branch, target);
        if (applied.isErr()) return fail(applied.error);
        anchorsChanged = applied.value.anchorsChanged;
        updatedBranch = {
          ...branch,
          scope: applied.value.nextScope,
          activeVersionId: target.id,
          versions: applied.value.nextVersions,
          updatedAt: session.now(),
        };
      } else {
        const target = branch.versions.find((v) => v.id === versionId);
        if (!target) {
          return fail({
            kind: "not_found",
            entity: "version",
            id: versionId,
          });
        }
        const applied = applyInlineSwitch(branch, target);
        if (applied.isErr()) return fail(applied.error);
        updatedBranch = {
          ...branch,
          scope: applied.value.nextScope,
          activeVersionId: target.id,
          versions: applied.value.nextVersions,
          updatedAt: session.now(),
        };
      }

      branchesData = {
        ...branchesData,
        branches: branchesData.branches.map((b) =>
          b.id === branchId ? updatedBranch : b,
        ),
      };
      emit();
      return ResultAsync.fromSafePromise(
        persist({ branches: true, beats: anchorsChanged }, origin),
      ).andThen((saved) => (saved.isOk() ? done() : errAsync(saved.error)));
    });

  const switchAlternative = (branchId: string, versionId: string) =>
    switchTo(branchId, versionId, command("switchAlternative"));

  const restoreOriginal = (branchId: string): ResultAsync<void, PassageError> =>
    whenReady(() => {
      const branch = branchesData.branches.find((b) => b.id === branchId);
      if (!branch) {
        return fail({ kind: "not_found", entity: "branch", id: branchId });
      }
      return switchAlternative(branchId, branch.originalVersionId);
    });

  const addAlternative = (
    branchId: string,
    options: AddAlternativeOptions = {},
  ): ResultAsync<OfferRewriteResult, PassageError> =>
    whenReady(() => {
      if (options.valid && !options.valid())
        return fail({
          kind: "empty_target",
          reason: "The original passage has changed. Make a fresh request.",
        });
      const blocked = guardWritable("branches");
      if (blocked) return fail(blocked);
      const branch = branchesData.branches.find((b) => b.id === branchId);
      if (!branch) {
        return fail({ kind: "not_found", entity: "branch", id: branchId });
      }
      if (generatingIn(branch)) return fail(stillGenerating);
      const now = session.now();
      const source: AlternativeSource = options.source ?? { kind: "writer" };
      const label = nextAlternativeLabel(
        branch.versions,
        options.label,
        source,
      );
      const versionId = makeVersionId();

      if (branch.kind === "blocks") {
        const run = blockRun(readLiveBlocks(session), branch.scope.blockIds);
        if (!run) return fail(separated);
        const blocks: TopBlock[] =
          options.blocks !== undefined && options.blocks.length > 0
            ? copyBlocks(options.blocks)
            : options.text !== undefined
              ? parseTextToBlocks(options.text, makeBlockId)
              : copyBlocks(run.blocks);

        const assignments = mapDraft(
          liveAssignments(branch.scope.blockIds),
          blocks.length,
        );
        if (!assignments) return fail(mixedBeats);
        const newVersion: BlockBranchVersion = {
          id: versionId,
          label,
          isOriginal: false,
          blocks,
          assignments,
          source,
          createdAt: now,
          updatedAt: now,
        };
        const updatedBranch: PassageBranch = {
          ...branch,
          versions: [...branch.versions, newVersion],
          updatedAt: now,
        };
        branchesData = {
          ...branchesData,
          branches: branchesData.branches.map((b) =>
            b.id === branchId ? updatedBranch : b,
          ),
        };
        options.onMutation?.(computeState());
        emit();
      } else {
        const run = inlineRun(readLiveBlocks(session), branch);
        if (!run) return fail(spanMissing);
        const inlines: readonly Inline[] =
          options.inlines !== undefined
            ? normalizeInlines(options.inlines)
            : options.text !== undefined
              ? parseTextToInlines(options.text)
              : structuredClone(run.inlines);

        const newVersion: InlineBranchVersion = {
          id: versionId,
          label,
          isOriginal: false,
          inlines,
          source,
          createdAt: now,
          updatedAt: now,
        };
        const updatedBranch: PassageBranch = {
          ...branch,
          versions: [...branch.versions, newVersion],
          updatedAt: now,
        };
        branchesData = {
          ...branchesData,
          branches: branchesData.branches.map((b) =>
            b.id === branchId ? updatedBranch : b,
          ),
        };
        options.onMutation?.(computeState());
        emit();
      }

      if (options.activate) {
        return switchTo(
          branchId,
          versionId,
          options.origin ?? command("addAlternative"),
        ).map(() => ({
          branchId,
          versionId,
          originalVersionId: branch.originalVersionId,
          activeVersionId: versionId,
          createdBranch: false,
        }));
      }

      return ResultAsync.fromSafePromise(
        persist(
          { branches: true },
          options.origin ?? command("addAlternative"),
        ),
      ).andThen((saved) =>
        saved.isOk()
          ? okAsync({
              branchId,
              versionId,
              originalVersionId: branch.originalVersionId,
              activeVersionId: branch.activeVersionId,
              createdBranch: false,
            })
          : errAsync(saved.error),
      );
    });

  const branchBlocks = (
    blockIds: readonly string[],
    options: CreateBranchOptions = {},
  ): ResultAsync<OfferRewriteResult, PassageError> =>
    whenReady(() => {
      if (options.valid && !options.valid())
        return fail({
          kind: "empty_target",
          reason: "The original passage has changed. Make a fresh request.",
        });
      const blocked = guardWritable("branches");
      if (blocked) return fail(blocked);
      const liveBlocks = readLiveBlocks(session);
      const idSet = new Set(blockIds);
      const matched = liveBlocks.filter((b) => idSet.has(b.id));
      if (matched.length === 0) {
        return fail({
          kind: "empty_target",
          reason: "No live prose blocks match the selected passage.",
        });
      }
      const orderedIds = matched.map((b) => b.id);
      if (
        orderedIds.length !== idSet.size ||
        liveBlocks.length !== session.editor.children.length ||
        !blockRun(liveBlocks, orderedIds)
      )
        return fail(separated);
      if (matched.some(isGenerating)) return fail(stillGenerating);

      // Reuse existing branch if one already covers these exact live blocks.
      const existing = branchesData.branches.find(
        (b) =>
          b.kind === "blocks" && sameStringArray(b.scope.blockIds, orderedIds),
      );
      if (existing) {
        return addAlternative(existing.id, {
          ...(options.label !== undefined ? { label: options.label } : {}),
          ...(options.text !== undefined ? { text: options.text } : {}),
          ...(options.blocks !== undefined ? { blocks: options.blocks } : {}),
          ...(options.source !== undefined ? { source: options.source } : {}),
          ...(options.valid ? { valid: options.valid } : {}),
          ...(options.onMutation ? { onMutation: options.onMutation } : {}),
          activate: options.activate ?? true,
          origin: options.origin ?? command("branchBlocks"),
        });
      }

      const now = session.now();
      const branchId = makeBranchId();
      const originalVersionId = makeVersionId();
      const altVersionId = makeVersionId();
      const source: AlternativeSource = options.source ?? { kind: "writer" };
      const originalVersion: BlockBranchVersion = {
        id: originalVersionId,
        label: "Original",
        isOriginal: true,
        blocks: structuredClone(matched),
        assignments: liveAssignments(orderedIds),
        source: { kind: "writer" },
        createdAt: now,
        updatedAt: now,
      };
      const altBlocks: TopBlock[] =
        options.blocks !== undefined && options.blocks.length > 0
          ? copyBlocks(options.blocks)
          : options.text !== undefined
            ? parseTextToBlocks(options.text, makeBlockId)
            : copyBlocks(matched);
      const assignments = mapDraft(
        liveAssignments(orderedIds),
        altBlocks.length,
      );
      if (!assignments) return fail(mixedBeats);
      const altVersion: BlockBranchVersion = {
        id: altVersionId,
        label: nextAlternativeLabel([originalVersion], options.label, source),
        isOriginal: false,
        blocks: altBlocks,
        assignments,
        source,
        createdAt: now,
        updatedAt: now,
      };

      const branch: PassageBranch = {
        id: branchId,
        kind: "blocks",
        scope: {
          kind: "blocks",
          blockIds: orderedIds,
          ...(options.beatId !== undefined ? { beatId: options.beatId } : {}),
        },
        originalVersionId,
        activeVersionId: originalVersionId,
        versions: [originalVersion, altVersion],
        createdAt: now,
        updatedAt: now,
      };

      branchesData = {
        version: PASSAGES_SCHEMA_VERSION,
        branches: [...branchesData.branches, branch],
      };
      options.onMutation?.(computeState());
      emit();

      const shouldActivate = options.activate ?? true;
      if (shouldActivate) {
        return switchTo(
          branchId,
          altVersionId,
          options.origin ?? command("branchBlocks"),
        ).map(() => ({
          branchId,
          versionId: altVersionId,
          originalVersionId,
          activeVersionId: altVersionId,
          createdBranch: true,
        }));
      }

      return ResultAsync.fromSafePromise(
        persist({ branches: true }, options.origin ?? command("branchBlocks")),
      ).andThen((saved) =>
        saved.isOk()
          ? okAsync({
              branchId,
              versionId: altVersionId,
              originalVersionId,
              activeVersionId: originalVersionId,
              createdBranch: true,
            })
          : errAsync(saved.error),
      );
    });

  const branchInline = (
    blockId: string,
    startOffset: number,
    endOffset: number,
    options: CreateBranchOptions = {},
  ): ResultAsync<OfferRewriteResult, PassageError> =>
    whenReady(() => {
      if (options.valid && !options.valid())
        return fail({
          kind: "empty_target",
          reason: "The original passage has changed. Make a fresh request.",
        });
      const blocked = guardWritable("branches");
      if (blocked) return fail(blocked);
      const liveBlock = readLiveBlocks(session).find((b) => b.id === blockId);
      if (!liveBlock || !isTextTopBlock(liveBlock)) {
        return fail({
          kind: "not_found",
          entity: "block",
          id: blockId,
        });
      }
      const fullText = inlinesText(liveBlock.children);
      const clampedStart = Math.max(0, Math.min(startOffset, fullText.length));
      const clampedEnd = Math.max(
        clampedStart,
        Math.min(endOffset, fullText.length),
      );
      if (clampedEnd <= clampedStart) {
        return fail({
          kind: "empty_target",
          reason: "Select non-empty text to branch.",
        });
      }

      // Reuse an existing inline branch on the same block and exact span.
      const existing = branchesData.branches.find(
        (b) =>
          b.kind === "inline" &&
          b.scope.blockId === blockId &&
          b.scope.startOffset === clampedStart &&
          b.scope.endOffset === clampedEnd,
      );
      if (existing) {
        return addAlternative(existing.id, {
          ...(options.label !== undefined ? { label: options.label } : {}),
          ...(options.text !== undefined ? { text: options.text } : {}),
          ...(options.inlines !== undefined
            ? { inlines: options.inlines }
            : {}),
          ...(options.source !== undefined ? { source: options.source } : {}),
          ...(options.valid ? { valid: options.valid } : {}),
          ...(options.onMutation ? { onMutation: options.onMutation } : {}),
          activate: options.activate ?? true,
        });
      }

      const originalInlines = sliceInlines(
        liveBlock.children,
        clampedStart,
        clampedEnd,
      );
      const ctx = inlineContext(fullText, clampedStart, clampedEnd);
      const now = session.now();
      const branchId = makeBranchId();
      const originalVersionId = makeVersionId();
      const altVersionId = makeVersionId();
      const source: AlternativeSource = options.source ?? { kind: "writer" };

      const originalVersion: InlineBranchVersion = {
        id: originalVersionId,
        label: "Original",
        isOriginal: true,
        inlines: originalInlines,
        source: { kind: "writer" },
        createdAt: now,
        updatedAt: now,
      };
      const altInlines: Inline[] =
        options.inlines !== undefined
          ? normalizeInlines(options.inlines)
          : options.text !== undefined
            ? parseTextToInlines(options.text)
            : structuredClone(originalInlines);
      const altVersion: InlineBranchVersion = {
        id: altVersionId,
        label: nextAlternativeLabel([originalVersion], options.label, source),
        isOriginal: false,
        inlines: altInlines,
        source,
        createdAt: now,
        updatedAt: now,
      };

      const branch: PassageBranch = {
        id: branchId,
        kind: "inline",
        scope: {
          kind: "inline",
          blockId,
          prefix: ctx.prefix,
          suffix: ctx.suffix,
          startOffset: clampedStart,
          endOffset: clampedEnd,
        },
        originalVersionId,
        activeVersionId: originalVersionId,
        versions: [originalVersion, altVersion],
        createdAt: now,
        updatedAt: now,
      };

      branchesData = {
        version: PASSAGES_SCHEMA_VERSION,
        branches: [...branchesData.branches, branch],
      };
      options.onMutation?.(computeState());
      emit();

      const shouldActivate = options.activate ?? true;
      if (shouldActivate) {
        return switchTo(
          branchId,
          altVersionId,
          options.origin ?? command("branchInline"),
        ).map(() => ({
          branchId,
          versionId: altVersionId,
          originalVersionId,
          activeVersionId: altVersionId,
          createdBranch: true,
        }));
      }

      return ResultAsync.fromSafePromise(
        persist({ branches: true }, options.origin ?? command("branchInline")),
      ).andThen((saved) =>
        saved.isOk()
          ? okAsync({
              branchId,
              versionId: altVersionId,
              originalVersionId,
              activeVersionId: originalVersionId,
              createdBranch: true,
            })
          : errAsync(saved.error),
      );
    });

  const branchSelection = (
    options: CreateBranchOptions = {},
  ): ResultAsync<OfferRewriteResult, PassageError> =>
    whenReady(() => {
      const sel = readSelectionTarget(session) ?? lastSelection;
      if (!sel) {
        const firstId = liveTopBlockIds(session)[0];
        if (!firstId) {
          return fail({
            kind: "empty_target",
            reason: "Write or select prose before creating an alternative.",
          });
        }
        return branchBlocks([firstId], options);
      }
      if (sel.kind === "inline") {
        return branchInline(
          sel.blockId,
          sel.startOffset,
          sel.endOffset,
          options,
        );
      }
      return branchBlocks(sel.blockIds, options);
    });

  const branchBeat = (
    beatId: string,
    options: CreateBranchOptions = {},
  ): ResultAsync<OfferRewriteResult, PassageError> =>
    whenReady(() => {
      const beat = beatsData.beats.find((b) => b.id === beatId);
      if (!beat) {
        return fail({ kind: "not_found", entity: "beat", id: beatId });
      }
      const blockIds = liveTopBlockIds(session).filter(
        (id) => beatsData.anchors[id] === beatId,
      );
      if (blockIds.length === 0) {
        return fail({
          kind: "empty_target",
          reason: `Beat "${beat.name}" has no anchored prose to branch.`,
        });
      }
      return branchBlocks(blockIds, { ...options, beatId });
    });

  const updateAlternative = (
    branchId: string,
    versionId: string,
    input: UpdateAlternativeInput,
  ): ResultAsync<void, PassageError> =>
    whenReady(() => {
      const blocked = guardWritable("branches");
      if (blocked) return fail(blocked);
      const branch = branchesData.branches.find((b) => b.id === branchId);
      if (!branch) {
        return fail({ kind: "not_found", entity: "branch", id: branchId });
      }
      const version = branch.versions.find((v) => v.id === versionId);
      if (!version) {
        return fail({ kind: "not_found", entity: "version", id: versionId });
      }
      if (generatingIn(branch)) return fail(stillGenerating);
      if (version.isOriginal) {
        return fail({
          kind: "original_protected",
          reason:
            "The original version is preserved and cannot be overwritten.",
        });
      }

      const now = session.now();
      const nextLabel =
        input.label !== undefined && input.label.trim() !== ""
          ? input.label.trim()
          : version.label;

      const isActive = branch.activeVersionId === versionId;
      let anchorsChanged = false;

      if (branch.kind === "blocks") {
        const blockVer = version as BlockBranchVersion;
        const nextBlocks: readonly TopBlock[] =
          input.blocks !== undefined && input.blocks.length > 0
            ? structuredClone(input.blocks)
            : input.text !== undefined
              ? parseTextToBlocks(input.text, makeBlockId)
              : blockVer.blocks;

        const live = liveAssignments(branch.scope.blockIds);
        const source = isActive ? live : savedAssignments(blockVer, live);
        const assignments = source && mapDraft(source, nextBlocks.length);
        if (!assignments) return fail(mixedBeats);
        let updatedVersion: BlockBranchVersion = {
          ...blockVer,
          label: nextLabel,
          blocks: nextBlocks,
          assignments,
          updatedAt: now,
        };

        let nextScope = branch.scope;
        if (
          isActive &&
          (input.blocks !== undefined || input.text !== undefined)
        ) {
          const applied = applyBlockSwitch(branch, {
            ...updatedVersion,
            // AI text the writer edits here is still that request's.
            blocks: cloneBlocksWithFreshIds(
              nextBlocks,
              makeBlockId,
              (id) => id,
            ),
          });
          if (applied.isErr()) return fail(applied.error);
          nextScope = applied.value.nextScope;
          anchorsChanged = applied.value.anchorsChanged;
          updatedVersion = {
            ...updatedVersion,
            blocks: readLiveBlocks(session).filter((b) =>
              nextScope.blockIds.includes(b.id),
            ),
          };
        }

        const updatedBranch: PassageBranch = {
          ...branch,
          scope: nextScope,
          versions: branch.versions.map((v) =>
            v.id === versionId ? updatedVersion : v,
          ),
          updatedAt: now,
        };
        branchesData = {
          ...branchesData,
          branches: branchesData.branches.map((b) =>
            b.id === branchId ? updatedBranch : b,
          ),
        };
      } else {
        const inlineVer = version as InlineBranchVersion;
        const nextInlines: readonly Inline[] =
          input.inlines !== undefined
            ? normalizeInlines(input.inlines)
            : input.text !== undefined
              ? parseTextToInlines(input.text)
              : inlineVer.inlines;

        const updatedVersion: InlineBranchVersion = {
          ...inlineVer,
          label: nextLabel,
          inlines: nextInlines,
          updatedAt: now,
        };

        let nextScope = branch.scope;
        if (
          isActive &&
          (input.inlines !== undefined || input.text !== undefined)
        ) {
          const applied = applyInlineSwitch(branch, updatedVersion);
          if (applied.isErr()) return fail(applied.error);
          nextScope = applied.value.nextScope;
        }

        const updatedBranch: PassageBranch = {
          ...branch,
          scope: nextScope,
          versions: branch.versions.map((v) =>
            v.id === versionId ? updatedVersion : v,
          ),
          updatedAt: now,
        };
        branchesData = {
          ...branchesData,
          branches: branchesData.branches.map((b) =>
            b.id === branchId ? updatedBranch : b,
          ),
        };
      }

      emit();
      return ResultAsync.fromSafePromise(
        persist(
          { branches: true, beats: anchorsChanged },
          command("updateAlternative"),
        ),
      ).andThen((saved) => (saved.isOk() ? done() : errAsync(saved.error)));
    });

  const deleteAlternative = (
    branchId: string,
    versionId: string,
  ): ResultAsync<void, PassageError> =>
    whenReady(() => {
      const blocked = guardWritable("branches");
      if (blocked) return fail(blocked);
      const branch = branchesData.branches.find((b) => b.id === branchId);
      if (!branch) {
        return fail({ kind: "not_found", entity: "branch", id: branchId });
      }
      const version = branch.versions.find((v) => v.id === versionId);
      if (!version) {
        return fail({ kind: "not_found", entity: "version", id: versionId });
      }
      if (generatingIn(branch)) return fail(stillGenerating);
      if (version.isOriginal) {
        return fail({
          kind: "original_protected",
          reason: "The original version cannot be deleted.",
        });
      }

      // Two saves when it was the active one, and still one change.
      const origin = {
        ...command("deleteAlternative"),
        change: newChangeId(),
      };
      const at = branch.versions.indexOf(version as never);
      const instead = hasOriginal(branch)
        ? branch.originalVersionId
        : (branch.versions[at - 1] ?? branch.versions[at + 1])?.id;
      const shown = branch.activeVersionId === versionId;
      const restoreFirst =
        shown && instead !== undefined
          ? switchTo(branchId, instead, origin)
          : okAsync<void, PassageError>(undefined);

      return restoreFirst.andThen(() => {
        const current = branchesData.branches.find((b) => b.id === branchId);
        if (!current) return done();
        if (shown) discarded.set(`${branchId}/${versionId}`, current);
        const updated = withoutVersion(current, versionId);
        if (!updated) closed.set(`${branchId}/${versionId}`, current);
        branchesData = {
          ...branchesData,
          branches: branchesData.branches.flatMap((b) =>
            b.id !== branchId ? [b] : updated ? [updated] : [],
          ),
        };
        emit();
        return ResultAsync.fromSafePromise(
          persist({ branches: true }, origin),
        ).andThen((saved) => (saved.isOk() ? done() : errAsync(saved.error)));
      });
    });

  const restoreAlternative = (
    branchId: string,
    version: BranchVersion,
    index: number,
  ): ResultAsync<void, PassageError> =>
    whenReady(() => {
      const blocked = guardWritable("branches");
      if (blocked) return fail(blocked);
      const branch = branchesData.branches.find((b) => b.id === branchId);
      const before = closed.get(`${branchId}/${version.id}`);
      if (!branch && before?.kind === "blocks") {
        // Its text may have been accepted or taken apart since.
        if (!blockRun(readLiveBlocks(session), before.scope.blockIds))
          return fail(separated);
        branchesData = {
          ...branchesData,
          branches: [...branchesData.branches, before],
        };
        // What was typed while it was closed is in the version shown.
        lastReadTree = undefined;
        refreshReadings();
        emit();
        return ResultAsync.fromSafePromise(
          persist({ branches: true }, command("restoreAlternative")),
        ).andThen((saved) => (saved.isOk() ? done() : errAsync(saved.error)));
      }
      if (!branch)
        return fail({ kind: "not_found", entity: "branch", id: branchId });
      if (branch.versions.some((v) => v.id === version.id)) return done();
      const insert = <V>(versions: readonly V[], one: V): readonly V[] => [
        ...versions.slice(0, index),
        one,
        ...versions.slice(index),
      ];
      const updatedAt = session.now();
      let updated: PassageBranch;
      if (branch.kind === "blocks" && "blocks" in version)
        updated = {
          ...branch,
          versions: insert(branch.versions, version),
          updatedAt,
        };
      else if (branch.kind === "inline" && "inlines" in version)
        updated = {
          ...branch,
          versions: insert(branch.versions, version),
          updatedAt,
        };
      else
        return fail({ kind: "not_found", entity: "version", id: version.id });
      branchesData = {
        ...branchesData,
        branches: branchesData.branches.map((b) =>
          b.id === branchId ? updated : b,
        ),
      };
      emit();
      return ResultAsync.fromSafePromise(
        persist({ branches: true }, command("restoreAlternative")),
      ).andThen((saved) => (saved.isOk() ? done() : errAsync(saved.error)));
    });

  const removeBranch = (branchId: string): ResultAsync<void, PassageError> =>
    whenReady(() => {
      const blocked = guardWritable("branches");
      if (blocked) return fail(blocked);
      const branch = branchesData.branches.find((b) => b.id === branchId);
      if (!branch) {
        return fail({ kind: "not_found", entity: "branch", id: branchId });
      }
      if (generatingIn(branch)) return fail(stillGenerating);
      branchesData = {
        ...branchesData,
        branches: branchesData.branches.filter((b) => b.id !== branchId),
      };
      emit();
      return ResultAsync.fromSafePromise(
        persist({ branches: true }, command("removeBranch")),
      ).andThen((saved) => (saved.isOk() ? done() : errAsync(saved.error)));
    });

  /** The words an inline target covers now, or null if they are gone. */
  const inlineAt = (
    target: Extract<RewriteTarget, { kind: "inline" }>,
  ): Inline[] | null => {
    const block = readLiveBlocks(session).find((b) => b.id === target.blockId);
    return block && isTextTopBlock(block)
      ? sliceInlines(block.children, target.startOffset, target.endOffset)
      : null;
  };

  const draftAlternative = (
    wanted: RewriteTarget,
  ): ResultAsync<AlternativeDraft, PassageError> =>
    whenReady((): ResultAsync<AlternativeDraft, PassageError> => {
      const blocked = guardWritable("branches");
      if (blocked) return fail(blocked);
      const live = readLiveBlocks(session);
      const selected = (): AlternativeDraft["target"] | null => {
        if (wanted.kind !== "selection") return wanted;
        const sel = readSelectionTarget(session) ?? lastSelection;
        if (sel?.kind === "inline") {
          const { blockId, startOffset, endOffset } = sel;
          return { kind: "inline", blockId, startOffset, endOffset };
        }
        const first = live[0]?.id;
        return sel
          ? { kind: "blocks", blockIds: sel.blockIds }
          : first === undefined
            ? null
            : { kind: "blocks", blockIds: [first] };
      };
      const target = selected();
      if (target === null)
        return fail({
          kind: "empty_target",
          reason: "Write or select prose before creating an alternative.",
        });
      const branch = branchesData.branches.find((b) =>
        target.kind === "branch"
          ? b.id === target.branchId
          : target.kind === "inline"
            ? b.kind === "inline" &&
              b.scope.blockId === target.blockId &&
              b.scope.startOffset === target.startOffset &&
              b.scope.endOffset === target.endOffset
            : target.kind === "blocks" &&
              b.kind === "blocks" &&
              sameStringArray(b.scope.blockIds, target.blockIds),
      );
      if (target.kind === "branch" && !branch)
        return fail({
          kind: "not_found",
          entity: "branch",
          id: target.branchId,
        });
      const now = session.now();
      const base = {
        id: "draft",
        label: nextAlternativeLabel(branch?.versions ?? []),
        isOriginal: false,
        source: { kind: "writer" },
        createdAt: now,
        updatedAt: now,
      } as const;
      if (target.kind === "inline" || branch?.kind === "inline") {
        const inlines =
          target.kind === "inline"
            ? inlineAt(target)
            : branch?.kind === "inline"
              ? inlineRun(live, branch)?.inlines
              : null;
        if (!inlines || inlinesText(inlines) === "") return fail(spanMissing);
        return okAsync({
          target,
          version: { ...base, inlines: structuredClone(inlines) },
          ...(target.kind === "inline" ? { quote: inlinesText(inlines) } : {}),
        });
      }
      const ids =
        target.kind === "blocks"
          ? target.blockIds
          : target.kind === "beat"
            ? live
                .map((b) => b.id)
                .filter((id) => beatsData.anchors[id] === target.beatId)
            : branch?.kind === "blocks"
              ? branch.scope.blockIds
              : [];
      const run = blockRun(live, ids);
      if (!run || ids.length === 0) return fail(separated);
      if (run.blocks.some(isGenerating)) return fail(stillGenerating);
      return okAsync({
        target,
        version: {
          ...base,
          blocks: structuredClone(run.blocks),
          assignments: liveAssignments(ids),
        },
      });
    });

  /**
   * The version a draft became. Its page has it even when the storage then
   * refused it, so saving the draft again saves that one.
   */
  const made = new WeakMap<AlternativeDraft, string>();

  const saveDraft = (
    draft: AlternativeDraft,
    input: UpdateAlternativeInput,
  ): ResultAsync<OfferRewriteResult, PassageError> => {
    const { target, quote } = draft;
    const { label, blocks, inlines } = input;
    const id = made.get(draft);
    const branch = branchesData.branches.find((b) =>
      b.versions.some((v) => v.id === id),
    );
    if (id !== undefined && branch)
      return updateAlternative(branch.id, id, {
        ...input,
        // The draft's blocks have the IDs of the text it was branched from.
        ...(blocks !== undefined ? { blocks: copyBlocks(blocks) } : {}),
      }).map(() => ({
        branchId: branch.id,
        versionId: id,
        originalVersionId: branch.originalVersionId,
        activeVersionId: branch.activeVersionId,
        createdBranch: false,
      }));
    const versions = (branches: readonly PassageBranch[]) =>
      branches.flatMap((b) => b.versions.filter((v) => !v.isOriginal));
    const drafted = versions(branchesData.branches);
    const written = {
      onMutation: (state: PassagesState) => {
        const before = new Set(drafted.map((v) => v.id));
        const now = versions(state.branches).find((v) => !before.has(v.id));
        if (now) made.set(draft, now.id);
      },
      ...(label !== undefined ? { label } : {}),
      ...(blocks !== undefined ? { blocks } : {}),
      ...(inlines !== undefined ? { inlines } : {}),
    };
    switch (target.kind) {
      case "branch":
        return addAlternative(target.branchId, written);
      case "beat":
        return branchBeat(target.beatId, written);
      case "blocks":
        return branchBlocks(target.blockIds, written);
      case "inline": {
        // Typing before the words moves them: never replace others.
        const now = inlineAt(target);
        if (now === null || inlinesText(now) !== quote)
          return fail({
            kind: "empty_target",
            reason:
              "The passage changed in the text. Copy your version, then branch the passage again.",
          });
        return branchInline(
          target.blockId,
          target.startOffset,
          target.endOffset,
          written,
        );
      }
    }
  };

  const segmentOf = (id: string, text: string): TopBlock => ({
    type: "ai_segment",
    id,
    status: "ready",
    children: parseGeneratedText(text).map((block) => ({
      ...block,
      id: makeBlockId(),
    })),
  });

  const offerRewrite = (
    options: OfferRewriteOptions,
  ): ResultAsync<OfferRewriteResult, PassageError> =>
    whenReady(() => {
      const blocked = guardWritable("branches");
      if (blocked) return fail(blocked);
      const source: AlternativeSource = {
        kind: "rewrite",
        ...(options.model !== undefined ? { model: options.model } : {}),
        ...(options.prompt !== undefined ? { prompt: options.prompt } : {}),
        ...(options.request !== undefined ? { request: options.request } : {}),
      };
      const shared = {
        ...(options.valid ? { valid: options.valid } : {}),
        ...(options.onMutation ? { onMutation: options.onMutation } : {}),
        ...(options.origin ? { origin: options.origin } : {}),
        ...(options.segment === undefined
          ? { text: options.text }
          : { blocks: [segmentOf(options.segment, options.text)] }),
        source,
        activate: options.activate ?? false,
        ...(options.label !== undefined ? { label: options.label } : {}),
      };
      const target = options.target ?? { kind: "selection" as const };
      switch (target.kind) {
        case "selection":
          return branchSelection(shared);
        case "blocks":
          return branchBlocks(target.blockIds, shared);
        case "inline":
          return branchInline(
            target.blockId,
            target.startOffset,
            target.endOffset,
            shared,
          );
        case "beat":
          return branchBeat(target.beatId, shared);
        case "branch":
          return addAlternative(target.branchId, shared);
      }
    });

  /** The records as they are now, to save with the document's next step. */
  const takeRecords = (): AnnotationRecord[] => {
    const now = session.now();
    const records = [
      serializeBranchesRecord(session.documentId, branchesData, now),
      // The new segment took the old one's beat as it was put in.
      ...(pendingDirtyBeats && unreadableBeats === undefined
        ? [serializeBeatsRecord(session.documentId, beatsData, now)]
        : []),
    ];
    hasBranchesRecord = true;
    pendingDirtyBranches = false;
    pendingDirtyBeats = false;
    readingsDirty = false;
    return records;
  };

  const regeneration = (
    segmentId: string,
    source: AlternativeSource,
  ): Result<Regeneration, PassageError> => {
    const blocked = guardWritable("branches");
    if (blocked) return err(blocked);
    const old = readLiveBlocks(session).find((b) => b.id === segmentId);
    if (!old) return err({ kind: "not_found", entity: "block", id: segmentId });
    const assignments = liveAssignments([segmentId]);
    const known = branchOfSegment(branchesData.branches, segmentId);
    const branchId = known?.id ?? makeBranchId();
    const versionId = makeVersionId();
    const now = session.now();
    /** The text on the page, as the version it is or becomes. */
    const earlier: BlockBranchVersion = {
      ...(known?.versions.find((v) => v.id === known.activeVersionId) ?? {
        id: makeVersionId(),
        label: "Version 1",
        isOriginal: false,
        blocks: [old],
        source,
        createdAt: now,
        updatedAt: now,
      }),
      assignments,
    };
    /** The result while undo has it out, with its branch if that went too. */
    let out: {
      version: BlockBranchVersion;
      branch: PassageBranch | null;
    } | null = null;
    let resultId = "";

    /** Other passages that hold the segment go on holding what is there. */
    const inOthers = (from: string, to: string) =>
      branchesData.branches.map(
        (b): PassageBranch =>
          b.kind === "blocks" &&
          b.id !== branchId &&
          b.scope.blockIds.includes(from)
            ? {
                ...b,
                scope: {
                  ...b.scope,
                  blockIds: b.scope.blockIds.map((id) =>
                    id === from ? to : id,
                  ),
                },
              }
            : b,
      );
    const set = (branches: readonly PassageBranch[]) => {
      branchesData = { ...branchesData, branches };
      lastReadTree = undefined;
      refreshReadings();
      emit();
    };
    const mine = () =>
      branchesData.branches.find(
        (b): b is Extract<PassageBranch, { kind: "blocks" }> =>
          b.id === branchId && b.kind === "blocks",
      );
    const takeOut = () => {
      const branch = mine();
      const version = branch?.versions.find((v) => v.id === versionId);
      const others = inOthers(resultId, segmentId);
      // The writer closed it or discarded the result: only the text goes.
      if (!branch || !version) return set(others);
      const rest = branch.versions.filter((v) => v.id !== versionId);
      const versions = rest.some((v) => v.id === earlier.id)
        ? rest
        : [earlier, ...rest];
      const closes = !hasOriginal(branch) && versions.length === 1;
      out = { version, branch: closes ? branch : null };
      set(
        others.flatMap((b): PassageBranch[] =>
          b !== branch
            ? [b]
            : closes
              ? []
              : [
                  {
                    ...branch,
                    scope: { ...branch.scope, blockIds: [segmentId] },
                    originalVersionId: versions.some(
                      (v) => v.id === branch.originalVersionId,
                    )
                      ? branch.originalVersionId
                      : earlier.id,
                    activeVersionId: earlier.id,
                    versions,
                  },
                ],
        ),
      );
    };
    const bringBack = () => {
      const others = inOthers(segmentId, resultId);
      const branch = mine();
      if (!out) return set(others);
      const { version, branch: closed } = out;
      out = null;
      if (!branch) return set(closed ? [...others, closed] : others);
      set(
        others.map((b) =>
          b !== branch
            ? b
            : {
                ...branch,
                scope: { ...branch.scope, blockIds: [resultId] },
                activeVersionId: version.id,
                versions: [
                  ...branch.versions.filter((v) => v.id !== version.id),
                  version,
                ],
              },
        ),
      );
    };
    const step = (undo: () => void, redo: () => void): PassageTransition => ({
      kind: "result",
      replay: (direction) => {
        if (unreadableBranches !== undefined) return;
        if (direction === "undo") undo();
        else redo();
        scheduleAutoPersist({ branches: true });
      },
    });

    return ok({
      begin(id, resultSource) {
        resultId = id;
        const live = readLiveBlocks(session).find((b) => b.id === id);
        const result: BlockBranchVersion = {
          id: versionId,
          label: nextVersionLabel(known?.versions ?? [earlier]),
          isOriginal: false,
          blocks: live
            ? [live]
            : [
                {
                  type: "ai_segment",
                  id,
                  status: "ready",
                  children: [
                    { type: "p", id: makeBlockId(), children: [{ text: "" }] },
                  ],
                },
              ],
          assignments,
          source: resultSource,
          createdAt: now,
          updatedAt: now,
        };
        const others = inOthers(segmentId, id);
        const next: PassageBranch = {
          id: branchId,
          kind: "blocks",
          originalVersionId: known?.originalVersionId ?? earlier.id,
          createdAt: known?.createdAt ?? now,
          scope: { ...known?.scope, kind: "blocks", blockIds: [id] },
          activeVersionId: versionId,
          versions: [
            ...(known?.versions.map((v) =>
              v.id === earlier.id ? earlier : v,
            ) ?? [earlier]),
            result,
          ],
          updatedAt: now,
        };
        hasBranchesRecord = true;
        tagLastUndoBatch(session.editor, step(takeOut, bringBack));
        set(
          known
            ? others.map((b) => (b.id === branchId ? next : b))
            : [...others, next],
        );
        return takeRecords();
      },
      withdraw() {
        withdrawn.set(resultId, segmentId);
        takeOut();
        return takeRecords();
      },
      putBack() {
        tagLastUndoBatch(session.editor, step(bringBack, takeOut));
        takeOut();
        return takeRecords();
      },
    });
  };

  const discardUnreadable = (): ResultAsync<void, PassageError> =>
    whenReady(() => {
      if (session.readOnly) return fail({ kind: "read_only" });
      const deletes: Array<ResultAsync<void, PassageError>> = [];
      if (unreadableBeats !== undefined) {
        deletes.push(
          session.connection
            .run((storage) =>
              storage.annotations.delete(
                beatsAnnotationId(session.documentId),
                command("discardUnreadable"),
              ),
            )
            .mapErr(
              (error): PassageError => ({
                kind: "storage",
                message: describeStorageError(error),
              }),
            ),
        );
      }
      if (unreadableBranches !== undefined) {
        deletes.push(
          session.connection
            .run((storage) =>
              storage.annotations.delete(
                branchesAnnotationId(session.documentId),
                command("discardUnreadable"),
              ),
            )
            .mapErr(
              (error): PassageError => ({
                kind: "storage",
                message: describeStorageError(error),
              }),
            ),
        );
      }
      return ResultAsync.combine(deletes).map(() => {
        if (unreadableBeats !== undefined) {
          unreadableBeats = undefined;
          hasBeatsRecord = false;
          beatsData = EMPTY_BEATS;
        }
        if (unreadableBranches !== undefined) {
          unreadableBranches = undefined;
          hasBranchesRecord = false;
          branchesData = EMPTY_BRANCHES;
        }
        emit();
        return undefined;
      });
    });

  const focusBlock = (blockId: string) => {
    const idx = findTopBlockIndex(session, blockId);
    if (idx === -1) return;
    const start = session.editor.api.start([idx]);
    if (!start) return;
    session.editor.tf.select(start);
    try {
      session.editor.tf.focus();
    } catch {
      // Headless / detached DOM in tests.
    }
  };

  return {
    session,
    state: store,
    ready: () => initialLoad,
    flush: async () => {
      await initialLoad;
      await pendingPersist;
      refreshReadings();
      if (readingsDirty) await session.flush();
      if (pendingDirtyBeats || pendingDirtyBranches) {
        const writeBeats = pendingDirtyBeats;
        const writeBranches = pendingDirtyBranches;
        pendingDirtyBeats = false;
        pendingDirtyBranches = false;
        await persist({ beats: writeBeats, branches: writeBranches });
      }
      await session.flush();
    },
    discardUnreadable,
    createBeat,
    updateBeat,
    deleteBeat,
    restoreBeat,
    anchorBlocks,
    anchorSelection,
    reorderBeats,
    moveBeat,
    repairOrder,
    branchSelection,
    branchBlocks,
    branchInline,
    branchBeat,
    draftAlternative,
    saveDraft,
    addAlternative,
    updateAlternative,
    switchAlternative,
    restoreOriginal,
    deleteAlternative,
    restoreAlternative,
    removeBranch,
    offerRewrite,
    regeneration,
    focusBlock,
  };
}

/** Convenience helper for UI previews: returns plain text of blocks anchored to a beat. */
export function beatAnchoredBlocks(
  state: PassagesState,
  beatId: string,
): TopBlock[] {
  return state.liveBlocks.filter((block) => state.anchors[block.id] === beatId);
}

/** Convenience helper for describing a selection target in apparatus copy. */
export function describeSelectionTarget(
  target: SelectionTarget | null,
  liveBlocks: readonly TopBlock[],
): string {
  if (!target) return "";
  if (target.kind === "inline") {
    const snippet = target.selectedText.trim();
    return snippet.length > 36 ? `“${snippet.slice(0, 35)}…”` : `“${snippet}”`;
  }
  if (target.blockIds.length === 1) {
    const block = liveBlocks.find((b) => b.id === target.blockIds[0]);
    const text = block ? topBlockText(block).trim() : "";
    if (!text) return "current block";
    return text.length > 36 ? `“${text.slice(0, 35)}…”` : `“${text}”`;
  }
  return `${target.blockIds.length} blocks`;
}
