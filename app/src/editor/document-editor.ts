import { AutoformatPlugin, type AutoformatRule } from "@platejs/autoformat";
import {
  BlockquotePlugin,
  BoldPlugin,
  CodePlugin,
  H1Plugin,
  H2Plugin,
  H3Plugin,
  HorizontalRulePlugin,
  ItalicPlugin,
  StrikethroughPlugin,
} from "@platejs/basic-nodes/react";
import { LinkPlugin } from "@platejs/link/react";
import { toggleList } from "@platejs/list";
import { ListPlugin } from "@platejs/list/react";
import {
  createSlatePlugin,
  ElementApi,
  NodeApi,
  type NodeEntry,
  type Path,
  PathApi,
  PointApi,
  RangeApi,
  type SlateEditor,
  type TRange,
  type Value,
} from "platejs";
import { createPlateEditor, createPlatePlugin } from "platejs/react";
import { isInternalLinkTarget, isLinkTarget } from "~/content/schema";
import { GeneratingSegmentPlugin } from "./ai-segment";
import { BlockIdPlugin } from "./block-id-plugin";
import {
  AiSegmentElement,
  HrElement,
  LinkElement,
  PlaceholderElement,
} from "./elements";
import { InputSelectionPlugin } from "./input-selection-plugin";
import { LayerParagraphPlugin, LayerPlugin } from "./layer-plugin";
import { linkAttributes } from "./links";
import { HeldInputPlugin } from "./outside-write";
import { PassagePlugin } from "./passage-plugin";
import { ContentSchemaPlugin } from "./schema-plugin";
import { SuspendPlugin } from "./suspend";

/** Renders an AI segment. Generation, accept and regenerate come later. */
export const AiSegmentPlugin = createPlatePlugin({
  key: "ai_segment",
  node: { isElement: true, component: AiSegmentElement },
});

/**
 * A placeholder is a hint the writer replaces by typing or pasting into it:
 * the block becomes an empty paragraph (keeping its ID) and the input lands
 * there. A selection across blocks replaces the hint at either end of it the
 * same way, also when it is deleted before the input comes, as an input
 * method does. A Backspace or Delete that would join a hint to writing
 * removes the hint and leaves the writing as it is.
 */
export const PlaceholderPlugin = createPlatePlugin({
  key: "placeholder",
  node: { isElement: true, component: PlaceholderElement },
}).overrideEditor(
  ({ editor, tf: { insertText, insertData, deleteFragment, mergeNodes } }) => ({
    transforms: {
      insertText(text, options) {
        if (!options?.at) replacePlaceholders(editor);
        insertText(text, options);
      },
      insertData(data) {
        replacePlaceholders(editor);
        insertData(data);
      },
      deleteFragment(options) {
        // Deleting inside one hint edits the hint.
        if (editor.api.isAt({ blocks: true })) replacePlaceholders(editor);
        deleteFragment(options);
      },
      // Slate ends every deletion that crosses blocks by joining them here.
      mergeNodes(options) {
        const removed = removedInsteadOfJoined(editor, options?.at);
        if (removed) editor.tf.removeNodes({ at: removed });
        else mergeNodes(options);
      },
    },
  }),
);

/**
 * What goes when the block at `at` would be joined to the one before it and
 * one of the two is a placeholder: the hint if the other holds writing, or
 * else the empty block. Plate drops only some empty blocks by itself, and
 * would put the hint's words in a quote or a list item. None when the join
 * mixes no hint with anything else.
 */
function removedInsteadOfJoined(
  editor: SlateEditor,
  at: unknown,
): Path | undefined {
  if (!PointApi.isPoint(at)) return;
  const match = (node: unknown) =>
    ElementApi.isElement(node) && editor.api.isBlock(node);
  const block = editor.api.above({ at, match });
  const previous = editor.api.previous({ at, match, mode: "lowest" });
  if (!block || !previous) return;
  const isHint = ([node]: NodeEntry) => node.type === "placeholder";
  if (isHint(block) === isHint(previous)) return;
  const [hint, other] = isHint(block) ? [block, previous] : [previous, block];
  // Plate has its own rules for a horizontal rule.
  if (ElementApi.isElement(other[0]) && editor.api.isVoid(other[0])) return;
  if (NodeApi.string(other[0]) !== "") return hint[1];
  // AI text left with no block would be given a new empty one.
  const parent = editor.api.parent(other[1]);
  return parent && parent[1].length > 0 && parent[0].children.length === 1
    ? parent[1]
    : other[1];
}

