/** Literal Unicode matching with offsets into the original visible text. */
export const fold = (text: string) =>
  text.normalize("NFC").toLowerCase().replaceAll("ς", "σ").normalize("NFC");
/** Only segmentation failures become unavailable; programming errors still surface. */
export class FindTextUnavailable extends Error {}
let broken: typeof Intl.Segmenter | undefined;
const unavailable = (): never => {
  broken = Intl.Segmenter;
  throw new FindTextUnavailable();
};
let segmenter: Intl.Segmenter | null = null;
let segmenterConstructor: typeof Intl.Segmenter | undefined;
const graphemes = (text: string) => {
  let segments: Intl.Segments;
  try {
    if (typeof Intl.Segmenter !== "function") throw new FindTextUnavailable();
    if (segmenterConstructor !== Intl.Segmenter || !segmenter) {
      segmenter = new Intl.Segmenter("und", { granularity: "grapheme" });
      segmenterConstructor = Intl.Segmenter;
    }
    segments = segmenter.segment(text);
  } catch {
    return unavailable();
  }
  return {
    containing(index: number) {
      try {
        const part = segments.containing(index);
        if (
          index >= 0 &&
          index < text.length &&
          (!part ||
            part.index > index ||
            part.index + part.segment.length <= index)
        )
          throw new FindTextUnavailable();
        return part;
      } catch {
        return unavailable();
      }
    },
  };
};
export const supportsFindText = () => {
  if (broken === Intl.Segmenter) return false;
  try {
    graphemes("a").containing(0);
    return true;
  } catch (error) {
    if (error instanceof FindTextUnavailable) return false;
    throw error;
  }
};
export type TextMatch = { readonly start: number; readonly end: number };
export interface Extract {
  readonly text: string;
  /** UTF-16 position in the full original field. No ellipses are inserted. */
  readonly start: number;
  readonly before: boolean;
  readonly after: boolean;
  /** UTF-16 ranges within text, always from the text actually displayed. */
  readonly matches: readonly TextMatch[];
}
export class FindText {
  readonly folded: string;
  private readonly direct: boolean;
  constructor(readonly original: string) {
    this.folded = fold(original);
    const nfc = original.normalize("NFC");
    // İ is the NFC lowercase expansion. Without it, equal lengths cannot
    // hide a contraction elsewhere that shifts subsequent source offsets.
    this.direct =
      nfc === original &&
      this.folded.length === nfc.length &&
      !original.includes("İ");
  }
  first(query: string): TextMatch | null {
    const at = this.folded.indexOf(query);
    if (at < 0 || !query) return null;
    const segments = graphemes(this.original);
    if (this.direct) {
      const first = segments.containing(at);
      const last = segments.containing(at + query.length - 1);
      if (!first || !last) return unavailable();
      return { start: first.index, end: last.index + last.segment.length };
    }
    // Find original grapheme boundaries with logarithmic prefix checks. A
    // single decomposed accent must not allocate a character-sized index for
    // a whole manuscript. Prefixes end on graphemes, so NFC stays coherent.
    const boundary = (offset: number, end: boolean) => {
      let low = 0,
        high = this.original.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        const part = segments.containing(mid);
        if (!part) return unavailable();
        const before = fold(this.original.slice(0, part.index)).length;
        const after = before + fold(part.segment).length;
        if (offset < before) high = part.index;
        else if (offset >= after) low = part.index + part.segment.length;
        else return part.index + (end ? part.segment.length : 0);
      }
      return low;
    };
    return {
      start: boundary(at, false),
      end: boundary(at + query.length - 1, true),
    };
  }

  extract(match: TextMatch, query: string): Extract {
    // Bound work and output around the first match, even for very long prose.
    // Include entire graphemes at the two edges (surrogates/combining/ZWJ).
    const segments = graphemes(this.original);
    let start = segments.containing(Math.max(0, match.start - 60))?.index ?? 0;
    const endOfWindow = () => {
      const limit = Math.min(this.original.length, start + 240);
      return segments.containing(limit)?.index ?? limit;
    };
    let end = endOfWindow();
    // A long preceding cluster can consume the context budget. Restart at
    // the match if no part of it fits, including a multi-unit match at 239.
    if (end <= match.start) {
      start = segments.containing(match.start)?.index ?? match.start;
      end = endOfWindow();
    }
    const text = this.original.slice(start, end);
    const matches: TextMatch[] = [];
    // At most sixteen highlights; repeated hits never grow the row unbounded.
    let from = 0;
    while (matches.length < 16 && from < text.length) {
      const rest = new FindText(text.slice(from));
      const next = rest.first(query);
      if (!next) break;
      matches.push({ start: from + next.start, end: from + next.end });
      from += Math.max(next.end, 1);
    }
    // A query longer than the extract still gets an accurate visible highlight.
    if (matches.length === 0 && match.start < end)
      matches.push({
        start: match.start - start,
        end: Math.min(match.end, end) - start,
      });
    return {
      text,
      start,
      before: start > 0,
      after: end < this.original.length,
      matches,
    };
  }
}
