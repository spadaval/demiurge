/**
 * A scene's beats, in the left margin beside the text each one is about. A
 * beat says what happens; its text is a draft of that. The model can write
 * the draft, a note asks it for another, and every earlier one stays a step
 * away.
 *
 * Nothing here is in the prose's flow. A beat with text hangs beside its
 * first line. One without text needs a place on the page, so room for it is
 * kept after the paragraph it follows; so is every beat's where the page is
 * too narrow for a margin. That room depends on the plan, never on what is
 * focused, so working on a beat in the margin moves no text.
 */
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  Trash2,
  X,
} from "lucide-react";
import { ElementApi } from "platejs";
import { useEditorSelector } from "platejs/react";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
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
import {
  dropSuggestions,
  keepSuggestions,
  type SuggestedBeat,
  suggestBeats,
  suggestionsSlot,
} from "./beat-suggestions";
import { settleTold, tellingSlot } from "./beat-telling";
import { beatChanged, beatDraft, beatPatch, beatSlot } from "./beat-work";
import { useServices, useStore } from "./hooks";
import { MenuButton, type MenuItem, menuItems, SEPARATOR } from "./menu";
import { OnPageFrame } from "./page-frame";
import {
  beatAnchoredBlocks,
  getPassagesController,
  type PassagesState,
} from "./passages-controller";
import { type Beat, describePassageError } from "./passages-model";
import { beatBrief, hasText, updateWriting } from "./writing-work";
import "./beats.css";

