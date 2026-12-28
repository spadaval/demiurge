import {
  createSlatePlugin,
  ElementApi,
  NodeApi,
  RangeApi,
  type SlateEditor,
} from "platejs";

/**
 * Sidecar state transition recorded on a Slate history batch so undo and redo
 * restore both the prose and its beat order or active branch version together.
 */
export type PassageTransition =
  /** Beats added, removed, moved or changed, with or without their text. */
  | {
      readonly kind: "beats";
      readonly replay: (direction: "undo" | "redo") => void;
    }
  | {
      readonly kind: "branch_switch";
      readonly branchId: string;
      readonly beforeVersionId: string;
      readonly afterVersionId: string;
      readonly neighbours?: readonly {
        id: string;
        before: unknown;
        after: unknown;
      }[];
      readonly beforeAssignments?: readonly (string | null)[];
      readonly afterAssignments?: readonly (string | null)[];
      readonly beforeScope: unknown;
      readonly afterScope: unknown;
    }
  /** A regeneration's result came or went, and its alternatives with it. */
  | {
      readonly kind: "result";
      readonly replay: (direction: "undo" | "redo") => void;
    };

/** The two sides of an Enter or Backspace, in document order. */
export type Paragraph = { readonly id: string; readonly text: string };
export type BoundaryChange =
  | { kind: "split"; whole: Paragraph; left: Paragraph; right: Paragraph }
  | { kind: "merge"; whole: Paragraph; left: Paragraph; right: Paragraph }
  | { kind: "remove_empty"; blockId: string }
  /** A block left its container (accepting AI text) and stands before it. */
  | { kind: "lift"; blockId: string; container: string };

/** Opaque scope state, resolved by the controller even if its read is held. */
export type PassageScopeSnapshot = object;
interface ScopeHistory {
  before: PassageScopeSnapshot;
  after: PassageScopeSnapshot;
}

export interface PassageHooks {
  /** Whether beat anchors are active for this document. */
  readonly hasAnchors: () => boolean;
  /** Inherit only if the target has no assignment. Keep the source ID so
   * the controller can resolve edits made while annotations are loading. */
  readonly inheritAnchor: (blockId: string, sourceId: string | null) => void;
  readonly onBoundary?: (change: BoundaryChange) => void;
  readonly onRename?: (previous: string, next: string) => void;
  readonly captureScopes?: (snapshot: PassageScopeSnapshot) => void;
  readonly restoreScopes?: (snapshot: PassageScopeSnapshot) => void;
  /** Notifies when undo or redo replays a tagged passage transition batch. */
  readonly onTransition?: (
    direction: "undo" | "redo",
    transition: PassageTransition,
  ) => void;
  readonly hasInlineReadings: () => boolean;
  /** UTF-16 offsets and text from the tree before the operation. */
  readonly onTextEdit?: (
    blockId: string,
    before: string,
    offset: number,
    removed: number,
    inserted: string,
  ) => void;
  /** Notifies after each Slate change batch (content or selection). */
  readonly onEditorChange?: () => void;
}

export interface PassagePluginOptions {
  readonly hooks: PassageHooks | null;
}

const TRANSITION_KEY = "wcPassageTransition" as const;
const SCOPES_KEY = "wcPassageScopes" as const;

type TaggedBatch = {
  [TRANSITION_KEY]?: PassageTransition;
  [SCOPES_KEY]?: ScopeHistory;
};

/**
 * Tags the most recent undo batch with a passage transition. Stored as an own
 * property on the batch so Plate's shallow copy (`{ ...batch, selectionAfter }`)
 * preserves it across undo/redo cycles.
 */
export function tagLastUndoBatch(
  editor: SlateEditor,
  transition: PassageTransition,
): void {
  const batch = editor.history.undos.at(-1) as TaggedBatch | undefined;
  if (!batch) return;
  batch[TRANSITION_KEY] = transition;
}

/**
 * An undo step for a change that moved no block, such as a beat removed or
 * linked, so that it is taken back in its turn. Without one, Ctrl+Z would
 * take back what was typed before it. What is typed next is a step of its own.
 */
export function pushUndoStep(
  editor: SlateEditor,
  transition: PassageTransition,
): void {
  editor.history.undos.push({
    operations: [],
    // The caret has nothing to do with it, and stays.
    selectionBefore: null,
  });
  editor.history.redos = [];
  tagLastUndoBatch(editor, transition);
  editor.tf.setSplittingOnce(true);
}

/** The last step, if it changed beats; null once more was written. */
export function lastBeatsStep(editor: SlateEditor): object | null {
  const last = editor.history.undos.at(-1);
  return last && readBatchTransition(last)?.kind === "beats" ? last : null;
}

/** Makes the steps pushed since there were `from` of them a single one. */
export function joinUndoSteps(editor: SlateEditor, from: number): void {
  const steps = editor.history.undos.slice(from);
  const parts = steps.map(readBatchTransition);
  if (
    steps.length < 2 ||
    steps.some(({ operations }) => operations.length > 0) ||
    !parts.every((part) => part?.kind === "beats")
  )
    return;
  editor.history.undos.length = from;
  pushUndoStep(editor, {
    kind: "beats",
    replay: (direction) => {
      for (const part of direction === "undo" ? [...parts].reverse() : parts)
        if (part?.kind === "beats") part.replay(direction);
    },
  });
}

