import { useServices, useStore } from "./hooks";

/** Kept outside the initiating page so a saved pair is reachable after departure. */
export function SceneCreationProblem() {
  const { manuscript } = useServices();
  const state = useStore(manuscript.creation);
  if (!state.saved || state.pending) return null;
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
      <p>Your scene is saved.</p>
      <button
        type="button"
        className="button"
        onClick={() => void manuscript.reopenScene()}
      >
        Open saved scene
      </button>{" "}
      <button
        type="button"
        className="button"
        onClick={manuscript.dismissCreatedScene}
      >
        Dismiss
      </button>
    </div>
  );
}
