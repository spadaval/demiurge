import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { countProblem, writingCount } from "~/workspace/writing-count";
import { useServices, useStore } from "./hooks";

const plural = (n: number, noun: string) =>
  `${n.toLocaleString()} ${n === 1 ? noun : `${noun}s`}`;

/**
 * How much is written in the world, a book or a chapter, as words in the
 * page's meta line. It follows the writing by itself. When a total can't be
 * trusted it says so in place of the number, names the scenes, and offers
 * the one thing that may help.
 */
export function ManuscriptCount({
  scope,
  target,
}: {
  scope:
    | { readonly kind: "world" }
    | { readonly kind: "book" | "chapter"; readonly id: string };
  /** The words the writer is aiming for. */
  target?: number | undefined;
}) {
  const { writing, workspace } = useServices();
  const state = writingCount(useStore(writing.state), scope);
  const noun = scope.kind === "world" ? "manuscript" : scope.kind;
  const [busy, setBusy] = useState(false);
  const [retryOffered, setRetryOffered] = useState(false);
  const running = useRef(false);
  const whole = useRef<HTMLDivElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  const again = useRef<HTMLButtonElement>(null);
  const { readOnly } = workspace;
  useEffect(() => {
    if (!readOnly) return;
    // Another tab holds the writing, so its saves are news to this one.
    const refresh = () => void writing.refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [readOnly, writing]);
  const failed = state.kind === "ready" && state.status === "failed";
  const checking =
    state.kind === "ready" && state.scenes.some((s) => s.checking);
  const failedRead =
    state.kind === "ready" &&
    state.scenes.some((s) => s.incomplete && !s.checking);
  const rereads = state.kind === "error" || failedRead;
  /** Whether "Try again" is on the page, kept through its own read. */
  const [rereadOffered, setRereadOffered] = useState(false);
  useLayoutEffect(() => {
    if (rereads) setRereadOffered(true);
    else if (!busy && state.kind !== "loading" && rereadOffered) {
      if (document.activeElement === again.current) whole.current?.focus();
      setRereadOffered(false);
    }
  }, [rereads, busy, state.kind, rereadOffered]);
  useLayoutEffect(() => {
    if (failed) setRetryOffered(true);
    else if (
      !busy &&
      state.kind === "ready" &&
      retryOffered &&
      ![...workspace.loaded.get()].some(
        (id) => workspace.session(id)?.status.get().kind === "saving",
      )
    ) {
      // Recovery can come from autosave or another pane. The button stays
      // until focus can be handed on.
      if (document.activeElement === retry.current) whole.current?.focus();
      setRetryOffered(false);
    }
  }, [state, failed, busy, retryOffered, workspace]);
  const run = async (save: boolean) => {
    if (running.current || state.kind === "loading") return;
    running.current = true;
    setBusy(true);
    try {
      if (save) await workspace.flushAll();
      await writing.refresh();
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const words =
    state.kind === "ready"
      ? state.complete
        ? target
          ? `${state.approximate ? "Approximately " : ""}${state.words.toLocaleString()} of ${plural(target, "word")}`
          : `${state.approximate ? "Approximately " : ""}${plural(state.words, "word")}`
        : checking && !failedRead
          ? "Checking saved writing…"
          : "Count incomplete"
      : state.kind === "loading"
        ? "Counting…"
        : state.kind === "unavailable"
          ? "Count unavailable"
          : "The words could not be counted";
  const affected =
    state.kind === "ready" ? state.scenes.filter((s) => s.incomplete) : [];
  const unsaved =
    failed && state.kind === "ready"
      ? state.pages.filter((p) => p.status === "failed")
      : [];
  return (
    // biome-ignore lint/a11y/useSemanticElements: a figure in a line of text, not a set of fields
    <div
      className="manuscript-count"
      role="group"
      tabIndex={-1}
      ref={whole}
      aria-label={`${readOnly ? "Saved" : "Current"} ${noun} word count`}
    >
      <span className="manuscript-words">{words}</span>
      {state.kind === "ready" && (
        <span> · {plural(state.scenes.length, "scene")}</span>
      )}
      {!readOnly && (failed || retryOffered) && (
        <div className="count-problem">
          <p role="alert">
            {unsaved.length > 0
              ? `Not saved: ${unsaved
                  .map(({ page }) =>
                    page.kind === "article"
                      ? page.ref.title || "Untitled article"
                      : page.title || "Untitled page",
                  )
                  .join(", ")}. Your words are still here.`
              : "Checking that everything is saved…"}
          </p>
          <button
            key="retry"
            ref={retry}
            type="button"
            className="button button-small"
            aria-disabled={busy || state.kind === "loading"}
            onClick={() => void run(true)}
          >
            Retry saves
          </button>
        </div>
      )}
      {(affected.length > 0 || rereads || rereadOffered) && (
        <div className="count-problem">
          {affected.length > 0 && (
            <ul>
              {affected.map(
                (scene) =>
                  scene.page.kind === "scene" && (
                    <li key={scene.page.id}>
                      {scene.page.title || "Untitled scene"} (position{" "}
                      {scene.page.index + 1} in reading order):{" "}
                      {countProblem(scene, readOnly)}
                    </li>
                  ),
              )}
            </ul>
          )}
          {(rereads || rereadOffered) && (
            <button
              key="again"
              ref={again}
              type="button"
              className="button button-small"
              aria-disabled={busy || state.kind === "loading"}
              onClick={() => void run(false)}
            >
              Count again
            </button>
          )}
        </div>
      )}
    </div>
  );
}
