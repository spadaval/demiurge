import type { StreamFn } from "@earendil-works/pi-agent-core";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type BookkeepingBounds,
  type BookkeepingSuggestion,
  captureProseSnapshot,
} from "~/agent/bookkeeping";
import { labelOf } from "~/generate/profile";
import type { BackendProfile, Fetch } from "~/llm/types";
import type { DocumentSession } from "~/workspace/document-session";
import {
  applyBookkeeping,
  bookkeepingBranches,
  bookkeepingPassageMessage,
  bookkeepingSlot,
  collectBookkeeping,
  DEFAULT_IDLE_DELAY_MS,
  DEFAULT_MAX_AUTO_RUNS,
  DEFAULT_MIN_AUTO_INTERVAL_MS,
  dismissBookkeeping,
  stopBookkeeping,
  updateBookkeeping,
} from "./bookkeeping-work";
import { useServices, useStore } from "./hooks";
import { getPassagesController } from "./passages-controller";
import { TextComparison } from "./text-comparison";
import "./bookkeeping.css";
export interface BookkeepingProps {
  readonly session: DocumentSession;
  readonly profile: BackendProfile | null;
  /**
   * Optional key for the active passage alternative or branch. Changing it
   * immediately marks staged suggestions stale and cancels any auto review.
   */
  readonly activeKey?: string | null;
  /** Optional fetch override for the LLM transport (defaults to global fetch). */
  readonly fetch?: Fetch;
  /** Optional Pi `StreamFn` override (primarily for scripted tests). */
  readonly streamFn?: StreamFn;
  /** Idle wait after the last edit before opt-in auto review runs (ms). */
  readonly idleDelayMs?: number;
  /** Maximum automatic reviews per world/version/document session. */
  readonly maxAutoRuns?: number;
  /** Minimum interval between automatic reviews (ms). */
  readonly minAutoIntervalMs?: number;
  /** Minimum word count before automatic review runs. */
  readonly minAutoWords?: number;
  /** Optional bounds override for Pi agent runs. */
  readonly bounds?: BookkeepingBounds;
  /** Clock override for tests. */
  readonly now?: () => number;
}

function commandLabel(suggestion: BookkeepingSuggestion): string {
  switch (suggestion.command.type) {
    case "updateScene":
      return "updateScene";
    case "updateActor":
      return "updateActor";
    case "updateObject":
      return "updateObject";
    case "updateEntity":
      return "updateEntity";
    case "addFact":
      return "addFact";
    case "addOpenQuestion":
      return "addOpenQuestion · conflict";
    default:
      return suggestion.command.type;
  }
}