/**
 * Makes the placeholder at each end of the selection an empty paragraph.
 * This has to come before the selection is deleted: Slate then joins the
 * blocks at its ends, which would put writing in a placeholder, where the
 * next key clears it, or what is left of a hint in the writing.
 */
function replacePlaceholders(editor: SlateEditor): void {
  if (!editor.selection) return;
  const [start, end] = RangeApi.edges(replacedRange(editor, editor.selection));
  editor.tf.withoutNormalizing(() => {
    for (const at of [start.path, end.path]) {
      const entry = editor.api.above({
        at,
        match: (node) =>
          ElementApi.isElement(node) && node.type === "placeholder",
      });
      if (!entry) continue;
      const [, path] = entry;
      editor.tf.setNodes({ type: "p" }, { at: path });
      const hint = editor.api.range(path);
      if (hint && RangeApi.isExpanded(hint)) editor.tf.delete({ at: hint });
    }
  });
}

/**
 * What Slate deletes for input over `selection`: one that only reaches the
 * start of a block leaves that block alone, except at the document's end.
 */
function replacedRange(editor: SlateEditor, selection: TRange): TRange {
  const last = editor.api.end([]);
  return last && PointApi.equals(RangeApi.end(selection), last)
    ? selection
    : (editor.api.unhangRange(selection) ?? selection);
}

/**
 * Reports every batch of editor changes (Slate's onChange: content or
 * selection), with or without React mounted. The session that owns the
 * editor decides what counts as a content change.
 */
const changeListeners = new WeakMap<object, Set<() => void>>();

/** Observers survive a first-save handoff to a DocumentSession, which
 * replaces the primary persistence callback. */
