/**
 * Edits to a document by block ID, as a model asks for them
 * (docs/rebuild/data-model-boundaries.md, Boundary 3): replace a block's text,
 * insert paragraphs after a block, delete a block.
 *
 * The document is rebuilt from its blocks, never changed through the editor,
 * so a deletion ends exactly at the blocks it names, inside an AI segment or
 * beside one. A block that isn't named comes out as the same object.
 *
 * - A replaced block keeps its ID, type and list place. Old and new text are
 *   compared word by word: words in both keep their marks and links. New
 *   words take the marks around them, and whatever emphasis or links the new
 *   text itself writes (`generated-text.ts`).
 * - Writer notes (`[[ ]]`) were never shown to the model. They stay where they
 *   were among the words, and a deleted block that holds some keeps them and
 *   nothing else.
 * - Inserted text is paragraphs. After the last block of an AI segment it goes
 *   after the segment, not into it.
 */
import { err, ok, type Result } from "neverthrow";
import { parseGeneratedText } from "./generated-text";
import {
  inlinesText,
  normalizeInlines,
  sliceInlines,
  spliceInlines,
} from "./inlines";
import {
  type AddressableBlock,
  addressableBlocks,
  withoutRanges,
} from "./projections";
import {
  type Block,
  type ContentDocument,
  type HorizontalRule,
  type Inline,
  isLinkTarget,
  type Link,
  MARKS,
  type Paragraph,
  type Text,
  type TopBlock,
  validateDocument,
} from "./schema";
import { type TextRange, writerNoteCuts, writerNotes } from "./writer-notes";

export interface BlockEdits {
  readonly replace: readonly {
    readonly block: string;
    readonly text: string;
  }[];
  readonly insert: readonly {
    /** The block it goes after; null for the start of the document. */
    readonly after: string | null;
    readonly text: string;
  }[];
  readonly delete: readonly string[];
}

/** One splice of a block's whole text, at an offset in the text before any. */
export interface TextSplice {
  readonly offset: number;
  readonly removed: number;
  readonly inserted: string;
}

export interface EditedDocument {
  readonly document: ContentDocument;
  /** Blocks whose text changed, with what changed, in order. */
  readonly changed: ReadonlyMap<string, readonly TextSplice[]>;
  /** New blocks, in document order, and the block each was asked to follow. */
  readonly inserted: readonly {
    readonly id: string;
    readonly after: string | null;
  }[];
  /** Blocks that are gone, an AI segment left empty included. */
  readonly removed: ReadonlySet<string>;
}

type TextBlock = Exclude<Block, HorizontalRule>;

/** What a block says to a model, to tell whether it changed since. */
export function shownBlock({ block, cuts }: AddressableBlock): string {
  const children =
    cuts.length === 0
      ? block.children
      : [...cuts]
          .reverse()
          .reduce<readonly Inline[]>(
            (inlines, { start, end }) => spliceInlines(inlines, start, end, []),
            block.children,
          );
  const { id: _, ...rest } = block;
  return JSON.stringify({ ...rest, children });
}

/**
 * Applies `edits`, all or none. `newId` gives an inserted block its ID. A
 * failure says what to change, for the model.
 */
