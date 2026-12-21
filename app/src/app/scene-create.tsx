import { useServices, useStore } from "./hooks";

/** Kept outside the initiating page so a saved pair is reachable after departure. */
export function SceneCreationProblem() {
  const { manuscript } = useServices();
  const state = useStore(manuscript.creation);
  if (!state.saved && !state.problem) return null;
  return (
    <div
      className={
        state.problem
          ? "notice notice-error scene-creation-notice"
          : "notice scene-creation-notice"
      }
      role={state.problem ? "alert" : "status"}
    >
      {state.problem && <p>{state.problem}</p>}
      {state.saved && (
        <>
          <p>Your scene is saved.</p>
          <button
            type="button"
            className="button"
            aria-disabled={state.pending || undefined}
            onClick={(event) =>
              void manuscript.reopenScene(event.currentTarget)
            }
          >
            Open saved scene
          </button>{" "}
        </>
      )}
      <button
        type="button"
        className="button"
        aria-disabled={state.pending || undefined}
        onClick={manuscript.dismissCreatedScene}
      >
        Dismiss
      </button>
    </div>
  );
}
