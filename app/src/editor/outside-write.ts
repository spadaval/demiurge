/**
 * Changes an open editor from outside it, when storage has been written by
 * something other than its typing (docs/rebuild/history.md, "Writing under an
 * open editor"). The editor is held from the save of what it holds until it
 * shows what storage has. Input in between waits and is typed after, so
 * nothing is lost and nothing is typed into text that is about to go.
 */
import {
  type Descendant,
  ElementApi,
  NodeApi,
  type Path,
  type Point,
  type SlateEditor,
  type TElement,
} from "platejs";
import { createPlatePlugin } from "platejs/react";
import { canonicalize } from "~/content/canonicalize";
import { withVersionReplacement } from "./passage-plugin";
import { suspendEditor, whileSuspended } from "./suspend";

/** A caret by what it is in, which outlives the paths around it. */
interface Place {
  readonly block: string;
  readonly offset: number;
  /** The block's text then, to find the offset in what it says now. */
  readonly text: string;
}
interface Selection {
  readonly anchor: Place;
  readonly focus: Place;
}

interface Waiting {
  /** Where the caret was, in the document as it is now. */
  selection: Selection | null;
  readonly input: () => void;
}

/** What was typed into each held editor, oldest first. */
const waiting = new WeakMap<object, Waiting[]>();

export interface EditorHold {
  /**
   * Makes the editor's blocks `content`. Blocks that stay the same are not
   * touched, so their DOM, and a caret in them, stay. The undo stack is
   * cleared: its steps are operations on a document that is no longer there,
   * and could bring back text that was taken away.
   */
  replace(content: readonly unknown[]): void;
  /** Lets go, and types what was typed meanwhile. */
  release(): void;
}

export function holdEditor(editor: SlateEditor): EditorHold {
  const resume = suspendEditor(editor);
  const inputs: Waiting[] = [];
  waiting.set(editor, inputs);
  let held = true;
  return {
    replace(content) {
      if (!held) return;
      const before = remember(editor);
      whileSuspended(editor, () => replaceBlocks(editor, content));
      // What was typed where the caret still is goes where it is now, so
      // typing goes on from it.
      const after = remember(editor);
      for (const typed of inputs)
        if (sameSelection(typed.selection, before)) typed.selection = after;
    },
    release() {
      if (!held) return;
      held = false;
      if (waiting.get(editor) === inputs) waiting.delete(editor);
      resume();
      if (inputs.length === 0) return;
      const last = remember(editor);
      let at: Selection | null = null;
      for (const { selection, input } of inputs) {
        // Held input doesn't move the caret, so the same place means it goes
        // on from the input before.
        if (!sameSelection(selection, at)) restore(editor, selection);
        at = selection;
        input();
      }
      if (!sameSelection(last, at)) restore(editor, last);
    },
  };
}

const sameSelection = (a: Selection | null, b: Selection | null) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Keeps input for later while the editor is held; false when it isn't. */
function wait(editor: SlateEditor, input: () => void): boolean {
  const inputs = waiting.get(editor);
  if (inputs === undefined) return false;
  inputs.push({ selection: remember(editor), input });
  return true;
}

/**
 * Holds input back at both ends. The browser would insert plain typing by
 * itself, so `beforeinput` is refused and passed to the same transforms.
 */
export const HeldInputPlugin = createPlatePlugin({
  key: "heldInput",
  handlers: {
    onDOMBeforeInput: ({ editor, event }) => {
      if (!waiting.has(editor)) return;
      const input = "nativeEvent" in event ? event.nativeEvent : event;
      if (!(input instanceof InputEvent)) return;
      event.preventDefault();
      const { inputType } = input;
      const text = input.data ?? input.dataTransfer?.getData("text/plain");
      if (inputType === "insertParagraph") editor.tf.insertBreak();
      else if (inputType === "insertLineBreak") editor.tf.insertSoftBreak();
      else if (inputType.startsWith("deleteContentBackward"))
        editor.tf.deleteBackward("character");
      else if (inputType.startsWith("deleteContentForward"))
        editor.tf.deleteForward("character");
      else if (inputType === "deleteWordBackward")
        editor.tf.deleteBackward("word");
      else if (inputType === "deleteWordForward")
        editor.tf.deleteForward("word");
      else if (inputType.startsWith("insert") && text)
        editor.tf.insertText(text);
      return true;
    },
  },
}).overrideEditor(
  ({
    editor,
    tf: {
      insertText,
      insertBreak,
      insertSoftBreak,
      deleteBackward,
      deleteForward,
      deleteFragment,
      insertData,
      undo,
      redo,
    },
  }) => {
    /** `transform`, or the same later. */
    const later =
      <A extends unknown[]>(transform: (...args: A) => void) =>
      (...args: A): void => {
        if (!wait(editor, () => transform(...args))) transform(...args);
      };
    return {
      transforms: {
        insertText(text, options) {
          // Text put somewhere by name is a command's, not typing.
          if (options?.at || !wait(editor, () => insertText(text, options)))
            insertText(text, options);
        },
        insertBreak: later(insertBreak),
        insertSoftBreak: later(insertSoftBreak),
        deleteBackward: later(deleteBackward),
        deleteForward: later(deleteForward),
        deleteFragment: later(deleteFragment),
        insertData: later(insertData),
        // What they would take back may be what is being replaced.
        undo() {
          if (!waiting.has(editor)) undo();
        },
        redo() {
          if (!waiting.has(editor)) redo();
        },
      },
    };
  },
);