export function editBlocks(
  document: ContentDocument,
  edits: BlockEdits,
  newId: () => string,
): Result<EditedDocument, string> {
  const shown = new Map(
    addressableBlocks(document).map((entry) => [entry.block.id, entry]),
  );
  const replacing = new Map<string, string>();
  const deleting = new Set(edits.delete);
  const inserting = new Map<string | null, string[]>();
  for (const { block, text } of edits.replace) {
    if (replacing.has(block)) return err(`${block} is replaced twice.`);
    if (deleting.has(block))
      return err(`${block} is both replaced and deleted.`);
    replacing.set(block, text);
  }
  for (const { after, text } of edits.insert)
    inserting.set(after, [...(inserting.get(after) ?? []), text]);
  for (const id of [...replacing.keys(), ...deleting, ...inserting.keys()]) {
    if (id === null) continue;
    const entry = shown.get(id);
    if (entry === undefined) return err(`There is no block ${id}.`);
    if (entry.block.type === "placeholder" && !inserting.has(id))
      return err(
        `${id} is a placeholder, a hint only the writer replaces. Insert after it instead.`,
      );
  }

  const changed = new Map<string, readonly TextSplice[]>();
  const inserted: { id: string; after: string | null }[] = [];
  const removed = new Set<string>();

  const newBlocks = (after: string | null): Result<Paragraph[], string> => {
    const anchor = after === null ? undefined : shown.get(after)?.block;
    const blocks: Paragraph[] = [];
    for (const text of inserting.get(after) ?? []) {
      if (text.includes("[["))
        return err("[[ ]] holds the writer's own notes. Leave it out.");
      const paragraphs = parseLines(text, anchor);
      if (paragraphs.length === 0)
        return err("An insert needs some text in it.");
      for (const paragraph of paragraphs) {
        const id = newId();
        inserted.push({ id, after });
        blocks.push({ ...paragraph, id });
      }
    }
    return ok(blocks);
  };

  /** What becomes of one block: itself, changed, or nothing. */
  const edited = (block: Block): Result<Block | null, string> => {
    if (deleting.has(block.id)) {
      const notes = block.type === "hr" ? [] : notesOf(block);
      if (block.type === "hr" || notes.length === 0) {
        removed.add(block.id);
        return ok(null);
      }
      const text = inlinesText(block.children);
      changed.set(block.id, onlyNotes(text, notes));
      return ok({ ...block, children: joinNotes(block.children, notes) });
    }
    const text = replacing.get(block.id);
    if (text === undefined) return ok(block);
    if (block.type === "hr")
      return err(`${block.id} is a rule with no text. Delete it instead.`);
    return replaceText(block, text).map(({ children, splices }) => {
      if (splices.length === 0) return block;
      changed.set(block.id, splices);
      return { ...block, children };
    });
  };

  const start = newBlocks(null);
  if (start.isErr()) return err(start.error);
  const next: TopBlock[] = [...start.value];
  for (const top of document) {
    if (top.type === "placeholder") {
      next.push(top);
    } else if (top.type === "ai_segment") {
      const touches = top.children.some(
        ({ id }) => replacing.has(id) || deleting.has(id) || inserting.has(id),
      );
      if (!touches) {
        next.push(top);
        continue;
      }
      if (top.status === "generating")
        return err("Text is being written there now. Try again once it ends.");
      const children: Block[] = [];
      let following: Paragraph[] = [];
      for (const [i, child] of top.children.entries()) {
        const result = edited(child);
        if (result.isErr()) return err(result.error);
        if (result.value) children.push(result.value);
        const added = newBlocks(child.id);
        if (added.isErr()) return err(added.error);
        if (i === top.children.length - 1) following = added.value;
        else children.push(...added.value);
      }
      if (children.length > 0) next.push({ ...top, children });
      else removed.add(top.id);
      next.push(...following);
      continue;
    } else {
      const result = edited(top);
      if (result.isErr()) return err(result.error);
      if (result.value) next.push(result.value);
    }
    const added = newBlocks(top.id);
    if (added.isErr()) return err(added.error);
    next.push(...added.value);
  }
  // An editor needs a block to type in.
  if (next.length === 0) {
    const id = newId();
    inserted.push({ id, after: null });
    next.push({ type: "p", id, children: [{ text: "" }] });
  }
  return validateDocument(next)
    .mapErr(({ reason }) => `That would break the document: ${reason}.`)
    .map((valid) => ({ document: valid, changed, inserted, removed }));
}

/** Inserted text as paragraphs. In a list, a line written as an item is one. */
function parseLines(
  text: string,
  anchor: AddressableBlock["block"] | undefined,
): Omit<Paragraph, "id">[] {
  const list =
    anchor?.type === "p" && anchor.listStyleType && anchor.indent
      ? { listStyleType: anchor.listStyleType, indent: anchor.indent }
      : null;
  return parseGeneratedText(text).map(({ type, children }) => {
    const marker = list
      ? /^(?:[-*]|\d+\.) +/.exec(inlinesText(children))
      : null;
    return marker && list
      ? {
          type,
          ...list,
          children: spliceInlines(children, 0, marker[0].length, []),
        }
      : { type, children: normalizeInlines(children) };
  });
}

// ------------------------------------------------------------------ Notes

/** The writer notes in a block, brackets included, in order. */
const notesOf = (block: TextBlock): TextRange[] =>
  writerNotes(inlinesText(block.children));

