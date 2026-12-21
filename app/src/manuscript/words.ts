/** A total on visible plain writing, never on Markdown or model projections. */
export type WordCount = {
  readonly words: number;
  readonly approximate: boolean;
};

/**
 * Word-like Unicode segments. Dictionaries can differ between runtimes.
 * Construct lazily inside the guard: Segmenter may be absent, fail to construct,
 * or throw while iterating. A failed iteration must not leave a partial total.
 */
export function countWords(text: string): WordCount {
  try {
    const segmenter = new Intl.Segmenter("und", { granularity: "word" });
    let words = 0;
    for (const segment of segmenter.segment(text)) {
      if (segment.isWordLike) words++;
    }
    return { words, approximate: false };
  } catch {
    // A letter/number run with combining marks, internal apostrophes and
    // decimal separators approximates spaced writing, not dictionary words.
    const matches = text.matchAll(
      /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’][\p{L}\p{N}][\p{L}\p{M}\p{N}]*|[.,]\p{N}+)*/gu,
    );
    let words = 0;
    for (const _ of matches) words++;
    return { words, approximate: true };
  }
}
