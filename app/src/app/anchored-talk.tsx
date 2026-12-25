/**
 * Where a page starts a conversation about itself: "Discuss" in its head row,
 * the toolbar over words selected in the prose, and the open conversations
 * about a record on its own page. Each opens the co-author's sidebar, pinned
 * to that.
 */

import {
  BookMarked,
  ListTree,
  type LucideIcon,
  MessageSquare,
  PenLine,
} from "lucide-react";
import { type Point, RangeApi } from "platejs";
import { useEditorRef, useEditorSelector } from "platejs/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DocumentEditor } from "~/editor/document-editor";
import { textBlocks } from "~/editor/layer-plugin";
import { bibleScene } from "~/layers/bible";
import type { Ref } from "~/story/story";
import { type PassageAnchor, passageAt, type TextPoint } from "~/talk/passage";
import { openTopicsOn, refTarget } from "~/talk/scope";
import type { DocumentSession } from "~/workspace/document-session";
import { targetOfTab } from "./co-author";
import { useStoryNow } from "./co-author-parts";
import { useServices, useStore } from "./hooks";
import { updateWriting, writingSlot } from "./writing-work";

/**
 * The selection as a passage: the words selected, in one block or over
 * several, and which occurrence of them in their first block. Null for a
 * caret, or a selection of nothing but white space.
 */
export function selectedPassage(editor: DocumentEditor): PassageAnchor | null {
  const { selection } = editor;
  if (selection === null || RangeApi.isCollapsed(selection)) return null;
  const point = (at: Point): TextPoint | null => {
    const entry = editor.api.block({ at });
    const start = entry && editor.api.start(entry[1]);
    if (entry === undefined || start === undefined) return null;
    const blockId = entry[0].id;
    if (typeof blockId !== "string") return null;
    const offset = editor.api.string({ anchor: start, focus: at }).length;
    return { blockId, offset };
  };
  const a = point(selection.anchor);
  const b = point(selection.focus);
  return a === null || b === null
    ? null
    : passageAt(textBlocks(editor.children), a, b);
}

const samePassage = (a: PassageAnchor | null, b: PassageAnchor | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.blockId === b.blockId &&
    a.quote === b.quote &&
    a.occurrence === b.occurrence &&
    a.through === b.through);

/**
 * "Discuss" in a page's head row, with the number of open conversations about
 * the page. It begins one that stays pinned to it.
 */
export function TalkAction({ tab }: { tab: string | null }) {
  const { talk, coAuthor } = useServices();
  const topics = useStore(talk.topics);
  const subjects = useStore(talk.subjects);
  const story = useStoryNow();
  const target = targetOfTab(tab, story);
  // The Scratchpad's own Discuss asks which of its words.
  if (target === null || target.kind === "scratchpad") return null;
  const open = openTopicsOn(topics, subjects, target, story ?? undefined);
  return (
    <button
      type="button"
      className="button button-ghost button-small talk-action"
      onClick={() => coAuthor.discuss(target)}
    >
      <MessageSquare size={16} aria-hidden="true" />
      Discuss
      {open.length > 0 && <span className="count">{open.length}</span>}
    </button>
  );
}

/** Room kept between the selected words and the toolbar. */
const TOOLBAR_GAP = 8;

/**
 * What can be done with the words selected in the prose, right under them:
 * Discuss (a scene's), Rewrite, Beat (a scene's) and Cite. It hangs from a zero-height
 * box in the prose's cell, so it never moves a line, and waits for the
 * pointer to come up, so it is never in the way of a selection being made.
 * It goes over the words only where the page ends right after them.
 *
 * Right-click in the prose stays the browser's.
 */
