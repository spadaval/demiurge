import { MessageSquare } from "lucide-react";
/**
 * Talk as the backstage of a page (DESIGN.md, Talk pages): "Talk" in a
 * document sheet's head row, opening the subject's Talk page beside it;
 * "Talk about selection" while words are selected in a scene; and a
 * record's open topics with "Talk about this record" on its detail in the
 * World inspector. A topic started from any of them takes its target's
 * scope: the one already drafted about it, or a new in-memory composer (`AppTalk.anchor`).
 */

import { Link, useNavigate } from "@tanstack/react-router";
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
import { isSheetTab } from "~/workspace/tabs";
import { isArticleSubject } from "./article-drafts";
import { useOpenBeside } from "./beside";
import { useServices, useStore } from "./hooks";
import { containerOfTab, talkTab, topicTab, worldTabAt } from "./tab-routes";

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
 * A document sheet's "Talk" in its head row (DESIGN.md, Talk pages): "Talk"
 * or "Talk (N)" with N open topics, opening the subject's Talk page beside
 * the page. `⌘`-click or `Ctrl`-click opens it in the same pane.
 */
export function TalkAction({ tab }: { tab: string | null }) {
  const target = useTalkTarget(tab);
  const { open, show } = useTalkOpener(target);
  if (target === null) return null;
  return (
    <button
      type="button"
      className="talk-action"
      title="Open this page's Talk page beside it (⌘-click: in this pane)"
      onClick={(event) => show(event.metaKey || event.ctrlKey)}
    >
      <MessageSquare size={16} aria-hidden="true" />
      Talk
      {open > 0 && (
        <>
          {" "}
          <span className="num">({open})</span>
        </>
      )}
    </button>
  );
}

/** The bottom of the selection's last top-level block. */
const lastBlockOf = (editor: DocumentEditor) => {
  const { selection } = editor;
  if (selection === null || RangeApi.isCollapsed(selection)) return undefined;
  return Math.max(selection.anchor.path[0] ?? 0, selection.focus.path[0] ?? 0);
};

/**
 * "Talk about selection" (DESIGN.md, Talk pages): while words are selected
 * in a scene, in the form and place of the inline Generate actions, below
 * the selection's last block, out of flow so it never moves a line. It opens
 * a new passage topic where Talk would open, or brings forward one already
 * drafted about the same words. Inside the document's Plate, in the sheet's
 * grid; nothing for a read-only tab or prose that is no scene.
 */
export function TalkAboutSelection({
  documentId,
  readOnly,
}: {
  documentId: string;
  readOnly: boolean;
}) {
  const { talk, bible } = useServices();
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
  const last = useEditorSelector(
    (current) => lastBlockOf(current as DocumentEditor),
    [],
  );
  const anchorRef = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState<number | null>(null);
  const shown =
    !readOnly && !talk.readOnly && scene !== undefined && passage !== null;
  const measure = useRef(() => {});
  measure.current = () => {
    const anchor = anchorRef.current;
    const node = last === undefined ? undefined : editor.children[last];
    if (!shown || !anchor || !node) return setTop(null);
    let block: HTMLElement | undefined;
    try {
      block = editor.api.toDOMNode(node) ?? undefined;
    } catch {
      // Not rendered (yet).
    }
    setTop(
      block
        ? Math.round(
            block.getBoundingClientRect().bottom -
              anchor.getBoundingClientRect().top,
          )
        : null,
    );
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: the selection's last block and the passage are what move it
  useLayoutEffect(() => measure.current(), [shown, last, passage, editor]);
  // A resized sheet (a window, a split, a divider) rewraps the prose. The
  // anchor mounts once the bible has the scene.
  const anchored = scene !== undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the anchor mounts with `anchored`
  useEffect(() => {
    const sheet = anchorRef.current?.parentElement;
    if (!sheet || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measure.current());
    observer.observe(sheet);
    return () => observer.disconnect();
  }, [anchored]);
  if (scene === undefined) return null;
  return (
    <div className="inline-generate-anchor" ref={anchorRef}>
      {shown && top !== null && (
        <div
          className="inline-generate talk-selection"
          data-visible="true"
          style={{ top }}
        >
          <button
            type="button"
            className="inline-generate-prompt"
            // Keep the selection the action is about where it is.
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) =>
              openBeside(
                (() => {
                  talk.anchor({
                    kind: "passage",
                    scene,
                    documentId,
                    ...passage,
                  });
                  return talkTab(`scene:${scene}`);
                })(),
                event.metaKey || event.ctrlKey,
              )
            }
          >
            Talk about selection
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * A record's open topics on its detail sheet, each a reference to its topic
 * sheet, then "Talk about this record". A scene record lists the scene's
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
        <dt>Talk</dt>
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
                ? "Talk about this scene"
                : "Talk about this record"}
            </button>
          )}
        </dd>
      </div>
    </dl>
  );
}
