/**
 * A block's inline children as one run of text with formatting: its text, a
 * slice of it and a splice into it, each in the schema's normalised form.
 */
import { type Inline, sameMarks, type Text } from "./schema";

/** Plain UTF-16 text of an inline array (including link label text). */
export function inlinesText(inlines: readonly Inline[]): string {
  let out = "";
  for (const node of inlines) {
    if ("type" in node) {
      for (const leaf of node.children) out += leaf.text;
    } else {
      out += node.text;
    }
  }
  return out;
}

function cleanTextLeaf(leaf: Text): Text {
  const out: Text = { text: leaf.text };
  if (leaf.bold) out.bold = true;
  if (leaf.italic) out.italic = true;
  if (leaf.strikethrough) out.strikethrough = true;
  if (leaf.code) out.code = true;
  return out;
}

/**
 * Normalises inline children into the exact canonical form `validateDocument`
 * requires: merges adjacent same-mark leaves, strips stray empty leaves, and
 * ensures every link has text on both sides and non-empty normalised leaves.
 */
export function normalizeInlines(inlines: readonly Inline[]): Inline[] {
  const out: Inline[] = [];
  const pushText = (raw: Text) => {
    if (raw.text === "") return;
    const leaf = cleanTextLeaf(raw);
    if (leaf.code && leaf.text.includes("\n")) {
      leaf.text = leaf.text.replace(/\n/g, " ");
    }
    const last = out.at(-1);
    if (last && !("type" in last) && last.text === "") {
      out[out.length - 1] = leaf;
    } else if (last && !("type" in last) && sameMarks(last, leaf)) {
      out[out.length - 1] = { ...last, text: last.text + leaf.text };
    } else {
      out.push(leaf);
    }
  };

  for (const part of inlines) {
    if (!("type" in part)) {
      pushText(part);
      continue;
    }
    const linkLeaves: Text[] = [];
    for (const child of part.children) {
      if (child.text === "") continue;
      const leaf = cleanTextLeaf(child);
      if (leaf.code && leaf.text.includes("\n")) {
        leaf.text = leaf.text.replace(/\n/g, " ");
      }
      const prev = linkLeaves.at(-1);
      if (prev && sameMarks(prev, leaf)) {
        linkLeaves[linkLeaves.length - 1] = {
          ...prev,
          text: prev.text + leaf.text,
        };
      } else {
        linkLeaves.push(leaf);
      }
    }
    if (linkLeaves.length === 0) continue;
    if (out.length === 0 || "type" in (out.at(-1) as Inline)) {
      out.push({ text: "" });
    }
    out.push({ type: "a", url: part.url, children: linkLeaves });
  }

  if (out.length === 0 || "type" in (out.at(-1) as Inline)) {
    out.push({ text: "" });
  }
  return out;
}

/**
 * Extracts a formatting-preserving slice `[start, end)` from `inlines`.
 * Preserves bold, italic, strikethrough, code marks and inline links.
 */
export function sliceInlines(
  inlines: readonly Inline[],
  start: number,
  end: number,
): Inline[] {
  if (end <= start) return [{ text: "" }];
  const parts: Inline[] = [];
  let offset = 0;

  for (const node of inlines) {
    if (!("type" in node)) {
      const len = node.text.length;
      const nodeEnd = offset + len;
      if (nodeEnd > start && offset < end) {
        const from = Math.max(0, start - offset);
        const to = Math.min(len, end - offset);
        if (to > from) {
          parts.push(
            cleanTextLeaf({ ...node, text: node.text.slice(from, to) }),
          );
        }
      }
      offset = nodeEnd;
    } else {
      const linkLeaves: Text[] = [];
      for (const leaf of node.children) {
        const len = leaf.text.length;
        const leafEnd = offset + len;
        if (leafEnd > start && offset < end) {
          const from = Math.max(0, start - offset);
          const to = Math.min(len, end - offset);
          if (to > from) {
            linkLeaves.push(
              cleanTextLeaf({ ...leaf, text: leaf.text.slice(from, to) }),
            );
          }
        }
        offset = leafEnd;
      }
      if (linkLeaves.length > 0) {
        parts.push({ type: "a", url: node.url, children: linkLeaves });
      }
    }
  }

  return normalizeInlines(parts);
}

/**
 * Splices `replacement` in place of `[start, end)` inside `inlines`, keeping
 * all formatting before, inside, and after the span intact and schema-valid.
 */
export function spliceInlines(
  inlines: readonly Inline[],
  start: number,
  end: number,
  replacement: readonly Inline[],
): Inline[] {
  const total = inlinesText(inlines).length;
  const before = start > 0 ? sliceInlines(inlines, 0, start) : [];
  const after = end < total ? sliceInlines(inlines, end, total) : [];
  return normalizeInlines([...before, ...replacement, ...after]);
}
