import { useNavigate } from "@tanstack/react-router";
import { Sparkles, X } from "lucide-react";
import { ElementApi, NodeApi, RangeApi } from "platejs";
import {
  useEditorRef,
  useEditorSelector,
  useEditorVersion,
} from "platejs/react";
import {
  type FocusEvent as ReactFocusEvent,
  type Ref,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { AiSegmentStatus } from "~/content/schema";
import type { SectionSelection } from "~/context/builder";
import { ContextViewer } from "~/generate/context-viewer";
import { labelOf } from "~/generate/profile";
import { SegmentControls } from "~/generate/segment-controls";
import { ARIA_SHORTCUTS, shortcutLabel } from "~/generate/shortcuts";
import type { DocumentSession } from "~/workspace/document-session";
import { draftingSlot, regenerateText } from "./beat-drafting";
import { READ_ONLY } from "./environment";
import type { Slip } from "./generation";
import { useServices, useStore } from "./hooks";
import { OnPageFrame } from "./page-frame";
import { getPassagesController } from "./passages-controller";
import { branchOfSegment } from "./passages-model";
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
      : session.readOnly
        ? READ_ONLY
        : running
          ? "A generation is running. Stop it or let it finish first."
          : preparing
            ? "Assembling the request…"
            : null,
  };
}

/** Between a speaker's cue and the actions beside it. */
const CUE_GAP = 12;

/** How long the caret rests before the inline actions show. */
export const CARET_REST_MS = 600;

/**
 * Generate next and Prompt, at the caret (DESIGN.md, Inline Generate and
 * Prompt): in the paragraph gap right under the block holding the caret, at
 * the text's own edge or after the next speaker's cue, out of flow, so showing or moving them never moves the prose. They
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
  const { generation, documentWork } = useServices();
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
  /** Clear of the cue that shares the gap. */
  const [left, setLeft] = useState(0);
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
    const cue = block.nextElementSibling?.querySelector<HTMLElement>(".cue");
    setLeft(
      cue?.closest("[data-layer-speakers]") ? cue.offsetWidth + CUE_GAP : 0,
    );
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
        <div
          className="inline-generate"
          data-visible={shown}
          style={{ top, left }}
        >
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
            tabIndex={shown ? undefined : -1}
            title="Write & revise, beside the text"
            onMouseDown={keepCaret}
            onFocus={onFocus}
            onBlur={onBlur}
            onClick={() => documentWork.open(documentId, "writing", "direct")}
          >
            Write…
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

/** An AI segment's actions, in its foot. */
export function SegmentActions({
  documentId,
  id,
  status,
}: {
  documentId: string;
  id: string;
  status: AiSegmentStatus;
}) {
  const { documentWork, generation, workspace } = useServices();
  const running = generation.active(documentId);
  const active = useStore(running);
  const here = useRef<HTMLSpanElement>(null);
  const versions = useVersions(documentId, id);
  /** The page as the action was pressed: the segment it was in may go. */
  const page = () => here.current?.closest<HTMLElement>(".prose") ?? null;

  const step = async (by: -1 | 1) => {
    const prose = page();
    const shown = await generation.showVersion(documentId, id, by);
    if (shown !== null)
      await keepFocus(prose, [shown], by < 0 ? "Previous" : "Next");
  };
  const regenerate = async () => {
    const prose = page();
    let placed: string | null = null;
    const stopWatching = running.subscribe(() => {
      const next = running.get()?.segmentId ?? null;
      if (next === null || next === placed) return;
      placed = next;
      void keepFocus(prose, [next], null);
    });
    const session = workspace.session(documentId);
    if (session)
      await regenerateText(
        draftingSlot(documentWork, documentId),
        generation,
        session,
        id,
      );
    stopWatching();
    // Without a result this segment is back.
    await keepFocus(prose, [placed ?? id, id], "Regenerate");
  };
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
    <span ref={here}>
      <SegmentControls
        versions={versions && { ...versions, onStep: (by) => void step(by) }}
        disabledReason={
          workspace.readOnly
            ? "This tab is read-only."
            : "Another generation is running in this document."
        }
        status={status}
        // One generation at a time: the others wait for it.
        disabled={active !== null || workspace.readOnly}
        onAccept={() => void accept()}
        onRegenerate={() => void regenerate()}
        onStop={() => void generation.stop(documentId)}
        onShowRequest={() => void generation.showSegmentRequest(documentId, id)}
      />
    </span>
  );
}

