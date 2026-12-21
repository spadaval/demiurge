import type { StreamFn } from "@earendil-works/pi-agent-core";
import { err, ok, okAsync } from "neverthrow";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type BookkeepingBounds,
  type BookkeepingProgress,
  type BookkeepingResult,
  type BookkeepingSuggestion,
  captureProseSnapshot,
  type ProseSnapshot,
  runBookkeeping,
} from "~/agent/bookkeeping";
import { applyBookkeepingApproval } from "~/agent/bookkeeping-approval";
import { labelOf } from "~/generate/profile";
import type { BackendProfile, Fetch } from "~/llm/types";
import type { DocumentSession } from "~/workspace/document-session";
import { useReloadGuard } from "~/workspace/reload-guard";
import type { ArticleSubject } from "./article-drafts";
import { useServices, useStore } from "./hooks";
import { getPassagesController } from "./passages-controller";
import "./bookkeeping.css";

const DEFAULT_IDLE_DELAY_MS = 12_000;
const DEFAULT_MAX_AUTO_RUNS = 3;
const DEFAULT_MIN_AUTO_INTERVAL_MS = 60_000;
const DEFAULT_MIN_AUTO_WORDS = 5;

const AUTO_BOUNDS: BookkeepingBounds = {
  maxTurns: 4,
  maxToolCalls: 6,
  maxSuggestions: 6,
  maxProseChars: 8_000,
  maxOutputTokens: 1_000,
};

type SuggestionState =
  | { readonly kind: "pending" }
  | { readonly kind: "applying" }
  | { readonly kind: "applied"; readonly note?: string }
  | { readonly kind: "dismissed" }
  | { readonly kind: "error"; readonly message: string };

interface ActiveRun {
  readonly id: number;
  readonly source: "manual" | "auto";
  readonly controller: AbortController;
}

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
  /** Maximum automatic reviews per mount/session. */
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

/**
 * Compact Night Edition bookkeeping strip for an open scene or World Wiki
 * article.
 *
 * - Performs NO inference on mount or by default.
 * - Lazily loads Pi Agent Core only when the writer runs a review or enables
 *   opt-in automatic review on idle after writing.
 * - Stages summary, inferred fact and discrepancy suggestions for explicit
 *   writer approval before applying via existing story bible commands.
 * - Protects against stale prose edits and alternative switches.
 */
