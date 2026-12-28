import { Link } from "@tanstack/react-router";
import {
  PlateContent,
  useEditorRef,
  useEditorSelector,
  useEditorVersion,
  useRedecorate,
} from "platejs/react";
import {
  type CSSProperties,
  memo,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { AiSegmentStatus } from "~/content/schema";
import { SegmentActionsContext, SegmentModelsContext } from "~/editor/elements";
import {
  assignKeys,
  LayerPlugin,
  type NoteKey,
  textBlocks,
} from "~/editor/layer-plugin";
import {
  type BibleNote,
  bibleLayers,
  bibleScene,
  sameBibleLayers,
} from "~/layers/bible";
import {
  type GlossNote,
  type LayerId,
  layersForScene,
  mergeLayers,
  type NoteAction,
  stackNotes,
} from "~/layers/model";
import { sameTalkLayers, talkLayers, talkNotes } from "~/layers/talk";
import { openTopicsOn } from "~/talk/scope";
import type { DocumentSession } from "~/workspace/document-session";
import { AgentMarks } from "./agent-mark-view";
import { SelectionToolbar } from "./anchored-talk";
import { BeatTelling } from "./beat-telling";
import { Beats } from "./beats";
import { InlineGenerate, SegmentActions } from "./generation-ui";
import { useServices, useStore } from "./hooks";
import type { NoteResolution } from "./layers";
import { WhatNext } from "./next-scene";
import { proseMoved, useProseMoves } from "./prose-moves";
import { Simulate } from "./simulation";
import { entryNames } from "./world";

const NO_BIBLE_NOTES: readonly BibleNote[] = [];

/** Space between stacked notes in the gloss column. */
const NOTE_GAP = 14;

const sameKeys = (
  a: ReadonlyMap<string, NoteKey>,
  b: ReadonlyMap<string, NoteKey>,
) =>
  a.size === b.size &&
  [...a].every(([id, key]) => {
    const other = b.get(id);
    return other?.letter === key.letter && other.layer === key.layer;
  });

/**
 * The page of a document: the head, the prose column with its margin cues,
 * and the gloss column of lettered notes beside it.
 *
 * Layer toggles reach the prose only as `data-layer-*` attributes on this
 * element; the prose itself is memoised and never re-renders for a toggle.
 *
 * The request slip, when open for this document, takes the gloss column's
 * place beside the block its output follows (or the segment it made).
 */
export function Sheet({
  session,
  head,
  tools,
  scene = false,
  readOnly = session.readOnly,
}: {
  session: DocumentSession;
  head: ReactNode;
  /** Placed on the page's frame, so outside the head and the columns. */
  tools?: ReactNode;
  /** It is a scene's text, which has beats. */
  scene?: boolean;
  /** Read-only for longer than the session: held by a removal to Trash. */
  readOnly?: boolean;
}) {
  const {
    layers,
    layerSource,
    legacyAliases,
    manuscript,
    bible,
    generation,
    talk,
    pageView,
    documentWork,
  } = useServices();
  const view = useStore(pageView);
  const editor = useEditorRef();
  const state = useStore(layers);
  const resolutions = useStore(layerSource.resolutions);
  const storyState = useStore(bible.state);
  const topics = useStore(talk.topics);
  const subjects = useStore(talk.subjects);
  const documentId = session.documentId;

  // The bible's notes change when the bible does; where they sit (on words
  // that name their record, or after the scene's last line) when the text
  // does.
  const bibleNotes = useMemo(
    () =>
      (storyState.kind === "ready"
        ? bibleScene(storyState.story, documentId)?.notes
        : undefined) ?? NO_BIBLE_NOTES,
    [storyState, documentId],
  );
  const fromSource = layerSource.scene(documentId);
  const fromBible = useEditorSelector(
    (current) =>
      bibleLayers(bibleNotes, textBlocks(current.children), fromSource.marks),
    [bibleNotes, fromSource],
    { equalityFn: sameBibleLayers },
  );
  // The scene's open talk topics: Talk notes on the Notes layer, a
  // passage's beside its words, kept off the places other keys hold.
  const sceneId =
    storyState.kind === "ready"
      ? bibleScene(storyState.story, documentId)?.sceneId
      : undefined;
  const topicNotes = useMemo(
    () =>
      sceneId === undefined
        ? []
        : talkNotes(
            openTopicsOn(topics, subjects, { kind: "scene", scene: sceneId }),
          ),
    [topics, subjects, sceneId],
  );
  const fromTalk = useEditorSelector(
    (current) =>
      talkLayers(topicNotes, textBlocks(current.children), [
        ...fromSource.marks,
        ...fromBible.marks,
      ]),
    [topicNotes, fromSource, fromBible],
    { equalityFn: sameTalkLayers },
  );
  const sceneLayers = useMemo(
    () => mergeLayers(mergeLayers(fromSource, fromBible), fromTalk),
    [fromSource, fromBible, fromTalk],
  );
  const on = layersForScene(
    state.on,
    state.subtextScenes,
    documentId,
    sceneLayers.speakers.length > 0,
  );

  const names = useMemo(
    () =>
      (storyState.kind === "ready"
        ? entryNames(storyState.story, legacyAliases)
        : []
      )
        // A document doesn't mention itself.
        .filter((name) => name.entryId !== documentId),
    [storyState, legacyAliases, documentId],
  );
  const dismissed = useMemo(
    () =>
      new Set(
        [...resolutions]
          .filter(([, resolution]) => resolution === "dismissed")
          .map(([id]) => id),
      ),
    [resolutions],
  );
  const keys = useEditorSelector(
    (current) => assignKeys(current.children, sceneLayers),
    [sceneLayers],
    { equalityFn: sameKeys },
  );

  const redecorate = useRedecorate();
  useLayoutEffect(() => {
    editor.setOptions(LayerPlugin, {
      layers: sceneLayers,
      names,
      keys,
      dismissed,
    });
    redecorate();
  }, [editor, redecorate, sceneLayers, names, keys, dismissed]);

  const idle = useStore(generation.active(documentId)) === null;
  const segmentActions = useCallback(
    (segment: { id: string; status: AiSegmentStatus }) => (
      <SegmentActions documentId={documentId} {...segment} />
    ),
    [documentId],
  );

  const [models, setModels] = useState<ReadonlyMap<string, string>>(new Map());
  // Read again when a generation ends: it may have made a segment.
  useEffect(() => {
    if (!idle) return;
    let current = true;
    void manuscript.segmentModels(documentId).then((result) => {
      if (current && result.isOk()) setModels(result.value);
    });
    return () => {
      current = false;
    };
  }, [manuscript, documentId, idle]);

  const sheetRef = useRef<HTMLDivElement>(null);
  // The beats' room in the text comes and goes with them.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the view is what moves it
  useLayoutEffect(() => {
    proseMoved(sheetRef.current);
  }, [view]);
  /** With its beats, the text also shows the names in it; alone, only text. */
  const marksNames = scene && view === "both";
  /** A name marked in the text opens its article beside it. */
  const openEntry = (event: ReactMouseEvent) => {
    if (!(marksNames || on.has("world")) || !(event.target instanceof Element))
      return;
    const ref = event.target
      .closest("[data-entry]")
      ?.getAttribute("data-entry");
    // Words being selected are not a name being pressed.
    if (ref && window.getSelection()?.isCollapsed !== false)
      documentWork.open(documentId, "reference", ref);
  };
  const layerAttributes = Object.fromEntries(
    [...on].map((layer) => [`data-layer-${layer}`, ""]),
  );
  return (
    <SegmentModelsContext value={models}>
      <SegmentActionsContext value={segmentActions}>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: the names in the text are links only to a pointer; Links and the sidebar open the same articles with the keyboard */}
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: as above */}
        <div
          className="sheet"
          ref={sheetRef}
          {...(scene ? { "data-view": view } : {})}
          {...layerAttributes}
          data-names={marksNames ? "" : undefined}
          onClick={openEntry}
        >
          <div className="sheet-head">{head}</div>
          <AgentMarks documentId={documentId} />
          {tools}
          <Prose readOnly={readOnly} />
          {scene && view !== "text" && (
            <Beats session={session} readOnly={readOnly} view={view} />
          )}
          {scene && !readOnly && (
            <BeatTelling key={documentId} session={session} />
          )}
          {scene && <WhatNext session={session} readOnly={readOnly} />}
          {scene && <Simulate documentId={documentId} readOnly={readOnly} />}
          <InlineGenerate documentId={documentId} readOnly={readOnly} />
          <SelectionToolbar
            session={session}
            readOnly={readOnly}
            beats={scene}
          />
          <Gloss
            sheetRef={sheetRef}
            notes={sceneLayers.notes}
            keys={keys}
            on={on}
            resolutions={resolutions}
            onResolve={layerSource.resolve}
          />
        </div>
      </SegmentActionsContext>
    </SegmentModelsContext>
  );
}

