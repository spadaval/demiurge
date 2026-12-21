import { createStore } from "~/workspace/store";
import type { PlanTarget } from "./manuscript-plan";

/** The sidebar owns rename work, including while its form is unmounted. */
function createPlanDraft() {
  const state = createStore<{
    rename: { from: string; to: string } | null;
    pending: boolean;
    problem: string;
  }>({ rename: null, pending: false, problem: "" });
  let revision = 0;
  return {
    state,
    get revision() {
      return revision;
    },
    type(from: string, to: string) {
      revision++;
      state.set({ ...state.get(), rename: { from, to }, problem: "" });
    },
    problem(problem: string) {
      state.set({ ...state.get(), problem });
    },
    begin() {
      state.set({ ...state.get(), pending: true, problem: "" });
    },
    settle(problem: string | null) {
      const current = state.get();
      if (problem === null && current.rename) revision++;
      state.set({
        rename: problem === null ? null : current.rename,
        pending: false,
        problem: problem ?? "",
      });
    },
    discard() {
      const current = state.get();
      // Closing a view cannot cancel a submitted storage write.
      if (current.pending) return;
      if (current.rename) revision++;
      state.set({ rename: null, pending: false, problem: "" });
    },
  };
}

export function createPlanDrafts() {
  const drafts = new Map<string, ReturnType<typeof createPlanDraft>>();
  const changed = createStore(0);
  const key = ({ kind, id }: PlanTarget) => JSON.stringify([kind, id ?? null]);
  return {
    changed,
    peek: (target: PlanTarget) => drafts.get(key(target)),
    of(target: PlanTarget) {
      const id = key(target);
      let draft = drafts.get(id);
      if (!draft) {
        draft = createPlanDraft();
        drafts.set(id, draft);
        draft.state.subscribe(() => changed.set(changed.get() + 1));
      }
      return draft;
    },
    checkpoint() {
      const revisions = new Map(
        [...drafts].map(([id, draft]) => [id, draft.revision]),
      );
      return (target: PlanTarget) => {
        const id = key(target);
        const draft = drafts.get(id);
        // An untouched plan or placement-only save has no title draft.
        return (
          !draft?.state.get().rename &&
          (draft?.revision ?? 0) === (revisions.get(id) ?? 0)
        );
      };
    },
  };
}