// ------------------------------------------------------------------ Carets

const idOf = (node: Descendant | undefined): string | undefined =>
  ElementApi.isElement(node) && typeof node.id === "string"
    ? node.id
    : undefined;

/** Every block that holds text, inside a segment or not, with its path. */
function* textBlocks(editor: SlateEditor): Generator<[TElement, Path]> {
  for (const [i, node] of editor.children.entries()) {
    if (!ElementApi.isElement(node)) continue;
    if (node.type !== "ai_segment") yield [node, [i]];
    else
      for (const [j, child] of node.children.entries())
        if (ElementApi.isElement(child)) yield [child, [i, j]];
  }
}

function placeOf(editor: SlateEditor, point: Point): Place | null {
  for (const [node, path] of textBlocks(editor)) {
    if (!path.every((at, i) => point.path[i] === at)) continue;
    const block = idOf(node);
    if (block === undefined) return null;
    let offset = point.offset;
    for (const [text, at] of NodeApi.texts(node)) {
      const full = [...path, ...at];
      if (full.join() === point.path.join())
        return { block, offset, text: NodeApi.string(node) };
      offset += text.text.length;
    }
  }
  return null;
}

/** Where `offset` in `before` is in `after`: the text they share holds it. */
export function movedOffset(
  before: string,
  after: string,
  offset: number,
): number {
  if (before === after) return offset;
  const shortest = Math.min(before.length, after.length);
  let start = 0;
  while (start < shortest && before[start] === after[start]) start++;
  let end = 0;
  while (
    end < shortest - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  )
    end++;
  if (offset <= start) return offset;
  if (offset >= before.length - end)
    return after.length - (before.length - offset);
  return start;
}

function pointOf(editor: SlateEditor, place: Place): Point | null {
  for (const [node, path] of textBlocks(editor)) {
    if (idOf(node) !== place.block) continue;
    let left = movedOffset(place.text, NodeApi.string(node), place.offset);
    let last: Point | null = null;
    for (const [text, at] of NodeApi.texts(node)) {
      const { length } = text.text;
      last = { path: [...path, ...at], offset: Math.min(left, length) };
      if (left <= length) return last;
      left -= length;
    }
    return last;
  }
  return null;
}

function remember(editor: SlateEditor): Selection | null {
  if (!editor.selection) return null;
  const anchor = placeOf(editor, editor.selection.anchor);
  const focus = placeOf(editor, editor.selection.focus);
  return anchor && focus ? { anchor, focus } : null;
}

function restore(editor: SlateEditor, selection: Selection | null): void {
  if (selection === null) return;
  const anchor = pointOf(editor, selection.anchor);
  const focus = pointOf(editor, selection.focus);
  // Slate has already moved a caret whose block is gone to a neighbour.
  if (anchor && focus) editor.tf.select({ anchor, focus });
}

// ------------------------------------------------------------------ Blocks

const said = (node: unknown) => JSON.stringify(canonicalize(node));

function replaceBlocks(editor: SlateEditor, content: readonly unknown[]) {
  const wanted = structuredClone(content) as TElement[];
  const caret = remember(editor);
  const row = editor.selection?.focus.path[0];
  const wants = new Map(wanted.map((node) => [idOf(node), said(node)]));
  const apply: typeof editor.tf.apply = (operation) =>
    editor.tf.apply(operation);
  withVersionReplacement(editor, () =>
    editor.tf.withoutSaving(() =>
      editor.tf.withoutNormalizing(() => {
        // Whatever changes goes first, since a block keeps its ID only while
        // no other in the document has it.
        for (let i = editor.children.length - 1; i >= 0; i--) {
          const node = editor.children[i] as Descendant;
          const id = idOf(node);
          if (id === undefined || wants.get(id) !== said(node))
            apply({ type: "remove_node", path: [i], node });
        }
        wanted.forEach((node, i) => {
          const id = idOf(node);
          if (idOf(editor.children[i]) === id) return;
          const from = editor.children.findIndex((other) => idOf(other) === id);
          if (from === -1) apply({ type: "insert_node", path: [i], node });
          else apply({ type: "move_node", path: [from], newPath: [i] });
        });
      }),
    ),
  );
  if (caret) restore(editor, caret);
  if (row !== undefined && editor.selection === null) {
    // None of the old blocks is left to have kept it.
    const end = editor.api.end([Math.min(row, editor.children.length - 1)]);
    if (end) editor.tf.select(end);
  }
  editor.history.undos.length = 0;
  editor.history.redos.length = 0;
}
