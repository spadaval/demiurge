import { useLayoutEffect, useRef, useState } from "react";
import { sceneOfDocument } from "~/story/scenes";
import {
  countProblem,
  type WritingScope,
  writingCount,
} from "~/workspace/writing-count";
import { useServices, useStore } from "./hooks";

/** Keep count subscriptions in their own component, away from the editor. */
export function SceneWritingCount({ documentId }: { documentId: string }) {
  const { bible, manuscript } = useServices();
  const reading = useStore(bible.state);
  useStore(manuscript.state);
  const id =
    reading.kind === "ready"
      ? sceneOfDocument(reading.story, documentId)?.id
      : undefined;
  if (!id && !manuscript.pendingSceneId(documentId)) return null;
  return <WritingCount scope={{ kind: "document", id: documentId }} />;
}

/** A failed/incomplete read cannot masquerade as a current manuscript total. */
export function ManuscriptTotal() {
  return <WritingCount scope={{ kind: "world" }} />;
}

export function WritingCount({ scope }: { scope: WritingScope }) {
  const { writing, workspace } = useServices();
  const source = useStore(writing.state);
  const state = writingCount(source, scope);
  const world = scope.kind === "world";
  const noun = world
    ? "manuscript"
    : scope.kind === "document"
      ? "scene"
      : scope.kind;
  const label = `${workspace.readOnly ? "Saved" : "Current"} ${noun}`;
  const [busy, setBusy] = useState<"refresh" | "retry" | null>(null);
  const [retryOffered, setRetryOffered] = useState(false);
  const [focused, setFocused] = useState(false);
  const running = useRef(false);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (state.kind === "ready" && state.status === "failed") {
      setRetryOffered(true);
    } else if (
      busy === null &&
      state.kind === "ready" &&
      state.status !== "failed" &&
      retryOffered &&
      ![...workspace.loaded.get()].some(
        (id) => workspace.session(id)?.status.get().kind === "saving",
      )
    ) {
      // Recovery can come from autosave, another pane or a later refresh.
      // Keep the button mounted until focus can be handed to its local action.
      if (document.activeElement === retryButton.current)
        refreshButton.current?.focus();
      setRetryOffered(false);
    }
  }, [state, busy, retryOffered, workspace]);
  const run = async (action: "refresh" | "retry") => {
    if (running.current || state.kind === "loading") return;
    running.current = true;
    setBusy(action);
    try {
      if (action === "retry") {
        setRetryOffered(true);
        await workspace.flushAll();
      }
      await writing.refresh();
    } finally {
      running.current = false;
      setBusy(null);
    }
  };
  const checking =
    state.kind === "ready" && state.scenes.some((s) => s.checking);
  const failedRead =
    state.kind === "ready" &&
    state.scenes.some((s) => s.incomplete && !s.checking);
  const number =
    state.kind === "ready"
      ? state.complete
        ? `${state.approximate ? "Approximately " : ""}${state.words.toLocaleString()} ${state.words === 1 ? "word" : "words"}`
        : checking && !failedRead
          ? "Checking saved writing…"
          : `${world ? "Manuscript total" : "Count"} incomplete`
      : state.kind === "loading"
        ? `Reading ${noun}…`
        : state.kind === "unavailable"
          ? "Count unavailable"
          : "Count could not be read";
  // It keeps itself up to date: these are for when that hasn't worked.
  // A read-only tab hears of nothing: another tab does the writing.
  const offered =
    workspace.readOnly ||
    retryOffered ||
    state.kind === "error" ||
    failedRead ||
    (state.kind === "ready" && state.status === "failed");
  const content = (
    <>
      {state.kind === "loading" ? (
        <output>Reading {noun}…</output>
      ) : state.kind === "error" ? (
        <p role="alert">{state.message}</p>
      ) : state.kind === "unavailable" ? (
        <p>This page is not in the active manuscript.</p>
      ) : (
        <>
          {!world && (
            <p>
              {scope.kind === "book" || scope.kind === "chapter"
                ? `Counts the ${state.scenes.length} active ${state.scenes.length === 1 ? "scene" : "scenes"} listed on this ${noun}. Planned scenes contribute zero.`
                : state.scenes.some(
                      (s) =>
                        "body" in s.page && s.page.body.kind === "unlinked",
                    )
                  ? "This scene is planned and has no prose."
                  : "Counts only this scene’s active prose."}
            </p>
          )}
          {!state.complete && (
            <>
              {checking && (
                <p>
                  {failedRead
                    ? "Some saved writing is still being checked. Validation alone will not resolve the other incomplete scenes."
                    : "Checking saved writing. Affected counts will return when validation finishes."}
                </p>
              )}
              {failedRead && (
                <p>
                  Some scene writing could not be included. Refresh to read it
                  again.
                </p>
              )}
              <ul>
                {state.scenes
                  .filter((scene) => scene.incomplete)
                  .map((scene) => {
                    const { page } = scene;
                    return (
                      page.kind === "scene" && (
                        <li key={page.id}>
                          {page.title || "Untitled scene"} (position{" "}
                          {page.index + 1} in reading order):{" "}
                          {countProblem(scene, workspace.readOnly)}
                        </li>
                      )
                    );
                  })}
              </ul>
            </>
          )}
          {state.status !== "saved" && (
            <output>
              {state.status === "failed"
                ? "Some writing could not be saved. This view includes unsaved edits. Retry its save before leaving."
                : "Includes unsaved writing."}
            </output>
          )}
          {state.status === "failed" && (
            <ul>
              {state.pages
                .filter((p) => p.status === "failed")
                .map(({ page }) => (
                  <li
                    key={
                      page.kind === "article"
                        ? `${page.ref.kind}:${page.ref.id}`
                        : `${page.kind}:${page.id}`
                    }
                  >
                    {page.kind === "article"
                      ? page.ref.title || "Untitled article"
                      : page.title || "Untitled page"}
                  </li>
                ))}
            </ul>
          )}
        </>
      )}
      <fieldset
        className="actions"
        // Kept while it holds focus, so finishing can't drop it to the page.
        hidden={!offered && !focused}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      >
        {!workspace.readOnly &&
          ((state.kind === "ready" && state.status === "failed") ||
            retryOffered) && (
            <button
              key="retry"
              ref={retryButton}
              type="button"
              className="button button-small"
              aria-disabled={busy !== null || state.kind === "loading"}
              onClick={() => void run("retry")}
            >
              Retry saves
            </button>
          )}
        <button
          key="refresh"
          ref={refreshButton}
          type="button"
          className="button button-small"
          aria-disabled={busy !== null || state.kind === "loading"}
          onClick={() => void run("refresh")}
        >
          Refresh
        </button>
      </fieldset>
    </>
  );
  const status =
    state.kind === "ready" && state.status === "failed"
      ? "Not saved"
      : state.kind === "ready" && state.status === "unsaved" && !world
        ? "Unsaved writing"
        : "";
  if (world)
    return (
      <section className="home-manuscript" aria-label={label}>
        {state.kind === "ready" && <p className="home-word-total">{number}</p>}
        {content}
      </section>
    );
  return (
    <details
      className="writing-count"
      aria-label={`${label} word count`}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !event.currentTarget.open) return;
        event.preventDefault();
        event.currentTarget.open = false;
        event.currentTarget.querySelector("summary")?.focus();
      }}
    >
      <summary>
        <span className="visually-hidden">{label} · </span>
        <span>{number}</span>
        {status && <small> · {status}</small>}
      </summary>
      <div className="writing-count-details">{content}</div>
    </details>
  );
}
