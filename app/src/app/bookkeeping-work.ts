import { err, ok, okAsync } from "neverthrow";
import {
  type BookkeepingProgress,
  type BookkeepingResult,
  type BookkeepingSuggestion,
  captureProseSnapshot,
  runBookkeeping,
} from "~/agent/bookkeeping";
import { applyBookkeepingApproval } from "~/agent/bookkeeping-approval";
import type { DocumentSession } from "~/workspace/document-session";
import type { ArticleSubject } from "./article-drafts";
import type { BookkeepingProps } from "./bookkeeping";
import type { DocumentWork } from "./document-work";
import type { AppServices } from "./hooks";
import { getPassagesController } from "./passages-controller";

export const DEFAULT_IDLE_DELAY_MS = 12_000;
export const DEFAULT_MAX_AUTO_RUNS = 3;
export const DEFAULT_MIN_AUTO_INTERVAL_MS = 60_000;
export const DEFAULT_MIN_AUTO_WORDS = 5;
const AUTO_BOUNDS = {
  maxTurns: 4,
  maxToolCalls: 6,
  maxSuggestions: 6,
  maxProseChars: 8_000,
  maxOutputTokens: 1_000,
};
type SuggestionState =
  | { readonly kind: "pending" | "applying" | "dismissed" }
  | { readonly kind: "applied"; readonly note?: string }
  | { readonly kind: "error"; readonly message: string };
interface ActiveRun {
  readonly source: "manual" | "auto";
  readonly controller: AbortController;
}
interface ReviewState {
  review: BookkeepingResult | null;
  states: ReadonlyMap<string, SuggestionState>;
  progress: BookkeepingProgress | null;
  errorMessage: string | null;
  run: ActiveRun | null;
  autoEnabled: boolean;
  autoRunsUsed: number;
  lastAutoRunAt: number | null;
  lastReviewedFingerprint: string | null;
  reviewLifetime: number;
  reviewRevision: number;
  reviewScope: string | undefined;
  reviewBranches: string;
  activeKey: string | null;
}
const registered = new WeakSet<object>();
export function bookkeepingSlot(work: DocumentWork, documentId: string) {
  const slot = work.slot<ReviewState>(documentId, "bookkeeping", {
    title: "Bookkeeping",
    initial: (previous) => ({
      review: null,
      states: new Map(),
      progress: null,
      errorMessage: null,
      run: null,
      // Discard and toolbar remounts cannot replenish the opt-in allowance.
      autoEnabled: previous?.autoEnabled ?? false,
      autoRunsUsed: previous?.autoRunsUsed ?? 0,
      lastAutoRunAt: previous?.lastAutoRunAt ?? null,
      lastReviewedFingerprint: previous?.lastReviewedFingerprint ?? null,
      reviewLifetime: -1,
      reviewRevision: -1,
      reviewScope: undefined,
      reviewBranches: "",
      activeKey: null,
    }),
    pending: (s) =>
      !!(s.progress || s.errorMessage) ||
      !!s.review?.suggestions.some((item) => {
        const kind = s.states.get(item.id)?.kind;
        return kind === "pending" || kind === "error" || kind === "applying";
      }),
    busy: (s) =>
      !!s.run || [...s.states.values()].some((s) => s.kind === "applying"),
  });
  if (!registered.has(slot)) {
    registered.add(slot);
    work.lifetime.subscribe(() => stopBookkeeping(slot));
  }
  return slot;
}
export type BookkeepingSlot = ReturnType<typeof bookkeepingSlot>;
export function updateBookkeeping(
  slot: BookkeepingSlot,
  patch: Partial<ReviewState>,
) {
  slot.state.set({ ...slot.state.get(), ...patch });
}
export function stopBookkeeping(slot: BookkeepingSlot) {
  slot.state.get().run?.controller.abort();
  updateBookkeeping(slot, { run: null, progress: null });
}
const branches = (session: DocumentSession) =>
  getPassagesController(session)
    .state.get()
    .branches.map((b) => b.activeVersionId)
    .join("/");
