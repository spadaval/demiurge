import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { object, proposalCommand } from "~/agent/proposal-plan";
import type { Proposal } from "~/agent/proposals";
import type { JsonValue } from "~/storage/types";
import { storyToRecords } from "~/story/store";
import { useServices, useStore } from "./hooks";
import type { StoryReview } from "./story-reviews";
import { TextComparison } from "./text-comparison";
import "./story-review.css";

const fieldLabels: Record<string, string> = {
  actorId: "Person",
  member: "Member",
  group: "Group",
  folderId: "Folder",
  parentId: "Parent folder",
  since: "Since event",
  until: "Until event",
  about: "About",
};
const label = (name: string) =>
  fieldLabels[name] ??
  name.replace(/([A-Z])/g, " $1").replace(/^./, (s) => s.toUpperCase());
const referenceKinds: Record<string, string> = {
  actorId: "actor",
  member: "actor",
  group: "actor",
  folderId: "folder",
  parentId: "folder",
  since: "event",
  until: "event",
};
function reviewRecords(p: Proposal, proposed = true) {
  const base = storyToRecords(p.snapshot)._unsafeUnwrap();
  const records = new Map(base.map((r) => [r.id, r.data]));
  for (const effect of proposed ? (p.review?.effects ?? []) : [])
    if (effect.after) records.set(effect.id, effect.after);
  return records;
}
function recordName(value: JsonValue | null | undefined) {
  if (!value || !object(value)) return "Untitled";
  return String(
    value.name ??
      value.title ??
      value.label ??
      value.question ??
      value.text ??
      value.want ??
      value.id ??
      "Untitled",
  );
}
function Reference({
  kind,
  id,
  records,
}: {
  kind: string;
  id: string;
  records: Map<string, JsonValue>;
}) {
  return (
    <span>
      {recordName(records.get(`${kind}/${encodeURIComponent(id)}`))}{" "}
      <small>
        ({kind}: {id})
      </small>
    </span>
  );
}
function Value({
  value,
  field,
  records,
  cleared = false,
}: {
  value: JsonValue;
  field: string;
  records: Map<string, JsonValue>;
  cleared?: boolean;
}): ReactNode {
  if (value === null) return <em>None{cleared ? " (cleared)" : ""}</em>;
  if (value === "") return <em>Empty text{cleared ? " (cleared)" : ""}</em>;
  if (typeof value === "string") {
    const kind = referenceKinds[field];
    return kind ? (
      <Reference kind={kind} id={value} records={records} />
    ) : (
      value
    );
  }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return String(value);
  if (Array.isArray(value))
    return value.length ? (
      <ul>
        {value.map((item, index) => (
          <li key={`${index}:${JSON.stringify(item)}`}>
            <Value value={item} field={field} records={records} />
          </li>
        ))}
      </ul>
    ) : (
      <em>Empty list{cleared ? " (cleared)" : ""}</em>
    );
  if (
    value.kind === "candidate" &&
    typeof value.questionId === "string" &&
    typeof value.id === "string"
  ) {
    const question = records.get(
      `openQuestion/${encodeURIComponent(value.questionId)}`,
    );
    const candidate =
      object(question) && Array.isArray(question.candidates)
        ? question.candidates.find((c) => object(c) && c.id === value.id)
        : undefined;
    return (
      <span>
        {object(candidate) && typeof candidate.answer === "string"
          ? candidate.answer
          : "Unavailable answer"}{" "}
        <small>(candidate: {value.id})</small> for{" "}
        <Reference
          kind="openQuestion"
          id={value.questionId}
          records={records}
        />
      </span>
    );
  }
  if (typeof value.kind === "string" && typeof value.id === "string")
    return <Reference kind={value.kind} id={value.id} records={records} />;
  return (
    <dl>
      {Object.entries(value).map(([key, item]) => (
        <div key={key}>
          <dt>{label(key)}</dt>
          <dd>
            <Value value={item} field={key} records={records} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Producers and saved-review surfaces share this exact effect presentation. */
export function StoryReviewContents({ proposal: p }: { proposal: Proposal }) {
  const records = reviewRecords(p);
  const beforeRecords = reviewRecords(p, false);
  const effects = (p.review?.effects ?? []).filter(
    (effect) => effect.fields === null || Object.keys(effect.fields).length > 0,
  );
  const firstBody = p.steps[0]?.request.body;
  return (
    <>
      <p className="review-state">{stateText(p)}</p>
      {p.reason && <p className="save-problem">{p.reason}</p>}
      {p.review && (
        <>
          <p>
            Accepting applies this entire connected set once. Declining changes
            no story records.
          </p>
          {effects.length === 0 && <p>No story fields change.</p>}
          <ol className="review-effects" aria-label="Exact story changes">
            {effects.map((effect) => {
              const after = object(effect.after) ? effect.after : {};
              const before = object(effect.before) ? effect.before : {};
              const fields = Object.entries(effect.fields ?? {}).filter(
                ([key]) => key !== "id",
              );
              // Changed relationships are already in Before and After. Keep
              // unchanged endpoints visible when only the wording changes.
              const related = Object.entries(after).filter(
                ([key, value]) =>
                  !Object.hasOwn(effect.fields ?? {}, key) &&
                  ((referenceKinds[key] && typeof value === "string") ||
                    (key === "about" &&
                      Array.isArray(value) &&
                      value.length > 0)),
              );
              return (
                <li key={effect.id}>
                  <h4>
                    {effect.before === null
                      ? "Create"
                      : effect.after === null
                        ? "Remove"
                        : "Update"}{" "}
                    {effect.kind}: {recordName(effect.after ?? effect.before)}
                  </h4>
                  <p className="review-identity">Record: {effect.id}</p>
                  {related.length > 0 && (
                    <dl className="review-related" aria-label="Related records">
                      {related.map(([key, value]) => (
                        <div key={key}>
                          <dt>{label(key)}</dt>
                          <dd>
                            <Value
                              value={value}
                              field={key}
                              records={records}
                            />
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  <dl className="review-fields">
                    {fields.map(([key, next]) =>
                      !referenceKinds[key] &&
                      (typeof before[key] === "string" ||
                        !Object.hasOwn(before, key)) &&
                      (!next.present || typeof next.value === "string") &&
                      // Presence alone changed? Show “Not set” and “Empty text”
                      // with the other scalar values, without a word comparison.
                      (before[key] || (next.present && next.value)) ? (
                        <div key={key} className="review-field">
                          <dt>{label(key)}</dt>
                          <dd className="review-text-field">
                            <TextComparison
                              before={
                                typeof before[key] === "string"
                                  ? before[key]
                                  : ""
                              }
                              after={
                                next.present && typeof next.value === "string"
                                  ? next.value
                                  : ""
                              }
                              beforeLabel={
                                Object.hasOwn(before, key)
                                  ? "Before"
                                  : "Before · Not set"
                              }
                              afterLabel={
                                !next.present
                                  ? "After · Not set (removed)"
                                  : next.value === "" &&
                                      Object.hasOwn(before, key)
                                    ? "After · Empty text (cleared)"
                                    : "After"
                              }
                            />
                          </dd>
                        </div>
                      ) : (
                        <div key={key} className="review-field">
                          <dt>{label(key)}</dt>
                          <dd>
                            <span className="review-value-label">Before</span>
                            <div className="review-value">
                              {Object.hasOwn(before, key) ? (
                                <Value
                                  value={before[key] ?? null}
                                  field={key}
                                  records={beforeRecords}
                                />
                              ) : (
                                <em>Not set</em>
                              )}
                            </div>
                          </dd>
                          <dd>
                            <span className="review-value-label">After</span>
                            <div className="review-value">
                              {next.present ? (
                                <Value
                                  value={next.value}
                                  field={key}
                                  records={records}
                                  cleared={Object.hasOwn(before, key)}
                                />
                              ) : (
                                <em>Not set (removed)</em>
                              )}
                            </div>
                          </dd>
                        </div>
                      ),
                    )}
                  </dl>
                </li>
              );
            })}
          </ol>
          <details>
            <summary>Order and dependencies</summary>
            <ol>
              {p.review.order.map((index) => {
                const call = p.calls[index];
                if (!call) return null;
                const parsed = proposalCommand(call, p.offered);
                if (parsed.isErr()) return null;
                const target = parsed.value.target;
                const dependencies = p.review?.dependencies[index] ?? [];
                return (
                  <li key={call.id}>
                    {label(call.function.name)}:{" "}
                    <Reference
                      kind={target.kind}
                      id={target.id}
                      records={records}
                    />
                    {dependencies.length > 0 && (
                      <p>
                        Requires steps{" "}
                        {dependencies
                          .map(
                            (dep) => (p.review?.order.indexOf(dep) ?? -1) + 1,
                          )
                          .join(", ")}{" "}
                        first.
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>
          </details>
        </>
      )}
      <details>
        <summary>Chosen source and saved request</summary>
        <p>Source: {p.source.kind}. Saved requests travel with the world.</p>
        <blockquote>{p.source.text}</blockquote>
        {p.source.context && <blockquote>{p.source.context}</blockquote>}
        <p>
          Model:{" "}
          {String(
            object(firstBody)
              ? (firstBody.model ?? "Not recorded")
              : "Not recorded",
          )}
        </p>
      </details>
    </>
  );
}
function stateText(p: Proposal) {
  switch (p.state) {
    case "pending":
      return "Saved and awaiting your decision. Nothing has been applied.";
    case "applied":
      return "Already applied. These changes will not run again.";
    case "declined":
      return "Declined. No changes were applied.";
    case "collecting":
      return "Incomplete attempt. It cannot be accepted. Start a fresh attempt from the source to retry.";
    case "failed":
      return "Collection failed. There is no acceptable subset. Start a fresh attempt from the source to retry.";
    case "cancelled":
      return "Stopped. There is no acceptable subset. Start a fresh attempt from the source to retry.";
  }
}

export function StoryReviewPanel({
  id,
  onClose,
}: {
  id: string;
  onClose: () => void;
}) {
  const { reviews } = useServices();
  const [review, setReview] = useState<StoryReview | null>(null);
  useEffect(() => {
    const opened = reviews.open(id);
    setReview(opened);
    return opened.close;
  }, [reviews, id]);
  return review ? (
    <ReviewControls review={review} onClose={onClose} />
  ) : (
    <output>Opening review…</output>
  );
}

function ReviewControls({
  review,
  onClose,
}: {
  review: StoryReview;
  onClose: () => void;
}) {
  const { workspace } = useServices();
  const state = useStore(review.state);
  const title = useId();
  const section = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const outcome = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    let mounted = true;
    const opener = document.activeElement;
    void review.ready.then(() => {
      const active = document.activeElement;
      if (
        mounted &&
        (active === opener ||
          active === document.body ||
          (active && section.current?.contains(active)))
      )
        heading.current?.focus();
    });
    return () => {
      mounted = false;
    };
  }, [review]);
  // Focus only once the outcome exists in the committed DOM. A response
  // must never pull focus back from wherever the writer has gone.
  useEffect(() => {
    if (!state.message) return;
    const active = document.activeElement;
    if (
      active === document.body ||
      (active && section.current?.contains(active))
    )
      outcome.current?.focus();
  }, [state.message]);
  const p = state.proposal;
  return (
    <section
      ref={section}
      className="story-review"
      aria-labelledby={title}
      onKeyDown={(event) => {
        if (
          event.key === "Escape" &&
          !event.defaultPrevented &&
          !event.nativeEvent.isComposing
        ) {
          event.preventDefault();
          event.stopPropagation();
          review.close();
          onClose();
        }
      }}
    >
      <div className="review-heading">
        <h3 ref={heading} tabIndex={-1} id={title}>
          Review story changes
        </h3>
        <button
          type="button"
          className="button"
          onClick={() => {
            review.close();
            onClose();
          }}
        >
          Close review
        </button>
      </div>
      {state.busy === "opening" && <output>Reading saved review…</output>}
      {p && <StoryReviewContents proposal={p} />}
      {state.message && (
        <p
          ref={outcome}
          tabIndex={-1}
          className={state.failed ? "save-problem" : "review-outcome"}
          role={state.failed ? "alert" : "status"}
        >
          {state.message}
        </p>
      )}
      {workspace.readOnly && (
        <p>This tab is read-only. Decide in the tab that holds this world.</p>
      )}
      {!workspace.readOnly &&
        p &&
        (p.state === "pending" || p.state === "collecting") && (
          <div className="review-actions">
            {p.state === "pending" && (
              <button
                type="button"
                className="button"
                aria-disabled={Boolean(state.busy)}
                onClick={() => {
                  if (!state.busy) void review.accept();
                }}
              >
                {state.busy === "accept"
                  ? "Applying…"
                  : state.failed
                    ? "Try applying again"
                    : "Accept all changes"}
              </button>
            )}
            <button
              type="button"
              className="button"
              aria-disabled={Boolean(state.busy)}
              onClick={() => {
                if (!state.busy) void review.decline();
              }}
            >
              {state.busy === "decline" ? "Declining…" : "Decline changes"}
            </button>
          </div>
        )}
    </section>
  );
}

/** Always reads the active world's current records; no fixture is shipped. */
export function SavedStoryReviews() {
  const { reviews, bible } = useServices();
  const reading = useStore(bible.state);
  const inventory = useStore(reviews.inventory);
  const [review, setReview] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    void reading;
    void reviews.refresh();
  }, [reviews, reading]);
  if (
    !inventory.problem &&
    !inventory.proposals.length &&
    !inventory.invalid.length &&
    !review
  )
    return null;
  return (
    <section className="saved-reviews" aria-label="Saved story reviews">
      <h2>Story changes</h2>
      {inventory.loading && <output>Reading saved proposals…</output>}
      {inventory.problem && (
        <p role="alert" className="save-problem">
          Reviews could not be read. {inventory.problem}
        </p>
      )}
      <button
        type="button"
        className="button"
        onClick={() => void reviews.refresh()}
      >
        Refresh reviews
      </button>
      <ul className="review-list">
        {inventory.proposals.map((p) => (
          <li key={p.id}>
            <span>
              {p.source.kind} · {p.state} <small>({p.id})</small>
            </span>
            <button
              type="button"
              className="button"
              aria-label={`Open review from ${p.source.kind} (${p.id})`}
              onClick={(event) => {
                trigger.current = event.currentTarget;
                setReview(p.id);
              }}
            >
              Open review
            </button>
          </li>
        ))}
      </ul>
      {inventory.invalid.map((row) => (
        <p key={row.id} className="save-problem">
          Unavailable review ({row.id}): {row.message}
        </p>
      ))}
      {review && (
        <StoryReviewPanel
          key={review}
          id={review}
          onClose={() => {
            setReview(null);
            trigger.current?.focus();
          }}
        />
      )}
    </section>
  );
}
