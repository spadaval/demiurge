/**
 * A scene's beats, each a header above the text it is about. A beat says what
 * happens; its text is a draft of that. The model can write the draft, a note
 * asks it for another, and every earlier one stays a step away.
 *
 * The headers are not among the editable paragraphs. They are drawn over room
 * those paragraphs keep below them, so the caret, a selection, Backspace, a
 * copy and a phone's keyboard meet nothing but text, and a page that shows the
 * text alone has no trace of them. A folded beat's paragraphs are hidden by
 * CSS and stay in the document (`beat-folding.ts`).
 */

import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  GripVertical,
  History,
  Trash2,
  X,
} from "lucide-react";
import { ElementApi } from "platejs";
import { useEditorSelector } from "platejs/react";
import {
  type KeyboardEvent,
  type FocusEvent as ReactFocusEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { lastBeatsStep } from "~/editor/passage-plugin";
import { sceneOfDocument } from "~/story/scenes";
import type { DocumentSession } from "~/workspace/document-session";
import {
  canMatch,
  draftBeat,
  draftingSlot,
  draftsOf,
  draftUnwritten,
  forgetDraft,
  matchText,
  placeDraft,
  placeOfBeat,
  planOf,
  seeText,
  setPlan,
  unwrittenBeats,
  wronglyMarked,
} from "./beat-drafting";
import { useFolding } from "./beat-folding";
import { BeatLinks } from "./beat-links";
import {
  dropSuggestions,
  keepSuggestions,
  type SuggestedBeat,
  suggestBeats,
  suggestionsSlot,
} from "./beat-suggestions";
import { settleTold, tellingSlot } from "./beat-telling";
import { beatChanged, beatDraft, beatPatch, beatSlot } from "./beat-work";
import { useStoryNow } from "./co-author-parts";
import { useServices, useStore } from "./hooks";
import { MenuButton, type MenuItem, menuItems, SEPARATOR } from "./menu";
import { OnPageFrame } from "./page-frame";
import {
  type BeatLinks as BeatLinksChange,
  beatAnchoredBlocks,
  getPassagesController,
  type PassagesState,
} from "./passages-controller";
import {
  type Beat,
  describePassageError,
  topBlockText,
} from "./passages-model";
import { proseMoved, useProseMoves } from "./prose-moves";
import { beatBrief, hasText, updateWriting } from "./writing-work";
import "./beats.css";

/** Between a paragraph and what follows it (document.css). */
const PARAGRAPH_GAP = 20;
/** Added to it above a header, so that a header is nearer to its own text. */
const ABOVE = 12;
/** From a header to its text, with room for a speaker's cue between them. */
const BELOW = 22;
/** From a header with no text in sight to the next. */
const BETWEEN = 8;

type Item =
  | { readonly kind: "beat"; readonly id: string; readonly beat: Beat }
  | { readonly kind: "new"; readonly id: string }
  | {
      readonly kind: "suggested";
      readonly id: string;
      readonly suggestion: SuggestedBeat;
    };

interface Placed {
  readonly tops: ReadonlyMap<string, number>;
  /** Room kept after a top-level block, or at the top for "". */
  readonly room: ReadonlyMap<string, number>;
}
/** How near the page's edge a drag scrolls it. */
const EDGE = 56;
/** Fields whose own Ctrl+Z is left to the browser. */
const OWN_UNDO = ".beat-note, .beat-picker";
/** What has words of its own to take back. */
const TYPED_IN =
  "input:not([type=radio], [type=checkbox]), textarea, select, [contenteditable=true], .beat-picker";
/** The step a key asks for, if it asks for one. */
const stepOf = ({
  key,
  altKey,
  ctrlKey,
  metaKey,
  shiftKey,
}: Pick<
  globalThis.KeyboardEvent,
  "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey"
>): "undo" | "redo" | null => {
  if (altKey || !(ctrlKey || metaKey)) return null;
  const pressed = key.toLowerCase();
  if (pressed === "y") return "redo";
  return pressed === "z" ? (shiftKey ? "redo" : "undo") : null;
};
/** Where the page ends, among the beats' places. */
const END = "end";
/** What was just done, and how the writer takes it back. */
interface Done {
  readonly said: string;
  readonly undo: () => void;
  /** It goes by itself, as a move's does: Ctrl+Z takes that back as well. */
  readonly brief?: true;
}
const NOWHERE: Placed = { tops: new Map(), room: new Map() };

const sameNumbers = (
  a: ReadonlyMap<string, number>,
  b: ReadonlyMap<string, number>,
) => a.size === b.size && [...a].every(([id, value]) => b.get(id) === value);

export function Beats({
  session,
  readOnly,
  view,
}: {
  session: DocumentSession;
  readOnly: boolean;
  /** Above their text, or as cards with the text folded away. */
  view: "both" | "beats";
}) {
  const { bible, documentWork, generation, pageView } = useServices();
  const { documentId, editor } = session;
  const controller = getPassagesController(session);
  const state = useStore(controller.state);
  const slot = beatSlot(documentWork, documentId);
  const { adding, editing, note } = useStore(slot.state);
  const drafting = draftingSlot(documentWork, documentId);
  const work = useStore(drafting.state);
  const { told: tellings } = useStore(
    tellingSlot(documentWork, documentId).state,
  );
  const suggesting = suggestionsSlot(documentWork, documentId);
  const suggested = useStore(suggesting.state);
  const running = useStore(generation.active(documentId));
  const [focused, setFocused] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [undo, setUndo] = useState<Done | null>(null);
  const story = useStoryNow();
  const scene = story && sceneOfDocument(story, documentId);
  const folding = useFolding(session, state, view);
  const { hidden } = folding;
  const root = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState(NOWHERE);

  const caretBlock = useEditorSelector((current) => {
    const top = current.children[current.selection?.focus.path[0] ?? -1];
    return typeof top?.id === "string" ? top.id : null;
  }, []);
  const caretBeat =
    caretBlock === null ? null : (state.anchors[caretBlock] ?? null);
  // A header opens only when pressed: opened by the caret, it would push the
  // line just pressed away from the pointer.
  const active = focused;

  // One whose save was refused is among the beats already, and still being
  // written: what was typed and why it isn't saved stay with it.
  const items: Item[] = state.beats.map((beat) =>
    beat.id === adding?.draft.id
      ? { kind: "new", id: beat.id }
      : { kind: "beat", id: beat.id, beat },
  );
  if (adding && !state.beats.some((b) => b.id === adding.draft.id)) {
    const at = state.beats.findIndex((b) => b.id === adding.before);
    items.splice(at === -1 ? items.length : at, 0, {
      kind: "new",
      id: adding.draft.id,
    });
  }

  if (suggested.beats.length > 0)
    items.push(
      ...suggested.beats.map((suggestion, i) => ({
        kind: "suggested" as const,
        id: `suggested-${i}`,
        suggestion,
      })),
    );

  /** The text an item is about, as live block IDs. */
  const textOf = (item: Item): readonly string[] => {
    if (item.kind === "new") return adding?.blocks ?? [];
    if (item.kind === "suggested")
      return item.suggestion.blocks.filter((id) =>
        state.liveBlocks.some((block) => block.id === id),
      );
    const blocks = beatAnchoredBlocks(state, item.id);
    return hasText(blocks) ? blocks.map((b) => b.id) : [];
  };
  /** The empty line a beat without text has, where its text will go. */
  const lineOf = (item: Item): string | null => {
    if (item.kind !== "beat" || textOf(item).length > 0) return null;
    const own = beatAnchoredBlocks(state, item.id).find(
      ({ id }) => !hidden.has(id),
    );
    if (own) return own.id;
    // A page's only line is the first beat's, until one has it.
    const [only, more] = state.liveBlocks;
    return only &&
      !more &&
      !hidden.has(only.id) &&
      (state.anchors[only.id] ?? null) === null &&
      !hasText([only]) &&
      items.find(({ kind }) => kind === "beat") === item
      ? only.id
      : null;
  };
  /** The block an item without text follows, as its draft will. */
  const follows = (item: Item): string | null => {
    if (item.kind === "beat") return placeOfBeat(state, item.id);
    const next = state.beats.findIndex((b) => b.id === adding?.before);
    const later = new Set(
      next === -1 ? [] : state.beats.slice(next).map((b) => b.id),
    );
    const at = state.liveBlocks.findIndex((block) =>
      later.has(state.anchors[block.id] ?? ""),
    );
    return at === -1
      ? (state.liveBlocks.at(-1)?.id ?? null)
      : (state.liveBlocks[at - 1]?.id ?? null);
  };

  useEffect(() => {
    if (readOnly || state.status !== "ready") return;
    for (const beat of wronglyMarked(work, state))
      void controller.updateBeat(
        beat.id,
        { outdated: !beat.outdated },
        { by: "app" },
      );
  }, [work, state, controller, readOnly]);

  const measure = useRef(() => {});
  measure.current = () => {
    const box = root.current;
    if (!box) return;
    const base = box.getBoundingClientRect().top;
    const { children } = editor;
    const indexes = new Map(children.map(({ id }, i) => [String(id), i]));
    const tops = new Map<string, number>();
    const room = new Map<string, number>();
    /** The paragraphs a header already follows. */
    const followed = new Set<string>();
    const elementOf = (index: number) => {
      const node = children[index];
      try {
        return (node && editor.api.toDOMNode(node)) ?? null;
      } catch {
        // Put in from outside the editor and not drawn yet.
        return null;
      }
    };
    const single =
      children.length === 1
        ? items.findIndex((item) => lineOf(item) !== null)
        : -1;
    for (const [i, item] of items.entries()) {
      const card = box.querySelector<HTMLElement>(
        `[data-beat="${CSS.escape(item.id)}"]`,
      );
      if (!card) continue;
      const slotted = box.querySelector<HTMLElement>(
        `[data-ghost="${CSS.escape(item.id)}"]`,
      );
      const line = lineOf(item);
      const first = textOf(item)[0] ?? line ?? undefined;
      // The paragraph in sight that it comes after: -1 before them all.
      const after = first === undefined ? follows(item) : null;
      let by =
        first !== undefined
          ? (indexes.get(first) ?? 0) - 1
          : i < single
            ? -1
            : after === null
              ? -1
              : (indexes.get(after) ?? -1);
      while (hidden.has(String(children[by]?.id))) by--;
      const node = children[by];
      const previous = elementOf(by);
      // It is measured again once it is, and until then there is no place.
      if (node && !previous) return;
      const key = previous ? String(node?.id) : "";
      const taken = room.get(key) ?? 0;
      const above = previous && !followed.has(key) ? ABOVE : 0;
      followed.add(key);
      const top =
        (previous
          ? Math.round(previous.getBoundingClientRect().bottom - base) +
            PARAGRAPH_GAP
          : 0) +
        taken +
        above;
      const { offsetHeight } = card;
      const shown = first !== undefined && !hidden.has(first);
      const slot = slotted?.offsetHeight ?? 0;
      room.set(
        key,
        taken +
          above +
          offsetHeight +
          (line === null ? slot : 0) +
          (shown
            ? BELOW
            : slotted || (first !== undefined && view === "both")
              ? PARAGRAPH_GAP
              : BETWEEN),
      );
      tops.set(item.id, top);
      if (!slotted) continue;
      // The prompt lies on the beat's own empty line, and the caret blinks
      // in it. A draft that arrives there can be taller than the line.
      tops.set(
        `ghost:${item.id}`,
        top + offsetHeight + (line === null ? 0 : BELOW),
      );
      const own = line === null ? undefined : indexes.get(line);
      const more = slot - (elementOf(own ?? -1)?.offsetHeight ?? slot);
      if (line !== null && more > 0) room.set(line, more);
    }
    const prose = box.parentElement?.querySelector(".prose");
    if (prose)
      tops.set(END, Math.round(prose.getBoundingClientRect().bottom - base));
    setPlaced((before) =>
      sameNumbers(before.tops, tops) && sameNumbers(before.room, room)
        ? before
        : { tops, room },
    );
  };
  // Before paint: a beat is never seen anywhere but in its place.
  useLayoutEffect(() => measure.current());
  useProseMoves(root, () => measure.current());

  const run = async (
    command: () => ReturnType<typeof controller.deleteBeat>,
  ) => {
    setProblem(null);
    const result = await command();
    if (result.isErr()) setProblem(describePassageError(result.error));
    return result.isOk();
  };
  const focusBeat = (id: string, control = ".beat-name") =>
    requestAnimationFrame(() =>
      root.current
        ?.querySelector<HTMLElement>(
          `[data-beat="${CSS.escape(id)}"] ${control}`,
        )
        ?.focus(),
    );

  /**
   * Saves the open change, or puts back the name of one left empty. The
   * beat's text is then changed to match, unless `match` is false.
   */
  const saveEdit = async (match = true): Promise<boolean> => {
    const now = slot.state.get().editing;
    if (!now) return true;
    const beat = controller.state.get().beats.find((b) => b.id === now.id);
    const draft =
      beat && now.draft.name.trim() === ""
        ? { ...now.draft, name: beat.name }
        : now.draft;
    if (!beat || !beatChanged({ from: now.from, draft })) {
      slot.state.set({ ...slot.state.get(), editing: null });
      return true;
    }
    const patch = beatPatch({ from: now.from, draft });
    const written = hasText(beatAnchoredBlocks(controller.state.get(), now.id));
    // What the text was written for, whatever was tried since.
    if (written)
      setPlan(
        drafting,
        controller.state.get(),
        now.id,
        planOf(drafting.state.get(), controller.state.get(), beat) ?? null,
      );
    const saved = await controller.updateBeat(now.id, {
      ...patch,
      ...(written ? { outdated: true } : {}),
    });
    const then = slot.state.get().editing;
    if (then?.id !== now.id) return saved.isOk();
    if (saved.isErr()) {
      slot.state.set({
        ...slot.state.get(),
        editing: { ...then, problem: describePassageError(saved.error) },
      });
      return false;
    }
    // Words typed while it was saving are a change of their own.
    const from = beatDraft(saved.value);
    if (
      written &&
      match &&
      generation.profile.get() &&
      canMatch(controller.state.get(), now.id)
    )
      void matchText(drafting, generation, session, now.id, false);
    slot.state.set({
      ...slot.state.get(),
      editing: then.draft === now.draft ? null : { ...then, from },
    });
    return true;
  };
  /** Makes the new beat, or drops one with nothing in it. */
  const saveNew = async (): Promise<string | null> => {
    const now = slot.state.get().adding;
    if (!now) return null;
    const drop = () => {
      if (slot.state.get().adding?.draft.id === now.draft.id)
        slot.state.set({ ...slot.state.get(), adding: null });
    };
    if (now.draft.name.trim() === "") {
      drop();
      return null;
    }
    const at = controller.state
      .get()
      .beats.findIndex((b) => b.id === now.before);
    const made = await controller.createBeat(
      now.draft,
      now.blocks,
      at === -1 ? undefined : at,
    );
    if (made.isErr()) {
      const then = slot.state.get().adding;
      if (then?.draft.id === now.draft.id)
        slot.state.set({
          ...slot.state.get(),
          adding: { ...then, problem: describePassageError(made.error) },
        });
      return null;
    }
    const typed = slot.state.get().adding?.draft;
    drop();
    // Words typed while it was saving are a change to the beat it now is.
    if (typed?.id === now.draft.id && typed.name !== now.draft.name)
      slot.state.set({
        ...slot.state.get(),
        editing: { id: typed.id, from: beatDraft(made.value), draft: typed },
      });
    return made.value.id;
  };
  const add = (before: string | null, blocks: readonly string[] = []) => {
    if (slot.state.get().adding) return;
    const draft = beatDraft();
    slot.state.set({
      ...slot.state.get(),
      adding: { draft, before, blocks },
    });
    setUndo(null);
    if (pageView.get() === "text") pageView.show("both");
    focusBeat(draft.id);
  };
  const addAfter = (id: string) => {
    const at = state.beats.findIndex((b) => b.id === id);
    add(state.beats[at + 1]?.id ?? null);
  };
  /** A notice's Undo for the step just made: the one Ctrl+Z takes back, or
   * `otherwise` once more was written. */
  const orUndo = (
    otherwise: () => ReturnType<typeof controller.deleteBeat>,
  ) => {
    const step = lastBeatsStep(editor);
    return () =>
      step !== null && editor.history.undos.at(-1) === step
        ? editor.tf.undo()
        : void run(otherwise);
  };
  /** Says what a beat's text was written for, and with Undo what it was. */
  const planning = (beat: Beat, plan: string | null) => {
    const was =
      planOf(drafting.state.get(), controller.state.get(), beat) ?? null;
    return (direction: "undo" | "redo") =>
      setPlan(
        drafting,
        controller.state.get(),
        beat.id,
        direction === "undo" ? was : plan,
      );
  };
  const remove = async (beat: Beat) => {
    const index = state.beats.findIndex((b) => b.id === beat.id);
    const blocks = beatAnchoredBlocks(state, beat.id).map((b) => b.id);
    if (slot.state.get().editing?.id === beat.id)
      slot.state.set({ ...slot.state.get(), editing: null });
    if (await run(() => controller.deleteBeat(beat.id))) {
      setUndo({
        said: `Removed “${beat.name}”.`,
        undo: orUndo(() => controller.restoreBeat(beat, index, blocks)),
      });
      const near = state.beats[index - 1] ?? state.beats[index + 1];
      if (near && root.current?.contains(document.activeElement))
        focusBeat(near.id);
    }
  };
  /**
   * Puts the beat at a place among the others, with its text. `from` is the
   * control it was done with, which keeps focus.
   */
  const moveTo = async (beat: Beat, index: number, from = ".beat-name") => {
    if (!(await saveEdit(false))) return;
    const before = controller.state.get().beats.map(({ id }) => id);
    const order = before.filter((id) => id !== beat.id);
    order.splice(index, 0, beat.id);
    if (order.join() === before.join()) return;
    const written = hasText(
      beatAnchoredBlocks(controller.state.get(), beat.id),
    );
    const also = written ? planning(beat, null) : undefined;
    also?.("redo");
    if (
      !(await run(() =>
        controller.reorderBeats(
          order,
          written && also ? { stale: beat.id, also } : {},
        ),
      ))
    )
      return;
    setUndo({
      said: `Moved “${beat.name}”`,
      brief: true,
      undo: orUndo(() => controller.reorderBeats(before)),
    });
    focusBeat(beat.id, from);
  };
  const move = (beat: Beat, by: "up" | "down", from?: string) => {
    const { beats } = controller.state.get();
    const at = beats.findIndex(({ id }) => id === beat.id);
    const to = by === "up" ? at - 1 : at + 1;
    return to < 0 || to >= beats.length
      ? Promise.resolve()
      : moveTo(beat, to, from);
  };
  /** Links or unlinks a record. */
  const editLinks = async (
    beatId: string,
    links: BeatLinksChange,
    label: string,
    undo?: BeatLinksChange,
  ) => {
    setProblem(null);
    const saved = await controller.linkBeat(beatId, links, label);
    if (saved.isErr()) {
      setProblem(`The link wasn’t saved. ${describePassageError(saved.error)}`);
      return false;
    }
    setUndo(
      undo
        ? {
            said: "Unlinked.",
            undo: orUndo(() => controller.linkBeat(beatId, undo, label)),
            brief: true,
          }
        : null,
    );
    return true;
  };
  const draft = async (beatId: string, asked = "") => {
    if (!(await saveEdit(false))) return;
    setUndo(null);
    const { note: kept } = slot.state.get();
    if (
      (await draftBeat(drafting, generation, session, beatId, asked)) &&
      kept !== null &&
      slot.state.get().note === kept
    )
      slot.state.set({ ...slot.state.get(), note: null });
  };
  /** The caret in an unwritten beat's own empty paragraph. */
  const typeIn = async (beat: Beat) => {
    const line = lineOf(
      items.find(({ id }) => id === beat.id) ?? {
        kind: "beat",
        id: beat.id,
        beat,
      },
    );
    const after = line ?? placeOfBeat(controller.state.get(), beat.id);
    const at = editor.children.findIndex((block) => block.id === after);
    const blank = line !== null && at !== -1;
    const index = blank ? at : at + 1;
    if (!blank)
      editor.tf.insertNodes(
        { type: "p", children: [{ text: "" }] },
        { at: [index] },
      );
    const block = editor.children[index];
    if (!ElementApi.isElement(block) || typeof block.id !== "string") return;
    const { id } = block;
    editor.tf.focus({ at: editor.api.start([index]) ?? [index, 0] });
    await run(() => controller.anchorBlocks([id], beat.id));
    // The room for it is made only now, and can push it out of sight.
    requestAnimationFrame(() =>
      root.current
        ?.closest(".sheet")
        ?.querySelector(`.prose > [data-block-id="${CSS.escape(id)}"]`)
        ?.scrollIntoView?.({ block: "nearest" }),
    );
  };

  const busy = work.pending !== null || running !== null;
  const beatMenu = (beat: Beat): MenuItem[] => {
    const index = state.beats.findIndex((b) => b.id === beat.id);
    const blocks = beatAnchoredBlocks(state, beat.id);
    const segment = blocks.find((block) => block.type === "ai_segment");
    return menuItems(
      segment !== undefined && {
        label: "Accept the AI text",
        icon: Check,
        disabled: busy,
        run: () => void generation.accept(documentId, segment.id),
      },
      segment !== undefined && {
        label: "What was sent",
        icon: FileText,
        run: () => void generation.showSegmentRequest(documentId, segment.id),
      },
      segment !== undefined && SEPARATOR,
      {
        label: "Move up",
        icon: ArrowUp,
        shortcut: "Alt ↑",
        disabled: index <= 0,
        run: () => void move(beat, "up"),
      },
      {
        label: "Move down",
        icon: ArrowDown,
        shortcut: "Alt ↓",
        disabled: index === state.beats.length - 1,
        run: () => void move(beat, "down"),
      },
      SEPARATOR,
      scene != null && {
        label: beat.flashback ? "Not a flashback" : "Mark as a flashback",
        icon: History,
        run: () =>
          void editLinks(beat.id, { flashback: !beat.flashback }, "setBeat"),
      },
      {
        label: blocks.length > 0 ? "Remove the beat, keep its text" : "Remove",
        icon: Trash2,
        danger: true,
        run: () => void remove(beat),
      },
    );
  };

  const keys =
    (item: Item) => async (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (readOnly || event.nativeEvent.isComposing) return;
      const { key } = event;
      if (key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        const id = item.kind === "new" ? await saveNew() : item.id;
        if (id === null) return;
        // Text that is there is changed to match, and never drafted over.
        if (hasText(beatAnchoredBlocks(controller.state.get(), id)))
          await saveEdit();
        else if (!busy) await draft(id);
      } else if (key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        if (item.kind === "beat") {
          if (await saveEdit()) addAfter(item.id);
          return;
        }
        const { before = null } = slot.state.get().adding ?? {};
        if ((await saveNew()) !== null) add(before);
      } else if (key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        const now = slot.state.get();
        slot.state.set(
          item.kind === "new"
            ? { ...now, adding: null }
            : { ...now, editing: null },
        );
        event.currentTarget.blur();
      } else if (
        event.altKey &&
        (key === "ArrowUp" || key === "ArrowDown") &&
        item.kind === "beat"
      ) {
        event.preventDefault();
        await move(item.beat, key === "ArrowUp" ? "up" : "down");
      } else if (key === "Backspace" && event.currentTarget.value === "") {
        event.preventDefault();
        if (item.kind === "beat") return remove(item.beat);
        const { before = null } = slot.state.get().adding ?? {};
        slot.state.set({ ...slot.state.get(), adding: null });
        const at = state.beats.findIndex((b) => b.id === before);
        const near = state.beats.at(at === -1 ? -1 : Math.max(at - 1, 0));
        if (near) focusBeat(near.id);
      }
    };

  const stepBack = (redo: boolean) => {
    if (redo) editor.tf.redo();
    else editor.tf.undo();
    setUndo(null);
  };
  /**
   * Ctrl+Z in a header with nothing unsaved in it takes back the last change
   * to the scene, which after a move from there is the move.
   */
  const undoKeys = (item: Item) => (event: KeyboardEvent<HTMLElement>) => {
    const { target } = event;
    const step = stepOf(event);
    if (
      readOnly ||
      step === null ||
      item.kind === "suggested" ||
      slot.state.get().editing?.id === item.id ||
      (target instanceof HTMLElement && target.closest(OWN_UNDO))
    )
      return;
    if (item.kind === "new") {
      const { adding: now } = slot.state.get();
      if (!now || now.draft.name !== "" || now.draft.holdsBack !== "") return;
      // The line Enter opened after the last one goes with it.
      slot.state.set({ ...slot.state.get(), adding: null });
    }
    event.preventDefault();
    const from =
      target instanceof HTMLElement && target.matches(".beat-grip")
        ? ".beat-grip"
        : ".beat-name";
    stepBack(step === "redo");
    if (item.kind === "beat") focusBeat(item.id, from);
  };
  // After a beat is removed or added, focus can be on nothing at all.
  const pageKeys = useRef((_: globalThis.KeyboardEvent) => {});
  pageKeys.current = (event) => {
    const step = stepOf(event);
    const { target } = event;
    if (
      readOnly ||
      step === null ||
      event.defaultPrevented ||
      !(target instanceof Element) ||
      target.closest(TYPED_IN) ||
      (target !== document.body &&
        !root.current?.closest(".page-frame")?.contains(target)) ||
      document.querySelector("[aria-modal=true], dialog[open]")
    )
      return;
    event.preventDefault();
    stepBack(step === "redo");
  };
  useEffect(() => {
    const press = (event: globalThis.KeyboardEvent) => pageKeys.current(event);
    document.addEventListener("keydown", press);
    return () => document.removeEventListener("keydown", press);
  }, []);

  /** A drag of a beat: which one, and the place it would go to. */
  const [drag, setDrag] = useState<{
    readonly id: string;
    readonly to: number;
    readonly top: number;
  } | null>(null);
  const dragging = useRef<(() => void) | null>(null);
  /** Finds the place under the pointer again. */
  const placing = useRef<(() => void) | null>(null);
  useEffect(() => () => dragging.current?.(), []);
  const startDrag =
    (beat: Beat) => (event: ReactPointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0 || !event.isPrimary || dragging.current) return;
      // No words are selected under it, and focus stays where it is.
      event.preventDefault();
      const grip = event.currentTarget;
      const page = grip.closest<HTMLElement>(".page");
      const { pointerId, clientY: from } = event;
      let y = from;
      let moved = false;
      let to: number | null = null;
      let frame = 0;
      const place = () => {
        const box = root.current;
        if (!box) return;
        const base = box.getBoundingClientRect().top;
        const cards = controller.state.get().beats.flatMap(({ id }) => {
          const found = box.querySelector(`[data-beat="${CSS.escape(id)}"]`);
          return found ? [{ id, at: found.getBoundingClientRect() }] : [];
        });
        const end = box
          .closest(".sheet")
          ?.querySelector(".prose")
          ?.getBoundingClientRect().bottom;
        // Before each header, and after the last beat's text.
        const places = [
          ...cards.map(({ at }) => at.top - 8),
          Math.max(cards.at(-1)?.at.bottom ?? 0, (end ?? 0) - 10),
        ];
        let near = 0;
        places.forEach((at, i) => {
          if (Math.abs(at - y) < Math.abs((places[near] ?? 0) - y)) near = i;
        });
        const own = cards.findIndex(({ id }) => id === beat.id);
        to = near > own ? near - 1 : near;
        setDrag({
          id: beat.id,
          to,
          top: Math.round((places[near] ?? 0) - base),
        });
      };
      /** Near the page's edge it scrolls, for as long as the pointer stays. */
      const scroll = () => {
        frame = requestAnimationFrame(scroll);
        if (!page || !moved) return;
        const { top, bottom } = page.getBoundingClientRect();
        const by =
          y < top + EDGE
            ? y - top - EDGE
            : y > bottom - EDGE
              ? y - bottom + EDGE
              : 0;
        if (by === 0) return;
        page.scrollTop += Math.max(-1, Math.min(1, by / EDGE)) * 16;
        place();
      };
      const over = (event: PointerEvent) => {
        if (event.pointerId !== pointerId) return;
        y = event.clientY;
        if (!moved && Math.abs(y - from) < 4) return;
        moved = true;
        placing.current = place;
        place();
      };
      const stop = () => {
        cancelAnimationFrame(frame);
        grip.removeEventListener("pointermove", over);
        grip.removeEventListener("pointerup", drop);
        grip.removeEventListener("pointercancel", stop);
        document.removeEventListener("keydown", giveUp, true);
        dragging.current = null;
        placing.current = null;
        setDrag(null);
      };
      const drop = (event: PointerEvent) => {
        if (event.pointerId !== pointerId) return;
        stop();
        if (moved && to !== null) void moveTo(beat, to, ".beat-grip");
      };
      const giveUp = (event: globalThis.KeyboardEvent) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        stop();
      };
      grip.setPointerCapture?.(pointerId);
      grip.addEventListener("pointermove", over);
      grip.addEventListener("pointerup", drop);
      grip.addEventListener("pointercancel", stop);
      document.addEventListener("keydown", giveUp, true);
      dragging.current = stop;
      frame = requestAnimationFrame(scroll);
    };

  /**
   * Leaving a header closes it and going to one opens it, which moves what is
   * under it. A press waits to end first, or it would end on something else
   * and be no click. The page then scrolls by as much, so that what was
   * pressed is still under the pointer.
   */
  const pressed = useRef<{ line: Element | null; down: boolean } | null>(null);
  useEffect(() => {
    const down = (event: PointerEvent) => {
      const { target } = event;
      const line =
        target instanceof Element && !target.closest(".beat-lead")
          ? target.closest(
              ".prose > *, .beats :is(button, a, select, textarea)",
            )
          : null;
      pressed.current = { line, down: true };
    };
    const up = () => {
      const press = pressed.current;
      if (press) press.down = false;
      // A finger's press moves focus only after it is lifted.
      setTimeout(() => {
        if (pressed.current === press) pressed.current = null;
      }, 300);
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", up, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", up, true);
    };
  }, []);
  const afterPress = (change: () => void) => {
    const press = pressed.current;
    if (!press?.line) return change();
    const { line } = press;
    const ended = () =>
      setTimeout(() => {
        const before = line.getBoundingClientRect().top;
        flushSync(change);
        const page = line.closest(".page");
        if (page && line.isConnected)
          page.scrollTop += line.getBoundingClientRect().top - before;
      });
    if (press.down)
      document.addEventListener("pointerup", ended, { once: true });
    else ended();
  };
  const leave = (item: Item) => (event: ReactFocusEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget)) return;
    afterPress(() => {
      setFocused((now) => (now === item.id ? null : now));
      // Another window, not another place on the page.
      if (!document.hasFocus()) return;
      void (item.kind === "new" ? saveNew() : saveEdit());
    });
  };

  /** The notice stays while the pointer or focus is on it. */
  const [noticed, setNoticed] = useState(false);
  useEffect(() => {
    if (!undo?.brief || noticed) return;
    const over = setTimeout(
      () => setUndo((now) => (now === undo ? null : now)),
      8000,
    );
    return () => clearTimeout(over);
  }, [undo, noticed]);

  const card = (item: Item): ReactNode => {
    if (item.kind === "suggested")
      return (
        <p
          className="beat beat-suggested"
          data-beat={item.id}
          style={{ top: placed.tops.get(item.id) ?? 0 }}
        >
          {item.suggestion.name}
        </p>
      );
    const isNew = item.kind === "new";
    const open = isNew ? adding : editing?.id === item.id ? editing : null;
    const saved = item.kind === "new" ? null : item.beat;
    const values = open?.draft ?? beatDraft(saved ?? undefined);
    const change = (patch: Partial<typeof values>) => {
      const now = slot.state.get();
      if (isNew) {
        if (now.adding)
          slot.state.set({
            ...now,
            adding: { ...now.adding, draft: { ...now.adding.draft, ...patch } },
          });
        return;
      }
      const from = beatDraft(saved ?? undefined);
      const current = now.editing?.id === item.id ? now.editing : null;
      slot.state.set({
        ...now,
        editing: {
          id: item.id,
          from: current?.from ?? from,
          draft: { ...(current?.draft ?? from), ...patch },
        },
      });
    };
    const written = textOf(item).length > 0;
    const asked = note?.beatId === item.id ? note.text : "";
    const again = (text: string) => {
      if (text.trim() !== "" && !busy) void draft(item.id, text);
    };
    const branch = saved ? draftsOf(state, item.id) : undefined;
    const version = branch
      ? branch.versions.findIndex((v) => v.id === branch.activeVersionId)
      : -1;
    const step = (by: -1 | 1) => {
      const next = branch?.versions[version + by];
      if (branch && next)
        void run(() => controller.switchAlternative(branch.id, next.id));
    };
    const mine = work.beatId === item.id;
    const writing = mine && work.pending !== null;
    const match = () =>
      void matchText(drafting, generation, session, item.id, true);
    const telling = saved && tellings[item.id];
    // Changed again since, it is the writer's own.
    const told =
      telling && saved && telling.to === beatBrief(saved) ? telling : null;
    const folded = written && folding.isFolded(item.id);
    const words =
      folded || (written && view === "beats")
        ? countWords(
            beatAnchoredBlocks(state, item.id).map(topBlockText).join(" "),
          )
        : null;
    const replaced = branch && work.matched[branch.activeVersionId];
    const seen = () => {
      if (!branch) return;
      const { [branch.activeVersionId]: _, ...matched } = work.matched;
      updateWriting(drafting, { matched });
    };
    const kept = work.drafts.find((d) => d.beatId === item.id && d.problem);
    const trouble = kept?.problem ?? (mine && !writing ? work.problem : "");
    const inPage = kept?.inserted || kept?.replaced;
    const on = active === item.id || isNew;
    const field = (
      name: "holdsBack" | "summary" | "purpose" | "learns",
      label: string,
      placeholder: string,
    ) =>
      (on ? name === "holdsBack" || values[name] !== "" : false) && (
        <label className="beat-field">
          <span>{label}</span>
          <textarea
            rows={1}
            value={values[name]}
            placeholder={placeholder}
            readOnly={readOnly}
            onChange={(event) => change({ [name]: event.target.value })}
          />
        </label>
      );
    return (
      // biome-ignore lint/a11y/useSemanticElements: a fieldset can't be placed line by line beside the prose
      <div
        key={item.id}
        role="group"
        aria-label={values.name || "New beat"}
        className="beat"
        data-beat={item.id}
        data-on={on || undefined}
        // One beat is in use at a time, and focus says more than a caret left.
        data-near={
          (active === null && !adding && caretBeat === item.id) || undefined
        }
        data-written={written || undefined}
        data-folded={folded || undefined}
        data-dragged={drag?.id === item.id || undefined}
        data-work={
          [open && "beat", work.beatId === item.id && "drafting"]
            .filter(Boolean)
            .join(" ") || undefined
        }
        tabIndex={-1}
        style={{ top: placed.tops.get(item.id) ?? 0 }}
        onFocus={({ target }) => {
          // What moves or folds a beat doesn't open it.
          if (target.closest(".beat-lead")) return;
          afterPress(() => setFocused(item.id));
        }}
        onBlur={leave(item)}
        onKeyDown={undoKeys(item)}
      >
        {saved && (
          <div className="beat-lead">
            {!readOnly && (
              <button
                type="button"
                className="icon-button beat-grip"
                aria-label={`Move ${saved.name}`}
                title="Drag to move (Alt ↑ ↓)"
                onPointerDown={startDrag(saved)}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowUp" && event.key !== "ArrowDown")
                    return;
                  event.preventDefault();
                  void move(
                    saved,
                    event.key === "ArrowUp" ? "up" : "down",
                    ".beat-grip",
                  );
                }}
              >
                <GripVertical size={16} aria-hidden="true" />
              </button>
            )}
            {written && (
              <button
                type="button"
                className="icon-button beat-fold"
                aria-label={`${folded ? "Show" : "Hide"} the text of ${saved.name}`}
                title={folded ? "Show the text" : "Hide the text"}
                aria-expanded={!folded}
                onClick={() => folding.toggle(item.id)}
              >
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        <textarea
          className="beat-name"
          aria-label="What happens"
          rows={1}
          value={values.name}
          placeholder="What happens here?"
          readOnly={readOnly}
          {...(open ? { "data-resume": "" } : {})}
          onChange={(event) =>
            // One sentence: a pasted line break is a space.
            change({ name: event.target.value.replace(/\s*\n\s*/g, " ") })
          }
          onKeyDown={(event) => void keys(item)(event)}
        />
        {saved && (
          <div className="beat-controls">
            {told && !writing && !readOnly && (
              <span className="beat-told">
                <span>Updated</span>
                <button
                  type="button"
                  onClick={() => {
                    const { id: _, ...from } = told.from;
                    settleTold(documentWork, documentId, item.id);
                    void run(() =>
                      controller.updateBeat(item.id, from).map(() => undefined),
                    );
                  }}
                >
                  Put it back
                </button>
                <button
                  type="button"
                  onClick={() => settleTold(documentWork, documentId, item.id)}
                >
                  Keep
                </button>
              </span>
            )}
            {branch &&
              branch.versions.length > 1 &&
              !writing &&
              !told &&
              !readOnly && (
                <span className="beat-drafts">
                  <button
                    type="button"
                    aria-label="Previous draft"
                    title="Previous draft"
                    aria-disabled={version <= 0 || busy}
                    onClick={() => !busy && step(-1)}
                  >
                    <ChevronLeft size={14} aria-hidden="true" />
                  </button>
                  <span aria-live="polite">
                    {version + 1} of {branch.versions.length}
                  </span>
                  <button
                    type="button"
                    aria-label="Next draft"
                    title="Next draft"
                    aria-disabled={
                      version >= branch.versions.length - 1 || busy
                    }
                    onClick={() => !busy && step(1)}
                  >
                    <ChevronRight size={14} aria-hidden="true" />
                  </button>
                </span>
              )}
            {/* After what only some beats have, so that the counts line up. */}
            {words !== null && (
              <span className="beat-count">
                {words} {words === 1 ? "word" : "words"}
              </span>
            )}
            {writing ? (
              <>
                <span className="beat-progress">
                  {work.was !== null
                    ? "Changing the text to match…"
                    : work.pending === ""
                      ? "Drafting…"
                      : `Drafting… ${countWords(work.pending ?? "")} words`}
                </span>
                <button type="button" onClick={() => work.stop?.()}>
                  Stop
                </button>
              </>
            ) : told || written || readOnly ? null : (
              <button
                type="button"
                className="beat-draft"
                aria-disabled={busy}
                title={busy ? "Other text is being written" : undefined}
                onClick={() => !busy && void draft(item.id)}
              >
                Draft
              </button>
            )}
            {!readOnly && (
              <MenuButton
                label={`Actions for ${values.name}`}
                items={() => beatMenu(saved)}
              />
            )}
          </div>
        )}
        {view === "beats" && !on && saved?.summary && (
          <p className="beat-summary">{saved.summary}</p>
        )}
        {saved && story && scene && (
          <BeatLinks
            beat={saved}
            story={story}
            on={on}
            edit={
              readOnly || bible.state.get().kind !== "ready"
                ? undefined
                : editLinks
            }
          />
        )}
        {field("holdsBack", "Keep hidden", "nothing yet")}
        {field("summary", "Detail", "")}
        {field("purpose", "Purpose", "")}
        {field("learns", "Reader learns", "")}
        {open?.problem && (
          <p className="beat-problem" role="alert">
            {open.problem}
          </p>
        )}
        {saved?.outdated && written && !writing && (
          <p className="beat-stale">
            The text may not match this now.{" "}
            {!readOnly && (
              <>
                <button
                  type="button"
                  className="text-action"
                  aria-disabled={busy}
                  onClick={() => !busy && match()}
                >
                  Change it to match
                </button>{" "}
                <button
                  type="button"
                  className="text-action"
                  onClick={() => {
                    const also = planning(saved, beatBrief(saved));
                    also("redo");
                    seeText(drafting, state, [item.id]);
                    void run(() =>
                      controller
                        .updateBeat(item.id, { outdated: false }, { also })
                        .map(() => undefined),
                    );
                  }}
                >
                  It’s fine
                </button>
              </>
            )}
          </p>
        )}
        {branch && replaced && !readOnly && !writing && (
          <p className="beat-matched">
            The text was changed to match.{" "}
            <button
              type="button"
              className="text-action"
              aria-disabled={busy}
              onClick={() =>
                !busy &&
                void run(() =>
                  controller.switchAlternative(branch.id, replaced),
                )
              }
            >
              Put it back
            </button>{" "}
            <button type="button" className="text-action" onClick={seen}>
              Keep
            </button>
          </p>
        )}
        {trouble !== "" && !kept?.applying && (
          <div className="beat-problem" role="alert">
            <p>{trouble}</p>
            {kept && !inPage && <p className="beat-kept">{kept.text}</p>}
            <button
              type="button"
              className="text-action"
              onClick={() =>
                !busy &&
                void (kept
                  ? placeDraft(drafting, session, kept, !inPage)
                  : work.was === null
                    ? draft(item.id, work.direction)
                    : match())
              }
            >
              {kept && !inPage ? "Use it" : "Try again"}
            </button>{" "}
            <button
              type="button"
              className="text-action"
              onClick={() => forgetDraft(drafting, kept)}
            >
              Dismiss
            </button>
          </div>
        )}
        {saved && written && on && !readOnly && !writing && (
          <>
            <textarea
              className="beat-note"
              aria-label="What another draft should do differently"
              rows={1}
              placeholder="Ask for another draft…"
              enterKeyHint="send"
              value={asked}
              onChange={(event) =>
                slot.state.set({
                  ...slot.state.get(),
                  note: { beatId: item.id, text: event.target.value },
                })
              }
              onKeyDown={(event) => {
                if (
                  event.key !== "Enter" ||
                  event.shiftKey ||
                  event.nativeEvent.isComposing
                )
                  return;
                event.preventDefault();
                again(event.currentTarget.value);
              }}
            />
            {asked.trim() !== "" && (
              <button
                type="button"
                className="text-action beat-again"
                aria-disabled={busy}
                title={busy ? "Other text is being written" : undefined}
                onClick={() => again(asked)}
              >
                Draft again
              </button>
            )}
          </>
        )}
      </div>
    );
  };

  // A beat's AI text has the edge alone. What can be done with it stands in
  // the gap under it while the pointer or the caret is there.
  const held = state.liveBlocks.flatMap((block) =>
    block.type === "ai_segment" &&
    block.status === "ready" &&
    (state.anchors[block.id] ?? null) !== null
      ? [`[data-block-id="${CSS.escape(block.id)}"]`]
      : [],
  );
  // Room is kept by the paragraphs themselves, so the caret can't land in it.
  const rules = [...placed.room].map(([id, height]) =>
    id === ""
      ? `.sheet > .prose { padding-top: ${height}px }`
      : `.sheet > .prose > [data-block-id="${CSS.escape(id)}"][data-block-id] { margin-bottom: ${height + PARAGRAPH_GAP}px }`,
  );
  if (hidden.size > 0)
    rules.push(
      `${[...hidden].map((id) => `.sheet > .prose > [data-block-id="${CSS.escape(id)}"][data-block-id]`).join()} { display: none }`,
    );
  // Chrome gives an editor with nothing in sight the height of one line.
  if (hidden.size > 0 && state.liveBlocks.every(({ id }) => hidden.has(id)))
    rules.push(".sheet > .prose { line-height: 0 }");
  const layout = rules.join("\n");
  const heldRule = held.length > 0 ? heldText(`:is(${held.join()})`) : "";
  // Once these are in force, for all else that lies over the text.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the rules are what move the paragraphs
  useLayoutEffect(() => {
    proseMoved(root.current?.closest(".sheet"));
    placing.current?.();
  }, [layout, heldRule]);
  const unwritten = readOnly ? [] : unwrittenBeats(state);
  const anyText = hasText(state.liveBlocks);
  const loaded = state.status === "ready";
  return (
    <section
      className="beats"
      aria-label="Beats"
      ref={root}
      data-active={active ?? undefined}
    >
      <style>
        {`${layout}
${heldRule}`}
      </style>
      <div className="beats-head">
        {state.unreadable !== null && (
          <div className="beat-problem" role="alert">
            The beats or earlier versions stored for this scene could not be
            read ({state.unreadable.beats ?? state.unreadable.branches}). The
            text is safe.{" "}
            {!readOnly && (
              <button
                type="button"
                className="text-action"
                onClick={() => void run(() => controller.discardUnreadable())}
              >
                Discard what can’t be read
              </button>
            )}
          </div>
        )}
        {state.status === "error" && (
          <p className="beat-problem" role="alert">
            The beats could not be loaded: {state.error}
          </p>
        )}
        {suggested.stop !== null ? (
          <p className="beats-suggesting">
            Reading the scene…{" "}
            <button
              type="button"
              className="text-action"
              onClick={() => suggested.stop?.()}
            >
              Stop
            </button>
          </p>
        ) : suggested.beats.length > 0 ? (
          <p className="beats-suggesting">
            Suggested beats{" "}
            <button
              type="button"
              className="text-action"
              data-resume=""
              onClick={() => void keepSuggestions(suggesting, session)}
            >
              Keep
            </button>{" "}
            <button
              type="button"
              className="text-action"
              onClick={() => dropSuggestions(suggesting)}
            >
              Discard
            </button>
          </p>
        ) : unwritten.length > 1 && !busy ? (
          <button
            type="button"
            className="beats-action beats-draft-all"
            onClick={() => void draftUnwritten(drafting, generation, session)}
          >
            Draft {unwritten.length} unwritten beats
          </button>
        ) : (
          loaded &&
          !readOnly &&
          state.beats.length === 0 &&
          !adding &&
          anyText && (
            <button
              type="button"
              className="beats-action"
              onClick={() => void suggestBeats(suggesting, generation)}
            >
              Suggest beats
            </button>
          )
        )}
        {suggested.problem !== "" && (
          <p className="beat-problem" role="alert">
            {suggested.problem}{" "}
            <button
              type="button"
              className="text-action"
              onClick={() => dropSuggestions(suggesting)}
            >
              Dismiss
            </button>
          </p>
        )}
        {state.problems.outOfOrder && !readOnly && (
          <p className="beats-order">
            The text isn’t in the order of the beats.{" "}
            <button
              type="button"
              className="text-action"
              onClick={() => void run(() => controller.repairOrder())}
            >
              Move the text to match
            </button>
          </p>
        )}
      </div>
      {items.map((item) => (
        <div key={item.id} className="beat-row">
          {card(item)}
          {view === "both" &&
            textOf(item).length === 0 &&
            item.kind === "beat" && (
              <Ghost
                id={item.id}
                top={placed.tops.get(`ghost:${item.id}`) ?? 0}
                text={work.beatId === item.id ? work.pending : null}
                onType={readOnly ? null : () => void typeIn(item.beat)}
              />
            )}
        </div>
      ))}
      {!readOnly && loaded && view === "both" && (
        <BeatHere
          session={session}
          state={state}
          onAdd={(before, blocks) => add(before, blocks)}
        />
      )}
      {drag && <div className="beats-drop" style={{ top: drag.top }} />}
      {(problem || undo) && (
        <OnPageFrame>
          {/* biome-ignore lint/a11y/noStaticElementInteractions: it only waits while it is being read */}
          <div
            className="toast page-toast beats-notice"
            role={problem ? "alert" : "status"}
            onPointerEnter={() => setNoticed(true)}
            onPointerLeave={() => setNoticed(false)}
            onFocus={() => setNoticed(true)}
            onBlur={() => setNoticed(false)}
          >
            <p>{problem ?? undo?.said}</p>
            {undo && !problem && (
              <button
                type="button"
                className="button button-small button-ghost"
                onClick={() => {
                  setUndo(null);
                  setNoticed(false);
                  undo.undo();
                }}
              >
                Undo
              </button>
            )}
            <button
              type="button"
              className="icon-button"
              aria-label="Dismiss"
              title="Dismiss"
              onClick={() => {
                setProblem(null);
                setUndo(null);
                setNoticed(false);
              }}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </OnPageFrame>
      )}
      {!readOnly &&
        loaded &&
        !adding &&
        (state.beats.length > 0 || !anyText) && (
          <button
            type="button"
            className="beats-add"
            style={{ top: placed.tops.get(END) ?? 0 }}
            onClick={() => add(null)}
          >
            + Add a beat
          </button>
        )}
    </section>
  );
}

/** How a beat's AI text looks under its header: an edge, and its actions in
 * the gap below it. A narrow page keeps the plate, whose foot can be pressed. */
const heldText = (segment: string) => `@container pane (min-width: 1080px) {
  .sheet > .prose > ${segment} {
    margin-top: 0;
    padding-block: 0;
    background: none;
    > .ai-segment-foot {
      position: absolute;
      top: 100%;
      height: 20px;
      background: none;
      visibility: hidden;
      > .ai-segment-source { display: none }
    }
    &:is(:hover, [data-selected], :focus-within) > .ai-segment-foot { visibility: visible }
  }
  .sheet:has(> .prose > ${segment}[data-selected]) .inline-generate { visibility: hidden }
}`;

const countWords = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** Where an unwritten beat's text will be, and its draft as it arrives. */
function Ghost({
  id,
  top,
  text,
  onType,
}: {
  id: string;
  top: number;
  text: string | null;
  onType: (() => void) | null;
}) {
  if (text)
    return (
      <div className="beat-ghost" data-ghost={id} style={{ top }} aria-busy>
        {text.split(/\n\s*\n/).map((paragraph, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: paragraphs only grow at the end
          <p key={i}>{paragraph}</p>
        ))}
      </div>
    );
  return (
    <button
      type="button"
      className="beat-ghost"
      data-ghost={id}
      style={{ top }}
      disabled={onType === null || text !== null}
      onClick={() => onType?.()}
    >
      {onType === null
        ? "Not written yet."
        : "Not written yet. Type here, or draft it."}
    </button>
  );
}

/**
 * "+ Beat here", beside the paragraph under the pointer that no beat starts
 * at. The new beat takes that paragraph and those after it, as far as the
 * next beat. With the keyboard it is on the selection's toolbar.
 */
function BeatHere({
  session,
  state,
  onAdd,
}: {
  session: DocumentSession;
  state: PassagesState;
  onAdd: (before: string | null, blocks: readonly string[]) => void;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const { documentWork } = useServices();
  const [at, setAt] = useState<{ block: string; top: number } | null>(null);
  const starts = (id: string) => {
    const i = state.liveBlocks.findIndex((block) => block.id === id);
    const beat = state.anchors[id] ?? null;
    return (
      i !== -1 &&
      beat !== null &&
      (state.anchors[state.liveBlocks[i - 1]?.id ?? ""] ?? null) !== beat
    );
  };
  const start = (id: string) => {
    const place = beatHere(state, id);
    if (place) onAdd(place.before, place.blocks);
    setAt(null);
  };
  /** Beside a paragraph, unless it is out of sight or gone. */
  const placeOf = (block: string) => {
    const element = anchor.current
      ?.closest(".sheet")
      ?.querySelector(`.prose > [data-block-id="${CSS.escape(block)}"]`);
    if (!element || element.checkVisibility?.() === false) return null;
    const base = anchor.current?.getBoundingClientRect().top ?? 0;
    return {
      block,
      top: Math.round(element.getBoundingClientRect().top - base),
    };
  };
  useProseMoves(anchor, () => {
    if (!at) return;
    const next = placeOf(at.block);
    if (next?.top !== at.top) setAt(next);
  });
  const now = useRef({ starts, start, placeOf });
  now.current = { starts, start, placeOf };
  useEffect(() => {
    const prose = anchor.current
      ?.closest(".sheet")
      ?.querySelector<HTMLElement>(".prose");
    if (!prose) return;
    const over = (event: PointerEvent) => {
      if (event.pointerType === "touch" || !(event.target instanceof Element))
        return;
      let element: Element | null = event.target;
      while (element && element.parentElement !== prose)
        element = element.parentElement;
      const block = element?.getAttribute("data-block-id");
      if (!element || !block || element.textContent?.trim() === "") return;
      setAt(now.current.starts(block) ? null : now.current.placeOf(block));
    };
    const typing = () => setAt(null);
    prose.addEventListener("pointerover", over);
    prose.addEventListener("keydown", typing);
    return () => {
      prose.removeEventListener("pointerover", over);
      prose.removeEventListener("keydown", typing);
    };
  }, []);
  // The selection toolbar's "Beat".
  const requested = useStore(documentWork.requested);
  const asked =
    requested?.documentId === session.documentId &&
    requested.tool === "beats" &&
    requested.action === "here";
  useEffect(() => {
    if (!asked) return;
    documentWork.requested.set(null);
    const { editor } = session;
    const top =
      editor.selection &&
      editor.children[
        Math.min(
          editor.selection.anchor.path[0] ?? 0,
          editor.selection.focus.path[0] ?? 0,
        )
      ];
    if (typeof top?.id === "string") now.current.start(top.id);
  }, [asked, documentWork, session]);
  return (
    <div ref={anchor} className="beat-here-anchor">
      {at && (
        <button
          type="button"
          className="beat-here"
          style={{ top: at.top }}
          tabIndex={-1}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => start(at.block)}
        >
          + Beat here
        </button>
      )}
    </div>
  );
}

/** Where a beat that starts at a paragraph goes, and the text it takes. */
export function beatHere(
  state: PassagesState,
  id: string,
): { readonly before: string | null; readonly blocks: string[] } | null {
  const from = state.liveBlocks.findIndex((block) => block.id === id);
  if (from === -1) return null;
  const anchorAt = (i: number) =>
    state.anchors[state.liveBlocks[i]?.id ?? ""] ?? null;
  const owner = anchorAt(from);
  const blocks: string[] = [];
  let i = from;
  for (; i < state.liveBlocks.length && anchorAt(i) === owner; i++)
    blocks.push(state.liveBlocks[i]?.id ?? "");
  let before: string | null = null;
  if (owner !== null) {
    const at = state.beats.findIndex((b) => b.id === owner);
    before = state.beats[at + 1]?.id ?? null;
  } else {
    for (; i < state.liveBlocks.length && before === null; i++)
      before = anchorAt(i);
  }
  return { before, blocks };
}
