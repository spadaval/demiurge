/**
 * `<Passages session={session} />`: optional per-document beat outline and
 * passage alternatives (branching) in Night Edition apparatus grammar.
 *
 * Self-contained: requires only a `DocumentSession`, works for both scenes and
 * World Wiki articles, persists exclusively through `StorageAdapter.annotations`
 * (never `localStorage`), keeps only active prose in the Plate document tree,
 * and preserves full formatting across switching, editing, undo/redo, reload
 * and world-file export.
 */

import type { ResultAsync } from "neverthrow";
import type { Value } from "platejs";
import { Plate, PlateContent } from "platejs/react";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { canonicalize } from "~/content/canonicalize";
import {
  type Inline,
  type Text,
  type TopBlock,
  validateDocument,
} from "~/content/schema";
import { createDocumentEditor } from "~/editor/document-editor";
import type { DocumentSession } from "~/workspace/document-session";
import { useReloadGuard } from "~/workspace/reload-guard";
import { Chevron } from "./chevron";
import {
  beatAnchoredBlocks,
  describeSelectionTarget,
  getPassagesController,
  type OfferRewriteOptions,
  type OfferRewriteResult,
  offerRewriteAlternative,
  type PassagesController,
  type PassagesState,
  type RewriteTarget,
} from "./passages-controller";
import {
  type AlternativeSource,
  type Beat,
  type BeatInput,
  type BeatPatch,
  type BlockBranchVersion,
  type BranchVersion,
  type InlineBranchVersion,
  isInlineLink,
  isTextTopBlock,
  normalizeInlines,
  type PassageBranch,
  type PassageError,
} from "./passages-model";
import "./passages.css";

export {
  getPassagesController,
  offerRewriteAlternative,
  type AlternativeSource,
  type Beat,
  type BeatInput,
  type BeatPatch,
  type BranchVersion,
  type OfferRewriteOptions,
  type OfferRewriteResult,
  type PassageBranch,
  type PassageError,
  type PassagesController,
  type PassagesState,
  type RewriteTarget,
};

function describePassageError(error: PassageError): string {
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
      return error.reason;
    case "not_found":
      return `Could not find ${error.entity} "${error.id}".`;
    case "storage":
      return `Could not save passage data: ${error.message}`;
  }
}

function useControllerState(controller: PassagesController): PassagesState {
  return useSyncExternalStore(controller.state.subscribe, controller.state.get);
}

/**
 * Per-document optional beat outline and passage branching apparatus.
 * Mount inside a scene sheet or World Wiki article prose section.
 */