/** Between a paragraph and what follows it (document.css). */
const PARAGRAPH_GAP = 20;
/** Between two beats that would otherwise touch. */
const BEAT_GAP = 12;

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
/** Where the page ends, among the beats' places. */
const END = "end";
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
  /** Beside the text, or alone. */
  view: "both" | "beats";
}) {
  const { documentWork, generation, pageView } = useServices();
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
  const [undo, setUndo] = useState<{
    readonly beat: Beat;
    readonly index: number;
    readonly blocks: readonly string[];
  } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState(NOWHERE);
  /** Whether the page has a margin for them. */
  const [beside, setBeside] = useState(true);

  const caretBlock = useEditorSelector((current) => {
    const top = current.children[current.selection?.focus.path[0] ?? -1];
    return typeof top?.id === "string" ? top.id : null;
  }, []);
  const caretBeat =
    caretBlock === null ? null : (state.anchors[caretBlock] ?? null);
  // Above its text a beat opens only when pressed: opened by the caret, it
  // would push the line just tapped away from the finger.
  const active = focused ?? (beside ? caretBeat : null);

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
      void controller.updateBeat(beat.id, { outdated: !beat.outdated });
  }, [work, state, controller, readOnly]);

  /** Each beat's height while nothing in it is open. */
  const resting = useRef(new Map<string, number>());
  const measure = useRef(() => {});
  measure.current = () => {
    const box = root.current;
    if (!box || view === "beats") return;
    const base = box.getBoundingClientRect().top;
    const beside =
      getComputedStyle(box).getPropertyValue("--beats-beside").trim() === "1";
    setBeside(beside);
    const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    const elementOf = (id: string) => {
      const node = editor.children.find((block) => block.id === id);
      try {
        return (node && editor.api.toDOMNode(node)) ?? null;
      } catch {
        // Not rendered (yet).
        return null;
      }
    };
    const tops = new Map<string, number>();
    const room = new Map<string, number>();
    let clear = Number.NEGATIVE_INFINITY;
    /**
     * Where each beat above ends while nothing is open, and the paragraph it
     * stands by: what the text's own places go by.
     */
    const rested: { readonly by: number; readonly end: number }[] = [];
    /** Below the beats that room kept after a paragraph doesn't push down. */
    const restingClear = (by: number) =>
      Math.max(
        Number.NEGATIVE_INFINITY,
        ...rested.filter((beat) => beat.by <= by).map(({ end }) => end),
      );
    for (const item of items) {
      const card = box.querySelector<HTMLElement>(
        `[data-beat="${CSS.escape(item.id)}"]`,
      );
      if (!card) continue;
      const slotted = box.querySelector<HTMLElement>(
        `[data-ghost="${CSS.escape(item.id)}"]`,
      );
      // Controls that wait for the pointer show over what is below. A menu
      // alone is beside the sentence, and has no line to leave out.
      const waiting =
        item.id !== active &&
        !coarse &&
        card.hasAttribute("data-written") &&
        !card.hasAttribute("data-bare")
          ? (card.querySelector<HTMLElement>(
              ".beat-controls:not(:has(.beat-progress))",
            )?.offsetHeight ?? 0)
          : 0;
      const now = card.offsetHeight - waiting;
      if (item.id !== active || !resting.current.has(item.id))
        resting.current.set(item.id, now);
      const quiet = resting.current.get(item.id) ?? now;
      const [first] = textOf(item);
      const element = first === undefined ? null : elementOf(first);
      let top: number;
      /** The paragraph it stands by, or goes after: -1 before them all. */
      let by = editor.children.findIndex((block) => block.id === first);
      if (element && beside) {
        top = Math.round(element.getBoundingClientRect().top - base);
      } else {
        // Above its text, or where its text will be.
        const before =
          first === undefined
            ? follows(item)
            : ((editor.children[by - 1]?.id as string | undefined) ?? null);
        by = editor.children.findIndex((block) => block.id === before);
        const previous = before === null ? null : elementOf(before);
        // Put in from outside the editor and not drawn yet. It is measured
        // again once it is, and until then there is no place to give.
        if (before !== null && previous === null) return;
        const key = previous && before !== null ? before : "";
        const taken = room.get(key) ?? 0;
        // An empty line of its own is where its text goes, as is the only
        // line of a page with nothing on it.
        const over =
          previous !== null &&
          !room.has(key) &&
          (editor.children.length === 1 || state.anchors[key] === item.id) &&
          !hasText(state.liveBlocks.filter((block) => block.id === key))
            ? previous.offsetHeight + PARAGRAPH_GAP
            : 0;
        top =
          (previous
            ? Math.round(previous.getBoundingClientRect().bottom - base) +
              PARAGRAPH_GAP -
              over
            : 0) + taken;
        // Below the beat before it, and its text's place with it. Not below
        // one whose text that place would push down: it would never end.
        const lower = beside ? Math.max(0, restingClear(by) - top) : 0;
        top += lower;
        const height = beside
          ? Math.max(quiet, slotted?.offsetHeight ?? 0) + PARAGRAPH_GAP
          : now +
            (slotted?.offsetHeight ?? 0) +
            (first === undefined ? 16 : PARAGRAPH_GAP + 8);
        room.set(key, Math.max(0, taken + lower + height - over));
        if (slotted) tops.set(`ghost:${item.id}`, beside ? top : top + now);
      }
      const rests = beside ? Math.max(top, restingClear(by)) : top;
      rested.push({ by, end: rests + quiet + BEAT_GAP });
      const at = beside ? Math.max(top, clear) : top;
      clear = at + now + BEAT_GAP;
      tops.set(item.id, at);
    }
    const prose = box.parentElement?.querySelector(".prose");
    if (prose) {
      // The room its last paragraph keeps is not on the page yet.
      const last = editor.children.at(-1)?.id;
      const kept = typeof last === "string" ? (room.get(last) ?? 0) : 0;
      const now = typeof last === "string" ? (placed.room.get(last) ?? 0) : 0;
      const end =
        Math.round(prose.getBoundingClientRect().bottom - base) + kept - now;
      tops.set(END, beside ? Math.max(end, clear) : end);
    }
    setPlaced((before) =>
      sameNumbers(before.tops, tops) && sameNumbers(before.room, room)
        ? before
        : { tops, room },
    );
  };
  // Before paint: a beat is never seen anywhere but in its place.
  useLayoutEffect(() => measure.current());
  useEffect(() => {
    const box = root.current;
    const sheet = box?.closest(".sheet");
    if (!box || !sheet || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measure.current());
    observer.observe(sheet);
    const prose = sheet.querySelector(".prose");
    if (prose) observer.observe(prose);
    void document.fonts?.ready.then(() => measure.current());
    return () => observer.disconnect();
  }, []);

  const run = async (
    command: () => ReturnType<typeof controller.deleteBeat>,
  ) => {
    setProblem(null);
    const result = await command();
    if (result.isErr()) setProblem(describePassageError(result.error));
    return result.isOk();
  };
  const focusBeat = (id: string) =>
    requestAnimationFrame(() =>
      root.current
        ?.querySelector<HTMLElement>(`[data-beat="${CSS.escape(id)}"] textarea`)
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
  const remove = async (beat: Beat) => {
    const index = state.beats.findIndex((b) => b.id === beat.id);
    const blocks = beatAnchoredBlocks(state, beat.id).map((b) => b.id);
    if (slot.state.get().editing?.id === beat.id)
      slot.state.set({ ...slot.state.get(), editing: null });
    if (await run(() => controller.deleteBeat(beat.id))) {
      setUndo({ beat, index, blocks });
      const near = state.beats[index - 1] ?? state.beats[index + 1];
      if (near && root.current?.contains(document.activeElement))
        focusBeat(near.id);
    }
  };
  const move = async (beat: Beat, by: "up" | "down") => {
    if (!(await saveEdit(false))) return;
    if (!(await run(() => controller.moveBeat(beat.id, by)))) return;
    if (hasText(beatAnchoredBlocks(controller.state.get(), beat.id))) {
      setPlan(drafting, controller.state.get(), beat.id, null);
      await controller.updateBeat(beat.id, { outdated: true });
    }
    focusBeat(beat.id);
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
    const after = placeOfBeat(controller.state.get(), beat.id);
    const at = editor.children.findIndex((block) => block.id === after);
    const there = editor.children[at];
    const blank =
      there?.type === "p" &&
      editor.api.string([at]) === "" &&
      (editor.children.length === 1 ||
        state.anchors[String(there.id)] === beat.id);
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
    /** Nothing but the menu is left to stand under its sentence. */
    const bare =
      written && !writing && !told && (branch?.versions.length ?? 0) < 2;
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
        data-near={caretBeat === item.id || undefined}
        data-written={written || undefined}
        data-bare={bare || undefined}
        data-work={
          [open && "beat", work.beatId === item.id && "drafting"]
            .filter(Boolean)
            .join(" ") || undefined
        }
        tabIndex={-1}
        style={{ top: placed.tops.get(item.id) ?? 0 }}
        onFocus={() => setFocused(item.id)}
        onBlur={(event) => {
          if (event.currentTarget.contains(event.relatedTarget)) return;
          setFocused((now) => (now === item.id ? null : now));
          // Another window, not another place on the page.
          if (!document.hasFocus()) return;
          void (isNew ? saveNew() : saveEdit());
        }}
      >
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
                    setPlan(drafting, state, item.id, beatBrief(saved));
                    seeText(drafting, state, [item.id]);
                    void run(() =>
                      controller
                        .updateBeat(item.id, { outdated: false })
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
        {saved && !readOnly && (
          <div className="beat-controls">
            {told && !writing && (
              <span className="beat-told">
                <span>Updated</span>
                <button
                  type="button"
                  onClick={() => {
                    const { id: _, ...from } = told.from;
                    settleTold(documentWork, documentId, item.id);
                    void controller.updateBeat(item.id, from);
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
            {branch && branch.versions.length > 1 && !writing && !told && (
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
                  aria-disabled={version >= branch.versions.length - 1 || busy}
                  onClick={() => !busy && step(1)}
                >
                  <ChevronRight size={14} aria-hidden="true" />
                </button>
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
            ) : told || written ? null : (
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
            <MenuButton
              label={`Actions for ${values.name}`}
              items={() => beatMenu(saved)}
            />
          </div>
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
      {view === "both" && (
        <style>
          {`${rules.join("\n")}
${held.length > 0 ? heldText(`:is(${held.join()})`) : ""}`}
        </style>
      )}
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
            className="beats-action"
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
      {(problem || undo) && (
        <OnPageFrame>
          <div
            className="toast page-toast beats-notice"
            role={problem ? "alert" : "status"}
          >
            <p>{problem ?? `Removed “${undo?.beat.name}”.`}</p>
            {undo && !problem && (
              <button
                type="button"
                className="button button-small button-ghost"
                onClick={() => {
                  setUndo(null);
                  void run(() =>
                    controller.restoreBeat(undo.beat, undo.index, undo.blocks),
                  );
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

/** How a beat's AI text looks where its beat stands beside it. */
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
  const now = useRef({ starts, start });
  now.current = { starts, start };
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
      const base = anchor.current?.getBoundingClientRect().top ?? 0;
      setAt(
        now.current.starts(block)
          ? null
          : {
              block,
              top: Math.round(element.getBoundingClientRect().top - base),
            },
      );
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
