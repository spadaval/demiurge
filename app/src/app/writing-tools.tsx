import { nanoid, type TElement } from "platejs";
import { useEffect, useRef, useState } from "react";
import { parseGeneratedText } from "~/content/generated-text";
import { type TopBlock, validateDocument } from "~/content/schema";
import { labelOf } from "~/generate/profile";
import {
  PROVENANCE_VERSION,
  provenanceRecord,
  readProvenance,
  samplerOf,
} from "~/generate/provenance";
import type { DocumentSession } from "~/workspace/document-session";
import { useReloadGuard } from "~/workspace/reload-guard";
import type { WritingResult } from "./generation";
import { useServices, useStore } from "./hooks";
import {
  beatAnchoredBlocks,
  getPassagesController,
  offerRewriteAlternative,
  type RewriteTarget,
} from "./passages-controller";
import {
  type Beat,
  cloneBlocksWithFreshIds,
  topBlockText,
} from "./passages-model";

const assignments = {
  "Draft beat":
    "Draft this beat in scene, ending where the beat ends. Return the passage alone.",
  Rewrite:
    "Rewrite the excerpt in its own voice. Preserve the events and viewpoint. Return just the replacement.",
  Describe:
    "Bring the subject to life with a few concrete sensory details available to the viewpoint character.",
  Expand:
    "Dramatize the excerpt as a fuller passage. Preserve its outcome and leave subtext implicit.",
  Condense:
    "Cut repetitions and unnecessary explanation. Return only the shorter passage.",
  "Related words":
    "Offer eight precise alternatives for the selected expression in its context, one per line.",
  Brainstorm:
    "Offer five distinctly different possibilities, including one surprising but plausible one. One per line.",
  "Develop lore":
    "Develop the concept into a concise world article, emphasizing consequences and concrete particulars.",
  "Suggest names":
    "Suggest eight names grounded in this world's language and history. One per line.",
  Summarize:
    "Write a brief summary of the supplied passage with the important events and changes in knowledge.",
};
type Job = keyof typeof assignments;
const idea = (job: Job) =>
  job === "Brainstorm" ||
  job === "Suggest names" ||
  job === "Develop lore" ||
  job === "Related words";
export const briefOf = (job: Job, quote: string, direction: string) =>
  [
    assignments[job],
    quote && `Excerpt:\n${quote}`,
    direction.trim() && `Direction:\n${direction.trim()}`,
  ]
    .filter(Boolean)
    .join("\n\n");

export function beatBrief(beat: Beat) {
  return [
    beat.name,
    beat.summary,
    beat.purpose && `Purpose: ${beat.purpose}`,
    beat.learns && `The reader learns: ${beat.learns}`,
    beat.holdsBack && `Do not reveal: ${beat.holdsBack}`,
  ]
    .filter(Boolean)
    .join("\n");
}

type Draft = Extract<WritingResult, { ok: true }> & {
  job: Job;
  quote: string;
  target: RewriteTarget | null;
  tree: unknown;
  beatId: string | null;
  started: number;
  finished: number;
};

export async function insertDraft(session: DocumentSession, draft: Draft) {
  const { editor, documentId } = session;
  if (session.readOnly || documentId !== draft.record.documentId) return;
  const id = nanoid();
  const request = draft.record.request;
  const blocks = parseGeneratedText(draft.text);
  if (blocks.length === 0) return;
  const after = draft.record.after;
  const index =
    after === null
      ? editor.children.length
      : editor.children.findIndex((b) => b.id === after) + 1;
  if (!index && after !== null) return;
  const segment: TElement = {
    type: "ai_segment",
    id,
    status: "ready",
    children: blocks.map((p) => ({ ...p, id: nanoid() })),
  };
  editor.tf.withNewBatch(() => editor.tf.insertNodes(segment, { at: [index] }));
  const provenance = provenanceRecord(
    documentId,
    id,
    {
      version: PROVENANCE_VERSION,
      requestId: draft.record.id,
      profile: request.profile,
      model: draft.model,
      endpoint: request.endpoint,
      sampler: samplerOf(request.body),
      outcome: "complete",
      finishReason: null,
      error: null,
      text: draft.text,
      received: draft.text,
      logprobs: null,
      startedAt: draft.started,
      finishedAt: draft.finished,
      replaces: null,
    },
    Date.now(),
  );
  const saved = await session.saveWith({ annotations: [provenance] });
  if (draft.beatId && saved.kind === "saved") {
    const linked = await getPassagesController(session).anchorBlocks(
      [id],
      draft.beatId,
    );
    if (linked.isErr()) return { kind: "unlinked" } as const;
  }
  return saved;
}

