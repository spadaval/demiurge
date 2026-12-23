/**
 * `<Passages session={session} />`: optional per-document beat outline and
 * passage alternatives (branching).
 *
 * Self-contained: requires only a `DocumentSession`, works for both scenes and
 * World Wiki articles, persists exclusively through `StorageAdapter.annotations`
 * (never `localStorage`), keeps only active prose in the Plate document tree,
 * and preserves full formatting across switching, editing, undo/redo, reload
 * and world-file export.
 */

import {
  ArrowDown,
  ArrowUp,
  Bold,
  Check,
  Code,
  Columns2,
  Italic,
  Pencil,
  Plus,
  Strikethrough,
  TextCursorInput,
  Trash2,
  X,
} from "lucide-react";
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
import { createStore, type WritableStore } from "~/workspace/store";
import {
  alternativeBranch,
  type OpenAlternative,
  openAlternative,
} from "./alternative-work";
import {
  type BeatDraft,
  type BeatWork,
  beatDraft,
  beatEditDirty,
  NO_BEATS,
} from "./beat-work";
import { Chevron } from "./chevron";
import { dropIndex, useRowDrag } from "./drag";
import { useStore } from "./hooks";
import {
  MenuButton,
  type MenuItem,
  menuItems,
  SEPARATOR,
  useMenu,
} from "./menu";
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
  type BranchVersion,
  isInlineLink,
  isTextTopBlock,
  normalizeInlines,
  type PassageBranch,
  type PassageError,
} from "./passages-model";
import { ToolTitle } from "./tool-panel";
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
      return `Not saved. ${error.message}`;
  }
}

function useControllerState(controller: PassagesController): PassagesState {
  return useSyncExternalStore(controller.state.subscribe, controller.state.get);
}

/**
 * Per-document optional beat outline and passage branching apparatus.
 * Mount inside a scene sheet or World Wiki article prose section.
 */
