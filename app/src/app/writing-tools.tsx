import { Copy, History, Trash2 } from "lucide-react";
import { nanoid } from "platejs";
import { useCallback, useEffect, useRef } from "react";
import { type TopBlock, validateDocument } from "~/content/schema";
import { ContextViewer } from "~/generate/context-viewer";
import { labelOf } from "~/generate/profile";
import { readProvenance } from "~/generate/provenance";
import type { DocumentSession } from "~/workspace/document-session";
import { useServices, useStore } from "./hooks";
import { MenuButton } from "./menu";
import { getPassagesController } from "./passages-controller";
import { cloneBlocksWithFreshIds, topBlockText } from "./passages-model";
import { ToolTitle } from "./tool-panel";
import { WritingComparison } from "./writing-comparison";
import {
  applyWriting,
  assignments,
  beatBrief,
  captureWritingSelection,
  completeWritingSelection,
  idea,
  type Job,
  recheckWriting,
  runWriting,
  updateWriting,
  validWritingSelection,
  type WritingState,
  writingDraftCurrent,
  writingSlot,
} from "./writing-work";

const JOBS = Object.keys(assignments) as Job[];

export { beatBrief, briefOf } from "./writing-work";

export function WritingTools({
  session,
  active = true,
}: {
  session: DocumentSession;
  active?: boolean;
}) {
  const { generation, models, documentWork } = useServices();
  const slot = writingSlot(documentWork, session.documentId);
  const {
    job,
    direction,
    drafts,
    attempts,
    pending,
    problem,
    beatId,
    note,
    history,
    excerpt: retainedExcerpt,
  } = useStore(slot.state);
  const invalidated = useStore(slot.invalidated);
  useStore(slot.revision);
  const availability = useStore(slot.availability);
  const patch = useCallback(
    (values: Partial<WritingState>) => updateWriting(slot, values),
    [slot],
  );
  const setProblem = (problem: string) => patch({ problem });
  const setNote = (note: string) => patch({ note });
  const setHistory = (history: TopBlock[][] | null) => patch({ history });
  const prose = useStore(generation.profile);
  const ideas = useStore(models.ideas);
  const target = idea(job) ? ideas : prose;
  const running = useStore(generation.active(session.documentId));
  const controller = getPassagesController(session);
  const state = useStore(controller.state);
  const beat =
    job === "Draft beat" ? state.beats.find((b) => b.id === beatId) : undefined;
  const selectedBeat = job === "Draft beat" && !!beatId;
  const missingBeat = selectedBeat && state.status === "ready" && !beat;
  const selection = state.selection;
  const selectedText =
    selection?.kind === "inline"
      ? selection.selectedText
      : selection?.kind === "blocks" && !selection.collapsed
        ? state.liveBlocks
            .filter((b) => selection.blockIds.includes(b.id))
            .map(topBlockText)
            .join("\n\n")
        : "";
  const excerpt = selectedBeat ? "" : retainedExcerpt;
  // Text updates alone must not turn a retained selection into a new target.
  const selectionKey = JSON.stringify(
    selection &&
      (selection.kind === "inline"
        ? [
            selection.kind,
            selection.blockId,
            selection.startOffset,
            selection.endOffset,
          ]
        : [selection.kind, selection.blockIds, selection.collapsed]),
  );
  // The selection toolbar's Rewrite. Left in the prose, the next words typed
  // would replace the passage.
  const requested = useStore(documentWork.requested);
  const directed =
    requested?.documentId === session.documentId &&
    requested.tool === "writing" &&
    requested.action === "direct";
  const directionField = useRef<HTMLTextAreaElement>(null);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!directed) return;
    documentWork.requested.set(null);
    // The field is off while a request runs. Not Stop then: the next space
    // typed would press it.
    requestAnimationFrame(() => {
      const field = directionField.current;
      (field?.disabled ? panel.current : field)?.focus();
    });
  }, [directed, documentWork]);
  const observed = useRef({ active: false, key: selectionKey });
  useEffect(() => {
    const prior = observed.current;
    observed.current = { active, key: selectionKey };
    const current =
      state.status === "ready"
        ? completeWritingSelection(slot, session)
        : slot.state.get();
    if (active && current.cleared && current.cleared !== selectionKey)
      updateWriting(slot, { cleared: "" });
    if (
      active &&
      selectedText &&
      selection &&
      current.pending === null &&
      current.cleared !== selectionKey &&
      (!current.excerpt ||
        (prior.active &&
          prior.key !== selectionKey &&
          validWritingSelection(slot, session)))
    ) {
      captureWritingSelection(slot, session, selection, selectedText);
    }
  }, [
    active,
    selectionKey,
    slot,
    session,
    selection,
    selectedText,
    state.status,
  ]);
  const staleSelection =
    state.status === "ready" &&
    !selectedBeat &&
    !!excerpt &&
    !validWritingSelection(slot, session);
  useEffect(() => {
    let active = true;
    void recheckWriting(slot, session, () => active);
    return () => {
      active = false;
    };
  }, [slot, session]);
  async function previous() {
    const records = await session.connection.run((storage) =>
      storage.annotations.listForDocument(session.documentId),
    );
    if (records.isErr()) {
      setProblem("Could not read earlier attempts.");
      return;
    }
    const old: TopBlock[][] = [];
    for (const record of [...records.value].sort(
      (a, b) => b.updatedAt - a.updatedAt,
    )) {
      const parsed = readProvenance(record);
      if (parsed.isErr()) continue;
      const prior = parsed.value.data.replaces;
      if (!prior || typeof prior !== "object" || Array.isArray(prior)) continue;
      const blocks = validateDocument(prior.content);
      if (blocks.isOk() && blocks.value.length) old.push(blocks.value);
    }
    setHistory(old);
  }
  if (availability !== "available")
    return (
      <p>
        Restore the source from Trash to recover this work, or discard it from
        World home.
      </p>
    );
  return (
    <section
      className="writing-body tool tool-form"
      aria-label="Write"
      data-work="writing"
      ref={panel}
      tabIndex={-1}
    >
      <ToolTitle
        actions={
          <MenuButton
            label="More writing actions"
            items={() => [
              {
                label: history
                  ? "Hide earlier regenerations"
                  : "Earlier regenerations",
                icon: History,
                run: () => (history ? setHistory(null) : void previous()),
              },
            ]}
          />
        }
      >
        Write
      </ToolTitle>
      <label className="field">
        Action
        <select
          value={job}
          disabled={pending !== null}
          onChange={(e) => patch({ job: e.target.value as Job })}
        >
          <optgroup label="Passage">
            {JOBS.filter((key) => !idea(key)).map((key) => (
              <option key={key}>{key}</option>
            ))}
          </optgroup>
          <optgroup label="Ideas">
            {JOBS.filter(idea).map((key) => (
              <option key={key}>{key}</option>
            ))}
          </optgroup>
        </select>
      </label>
      {job === "Draft beat" && (state.beats.length > 0 || beatId) && (
        <label className="field">
          Beat
          <select
            value={beatId}
            disabled={pending !== null || state.status !== "ready"}
            onChange={(e) =>
              patch({
                beatId: e.target.value,
                ...(missingBeat ? { problem: "" } : {}),
              })
            }
          >
            <option value="">Free direction</option>
            {beatId && !beat && (
              <option value={beatId} disabled>
                {state.status === "ready"
                  ? "Selected beat unavailable"
                  : "Loading selected beat…"}
              </option>
            )}
            {state.beats.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          {beat && <small className="writing-quote">{beatBrief(beat)}</small>}
        </label>
      )}
      {missingBeat && (
        <p className="tool-problem" role="alert">
          The selected beat is no longer available. Choose another beat or Free
          direction. Your direction and drafts are kept.
        </p>
      )}
      {excerpt ? (
        <div className="writing-quote">
          <q>{excerpt}</q>
          <button
            type="button"
            className="text-action"
            disabled={pending !== null}
            onClick={() =>
              patch({
                cleared: selectionKey,
                excerpt: "",
                selection: null,
                selectionStamp: null,
              })
            }
          >
            Clear excerpt
          </button>
        </div>
      ) : (
        <small>Select words in the text to work on them.</small>
      )}
      <label className="field">
        Direction
        <textarea
          ref={directionField}
          data-resume=""
          rows={2}
          value={direction}
          disabled={pending !== null}
          onChange={(e) => patch({ direction: e.target.value })}
          placeholder={
            job === "Draft beat"
              ? "What changes in this beat?"
              : "Optional details or constraints"
          }
        />
      </label>
      <div className="writing-actions">
        {pending === null ? (
          <button
            type="button"
            className={`button button-small${drafts.length > 0 ? "" : " button-primary"}`}
            disabled={
              state.status !== "ready" ||
              missingBeat ||
              staleSelection ||
              !target ||
              !!running ||
              (job === "Draft beat" && !direction.trim() && !beat && !excerpt)
            }
            onClick={() => void runWriting(slot, generation)}
          >
            {drafts[0]?.job === job ? "Try another" : job}
          </button>
        ) : (
          <button
            type="button"
            className="button button-small"
            onClick={() => slot.state.get().stop?.()}
          >
            Stop
          </button>
        )}
        <small>
          {target ? labelOf(target) : "Choose a model in Settings."}
        </small>
      </div>
      {staleSelection && (
        <p className="tool-problem" role="alert">
          The selected passage has changed. Clear the excerpt and select the
          passage again. Your direction is kept.
        </p>
      )}
      {invalidated && (
        <output>
          The source was removed or restored. Copy or discard this work and
          start a fresh request before using it.
        </output>
      )}
      {note && <output>{note}</output>}
      {problem && (
        <p className="tool-problem" role="alert">
          {problem}
        </p>
      )}
      {pending !== null && (
        <div className="writing-draft" aria-busy="true">
          <p className="writing-output">{pending || "Writing…"}</p>
        </div>
      )}
      {drafts.map((draft) => (
        <article className="writing-draft" key={draft.record.id}>
          <small>
            {draft.job} · {draft.model ?? "AI draft"}
          </small>
          <WritingComparison
            draft={draft}
            stale={!writingDraftCurrent(slot, session, draft)}
          >
            <div className="writing-actions">
              {draft.target && (
                <button
                  type="button"
                  className="button button-primary button-small"
                  disabled={
                    (!draft.alternative &&
                      !writingDraftCurrent(slot, session, draft)) ||
                    !!running ||
                    pending !== null ||
                    draft.applying
                  }
                  onClick={() => void applyWriting(slot, draft, "alternative")}
                >
                  Keep as alternative
                </button>
              )}
              <button
                type="button"
                className={`button button-small${draft.target ? "" : " button-primary"}`}
                disabled={
                  (!draft.inserted &&
                    !writingDraftCurrent(slot, session, draft)) ||
                  !!running ||
                  pending !== null ||
                  draft.applying
                }
                onClick={() => void applyWriting(slot, draft, "insert")}
              >
                Insert after passage
              </button>
              <MenuButton
                label="More draft actions"
                items={() => [
                  {
                    label: "Copy draft",
                    icon: Copy,
                    run: () =>
                      void navigator.clipboard
                        .writeText(draft.text)
                        .catch(() =>
                          setProblem("Select the draft to copy it manually."),
                        ),
                  },
                  {
                    label: "Discard draft",
                    icon: Trash2,
                    danger: true,
                    disabled: draft.applying || slot.busy(),
                    run: () =>
                      patch({
                        drafts: drafts.filter((d) => d !== draft),
                        problem: "",
                        note: "",
                        ...(slot.invalidated.get()
                          ? {
                              excerpt: "",
                              selection: null,
                              selectionStamp: null,
                              cleared: selectionKey,
                            }
                          : {}),
                      }),
                  },
                ]}
              />
            </div>
          </WritingComparison>
          <details>
            <summary>Request</summary>
            <p>Response received.</p>
            <ContextViewer record={draft.record} readOnly />
          </details>
        </article>
      ))}
      {attempts.map((attempt) => (
        <article className="writing-draft" key={attempt.record.id}>
          <small>{attempt.job} · Request attempt</small>
          <p>
            {attempt.delivery === "not_sent"
              ? "Stopped before sending. This request was not sent."
              : attempt.delivery === "unconfirmed"
                ? "Delivery unconfirmed. No response was received; the server may have received the request."
                : "Response received, but no usable draft was returned."}
          </p>
          <p>{attempt.problem}</p>
          <details>
            <summary>Request</summary>
            <ContextViewer record={attempt.record} readOnly />
          </details>
          <button
            type="button"
            className="button button-ghost button-small"
            disabled={slot.busy()}
            onClick={() =>
              patch({
                attempts: attempts.filter((a) => a !== attempt),
                problem: "",
                note: "",
              })
            }
          >
            Discard attempt
          </button>
        </article>
      ))}
      {slot.pending() && (
        <div className="writing-kept">
          {(drafts.length > 0 || attempts.length > 0) && (
            <small>Drafts are kept until this tab reloads.</small>
          )}
          <button
            type="button"
            className="button button-ghost button-small"
            disabled={slot.busy()}
            onClick={() => {
              patch({ cleared: selectionKey });
              slot.discard();
            }}
          >
            Discard writing work
          </button>
        </div>
      )}
      {history?.length === 0 && <small>No regenerated passages yet.</small>}
      {history?.map((blocks) => (
        <article
          className="writing-draft"
          key={blocks.map((b) => b.id).join("/")}
        >
          <p className="writing-output">
            {blocks.map(topBlockText).join("\n\n")}
          </p>
          <button
            className="button button-ghost button-small"
            type="button"
            disabled={invalidated || !!running}
            onClick={() => {
              const { editor } = session;
              editor.tf.withNewBatch(() =>
                editor.tf.insertNodes(
                  cloneBlocksWithFreshIds(blocks, () => nanoid()),
                  { at: [editor.children.length] },
                ),
              );
              setNote("Earlier text copied to the end.");
            }}
          >
            Append a copy
          </button>
        </article>
      ))}
    </section>
  );
}
