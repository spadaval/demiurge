/**
 * Talk as the backstage of a page (DESIGN.md, Talk pages): "Discuss" in a
 * document sheet's head row, opening the subject's Talk page beside it;
 * the toolbar over words selected in the prose; and a
 * record's open topics with "Discuss this record" on its detail in the
 * World inspector. A topic started from any of them takes its target's
 * scope: the one already drafted about it, or a new in-memory composer (`AppTalk.anchor`).
 */

import { Link, useNavigate } from "@tanstack/react-router";
import {
  BookMarked,
  Columns2,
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
import { parseRef } from "~/story/refs";
import { articleOfDocument } from "~/story/store";
import { type Ref, refExists, resolveRef } from "~/story/story";
import { type PassageAnchor, passageAt, type TextPoint } from "~/talk/passage";
import type { TopicScope } from "~/talk/records";
import {
  discussionSubject,
  openTopicsOn,
  recordTopicScope,
  refTarget,
  type TopicTarget,
  targetText,
  topicsOn,
} from "~/talk/scope";
import type { DocumentSession } from "~/workspace/document-session";
import { isSheetTab } from "~/workspace/tabs";
import { isArticleSubject } from "./article-drafts";
import { useOpenBeside } from "./beside";
import { useServices, useStore } from "./hooks";
import { containerOfTab, talkTab, topicTab, worldTabAt } from "./tab-routes";
import { updateWriting, writingSlot } from "./writing-work";

/** Shows a topic's sheet in its tab, opening the tab if it is closed. */
export function useShowTopic() {
  const { workspace, talk } = useServices();
  const navigate = useNavigate();
  return async (id: string) => {
    const draft = talk.drafts.get().get(id);
    if (draft) {
      const subject = discussionSubject(draft);
      workspace.commands.openSheet(talkTab(subject));
      workspace.commands.keepTab(talkTab(subject));
      await navigate({
        to: "/talk",
        search: subject === "world" ? {} : { about: subject },
      });
    } else {
      workspace.commands.openSheet(topicTab(id));
      workspace.commands.keepTab(topicTab(id));
      await navigate({ to: "/topic/$topicId", params: { topicId: id } });
    }
  };
}

/** Opens the topic about `scope`: the one drafted about it, or a new one. */
export function useTalkAbout() {
  const { talk } = useServices();
  const show = useShowTopic();
  return (scope: TopicScope) => show(talk.anchor(scope));
}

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

/** What a sheet's Talk action opens, and the open topics it counts. */
function useTalkOpener(target: TopicTarget | null) {
  const { talk, bible } = useServices();
  const topics = useStore(talk.topics);
  const bibleState = useStore(bible.state);
  const openBeside = useOpenBeside();
  const story = bibleState.kind === "ready" ? bibleState.story : undefined;
  const on = target === null ? [] : topicsOn(topics, target, story);
  return {
    open: on.filter((topic) => topic.status === "open").length,
    /**
     * Opens the target's Talk page beside the page, or with `same` in its
     * pane. A subject with no topics yet opens straight onto a new topic in
     * its scope (a read-only tab still opens the page, to read).
     */
    show(same: boolean) {
      if (target === null) return;
      // TalkPage creates a composer only after a successful read. A passage
      // may already own this scene route, even before its first keystroke.
      openBeside(talkTab(targetText(target)), same);
    },
  };
}

/**
 * What a tab's page is the Talk page of, if it has one: a scene's prose (a
 * document the bible has as a scene) or a World Wiki article, in its
 * Article sheet or its prose's document tab.
 */
export function useTalkTarget(tab: string | null): TopicTarget | null {
  const { bible } = useServices();
  const state = useStore(bible.state);
  if (tab === null || state.kind !== "ready") return null;
  const { story } = state;
  const container = containerOfTab(tab);
  if (container?.kind === "chapter")
    return story.chapters.some((c) => c.id === container.id)
      ? { kind: "chapter", chapter: container.id }
      : null;
  const at = worldTabAt(tab);
  if (at === null) {
    if (isSheetTab(tab)) return null;
    const scene = bibleScene(story, tab)?.sceneId;
    if (scene !== undefined) return { kind: "scene", scene };
    // An article's prose open in a document tab is the article's page.
    const article = articleOfDocument(story, tab);
    return article === undefined ? null : refTarget(article.ref);
  }
  const ref = parseRef(at);
  if (ref.isErr()) return null;
  const record = resolveRef(story, ref.value);
  return isArticleSubject(record) && refExists(story, record)
    ? refTarget(record)
    : null;
}

/**
 * A document sheet's "Discuss" in its head row (DESIGN.md, Talk pages), with
 * the number of open topics, opening the subject's Talk page beside
 * the page. `⌘`-click or `Ctrl`-click opens it in the same pane.
 */
export function TalkAction({ tab }: { tab: string | null }) {
  const target = useTalkTarget(tab);
  const { open, show } = useTalkOpener(target);
  if (target === null) return null;
  return (
    <button
      type="button"
      className="button button-ghost button-small talk-action"
      title="Discuss this page beside it (⌘-click: in this pane)"
      onClick={(event) => show(event.metaKey || event.ctrlKey)}
    >
      <MessageSquare size={16} aria-hidden="true" />
      Discuss
      {open > 0 && <span className="count">{open}</span>}
    </button>
  );
}

/** Room kept between the selected words and the toolbar. */
const TOOLBAR_GAP = 8;
const TOOLBAR_HEIGHT = 36;

/**
 * What can be done with the words selected in the prose, floating over them:
 * Discuss (a scene's), Rewrite, Branch and Cite. It hangs from a zero-height
 * box in the prose's cell, so it never moves a line, and waits for the
 * pointer to come up, so it is never in the way of a selection being made.
 * Under a finger it goes below the words, clear of the system's own menu.
 *
 * Right-click in the prose stays the browser's.
 */
export function SelectionToolbar({
  session,
  readOnly,
}: {
  session: DocumentSession;
  readOnly: boolean;
}) {
  const { documentId } = session;
  const { talk, bible, documentWork } = useServices();
  const state = useStore(bible.state);
  const scene =
    state.kind === "ready"
      ? bibleScene(state.story, documentId)?.sceneId
      : undefined;
  const openBeside = useOpenBeside();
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
    if (top && bottom)
      box = { top: top.top, bottom: bottom.bottom, left: top.left };
    const pane = anchor.closest(".page")?.getBoundingClientRect();
    const above = box.top - TOOLBAR_HEIGHT - TOOLBAR_GAP;
    const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    const below = coarse || (pane !== undefined && above < pane.top);
    const width =
      anchor.querySelector<HTMLElement>(".selection-toolbar")?.offsetWidth ?? 0;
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
  const action = (
    label: string,
    Icon: LucideIcon,
    run: (same: boolean) => void,
  ) => (
    <button
      type="button"
      // Keep the selection the action is about where it is.
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => run(event.metaKey || event.ctrlKey)}
    >
      <Icon size={14} aria-hidden="true" />
      {label}
    </button>
  );
  return (
    <div className="inline-generate-anchor" ref={anchorRef}>
      {shown && !pressing && place !== null && (
        <div
          className="selection-toolbar"
          role="toolbar"
          aria-label="Selected text"
          style={place}
        >
          {scene !== undefined &&
            !talk.readOnly &&
            action("Discuss", MessageSquare, (same) => {
              talk.anchor({ kind: "passage", scene, documentId, ...passage });
              openBeside(talkTab(`scene:${scene}`), same);
            })}
          {action("Rewrite", PenLine, () => {
            const slot = writingSlot(documentWork, documentId);
            // Work under way keeps the action it was started with.
            if (!slot.pending()) updateWriting(slot, { job: "Rewrite" });
            open("writing");
          })}
          {action("Branch", Columns2, () => open("outline", "branch"))}
          {action("Cite", BookMarked, () => open("links", "cite"))}
        </div>
      )}
    </div>
  );
}