const joinNotes = (
  children: readonly Inline[],
  notes: readonly TextRange[],
): Inline[] =>
  normalizeInlines(
    notes.flatMap(({ start, end }, i) => [
      ...(i === 0 ? [] : [{ text: " " }]),
      ...sliceInlines(children, start, end),
    ]),
  );

/** The splices that leave `text` as its notes, one space between each. */
function onlyNotes(text: string, notes: readonly TextRange[]): TextSplice[] {
  const splices: TextSplice[] = [];
  let from = 0;
  for (const { start, end } of [
    ...notes,
    { start: text.length, end: text.length },
  ]) {
    const inserted = from > 0 && start < text.length ? " " : "";
    if (text.slice(from, start) !== inserted)
      splices.push({ offset: from, removed: start - from, inserted });
    from = end;
  }
  return splices;
}

// ------------------------------------------------------------------ Replacing

const MARKERS: Readonly<Record<string, RegExp>> = {
  h1: /^# +/,
  h2: /^## +/,
  h3: /^### +/,
  blockquote: /^> +/,
  disc: /^\s*- +/,
  decimal: /^\s*\d+\. +/,
};

/** A model writes back the marker it was shown (`# `, `- `); it isn't text. */
function withoutMarker(block: TextBlock, old: string, text: string): string {
  const marker =
    MARKERS[(block.type === "p" && block.listStyleType) || block.type];
  return marker === undefined || marker.test(old)
    ? text
    : text.replace(marker, "");
}

/** Text with what formatting it writes, each line of it one line. */
function parseText(text: string): Inline[] {
  return normalizeInlines(
    text
      .split(/\r\n?|\n/)
      .flatMap((line, i) => [
        ...(i === 0 ? [] : [{ text: "\n" }]),
        ...(parseGeneratedText(line)[0]?.children ?? []),
      ]),
  );
}

function replaceText(
  block: TextBlock,
  written: string,
): Result<{ children: Inline[]; splices: readonly TextSplice[] }, string> {
  const full = inlinesText(block.children);
  const cuts = writerNoteCuts(full);
  const old = withoutRanges(full, cuts);
  if (written.includes("[[") && !old.includes("[["))
    return err("[[ ]] holds the writer's own notes. Leave it out.");
  const text = withoutMarker(block, old, written.trim());
  if (text === "")
    return err(`${block.id} would be left empty. Delete it instead.`);
  if (/\n\s*\n/.test(text) && !/\n\s*\n/.test(old))
    return err(
      `A block is one paragraph. Replace ${block.id} with the first, and insert the rest after it.`,
    );
  // Characters the writer typed that would read as formatting: then the new
  // text is taken as it is, or repeating them would turn them into marks.
  const typed = parseText(old);
  const literal =
    typed.some((inline) => "type" in inline || marksOf(inline).length > 0) ||
    inlinesText(typed) !== old.trim();
  const next: Inline[] = literal ? [{ text }] : parseText(text);
  const wanted = inlinesText(next);

  const hunks = compare(tokensOf([{ text: old }]), tokensOf(next));
  // The words around a note decide which space goes with it, so where new
  // words land beside one is tried on each side; at the end always works.
  for (const side of ["after", "before"] as const) {
    const splices = placed(hunks, full, cuts, side);
    const children = apply(block.children, splices);
    const result = inlinesText(children);
    if (withoutRanges(result, writerNoteCuts(result)) === wanted)
      return ok({ children, splices: splices.map(plain) });
  }
  const splices = [
    ...cuts.map(
      ({ start, end }): Splice => ({
        offset: start,
        removed: end - start,
        inserted: [],
      }),
    ),
    ...placed(hunks, full, cuts, "after"),
  ].sort((a, b) => a.offset - b.offset);
  splices.push({
    offset: full.length,
    removed: 0,
    inserted: [{ text: " " }, ...joinNotes(block.children, notesOf(block))],
  });
  const children = apply(block.children, splices);
  const result = inlinesText(children);
  return withoutRanges(result, writerNoteCuts(result)) === wanted
    ? ok({ children, splices: splices.map(plain) })
    : err(
        `${block.id} can't say that without losing a note of the writer's. Leave [[ out.`,
      );
}

/** A splice, with the formatting the new text gives its words. */
interface Splice {
  readonly offset: number;
  readonly removed: number;
  readonly inserted: readonly Inline[];
}