const Prose = memo(function Prose({ readOnly }: { readOnly: boolean }) {
  return (
    <PlateContent
      className="prose"
      aria-label="Document text"
      readOnly={readOnly}
      placeholder="Begin…"
    />
  );
});

interface Layout {
  readonly tops: ReadonlyMap<string, number>;
  readonly height: number;
}

const EMPTY_LAYOUT: Layout = {
  tops: new Map(),
  height: 0,
};

/**
 * Lettered notes beside the words they are about, each on a leader line from
 * its key. Every keyed note is rendered and measured; the visible ones are
 * stacked so none overlaps the one above, and hidden ones wait at their own
 * line so they fade in where they belong.
 */
function Gloss({
  sheetRef,
  notes,
  keys,
  on,
  resolutions,
  onResolve,
}: {
  sheetRef: React.RefObject<HTMLDivElement | null>;
  notes: readonly GlossNote[];
  keys: ReadonlyMap<string, NoteKey>;
  on: ReadonlySet<LayerId>;
  resolutions: ReadonlyMap<string, NoteResolution>;
  onResolve: (noteId: string, resolution: NoteResolution) => void;
}) {
  const glossRef = useRef<HTMLDivElement>(null);
  const noteRefs = useRef(new Map<string, HTMLElement>());
  const [layout, setLayout] = useState<Layout>(EMPTY_LAYOUT);
  const version = useEditorVersion();

  // In the order the keys were given (a … z, aa …), not by their letters,
  // which sort `aa` before `b`.
  const order = new Map([...keys.keys()].map((id, i) => [id, i]));
  const keyed = notes
    .filter(
      (note) => keys.has(note.id) && resolutions.get(note.id) !== "dismissed",
    )
    .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  const visible = new Set(
    keyed.filter((note) => on.has(note.layer)).map((note) => note.id),
  );
  const visibleKey = [...visible].join(" ");
  const keyedKey = keyed.map((note) => note.id).join(" ");

  const measure = useRef(() => {});
  measure.current = () => {
    const gloss = glossRef.current;
    const sheet = sheetRef.current;
    if (!gloss || !sheet) return;
    const base = gloss.getBoundingClientRect().top;
    const anchors = new Map<string, number>();
    const placements = [];
    // Notes about the whole scene follow its last line, so the notes on
    // words keep their places beside them.
    let last = sheet.querySelector(".prose")?.lastElementChild;
    while (last?.checkVisibility?.() === false)
      last = last.previousElementSibling;
    const end = last
      ? Math.round(last.getBoundingClientRect().bottom - base)
      : 0;
    for (const note of keyed) {
      const element = noteRefs.current.get(note.id);
      if (!element) continue;
      let top = end;
      if (note.placement !== "scene") {
        const anchor = sheet.querySelector(
          `[data-anchor="${CSS.escape(note.id)}"]`,
        );
        // In a folded beat its words are out of sight, and so is the note.
        if (!anchor || anchor.checkVisibility?.() === false) continue;
        const rects = anchor.getClientRects();
        const line = rects[rects.length - 1] ?? anchor.getBoundingClientRect();
        top = Math.round(line.top - base);
      }
      anchors.set(note.id, top);
      if (visible.has(note.id)) {
        placements.push({
          id: note.id,
          anchorTop: top,
          height: element.offsetHeight,
        });
      }
    }
    const tops = new Map(anchors);
    for (const [id, top] of stackNotes(placements, NOTE_GAP)) tops.set(id, top);
    let height = 0;
    for (const [id, top] of tops) {
      if (!visible.has(id)) continue;
      height = Math.max(
        height,
        top + (noteRefs.current.get(id)?.offsetHeight ?? 0),
      );
    }
    const next = { tops, height };
    setLayout((previous) => (sameLayout(previous, next) ? previous : next));
  };

  // Layer toggles and note changes (a bible note's text changes with the
  // bible): place before paint, so a note appears where it belongs in the
  // same frame as its marks.
  // biome-ignore lint/correctness/useExhaustiveDependencies: these keys are what changes the layout
  useLayoutEffect(() => measure.current(), [visibleKey, keyedKey, notes]);

  // Edits move words; measure once they've laid out.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the editor version is the trigger
  useEffect(() => {
    const frame = requestAnimationFrame(() => measure.current());
    return () => cancelAnimationFrame(frame);
  }, [version]);

  useProseMoves(glossRef, () => measure.current());

  return (
    <aside
      className="gloss-column"
      aria-label="Notes"
      ref={glossRef}
      style={{ "--gloss-height": `${layout.height}px` } as CSSProperties}
    >
      <svg
        className="leaders"
        aria-hidden="true"
        height={Math.max(layout.height, 1)}
      >
        {keyed.map((note) => {
          const top = layout.tops.get(note.id);
          // A scene note has no words, so no key in the text to lead from.
          if (top === undefined || note.placement === "scene") return null;
          return (
            <line
              key={note.id}
              className="leader"
              data-visible={visible.has(note.id)}
              pathLength={1}
              x1={8}
              x2={34}
              y1={top + 9.5}
              y2={top + 9.5}
            />
          );
        })}
      </svg>
      {keyed.map((note) => {
        const key = keys.get(note.id);
        const isVisible = visible.has(note.id);
        return (
          <Note
            key={note.id}
            note={note}
            letter={key?.letter ?? ""}
            visible={isVisible && layout.tops.has(note.id)}
            top={layout.tops.get(note.id)}
            resolution={resolutions.get(note.id)}
            onResolve={onResolve}
            ref={(element) => {
              if (element) noteRefs.current.set(note.id, element);
              else noteRefs.current.delete(note.id);
            }}
          />
        );
      })}
    </aside>
  );
}

