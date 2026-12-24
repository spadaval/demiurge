import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { same } from "~/agent/proposal-plan";
import {
  createProposalDecisions,
  createProposalService,
  loadProposal,
  type Proposal,
  type ProposalError,
  type ProposalServiceOptions,
  proposalInventory,
  type StageSpec,
} from "~/agent/proposals";
import type { RunOptions } from "~/agent/runner";
import type { StorageAdapter, StorageError } from "~/storage/types";
import { createStore } from "~/workspace/store";
import { describeRefusal } from "./environment";
import { recordName, reviewRows } from "./story-review-rows";
import type { createReviewWork } from "./work-guards";

export function reviewProblem(error: ProposalError): string {
  return describeRefusal(error);
}
export type ReviewState = {
  proposal: Proposal | null;
  busy: "opening" | "accept" | "decline" | null;
  message: string | null;
  /** The reason as the app or storage gave it, for whoever wants it. */
  details: string | null;
  failed: boolean;
};

/** Why a decision was not taken, in words that say what to do next. */
function decisionProblem(
  choice: "accept" | "decline",
  error: ProposalError,
  proposal: Proposal,
): string {
  if (error.kind === "failure")
    return `This may not be saved. ${reviewProblem(error)}${choice === "accept" ? " Nothing is added twice." : ""}`;
  const refused =
    choice === "accept"
      ? "Nothing was added to the world."
      : "This was not declined.";
  if (error.kind !== "invalid_proposal" || error.record === undefined)
    return `${refused} ${reviewProblem(error)}`;
  const { record } = error;
  const name =
    reviewRows(proposal).find(({ id }) => id === record)?.name ??
    recordName(proposal, record);
  return `${name === null ? "Something this links to" : `“${name}”`} has changed in the world since this was proposed, so nothing was added. Leave out what it is part of, or decline this and process the text again.`;
}

/** Session capabilities belong to one view in one world/version. Saved proposals
 * remain inert. Producers can track their complete stage with `work.operations`. */
