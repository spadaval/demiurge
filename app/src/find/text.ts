/** Literal Unicode matching with offsets into the original visible text. */
export const fold = (text: string) =>
  text.normalize("NFC").toLowerCase().replaceAll("ς", "σ").normalize("NFC");
export const supportsFindText = () => typeof Intl.Segmenter === "function";
let segmenter: Intl.Segmenter | null = null;
const graphemes = () => {
  if (!supportsFindText()) return null;
  segmenter ??= new Intl.Segmenter("und", { granularity: "grapheme" });
  return segmenter;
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
    this.direct = nfc === original && this.folded.length === nfc.length;
  }
  first(query: string): TextMatch | null {
    const at = this.folded.indexOf(query);
    if (at < 0) return null;
    if (this.direct) return { start: at, end: at + query.length };
    // Find original grapheme boundaries with logarithmic prefix checks. A
    // single decomposed accent must not allocate a character-sized index for
    // a whole manuscript. Prefixes end on graphemes, so NFC stays coherent.
    const segments = graphemes()?.segment(this.original);
    if (!segments) return null;
    const boundary = (offset: number, end: boolean) => {
      let low = 0,
        high = this.original.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        const part = segments.containing(mid);
        if (!part) break;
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
    const segments = graphemes()?.segment(this.original);
    if (!segments)
      return {
        text: "",
        start: match.start,
        before: match.start > 0,
        after: true,
        matches: [],
      };
    let start = segments.containing(Math.max(0, match.start - 60))?.index ?? 0;
    if (match.start >= start + 240)
      start = segments.containing(match.start)?.index ?? match.start;
    const limit = Math.min(this.original.length, start + 240);
    const boundary = segments.containing(limit);
    const end = boundary?.index ?? limit;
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
