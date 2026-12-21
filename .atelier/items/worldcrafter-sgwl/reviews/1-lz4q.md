---
schema: atelier.review
schema_version: 3
round: 1
commit: ebae3010a034ce1a5eb601a5bc0596ec1ae2750c
reviewers:
- thread:delegated-task:command%3Amcp%3A73632dff-ca4f-4bff-af72-4c9328165b84%3Adelegate-task%3Afc4388aa-ce00-482c-8d46-39f7a0e51eec
model: null
verdict: changes
created_at: 2026-12-21T23:18:02.860Z
---

## Summary

Checked the full `master...ebae3010a034ce1a5eb601a5bc0596ec1ae2750c` diff across `app/src/find/text.ts`, `app/src/find/text.test.ts`, `app/src/workspace/find.ts`, `app/src/workspace/find.test.ts`, `app/src/workspace/writing-metadata.ts`, `app/src/workspace/writing.ts`, `app/src/app/writing-metadata.ts`, `app/src/app/services.ts`, `app/src/app/hooks.tsx`, the five draft stores (`title-drafts.ts`, `manuscript-pages.ts`, `manuscript-plan-drafts.ts`, `articles.ts`, `folders.ts`), `docs/rebuild/find.md`, and `docs/rebuild/workspace-writing.md`, against the item Goal, Scope, Done when list, `decisions.md`, and the shared `saved-view.ts` / `projection.ts` / `article-drafts.ts` / sheet callers.

Verified locally:
- `atelier check` and `git diff --check master...ebae3010a034ce1a5eb601a5bc0596ec1ae2750c` pass.
- `NODE_OPTIONS=--max-old-space-size=4096 bunx tsc --noEmit` and `bun run lint` (`biome check`, 461 files) pass cleanly (default Node heap OOMs during `tsc --noEmit`, matching the report).
- `bun test src/find/ src/workspace/find.test.ts src/workspace/writing.test.ts src/app/manuscript-titles.app.test.tsx src/manuscript/`: 319 pass, 0 fail, 17,450 assertions across 8 files, including the 27 new Find tests and the 1,000-scene / million-word scale run (310.3 ms shared load, 6.0 ms first common, 1.8 ms first rare, 60.9 ms for 20 common+rare pairs, 73.7 ms for 20 edits+queries, 1 coherent read total, 0 reads added by queries/typing).
- Ran targeted `bun -e` checks across all Unicode code points and NFC combining pairs against `FindText.first` and `FindText.extract`, reproducing two bugs on the `FindText.direct` fast path and one edge case in `extract()`.
- Did not run the full 167-file test suite or browser/UI checks (the dialog belongs to `worldcrafter-b8lv`, and the report already scopes limits to service tests and local Bun runs).

- **Complexity:** medium — adds `FindText` (`src/find/text.ts`), `createFind` (`src/workspace/find.ts`), and noncreating metadata peek/change hooks feeding `WritingPage.metadata`, with a documented contract (`docs/rebuild/find.md`) that `worldcrafter-b8lv` builds on.
- **Value:** high — delivers the full in-memory search, privacy boundary, ranking, bounded extraction, pagination, and checked activation needed for the mission's Find outcome without adding storage scans or indexes.
- **Risk of merging it:** medium — `FindText` is the offset/highlight contract for the upcoming Find dialog; while it writes no durable state and leaves counts/download invariants intact, wrong match offsets or split graphemes would silently mis-highlight text in the dialog.

The value justifies the complexity and risk; scope is tight and no reduction is needed, but one `fix now` finding in `FindText` should be resolved before merge.

## Finding 1: Important: FindText's direct fast path splits multi-unit graphemes and shifts offsets when İ cancels a lowercase NFC contraction

Recommendation: fix now

In `app/src/find/text.ts` (lines 24–32), `FindText` takes a direct UTF-16 offset fast path whenever `nfc === original && this.folded.length === nfc.length`:

```ts
const nfc = original.normalize("NFC");
this.direct = nfc === original && this.folded.length === nfc.length;
...
if (this.direct) return { start: at, end: at + query.length };
```

This fails in two concrete cases, both directly reproduced with `bun -e` against `FindText`:

1. **Shifted/wrong match and highlight offsets when expansion and contraction cancel:** Equal total length does not guarantee 1-to-1 UTF-16 offsets. `İ` (`U+0130`) is already NFC and expands from 1 to 2 code units (`i\u0307`) under `.toLowerCase()`, while five NFC uppercase+combining pairs contract from 2 to 1 code unit under `.toLowerCase().normalize("NFC")` (`H\u0331` → `ẖ`, `J\u030C` → `ǰ`, `T\u0308` → `ẗ`, `W\u030A` → `ẘ`, `Y\u030A` → `ẙ`). When both appear in the same NFC field, `this.direct` becomes `true`:
   - `new FindText("İ abc J\u030C").first(fold("abc"))` returns `{ start: 3, end: 6 }`, slicing `"bc "` instead of `"abc"`; `extract()` highlights `"bc "` and `hit.block` maps to the shifted offset.
   - `new FindText("İ abc J\u030C").first(fold("ǰ"))` returns `{ start: 7, end: 8 }` (only `"\u030C"`, splitting `J\u030C`); searching `fold("i\u0307")` returns `{ start: 0, end: 2 }` (`"İ "`).

2. **Splitting multi-unit graphemes in `match` and `extract.matches` on normal NFC text:** On the non-direct path (`text.ts:38–56`), `boundary()` expands `start` and `end` to full `Intl.Segmenter` grapheme boundaries. On the `direct` path (`text.ts:32`), `first()` returns raw `{ start: at, end: at + query.length }` without snapping to grapheme boundaries. In normal NFC prose:
   - `new FindText("Say 👋🏽 hello").first(fold("👋"))` returns `{ start: 4, end: 6 }`, splitting the skin-tone emoji into `<mark>👋</mark>🏽`.
   - `new FindText("Heart ❤️‍🔥 burn").first(fold("🔥"))` returns `{ start: 9, end: 11 }` and `new FindText("👩‍🚀").first(fold("🚀"))` returns `{ start: 3, end: 5 }`, splitting the ZWJ emoji sequence.
   - `new FindText("Name x\u0301 here").first(fold("x"))` (already NFC) returns `{ start: 5, end: 6 }` (`"x"` alone, detaching `"\u0301"` outside `<mark>`), whereas the same cluster in `"Name a\u0301x\u0301 here"` (where `a\u0301` forces `direct = false`) returns `{ start: 7, end: 9 }` (`"x\u0301"`). The same split happens on `"\u00E0\u0315"` (the NFC form of the `text.test.ts:13` case) when searching `"à"`.

This breaks the `decisions.md` and `docs/rebuild/find.md` extract/highlight contract ("without splitting a character or highlighting an unrelated offset") that `worldcrafter-b8lv` renders directly as text slices and `<mark>` ranges.

Exclude `"\u0130"` from `this.direct` (a scan over all Unicode code points confirms `U+0130` is the only NFC code point that expands under `.toLowerCase()`), and snap `direct` match endpoints to grapheme boundaries via `segments.containing(at)` and `segments.containing(at + query.length - 1)`. (On the 1,000-scene fixture, `segments.containing` takes ~6 ms total across 1,000 matches, or can be kept off the scan loop by computing offsets only for the paginated slice.) Add regression tests in `app/src/find/text.test.ts` for `"İ abc J\u030C"` and for grapheme-preserving match/extract ranges on NFC emoji sequences and combining clusters.

## Finding 2: Useful: extract() can omit a short match when a very long grapheme overlaps the leading context window

Recommendation: defer
Dropped by mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891: Fixed in 6bffc5d6. A long preceding grapheme can no longer crowd a short match out of the extract. The 36 original highlight cases passed in Bun and Chromium on the merged app.

In `app/src/find/text.ts` (lines 71–76), `extract()` chooses `start` up to 60 UTF-16 units before `match.start`, only resets `start` to `match.start` when `match.start >= start + 240`, and then snaps `end` back to `segments.containing(Math.min(length, start + 240))?.index`.

If an oversized (>180-unit) grapheme overlaps `match.start - 60` so `start` lands just under 240 units before `match.start` and the matched grapheme straddles `start + 240` (for example, `"a" + "\u0301".repeat(200) + " ".repeat(38) + "𐐀"` matched on `"𐐨"` at `239..241`), `match.start >= start + 240` is false (`239 < 240`), `end` snaps back to `239`, and `extract()` returns 239 units of preceding text with `matches: []` instead of starting at `match.start` to show `"𐐀"`. Computing `end` and resetting `start` to `segments.containing(match.start)?.index ?? match.start` whenever `end <= match.start` would keep the match visible in that case too, though it requires a pathological >180-unit grapheme and will not happen in normal writing.
