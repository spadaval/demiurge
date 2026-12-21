/** Pure reader-visible bodies shared by manuscript tools and Find. */
import type { Result } from "neverthrow";
import { exportReadableMarkdownBody } from "~/content/markdown";
import {
  blockText,
  type Projection,
  SourceMap,
  type Span,
  walkBlocks,
} from "~/content/projections";
import {
  type Block,
  type ContentDocument,
  type ContentError,
  type Inline,
  sameMarks,
  type Text,
  validateDocument,
} from "~/content/schema";
import { type TextRange, writerNoteCuts } from "~/content/writer-notes";
import { countWords, type WordCount } from "./words";

export type ManuscriptProjection = {
  /** Exact matching/snippet text, with UTF-16 offsets into the original blocks. */
  readonly plain: Projection;
  readonly markdown: string;
  readonly count: WordCount;
  /** False even for an empty generating segment. Download must refuse it. */
  readonly complete: boolean;
  readonly incompleteSegmentIds: readonly string[];
};

/**
 * The active canonical tree already contains only the selected alternative.
 * Never read sidecars, open an editor, recover generation or change the input.
 * Scene, article and draft bodies use this same projection for Find. Only
 * scenes contribute to manuscript totals; ownership is the caller's concern.
 */
export function projectManuscript(
  value: unknown,
  sceneHeadingDepth: 1 | 2 | 3 = 1,
): Result<ManuscriptProjection, ContentError> {
  return validateDocument(value).andThen((document) => {
    const incompleteSegmentIds: string[] = [];
    const cutsById = new Map<string, readonly TextRange[]>();
    const prepare = (block: Block): Block => {
      const cuts = writerNoteCuts(blockText(block));
      cutsById.set(block.id, cuts);
      if (block.type === "hr") return block;
      return { ...block, children: cutInlines(block.children, cuts) };
    };
    const selected: ContentDocument = document.map((block) => {
      if (block.type === "placeholder") return block;
      if (block.type !== "ai_segment") return prepare(block);
      if (block.status === "generating") {
        incompleteSegmentIds.push(block.id);
        // Keep the numbering boundary without projecting any unfinished text.
        return { type: "placeholder", id: block.id, children: [{ text: "" }] };
      }
      return { ...block, children: block.children.map(prepare) };
    });
    const plain = plainBody(selected, cutsById);
    return exportReadableMarkdownBody(selected, sceneHeadingDepth).map(
      (markdown) => ({
        plain,
        markdown,
        count: countWords(plain.text),
        complete: incompleteSegmentIds.length === 0,
        incompleteSegmentIds,
      }),
    );
  });
}

/** Cut across marks and link boundaries using original block-text offsets. */
function cutInlines(children: Inline[], cuts: readonly TextRange[]): Inline[] {
  let offset = 0;
  let cutIndex = 0;
  const cutLeaf = (leaf: Text): Text => {
    const end = offset + leaf.text.length;
    let from = offset;
    let text = "";
    while (cutIndex < cuts.length) {
      const cut = cuts[cutIndex] as TextRange;
      if (cut.start >= end) break;
      if (cut.end <= from) {
        cutIndex++;
        continue;
      }
      text += leaf.text.slice(
        from - offset,
        Math.max(from, cut.start) - offset,
      );
      from = Math.min(end, cut.end);
      if (cut.end > end) break;
      cutIndex++;
    }
    text += leaf.text.slice(from - offset);
    offset = end;
    return { ...leaf, text };
  };
  const out: Inline[] = [];
  for (const child of children) {
    if (!("type" in child)) {
      appendText(out, cutLeaf(child));
      continue;
    }
    const leaves: Text[] = [];
    for (const leaf of child.children) appendText(leaves, cutLeaf(leaf));
    if (!leaves.some((leaf) => /\S/.test(leaf.text))) {
      // A consumed label must lose its destination. Retain any whitespace as
      // ordinary text, or dropping the link could join the words on its sides.
      for (const leaf of leaves) appendText(out, { text: leaf.text });
      continue;
    }
    if (out.length === 0 || "type" in (out.at(-1) as Inline))
      out.push({ text: "" });
    out.push({ ...child, children: leaves });
  }
  if (out.length === 0 || "type" in (out.at(-1) as Inline))
    out.push({ text: "" });
  return out;
}

/** Re-normalize newly adjacent leaves without losing marks or link padding. */
function appendText(out: Inline[], leaf: Text): void {
  if (leaf.text === "") return;
  const last = out.at(-1);
  if (last && !("type" in last) && sameMarks(last, leaf)) {
    out[out.length - 1] = { ...last, text: last.text + leaf.text };
  } else {
    out.push(leaf);
  }
}

function plainBody(
  selected: ContentDocument,
  cutsById: ReadonlyMap<string, readonly TextRange[]>,
): Projection {
  let text = "";
  const spans: Span[] = [];
  for (const step of walkBlocks(selected)) {
    if (step.kind === "placeholder") continue;
    const { block } = step;
    const visible = blockText(block);
    if (visible === "") continue;
    if (spans.length > 0) text += "\n";
    const start = text.length;
    text += visible;
    const cuts = cutsById.get(block.id) ?? [];
    spans.push({
      blockId: block.id,
      start,
      end: text.length,
      ...(cuts.length ? { cuts } : {}),
    });
  }
  return { text, map: new SourceMap(spans) };
}