const isApplying = (slot: BookkeepingSlot) =>
  [...slot.state.get().states.values()].some((s) => s.kind === "applying");

/** Only these asynchronous operations retain an editor. Idle slots contain data. */
export async function collectBookkeeping(
  services: AppServices,
  slot: BookkeepingSlot,
  props: BookkeepingProps,
  source: "manual" | "auto",
) {
  const { profile, activeKey = null, bounds, now = Date.now } = props;
  const state = slot.state.get();
  if (
    !profile ||
    services.documentWork.departed() ||
    state.run ||
    isApplying(slot) ||
    services.workspace.readOnly ||
    props.session.readOnly
  )
    return;
  if (slot.availability.get() !== "available") return;
  const snapshot = captureProseSnapshot(props.session, {
    activeKey,
    ...bounds,
  });
  if (!snapshot.prose) {
    if (source === "manual")
      updateBookkeeping(slot, {
        errorMessage: "Write some prose before running bookkeeping.",
      });
    return;
  }
  if (source === "auto") {
    if (
      !state.autoEnabled ||
      snapshot.wordCount < (props.minAutoWords ?? DEFAULT_MIN_AUTO_WORDS) ||
      snapshot.fingerprint === state.lastReviewedFingerprint ||
      state.autoRunsUsed >= (props.maxAutoRuns ?? DEFAULT_MAX_AUTO_RUNS) ||
      (state.lastAutoRunAt !== null &&
        now() - state.lastAutoRunAt <
          (props.minAutoIntervalMs ?? DEFAULT_MIN_AUTO_INTERVAL_MS))
    )
      return;
  }
  const run = { source, controller: new AbortController() };
  const lifetime = services.documentWork.lifetime.get();
  const revision = slot.revision.get();
  const scope = services.history?.active;
  updateBookkeeping(slot, {
    run,
    activeKey,
    errorMessage: null,
    progress: { phase: "loading", detail: "Starting bookkeeping review…" },
    ...(source === "auto"
      ? { autoRunsUsed: state.autoRunsUsed + 1, lastAutoRunAt: now() }
      : {}),
  });
  const release = services.reviewWork.operations.hold();
  try {
    await slot.operate(async (session) => {
      const initialBranches = branches(session);
      const changed = () => {
        if (
          slot.state.get().run === run &&
          run.source === "auto" &&
          (captureProseSnapshot(session, { activeKey }).fingerprint !==
            snapshot.fingerprint ||
            branches(session) !== initialBranches)
        )
          stopBookkeeping(slot);
      };
      const unsubscribe = session.status.subscribe(changed);
      try {
        const outcome = await runBookkeeping({
          storage: services.bible.storage,
          profile,
          snapshot,
          fallbackTitle: session.title.get(),
          signal: run.controller.signal,
          ...(source === "auto"
            ? { bounds: { ...AUTO_BOUNDS, ...bounds } }
            : bounds
              ? { bounds }
              : {}),
          ...(props.fetch ? { fetch: props.fetch } : {}),
          ...(props.streamFn ? { streamFn: props.streamFn } : {}),
          onProgress: (progress) => {
            if (slot.state.get().run === run)
              updateBookkeeping(slot, { progress });
          },
        });
        if (slot.state.get().run !== run) return;
        if (outcome.isErr()) {
          if (outcome.error.kind !== "aborted")
            updateBookkeeping(slot, { errorMessage: outcome.error.message });
          return;
        }
        if (slot.revision.get() === revision) slot.invalidated.set(false);
        updateBookkeeping(slot, {
          review: outcome.value,
          states: new Map(
            outcome.value.suggestions.map((s) => [s.id, { kind: "pending" }]),
          ),
          lastReviewedFingerprint: snapshot.fingerprint,
          reviewLifetime: lifetime,
          reviewRevision: revision,
          reviewScope: scope,
          reviewBranches: initialBranches,
        });
      } finally {
        unsubscribe();
      }
    });
  } catch (cause) {
    if (slot.state.get().run === run)
      updateBookkeeping(slot, {
        errorMessage: `Could not complete the review. Re-review to try again. ${cause instanceof Error ? cause.message : "An unexpected error occurred."}`,
      });
  } finally {
    if (slot.state.get().run === run)
      updateBookkeeping(slot, { run: null, progress: null });
    release();
  }
}

