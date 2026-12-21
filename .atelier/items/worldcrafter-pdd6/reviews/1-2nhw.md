---
schema: atelier.review
schema_version: 3
round: 1
commit: 6e1c0dadfba8aad647c30e9f3f3ab412b2bd3890
reviewers:
- thread:delegated-task:command%3Amcp%3A20bc2067-062f-41d5-b5e3-b387e27358dd%3Adelegate-task%3A67931983-642c-4122-ae4d-e2898e3bb921
model: null
verdict: approve
created_at: 2026-12-21T19:28:52.430Z
---

## Summary

- **Complexity:** low — adds two focused pure modules (`app/src/manuscript/projection.ts` and `app/src/manuscript/words.ts`), one narrow body entry point in `app/src/content/markdown.ts`, contract documentation, and unit/integration tests with no new state or side effects.
- **Value:** high — the mission outcome requires Find, manuscript word counts, and readable Markdown export to share one visible prose view without counting Markdown syntax or leaking closed private notes and unfinished generation.
- **Risk of merging it:** low — purely additive changes; standalone `exportReadableMarkdown`, `projectPlain`, `projectProse`, `projectAddressable`, `exportMarkdown`, model/query `wordCount`, and world-file backup behavior are unchanged.

The value clearly outweighs the cost and the scope matches the goal and `worldcrafter-ey1n` `decisions.md` §2; no `Shrink:` or `Reject:` finding is warranted.

### What was checked and how

- Read the full diff `master...6e1c0dadfba8aad647c30e9f3f3ab412b2bd3890` across all 10 changed files (`app/src/manuscript/{projection.ts,projection.test.ts,words.ts,words.test.ts,saved-view.test.ts}`, `app/src/content/markdown.ts`, `app/src/app/passages.test.ts`, `docs/rebuild/{manuscript-projection.md,saved-writing.md}`, and `.atelier/items/worldcrafter-pdd6/item.md`), along with surrounding contracts in `app/src/content/{schema,projections,writer-notes}.ts`, `app/src/manuscript/saved-view.ts`, `app/src/app/passages-model.ts`, `app/src/editor/ai-segment.ts`, `app/src/generate/generator.ts`, and `.atelier/missions/worldcrafter-ey1n/{mission,decisions}.md`.
- Verified every Done-when line against both code and tests:
  - Ten-word fixture in `decisions.md` §2: `projectManuscript` returns exact plain text, shifted Markdown (`## Storm season`, quote, `---`, linked noun + italic verb, ready segment; placeholder dropped), `count: { words: 10, approximate: false }`, and `complete: true`. Lists, marks, code, and link URLs add zero words.
  - Closed inline `[[...]]` notes: `cutInlines` applies `writerNoteCuts` once across marked leaves and links using original UTF-16 block offsets, maintaining Slate-normalized inline invariants (`validateDocument` passes on every transformed tree). `He stopped. [[check the date]] Rain fell.` split across bold and a link projects to `He stopped. Rain fell.` (4 words) with no private text or orphaned link destination on both counting paths; unclosed `[[check the date` stays literal (5 words); note-only paragraphs emit empty plain text/Markdown and 0 words. Both link edges and all 2,460 baseline placements (945 dropped links, 57 whitespace-only remnants) pass. Scene, article, and loose draft bodies share the same projection on memory and fake IndexedDB without altering `exportWorld` or standalone `exportReadableMarkdown`.
  - Generation and active alternatives: `generating` segments (including empty ones and those containing dividers) are replaced with empty placeholders to preserve list-numbering resets while omitting unfinished words and reporting `complete: false` with `incompleteSegmentIds`. Ready and writer-stopped segments survive; switching/restoring active passage alternatives omits inactive text and sidecar labels; dividers survive at 0 words (`---\n`); invalid trees return `invalid_content`.
  - Heading shifting: `exportReadableMarkdownBody` shifts real `h1`–`h3` by depth `1 | 2 | 3` capped at level 6 without altering escaped heading-like prose, rules, or standalone `exportReadableMarkdown`.
  - Unicode word boundaries, fallback, and source maps: `countWords` lazily constructs `Intl.Segmenter("und", { granularity: "word" })` inside `try/catch` and falls back to a Unicode letter/number run regex returning `approximate: true` when Segmenter is absent or throws during construction, `segment()`, or iteration (including fresh-process imports). `plain.map` preserves UTF-16 block offsets across decomposed accents, emoji, multi-leaf links, and note cuts.
  - Documentation: `docs/rebuild/manuscript-projection.md` documents the APIs, exclusions, examples, fallback behavior, dictionary variation, source-map contract, and verification boundary.
- Ran independent Bun edge-case probes covering note-only headings, notes spanning adjacent links, blockquotes with soft line breaks, empty documents, empty/divider-only generating segments, `code`-marked consumed links, and fallback regex behavior across multilingual/punctuation inputs.
- Independently ran `NODE_OPTIONS=--max-old-space-size=4096 bun run check` in `app`: `tsc --noEmit` passed, Biome checked 439 files with 0 issues, and `bun test` passed 3,971 tests across 159 files (0 failures).

### What could not be checked

- Real browser `Intl.Segmenter` dictionary behavior (tests run in Bun/JSC).
- Workspace freshness, live editor overlays, download container headings/delivery, and UI approximate-count labels (out of scope and owned by downstream items).

## Finding 1: Useful: Consumed link whitespace remnants retain code marks as inline code spans

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 8cc9ffaf and verified in 2-t00s. All 228 whitespace and mark cases passed in Chromium on merged master.

In `app/src/manuscript/projection.ts:110-115`, when a writer note consumes all non-whitespace text of a link label, the surviving whitespace leaves are copied into `out` with their original marks intact:

```ts
if (!leaves.some((leaf) => /\S/.test(leaf.text))) {
  // A consumed label must lose its destination. Retain any whitespace as
  // ordinary text, or dropping the link could join the words on its sides.
  for (const leaf of leaves) appendText(out, leaf);
  continue;
}
```

If the consumed link leaf carried `code: true`—for example:

```ts
projectManuscript([{
  type: "p",
  id: "a",
  children: [
    { text: "He [[private" },
    { type: "a", url: "private-destination", children: [{ text: " reminder]] ", code: true }] },
    { text: "stopped." },
  ],
}])
```

`plain.text` is `"He stopped."` (2 words) and the destination is dropped, but `markdown` becomes ``"He` `stopped.\n"`` instead of `"He stopped.\n"`. The existing whitespace-remnant tests (`app/src/manuscript/projection.test.ts:185-197` and line `393`) only used `italic: true`, which passed because `readableLeaves` in `app/src/content/markdown.ts:343-353` strips toggle marks from whitespace-only leaves while leaving `code: true` untouched.

Replacing `appendText(out, leaf)` with `appendText(out, { text: leaf.text })` makes the whitespace remnant genuinely ordinary unmarked text as documented in `docs/rebuild/manuscript-projection.md`, while still allowing `readableLeaves` to bridge shared toggle marks across neighboring leaves.