export function WritingTools({ session }: { session: DocumentSession }) {
  const { generation, models } = useServices();
  const [job, setJob] = useState<Job>("Draft beat");
  const [direction, setDirection] = useState("");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  useReloadGuard(
    pending !== null
      ? "Finish or stop generation before reloading this tab."
      : drafts.length > 0
        ? "Keep the drafts you want, then discard the previews in Write & revise before reloading."
        : direction.trim()
          ? "Finish or clear the direction in Write & revise before reloading."
          : null,
  );
  const [problem, setProblem] = useState("");
  const request = useRef<AbortController | null>(null);
  const prose = useStore(generation.profile);
  const ideas = useStore(models.ideas);
  const target = idea(job) ? ideas : prose;
  const running = useStore(generation.active(session.documentId));
  const controller = getPassagesController(session);
  const state = useStore(controller.state);
  const [beatId, setBeatId] = useState("");
  const [note, setNote] = useState("");
  const beat =
    job === "Draft beat" ? state.beats.find((b) => b.id === beatId) : undefined;
  const [cleared, clear] = useState("");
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
  const excerpt = beat || cleared === selectedText ? "" : selectedText;
  const anchored = beat ? beatAnchoredBlocks(state, beat.id) : [];
  const brief = [beat && beatBrief(beat), direction].filter(Boolean).join("\n");
  const rewriteTarget: RewriteTarget | null = beat
    ? anchored.length
      ? { kind: "beat", beatId: beat.id }
      : null
    : excerpt
      ? selection
      : null;
  const [history, setHistory] = useState<TopBlock[][] | null>(null);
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
  useEffect(() => () => request.current?.abort(), []);
  async function run() {
    if (request.current || !target) return;
    const tree = session.editor.children;
    setNote("");
    const started = Date.now();
    const control = new AbortController();
    request.current = control;
    setPending("");
    setProblem("");
    const result = await generation.tryText(
      session,
      briefOf(job, excerpt, brief),
      idea(job),
      control.signal,
      (delta) => setPending((prev) => (prev ?? "") + delta),
      anchored.at(-1)?.id ??
        (excerpt && selection?.kind === "blocks"
          ? selection.blockIds.at(-1)
          : selection?.kind === "inline"
            ? selection.blockId
            : undefined),
    );
    request.current = null;
    setPending(null);
    if (control.signal.aborted) return;
    if (result.ok)
      setDrafts((values) => [
        {
          ...result,
          job,
          tree,
          target: rewriteTarget,
          beatId: beat?.id ?? null,
          quote: excerpt,
          started,
          finished: Date.now(),
        },
        ...values,
      ]);
    else setProblem(result.problem);
  }
  return (
    <div className="writing-body">
      <label>
        Action
        <select value={job} onChange={(e) => setJob(e.target.value as Job)}>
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
            onChange={(e) => setBeatId(e.target.value)}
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
            onClick={() => clear(selectedText)}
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
          onChange={(e) => setDirection(e.target.value)}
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
              !target ||
              !!running ||
              (job === "Draft beat" && !brief.trim() && !excerpt)
            }
            onClick={() => void run()}
          >
            {drafts[0]?.job === job ? "Try another" : job}
          </button>
        ) : (
          <button
            type="button"
            className="button"
            onClick={() => request.current?.abort()}
          >
            Stop
          </button>
        )}
        <small>
          {target ? labelOf(target) : "Choose a model in Settings."}
        </small>
      </div>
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
                disabled={!!running || pending !== null}
                onClick={async () => {
                  if (!draft.target) return;
                  if (session.editor.children !== draft.tree) {
                    setProblem(
                      "The text has changed. Select the passage and try again.",
                    );
                    return;
                  }
                  const result = await offerRewriteAlternative(session, {
                    target: draft.target,
                    text: draft.text,
                    label: draft.job,
                    ...(draft.model ? { model: draft.model } : {}),
                  });
                  setNote(
                    result.isOk()
                      ? "Kept in Outline & versions. Your current text is unchanged."
                      : "",
                  );
                  setProblem(
                    result.isErr()
                      ? "reason" in result.error
                        ? result.error.reason
                        : "Could not save this version. Check the selected passage."
                      : "",
                  );
                }}
              >
                Keep as alternative
              </button>
            )}
            <button
              type="button"
              className="button"
              disabled={!!running || pending !== null}
              onClick={async () => {
                const saved = await insertDraft(session, draft);
                setNote(
                  saved?.kind === "saved" ? "Inserted in the document." : "",
                );
                setProblem(
                  saved?.kind === "unlinked"
                    ? "Inserted, but could not link the beat."
                    : !saved
                      ? "The original passage has moved. Copy the text instead."
                      : saved.kind === "failed" || saved.kind === "invalid"
                        ? "Draft inserted, but the document has not saved."
                        : "",
                );
              }}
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
              onClick={() => setDrafts((ds) => ds.filter((d) => d !== draft))}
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
          Drafts stay here while this page is open. Insert the ones you want to
          keep.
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
            disabled={!!running}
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
