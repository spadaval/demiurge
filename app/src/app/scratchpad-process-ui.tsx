/**
 * Process on the Scratchpad (DESIGN.md, Scratchpad): its button and menu, the
 * dialog that shows what would be sent, the line at the foot that says how it
 * goes, and the column that shows what came of it.
 */
import { Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { DocumentEditor } from "~/editor/document-editor";
import { labelOf } from "~/generate/profile";
import { Dialog } from "./dialog";
import { useServices, useStore } from "./hooks";
import { MenuButton, type MenuItem, menuItems } from "./menu";
import { ProcessRequest } from "./process-request";
import { backToProse } from "./prose-focus";
import { ScratchpadInputPreview } from "./scratchpad-input-preview";
import { type Notice, ScratchpadNotice } from "./scratchpad-notice";
import type { PreparedProcess } from "./scratchpad-process";
import { scratchpadSelection } from "./scratchpad-selection";
import { StoryReviewColumn, useWaitingReviews } from "./story-review";
import { reviewCount, reviewRows } from "./story-review-rows";
import "./scratchpad-process.css";

export function ScratchpadProcess({
  editor,
  writable,
  said,
  say,
}: {
  editor: DocumentEditor | null;
  writable: boolean;
  /** What another of the page's tools has to say at its foot. */
  said: string | null;
  say: (message: string | null) => void;
}) {
  const { processScratchpad: process, reviews, reviewWork } = useServices();
  const state = useStore(process.state);
  const shown = useStore(reviews.shown);
  const waiting = useWaitingReviews();
  const boundary = useRef<ReturnType<typeof scratchpadSelection> | null>(null);
  const [preview, setPreview] = useState<PreparedProcess | null>(null);
  const tool = useRef<HTMLElement>(null);
  /** The review was opened from the writing, so closing it goes back there. */
  const fromProse = useRef(false);
  useEffect(() => {
    if (!editor) return;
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
    return () => {
      window.removeEventListener("pagehide", invalidate);
      preview.close();
      release();
    };
  }, [preview, reviewWork]);
  // Open already, from here or from Home, it needs no notice.
  useEffect(() => {
    if (shown && shown.id === state.review) process.dismiss();
  }, [shown, state.review, process]);

  function review(id: string, prose = false) {
    fromProse.current = prose;
    say(null);
    reviews.show(id);
  }
  function closeReview() {
    const active = document.activeElement;
    const within =
      active === null ||
      active === document.body ||
      Boolean(active.closest(".review-dock, .menu"));
    reviews.shown.set(null);
    if (!within) return;
    if (fromProse.current && editor && writable) backToProse(editor);
    else
      tool.current
        ?.querySelector<HTMLElement>("[aria-haspopup=menu]")
        ?.focus({ preventScroll: true });
  }
  function begin(prepared: PreparedProcess) {
    // What was added last time makes way for what comes now.
    reviews.shown.set(null);
    void prepared.start();
  }
  function choose(whole: boolean) {
    say(null);
    const choice = boundary.current?.capture(whole);
    if (!choice) {
      say(
        whole
          ? "Write some ideas before processing the whole page."
          : "Select the words again, then choose Process selection. Nothing was sent.",
      );
      return;
    }
    process.prepare(choice).match(setPreview, say);
  }
  function tryAgain() {
    process.again().match(
      ({ prepared, agreed }) => {
        if (agreed) begin(prepared);
        else setPreview(prepared);
      },
      (problem) => {
        process.dismiss();
        say(problem);
      },
    );
  }

  const items = (): MenuItem[] => {
    if (state.running) return [{ label: "Stop", run: process.stop }];
    if (waiting.length > 0)
      return waiting.map((p) => ({
        label:
          waiting.length === 1
            ? "Review the changes waiting"
            : `Review ${reviewCount(reviewRows(p)) || "an empty set"}`,
        run: () => review(p.id),
      }));
    return menuItems(
      boundary.current?.capture(false) && {
        label: "Process selection",
        run: () => choose(false),
      },
      { label: "Process whole page", run: () => choose(true) },
    );
  };

  const ready = waiting.find(({ id }) => id === state.review);
  const readyCount = ready ? reviewRows(ready).length : 0;
  const notice = ((): Notice | null => {
    if (state.running)
      return {
        text: "Reading your ideas. You can keep writing.",
        action: { label: "Stop", run: process.stop },
      };
    if (said) return { text: said, dismiss: () => say(null) };
    if (state.failed && state.message)
      return {
        text: state.message,
        details: state.details,
        failed: true,
        action: { label: "Try again", run: tryAgain },
        dismiss: process.dismiss,
      };
    if (state.message) return { text: state.message, dismiss: process.dismiss };
    if (ready && shown?.id !== ready.id)
      return {
        text: `${reviewCount(reviewRows(ready))} ${readyCount === 1 ? "is" : "are"} ready to look over.`,
        action: { label: "Review", run: () => review(ready.id, true) },
        dismiss: process.dismiss,
      };
    return null;
  })();

  return (
    <>
      {(writable || waiting.length > 0) && (
        <section
          ref={tool}
          className="scratchpad-tool"
          aria-label="Process Scratchpad ideas"
        >
          <MenuButton
            label={
              waiting.length > 0 ? "Process, changes are waiting" : "Process"
            }
            icon={Sparkles}
            className="button button-ghost"
            items={items}
          >
            Process
            {waiting.length > 0 && <span className="waiting-dot" />}
          </MenuButton>
        </section>
      )}
      <ScratchpadNotice notice={notice} editor={editor} />
      {preview && (
        <ProcessDialog
          prepared={preview}
          onClose={() => setPreview(null)}
          onStart={() => {
            setPreview(null);
            begin(preview);
          }}
        />
      )}
      {shown && (
        <StoryReviewColumn
          key={shown.id}
          id={shown.id}
          onClose={closeReview}
          onDeclined={() => {
            closeReview();
            say("Declined. Nothing was added to the world.");
          }}
        />
      )}
    </>
  );
}

/** What is about to be sent, and to whom. Nothing goes before Process. */
function ProcessDialog({
  prepared,
  onClose,
  onStart,
}: {
  prepared: PreparedProcess;
  onClose: () => void;
  onStart: () => void;
}) {
  const { source, profile, request, prompt, offered } = prepared;
  return (
    <Dialog
      title={
        source.kind === "Scratchpad selection"
          ? "Process this selection"
          : "Process the whole page"
      }
      onClose={onClose}
    >
      <div className="process-ask">
        <ScratchpadInputPreview text={source.text} />
        <p>
          This text goes to {profile.model || "the default model"} (
          {labelOf(profile)}), which can also read this world’s records, such as
          its people, places, facts and events. The rest of your Scratchpad and
          the text of your scenes and articles are not sent.
        </p>
        <p>You look over everything it proposes before it is added.</p>
        <details>
          <summary>What is sent</summary>
          <p>
            No earlier conversation goes with it. Later steps add this attempt’s
            own replies and tool results, which hold the world records it reads.
          </p>
          <ProcessRequest
            url={request.url}
            prompt={prompt}
            offered={offered}
            request={request}
          />
        </details>
        <div className="actions">
          <button
            type="button"
            className="button button-ghost"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="button button-primary"
            onClick={onStart}
          >
            Process
          </button>
        </div>
      </div>
    </Dialog>
  );
}