function readBatchTransition(batch: unknown): PassageTransition | undefined {
  if (typeof batch !== "object" || batch === null) return undefined;
  return (batch as TaggedBatch)[TRANSITION_KEY];
}

function topBlockId(editor: SlateEditor, index: number): string | null {
  const node = editor.children[index];
  if (!node || !ElementApi.isElement(node) || typeof node.id !== "string") {
    return null;
  }
  return node.id;
}

// A version replacement and its history replay supply their own exact
// range transitions. Their internal node operations are not typing.
const replacing = new WeakSet<SlateEditor>();
export function withVersionReplacement(
  editor: SlateEditor,
  action: () => void,
) {
  if (replacing.has(editor)) return action();
  replacing.add(editor);
  try {
    action();
  } finally {
    replacing.delete(editor);
  }
}

/** Locate the boundary before a child, including insertion at the end of
 * a link or paragraph (there need not be a leaf at the incoming path). */
function offsetBefore(editor: SlateEditor, path: readonly number[]) {
  let offset = 0;
  for (let i = 1; i < path.length; i++) {
    const parent = NodeApi.get(editor, path.slice(0, i));
    if (!parent || !ElementApi.isElement(parent)) return null;
    for (const child of parent.children.slice(0, path[i]))
      offset += NodeApi.string(child).length;
  }
  return offset;
}

/**
 * Keeps per-document passage anchors consistent across edits (split, paste,
 * replace, container unwrap, insert) and coordinates undo/redo of beat
 * reorders and alternative switches. Does nothing when no hooks are attached.
 */
