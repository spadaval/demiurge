/**
 * Beats folded to their sentence, with their paragraphs out of sight. The
 * paragraphs stay in the document as they are; CSS hides them. A fold holds
 * only for the text it was made over: whatever changes that text opens it, and
 * so does a caret or a selection that gets in, so nothing is written or cut
 * where the writer can't see it.
 */
import { RangeApi } from "platejs";
import { useEditorSelector } from "platejs/react";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { DocumentSession } from "~/workspace/document-session";
import { createStore, type Store } from "~/workspace/store";
import type { KeyValueStore } from "~/workspace/tabs";
import { textOfBeat } from "./beat-drafting";
import { useServices, useStore } from "./hooks";
import type { PageView } from "./page-view";
import type { PassagesState } from "./passages-controller";

/** The text each folded beat was folded over, as a short stamp. */
type Folded = Readonly<Record<string, string>>;
type ByDocument<T> = Readonly<Record<string, T>>;

export interface BeatFolds {
  /** Folded beside the text, by document. Kept for the world. */
  readonly folded: Store<ByDocument<Folded>>;
  /** Opened among the cards of Beats, by document. Kept until a reload. */
  readonly opened: Store<ByDocument<readonly string[]>>;
  setFolded(documentId: string, folded: Folded): void;
  setOpened(documentId: string, opened: readonly string[]): void;
}

const keyFor = (worldId: string) => `worldcrafter:${worldId}:beat-folds`;

/** What is stored, or nothing where it isn't what this wrote. */
function readFolds(text: string | null): ByDocument<Folded> {
  if (text === null) return {};
  try {
    const stored: unknown = JSON.parse(text);
    if (typeof stored !== "object" || stored === null) return {};
    return Object.fromEntries(
      Object.entries(stored).flatMap(([id, beats]) =>
        typeof beats === "object" &&
        beats !== null &&
        Object.values(beats).every((stamp) => typeof stamp === "string")
          ? [[id, beats as Folded]]
          : [],
      ),
    );
  } catch {
    return {};
  }
}

export function createBeatFolds(
  keyValue: KeyValueStore,
  worldId: string,
): BeatFolds {
  const folded = createStore(readFolds(keyValue.getItem(keyFor(worldId))));
  const opened = createStore<ByDocument<readonly string[]>>({});
  return {
    folded,
    opened,
    setFolded(documentId, beats) {
      const { [documentId]: _, ...others } = folded.get();
      folded.set(
        Object.keys(beats).length === 0
          ? others
          : { ...others, [documentId]: beats },
      );
      try {
        keyValue.setItem(keyFor(worldId), JSON.stringify(folded.get()));
      } catch (cause) {
        // Losing it opens the beats at the next visit, and loses no writing.
        console.warn(`Could not save the folded beats of ${worldId}`, cause);
      }
    },
    setOpened: (documentId, beats) =>
      opened.set({ ...opened.get(), [documentId]: beats }),
  };
}

/** Tells one text from another; equal texts have equal stamps. */
export function stampOf(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i++)
    hash = (Math.imul(hash, 33) ^ text.charCodeAt(i)) >>> 0;
  return `${text.length}.${hash.toString(36)}`;
}

const NONE: Folded = {};
const NO_BEATS: readonly string[] = [];

export interface Folding {
  /** The top-level blocks that are out of sight. */
  readonly hidden: ReadonlySet<string>;
  readonly isFolded: (beatId: string) => boolean;
  /** Folds the beat, or opens it. */
  readonly toggle: (beatId: string) => void;
}