export function createStoryReviews(input: {
  storage: StorageAdapter;
  work: ReturnType<typeof createReviewWork>;
  readOnly: boolean;
  scope: () => string;
  active: () => boolean;
  version?: () => ResultAsync<string, StorageError>;
}) {
  const { storage, work } = input;
  const inventory = createStore<{
    proposals: Proposal[];
    invalid: { id: string; message: string }[];
    loading: boolean;
    problem: string | null;
  }>({ proposals: [], invalid: [], loading: true, problem: null });
  /** The review open beside the Scratchpad, also while another page shows. */
  const shown = createStore<{
    readonly id: string;
    /** It was just asked for, so focus goes to it. */
    readonly asked: boolean;
  } | null>(null);
  /** What the writer has left out of each review so far, by record ID. */
  const leftOut = createStore<ReadonlyMap<string, ReadonlySet<string>>>(
    new Map(),
  );
  const forget = (id: string) => {
    const next = new Map(leftOut.get());
    if (next.delete(id)) leftOut.set(next);
  };
  /** The attempts started here. Another still collecting was interrupted. */
  const started = new Set<string>();
  /** An attempt a closed or reloaded tab left half-way can't go on, and would
   * keep a new one from starting. Only its own tab could have finished it. */
  async function endInterrupted() {
    await refresh();
    for (const { id, state } of inventory.get().proposals)
      if (state === "collecting" && !started.has(id))
        await createProposalDecisions(storage).decline(id);
  }
  let latestRead: Promise<void> | undefined;
  let lifetime = 0;
  function refresh(): Promise<void> {
    inventory.set({ ...inventory.get(), loading: true, problem: null });
    const read = Promise.resolve(proposalInventory(storage)).then(
      (result): void | Promise<void> => {
        // A later refresh owns the visible list. Wait for it before releasing a
        // decision's guard, even if this read finishes first.
        if (read !== latestRead) return latestRead;
        inventory.set(
          result.isOk()
            ? { ...result.value, loading: false, problem: null }
            : {
                proposals: [],
                invalid: [],
                loading: false,
                problem: reviewProblem(result.error),
              },
        );
      },
    );
    latestRead = read;
    return read;
  }
  const handles = new Map<
    (expired?: boolean) => void,
    (original: Proposal, version: string | null, outcome: Proposal) => void
  >();
  function open(id: string) {
    const scope = input.scope();
    const release = work.open.hold();
    let closed = false;
    let reviewed: Proposal | null = null;
    let openedVersion: string | null = null;
    const openedLifetime = lifetime;
    const currentScope = () =>
      lifetime === openedLifetime && input.active() && input.scope() === scope;
    const valid = () => !closed && currentScope();
    const state = createStore<ReviewState>({
      proposal: null,
      busy: "opening",
      message: null,
      details: null,
      failed: false,
    });
    const unavailable =
      "This review is no longer active. Close and reopen it in the writing tab to check the saved outcome.";
    const expire = () => {
      reviewed = null;
      state.set({
        proposal: null,
        busy: null,
        message: unavailable,
        details: null,
        failed: true,
      });
    };
    const close = (expired = false) => {
      if (closed) return;
      if (expired) expire();
      closed = true;
      release();
      handles.delete(close);
    };
    // Another list may be showing the very same decision. Retire only
    // controls that displayed this copy, never a replacement with the same ID.
    handles.set(close, (original, version, outcome) => {
      if (
        !valid() ||
        !reviewed ||
        openedVersion !== version ||
        reviewed.id !== original.id ||
        !same(reviewed, original)
      )
        return;
      reviewed = null;
      state.set({
        proposal: structuredClone(outcome),
        busy: null,
        message: null,
        details: null,
        failed: false,
      });
    });
    const ready = (async () => {
      const version = await (input.version?.() ?? okAsync(scope));
      const loaded = await loadProposal(storage, id);
      if (closed) return;
      if (!currentScope()) return expire();
      if (version.isErr()) {
        state.set({
          proposal: null,
          busy: null,
          message: "This review could not be opened. Close it and try again.",
          details: reviewProblem(version.error),
          failed: true,
        });
        return;
      }
      openedVersion = version.value;
      if (loaded.isErr())
        state.set({
          proposal: null,
          busy: null,
          message: "This review could not be opened. Close it and try again.",
          details: reviewProblem(loaded.error),
          failed: true,
        });
      else {
        // The public state is presentation data. Keep a private immutable copy
        // so later store refreshes or callers cannot retarget the capability.
        reviewed = structuredClone(loaded.value);
        state.set({
          proposal: loaded.value,
          busy: null,
          message: null,
          details: null,
          failed: false,
        });
      }
    })();
    const decide = (
      choice: "accept" | "decline",
      without: readonly string[] = [],
    ): ResultAsync<Proposal, ProposalError> => {
      if (!valid()) {
        if (!closed) expire();
        return errAsync({ kind: "invalid_proposal", message: unavailable });
      }
      if (!reviewed || state.get().busy || input.readOnly)
        return errAsync({
          kind: "invalid_proposal",
          message: "Reopen this review in the writing tab before deciding.",
        });
      const original = reviewed;
      state.set({
        ...state.get(),
        busy: choice,
        message: null,
        details: null,
        failed: false,
      });
      const releaseOperation = work.operations.hold();
      return new ResultAsync(
        (async () => {
          try {
            const decision = {
              proposal: original,
              valid,
              current: () =>
                (input.version?.() ?? okAsync(scope)).map(
                  (version) => version === openedVersion,
                ),
            };
            const decisions = createProposalDecisions(storage);
            const result = await (choice === "accept"
              ? decisions.accept(id, decision, without)
              : decisions.decline(id, decision));
            if (result.isOk()) {
              forget(id);
              // Decided, it has nothing left to lose by leaving the page.
              release();
            }
            if (!closed && !currentScope()) expire();
            if (reviewed && result.isOk() && currentScope()) {
              for (const [peer, settle] of handles) {
                if (peer !== close)
                  settle(original, openedVersion, result.value);
              }
            }
            if (reviewed && valid())
              state.set(
                result.isOk()
                  ? {
                      proposal: result.value,
                      busy: null,
                      message: null,
                      details: null,
                      failed: false,
                    }
                  : {
                      ...state.get(),
                      busy: null,
                      message: decisionProblem(choice, result.error, original),
                      details:
                        "message" in result.error
                          ? result.error.message
                          : reviewProblem(result.error),
                      failed: true,
                    },
              );
            await refresh();
            return result;
          } finally {
            releaseOperation();
          }
        })(),
      );
    };
    return {
      state,
      ready,
      close,
      /** Adds the set, without the records named and what needs them. */
      accept: (without?: readonly string[]) => decide("accept", without),
      decline: () => decide("decline"),
    };
  }
  return {
    inventory,
    refresh,
    shown,
    show: (id: string) => shown.set({ id, asked: true }),
    leftOut,
    /** Leaves a record out of a review, or puts it back. */
    toggle(id: string, record: string) {
      const out = new Set(leftOut.get().get(id));
      if (!out.delete(record)) out.add(record);
      leftOut.set(new Map(leftOut.get()).set(id, out));
    },
    /** Closes a set nobody needs to look over: it proposes nothing. */
    async discard(id: string) {
      const release = work.operations.hold();
      try {
        await createProposalDecisions(storage).decline(id);
        await refresh();
      } finally {
        release();
      }
    },
    stage(
      options: Omit<ProposalServiceOptions, "storage">,
      spec: StageSpec,
      run: RunOptions = {},
    ) {
      const release = work.operations.hold();
      const scope = input.scope();
      const startedLifetime = lifetime;
      // Captured now: the caller may reuse its own while this waits.
      const own = {
        ...structuredClone(spec),
        id: spec.id ?? `proposal:${crypto.randomUUID()}`,
      };
      started.add(own.id);
      return new ResultAsync(
        (async () => {
          try {
            if (input.readOnly || !input.active())
              return await errAsync<Proposal, ProposalError>({
                kind: "invalid_proposal",
                message: "Start a proposal in the active writing tab.",
              });
            const service = createProposalService({ ...options, storage });
            if (own.exclusive) await endInterrupted();
            const result = await service.stage(own, {
              ...run,
              shouldPause: () =>
                lifetime !== startedLifetime ||
                input.scope() !== scope ||
                !input.active() ||
                Boolean(run.shouldPause?.()),
            });
            await refresh();
            return result;
          } finally {
            release();
          }
        })(),
      );
    },
    open,
    invalidate: () => {
      lifetime++;
      for (const close of handles.keys()) close(true);
    },
  };
}
export type StoryReviews = ReturnType<typeof createStoryReviews>;
export type StoryReview = ReturnType<StoryReviews["open"]>;
