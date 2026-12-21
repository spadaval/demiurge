---
schema: atelier.review
schema_version: 3
round: 2
commit: 455958a61e134e2995ba9e20026115975018947f
reviewers:
- thread:delegated-task:command%3Amcp%3Abe3a45a4-5ff8-4a08-a969-f33084e009f0%3Adelegate-task%3A66bd7ed3-d016-4b2e-9014-9f193be4cd3f
model: null
verdict: approve
created_at: 2026-12-21T16:00:54.877Z
---

## Summary

Reviewed the round 2 commit (`462fac14`) and the full diff `master...455958a61e134e2995ba9e20026115975018947f` (18 files) against the item brief, round 1 review (`1-l259.md`), `PRODUCT.md`, and `DESIGN.md`.

What was checked and how:
- **Startup without `Intl.Segmenter` (`app/src/app/compare-text.ts`, `app/src/app/compare-text.test.ts`):** Verified `Intl.Segmenter("und", { granularity: "word" })` is no longer constructed at module load. It is only requested lazily in `wordSegmenter()` when two differing, non-empty strings fall within the character limit. Verified in fresh Bun processes with `delete Intl.Segmenter` that `compare-text.ts`, `text-comparison.tsx`, `story-review.tsx`, `bookkeeping.tsx`, `writing-comparison.tsx`, `writing-tools.tsx`, and `router.tsx` import without error, and that both `delete Intl.Segmenter` and a constructor throwing `RangeError` degrade cleanly without breaking pure additions, pure removals, or identical-text comparisons. Confirmed the only other `Intl.Segmenter` usage in `app/src/` (`firstMessageTitle` in `app/src/talk/scope.ts`) is pre-existing and not invoked at module import.
- **Unavailable segmenter vs. size limit (`app/src/app/compare-text.ts`, `app/src/app/text-comparison.tsx`):** Verified `TextComparisonResult.fallback` separates `"size"` (above 40,000 combined UTF-16 units, 2,000 tokens per side, or 250,000 matrix cells) from `"segmenter"` (missing `Intl.Segmenter` or `RangeError` from its constructor) and `null`. Rendered `TextComparison` under happy-dom with `delete Intl.Segmenter` and confirmed it displays `"This browser cannot compare individual words. The complete before and after versions are marked as a replacement."`, distinct from `"Detailed comparison omitted for a large change. The complete before and after versions are marked as a replacement."`, while keeping both complete versions inside `<del>` and `<ins>`, working `Show whitespace`, and the `Read additions and removals` disclosure.
- **Absent vs. empty fields (`app/src/app/story-review.tsx`, `app/src/app/story-review.app.test.tsx`, `app/src/agent/proposal-plan.ts`):** Traced all `(before[key], next)` combinations for story effects. Presence-only transitions (`Not set` -> `""` on `Create`, and `""` -> `Not set (removed)`) now take the scalar `<Value>` branch so `Create actor: Guild` shows `Not set` / `Empty text` with no `No text changes.` notice and no `(cleared)` suffix. Non-empty creations, clears (`"old"` -> `""`), removals (`"old"` -> removed), whitespace-only strings (truthy in JS), and text updates remain on `TextComparison`, and reference/nontext fields stay on `<Value>`.
- **Full-version accessibility & action parity (`app/src/app/text-comparison.tsx`, `app/src/app/text-comparison.css`, `app/src/app/writing-comparison.tsx`, `app/src/app/bookkeeping.tsx`):** Verified neither version is truncated on any path (including both fallbacks), stacked single-column layout (`minmax(0, 1fr)`) with `white-space: break-spaces` and `overflow-wrap: anywhere`, semantic `<del>`/`<ins>` paired with non-color strike-through/double-underline styling, `aria-labelledby` legend, labelled `<section aria-label=...>` regions for both versions, native `Read additions and removals` `<details>` disclosure, labelled `Show whitespace` checkbox updating both views and descriptions, `:focus-visible` outlines, and 44px narrow/coarse targets. Re-checked `Bookkeeping` (`review.subject.currentSummary`, `stale={isStale}`, per-suggestion Apply/Dismiss) and `WritingComparison` (captured `draft.tree` and beat anchor IDs with empty quote, `parseTextToInlines` vs `parseTextToBlocks`/`parseGeneratedText`, Insert as new material, formatting/link destinations disclosure, raw output/Copy parity).
- **Docs & automated checks:** Verified `PRODUCT.md` and `DESIGN.md` match the final behavior (including unavailable-segmenter fallback and absent-vs-empty field labels). Ran `git diff --check master...455958a61e134e2995ba9e20026115975018947f` (clean), the five focused test files (243 pass, 0 fail), and `NODE_OPTIONS="--max-old-space-size=4096" bun run check` in `app/` (`tsc --noEmit`, `biome check` across 424 files, and `bun test`: 3,812 pass, 0 fail across 152 files).

What could not be checked here:
- Live Chromium viewport rendering at 320px/860px/1,400px, Safari, physical keyboard navigation, and screen-reader announcements (DOM checks here ran under happy-dom).

No findings. Ready to approve.