const plain = ({ offset, removed, inserted }: Splice): TextSplice => ({
  offset,
  removed,
  inserted: inlinesText(inserted),
});

/** Moves changes to the shown text into the whole text, around its notes. */
function placed(
  hunks: readonly Splice[],
  full: string,
  cuts: readonly TextRange[],
  side: "before" | "after",
): Splice[] {
  /** Each shown character's place in the whole text, then its end. */
  const places: number[] = [];
  let at = 0;
  for (const cut of cuts) {
    for (; at < cut.start; at++) places.push(at);
    at = cut.end;
  }
  for (; at < full.length; at++) places.push(at);
  const end = (places.at(-1) ?? -1) + 1;
  places.push(side === "after" ? full.length : end);

  return hunks.flatMap(({ offset, removed, inserted }): Splice[] => {
    if (removed === 0) {
      const before = offset === 0 ? 0 : (places[offset - 1] as number) + 1;
      return [
        {
          offset: side === "after" ? (places[offset] as number) : before,
          removed: 0,
          inserted,
        },
      ];
    }
    const runs: {
      offset: number;
      removed: number;
      inserted: readonly Inline[];
    }[] = [];
    for (const place of places.slice(offset, offset + removed)) {
      const run = runs.at(-1);
      if (run && run.offset + run.removed === place) run.removed += 1;
      else
        runs.push({
          offset: place,
          removed: 1,
          inserted: runs.length === 0 ? inserted : [],
        });
    }
    return runs;
  });
}

/** Splices from the end back, so each offset is still the old text's. */
function apply(
  children: readonly Inline[],
  splices: readonly Splice[],
): Inline[] {
  const leaves = leavesOf(children);
  return joinLinks(
    splices.reduceRight<readonly Inline[]>(
      (inlines, { offset, removed, inserted }) =>
        spliceInlines(
          inlines,
          offset,
          offset + removed,
          dressed(inserted, leaves, offset, offset + removed),
        ),
      children,
    ),
  );
}

/** Puts a link a splice cut in two back together. */
function joinLinks(inlines: readonly Inline[]): Inline[] {
  const out: Inline[] = [];
  for (const inline of normalizeInlines(inlines)) {
    const [link, gap] = out.slice(-2);
    if (
      "type" in inline &&
      link !== undefined &&
      "type" in link &&
      link.url === inline.url &&
      gap !== undefined &&
      inlinesText([gap]) === ""
    )
      out.splice(-2, 2, {
        ...link,
        children: [...link.children, ...inline.children],
      });
    else out.push(inline);
  }
  return normalizeInlines(out);
}

interface Leaf {
  readonly start: number;
  readonly end: number;
  readonly leaf: Text;
  readonly link: {
    readonly url: string;
    readonly start: number;
    readonly end: number;
  } | null;
}

function leavesOf(children: readonly Inline[]): Leaf[] {
  const leaves: Leaf[] = [];
  let at = 0;
  for (const inline of children) {
    const start = at;
    const texts = "type" in inline ? inline.children : [inline];
    const link =
      "type" in inline
        ? { url: inline.url, start, end: start + inlinesText([inline]).length }
        : null;
    for (const leaf of texts) {
      leaves.push({ start: at, end: at + leaf.text.length, leaf, link });
      at += leaf.text.length;
    }
  }
  return leaves;
}

const marksOf = (inline: Inline) =>
  "type" in inline ? [] : MARKS.filter((mark) => inline[mark]);

/**
 * New words with the formatting of those they replace, or stand among. A link
 * holds only while some of its own words are left on both sides.
 */
function dressed(
  inserted: readonly Inline[],
  leaves: readonly Leaf[],
  start: number,
  end: number,
): Inline[] {
  const around = leaves.find((leaf) =>
    start === end
      ? leaf.start < start && end < leaf.end
      : leaf.start <= start && end <= leaf.end,
  );
  if (around === undefined) return [...inserted];
  const marks = Object.fromEntries(
    marksOf(around.leaf).map((mark) => [mark, true]),
  );
  const marked = inserted.map(
    (inline): Inline =>
      "type" in inline
        ? {
            ...inline,
            children: inline.children.map((leaf) => ({ ...marks, ...leaf })),
          }
        : { ...marks, ...inline },
  );
  const { link } = around;
  if (
    link === null ||
    start <= link.start ||
    end >= link.end ||
    !isLinkTarget(link.url) ||
    marked.some((inline) => "type" in inline)
  )
    return marked;
  const inside: Link = {
    type: "a",
    url: link.url,
    children: marked.filter((inline): inline is Text => !("type" in inline)),
  };
  return [inside];
}