export const PassagePlugin = createSlatePlugin({
  key: "wcPassages",
  options: { hooks: null } as PassagePluginOptions,
}).overrideEditor(
  ({
    editor,
    getOptions,
    api: { onChange },
    tf: { apply, insertData, undo, redo },
  }) => {
    const paragraph = (index: number): Paragraph | null => {
      const id = topBlockId(editor, index);
      const node = editor.children[index];
      return node && id ? { id, text: NodeApi.string(node) } : null;
    };
    let insertingData = 0;
    let lastRemoved: { index: number; sourceId: string | null } | null = null;

    const applyPassageOperation: typeof apply = (operation) => {
      const hooks = getOptions().hooks;
      if (!hooks || replacing.has(editor)) {
        lastRemoved = null;
        apply(operation);
        return;
      }
      if (
        (operation.type === "insert_text" ||
          operation.type === "remove_text" ||
          operation.type === "insert_node" ||
          operation.type === "remove_node") &&
        operation.path.length > 1 &&
        hooks.hasInlineReadings()
      ) {
        const block = paragraph(operation.path[0] ?? 0);
        const prefix = offsetBefore(editor, operation.path);
        if (block && prefix !== null) {
          const isText =
            operation.type === "insert_text" ||
            operation.type === "remove_text";
          const text = isText ? operation.text : NodeApi.string(operation.node);
          const inserting =
            operation.type === "insert_text" ||
            operation.type === "insert_node";
          if (text.length)
            hooks.onTextEdit?.(
              block.id,
              block.text,
              prefix + (isText ? operation.offset : 0),
              inserting ? 0 : text.length,
              inserting ? text : "",
            );
        }
      }
      if (editor.operations.length === 0) {
        lastRemoved = null;
      }
      if (operation.type === "split_node" && operation.path.length === 1) {
        const index = operation.path[0];
        const whole = index === undefined ? null : paragraph(index);
        lastRemoved = null;
        apply(operation);
        if (index !== undefined) {
          const firstId = topBlockId(editor, index);
          const secondId = topBlockId(editor, index + 1);
          if (firstId !== null && secondId !== null) {
            if (hooks.hasAnchors()) {
              hooks.inheritAnchor(secondId, firstId);
              hooks.inheritAnchor(firstId, secondId);
            }
            const left = paragraph(index);
            const right = paragraph(index + 1);
            if (whole && left && right)
              hooks.onBoundary?.({ kind: "split", whole, left, right });
          }
        }
        return;
      }

      if (operation.type === "merge_node" && operation.path.length === 1) {
        const index = operation.path[0] ?? 0;
        const left = paragraph(index - 1);
        const right = paragraph(index);
        lastRemoved = null;
        apply(operation);
        const whole = paragraph(index - 1);
        if (whole && left && right)
          hooks.onBoundary?.({ kind: "merge", whole, left, right });
        return;
      }
      if (
        operation.type === "set_node" &&
        operation.path.length === 1 &&
        "id" in operation.newProperties
      ) {
        const index = operation.path[0] ?? 0;
        const before = topBlockId(editor, index);
        apply(operation);
        const after = topBlockId(editor, index);
        if (before && after && before !== after)
          hooks.onRename?.(before, after);
        return;
      }
      if (insertingData > 0) {
        apply(operation);
        return;
      }

      if (operation.type === "remove_node" && operation.path.length === 1) {
        const index = operation.path[0];
        const removed = index === undefined ? null : paragraph(index);
        if (index !== undefined && hooks.hasAnchors()) {
          const id = topBlockId(editor, index);
          lastRemoved = { index, sourceId: id };
        }
        apply(operation);
        // Removing a blank changes only its owner's scope. It is not
        // a merge with whichever neighbour happens to survive.
        if (removed?.text === "")
          hooks.onBoundary?.({ kind: "remove_empty", blockId: removed.id });
        return;
      }

      if (
        operation.type === "move_node" &&
        operation.path.length === 2 &&
        operation.newPath.length === 1
      ) {
        const parentIndex = operation.path[0];
        const destIndex = operation.newPath[0];
        const parentId =
          parentIndex === undefined ? null : topBlockId(editor, parentIndex);
        lastRemoved = null;
        apply(operation);
        const liftedId =
          destIndex === undefined ? null : topBlockId(editor, destIndex);
        if (liftedId !== null) {
          if (hooks.hasAnchors()) hooks.inheritAnchor(liftedId, parentId);
          if (parentId !== null)
            hooks.onBoundary?.({
              kind: "lift",
              blockId: liftedId,
              container: parentId,
            });
        }
        return;
      }

      if (operation.type === "insert_node" && operation.path.length === 1) {
        const index = operation.path[0];
        const replacementSource =
          lastRemoved !== null && lastRemoved.index === index
            ? lastRemoved.sourceId
            : undefined;
        lastRemoved = null;
        apply(operation);
        if (index !== undefined && hooks.hasAnchors()) {
          const insertedId = topBlockId(editor, index);
          if (insertedId !== null) {
            if (replacementSource !== undefined) {
              hooks.inheritAnchor(insertedId, replacementSource);
            } else {
              const neighborIndex = index > 0 ? index - 1 : 1;
              const neighborId = topBlockId(editor, neighborIndex);
              hooks.inheritAnchor(insertedId, neighborId);
            }
          }
        }
        return;
      }

      if (operation.type !== "set_selection") {
        lastRemoved = null;
      }
      apply(operation);
    };

    return {
      api: {
        onChange(options) {
          onChange(options);
          getOptions().hooks?.onEditorChange?.();
        },
      },
      transforms: {
        insertData(dataTransfer) {
          const hooks = getOptions().hooks;
          if (!hooks || !hooks.hasAnchors()) {
            insertData(dataTransfer);
            return;
          }
          let targetId: string | null = null;
          if (editor.selection) {
            const start = RangeApi.start(editor.selection);
            const startIndex = start.path[0];
            if (startIndex !== undefined) {
              const id = topBlockId(editor, startIndex);
              targetId = id;
            }
          }
          insertingData++;
          try {
            insertData(dataTransfer);
          } finally {
            insertingData--;
          }
          if (insertingData === 0 && hooks.hasAnchors()) {
            for (let i = 0; i < editor.children.length; i++) {
              const id = topBlockId(editor, i);
              if (id !== null) hooks.inheritAnchor(id, targetId);
            }
          }
        },

        apply(operation) {
          const hooks = getOptions().hooks;
          // Capture the whole history batch, including text edits. Inverting
          // a merge cannot tell an unrelated blank from a branch-owned split.
          // Keep references so a delayed annotation read can fill them later.
          const saving =
            hooks &&
            !replacing.has(editor) &&
            operation.type !== "set_selection" &&
            editor.api.isSaving() !== false;
          const before: PassageScopeSnapshot = {};
          if (saving) hooks.captureScopes?.(before);
          applyPassageOperation(operation);
          if (saving) {
            const batch = editor.history.undos.at(-1) as
              | TaggedBatch
              | undefined;
            if (batch) {
              const after: PassageScopeSnapshot = {};
              hooks.captureScopes?.(after);
              batch[SCOPES_KEY] = {
                before: batch[SCOPES_KEY]?.before ?? before,
                after,
              };
            }
          }
        },

        undo() {
          const hooks = getOptions().hooks;
          const beforeLen = editor.history.undos.length;
          const batch = editor.history.undos.at(-1) as TaggedBatch | undefined;
          const transition = readBatchTransition(batch);
          if (transition?.kind === "branch_switch")
            withVersionReplacement(editor, undo);
          else undo();
          if (hooks && editor.history.undos.length < beforeLen) {
            if (transition) hooks.onTransition?.("undo", transition);
            else if (batch?.[SCOPES_KEY])
              hooks.restoreScopes?.(batch[SCOPES_KEY].before);
          }
        },

        redo() {
          const hooks = getOptions().hooks;
          const beforeLen = editor.history.redos.length;
          const batch = editor.history.redos.at(-1) as TaggedBatch | undefined;
          const transition = readBatchTransition(batch);
          if (transition?.kind === "branch_switch")
            withVersionReplacement(editor, redo);
          else redo();
          if (hooks && editor.history.redos.length < beforeLen) {
            if (transition) hooks.onTransition?.("redo", transition);
            else if (batch?.[SCOPES_KEY])
              hooks.restoreScopes?.(batch[SCOPES_KEY].after);
          }
        },
      },
    };
  },
);