/** Which of its versions a segment shows, when it has others. */
function useVersions(documentId: string, segmentId: string) {
  const { workspace } = useServices();
  const session = workspace.session(documentId);
  const state = session ? getPassagesController(session).state : null;
  // A string, so that typing anywhere in the document re-renders nothing.
  const said = useSyncExternalStore(state?.subscribe ?? never, () => {
    const branch = state && branchOfSegment(state.get().branches, segmentId);
    if (!branch || branch.versions.length < 2) return "";
    const at = branch.versions.findIndex(
      ({ id }) => id === branch.activeVersionId,
    );
    return `${at + 1}/${branch.versions.length}`;
  });
  if (said === "") return undefined;
  const [at = 1, count = 1] = said.split("/").map(Number);
  return { at, count };
}
const never = () => () => {};

/**
 * Each version is a segment of its own, so an action that shows another takes
 * its button off the page. This focuses the same one on what is there now, the
 * first of `segmentIds` that is, unless focus has gone somewhere else meanwhile.
 * Without a `name` it is the toolbar itself, one Tab before its buttons: on
 * Stop, the next space would cancel the draft.
 */
async function keepFocus(
  prose: HTMLElement | null,
  segmentIds: readonly string[],
  name: string | null,
) {
  const find = () =>
    segmentIds
      .flatMap((id) => [
        ...(prose?.querySelectorAll<HTMLElement>(
          `[data-ai-segment="${CSS.escape(id)}"] .ai-segment-controls${name === null ? "" : " button"}`,
        ) ?? []),
      ])
      .find(
        (control) =>
          name === null ||
          (
            control.getAttribute("aria-label") ?? control.textContent
          )?.startsWith(name),
      );
  // React draws it a moment after the document changes, or never, if the
  // segment is already gone again.
  for (let i = 0; i < 10; i++) {
    await new Promise((resolve) => setTimeout(resolve, i * 5));
    const { activeElement } = document;
    if (
      activeElement?.isConnected &&
      activeElement !== document.body &&
      !activeElement.matches(".ai-segment-controls")
    )
      return;
    const control = find();
    if (control) return control.focus({ preventScroll: true });
  }
}

/**
 * The request put together for a document, in the side column. Opening it
 * goes to Send, and closing it back to the text.
 */
export function DocumentRequest({ session }: { session: DocumentSession }) {
  const { generation } = useServices();
  const open = useStore(generation.slip);
  const slip = open?.documentId === session.documentId ? open : null;
  const ref = useRef<HTMLElement>(null);
  // When it goes (its output placed, say) with focus in it, focus would
  // fall to the page: give it back to the text.
  const had = useRef(false);
  useEffect(() => {
    if (had.current && !slip && document.activeElement === document.body)
      backToProse(session.editor);
    had.current = slip !== null;
  }, [slip, session]);
  // Rebuilding a section creates a new record in the same open request.
  // Focusing Send again could redirect Enter from the next section action.
  const shown = slip !== null;
  useLayoutEffect(() => {
    const element = ref.current;
    if (!shown || !element) return;
    const opener = document.activeElement;
    const frame = requestAnimationFrame(() => {
      if (document.activeElement !== opener || element.contains(opener)) return;
      // Ready to send with Enter, but only if Send can be seen.
      const send = element.querySelector<HTMLElement>(".context-viewer-send");
      const box = send?.getBoundingClientRect();
      const seen = box && box.top >= 0 && box.bottom <= window.innerHeight;
      (seen && send ? send : element).focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [shown]);
  if (!slip) return null;
  return (
    <OnPageFrame>
      <RequestSlip
        ref={ref}
        slip={slip}
        onClose={() => {
          generation.closeSlip();
          backToProse(session.editor);
        }}
      />
    </OnPageFrame>
  );
}

/**
 * The exact request, how it was assembled, and Send. Escape or Close puts
 * it away.
 */
function RequestSlip({
  slip,
  ref,
  onClose,
}: {
  slip: Slip;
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
      className="side-panel request-slip"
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
          ? "This made the AI text. Sending it again writes another version in its place."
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