export function SelectionToolbar({
  session,
  readOnly,
  beats = false,
}: {
  session: DocumentSession;
  readOnly: boolean;
  /** Its text has beats, and one can start at the selection. */
  beats?: boolean;
}) {
  const { documentId } = session;
  const { talk, coAuthor, bible, documentWork } = useServices();
  const state = useStore(bible.state);
  const scene =
    state.kind === "ready"
      ? bibleScene(state.story, documentId)?.sceneId
      : undefined;
  const editor = useEditorRef() as DocumentEditor;
  const passage = useEditorSelector(
    (current) => selectedPassage(current as DocumentEditor),
    [],
    { equalityFn: samePassage },
  );
  const anchorRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ top: number; left: number } | null>(
    null,
  );
  const [pressing, setPressing] = useState(false);
  // A tool opened for these words has taken over from it.
  const [taken, setTaken] = useState<PassageAnchor | null>(null);
  const shown = !readOnly && passage !== null && passage !== taken;
  const measure = useRef(() => {});
  measure.current = () => {
    const anchor = anchorRef.current;
    const { selection } = editor;
    if (!shown || !anchor || !selection) return setPlace(null);
    const [from, to] = RangeApi.edges(selection);
    const edge = (path: readonly number[]) => {
      const node = editor.children[path[0] ?? 0];
      try {
        return node && editor.api.toDOMNode(node);
      } catch {
        // Not rendered (yet).
        return undefined;
      }
    };
    const first = edge(from.path);
    const last = edge(to.path);
    if (!first || !last) return setPlace(null);
    const base = anchor.getBoundingClientRect();
    let box: { top: number; bottom: number; left: number } = {
      top: first.getBoundingClientRect().top,
      bottom: last.getBoundingClientRect().bottom,
      left: base.left,
    };
    // The words themselves, when the browser can say where they are.
    const range = editor.api.toDOMRange(selection);
    const rects = range?.getClientRects?.();
    const top = rects?.[0];
    const bottom = rects?.[rects.length - 1];
    // One rectangle for each piece of text: a line can have several.
    if (rects && top && bottom)
      box = {
        top: top.top,
        bottom: bottom.bottom,
        left: Math.min(
          ...[...rects]
            .filter((rect) => rect.bottom > bottom.top)
            .map((rect) => rect.left),
        ),
      };
    const pane = anchor.closest(".page")?.getBoundingClientRect();
    const toolbar = anchor.querySelector<HTMLElement>(".selection-toolbar");
    const width = toolbar?.offsetWidth ?? 0;
    const height = toolbar?.offsetHeight ?? 0;
    const above = box.top - height - TOOLBAR_GAP;
    const below =
      pane === undefined ||
      box.bottom + TOOLBAR_GAP + height <= pane.bottom ||
      above < pane.top;
    setPlace({
      top: Math.round((below ? box.bottom + TOOLBAR_GAP : above) - base.top),
      left: Math.round(
        Math.max(0, Math.min(box.left - base.left, base.width - width)),
      ),
    });
  };
  useEffect(() => {
    const down = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest(".prose") &&
        !event.target.closest(".selection-toolbar")
      )
        setPressing(true);
    };
    const up = () => setPressing(false);
    document.addEventListener("pointerdown", down);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
    };
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the selected words are what move it
  useLayoutEffect(() => measure.current(), [shown, passage, pressing, editor]);
  // Drawn, it has a width, which decides how far right it can start.
  const drawn = shown && !pressing && place !== null;
  useLayoutEffect(() => {
    if (drawn) measure.current();
  }, [drawn]);
  // A resized sheet (a window, a split, a divider) rewraps the prose.
  useEffect(() => {
    const sheet = anchorRef.current?.parentElement;
    if (!sheet || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measure.current());
    observer.observe(sheet);
    return () => observer.disconnect();
  }, []);

  const open = (tool: string, act?: string) => {
    setTaken(passage);
    documentWork.open(documentId, tool, act);
  };
  const action = (label: string, Icon: LucideIcon, run: () => void) => (
    <button
      type="button"
      // Keep the selection the action is about where it is.
      onMouseDown={(event) => event.preventDefault()}
      onClick={run}
    >
      <Icon size={14} aria-hidden="true" />
      {label}
    </button>
  );
  return (
    <div className="inline-generate-anchor" ref={anchorRef}>
      {drawn && (
        <div
          className="selection-toolbar"
          role="toolbar"
          aria-label="Selected text"
          style={place}
        >
          {scene !== undefined &&
            !talk.readOnly &&
            action("Discuss", MessageSquare, () => {
              setTaken(passage);
              coAuthor.discuss({
                kind: "passage",
                scene,
                documentId,
                ...passage,
              });
            })}
          {action("Rewrite", PenLine, () => {
            const slot = writingSlot(documentWork, documentId);
            // Work under way keeps the action it was started with.
            if (!slot.pending()) updateWriting(slot, { job: "Rewrite" });
            open("writing", "direct");
          })}
          {beats && action("Beat", ListTree, () => open("beats", "here"))}
          {action("Cite", BookMarked, () => open("links", "cite"))}
        </div>
      )}
    </div>
  );
}

/**
 * A record's open topics on its detail sheet, each a reference to its topic
 * sheet. A scene record lists the scene's topics, its passages' included.
 * Starting one is the masthead's Discuss, or the record's menu.
 */
export function RecordTalk({ subject }: { subject: Ref }) {
  const { talk, coAuthor, bible } = useServices();
  const topics = useStore(talk.topics);
  const subjects = useStore(talk.subjects);
  const bibleState = useStore(bible.state);
  const target = refTarget(subject);
  const open = openTopicsOn(
    topics,
    subjects,
    target,
    bibleState.kind === "ready" ? bibleState.story : undefined,
  );
  if (open.length === 0) return null;
  return (
    <dl className="record-group record-talk">
      <div className="record-field" data-wide>
        <dt>Conversations</dt>
        <dd>
          <ul className="record-list">
            {open.map((topic) => (
              <li key={topic.id}>
                <button
                  type="button"
                  className="text-action"
                  onClick={() => coAuthor.show(topic.id)}
                >
                  {topic.title}
                </button>
                {topic.scope.kind === "passage" && (
                  <span className="touch-how">a passage</span>
                )}
                {topic.startedBy.kind === "model" && (
                  <span className="touch-how">raised by model</span>
                )}
              </li>
            ))}
          </ul>
        </dd>
      </div>
    </dl>
  );
}
