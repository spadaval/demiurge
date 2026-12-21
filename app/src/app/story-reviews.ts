import { errAsync, okAsync, ResultAsync } from "neverthrow";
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
import { describeStorageError } from "./environment";
import type { createReviewWork } from "./work-guards";

export function reviewProblem(error: ProposalError): string {
  return "message" in error ? error.message : describeStorageError(error);
}
export type ReviewState = {
  proposal: Proposal | null;
  busy: "opening" | "accept" | "decline" | null;
  message: string | null;
  failed: boolean;
};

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
  let read = 0;
  let lifetime = 0;
  async function refresh() {
    const token = ++read;
    inventory.set({ ...inventory.get(), loading: true, problem: null });
    const result = await proposalInventory(storage);
    if (token !== read) return;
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
  }
  const handles = new Set<() => void>();
  function open(id: string) {
    const scope = input.scope();
    const release = work.open.hold();
    let closed = false;
    let reviewed: Proposal | null = null;
    let openedVersion: string | null = null;
    const valid = () => !closed && input.active() && input.scope() === scope;
    const state = createStore<ReviewState>({
      proposal: null,
      busy: "opening",
      message: null,
      failed: false,
    });
    const close = () => {
      closed = true;
      release();
      handles.delete(close);
    };
    handles.add(close);
    const ready = (async () => {
      const version = await (input.version?.() ?? okAsync(scope));
      const loaded = await loadProposal(storage, id);
      if (!valid()) return;
      if (version.isErr()) {
        state.set({
          proposal: null,
          busy: null,
          message: reviewProblem(version.error),
          failed: true,
        });
        return;
      }
      openedVersion = version.value;
      if (loaded.isErr())
        state.set({
          proposal: null,
          busy: null,
          message: reviewProblem(loaded.error),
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
          failed: false,
        });
      }
    })();
    const decide = (
      choice: "accept" | "decline",
    ): ResultAsync<Proposal, ProposalError> => {
      if (!valid() || !reviewed || state.get().busy || input.readOnly)
        return errAsync({
          kind: "invalid_proposal",
          message: "Reopen this review in the writing tab before deciding.",
        });
      state.set({ ...state.get(), busy: choice, message: null, failed: false });
      const releaseOperation = work.operations.hold();
      const operation = createProposalDecisions(storage)[choice](id, {
        proposal: reviewed,
        valid,
        current: () =>
          (input.version?.() ?? okAsync(scope)).map(
            (version) => version === openedVersion,
          ),
      });
      void operation.then(async (result) => {
        // Release only after the full operation, including acknowledgement.
        try {
          if (valid())
            state.set(
              result.isOk()
                ? {
                    proposal: result.value,
                    busy: null,
                    message:
                      choice === "accept"
                        ? "Applied once. The original writing is unchanged."
                        : "Declined. The story and original writing are unchanged.",
                    failed: false,
                  }
                : {
                    ...state.get(),
                    busy: null,
                    message: `${result.error.kind === "failure" ? "Could not confirm the saved decision." : "Decision refused."} ${reviewProblem(result.error)} Try again safely, or close and reopen to read the current proposal and outcome.`,
                    failed: true,
                  },
            );
          await refresh();
        } finally {
          releaseOperation();
        }
      }, releaseOperation);
      return operation;
    };
    return {
      state,
      ready,
      close,
      accept: () => decide("accept"),
      decline: () => decide("decline"),
    };
  }
  return {
    inventory,
    refresh,
    stage(
      options: Omit<ProposalServiceOptions, "storage">,
      spec: StageSpec,
      run: RunOptions = {},
    ) {
      const release = work.operations.hold();
      const scope = input.scope();
      const startedLifetime = lifetime;
      return new ResultAsync(
        (async () => {
          try {
            if (input.readOnly || !input.active())
              return await errAsync<Proposal, ProposalError>({
                kind: "invalid_proposal",
                message: "Start a proposal in the active writing tab.",
              });
            const result = await createProposalService({
              ...options,
              storage,
            }).stage(spec, {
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
      for (const close of [...handles]) close();
    },
  };
}
export type StoryReviews = ReturnType<typeof createStoryReviews>;
export type StoryReview = ReturnType<StoryReviews["open"]>;