export function Passages({ session }: { readonly session: DocumentSession }) {
  const controller = useMemo(() => getPassagesController(session), [session]);
  const state = useControllerState(controller);
  const [beatsOpen, setBeatsOpen] = useState(false);
  const [branchesOpen, setBranchesOpen] = useState(false);
  const [addingBeat, setAddingBeat] = useState(false);
  const [expandedBeats, setExpandedBeats] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [editingBeatId, setEditingBeatId] = useState<string | null>(null);
  const [editingVersion, setEditingVersion] = useState<{
    readonly branchId: string;
    readonly versionId: string;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Automatically reveal Alternatives if an external caller (e.g. a generated
  // rewrite helper) adds a branch while this view is mounted.
  const prevBranchCount = useRef(state.branches.length);
  useEffect(() => {
    if (state.branches.length > prevBranchCount.current) {
      setBranchesOpen(true);
    }
    prevBranchCount.current = state.branches.length;
  }, [state.branches.length]);

  const readOnly = session.readOnly;
  const beatsCount = state.beats.length;
  const branchesCount = state.branches.length;
  const selectionLabel = describeSelectionTarget(
    state.selection,
    state.liveBlocks,
  );

  const runAction = async (
    action: () => ResultAsync<unknown, PassageError>,
  ): Promise<boolean> => {
    setNotice(null);
    const result = await action();
    if (result.isErr()) {
      setNotice(describePassageError(result.error));
      return false;
    }
    return true;
  };

  const toggleBeat = (beatId: string) => {
    setExpandedBeats((prev) => {
      const next = new Set(prev);
      if (next.has(beatId)) next.delete(beatId);
      else next.add(beatId);
      return next;
    });
  };

  const allBeatsExpanded =
    beatsCount > 0 && state.beats.every((beat) => expandedBeats.has(beat.id));

  const toggleAllBeats = () => {
    if (allBeatsExpanded) {
      setExpandedBeats(new Set());
    } else {
      setExpandedBeats(new Set(state.beats.map((b) => b.id)));
    }
  };

  const handleBranchSelection = async () => {
    setNotice(null);
    const res = await controller.branchSelection({ activate: true });
    if (res.isErr()) {
      setNotice(describePassageError(res.error));
      return;
    }
    setBranchesOpen(true);
    setEditingVersion({
      branchId: res.value.branchId,
      versionId: res.value.versionId,
    });
  };

  const handleBranchBeat = async (beatId: string) => {
    setNotice(null);
    const res = await controller.branchBeat(beatId, { activate: true });
    if (res.isErr()) {
      setNotice(describePassageError(res.error));
      return;
    }
    setBranchesOpen(true);
    setEditingVersion({
      branchId: res.value.branchId,
      versionId: res.value.versionId,
    });
  };

  const beatNamesById = useMemo(
    () => new Map(state.beats.map((beat) => [beat.id, beat.name])),
    [state.beats],
  );

  return (
    <section
      className="passages"
      aria-label="Beat outline and passage alternatives"
    >
      <div className="passages-bar">
        <div className="passages-toggles">
          <button
            type="button"
            className="passages-toggle"
            aria-expanded={beatsOpen}
            onClick={() => setBeatsOpen((open) => !open)}
          >
            <Chevron />
            <span>Beats</span>
            {beatsCount > 0 && (
              <span className="passages-count">· {beatsCount}</span>
            )}
          </button>
          <button
            type="button"
            className="passages-toggle"
            aria-expanded={branchesOpen}
            onClick={() => setBranchesOpen((open) => !open)}
          >
            <Chevron />
            <span>Alternatives</span>
            {branchesCount > 0 && (
              <span className="passages-count">· {branchesCount}</span>
            )}
          </button>
        </div>

        {!readOnly && (
          <div className="passages-actions">
            <button
              type="button"
              className="passages-action"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setBeatsOpen(true);
                setAddingBeat(true);
                setNotice(null);
              }}
            >
              + Beat
            </button>
            <button
              type="button"
              className="passages-action"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => void handleBranchSelection()}
              title={
                selectionLabel
                  ? `Create an editable alternative for ${selectionLabel}`
                  : "Create an editable alternative for the current passage"
              }
            >
              {state.selection?.kind === "inline"
                ? "Branch selection"
                : "Branch passage"}
            </button>
          </div>
        )}
      </div>

      {state.error !== null && (
        <div className="passages-problem" role="alert">
          <span>Could not load passage data: {state.error}</span>
        </div>
      )}

      {state.unreadable !== null && (
        <div className="passages-problem" role="alert">
          <span>
            Stored passage data could not be read (
            {state.unreadable.beats ?? state.unreadable.branches}). Your prose
            remains editable.
          </span>
          {!readOnly && (
            <button
              type="button"
              className="passages-action passages-action-strong"
              onClick={() =>
                void runAction(() => controller.discardUnreadable())
              }
            >
              Discard unreadable passage data
            </button>
          )}
        </div>
      )}

      {notice !== null && (
        <div className="passages-problem" role="alert">
          <span>{notice}</span>
          <button
            type="button"
            className="passages-action passages-action-muted"
            onClick={() => setNotice(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {beatsOpen && (
        <section className="passages-section" aria-label="Beat outline">
          <div className="passages-section-head">
            <h2 className="passages-label">Beat outline</h2>
            <div className="passages-actions">
              {beatsCount > 1 && (
                <button
                  type="button"
                  className="passages-action passages-action-muted"
                  onClick={toggleAllBeats}
                >
                  {allBeatsExpanded ? "Collapse all" : "Expand all"}
                </button>
              )}
              {!readOnly && !addingBeat && (
                <button
                  type="button"
                  className="passages-action"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => setAddingBeat(true)}
                >
                  + Add beat
                </button>
              )}
            </div>
          </div>

          {state.problems.outOfOrder && (
            <output className="passages-order-warning">
              <span>
                Anchored prose is out of beat order in the manuscript.
              </span>
              {!readOnly && (
                <button
                  type="button"
                  className="passages-action passages-action-strong"
                  onClick={() => void runAction(() => controller.repairOrder())}
                >
                  Align prose to beats
                </button>
              )}
            </output>
          )}

          {addingBeat && !readOnly && (
            <BeatForm
              mode="create"
              selectionLabel={selectionLabel}
              hasSelection={state.selection !== null}
              onCancel={() => setAddingBeat(false)}
              onSubmit={async (input, anchorCurrent) => {
                const blockIds =
                  anchorCurrent && state.selection
                    ? state.selection.kind === "inline"
                      ? [state.selection.blockId]
                      : state.selection.blockIds
                    : undefined;
                const res = await controller.createBeat(input, blockIds);
                if (res.isErr()) {
                  setNotice(describePassageError(res.error));
                  return;
                }
                setAddingBeat(false);
                setExpandedBeats((prev) => new Set([...prev, res.value.id]));
              }}
            />
          )}

          {beatsCount === 0 && !addingBeat ? (
            <p className="passages-empty">
              No beats in this document yet. Add a beat to outline purpose,
              reveals and anchor prose.
            </p>
          ) : (
            <ol className="passages-beat-list">
              {state.beats.map((beat, index) => {
                const expanded = expandedBeats.has(beat.id);
                const anchoredBlocks = beatAnchoredBlocks(state, beat.id);
                const editing = editingBeatId === beat.id;
                return (
                  <li
                    key={beat.id}
                    className="passages-beat"
                    data-beat-id={beat.id}
                  >
                    <div className="passages-beat-head">
                      <button
                        type="button"
                        className="passages-beat-trigger"
                        aria-expanded={expanded}
                        onClick={() => toggleBeat(beat.id)}
                      >
                        <Chevron />
                        <span className="passages-beat-num">{index + 1}</span>
                        <span className="passages-beat-name">{beat.name}</span>
                        {anchoredBlocks.length > 0 && (
                          <span className="passages-beat-meta">
                            · {anchoredBlocks.length}{" "}
                            {anchoredBlocks.length === 1 ? "block" : "blocks"}
                          </span>
                        )}
                      </button>

                      {!readOnly && (
                        <div className="passages-beat-controls">
                          <button
                            type="button"
                            className="passages-reorder-btn"
                            aria-label={`Move beat ${beat.name} up`}
                            disabled={index === 0}
                            onClick={() =>
                              void runAction(() =>
                                controller.moveBeat(beat.id, "up"),
                              )
                            }
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="passages-reorder-btn"
                            aria-label={`Move beat ${beat.name} down`}
                            disabled={index === state.beats.length - 1}
                            onClick={() =>
                              void runAction(() =>
                                controller.moveBeat(beat.id, "down"),
                              )
                            }
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            className="passages-action"
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() =>
                              void runAction(() =>
                                controller.anchorSelection(beat.id),
                              )
                            }
                          >
                            Anchor selection
                          </button>
                          {anchoredBlocks.length > 0 && (
                            <button
                              type="button"
                              className="passages-action"
                              onClick={() => void handleBranchBeat(beat.id)}
                            >
                              Branch beat
                            </button>
                          )}
                          <button
                            type="button"
                            className="passages-action passages-action-muted"
                            onClick={() => {
                              setExpandedBeats(
                                (prev) => new Set([...prev, beat.id]),
                              );
                              setEditingBeatId(editing ? null : beat.id);
                            }}
                          >
                            {editing ? "Close" : "Edit"}
                          </button>
                          <button
                            type="button"
                            className="passages-action passages-action-muted"
                            onClick={() => {
                              if (editingBeatId === beat.id) {
                                setEditingBeatId(null);
                              }
                              void runAction(() =>
                                controller.deleteBeat(beat.id),
                              );
                            }}
                          >
                            Remove
                          </button>
                        </div>
                      )}
                    </div>

                    {expanded && (
                      <div className="passages-beat-body">
                        {editing && !readOnly ? (
                          <BeatForm
                            mode="edit"
                            initial={beat}
                            selectionLabel=""
                            hasSelection={false}
                            onCancel={() => setEditingBeatId(null)}
                            onSubmit={async (patch) => {
                              const ok = await runAction(() =>
                                controller.updateBeat(beat.id, patch),
                              );
                              if (ok) setEditingBeatId(null);
                            }}
                          />
                        ) : (
                          <BeatDetails beat={beat} />
                        )}

                        <div className="passages-beat-prose">
                          <div className="passages-beat-prose-head">
                            <span className="passages-label">
                              Anchored prose
                            </span>
                          </div>
                          {anchoredBlocks.length === 0 ? (
                            <p className="passages-empty">
                              No prose anchored to this beat yet.
                            </p>
                          ) : (
                            <ul className="passages-beat-prose-list">
                              {anchoredBlocks.map((block) => (
                                <li
                                  key={block.id}
                                  className="passages-beat-prose-item"
                                  data-anchored-block-id={block.id}
                                >
                                  <button
                                    type="button"
                                    className="passages-prose-jump"
                                    onClick={() =>
                                      controller.focusBlock(block.id)
                                    }
                                    title="Jump to this block in the manuscript"
                                  >
                                    <div className="passages-excerpt">
                                      <FormattedBlock block={block} />
                                    </div>
                                  </button>
                                  {!readOnly && (
                                    <button
                                      type="button"
                                      className="passages-action passages-action-muted"
                                      onClick={() =>
                                        void runAction(() =>
                                          controller.anchorBlocks(
                                            [block.id],
                                            null,
                                          ),
                                        )
                                      }
                                    >
                                      Unanchor
                                    </button>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      )}

      {branchesOpen && (
        <section className="passages-section" aria-label="Passage alternatives">
          <div className="passages-section-head">
            <h2 className="passages-label">Passage alternatives</h2>
            {!readOnly && (
              <button
                type="button"
                className="passages-action"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => void handleBranchSelection()}
              >
                + Branch selection
              </button>
            )}
          </div>

          {branchesCount === 0 ? (
            <p className="passages-empty">
              No alternatives yet. Select prose in the manuscript and choose
              Branch to explore rewrites while keeping the original.
            </p>
          ) : (
            <div className="passages-branch-list">
              {state.branches.map((branch) => {
                const activeVersion = branch.versions.find(
                  (v) => v.id === branch.activeVersionId,
                );
                const onOriginal =
                  branch.activeVersionId === branch.originalVersionId;
                const scopeTitle = describeBranchScope(branch, beatNamesById);
                return (
                  <article
                    key={branch.id}
                    className="passages-branch"
                    data-branch-id={branch.id}
                    aria-label={scopeTitle}
                  >
                    <header className="passages-branch-head">
                      <div className="passages-branch-title">
                        <span className="passages-branch-scope">
                          {scopeTitle}
                        </span>
                        {activeVersion && (
                          <span className="passages-branch-active-label">
                            Active: {activeVersion.label}
                          </span>
                        )}
                      </div>

                      {!readOnly && (
                        <div className="passages-actions">
                          <button
                            type="button"
                            className="passages-action"
                            onClick={async () => {
                              setNotice(null);
                              const res = await controller.addAlternative(
                                branch.id,
                                { activate: false },
                              );
                              if (res.isErr()) {
                                setNotice(describePassageError(res.error));
                                return;
                              }
                              setEditingVersion({
                                branchId: branch.id,
                                versionId: res.value.versionId,
                              });
                            }}
                          >
                            + Alternative
                          </button>
                          {!onOriginal && (
                            <button
                              type="button"
                              className="passages-action passages-action-strong"
                              onClick={() =>
                                void runAction(() =>
                                  controller.restoreOriginal(branch.id),
                                )
                              }
                            >
                              Restore original
                            </button>
                          )}
                          <button
                            type="button"
                            className="passages-action passages-action-muted"
                            onClick={() => {
                              if (editingVersion?.branchId === branch.id) {
                                setEditingVersion(null);
                              }
                              void runAction(() =>
                                controller.removeBranch(branch.id),
                              );
                            }}
                          >
                            Keep active & close
                          </button>
                        </div>
                      )}
                    </header>

                    <ul className="passages-version-list">
                      {branch.versions.map((version) => {
                        const isActive = branch.activeVersionId === version.id;
                        const isEditing =
                          editingVersion?.branchId === branch.id &&
                          editingVersion.versionId === version.id;
                        return (
                          <li
                            key={version.id}
                            className="passages-version"
                            data-version-id={version.id}
                            data-active={isActive ? "true" : "false"}
                          >
                            <div className="passages-version-head">
                              <div className="passages-version-meta">
                                <span className="passages-version-label">
                                  {version.label}
                                </span>
                                {version.isOriginal && (
                                  <span className="passages-version-badge">
                                    Preserved
                                  </span>
                                )}
                                {isActive && (
                                  <span className="passages-version-badge passages-version-badge-active">
                                    Active
                                  </span>
                                )}
                                {version.source.kind === "rewrite" && (
                                  <span className="passages-version-source">
                                    {version.source.model
                                      ? `Model · ${version.source.model}`
                                      : "Generated rewrite"}
                                    {version.source.prompt
                                      ? ` — ${version.source.prompt}`
                                      : ""}
                                  </span>
                                )}
                              </div>

                              {!readOnly && (
                                <div className="passages-version-actions">
                                  {!isActive && (
                                    <button
                                      type="button"
                                      className="passages-action passages-action-strong"
                                      onClick={() =>
                                        void runAction(() =>
                                          controller.switchAlternative(
                                            branch.id,
                                            version.id,
                                          ),
                                        )
                                      }
                                    >
                                      {version.isOriginal
                                        ? "Restore"
                                        : "Switch"}
                                    </button>
                                  )}
                                  {!version.isOriginal && (
                                    <button
                                      type="button"
                                      className="passages-action"
                                      onClick={() =>
                                        setEditingVersion(
                                          isEditing
                                            ? null
                                            : {
                                                branchId: branch.id,
                                                versionId: version.id,
                                              },
                                        )
                                      }
                                    >
                                      {isEditing ? "Cancel edit" : "Edit"}
                                    </button>
                                  )}
                                  {!version.isOriginal && (
                                    <button
                                      type="button"
                                      className="passages-action passages-action-muted"
                                      onClick={() => {
                                        if (isEditing) setEditingVersion(null);
                                        void runAction(() =>
                                          controller.deleteAlternative(
                                            branch.id,
                                            version.id,
                                          ),
                                        );
                                      }}
                                    >
                                      Delete
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>

                            {isEditing && !version.isOriginal ? (
                              <AlternativeEditor
                                branch={branch}
                                version={version}
                                onCancel={() => setEditingVersion(null)}
                                onSave={async (input) => {
                                  const ok = await runAction(() =>
                                    controller.updateAlternative(
                                      branch.id,
                                      version.id,
                                      input,
                                    ),
                                  );
                                  if (ok) setEditingVersion(null);
                                }}
                              />
                            ) : (
                              <div className="passages-excerpt">
                                <FormattedVersion version={version} />
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ Subcomponents

function describeBranchScope(
  branch: PassageBranch,
  beatNamesById: ReadonlyMap<string, string>,
): string {
  if (branch.kind === "inline") {
    return "Selection";
  }
  if (branch.scope.beatId !== undefined) {
    const beatName = beatNamesById.get(branch.scope.beatId);
    if (beatName !== undefined) return `Beat · ${beatName}`;
  }
  const count = branch.scope.blockIds.length;
  return count === 1 ? "Passage · 1 block" : `Passage · ${count} blocks`;
}

function BeatDetails({ beat }: { readonly beat: Beat }) {
  const hasFields =
    beat.summary !== "" ||
    beat.purpose !== "" ||
    beat.learns !== "" ||
    beat.holdsBack !== "";
  if (!hasFields) return null;
  return (
    <dl className="passages-beat-dl">
      {beat.summary !== "" && (
        <div className="passages-beat-dl-item passages-beat-dl-wide">
          <dt>Summary</dt>
          <dd>{beat.summary}</dd>
        </div>
      )}
      {beat.purpose !== "" && (
        <div className="passages-beat-dl-item passages-beat-dl-wide">
          <dt>Narrative purpose</dt>
          <dd>{beat.purpose}</dd>
        </div>
      )}
      {beat.learns !== "" && (
        <div className="passages-beat-dl-item">
          <dt>Reader learns</dt>
          <dd>{beat.learns}</dd>
        </div>
      )}
      {beat.holdsBack !== "" && (
        <div className="passages-beat-dl-item">
          <dt>Holds back</dt>
          <dd>{beat.holdsBack}</dd>
        </div>
      )}
    </dl>
  );
}

function BeatForm({
  mode,
  initial,
  selectionLabel,
  hasSelection,
  onSubmit,
  onCancel,
}: {
  readonly mode: "create" | "edit";
  readonly initial?: Beat;
  readonly selectionLabel: string;
  readonly hasSelection: boolean;
  readonly onSubmit: (
    input: BeatInput,
    anchorCurrent: boolean,
  ) => Promise<void>;
  readonly onCancel: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [summary, setSummary] = useState(initial?.summary ?? "");
  const [purpose, setPurpose] = useState(initial?.purpose ?? "");
  const [learns, setLearns] = useState(initial?.learns ?? "");
  const [holdsBack, setHoldsBack] = useState(initial?.holdsBack ?? "");
  const [anchorCurrent, setAnchorCurrent] = useState(hasSelection);
  useReloadGuard(
    name !== (initial?.name ?? "") ||
      summary !== (initial?.summary ?? "") ||
      purpose !== (initial?.purpose ?? "") ||
      learns !== (initial?.learns ?? "") ||
      holdsBack !== (initial?.holdsBack ?? "")
      ? "Save or cancel the beat in Outline & versions before reloading."
      : null,
  );

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void onSubmit(
      { name, summary, purpose, learns, holdsBack },
      mode === "create" && anchorCurrent,
    );
  };

  return (
    <form className="passages-form" onSubmit={handleSubmit}>
      <div className="passages-field">
        <label htmlFor={`beat-name-${mode}`}>Beat name</label>
        <input
          id={`beat-name-${mode}`}
          className="passages-input"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="e.g. Arrival at the pier"
          required
        />
      </div>

      <div className="passages-field">
        <label htmlFor={`beat-summary-${mode}`}>Summary</label>
        <textarea
          id={`beat-summary-${mode}`}
          className="passages-textarea"
          value={summary}
          onChange={(event) => setSummary(event.target.value)}
          placeholder="What happens in this beat"
        />
      </div>

      <div className="passages-field">
        <label htmlFor={`beat-purpose-${mode}`}>Narrative purpose</label>
        <input
          id={`beat-purpose-${mode}`}
          className="passages-input"
          value={purpose}
          onChange={(event) => setPurpose(event.target.value)}
          placeholder="Why this beat earns its place"
        />
      </div>

      <div className="passages-field-grid">
        <div className="passages-field">
          <label htmlFor={`beat-learns-${mode}`}>Reader learns</label>
          <textarea
            id={`beat-learns-${mode}`}
            className="passages-textarea"
            value={learns}
            onChange={(event) => setLearns(event.target.value)}
            placeholder="Facts or shifts revealed here"
          />
        </div>
        <div className="passages-field">
          <label htmlFor={`beat-holds-${mode}`}>Holds back</label>
          <textarea
            id={`beat-holds-${mode}`}
            className="passages-textarea"
            value={holdsBack}
            onChange={(event) => setHoldsBack(event.target.value)}
            placeholder="What remains concealed for later"
          />
        </div>
      </div>

      {mode === "create" && hasSelection && (
        <label className="passages-checkbox">
          <input
            type="checkbox"
            checked={anchorCurrent}
            onChange={(event) => setAnchorCurrent(event.target.checked)}
          />
          <span>
            Anchor selected prose
            {selectionLabel ? ` (${selectionLabel})` : ""}
          </span>
        </label>
      )}

      <div className="passages-form-actions">
        <button type="submit" className="button button-primary">
          {mode === "create" ? "Add beat" : "Save beat"}
        </button>
        <button
          type="button"
          className="passages-action passages-action-muted"
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

/**
 * Independent rich Plate editor for editing an alternative version without
 * touching the original version or losing any marks, links, or block types.
 */
function AlternativeEditor({
  branch,
  version,
  onSave,
  onCancel,
}: {
  readonly branch: PassageBranch;
  readonly version: BranchVersion;
  readonly onSave: (input: {
    readonly label: string;
    readonly blocks?: readonly TopBlock[];
    readonly inlines?: readonly Inline[];
  }) => Promise<void>;
  readonly onCancel: () => void;
}) {
  // A manuscript edit can refresh this version while its independent
  // editor is open. Keep both texts until the writer can reconcile them.
  const [opened] = useState(version);
  const stale = opened !== version;
  const [label, setLabel] = useState(opened.label);
  const editor = useMemo(() => {
    const initialValue: Value =
      branch.kind === "blocks"
        ? (structuredClone(
            (opened as BlockBranchVersion).blocks,
          ) as unknown as Value)
        : ([
            {
              type: "p",
              id: "alt_inline_edit",
              children: structuredClone(
                (opened as InlineBranchVersion).inlines,
              ),
            },
          ] as unknown as Value);
    return createDocumentEditor(initialValue, { readOnly: false });
  }, [branch.kind, opened]);

  const original = useMemo(() => JSON.stringify(editor.children), [editor]);
  useReloadGuard(() =>
    label !== opened.label || JSON.stringify(editor.children) !== original
      ? "Save or cancel the alternative in Outline & versions before reloading."
      : null,
  );

  const toggleMark = (mark: "bold" | "italic" | "strikethrough" | "code") => {
    editor.tf.toggleMark(mark);
  };

  const handleSave = () => {
    if (stale) return;
    const validated = validateDocument(canonicalize(editor.children));
    if (validated.isErr()) return;
    if (branch.kind === "blocks") {
      void onSave({ label, blocks: validated.value });
      return;
    }
    const merged: Inline[] = [];
    validated.value.forEach((block, index) => {
      if (index > 0) merged.push({ text: " " });
      if (isTextTopBlock(block)) {
        merged.push(...block.children);
      }
    });
    void onSave({ label, inlines: normalizeInlines(merged) });
  };

  return (
    <div className="passages-alt-editor">
      <div className="passages-field">
        <label htmlFor={`alt-label-${version.id}`}>Alternative label</label>
        <input
          id={`alt-label-${version.id}`}
          className="passages-input"
          aria-label="Alternative label"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
      </div>

      <div
        className="passages-alt-toolbar"
        role="toolbar"
        aria-label="Formatting"
      >
        <button
          type="button"
          className="passages-mark-btn"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => toggleMark("bold")}
        >
          Bold
        </button>
        <button
          type="button"
          className="passages-mark-btn"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => toggleMark("italic")}
        >
          Italic
        </button>
        <button
          type="button"
          className="passages-mark-btn"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => toggleMark("strikethrough")}
        >
          Strike
        </button>
        <button
          type="button"
          className="passages-mark-btn"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => toggleMark("code")}
        >
          Code
        </button>
      </div>

      <Plate editor={editor}>
        <PlateContent
          className="passages-alt-surface"
          aria-label={`Edit ${version.label}`}
          placeholder="Write this alternative…"
        />
      </Plate>

      {stale && (
        <p role="alert">
          This reading changed in the manuscript. Copy any edits here, then
          reopen the version to edit the current text.
        </p>
      )}
      <div className="passages-form-actions">
        <button
          type="button"
          className="button button-primary"
          onClick={handleSave}
          disabled={stale}
        >
          Save alternative
        </button>
        <button
          type="button"
          className="passages-action passages-action-muted"
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Formatted excerpts

function renderLeaf(leaf: Text, key: string): ReactNode {
  let content: ReactNode = leaf.text;
  if (leaf.code) content = <code>{content}</code>;
  if (leaf.strikethrough) content = <s>{content}</s>;
  if (leaf.italic) content = <em>{content}</em>;
  if (leaf.bold) content = <strong>{content}</strong>;
  return <span key={key}>{content}</span>;
}

export function FormattedInlines({
  inlines,
}: {
  readonly inlines: readonly Inline[];
}) {
  return (
    <>
      {inlines.map((node, index) => {
        const key = `${index}-${isInlineLink(node) ? node.url : node.text.slice(0, 12)}`;
        if (isInlineLink(node)) {
          return (
            <span
              key={key}
              className="passages-excerpt-link"
              data-url={node.url}
            >
              {node.children.map((leaf, leafIdx) =>
                renderLeaf(leaf, `${key}-${leafIdx}`),
              )}
            </span>
          );
        }
        return renderLeaf(node, key);
      })}
    </>
  );
}

export function FormattedBlock({ block }: { readonly block: TopBlock }) {
  switch (block.type) {
    case "hr":
      return <hr className="passages-excerpt-hr" />;
    case "placeholder":
      return <p>{block.children[0].text}</p>;
    case "ai_segment":
      return (
        <div>
          {block.children.map((child) => (
            <FormattedBlock key={child.id} block={child} />
          ))}
        </div>
      );
    case "h1":
      return (
        <h1>
          <FormattedInlines inlines={block.children} />
        </h1>
      );
    case "h2":
      return (
        <h2>
          <FormattedInlines inlines={block.children} />
        </h2>
      );
    case "h3":
      return (
        <h3>
          <FormattedInlines inlines={block.children} />
        </h3>
      );
    case "blockquote":
      return (
        <blockquote>
          <FormattedInlines inlines={block.children} />
        </blockquote>
      );
    case "p": {
      const prefix =
        block.listStyleType === "disc"
          ? "• "
          : block.listStyleType === "decimal"
            ? "1. "
            : "";
      return (
        <p
          style={
            block.indent !== undefined
              ? { paddingLeft: `${(block.indent - 1) * 14}px` }
              : undefined
          }
        >
          {prefix}
          <FormattedInlines inlines={block.children} />
        </p>
      );
    }
  }
}

function FormattedVersion({ version }: { readonly version: BranchVersion }) {
  if ("blocks" in version) {
    return (
      <>
        {version.blocks.map((block) => (
          <FormattedBlock key={block.id} block={block} />
        ))}
      </>
    );
  }
  return (
    <p>
      <FormattedInlines inlines={version.inlines} />
    </p>
  );
}