export function Bookkeeping({
  session,
  profile,
  activeKey = null,
  fetch: fetchFn,
  streamFn,
  idleDelayMs = DEFAULT_IDLE_DELAY_MS,
  maxAutoRuns = DEFAULT_MAX_AUTO_RUNS,
  minAutoIntervalMs = DEFAULT_MIN_AUTO_INTERVAL_MS,
  minAutoWords = DEFAULT_MIN_AUTO_WORDS,
  bounds,
  now = Date.now,
}: BookkeepingProps) {
  const { bible, workspace, articles, reviewWork, history, appUpdate } =
    useServices();
  const bibleState = useStore(bible.state);

  const readOnly = session.readOnly || workspace.readOnly;
  const maxProseChars = bounds?.maxProseChars;

  const [liveSnapshot, setLiveSnapshot] = useState<ProseSnapshot>(() =>
    captureProseSnapshot(session, {
      activeKey,
      ...(maxProseChars !== undefined ? { maxProseChars } : {}),
    }),
  );
  const [review, setReview] = useState<BookkeepingResult | null>(null);
  const [states, setStates] = useState<ReadonlyMap<string, SuggestionState>>(
    () => new Map(),
  );
  const [progress, setProgress] = useState<BookkeepingProgress | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Opt-in automatic review: ALWAYS off by default (no inference by default).
  const [autoEnabled, setAutoEnabled] = useState(false);
  const [autoRunsUsed, setAutoRunsUsed] = useState(0);

  const mountedRef = useRef(true);
  const activeRunRef = useRef<ActiveRun | null>(null);
  const runCounterRef = useRef(0);
  const liveSnapshotRef = useRef(liveSnapshot);
  liveSnapshotRef.current = liveSnapshot;

  const autoEnabledRef = useRef(autoEnabled);
  autoEnabledRef.current = autoEnabled;
  const autoRunsUsedRef = useRef(autoRunsUsed);
  autoRunsUsedRef.current = autoRunsUsed;
  const lastAutoRunAtRef = useRef<number | null>(null);
  const lastReviewedFingerprintRef = useRef<string | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const documentIdRef = useRef(session.documentId);

  const liveRef = useRef({ session, activeKey, review, readOnly });
  liveRef.current = { session, activeKey, review, readOnly };
  const applyingRef = useRef(new Set<string>());
  const dismissedRef = useRef(new Set<string>());
  const reviewBranchesRef = useRef("");
  const reviewScopeRef = useRef(history?.active);
  const departedRef = useRef(false);
  const lifetimeRef = useRef(0);
  const [lifetime, setLifetime] = useState(0);
  const reviewLifetimeRef = useRef(0);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const cancelActiveRun = useCallback(() => {
    const active = activeRunRef.current;
    if (!active) return;
    active.controller.abort();
    activeRunRef.current = null;
    if (mountedRef.current) setProgress(null);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const depart = () => {
      departedRef.current = true;
      lifetimeRef.current += 1;
      setLifetime(lifetimeRef.current);
      clearIdleTimer();
      cancelActiveRun();
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) departedRef.current = false;
    };
    window.addEventListener("pagehide", depart);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("pagehide", depart);
      window.removeEventListener("pageshow", restore);
      mountedRef.current = false;
      clearIdleTimer();
      const active = activeRunRef.current;
      if (active) {
        active.controller.abort();
        activeRunRef.current = null;
      }
    };
  }, [clearIdleTimer, cancelActiveRun]);

  const startReview = useCallback(
    async (source: "manual" | "auto") => {
      if (profile === null || departedRef.current) return;
      if (activeRunRef.current !== null) return;

      const snapshot = captureProseSnapshot(session, {
        activeKey,
        ...(maxProseChars !== undefined ? { maxProseChars } : {}),
      });
      liveSnapshotRef.current = snapshot;
      setLiveSnapshot(snapshot);

      if (snapshot.prose === "") {
        if (source === "manual") {
          setErrorMessage("Write some prose before running bookkeeping.");
        }
        return;
      }

      if (source === "auto") {
        if (!autoEnabledRef.current || readOnly) return;
        if (snapshot.wordCount < minAutoWords) return;
        if (snapshot.fingerprint === lastReviewedFingerprintRef.current) return;
        if (autoRunsUsedRef.current >= maxAutoRuns) return;
        const lastAt = lastAutoRunAtRef.current;
        if (lastAt !== null && now() - lastAt < minAutoIntervalMs) return;

        autoRunsUsedRef.current += 1;
        lastAutoRunAtRef.current = now();
        setAutoRunsUsed(autoRunsUsedRef.current);
      }

      clearIdleTimer();
      setErrorMessage(null);
      setProgress({ phase: "loading", detail: "Starting bookkeeping review…" });

      const controller = new AbortController();
      runCounterRef.current += 1;
      const runId = runCounterRef.current;
      activeRunRef.current = { id: runId, source, controller };

      const effectiveBounds: BookkeepingBounds | undefined =
        source === "auto" ? { ...AUTO_BOUNDS, ...bounds } : bounds;

      const initialLifetime = lifetimeRef.current;
      const initialScope = history?.active;
      const initialBranches = getPassagesController(session)
        .state.get()
        .branches.map((b) => b.activeVersionId)
        .join("/");
      const release = reviewWork.operations.hold();
      let outcome: Awaited<ReturnType<typeof runBookkeeping>>;
      try {
        outcome = await runBookkeeping({
          storage: bible.storage,
          profile,
          snapshot,
          fallbackTitle: session.title.get(),
          signal: controller.signal,
          ...(effectiveBounds ? { bounds: effectiveBounds } : {}),
          ...(fetchFn ? { fetch: fetchFn } : {}),
          ...(streamFn ? { streamFn } : {}),
          onProgress: (next) => {
            if (!mountedRef.current || activeRunRef.current?.id !== runId)
              return;
            setProgress(next);
          },
        });
      } catch (cause) {
        if (mountedRef.current && activeRunRef.current?.id === runId) {
          activeRunRef.current = null;
          setProgress(null);
          setErrorMessage(
            `Could not complete the review. Re-review to try again. ${cause instanceof Error ? cause.message : "An unexpected error occurred."}`,
          );
        }
        return;
      } finally {
        release();
        if (mountedRef.current && activeRunRef.current?.id === runId)
          setProgress(null);
      }

      if (!mountedRef.current || activeRunRef.current?.id !== runId) return;
      activeRunRef.current = null;

      // Re-capture live prose immediately in case the writer edited or switched
      // alternatives while the agent was running.
      const afterSnapshot = captureProseSnapshot(liveRef.current.session, {
        activeKey: liveRef.current.activeKey,
        ...(maxProseChars !== undefined ? { maxProseChars } : {}),
      });
      liveSnapshotRef.current = afterSnapshot;
      setLiveSnapshot(afterSnapshot);

      if (outcome.isErr()) {
        if (outcome.error.kind === "aborted") return;
        setErrorMessage(outcome.error.message);
        return;
      }

      lastReviewedFingerprintRef.current = snapshot.fingerprint;
      reviewLifetimeRef.current = initialLifetime;
      reviewScopeRef.current = initialScope;
      reviewBranchesRef.current = initialBranches;
      dismissedRef.current.clear();
      setReview(outcome.value);
      setStates(
        new Map(
          outcome.value.suggestions.map((item) => [
            item.id,
            { kind: "pending" } as const,
          ]),
        ),
      );
    },
    [
      activeKey,
      bible.storage,
      history,
      reviewWork,
      bounds,
      clearIdleTimer,
      fetchFn,
      maxAutoRuns,
      maxProseChars,
      minAutoIntervalMs,
      minAutoWords,
      now,
      profile,
      readOnly,
      session,
      streamFn,
    ],
  );

  const scheduleAutoReview = useCallback(() => {
    clearIdleTimer();
    if (!autoEnabledRef.current || profile === null || readOnly) return;
    if (autoRunsUsedRef.current >= maxAutoRuns) return;
    const lastAt = lastAutoRunAtRef.current;
    const cooldownRemaining =
      lastAt === null ? 0 : Math.max(0, minAutoIntervalMs - (now() - lastAt));
    const waitMs = Math.max(idleDelayMs, cooldownRemaining);
    idleTimerRef.current = setTimeout(() => {
      idleTimerRef.current = null;
      void startReview("auto");
    }, waitMs);
  }, [
    clearIdleTimer,
    idleDelayMs,
    maxAutoRuns,
    minAutoIntervalMs,
    now,
    profile,
    readOnly,
    startReview,
  ]);

  const handleProseChange = useCallback(() => {
    const next = captureProseSnapshot(session, {
      activeKey,
      ...(maxProseChars !== undefined ? { maxProseChars } : {}),
    });
    if (next.fingerprint === liveSnapshotRef.current.fingerprint) return;
    liveSnapshotRef.current = next;
    setLiveSnapshot(next);

    // Cancel an in-flight automatic review when the writer keeps editing or
    // switches alternatives so we don't spend tokens on stale prose.
    if (activeRunRef.current?.source === "auto") {
      cancelActiveRun();
    }
    if (autoEnabledRef.current) {
      scheduleAutoReview();
    }
  }, [activeKey, cancelActiveRun, maxProseChars, scheduleAutoReview, session]);

  // Reset per-document state when switching documents; re-check fingerprint
  // when the active alternative key changes.
  useEffect(() => {
    if (documentIdRef.current !== session.documentId) {
      documentIdRef.current = session.documentId;
      clearIdleTimer();
      cancelActiveRun();
      setReview(null);
      setStates(new Map());
      setErrorMessage(null);
      lastReviewedFingerprintRef.current = null;
    }
    const next = captureProseSnapshot(session, {
      activeKey,
      ...(maxProseChars !== undefined ? { maxProseChars } : {}),
    });
    if (next.fingerprint !== liveSnapshotRef.current.fingerprint) {
      liveSnapshotRef.current = next;
      setLiveSnapshot(next);
      if (activeRunRef.current?.source === "auto") {
        cancelActiveRun();
      }
    }
  }, [session, activeKey, maxProseChars, clearIdleTimer, cancelActiveRun]);

  // Observe every edit / alternative swap inside the live Plate editor.
  useEffect(() => {
    return session.status.subscribe(handleProseChange);
  }, [session, handleProseChange]);

  // Turning off Auto on idle cancels any pending timer and in-flight auto run.
  useEffect(() => {
    if (!autoEnabled) {
      clearIdleTimer();
      if (activeRunRef.current?.source === "auto") {
        cancelActiveRun();
      }
    }
  }, [autoEnabled, cancelActiveRun, clearIdleTimer]);

  const isStale =
    review !== null &&
    (reviewLifetimeRef.current !== lifetime ||
      review.snapshot.documentId !== session.documentId ||
      review.snapshot.fingerprint !== liveSnapshot.fingerprint);

  const visibleSuggestions = useMemo(() => {
    if (!review) return [];
    return review.suggestions.filter(
      (item) => states.get(item.id)?.kind !== "dismissed",
    );
  }, [review, states]);

  const pendingCount = useMemo(() => {
    if (!review) return 0;
    return review.suggestions.filter((item) => {
      const state = states.get(item.id)?.kind;
      return state === "pending" || state === "error";
    }).length;
  }, [review, states]);

  const applySuggestion = useCallback(
    async (suggestion: BookkeepingSuggestion) => {
      if (!review || readOnly) return;

      if (
        !suggestion.approval ||
        applyingRef.current.has(suggestion.approval.id)
      )
        return;
      const reviewedLifetime = reviewLifetimeRef.current;
      const scope = reviewScopeRef.current;
      const branches = () =>
        getPassagesController(session)
          .state.get()
          .branches.map((b) => b.activeVersionId)
          .join("/");
      const reviewedBranches = reviewBranchesRef.current;
      const valid = () => {
        const live = liveRef.current;
        if (
          !mountedRef.current ||
          departedRef.current ||
          lifetimeRef.current !== reviewedLifetime ||
          live.session !== session ||
          live.review !== review ||
          live.readOnly ||
          live.activeKey !== activeKey ||
          history?.active !== scope ||
          appUpdate.state.get().reloading ||
          dismissedRef.current.has(suggestion.id)
        )
          return err({
            kind: "invalid_story" as const,
            message:
              "This review has closed or changed. Re-review before applying.",
          });
        const snapshot = captureProseSnapshot(session, {
          activeKey: live.activeKey,
        });
        if (
          suggestion.approval?.sourceFingerprint !==
            review.snapshot.fingerprint ||
          snapshot.fingerprint !== review.snapshot.fingerprint ||
          branches() !== reviewedBranches
        )
          return err({
            kind: "invalid_story" as const,
            message:
              "Prose changed since this review. Re-review before applying.",
          });
        const command = suggestion.approval?.command;
        if (
          command?.type === "setArticleMetadata" &&
          articles.pending(command.ref as ArticleSubject)
        )
          return err({
            kind: "invalid_story" as const,
            message:
              "Save or discard the unfinished article summary, then re-review before applying.",
          });
        return ok(undefined);
      };
      const allowed = valid();
      if (allowed.isErr()) {
        setStates((prev) =>
          new Map(prev).set(suggestion.id, {
            kind: "error",
            message: allowed.error.message,
          }),
        );
        return;
      }
      applyingRef.current.add(suggestion.approval.id);

      setStates((prev) => {
        const next = new Map(prev);
        next.set(suggestion.id, { kind: "applying" });
        return next;
      });

      const release = reviewWork.operations.hold();
      try {
        const applied = await applyBookkeepingApproval(
          bible.storage,
          suggestion.approval,
          valid,
          now(),
          () =>
            history?.store
              ? history.store
                  .state()
                  .map((state) => state.catalog.active === scope)
              : okAsync(true),
        );
        await bible.refresh();
        if (!mountedRef.current || liveRef.current.review !== review) return;

        if (applied.isErr()) {
          setStates((prev) => {
            const next = new Map(prev);
            next.set(suggestion.id, {
              kind: "error",
              message:
                applied.error.kind === "failure"
                  ? `Could not confirm the save. Check the saved story, then retry this suggestion. ${applied.error.message}`
                  : applied.error.kind === "not_found"
                    ? "The source document is unavailable. Restore it and re-review, or dismiss this suggestion."
                    : "message" in applied.error
                      ? applied.error.message
                      : "This world is read-only.",
            });
            return next;
          });
          return;
        }

        if (bible.error.get() !== null) {
          setStates((prev) =>
            new Map(prev).set(suggestion.id, {
              kind: "error",
              message:
                "The change was saved, but the story view could not be refreshed. Retry this suggestion to refresh the saved story.",
            }),
          );
          return;
        }
        setStates((prev) => {
          const next = new Map(prev);
          next.set(suggestion.id, {
            kind: "applied",
            ...(applied.value.note ? { note: applied.value.note } : {}),
          });
          return next;
        });
      } catch (cause) {
        if (mountedRef.current && liveRef.current.review === review)
          setStates((prev) =>
            new Map(prev).set(suggestion.id, {
              kind: "error",
              message: `Could not confirm the save. Check the saved story, then retry this suggestion. ${cause instanceof Error ? cause.message : "An unexpected error occurred."}`,
            }),
          );
      } finally {
        applyingRef.current.delete(suggestion.approval.id);
        release();
      }
    },
    [
      activeKey,
      bible,
      articles,
      reviewWork,
      history,
      appUpdate,
      now,
      readOnly,
      review,
      session,
    ],
  );

  const dismissSuggestion = useCallback((id: string) => {
    dismissedRef.current.add(id);
    setStates((prev) => {
      const next = new Map(prev);
      next.set(id, { kind: "dismissed" });
      return next;
    });
  }, []);

  const clearReview = useCallback(() => {
    liveRef.current.review = null;
    setReview(null);
    setStates(new Map());
    setErrorMessage(null);
  }, []);

  const running = progress !== null;
  useReloadGuard(
    running ? "Finish or stop Bookkeeping before reloading this tab." : null,
  );
  const autoExhausted = autoRunsUsed >= maxAutoRuns;
  const canReview =
    profile !== null &&
    !running &&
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
            Prose changed since this review. Re-review before applying changes.
          </span>
          {profile !== null && !running && (
            <button
              type="button"
              className="bookkeeping-action"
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
            const applyDisabled = isStale || readOnly || applied || applying;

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

                <p className="bookkeeping-row-text">{suggestion.text}</p>

                {suggestion.previousText !== undefined && (
                  <p className="bookkeeping-row-prev">
                    Current: {suggestion.previousText}
                  </p>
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
                          onClick={() => dismissSuggestion(suggestion.id)}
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
