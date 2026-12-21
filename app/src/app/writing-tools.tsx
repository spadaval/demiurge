import { nanoid } from "platejs";
import { useCallback, useEffect } from "react";
import { type TopBlock, validateDocument } from "~/content/schema";
import { labelOf } from "~/generate/profile";
import { readProvenance } from "~/generate/provenance";
import type { DocumentSession } from "~/workspace/document-session";
import { useServices, useStore } from "./hooks";
import { getPassagesController } from "./passages-controller";
import { cloneBlocksWithFreshIds, topBlockText } from "./passages-model";
import {
  applyWriting,
  assignments,
  beatBrief,
  idea,
  type Job,
  recheckWriting,
  runWriting,
  updateWriting,
  type WritingState,
  writingSlot,
} from "./writing-work";

export { beatBrief, briefOf } from "./writing-work";

export function WritingTools({ session }: { session: DocumentSession }) {
  const { generation, models, documentWork } = useServices();
  const slot = writingSlot(documentWork, session.documentId);
  const {
    job,
    direction,
    drafts,
    pending,
    problem,
    beatId,
    note,
    cleared,
    history,
    excerpt: retainedExcerpt,
  } = useStore(slot.state);
  const invalidated = useStore(slot.invalidated);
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
  const excerpt = beat
    ? ""
    : selectedText && selectedText !== cleared
      ? selectedText
      : retainedExcerpt;
  useEffect(() => {
    if (selectedText && selectedText !== cleared)
      patch({
        excerpt: selectedText,
        selection: selection ? structuredClone(selection) : null,
      });
  }, [selectedText, cleared, selection, patch]);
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
    <div className="writing-body">
      <label>
        Action
        <select
          value={job}
          onChange={(e) => patch({ job: e.target.value as Job })}
        >
          {(Object.keys(assignments) as Job[]).map((key) => (
            <option key={key}>{key}</option>
          ))}
        </select>
      </label>
      {job === "Draft beat" && state.beats.length > 0 && (
        <label>
          Beat
          <select
            value={beat?.id ?? ""}
            onChange={(e) => patch({ beatId: e.target.value })}
          >
            <option value="">Free direction</option>
            {state.beats.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          {beat && <small className="writing-quote">{beatBrief(beat)}</small>}
        </label>
      )}
      {excerpt ? (
        <div className="writing-quote">
          <q>{excerpt}</q>{" "}
          <button
            type="button"
            className="button"
            onClick={() =>
              patch({ cleared: selectedText, excerpt: "", selection: null })
            }
          >
            Clear excerpt
          </button>
        </div>
      ) : (
        <small>
          Select words in the text to work on a passage, or give direction
          below.
        </small>
      )}
      <label>
        Direction
        <textarea
          rows={2}
          value={direction}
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
            className="button button-primary"
            disabled={
              invalidated ||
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
            className="button"
            onClick={() => slot.state.get().stop?.()}
          >
            Stop
          </button>
        )}
        <small>
          {target ? labelOf(target) : "Choose a model in Settings."}
        </small>
      </div>
      {invalidated && (
        <output>
          The source was removed or restored. Copy or discard this work and
          start a fresh request before using it.
        </output>
      )}
      <button
        type="button"
        className="button"
        disabled={slot.busy()}
        onClick={() => slot.discard()}
      >
        Discard writing work
      </button>
      {note && <output>{note}</output>}
      {problem && <p role="alert">{problem}</p>}
      {pending !== null && (
        <p className="writing-output">{pending || "Writing…"}</p>
      )}
      {drafts.map((draft) => (
        <article key={draft.record.id}>
          <small>
            {draft.job} · {draft.model ?? "AI draft"}
          </small>
          <p className="writing-output">{draft.text}</p>
          <div className="writing-actions">
            {draft.target && (
              <button
                type="button"
                className="button"
                disabled={
                  invalidated || !!running || pending !== null || draft.applying
                }
                onClick={() => void applyWriting(slot, draft, "alternative")}
              >
                Keep as alternative
              </button>
            )}
            <button
              type="button"
              className="button"
              disabled={
                invalidated || !!running || pending !== null || draft.applying
              }
              onClick={() => void applyWriting(slot, draft, "insert")}
            >
              Insert after passage
            </button>
            <button
              type="button"
              className="button"
              onClick={() =>
                void navigator.clipboard
                  .writeText(draft.text)
                  .catch(() =>
                    setProblem("Select the draft to copy it manually."),
                  )
              }
            >
              Copy
            </button>
            <button
              type="button"
              className="button"
              disabled={draft.applying || slot.busy()}
              onClick={() =>
                patch({ drafts: drafts.filter((d) => d !== draft) })
              }
            >
              Discard
            </button>
          </div>
          <details>
            <summary>Request</summary>
            <pre>{JSON.stringify(draft.record.request.body, null, 2)}</pre>
          </details>
        </article>
      ))}
      {drafts.length > 0 && (
        <small>
          Directions and drafts stay in this world until reload. Return from
          World home, or discard them when finished.
        </small>
      )}
      <button
        className="button"
        type="button"
        onClick={() => (history ? setHistory(null) : void previous())}
      >
        {history ? "Hide earlier attempts" : "Earlier regenerations"}
      </button>
      {history?.length === 0 && <small>No regenerated passages yet.</small>}
      {history?.map((blocks) => (
        <article key={blocks.map((b) => b.id).join("/")}>
          <p className="writing-output">
            {blocks.map(topBlockText).join("\n\n")}
          </p>
          <button
            className="button"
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
    </div>
  );
}