export function Passages({
  session,
  work,
  beats,
  branching = false,
  onBranch,
}: {
  readonly session: DocumentSession;
  /** Where the alternative being written is kept; here, if nowhere else. */
  readonly work?: WritableStore<OpenAlternative | null>;
  /** The same for the beat forms. */
  readonly beats?: WritableStore<BeatWork>;
  /** Asked for by the selection toolbar's Branch: branch what is selected. */
  readonly branching?: boolean;
  /** `branching` was taken up. */
  readonly onBranch?: () => void;
}) {
  const controller = useMemo(() => getPassagesController(session), [session]);
  const state = useControllerState(controller);
  const [ownBeats] = useState(() => createStore(NO_BEATS));
  const beatForms = beats ?? ownBeats;
  const { adding: newBeat, editing: editedBeat } = useStore(beatForms);
  const [expandedBeats, setExpandedBeats] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const setNewBeat = (adding: BeatDraft | null) =>
    beatForms.set({ ...beatForms.get(), adding });
  const setEditedBeat = (editing: BeatWork["editing"]) =>
    beatForms.set({ ...beatForms.get(), editing });
  const [ownWork] = useState(() => createStore<OpenAlternative | null>(null));
  const kept = work ?? ownWork;
  const open = useStore(kept);
  const [notice, setNotice] = useState<string | null>(null);
  const [undo, setUndo] = useState<{
    readonly text: string;
    readonly run: () => ResultAsync<void, PassageError>;
  } | null>(null);
  /** The passage whose other versions are about to be let go. */
  const [closingBranch, setClosingBranch] = useState<string | null>(null);
  const menu = useMenu();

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
    setUndo(null);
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

  /**
   * Whether words not saved yet stand in the way, of anything or of what
   * would remove `branchId`. One alternative is open at a time.
   */
  const writing = (branchId?: string): boolean => {
    const now = kept.get();
    if (
      !(now?.dirty || now?.saving) ||
      (branchId !== undefined && alternativeBranch(now) !== branchId)
    )
      return false;
    setNotice("Save or cancel the alternative you’re writing first.");
    return true;
  };
  /** Closes the open alternative of a branch that is about to go. */
  const letGo = (branchId: string) => {
    const now = kept.get();
    if (now && alternativeBranch(now) === branchId) kept.set(null);
  };
  /** Opens an alternative to write. It is made when it is saved. */
  const startDraft = async (target: RewriteTarget) => {
    setNotice(null);
    if (writing()) return;
    const res = await controller.draftAlternative(target);
    if (res.isErr()) {
      setNotice(describePassageError(res.error));
      return;
    }
    if (writing()) return;
    kept.set(
      openAlternative({ kind: "new", draft: res.value }, res.value.version),
    );
  };
  const root = useRef<HTMLElement>(null);
  /**
   * Puts the caret in the open alternative. Left in the prose, the next words
   * typed would replace the passage itself.
   */
  const focusOpen = () =>
    requestAnimationFrame(() =>
      root.current
        ?.querySelector<HTMLElement>(".passages-alt-surface")
        ?.focus(),
    );
  /** The editor that had the focus is gone: back to the tool's button. */
  const settleFocus = () =>
    requestAnimationFrame(() => {
      if (document.activeElement !== document.body) return;
      root.current
        ?.closest(".document-tools")
        ?.querySelector<HTMLElement>('.document-toolbar [aria-expanded="true"]')
        ?.focus();
    });
  const openBranch = open && alternativeBranch(open);
  const itsBranch = state.branches.find((b) => b.id === openBranch);
  const itsVersion =
    open?.at.kind === "version"
      ? itsBranch?.versions.find(
          (v) => open.at.kind === "version" && v.id === open.at.versionId,
        )
      : undefined;
  /** What it was for has gone. Its words stay, to be copied. */
  const orphaned =
    open !== null &&
    state.status === "ready" &&
    (open.at.kind === "version"
      ? itsVersion === undefined
      : openBranch !== null && itsBranch === undefined);
  const editor = open && (
    <AlternativeEditor
      key={open.id}
      open={open}
      problem={
        orphaned
          ? "The version this belongs to is gone. Copy your words, then branch the passage again."
          : itsVersion !== undefined &&
              !open.saving &&
              JSON.stringify(itsVersion) !== JSON.stringify(open.known)
            ? "This reading changed in the manuscript. Copy any edits here, then reopen the version to edit the current text."
            : null
      }
      onChange={(change) => {
        const now = kept.get();
        if (now?.id === open.id) kept.set({ ...now, ...change });
      }}
      onCancel={() => {
        kept.set(null);
        setNotice(null);
        settleFocus();
      }}
      onSave={async (input) => {
        const { at, id } = open;
        /** What is kept now, while it is still this one. */
        const mine = () => {
          const now = kept.get();
          return now?.id === id ? now : null;
        };
        const now = mine();
        if (!now || now.saving) return;
        kept.set({ ...now, saving: true });
        const saved = await runAction(() =>
          at.kind === "new"
            ? controller.saveDraft(at.draft, input)
            : controller.updateAlternative(at.branchId, at.versionId, input),
        );
        const then = mine();
        if (!saved) {
          // The page may have the change and only its storage not.
          const known =
            at.kind === "version"
              ? controller.state
                  .get()
                  .branches.find((b) => b.id === at.branchId)
                  ?.versions.find((v) => v.id === at.versionId)
              : undefined;
          if (then)
            kept.set({ ...then, saving: false, known: known ?? then.known });
          return;
        }
        if (then) kept.set(null);
        settleFocus();
      }}
    />
  );

  const beatNamesById = useMemo(
    () => new Map(state.beats.map((beat) => [beat.id, beat.name])),
    [state.beats],
  );

  const branchSelection = () =>
    startDraft({ kind: "selection" }).then(focusOpen);
  const branch = useRef({ now: branchSelection, onBranch });
  branch.current = { now: branchSelection, onBranch };
  useEffect(() => {
    if (!branching) return;
    branch.current.onBranch?.();
    void branch.current.now();
  }, [branching]);

  const removeBeat = async (beat: Beat, index: number) => {
    const blockIds = beatAnchoredBlocks(state, beat.id).map((b) => b.id);
    if (editedBeat?.id === beat.id) setEditedBeat(null);
    if (await runAction(() => controller.deleteBeat(beat.id)))
      setUndo({
        text: `Removed “${beat.name}”.`,
        run: () => controller.restoreBeat(beat, index, blockIds),
      });
  };
  const removeVersion = async (
    branch: PassageBranch,
    version: BranchVersion,
    index: number,
  ) => {
    if (open?.at.kind === "version" && open.at.versionId === version.id) {
      if (writing()) return;
      kept.set(null);
    }
    if (
      await runAction(() => controller.deleteAlternative(branch.id, version.id))
    )
      setUndo({
        text: `Removed “${version.label}”.`,
        run: () => controller.restoreAlternative(branch.id, version, index),
      });
  };

  const beatMenu = (beat: Beat, index: number): MenuItem[] =>
    menuItems(
      {
        label: "Edit",
        icon: Pencil,
        run: () => {
          if (editedBeat?.id === beat.id) return;
          if (beatEditDirty(beatForms.get())) {
            setNotice("Save or cancel the beat you’re changing first.");
            return;
          }
          const from = beatDraft(beat);
          setExpandedBeats((prev) => new Set([...prev, beat.id]));
          setEditedBeat({ id: beat.id, from, draft: from });
        },
      },
      {
        label: "Anchor selected prose",
        icon: TextCursorInput,
        disabled: state.selection === null,
        run: () => void runAction(() => controller.anchorSelection(beat.id)),
      },
      beatAnchoredBlocks(state, beat.id).length > 0 && {
        label: "Branch its prose",
        icon: Columns2,
        run: () =>
          void startDraft({ kind: "beat", beatId: beat.id }).then(focusOpen),
      },
      SEPARATOR,
      {
        label: "Move up",
        icon: ArrowUp,
        disabled: index === 0,
        run: () => void runAction(() => controller.moveBeat(beat.id, "up")),
      },
      {
        label: "Move down",
        icon: ArrowDown,
        disabled: index === state.beats.length - 1,
        run: () => void runAction(() => controller.moveBeat(beat.id, "down")),
      },
      SEPARATOR,
      {
        label: "Remove",
        icon: Trash2,
        danger: true,
        run: () => void removeBeat(beat, index),
      },
    );
  const versionMenu = (
    branch: PassageBranch,
    version: BranchVersion,
    index: number,
  ): MenuItem[] =>
    version.isOriginal
      ? []
      : menuItems(
          {
            label: "Edit",
            icon: Pencil,
            run: () => {
              if (writing()) return;
              setNotice(null);
              kept.set(
                openAlternative(
                  {
                    kind: "version",
                    branchId: branch.id,
                    versionId: version.id,
                  },
                  version,
                ),
              );
              focusOpen();
            },
          },
          SEPARATOR,
          {
            label: "Remove",
            icon: Trash2,
            danger: true,
            run: () => void removeVersion(branch, version, index),
          },
        );

  const { drag, drop } = useRowDrag<string>();
  const moveBeatTo = (id: string, target: number, after: boolean) => {
    const order = state.beats.map((beat) => beat.id);
    const from = order.indexOf(id);
    if (from < 0) return;
    order.splice(from, 1);
    order.splice(dropIndex(from, target, after), 0, id);
    if (order.some((beat, i) => beat !== state.beats[i]?.id))
      void runAction(() => controller.reorderBeats(order));
  };

  return (
    <section className="passages tool" aria-label="Outline" ref={root}>
      <ToolTitle>Outline</ToolTitle>
      {state.error !== null && (
        <div className="tool-problem" role="alert">
          Could not load passage data: {state.error}
        </div>
      )}

      {state.unreadable !== null && (
        <div className="tool-problem" role="alert">
          <span>
            Stored passage data could not be read (
            {state.unreadable.beats ?? state.unreadable.branches}). Your prose
            remains editable.
          </span>
          {!readOnly && (
            <button
              type="button"
              className="text-action"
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
        <div className="tool-problem" role="alert">
          <span>{notice}</span>
          <button
            type="button"
            className="text-action"
            onClick={() => setNotice(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      <section className="tool-section" aria-label="Beats">
        <div className="tool-head">
          <h3>Beats</h3>
          {beatsCount > 0 && <span className="count">{beatsCount}</span>}
          {beatsCount > 1 && (
            <button
              type="button"
              className="text-action tool-quiet"
              onClick={toggleAllBeats}
            >
              {allBeatsExpanded ? "Collapse all" : "Expand all"}
            </button>
          )}
          {!readOnly && (
            <button
              type="button"
              className="icon-button"
              aria-label="Add beat"
              title="Add beat"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                if (!newBeat)
                  setNewBeat(beatDraft(undefined, state.selection !== null));
                setNotice(null);
              }}
            >
              <Plus size={16} aria-hidden="true" />
            </button>
          )}
        </div>

        {state.problems.outOfOrder && (
          <output className="tool-problem">
            <span>The prose is out of beat order.</span>
            {!readOnly && (
              <button
                type="button"
                className="text-action"
                onClick={() => void runAction(() => controller.repairOrder())}
              >
                Align prose to beats
              </button>
            )}
          </output>
        )}

        {newBeat && !readOnly && (
          <BeatForm
            mode="create"
            draft={newBeat}
            onChange={setNewBeat}
            selectionLabel={selectionLabel}
            hasSelection={state.selection !== null}
            onCancel={() => setNewBeat(null)}
            onSubmit={async ({ anchor, ...input }) => {
              const blockIds =
                anchor && state.selection
                  ? state.selection.kind === "inline"
                    ? [state.selection.blockId]
                    : state.selection.blockIds
                  : undefined;
              const res = await controller.createBeat(input, blockIds);
              if (res.isErr()) {
                setNotice(describePassageError(res.error));
                return;
              }
              setNewBeat(null);
              setExpandedBeats((prev) => new Set([...prev, res.value.id]));
            }}
          />
        )}

        {beatsCount === 0 && !newBeat ? (
          <p className="tool-empty">No beats yet.</p>
        ) : (
          <ol className="tool-list">
            {state.beats.map((beat, index) => {
              const editing = editedBeat?.id === beat.id ? editedBeat : null;
              const expanded = editing !== null || expandedBeats.has(beat.id);
              const anchoredBlocks = beatAnchoredBlocks(state, beat.id);
              return (
                <li key={beat.id} data-beat-id={beat.id}>
                  <div
                    className="tool-row"
                    {...(readOnly
                      ? {}
                      : {
                          ...menu.context(beat.name, () =>
                            beatMenu(beat, index),
                          ),
                          ...drag(beat.id),
                          ...drop("y", (id, after) =>
                            moveBeatTo(id, index, after),
                          ),
                        })}
                  >
                    <button
                      type="button"
                      className="tool-row-main"
                      aria-expanded={expanded}
                      onClick={() => toggleBeat(beat.id)}
                    >
                      <Chevron />
                      <span className="passages-beat-num">{index + 1}</span>
                      <span className="passages-beat-name">{beat.name}</span>
                    </button>
                    {!readOnly && (
                      <MenuButton
                        label={`Actions for ${beat.name}`}
                        items={() => beatMenu(beat, index)}
                      />
                    )}
                  </div>

                  {expanded && (
                    <div className="passages-beat-body">
                      {editing && !readOnly ? (
                        <BeatForm
                          mode="edit"
                          draft={editing.draft}
                          onChange={(draft) =>
                            setEditedBeat({ ...editing, draft })
                          }
                          selectionLabel=""
                          hasSelection={false}
                          onCancel={() => setEditedBeat(null)}
                          onSubmit={async ({ anchor: _, ...patch }) => {
                            const ok = await runAction(() =>
                              controller.updateBeat(beat.id, patch),
                            );
                            if (ok) setEditedBeat(null);
                          }}
                        />
                      ) : (
                        <BeatDetails beat={beat} />
                      )}
                      {anchoredBlocks.length === 0 ? (
                        <p className="tool-empty">No prose anchored.</p>
                      ) : (
                        <ul className="passages-anchored">
                          {anchoredBlocks.map((block) => (
                            <li
                              key={block.id}
                              data-anchored-block-id={block.id}
                            >
                              <button
                                type="button"
                                className="passages-excerpt"
                                onClick={() => controller.focusBlock(block.id)}
                                title="Go to this paragraph"
                              >
                                <FormattedBlock block={block} />
                              </button>
                              {!readOnly && (
                                <button
                                  type="button"
                                  className="icon-button"
                                  aria-label="Unanchor this paragraph"
                                  title="Unanchor"
                                  onClick={() =>
                                    void runAction(() =>
                                      controller.anchorBlocks([block.id], null),
                                    )
                                  }
                                >
                                  <X size={14} aria-hidden="true" />
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section className="tool-section" aria-label="Alternatives">
        <div className="tool-head">
          <h3>Alternatives</h3>
          {branchesCount > 0 && <span className="count">{branchesCount}</span>}
          {!readOnly && (
            <button
              type="button"
              className="icon-button"
              aria-label={
                state.selection?.kind === "inline"
                  ? "Branch selection"
                  : "Branch passage"
              }
              title={
                selectionLabel
                  ? `Write another version of ${selectionLabel}`
                  : "Select prose to write another version of it"
              }
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => void branchSelection()}
            >
              <Plus size={16} aria-hidden="true" />
            </button>
          )}
        </div>

        {(openBranch === null || orphaned) && editor}
        {branchesCount === 0
          ? open === null && (
              <p className="tool-empty">
                No alternatives yet. Select prose to branch it.
              </p>
            )
          : state.branches.map((branch) => {
              const scopeTitle = describeBranchScope(branch, beatNamesById);
              return (
                <article
                  key={branch.id}
                  className="passages-branch"
                  data-branch-id={branch.id}
                  aria-label={scopeTitle}
                >
                  <header className="tool-row">
                    <h4 className="tool-row-main">{scopeTitle}</h4>
                    {!readOnly && (
                      <MenuButton
                        label={`Actions for ${scopeTitle}`}
                        items={() => [
                          {
                            label: "New alternative",
                            icon: Plus,
                            run: () =>
                              void startDraft({
                                kind: "branch",
                                branchId: branch.id,
                              }).then(focusOpen),
                          },
                          SEPARATOR,
                          {
                            label: "Keep the current version only",
                            icon: Check,
                            danger: true,
                            run: () => {
                              if (!writing(branch.id))
                                setClosingBranch(branch.id);
                            },
                          },
                        ]}
                      />
                    )}
                  </header>
                  {closingBranch === branch.id && (
                    <fieldset className="tool-confirm">
                      <p>Let the other versions go? This can’t be undone.</p>
                      <div className="actions">
                        <button
                          type="button"
                          className="button button-small button-danger-solid"
                          // biome-ignore lint/a11y/noAutofocus: the confirmation replaces the menu that had focus
                          autoFocus
                          onClick={() => {
                            setClosingBranch(null);
                            if (writing(branch.id)) return;
                            letGo(branch.id);
                            void runAction(() =>
                              controller.removeBranch(branch.id),
                            );
                          }}
                        >
                          Let them go
                        </button>
                        <button
                          type="button"
                          className="button button-small button-ghost"
                          onClick={() => setClosingBranch(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </fieldset>
                  )}

                  <ul className="passages-versions">
                    {branch.versions.map((version, index) => {
                      const isActive = branch.activeVersionId === version.id;
                      const isEditing =
                        open?.at.kind === "version" &&
                        open.at.versionId === version.id;
                      return (
                        <li
                          key={version.id}
                          data-version-id={version.id}
                          data-active={isActive ? "true" : "false"}
                          {...(readOnly
                            ? {}
                            : menu.context(version.label, () =>
                                versionMenu(branch, version, index),
                              ))}
                        >
                          <div className="tool-row">
                            <span className="tool-row-main">
                              <span className="passages-version-label">
                                {version.label}
                              </span>
                              {isActive && (
                                <span className="passages-version-state">
                                  In the text
                                </span>
                              )}
                            </span>
                            {!readOnly && !isActive && (
                              <button
                                type="button"
                                className="button button-ghost button-small"
                                onClick={() =>
                                  void runAction(() =>
                                    controller.switchAlternative(
                                      branch.id,
                                      version.id,
                                    ),
                                  )
                                }
                              >
                                {version.isOriginal ? "Restore" : "Switch"}
                              </button>
                            )}
                            {!readOnly && !version.isOriginal && (
                              <MenuButton
                                label={`Actions for ${version.label}`}
                                items={() =>
                                  versionMenu(branch, version, index)
                                }
                              />
                            )}
                          </div>
                          {version.source.kind === "rewrite" && (
                            <p className="passages-version-source">
                              {version.source.model
                                ? `AI · ${version.source.model}`
                                : "AI rewrite"}
                              {version.source.prompt
                                ? `: ${version.source.prompt}`
                                : ""}
                            </p>
                          )}
                          {isEditing && !version.isOriginal ? (
                            editor
                          ) : (
                            <div className="passages-excerpt">
                              <FormattedVersion version={version} />
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {open?.at.kind === "new" &&
                    openBranch === branch.id &&
                    editor}
                </article>
              );
            })}
      </section>

      {undo && (
        <output className="tool-undo">
          <span>{undo.text}</span>
          <button
            type="button"
            className="text-action"
            onClick={() => void runAction(undo.run)}
          >
            Undo
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Dismiss"
            onClick={() => setUndo(null)}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </output>
      )}
      {menu.node}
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
    <dl className="passages-beat-details">
      {beat.summary !== "" && (
        <div>
          <dt className="visually-hidden">Summary</dt>
          <dd>{beat.summary}</dd>
        </div>
      )}
      {beat.purpose !== "" && (
        <div>
          <dt>Purpose</dt>
          <dd>{beat.purpose}</dd>
        </div>
      )}
      {beat.learns !== "" && (
        <div>
          <dt>Reader learns</dt>
          <dd>{beat.learns}</dd>
        </div>
      )}
      {beat.holdsBack !== "" && (
        <div>
          <dt>Holds back</dt>
          <dd>{beat.holdsBack}</dd>
        </div>
      )}
    </dl>
  );
}

function BeatForm({
  mode,
  draft,
  onChange,
  selectionLabel,
  hasSelection,
  onSubmit,
  onCancel,
}: {
  readonly mode: "create" | "edit";
  readonly draft: BeatDraft;
  readonly onChange: (draft: BeatDraft) => void;
  readonly selectionLabel: string;
  readonly hasSelection: boolean;
  readonly onSubmit: (draft: BeatDraft) => Promise<void>;
  readonly onCancel: () => void;
}) {
  const { name, summary, purpose, learns, holdsBack, anchor } = draft;
  const [saving, setSaving] = useState(false);
  /** What is typed as it saves would go with the form. */
  const set = (change: Partial<BeatDraft>) => {
    if (!saving) onChange({ ...draft, ...change });
  };
  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    void onSubmit(draft).finally(() => setSaving(false));
  };

  return (
    <form
      className="passages-form tool-form"
      data-work="beat"
      onSubmit={handleSubmit}
    >
      <label className="field" htmlFor={`beat-name-${mode}`}>
        Name
        <input
          id={`beat-name-${mode}`}
          value={name}
          onChange={(event) => set({ name: event.target.value })}
          required
          // biome-ignore lint/a11y/noAutofocus: the writer just asked for this form
          autoFocus
        />
      </label>
      <label className="field" htmlFor={`beat-summary-${mode}`}>
        What happens
        <textarea
          id={`beat-summary-${mode}`}
          value={summary}
          onChange={(event) => set({ summary: event.target.value })}
        />
      </label>
      <details open={Boolean(purpose || learns || holdsBack) || undefined}>
        <summary>Purpose and reveals</summary>
        <label className="field" htmlFor={`beat-purpose-${mode}`}>
          Purpose
          <input
            id={`beat-purpose-${mode}`}
            value={purpose}
            onChange={(event) => set({ purpose: event.target.value })}
          />
        </label>
        <label className="field" htmlFor={`beat-learns-${mode}`}>
          Reader learns
          <textarea
            id={`beat-learns-${mode}`}
            value={learns}
            onChange={(event) => set({ learns: event.target.value })}
          />
        </label>
        <label className="field" htmlFor={`beat-holds-${mode}`}>
          Holds back
          <textarea
            id={`beat-holds-${mode}`}
            value={holdsBack}
            onChange={(event) => set({ holdsBack: event.target.value })}
          />
        </label>
      </details>

      {mode === "create" && hasSelection && (
        <label className="passages-checkbox">
          <input
            type="checkbox"
            checked={anchor}
            onChange={(event) => set({ anchor: event.target.checked })}
          />
          <span>Anchor {selectionLabel || "the selected prose"}</span>
        </label>
      )}

      <div className="actions">
        <button type="submit" className="button button-primary button-small">
          {mode === "create" ? "Add beat" : "Save beat"}
        </button>
        <button
          type="button"
          className="button button-ghost button-small"
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

const MARKS = [
  { mark: "bold", label: "Bold", icon: Bold },
  { mark: "italic", label: "Italic", icon: Italic },
  { mark: "strikethrough", label: "Strikethrough", icon: Strikethrough },
  { mark: "code", label: "Code", icon: Code },
] as const;

/**
 * Independent rich Plate editor for editing an alternative version without
 * touching the original version or losing any marks, links, or block types.
 */
function AlternativeEditor({
  open: { opened, label, value, dirty, saving },
  problem,
  onChange,
  onSave,
  onCancel,
}: {
  readonly open: OpenAlternative;
  /** Why it can't be saved any more. Its words are kept to be copied. */
  readonly problem: string | null;
  readonly onChange: (
    change: Partial<Pick<OpenAlternative, "label" | "value" | "dirty">>,
  ) => void;
  readonly onSave: (input: {
    readonly label: string;
    readonly blocks?: readonly TopBlock[];
    readonly inlines?: readonly Inline[];
  }) => Promise<void>;
  readonly onCancel: () => void;
}) {
  const [typed] = useState(value);
  const { editor, original } = useMemo(() => {
    const first: Value =
      "blocks" in opened
        ? (structuredClone(opened.blocks) as unknown as Value)
        : ([
            {
              type: "p",
              id: "alt_inline_edit",
              children: structuredClone(opened.inlines),
            },
          ] as unknown as Value);
    const make = (from: Value) =>
      createDocumentEditor(from, { readOnly: false });
    const fresh = make(first);
    return {
      editor: typed ? make(structuredClone(typed)) : fresh,
      original: JSON.stringify(fresh.children),
    };
  }, [opened, typed]);
  const changed = (name: string) =>
    name !== opened.label || JSON.stringify(editor.children) !== original;
  useReloadGuard(
    dirty
      ? "Save or cancel the alternative in Outline before reloading."
      : null,
  );

  const toggleMark = (mark: (typeof MARKS)[number]["mark"]) => {
    editor.tf.toggleMark(mark);
  };

  const handleSave = () => {
    if (problem !== null || saving) return;
    const validated = validateDocument(canonicalize(editor.children));
    if (validated.isErr()) return;
    if ("blocks" in opened) {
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
    <div className="passages-alt-editor tool-form" data-work="outline">
      <input
        aria-label="Alternative label"
        value={label}
        readOnly={saving}
        onChange={(event) =>
          onChange({
            label: event.target.value,
            dirty: changed(event.target.value),
          })
        }
      />
      <div className="passages-marks" role="toolbar" aria-label="Formatting">
        {MARKS.map(({ mark, label: name, icon: Icon }) => (
          <button
            key={mark}
            type="button"
            className="icon-button"
            aria-label={name}
            title={name}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              if (!saving) toggleMark(mark);
            }}
          >
            <Icon size={14} aria-hidden="true" />
          </button>
        ))}
      </div>

      <Plate
        editor={editor}
        onValueChange={({ value: next }) =>
          onChange({ value: next, dirty: changed(label) })
        }
      >
        <PlateContent
          className="passages-alt-surface"
          aria-label={`Edit ${opened.label}`}
          placeholder="Write this alternative…"
          readOnly={saving}
        />
      </Plate>

      {problem !== null && (
        <p className="tool-problem" role="alert">
          {problem}
        </p>
      )}
      <div className="actions">
        <button
          type="button"
          className="button button-primary button-small"
          onClick={handleSave}
          disabled={problem !== null}
          aria-disabled={saving || undefined}
        >
          {saving ? "Saving…" : "Save alternative"}
        </button>
        <button
          type="button"
          className="button button-ghost button-small"
          aria-disabled={saving || undefined}
          onClick={() => {
            if (!saving) onCancel();
          }}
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