/** Which beats are folded on this page, and what opens them again. */
export function useFolding(
  session: DocumentSession,
  state: PassagesState,
  view: Exclude<PageView, "text">,
): Folding {
  const { beatFolds, pageView } = useServices();
  const { documentId, editor } = session;
  const stored = useStore(beatFolds.folded)[documentId] ?? NONE;
  const opened = useStore(beatFolds.opened)[documentId] ?? NO_BEATS;
  const cards = view === "beats";

  const { folded, hidden, texts } = useMemo(() => {
    const owned = new Set(state.beats.map(({ id }) => id));
    const texts = new Map<string, string>();
    for (const id of owned)
      if (cards || stored[id] !== undefined)
        texts.set(id, stampOf(textOfBeat(state, id)));
    const folded = new Set(
      [...owned].filter((id) =>
        cards
          ? !opened.includes(id)
          : stored[id] !== undefined && stored[id] === texts.get(id),
      ),
    );
    const hidden = new Set(
      state.liveBlocks.flatMap(({ id }) => {
        const owner = state.anchors[id] ?? null;
        return (owner !== null && owned.has(owner) ? folded.has(owner) : cards)
          ? [id]
          : [];
      }),
    );
    return { folded, hidden, texts };
  }, [state, stored, opened, cards]);

  /** The top-level blocks the caret or selection is in. */
  const covered = () => {
    const { selection } = editor;
    if (!selection) return [];
    const [from, to] = RangeApi.edges(selection);
    return editor.children
      .slice(from.path[0], (to.path[0] ?? 0) + 1)
      .map(({ id }) => String(id));
  };
  const open = (beatIds: readonly string[]) => {
    if (cards)
      beatFolds.setOpened(documentId, [...new Set([...opened, ...beatIds])]);
    else
      beatFolds.setFolded(
        documentId,
        Object.fromEntries(
          Object.entries(stored).filter(([id]) => !beatIds.includes(id)),
        ),
      );
  };
  /** A caret about to be hidden is let go: nothing can be typed at it. */
  const letGo = (isHidden: (blockId: string) => boolean) => {
    if (!covered().some(isHidden)) return;
    editor.tf.deselect();
    // Slate leaves the browser's own caret where it was while something else
    // has the focus, and the browser goes on typing there.
    const caret = document.getSelection();
    const at = caret?.focusNode;
    const line = at instanceof Element ? at : at?.parentElement;
    if (line?.closest(".prose")) caret?.removeAllRanges();
  };

  const now = useRef({ hidden, open, covered });
  now.current = { hidden, open, covered };

  // Changing what the page shows hides text as folding does.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the view
  useLayoutEffect(() => {
    letGo((id) => hidden.has(id));
  }, [view, documentId]);

  // Text that changed out of sight is shown. A fold stamped with other text is
  // open already, and would close again if Undo brought that text back.
  const seen = useRef<ReadonlyMap<string, string>>(new Map());
  const seenIn = useRef(cards);
  useEffect(() => {
    if (state.status !== "ready") return;
    const before = seenIn.current === cards ? seen.current : new Map();
    seen.current = texts;
    seenIn.current = cards;
    const changed = [...texts].flatMap(([id, stamp]) =>
      (
        cards
          ? folded.has(id) && (before.get(id) ?? stamp) !== stamp
          : stored[id] !== stamp
      )
        ? [id]
        : [],
    );
    if (changed.length > 0) now.current.open(changed);
  }, [state.status, texts, folded, stored, cards]);

  // The caret, or a selection, that gets into hidden text opens it. An arrow
  // steps over it instead, as ↑ and ↓ do by themselves.
  const reveal = useRef(() => {});
  const arrow = useRef<"back" | "on" | null>(null);
  const pressing = useRef(false);
  reveal.current = () => {
    const blocks = covered().filter((id) => hidden.has(id));
    if (blocks.length === 0 || pressing.current) return;
    if (
      arrow.current &&
      editor.selection &&
      RangeApi.isCollapsed(editor.selection)
    ) {
      const at = editor.selection.focus.path[0] ?? 0;
      const step = arrow.current === "on" ? 1 : -1;
      const shown = (from: number, by: number) => {
        let i = from;
        while (hidden.has(String(editor.children[i]?.id))) i += by;
        return editor.children[i] ? i : -1;
      };
      const next = shown(at, step);
      // With nothing beyond it the caret goes back to where it was.
      const to = next === -1 ? shown(at, -step) : next;
      const edge =
        to > at ? editor.api.start([to]) : editor.api.end([Math.max(to, 0)]);
      if (to !== -1 && edge) {
        editor.tf.select(edge);
        return;
      }
    }
    const owners = blocks.map((id) => state.anchors[id] ?? null);
    const beats = owners.filter((id) => id !== null && folded.has(id));
    // Text of no beat has no card to open: the page shows all of it.
    if (owners.includes(null)) pageView.show("both");
    if (beats.length > 0) open(beats as string[]);
    const [first] = blocks;
    requestAnimationFrame(() =>
      document
        .querySelector(`.prose > [data-block-id="${CSS.escape(first ?? "")}"]`)
        ?.scrollIntoView?.({ block: "nearest" }),
    );
  };
  const selected = useEditorSelector(
    ({ selection }) =>
      selection
        ? `${selection.anchor.path[0]} ${selection.focus.path[0]}`
        : null,
    [],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: the selection's move is the trigger
  useLayoutEffect(() => reveal.current(), [selected]);

  useEffect(() => {
    const down = () => {
      pressing.current = true;
      arrow.current = null;
    };
    const up = () => {
      pressing.current = false;
      reveal.current();
    };
    const key = (event: KeyboardEvent) => {
      const { key } = event;
      arrow.current =
        event.shiftKey || (key !== "ArrowLeft" && key !== "ArrowRight")
          ? null
          : key === "ArrowRight"
            ? "on"
            : "back";
      // The browser's own Find sees only what is shown.
      if (
        key.toLowerCase() === "f" &&
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !cards
      )
        now.current.open(Object.keys(beatFolds.folded.get()[documentId] ?? {}));
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", up, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", up, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [beatFolds, cards, documentId]);

  return {
    hidden,
    isFolded: (id) => folded.has(id),
    toggle: (id) => {
      if (folded.has(id)) return open([id]);
      letGo((block) => state.anchors[block] === id);
      if (cards)
        beatFolds.setOpened(
          documentId,
          opened.filter((other) => other !== id),
        );
      else
        beatFolds.setFolded(documentId, {
          // Without those of beats removed since.
          ...Object.fromEntries(
            Object.entries(stored).filter(([beat]) => texts.has(beat)),
          ),
          [id]: stampOf(textOfBeat(state, id)),
        });
    },
  };
}