export async function applyBookkeeping(
  services: AppServices,
  slot: BookkeepingSlot,
  suggestion: BookkeepingSuggestion,
  now = Date.now,
) {
  const original = slot.state.get();
  const review = original.review;
  const approval = suggestion.approval;
  if (
    !review ||
    !approval ||
    !review.suggestions.includes(suggestion) ||
    original.run ||
    original.states.get(suggestion.id)?.kind === "applying" ||
    services.workspace.readOnly
  )
    return;
  const setState = (state: SuggestionState) =>
    updateBookkeeping(slot, {
      states: new Map(slot.state.get().states).set(suggestion.id, state),
    });
  const release = services.reviewWork.operations.hold();
  setState({ kind: "applying" });
  try {
    await slot.operate(async (session) => {
      const valid = () => {
        const live = slot.state.get();
        if (
          services.documentWork.departed() ||
          services.documentWork.lifetime.get() !== original.reviewLifetime ||
          slot.revision.get() !== original.reviewRevision ||
          slot.availability.get() !== "available" ||
          live.review !== review ||
          session.readOnly ||
          live.activeKey !== review.snapshot.activeKey ||
          services.history?.active !== original.reviewScope ||
          services.appUpdate.state.get().reloading ||
          live.states.get(suggestion.id)?.kind === "dismissed"
        )
          return err({
            kind: "invalid_story" as const,
            message:
              "This review has closed or changed. Re-review before applying.",
          });
        if (
          approval.sourceFingerprint !== review.snapshot.fingerprint ||
          captureProseSnapshot(session, { activeKey: live.activeKey })
            .fingerprint !== review.snapshot.fingerprint ||
          branches(session) !== original.reviewBranches
        )
          return err({
            kind: "invalid_story" as const,
            message:
              "Prose changed since this review. Re-review before applying.",
          });
        const command = approval.command;
        if (
          command.type === "setArticleMetadata" &&
          services.articles.pending(command.ref as ArticleSubject)
        )
          return err({
            kind: "invalid_story" as const,
            message:
              "Save or discard the unfinished article summary, then re-review before applying.",
          });
        return ok(undefined);
      };
      const applied = await applyBookkeepingApproval(
        services.bible.storage,
        approval,
        valid,
        now(),
        () =>
          services.history?.store
            ? services.history.store
                .state()
                .map((s) => s.catalog.active === original.reviewScope)
            : okAsync(true),
      );
      await services.bible.refresh();
      if (slot.state.get().review !== review) return;
      if (applied.isErr()) {
        setState({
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
      } else if (services.bible.error.get() !== null) {
        setState({
          kind: "error",
          message:
            "The change was saved, but the story view could not be refreshed. Retry this suggestion to refresh the saved story.",
        });
      } else
        setState({
          kind: "applied",
          ...(applied.value.note ? { note: applied.value.note } : {}),
        });
    });
  } catch (cause) {
    if (slot.state.get().review === review)
      setState({
        kind: "error",
        message: `Could not confirm the save. Check the saved story, then retry this suggestion. ${cause instanceof Error ? cause.message : "An unexpected error occurred."}`,
      });
  } finally {
    if (slot.state.get().states.get(suggestion.id)?.kind === "applying")
      setState({
        kind: "error",
        message: "The source is unavailable. Re-review before applying.",
      });
    release();
  }
}
