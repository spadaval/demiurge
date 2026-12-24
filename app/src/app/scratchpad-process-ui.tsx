import { Sparkles } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { DocumentEditor } from "~/editor/document-editor";
import { labelOf } from "~/generate/profile";
import { useServices, useStore } from "./hooks";
import { MenuButton, menuItems } from "./menu";
import { ScratchpadInputPreview } from "./scratchpad-input-preview";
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
  const previousReview = useRef(state.review);
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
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
    // Only a newly completed attempt can open here. Returning to a sheet
    // must not reopen a closed review or take focus from another editor.
    const completed = state.review;
    if (completed === previousReview.current) return;
    previousReview.current = completed;
    const active = document.activeElement;
    if (
      completed &&
      (active === document.body || panel.current?.contains(active))
    ) {
      setReview(completed);
    } else if (
      completed &&
      active instanceof HTMLElement &&
      active.isContentEditable &&
      editor.api.isFocused()
    ) {
      // The saved list above the pad can grow while the writer types.
      const node = document.getSelection()?.focusNode;
      if (node && active.contains(node))
        node.parentElement?.scrollIntoView({ block: "nearest" });
    }
  }, [state.review, editor]);
  const outstanding = inventory.proposals.find(
    (p) => p.state === "pending" || p.state === "collecting",
  );
  function choose(whole: boolean) {
    // A fresh disclosure choice revokes the previous one even if we
    // cannot capture the new range or prepare its request.
    preview?.close();
    setPreview(null);
    setMessage(null);
    if (outstanding) {
      setReview(outstanding.id);
      return;
    }
    setReview(null);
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
  const focusTrigger = () =>
    panel.current?.querySelector<HTMLElement>("[aria-haspopup=menu]")?.focus();
  const notice = message ?? state.message;
  function close() {
    preview?.close();
    setPreview(null);
    focusTrigger();
  }
  const { running } = state;
  return (
    <section
      ref={panel}
      className="scratchpad-tool"
      aria-label="Process Scratchpad ideas"
    >
      <MenuButton
        label="Process"
        icon={Sparkles}
        className="button button-ghost"
        disabled={running || inventory.loading || Boolean(inventory.problem)}
        items={() =>
          outstanding
            ? [
                {
                  label: "Review the changes waiting",
                  run: () => setReview(outstanding.id),
                },
              ]
            : menuItems(
                boundary.current?.capture(false) && {
                  label: "Process selection",
                  run: () => choose(false),
                },
                { label: "Process whole page", run: () => choose(true) },
              )
        }
      >
        Process
      </MenuButton>
      {running && (
        <div className="scratchpad-panel scratchpad-running">
          <output>
            Finding story changes to propose… You can keep writing.
          </output>
          <button
            type="button"
            className="button button-small"
            onClick={process.stop}
          >
            Stop
          </button>
        </div>
      )}
      {!preview && notice && (
        <output className="scratchpad-panel">{notice}</output>
      )}
      {preview && (
        <section
          className="scratchpad-panel process-preview"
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
            Look for story changes in{" "}
            {preview.source.kind === "Scratchpad selection"
              ? "this selection"
              : "the whole page"}
          </h2>
          <ScratchpadInputPreview text={preview.source.text} />
          <p>
            This text goes to {preview.profile.model ?? "the default model"} (
            {labelOf(preview.profile)}), which can also read this world’s
            records, such as its people, places, facts and events. The rest of
            your Scratchpad and the text of your scenes and articles are not
            sent. You review every change it proposes, and your page stays as it
            is.
          </p>
          <details>
            <summary>What is sent</summary>
            <div className="process-request">
              <p>Destination: {preview.request.url}</p>
              <p>
                No earlier conversation goes with it. Later steps add this
                attempt’s own replies and tool results, which hold the world
                records it reads.
              </p>
              <p>{preview.prompt}</p>
              <p>Tools: {preview.offered.join(", ")}</p>
              <pre>{JSON.stringify(preview.request, null, 2)}</pre>
            </div>
          </details>
          <div className="actions">
            <button
              type="button"
              className="button button-primary"
              onClick={() => {
                setPreview(null);
                void preview.start();
              }}
            >
              Send for review
            </button>
            <button
              type="button"
              className="button button-ghost"
              onClick={close}
            >
              Cancel
            </button>
          </div>
        </section>
      )}
      {review && (
        <div className="scratchpad-panel">
          <StoryReviewPanel
            key={review}
            id={review}
            onClose={() => {
              setReview(null);
              focusTrigger();
            }}
          />
        </div>
      )}
    </section>
  );
}
