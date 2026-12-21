/** Lossless word comparison. Bounds cover segmentation and the LCS matrix;
 * rendering the complete input remains linear when detailed work is refused. */
export const COMPARISON_LIMITS = {
  characters: 40_000,
  tokens: 2_000,
  cells: 250_000,
};
export interface ComparedText {
  text: string;
  changed: boolean;
}
export interface TextComparisonResult {
  before: ComparedText[];
  after: ComparedText[];
  fallback: "size" | "segmenter" | null;
}
// A review is optional. Loading the workspace must not require Intl.Segmenter.
function wordSegmenter() {
  if (typeof globalThis.Intl?.Segmenter !== "function") return null;
  try {
    return new Intl.Segmenter("und", { granularity: "word" });
  } catch (error) {
    // Some runtimes expose the constructor but reject the locale or options.
    if (error instanceof RangeError) return null;
    throw error;
  }
}

function tokens(text: string, segmenter: Intl.Segmenter): string[] | null {
  const out: string[] = [];
  for (const part of segmenter.segment(text)) {
    if (out.length === COMPARISON_LIMITS.tokens) return null;
    out.push(part.segment);
  }
  return out;
}
function append(out: ComparedText[], text: string, changed: boolean) {
  if (!text) return;
  const last = out.at(-1);
  if (last?.changed === changed) last.text += text;
  else out.push({ text, changed });
}
export function compareText(
  before: string,
  after: string,
): TextComparisonResult {
  const full = (
    changed: boolean,
    fallback: TextComparisonResult["fallback"] = null,
  ): TextComparisonResult => ({
    before: before ? [{ text: before, changed }] : [],
    after: after ? [{ text: after, changed }] : [],
    fallback,
  });
  if (before === after) return full(false);
  if (!before || !after) return full(true);
  if (before.length + after.length > COMPARISON_LIMITS.characters)
    return full(true, "size");
  const segmenter = wordSegmenter();
  if (!segmenter) return full(true, "segmenter");
  const a = tokens(before, segmenter),
    b = tokens(after, segmenter);
  if (!a || !b) return full(true, "size");
  let start = 0,
    end = 0;
  while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++;
  while (
    end < Math.min(a.length, b.length) - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  const m = a.length - start - end,
    n = b.length - start - end;
  if ((m + 1) * (n + 1) > COMPARISON_LIMITS.cells) return full(true, "size");
  const width = n + 1;
  const lcs = new Uint16Array((m + 1) * width);
  for (let i = m - 1; i >= 0; i--)
    for (let j = n - 1; j >= 0; j--)
      lcs[i * width + j] =
        a[start + i] === b[start + j]
          ? 1 + (lcs[(i + 1) * width + j + 1] ?? 0)
          : Math.max(
              lcs[(i + 1) * width + j] ?? 0,
              lcs[i * width + j + 1] ?? 0,
            );
  const result: TextComparisonResult = {
    before: [],
    after: [],
    fallback: null,
  };
  append(result.before, a.slice(0, start).join(""), false);
  append(result.after, b.slice(0, start).join(""), false);
  let i = 0,
    j = 0;
  while (i < m || j < n) {
    if (i < m && j < n && a[start + i] === b[start + j]) {
      append(result.before, a[start + i++] ?? "", false);
      append(result.after, b[start + j++] ?? "", false);
    } else if (
      i < m &&
      (j === n ||
        (lcs[(i + 1) * width + j] ?? 0) >= (lcs[i * width + j + 1] ?? 0))
    ) {
      append(result.before, a[start + i++] ?? "", true);
    } else append(result.after, b[start + j++] ?? "", true);
  }
  append(result.before, a.slice(a.length - end).join(""), false);
  append(result.after, b.slice(b.length - end).join(""), false);
  return result;
}

/** Explicit code points distinguish CR/LF, tabs, nonbreaking and repeated spaces. */
export function visibleWhitespace(text: string) {
  return text.replace(/[\s\u0085]/gu, (c) => {
    if (c === " ") return "·";
    if (c === "\n") return "[LF]\n";
    if (c === "\r") return "[CR]";
    if (c === "\t") return "[TAB]";
    return `[U+${c.codePointAt(0)?.toString(16).toUpperCase().padStart(4, "0")}]`;
  });
}
