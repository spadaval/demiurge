import { useEffect, useId, useRef, useState } from "react";
import type { DocumentEditor } from "~/editor/document-editor";
import { labelOf } from "~/generate/profile";
import { useServices, useStore } from "./hooks";
import type { createScratchpadProcess } from "./scratchpad-process";
import { scratchpadSelection } from "./scratchpad-selection";
import { StoryReviewPanel } from "./story-review";
import "./scratchpad-process.css";

type Preview =
  ReturnType<
    ReturnType<typeof createScratchpadProcess>["prepare"]
  > extends import("neverthrow").Result<infer T, string>
    ? T
    : never;

export function ScratchpadProcess({ editor }: { editor: DocumentEditor }) {
  const { processScratchpad: process, reviews, reviewWork } = useServices();
  const state = useStore(process.state);
  const inventory = useStore(reviews.inventory);
  const boundary = useRef<ReturnType<typeof scratchpadSelection> | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [review, setReview] = useState<string | null>(null);
  const focusReview = useRef(true);
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const title = useId();
  useEffect(() => {
    const selection = scratchpadSelection(editor);
    boundary.current = selection;
    return () => {
      selection.dispose();
      boundary.current = null;
    };
  }, [editor]);
  useEffect(() => {
    if (!preview) return;
    const release = reviewWork.open.hold();
    const invalidate = () => {
      preview.close();
      setPreview(null);
    };
    window.addEventListener("pagehide", invalidate);
    heading.current?.focus();
    return () => {
      window.removeEventListener("pagehide", invalidate);
      preview.close();
      release();
    };
  }, [preview, reviewWork]);
  useEffect(() => {
    if (state.review) {
      // Collection can finish while the writer is typing or in another pane.
      const active = document.activeElement;
      focusReview.current =
        active === document.body ||
        Boolean(active?.closest(".scratchpad-process"));
      setReview(state.review);
    }
  }, [state.review]);
  const outstanding = inventory.proposals.find(
    (p) => p.state === "pending" || p.state === "collecting",
  );
  function choose(whole: boolean, button: HTMLButtonElement) {
    trigger.current = button;
    setMessage(null);
    if (outstanding) {
      focusReview.current = true;
      setReview(outstanding.id);
      return;
    }
    const choice = boundary.current?.capture(whole);
    if (!choice) {
      setMessage(
        whole
          ? "Write some ideas before processing the whole page."
          : "Select the words again, then choose Process selection. Nothing was sent.",
      );
      return;
    }
    const prepared = process.prepare(choice);
    if (prepared.isErr()) setMessage(prepared.error);
    else setPreview(prepared.value);
  }
  function close() {
    setPreview(null);
    trigger.current?.focus();
  }
  return (
    <section
      className="scratchpad-process"
      aria-label="Process Scratchpad ideas"
    >
      <div className="review-actions">
        <button
          type="button"
          className="button"
          disabled={
            state.running || inventory.loading || Boolean(inventory.problem)
          }
          onClick={(e) => choose(false, e.currentTarget)}
        >
          Process selection
        </button>
        <button
          type="button"
          className="button"
          disabled={
            state.running || inventory.loading || Boolean(inventory.problem)
          }
          onClick={(e) => choose(true, e.currentTarget)}
        >
          Process whole page
        </button>
        {state.running && (
          <button type="button" className="button" onClick={process.stop}>
            Stop Process
          </button>
        )}
      </div>
      {state.running && (
        <output>
          Collecting story changes for review… You can keep writing.
        </output>
      )}
      {(message || state.message) && (
        <output>{message ?? state.message}</output>
      )}
      {outstanding && !state.running && (
        <p>
          A saved set needs your decision. Either Process button opens its
          review before another run.
        </p>
      )}
      {preview && (
        <section
          className="process-preview"
          aria-labelledby={title}
          onKeyDown={(e) => {
            if (
              e.key === "Escape" &&
              !e.defaultPrevented &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              e.stopPropagation();
              close();
            }
          }}
        >
          <h2 ref={heading} id={title} tabIndex={-1}>
            Send{" "}
            {preview.source.kind === "Scratchpad selection"
              ? "selection"
              : "whole page"}{" "}
            for review
          </h2>
          <p>
            Model: {preview.profile.model ?? "Server default"} ·{" "}
            {labelOf(preview.profile)}
          </p>
          <p>Destination: {preview.request.url}</p>
          <p>Chosen text:</p>
          <blockquote>{preview.source.text}</blockquote>
          <p>
            Additional context: none. This fresh attempt has no earlier
            conversation. Only the chosen text and the instructions below go
            out. Later steps include this attempt’s model replies and queued
            tool results.
          </p>
          <p>
            Saved requests travel with the world. Stop cannot recall requests
            already sent. Accepting or declining leaves the original writing
            intact.
          </p>
          <details>
            <summary>Instructions, tools and model options</summary>
            <p>{preview.prompt}</p>
            <p>Tools: {preview.offered.join(", ")}</p>
            <pre>{JSON.stringify(preview.request, null, 2)}</pre>
          </details>
          <div className="review-actions">
            <button
              type="button"
              className="button"
              onClick={() => {
                setPreview(null);
                void preview.start();
              }}
            >
              Send for review
            </button>
            <button type="button" className="button" onClick={close}>
              Cancel Process
            </button>
          </div>
        </section>
      )}
      {review && (
        <StoryReviewPanel
          key={review}
          id={review}
          focusOnOpen={focusReview.current}
          onClose={() => {
            setReview(null);
            trigger.current?.focus();
          }}
        />
      )}
    </section>
  );
}