export function subscribeDocumentEditor(
  editor: DocumentEditor,
  listener: () => void,
) {
  let listeners = changeListeners.get(editor);
  if (!listeners) {
    listeners = new Set();
    changeListeners.set(editor, listeners);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const ChangePlugin = createSlatePlugin({
  key: "documentChange",
  options: { onChange: (): void => undefined },
}).overrideEditor(({ editor, getOptions, api: { onChange } }) => ({
  api: {
    onChange(options) {
      onChange(options);
      getOptions().onChange();
      for (const listener of changeListeners.get(editor) ?? []) listener();
    },
  },
}));

/**
 * `editor.api.node(path)` for a path with no node returns undefined, as it
 * does anyway, but without Slate first building an error message that
 * serialises the whole document. The list plugin asks for the next sibling
 * of every inserted node, so without this inserting a last node (Enter at
 * the end, or streamed AI text) cost time proportional to the document.
 */
const MissingNodePlugin = createSlatePlugin({
  key: "missingNode",
}).overrideEditor(({ editor, api: { node } }) => ({
  api: {
    node(atOrOptions, nodeOptions) {
      if (PathApi.isPath(atOrOptions) && !NodeApi.has(editor, atOrOptions)) {
        return undefined;
      }
      return node(atOrOptions, nodeOptions);
    },
  },
}));

/**
 * The schema stops at h3. Pasted h4–h6 become h3, so they stay separate
 * blocks instead of running into their neighbours.
 */
const MinorHeadingPastePlugin = createSlatePlugin({
  key: "minorHeadingPaste",
  node: { isElement: true },
  parsers: {
    html: {
      deserializer: {
        rules: [{ validNodeName: ["H4", "H5", "H6"] }],
        parse: () => ({ type: "h3" }),
      },
    },
  },
});

const blockRule = (match: string, type: string): AutoformatRule => ({
  mode: "block",
  match,
  type,
});

/** Markdown-style shortcuts, limited to what the schema can hold. */
const AUTOFORMAT_RULES: AutoformatRule[] = [
  blockRule("# ", "h1"),
  blockRule("## ", "h2"),
  blockRule("### ", "h3"),
  blockRule("> ", "blockquote"),
  {
    mode: "block",
    match: ["- ", "* "],
    // The default guard skips rules whose (default) type is already the
    // current block's, which is always "p" for these.
    allowSameTypeAbove: true,
    format: (editor) => toggleList(editor, { listStyleType: "disc" }),
  },
  {
    mode: "block",
    match: ["1. ", "1) "],
    allowSameTypeAbove: true,
    // No listRestart: numbering restarts are not content.
    format: (editor) => toggleList(editor, { listStyleType: "decimal" }),
  },
  {
    mode: "block",
    match: "---",
    allowSameTypeAbove: true,
    format: (editor) => {
      editor.tf.setNodes({ type: "hr" });
      editor.tf.insertNodes({ type: "p", children: [{ text: "" }] });
    },
  },
  { mode: "mark", match: "**", type: "bold" },
  { mode: "mark", match: "_", type: "italic" },
  { mode: "mark", match: "~~", type: "strikethrough" },
  { mode: "mark", match: "`", type: "code" },
];

/**
 * Every plugin a document editor uses. `BlockIdPlugin` must be in every
 * editor; `ContentSchemaPlugin` keeps edits inside the content schema.
 */
export const documentPlugins = [
  BlockIdPlugin,
  MissingNodePlugin,
  InputSelectionPlugin,
  LayerParagraphPlugin,
  H1Plugin,
  H2Plugin,
  H3Plugin,
  MinorHeadingPastePlugin,
  BlockquotePlugin,
  HorizontalRulePlugin.withComponent(HrElement),
  // ⌘B belongs to the workspace: it collapses the sidebar (DESIGN.md,
  // Layout). Bold stays a mark, reached with Markdown's `**`.
  BoldPlugin.configure({ shortcuts: { toggle: null } }),
  ItalicPlugin,
  StrikethroughPlugin,
  CodePlugin,
  // Flat lists on paragraphs only: no list styles on headings or quotes.
  ListPlugin.configure({ inject: { targetPlugins: ["p"] } }),
  LinkPlugin.configure({
    // What paste and typing turn into a link by themselves: external URLs
    // the schema accepts. Internal links are made explicitly.
    options: {
      // The workspace owns Command/Control+K. Explicit links still work.
      triggerFloatingLinkHotkeys: "",
      isUrl: (url) => isLinkTarget(url) && !isInternalLinkTarget(url),
    },
    node: {
      component: LinkElement,
      dangerouslyAllowAttributes: [],
      props: ({ element }) => ({ ...linkAttributes(String(element.url)) }),
    },
  }),
  AutoformatPlugin.configure({ options: { rules: AUTOFORMAT_RULES } }),
  AiSegmentPlugin,
  GeneratingSegmentPlugin,
  PlaceholderPlugin,
  PassagePlugin,
  // Layer marks are decorations: they never touch the content.
  LayerPlugin,
  ContentSchemaPlugin,
];

export { isEditorSuspended, suspendEditor } from "./suspend";

export interface DocumentEditorOptions {
  readonly readOnly?: boolean;
  /** Called after each batch of changes, content or selection. */
  readonly onChange?: () => void;
}

/**
 * Creates the editor for a stored document. Loading goes through editor
 * creation, so block IDs are filled and de-duplicated and the tree is
 * normalised into the schema before anything reads it. Never assign
 * `editor.children` directly.
 */
export function createDocumentEditor(
  value: Value,
  options: DocumentEditorOptions = {},
) {
  return createPlateEditor({
    plugins: [
      ...documentPlugins,
      ChangePlugin.configure({
        options: { onChange: options.onChange ?? (() => undefined) },
      }),
      // Last, so they wrap every other plugin's operations.
      HeldInputPlugin,
      SuspendPlugin,
    ],
    value,
    shouldNormalizeEditor: true,
    readOnly: options.readOnly ?? false,
  });
}

export type DocumentEditor = ReturnType<typeof createDocumentEditor>;