function sameLayout(a: Layout, b: Layout) {
  const same = (
    x: ReadonlyMap<string, number>,
    y: ReadonlyMap<string, number>,
  ) => x.size === y.size && [...x].every(([id, value]) => y.get(id) === value);
  return a.height === b.height && same(a.tops, b.tops);
}

function Note({
  note,
  letter,
  visible,
  top,
  resolution,
  onResolve,
  ref,
}: {
  note: GlossNote;
  letter: string;
  visible: boolean;
  top: number | undefined;
  resolution: NoteResolution | undefined;
  onResolve: (noteId: string, resolution: NoteResolution) => void;
  ref: (element: HTMLElement | null) => void;
}) {
  const confirmed = resolution === "confirmed";
  const { coAuthor } = useServices();
  const act = (action: NoteAction) => {
    if (action.unavailable) return;
    if (action.topic !== undefined) {
      coAuthor.show(action.topic);
      return;
    }
    if (action.resolves === "none") return;
    onResolve(
      note.id,
      action.resolves === "confirm" ? "confirmed" : "dismissed",
    );
  };
  return (
    <article
      ref={ref}
      className="gloss-note"
      data-layer={note.layer}
      data-visible={visible}
      aria-hidden={!visible}
      aria-label={`Note ${letter}: ${note.heading}`}
      style={top === undefined ? undefined : { top }}
    >
      <header className="gloss-head">
        <span className="gloss-key">{letter}</span>
        <span aria-hidden="true"> · </span>
        <span>{note.heading}</span>
        <em className="gloss-authority">
          {confirmed ? "confirmed" : note.authority}
        </em>
      </header>
      <p className="gloss-body">
        {note.body.map((run, i) =>
          run.ref !== undefined ? (
            // A record's name opens it: an article's sheet, else its detail.
            <Link
              // biome-ignore lint/suspicious/noArrayIndexKey: runs are static text
              key={i}
              to="/world"
              search={{ at: run.ref }}
              className={run.strong ? "gloss-strong gloss-ref" : "gloss-ref"}
              tabIndex={visible ? undefined : -1}
            >
              {run.text}
            </Link>
          ) : run.strong ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: runs are static text
            <span key={i} className="gloss-strong">
              {run.text}
            </span>
          ) : (
            run.text
          ),
        )}
      </p>
      {!confirmed && note.actions.length > 0 && (
        <div className="gloss-actions">
          {note.actions.map((action) => (
            <button
              key={action.id}
              type="button"
              tabIndex={visible ? undefined : -1}
              aria-disabled={action.unavailable ? "true" : undefined}
              title={action.unavailable}
              onClick={() => act(action)}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
    </article>
  );
}