// ------------------------------------------------------------------ Comparing

interface Token {
  readonly text: string;
  readonly inline: Inline;
  /** It writes its own marks or link, so it is never "the same word". */
  readonly formatted: boolean;
}

function tokensOf(inlines: readonly Inline[]): Token[] {
  return inlines.flatMap((inline) => {
    const formatted = "type" in inline || marksOf(inline).length > 0;
    // A formatted run is one piece, so a link stays one link.
    const texts = formatted
      ? [inlinesText([inline])]
      : (inlinesText([inline]).match(
          /[\p{L}\p{M}\p{N}]+|\s+|[^\p{L}\p{M}\p{N}\s]/gu,
        ) ?? []);
    return texts
      .filter((text) => text !== "")
      .map((text) => ({
        text,
        inline: formatted ? inline : { text },
        formatted,
      }));
  });
}

/** What turns `old` into `next`, as splices of `old`'s text, in order. */
function compare(old: readonly Token[], next: readonly Token[]): Splice[] {
  const kept = commonTokens(old, next);
  const splices: Splice[] = [];
  let offset = 0;
  let [i, j] = [0, 0];
  for (const [a, b] of [...kept, [old.length, next.length] as const]) {
    const removed = old.slice(i, a).reduce((n, { text }) => n + text.length, 0);
    const inserted = next.slice(j, b).map(({ inline }) => inline);
    if (removed > 0 || inserted.length > 0)
      splices.push({ offset, removed, inserted });
    offset += removed + (old[a]?.text.length ?? 0);
    [i, j] = [a + 1, b + 1];
  }
  return splices;
}

const same = (a: Token | undefined, b: Token | undefined) =>
  a !== undefined && b !== undefined && !b.formatted && a.text === b.text;

/**
 * The longest run of tokens in both, as index pairs (Hirschberg: the memory
 * is one row, so a paragraph of any length keeps all its unchanged words).
 */
function commonTokens(
  old: readonly Token[],
  next: readonly Token[],
): (readonly [number, number])[] {
  const pairs: (readonly [number, number])[] = [];
  const visit = (a0: number, a1: number, b0: number, b1: number) => {
    let [a, aEnd, b, bEnd] = [a0, a1, b0, b1];
    while (a < aEnd && b < bEnd && same(old[a], next[b]))
      pairs.push([a++, b++]);
    const tail: (readonly [number, number])[] = [];
    while (a < aEnd && b < bEnd && same(old[aEnd - 1], next[bEnd - 1]))
      tail.push([--aEnd, --bEnd]);
    if (a < aEnd && b < bEnd) {
      if (aEnd - a === 1) {
        for (let j = b; j < bEnd; j++)
          if (same(old[a], next[j])) {
            pairs.push([a, j]);
            break;
          }
      } else {
        const middle = (a + aEnd) >> 1;
        const width = bEnd - b;
        const head = new Uint32Array(width + 1);
        for (let i = a; i < middle; i++) {
          let diagonal = 0;
          for (let j = 1; j <= width; j++) {
            const above = head[j] as number;
            head[j] = same(old[i], next[b + j - 1])
              ? diagonal + 1
              : Math.max(above, head[j - 1] as number);
            diagonal = above;
          }
        }
        const foot = new Uint32Array(width + 1);
        for (let i = aEnd - 1; i >= middle; i--) {
          let diagonal = 0;
          for (let j = width - 1; j >= 0; j--) {
            const below = foot[j] as number;
            foot[j] = same(old[i], next[b + j])
              ? diagonal + 1
              : Math.max(below, foot[j + 1] as number);
            diagonal = below;
          }
        }
        let split = 0;
        let best = -1;
        for (let j = 0; j <= width; j++) {
          const length = (head[j] as number) + (foot[j] as number);
          if (length > best) [best, split] = [length, j];
        }
        visit(a, middle, b, b + split);
        visit(middle, aEnd, b + split, bEnd);
      }
    }
    pairs.push(...tail.reverse());
  };
  visit(0, old.length, 0, next.length);
  return pairs;
}
