/**
 * The mark on a paragraph an agent last wrote (DESIGN.md, "The agent's
 * mark"): a thin rule beside it, which opens what was asked and can be
 * dismissed. It lies over the page, so the prose never moves or renders for it.
 */
import { ElementApi } from "platejs";
import { useEditorRef, useEditorVersion } from "platejs/react";
import {
  type KeyboardEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { DocumentEditor } from "~/editor/document-editor";
import { textBlocks } from "~/editor/layer-plugin";
import { type AgentMark, markKey, marksOn } from "~/undo/agent-marks";
import type { MarkRequest } from "./agent-marks";
import { useServices, useStore } from "./hooks";
import { useProseMoves } from "./prose-moves";
import "./agent-marks.css";

interface Place {
  readonly top: number;
  readonly left: number;
  readonly height: number;
  readonly width: number;
  /** The speaker's cue, where it shares the gap above the paragraph. */
  readonly cue: number;
  /** No room above for the words that open it: first, or after a heading. */
  readonly tight: boolean;
}

/** The least room above a paragraph, in pixels, that takes a line of words. */
const LINE_ABOVE = 16;

function elementOf(editor: DocumentEditor, id: string): HTMLElement | null {
  for (const top of editor.children) {
    const node =
      top.type === "ai_segment"
        ? top.children.find(
            (child) => ElementApi.isElement(child) && child.id === id,
          )
        : top.id === id
          ? top
          : undefined;
    if (node === undefined) continue;
    try {
      return editor.api.toDOMNode(node) ?? null;
    } catch {
      // Not rendered (yet).
      return null;
    }
  }
  return null;
}

export function AgentMarks({ documentId }: { documentId: string }) {
  const { agentMarks } = useServices();
  const editor = useEditorRef() as DocumentEditor;
  const version = useEditorVersion();
  const known = useStore(agentMarks.documents).get(documentId);
  const barRef = useRef<HTMLDivElement>(null);
  const [places, setPlaces] = useState<ReadonlyMap<string, Place>>(new Map());
  const [current, setCurrent] = useState<string | null>(null);
  const [open, setOpen] = useState<AgentMark | null>(null);
  const [said, setSaid] = useState("");

  useEffect(() => {
    void agentMarks.load(documentId);
  }, [agentMarks, documentId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the version marks a change in the editor's content
  const marks = useMemo(
    () =>
      known ? marksOn(editor.children, known.writes, known.dismissed) : [],
    [editor, version, known],
  );

  const measure = useRef(() => {});
  measure.current = () => {
    const bar = barRef.current;
    if (!bar) return;
    const base = bar.getBoundingClientRect();
    const next = new Map<string, Place>();
    for (const { block } of marks) {
      const element = elementOf(editor, block);
      // In a folded beat it is out of sight, and so is its mark.
      if (!element || element.checkVisibility?.() === false) continue;
      const rect = element.getBoundingClientRect();
      // From the paragraph in sight before it, or the page's top: a beat's
      // header can stand in between, and takes its own room.
      let before = element.previousElementSibling;
      while (before?.checkVisibility?.() === false)
        before = before.previousElementSibling;
      const above =
        before?.getBoundingClientRect().bottom ??
        element.parentElement?.getBoundingClientRect().top ??
        rect.top;
      const cue = element.querySelector<HTMLElement>(".cue");
      next.set(block, {
        top: Math.round(rect.top - base.top),
        left: Math.round(rect.left - base.left),
        height: Math.round(rect.height),
        width: Math.round(rect.width),
        cue: cue ? cue.offsetWidth + 12 : 0,
        tight: rect.top - above < LINE_ABOVE,
      });
    }
    setPlaces((before) =>
      before.size === next.size &&
      [...next].every(
        ([id, place]) =>
          JSON.stringify(before.get(id)) === JSON.stringify(place),
      )
        ? before
        : next,
    );
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: these are what move the paragraphs
  useLayoutEffect(() => measure.current(), [marks, version]);
  useProseMoves(barRef, () => measure.current());
  const any = marks.length > 0;

  // biome-ignore lint/correctness/useExhaustiveDependencies: as for `marks`
  const words = useMemo(
    () =>
      new Map(
        any ? textBlocks(editor.children).map((b) => [b.id, b.text]) : [],
      ),
    [any, editor, version],
  );
  const placed = marks.filter(({ block }) => places.has(block));
  const active =
    placed.find(({ block }) => block === current)?.block ?? placed[0]?.block;
  const shown =
    open && placed.some((mark) => markKey(mark) === markKey(open))
      ? open
      : null;
  const focus = (block: string | undefined) => {
    const bar = barRef.current;
    const button =
      block === undefined
        ? null
        : bar?.querySelector<HTMLElement>(`[data-mark="${CSS.escape(block)}"]`);
    (button ?? bar)?.focus();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (!(event.target instanceof HTMLElement && event.target.dataset.mark))
      return;
    const at = placed.findIndex(({ block }) => block === active);
    const to = {
      ArrowDown: Math.min(at + 1, placed.length - 1),
      ArrowUp: Math.max(at - 1, 0),
      Home: 0,
      End: placed.length - 1,
    }[event.key];
    const next = to === undefined ? undefined : placed[to];
    if (next === undefined) return;
    event.preventDefault();
    setCurrent(next.block);
    focus(next.block);
  };
  const dismiss = async (gone: readonly AgentMark[]) => {
    const problem = await agentMarks.dismiss(documentId, gone);
    if (problem !== null) return problem;
    const keys = new Set(gone.map(markKey));
    const at = placed.findIndex((mark) => keys.has(markKey(mark)));
    const left = placed.filter((mark) => !keys.has(markKey(mark)));
    const next = left[Math.min(at, left.length - 1)]?.block;
    setOpen(null);
    setCurrent(next ?? null);
    setSaid(gone.length === 1 ? "Mark dismissed." : "Marks dismissed.");
    focus(next);
    return null;
  };

  return (
    <div className="agent-marks-anchor">
      <div
        ref={barRef}
        className="agent-marks"
        role="toolbar"
        aria-label="Paragraphs the agent wrote"
        aria-orientation="vertical"
        tabIndex={-1}
        hidden={!any && said === ""}
        onKeyDown={onKeyDown}
      >
        {placed.map((mark) => {
          const { block } = mark;
          const place = places.get(block) as Place;
          const expanded = shown?.block === block;
          return (
            <div
              key={block}
              className="agent-mark"
              data-open={expanded}
              data-tight={place.tight}
              style={
                {
                  top: place.top,
                  left: place.left,
                  height: place.height,
                  "--cue": `${place.cue}px`,
                  "--measure": `${place.width}px`,
                } as React.CSSProperties
              }
            >
              <button
                type="button"
                className="agent-mark-button"
                data-mark={block}
                tabIndex={block === active ? undefined : -1}
                aria-expanded={expanded}
                aria-label={`Agent’s edit: ${startOf(words.get(block) ?? "")}`}
                onFocus={() => setCurrent(block)}
                // Pressing it leaves the caret where it is.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setOpen(expanded ? null : mark)}
              >
                <span className="agent-mark-label" aria-hidden="true">
                  Agent’s edit
                </span>
              </button>
              {expanded && (
                <MarkCard
                  mark={mark}
                  others={placed.filter(({ change }) => change === mark.change)}
                  onDismiss={dismiss}
                  onClose={(refocus) => {
                    setOpen(null);
                    if (refocus) focus(block);
                  }}
                />
              )}
            </div>
          );
        })}
      </div>
      <output className="visually-hidden">{said}</output>
    </div>
  );
}

const startOf = (text: string) => {
  const words = text.trim().split(/\s+/);
  return words.length <= 6
    ? words.join(" ")
    : `${words.slice(0, 6).join(" ")}…`;
};

function MarkCard({
  mark,
  others,
  onDismiss,
  onClose,
}: {
  mark: AgentMark;
  /** Every mark of the same request, this one included. */
  others: readonly AgentMark[];
  onDismiss: (marks: readonly AgentMark[]) => Promise<string | null>;
  onClose: (refocus: boolean) => void;
}) {
  const { agentMarks, talk, coAuthor } = useServices();
  const [request, setRequest] = useState<MarkRequest | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const label = useId();
  const { block, change } = mark;
  useEffect(() => {
    let current = true;
    void agentMarks.request({ block, change }).then((found) => {
      if (current) setRequest(found);
    });
    return () => {
      current = false;
    };
  }, [agentMarks, block, change]);
  useEffect(() => cardRef.current?.focus(), []);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const { target } = event;
      if (
        target instanceof Node &&
        !cardRef.current?.parentElement?.contains(target)
      )
        close.current(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  const dismiss = (marks: readonly AgentMark[]) =>
    void onDismiss(marks).then(setProblem);
  const topic = request?.topic;
  return (
    <div
      ref={cardRef}
      className="agent-mark-card"
      role="dialog"
      aria-labelledby={label}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onClose(true);
      }}
    >
      <p id={label}>
        {topic
          ? `The agent wrote this when you asked in “${topic.title}”:`
          : "The agent wrote this at your request."}
      </p>
      {request?.said && <p className="agent-mark-said">{request.said}</p>}
      {request && !topic && (
        <p className="agent-mark-gone">Its conversation is no longer here.</p>
      )}
      <p className="agent-mark-actions">
        {topic && (
          <button
            type="button"
            className="text-action"
            onClick={() => {
              if (topic.message !== null)
                talk.showSlip(topic.id, {
                  kind: "turn",
                  message: topic.message,
                });
              onClose(false);
              coAuthor.show(topic.id);
            }}
          >
            Open the request
          </button>
        )}
        {!agentMarks.readOnly && (
          <button
            type="button"
            className="text-action"
            onClick={() => dismiss([mark])}
          >
            Dismiss
          </button>
        )}
        {!agentMarks.readOnly && others.length > 1 && (
          <button
            type="button"
            className="text-action"
            onClick={() => dismiss(others)}
          >
            Dismiss all {others.length} here
          </button>
        )}
      </p>
      {problem && (
        <p className="agent-mark-gone" role="alert">
          The mark is still here. {problem}
        </p>
      )}
    </div>
  );
}
