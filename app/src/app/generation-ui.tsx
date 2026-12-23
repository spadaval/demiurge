import { useNavigate } from "@tanstack/react-router";
import { Sparkles, X } from "lucide-react";
import { ElementApi, NodeApi, RangeApi } from "platejs";
import {
  useEditorRef,
  useEditorSelector,
  useEditorVersion,
} from "platejs/react";
import {
  type CSSProperties,
  type FocusEvent as ReactFocusEvent,
  type Ref,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { AiSegmentStatus } from "~/content/schema";
import type { SectionSelection } from "~/context/builder";
import { ContextViewer } from "~/generate/context-viewer";
import { labelOf } from "~/generate/profile";
import { SegmentControls } from "~/generate/segment-controls";
import { ARIA_SHORTCUTS, shortcutLabel } from "~/generate/shortcuts";
import { describeReadOnly } from "./environment";
import type { Slip } from "./generation";
import { useServices, useStore } from "./hooks";
import { backToProse } from "./prose-focus";

/**
 * What the writer can do to generate in a document, and why not, if they
 * can't now. Re-renders as sessions load, so it sees the document's once
 * it has.
 *
 * - `fire` generates what comes next at once (Generate next, `Mod+Enter`).
 * - `prompt` puts the request together and shows it in the slip, to read
 *   and edit before Send (Prompt).
 *
 * With no model set up, either opens the model settings instead, and the
 * notice says why.
 */
export function useGenerateActions(documentId: string | null) {
  const { workspace, generation, models } = useServices();
  const navigate = useNavigate();
  useStore(workspace.loaded);
  const session = documentId ? workspace.session(documentId) : undefined;
  const running = useStore(generation.active(documentId ?? "")) !== null;
  const [preparing, setPreparing] = useState(false);
  const toSettings = async () => {
    if (!documentId || generation.profile.get()) return false;
    // Says why in the notice.
    await generation.openRequest(documentId);
    await navigate({
      to: "/settings",
      search: {
        section: models.providers.get().providers.length ? "writing" : "models",
      },
    });
    return true;
  };
  return {
    async fire() {
      if (!documentId || !session || (await toSettings())) return;
      await generation.generateNext(documentId);
    },
    async prompt() {
      if (!documentId || !session || (await toSettings())) return;
      setPreparing(true);
      await generation.openRequest(documentId);
      setPreparing(false);
    },
    /** Why it can't generate now, if it can't. */
    unavailable: !session
      ? "Open a document to generate in it."
      : session.readOnlyReason
        ? describeReadOnly(session.readOnlyReason)
        : running
          ? "A generation is running. Stop it or let it finish first."
          : preparing
            ? "Assembling the request…"
            : null,
  };
}

/** How long the caret rests before the inline actions show. */
export const CARET_REST_MS = 600;

/**
 * Generate next and Prompt, at the caret (DESIGN.md, Inline Generate and
 * Prompt): right-aligned in the paragraph gap below the block holding the
 * caret, out of flow, so showing or moving them never moves the prose. They
 * show once the caret has rested in the focused editor, and not while the
 * writer types or selects, while a generation runs, while the request slip
 * is open here, or in a read-only tab.
 *
 * Rendered in the sheet's grid, in the prose's cell, as a zero-height box
 * the actions hang from.
 */
export function InlineGenerate({
  documentId,
  readOnly,
}: {
  documentId: string;
  readOnly: boolean;
}) {
  const { generation } = useServices();
  const editor = useEditorRef();
  const [editorFocused, setEditorFocused] = useState(false);
  const version = useEditorVersion();
  const { fire, prompt, unavailable } = useGenerateActions(documentId);
  const running = useStore(generation.active(documentId)) !== null;
  const slip = useStore(generation.slip);
  const slipHere = slip !== null && slip.documentId === documentId;
  const selection = useEditorSelector((current) => current.selection, []);
  // The top-level block holding a collapsed caret.
  const index =
    selection && RangeApi.isCollapsed(selection)
      ? selection.focus.path[0]
      : undefined;
  const anchorRef = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState<number | null>(null);
  const [rested, setRested] = useState(false);
  const [within, setWithin] = useState(false);

  // Typing or moving the caret hides them until it rests again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: an edit or a caret move restarts the rest
  useEffect(() => {
    setRested(false);
    const timer = setTimeout(() => setRested(true), CARET_REST_MS);
    return () => clearTimeout(timer);
  }, [version, selection]);

  const measure = useRef(() => {});
  measure.current = () => {
    const anchor = anchorRef.current;
    const node = index === undefined ? undefined : editor.children[index];
    if (!anchor || !node) return setTop(null);
    let block: HTMLElement | undefined;
    try {
      block = editor.api.toDOMNode(node) ?? undefined;
    } catch {
      // Not rendered (yet).
    }
    if (!block) return setTop(null);
    setTop(
      Math.round(
        block.getBoundingClientRect().bottom -
          anchor.getBoundingClientRect().top,
      ),
    );
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: these are what move the block
  useLayoutEffect(() => measure.current(), [index, version, rested]);
  useEffect(() => {
    const sheet = anchorRef.current?.parentElement;
    if (!sheet) return;
    const observer = new ResizeObserver(() => measure.current());
    observer.observe(sheet);
    return () => observer.disconnect();
  }, []);

  // Whether focus is in this sheet's prose.
  useEffect(() => {
    const prose = () =>
      anchorRef.current?.parentElement?.querySelector(".prose") ?? null;
    const into = (target: EventTarget | null) =>
      target instanceof Node && prose()?.contains(target) === true;
    const onIn = (event: FocusEvent) => setEditorFocused(into(event.target));
    const onOut = (event: FocusEvent) =>
      setEditorFocused(into(event.relatedTarget));
    setEditorFocused(into(document.activeElement));
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
    };
  }, []);

  const shown =
    !readOnly &&
    !running &&
    !slipHere &&
    index !== undefined &&
    top !== null &&
    (within || (editorFocused && rested));
  const hint = shortcutLabel("generate").replace("Enter", "↵");
  // Pressing keeps the caret where it is: the request continues from it.
  const keepCaret = (event: { preventDefault(): void }) =>
    event.preventDefault();
  // Focus on an action keeps them shown, though the editor has lost it.
  const onFocus = () => setWithin(true);
  const onBlur = (event: ReactFocusEvent<HTMLElement>) => {
    const next = event.relatedTarget;
    const bar = event.currentTarget.parentElement;
    if (!(next instanceof Node && bar?.contains(next))) setWithin(false);
  };
  return (
    <div className="inline-generate-anchor" ref={anchorRef}>
      {top !== null && (
        <div className="inline-generate" data-visible={shown} style={{ top }}>
          <button
            type="button"
            className="inline-generate-next"
            aria-keyshortcuts={ARIA_SHORTCUTS.generate}
            aria-disabled={unavailable ? "true" : undefined}
            title={unavailable ?? undefined}
            tabIndex={shown ? undefined : -1}
            onMouseDown={keepCaret}
            onFocus={onFocus}
            onBlur={onBlur}
            onClick={() => {
              if (!unavailable) void fire();
            }}
          >
            <Sparkles size={14} aria-hidden="true" />
            Generate next
            <span className="inline-generate-key" aria-hidden="true">
              {hint}
            </span>
          </button>
          <button
            type="button"
            className="inline-generate-prompt"
            aria-disabled={unavailable ? "true" : undefined}
            title={unavailable ?? undefined}
            tabIndex={shown ? undefined : -1}
            onMouseDown={keepCaret}
            onFocus={onFocus}
            onBlur={onBlur}
            onClick={() => {
              if (!unavailable) void prompt();
            }}
          >
            Prompt
          </button>
        </div>
      )}
    </div>
  );
}

/** An AI segment's actions, in its caption. */
export function SegmentActions({
  documentId,
  id,
  status,
}: {
  documentId: string;
  id: string;
  status: AiSegmentStatus;
}) {
  const { generation, workspace } = useServices();
  const active = useStore(generation.active(documentId));
  /** The controls go with the segment: carry on after its last word. */
  const accept = async () => {
    const editor = workspace.session(documentId)?.editor;
    const index =
      editor?.children.findIndex(
        (block) => ElementApi.isElement(block) && block.id === id,
      ) ?? -1;
    const made = editor?.children[index];
    const blocks = ElementApi.isElement(made) ? made.children.length : 0;
    await generation.accept(documentId, id);
    if (!editor || editor.children[index] === made) return;
    backToProse(editor, editor.api.end([index + blocks - 1]));
  };
  return (
    <SegmentControls
      disabledReason={
        workspace.readOnly
          ? "This tab is read-only."
          : "Another generation is running in this document."
      }
      status={status}
      // One generation at a time: the others wait for it.
      disabled={active !== null || workspace.readOnly}
      onAccept={() => void accept()}
      onRegenerate={() => void generation.regenerate(documentId, id)}
      onStop={() => void generation.stop(documentId)}
      onShowRequest={() => void generation.showSegmentRequest(documentId, id)}
    />
  );
}

/**
 * The request slip, in the gloss column beside the place its output goes:
 * the exact request, how it was assembled, and Send. It is the context
 * viewer attached to the text, not a panel; Escape or Close puts it away.
 */
export function RequestSlip({
  slip,
  top = null,
  room = null,
  docked = false,
  ref,
  onClose,
}: {
  slip: Slip;
  /** Where it sits in the notes' column, once that is known. */
  top?: number | null;
  /** The tallest it can be there. */
  room?: number | null;
  /** On a page with no notes' column: docked where the tools are. */
  docked?: boolean;
  ref: Ref<HTMLElement>;
  onClose: () => void;
}) {
  const { generation } = useServices();
  const active = useStore(generation.active(slip.documentId));
  const profile = useStore(generation.profile);
  // The text of the block the request continues from: null for the end,
  // undefined once the block is gone (deleted, or a segment accepted).
  const after = useEditorSelector(
    (editor) => {
      const id = slip.record.after;
      if (id === null) return null;
      const block = editor.children.find(
        (node) => ElementApi.isElement(node) && node.id === id,
      );
      return block ? NodeApi.string(block) : undefined;
    },
    [slip.record.after],
  );
  // Sending in place of a segment doesn't need the block.
  const placeGone = after === undefined && slip.replaces === null;
  // The editor's tree is immutable: a new one means the text changed.
  const stale = useEditorSelector(
    (editor) =>
      slip.assembledOver !== null && editor.children !== slip.assembledOver,
    [slip.assembledOver],
  );
  return (
    <section
      ref={ref}
      tabIndex={-1}
      className="request-slip"
      data-docked={docked ? "" : undefined}
      // A property, not `top`: a narrow pane shows it as a sheet instead.
      style={
        top === null
          ? undefined
          : ({
              "--slip-top": `${top}px`,
              ...(room === null ? {} : { "--slip-room": `${room}px` }),
            } as CSSProperties)
      }
      aria-labelledby="request-slip-title"
      onKeyDown={(event) => {
        // Not from a field: Escape there mustn't throw away an edit.
        const inField =
          event.target instanceof HTMLTextAreaElement ||
          event.target instanceof HTMLInputElement;
        if (event.key === "Escape" && !slip.sending && !inField) {
          // Closing is what Escape did here; it stops nothing else.
          event.preventDefault();
          onClose();
        }
      }}
    >
      <header className="request-slip-head">
        <h2 id="request-slip-title" className="request-slip-title">
          Request
        </h2>
        {!slip.sending && (
          <button
            type="button"
            className="icon-button request-slip-close"
            title="Close (Esc)"
            onClick={onClose}
          >
            <X size={16} aria-hidden="true" />
            <span className="visually-hidden">Close</span>
          </button>
        )}
      </header>
      <p className="request-slip-where">
        {slip.replaces
          ? "This made the AI text. Sending it again replaces that text."
          : placeGone
            ? "The text this request continues from is no longer in the document."
            : after === null
              ? "Continues at the end."
              : after?.trim()
                ? `Continues after “${excerpt(after)}”.`
                : "Continues after an empty paragraph."}
      </p>
      {placeGone && !slip.sending && (
        <p className="request-slip-stale">
          <button
            type="button"
            onClick={() => void generation.openRequest(slip.documentId)}
          >
            Put it together at the caret
          </button>
        </p>
      )}
      {slip.retargeted && (
        <p className="request-slip-stale">
          The model settings have changed since this request was made, so it now
          goes to the server and model set there, without parameters only
          another kind of server reads.
        </p>
      )}
      {stale && !slip.sending && !placeGone && (
        <p className="request-slip-stale">
          The text has changed since this request was put together; it is sent
          as shown.{" "}
          <button
            type="button"
            onClick={() =>
              void generation.openRequest(slip.documentId, slip.record.after)
            }
          >
            Put it together again
          </button>
        </p>
      )}
      <ContextViewer
        record={slip.record}
        holdEdits={generation.holdPromptEdits}
        breakdown={slip.breakdown}
        onSend={(edited) => void generation.sendSlip(edited)}
        disabled={(active !== null && !slip.sending) || placeGone}
        sending={slip.sending}
        assembling={slip.assembling}
        onStop={() => void generation.stop(slip.documentId)}
        {...(slip.replaces === null
          ? {
              onSelectSections: (selection: SectionSelection) =>
                void generation.selectSections(selection),
            }
          : {})}
        {...(profile?.name === slip.record.request.profile
          ? { profileLabel: labelOf(profile) }
          : {})}
      />
    </section>
  );
}

/** The first words of a block, to name it. */
function excerpt(text: string): string {
  const words = text.trim().split(/\s+/);
  return words.length <= 6 ? text.trim() : `${words.slice(0, 6).join(" ")}…`;
}