/**
 * A record's open topics on its detail sheet, each a reference to its topic
 * sheet, then "Discuss this record". A scene record lists the scene's
 * topics, its passages' included.
 */
export function RecordTalk({ subject }: { subject: Ref }) {
  const { talk, bible } = useServices();
  const topics = useStore(talk.topics);
  const bibleState = useStore(bible.state);
  const talkAbout = useTalkAbout();
  const target = refTarget(subject);
  const open = openTopicsOn(
    topics,
    target,
    bibleState.kind === "ready" ? bibleState.story : undefined,
  );
  if (talk.readOnly && open.length === 0) return null;
  return (
    <dl className="record-group record-talk">
      <div className="record-field" data-wide>
        <dt>Discussions</dt>
        <dd>
          {open.length > 0 && (
            <ul className="record-list">
              {open.map((topic) => (
                <li key={topic.id}>
                  <Link
                    to="/topic/$topicId"
                    params={{ topicId: topic.id }}
                    className="ref"
                  >
                    {topic.title}
                  </Link>
                  {topic.scope.kind === "passage" && (
                    <span className="touch-how">a passage</span>
                  )}
                  {topic.startedBy.kind === "model" && (
                    <span className="touch-how">raised by model</span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!talk.readOnly && (
            <button
              type="button"
              className="text-action"
              onClick={() => void talkAbout(recordTopicScope(subject))}
            >
              {subject.kind === "scene"
                ? "Discuss this scene"
                : "Discuss this record"}
            </button>
          )}
        </dd>
      </div>
    </dl>
  );
}