export function Bookkeeping(props: BookkeepingProps) {
  const {
    session,
    profile,
    idleDelayMs = DEFAULT_IDLE_DELAY_MS,
    maxAutoRuns = DEFAULT_MAX_AUTO_RUNS,
    minAutoIntervalMs = DEFAULT_MIN_AUTO_INTERVAL_MS,
    now = Date.now,
  } = props;
  const services = useServices();
  const { documentWork, bible, workspace } = services;
  const slot = bookkeepingSlot(documentWork, session.documentId);
  const {
    review,
    states,
    progress,
    errorMessage,
    autoEnabled,
    autoRunsUsed,
    reviewLifetime,
    reviewRevision,
    reviewBranches,
  } = useStore(slot.state);
  const passages = useStore(getPassagesController(session).state);
  const branchKey = bookkeepingBranches(passages);
  const passageMessage = bookkeepingPassageMessage(passages);
  const activeKey =
    props.activeKey ?? branchKey ?? review?.snapshot.activeKey ?? null;
  const lifetime = useStore(documentWork.lifetime);
  const revision = useStore(slot.revision);
  const availability = useStore(slot.availability);
  const bibleState = useStore(bible.state);
  const readOnly = session.readOnly || workspace.readOnly;
  const [liveSnapshot, setLiveSnapshot] = useState(() =>
    captureProseSnapshot(session, { activeKey }),
  );
  const propsRef = useRef(props);
  propsRef.current = props;
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearIdleTimer = useCallback(() => {
    if (idleTimer.current !== null) clearTimeout(idleTimer.current);
    idleTimer.current = null;
  }, []);
  const cancelActiveRun = () => stopBookkeeping(slot);
  const startReview = (source: "manual" | "auto") => {
    clearIdleTimer();
    return collectBookkeeping(services, slot, props, source);
  };
  useEffect(
    () => documentWork.lifetime.subscribe(clearIdleTimer),
    [documentWork, clearIdleTimer],
  );
  useEffect(() => {
    if (
      slot.state.get().run?.source === "auto" &&
      slot.state.get().activeKey !== activeKey
    )
      stopBookkeeping(slot);
    updateBookkeeping(slot, { activeKey });
    const initial = captureProseSnapshot(session, { activeKey });
    setLiveSnapshot(initial);
    let previous = initial.fingerprint;
    const stop = session.status.subscribe(() => {
      const next = captureProseSnapshot(session, { activeKey });
      if (next.fingerprint === previous) return;
      previous = next.fingerprint;
      setLiveSnapshot(next);
      const state = slot.state.get();
      if (state.run?.source === "auto") stopBookkeeping(slot);
      clearIdleTimer();
      if (
        !state.autoEnabled ||
        !profile ||
        readOnly ||
        state.autoRunsUsed >= maxAutoRuns
      )
        return;
      const cooldown =
        state.lastAutoRunAt === null
          ? 0
          : Math.max(0, minAutoIntervalMs - (now() - state.lastAutoRunAt));
      idleTimer.current = setTimeout(
        () => {
          idleTimer.current = null;
          void collectBookkeeping(services, slot, propsRef.current, "auto");
        },
        Math.max(idleDelayMs, cooldown),
      );
    });
    return () => {
      stop();
      clearIdleTimer();
    };
  }, [
    services,
    slot,
    session,
    activeKey,
    profile,
    readOnly,
    maxAutoRuns,
    minAutoIntervalMs,
    idleDelayMs,
    now,
    clearIdleTimer,
  ]);
  useEffect(() => {
    if (!autoEnabled) {
      clearIdleTimer();
      if (slot.state.get().run?.source === "auto") stopBookkeeping(slot);
    }
  }, [autoEnabled, slot, clearIdleTimer]);
  const setAutoEnabled = (enabled: boolean) =>
    updateBookkeeping(slot, { autoEnabled: enabled });
  const setErrorMessage = (message: string | null) =>
    updateBookkeeping(slot, { errorMessage: message });
  const applySuggestion = (suggestion: BookkeepingSuggestion) =>
    applyBookkeeping(services, slot, suggestion, now);
  const dismissSuggestion = (suggestion: BookkeepingSuggestion) =>
    dismissBookkeeping(slot, suggestion);
  const clearReview = () => {
    if (slot.state.get().review !== review) return;
    clearIdleTimer();
    slot.discard();
  };
  const running = progress !== null;
  const applying = [...states.values()].some((s) => s.kind === "applying");
  const expired = reviewLifetime !== lifetime;
  const removed = reviewRevision !== revision;
  const proseChanged =
    review !== null &&
    branchKey !== null &&
    (review.snapshot.documentId !== session.documentId ||
      review.snapshot.fingerprint !== liveSnapshot.fingerprint ||
      reviewBranches !== branchKey);
  const isStale = review !== null && (expired || removed || proseChanged);
  const visibleSuggestions =
    review?.suggestions.filter((s) => states.get(s.id)?.kind !== "dismissed") ??
    [];
  const pendingCount =
    review?.suggestions.filter((s) => {
      const kind = states.get(s.id)?.kind;
      return kind === "pending" || kind === "error";
    }).length ?? 0;
  if (availability !== "available")
    return (
      <section className="bookkeeping" aria-label="Bookkeeping">
        <p>
          {availability === "trash"
            ? "Restore the source from Trash, then re-review before applying."
            : "The source is unavailable. Discard this orphaned review."}
        </p>
        <button type="button" disabled={slot.busy()} onClick={clearReview}>
          Discard Bookkeeping
        </button>
      </section>
    );
  const autoExhausted = autoRunsUsed >= maxAutoRuns;
  const canReview =
    branchKey !== null &&
    profile !== null &&
    !running &&
    !applying &&
    liveSnapshot.prose !== "" &&
    bibleState.kind === "ready";

  const metaText = (() => {
    if (profile === null) return "No agent model configured";
    if (running) return labelOf(profile);
    if (isStale) return `${labelOf(profile)} · stale`;
    if (review !== null) {
      if (pendingCount > 0) {
        return `${labelOf(profile)} · ${pendingCount} to review`;
      }
      return `${labelOf(profile)} · reviewed`;
    }
    return labelOf(profile);
  })();

  const reviewButtonLabel = isStale || review !== null ? "Re-review" : "Review";

  return (
    <section
      className="bookkeeping"
      aria-label="Bookkeeping"
      data-stale={isStale ? "true" : undefined}
    >
      <div className="bookkeeping-bar">
        <div className="bookkeeping-head">
          <h2 className="bookkeeping-label">Bookkeeping</h2>
          <span
            className="bookkeeping-meta"
            data-stale={isStale ? "true" : undefined}
          >
            {metaText}
          </span>
        </div>

        <div className="bookkeeping-controls">
          {profile !== null && !readOnly && (
            <label
              className="bookkeeping-toggle"
              data-active={autoEnabled ? "true" : undefined}
              title={
                autoExhausted
                  ? `Automatic review limit reached (${autoRunsUsed}/${maxAutoRuns} this session). Use Review manually.`
                  : "Opt in to review automatically after you pause writing."
              }
            >
              <input
                type="checkbox"
                checked={autoEnabled}
                onChange={(event) => setAutoEnabled(event.target.checked)}
              />
              <span>
                Auto on idle
                {autoEnabled || autoRunsUsed > 0
                  ? ` (${autoRunsUsed}/${maxAutoRuns})`
                  : ""}
              </span>
            </label>
          )}

          {running ? (
            <button
              type="button"
              className="bookkeeping-btn"
              onClick={cancelActiveRun}
            >
              Stop
            </button>
          ) : (
            <button
              type="button"
              className="bookkeeping-btn"
              disabled={!canReview}
              title={
                profile === null
                  ? "Configure an agent model in Settings to run bookkeeping."
                  : liveSnapshot.prose === ""
                    ? "Write some prose before running bookkeeping."
                    : undefined
              }
              onClick={() => void startReview("manual")}
            >
              {reviewButtonLabel}
            </button>
          )}
        </div>
      </div>

      {progress !== null && (
        <output className="bookkeeping-status" aria-live="polite">
          {progress.detail}
        </output>
      )}

      {passageMessage !== null && (
        <output className="bookkeeping-notice">{passageMessage}</output>
      )}

      {errorMessage !== null && (
        <div className="bookkeeping-error" role="alert">
          <span>{errorMessage}</span>
          <button
            type="button"
            className="bookkeeping-action bookkeeping-action-quiet"
            onClick={() => setErrorMessage(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {isStale && (
        <output className="bookkeeping-notice">
          <span>
            {proseChanged
              ? "Prose changed since this review. Re-review before applying changes."
              : removed
                ? "The source was removed or restored. Re-review before applying changes."
                : "The page returned from the browser cache. Re-review before applying changes."}
          </span>
          {profile !== null && !running && !applying && (
            <button
              type="button"
              className="bookkeeping-action"
              disabled={!canReview}
              onClick={() => void startReview("manual")}
            >
              Re-review
            </button>
          )}
        </output>
      )}

      {review !== null && visibleSuggestions.length > 0 && (
        <ul className="bookkeeping-list" aria-label="Suggested bible updates">
          {visibleSuggestions.map((suggestion) => {
            const state = states.get(suggestion.id) ?? { kind: "pending" };
            const applied = state.kind === "applied";
            const applying = state.kind === "applying";
            const applyDisabled =
              branchKey === null ||
              isStale ||
              readOnly ||
              running ||
              applied ||
              applying;

            return (
              <li
                key={suggestion.id}
                className="bookkeeping-row"
                data-kind={suggestion.kind}
                data-state={state.kind}
              >
                <div className="bookkeeping-row-head">
                  <span className="bookkeeping-row-kind">
                    {suggestion.title}
                  </span>
                  {suggestion.subjects.length > 0 && (
                    <span className="bookkeeping-row-subjects">
                      {suggestion.subjects
                        .map((item) => item.label)
                        .join(" · ")}
                    </span>
                  )}
                </div>

                {suggestion.kind === "summary" ? (
                  <TextComparison
                    before={
                      review.subject.kind === "document"
                        ? null
                        : review.subject.currentSummary
                    }
                    after={suggestion.text}
                    beforeLabel="Current at review"
                    afterLabel="Suggested summary"
                    stale={isStale}
                  />
                ) : (
                  <p className="bookkeeping-row-text">{suggestion.text}</p>
                )}

                <p className="bookkeeping-row-rationale">
                  {suggestion.rationale}
                </p>

                {suggestion.evidence !== undefined && (
                  <blockquote className="bookkeeping-excerpt">
                    {suggestion.evidence}
                  </blockquote>
                )}

                <div className="bookkeeping-row-foot">
                  <span className="bookkeeping-row-cmd">
                    {commandLabel(suggestion)}
                  </span>

                  <div className="bookkeeping-row-actions">
                    {applied ? (
                      <span className="bookkeeping-meta">Applied</span>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="bookkeeping-action"
                          disabled={applyDisabled}
                          title={
                            isStale
                              ? "Re-review current prose before applying."
                              : readOnly
                                ? "This tab is read-only."
                                : undefined
                          }
                          onClick={() => void applySuggestion(suggestion)}
                        >
                          {applying ? "Applying…" : "Apply"}
                        </button>
                        <button
                          type="button"
                          className="bookkeeping-action bookkeeping-action-quiet"
                          disabled={applying}
                          onClick={() => dismissSuggestion(suggestion)}
                        >
                          Dismiss
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {state.kind === "applied" && state.note !== undefined && (
                  <p className="bookkeeping-row-result">{state.note}</p>
                )}

                {state.kind === "error" && (
                  <p
                    className="bookkeeping-row-result"
                    data-error="true"
                    role="alert"
                  >
                    {state.message}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {review !== null && visibleSuggestions.length === 0 && (
        <div className="bookkeeping-empty">
          <span>
            {review.suggestions.length === 0
              ? review.note || "No bookkeeping changes suggested."
              : "All suggestions handled."}
          </span>
          <button
            type="button"
            className="bookkeeping-action bookkeeping-action-quiet"
            disabled={slot.busy()}
            onClick={clearReview}
          >
            Clear
          </button>
        </div>
      )}

      {review !== null &&
        (review.toolTrace.length > 0 || visibleSuggestions.length > 0) && (
          <div className="bookkeeping-foot">
            {review.toolTrace.length > 0 ? (
              <details className="bookkeeping-trace">
                <summary>
                  {review.toolTrace.length}{" "}
                  {review.toolTrace.length === 1 ? "tool call" : "tool calls"}
                  {review.reachedLimit ? " · limit reached" : ""}
                </summary>
                <ul>
                  {review.toolTrace.map((entry, index) => (
                    <li key={`${entry.toolName}-${index}`}>
                      {entry.toolName}: {entry.summary}
                    </li>
                  ))}
                </ul>
              </details>
            ) : (
              <span />
            )}

            {visibleSuggestions.length > 0 && (
              <button
                type="button"
                className="bookkeeping-action bookkeeping-action-quiet"
                disabled={slot.busy()}
                onClick={clearReview}
              >
                Clear review
              </button>
            )}
          </div>
        )}
    </section>
  );
}
