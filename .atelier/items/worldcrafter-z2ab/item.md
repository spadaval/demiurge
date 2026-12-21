---
schema: atelier.item
schema_version: 3
id: worldcrafter-z2ab
title: Compare changed words before accepting text or keeping a rewrite
status: approved
mission: worldcrafter-b62u
labels: []
priority: medium
blocked_by:
- worldcrafter-kd6e
- worldcrafter-6i2j
implementers:
- thread:delegated-task:command%3Amcp%3A3e530b3e-8668-4109-9521-41f51e1afca7%3Adelegate-task%3Ac715e27d-a878-49a4-83ae-c0b83914640f
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T10:58:18.956Z
---

## Goal

Help a writer see the exact words added or removed without losing the original text, the proposed text or their relationships.

## Ready for review

- [x] Use one accessible comparison for changed text in story proposals, Bookkeeping summaries and Write & revise rewrites, including anchored beats with an empty excerpt. Show new material as additions and identify stale sources. Preserve whole-set Process review, per-suggestion Bookkeeping and explicit writing actions.
- [x] Test empty changes, punctuation, whitespace, combining characters, non-Latin text, repeated words and long input. Bound work on large comparisons and keep full versions readable. At phone widths and by keyboard verify additions and removals are distinguishable without color and the reviewed bytes match what the action uses.
- [x] Run `bun run check` in app.

## Scope

Presentation only. No fuzzy application, new mutation paths or editing of proposal commands. Update PRODUCT.md and DESIGN.md.

## Report

Writers can compare complete captured versions before accepting a story change,
applying a summary or keeping a rewrite. One shared comparison aligns words
without normalizing the input. It uses semantic deletion/insertion, a visible
strike-through/double-underline legend, a native disclosure with explicit Removed
and Added descriptions, and a labelled Show whitespace checkbox. Both versions
stay in normal page flow, wrap at small widths and retain repeated whitespace.
Missing sources, unchanged text and stale writing have explicit explanations.

Detailed alignment stops above 40,000 combined UTF-16 units, 2,000 word segments
per side or 250,000 matrix cells. The fallback labels both complete versions as
a replacement. Pure additions, removals and identical inputs need no matrix.
No dependency was added.

Story reviews keep captured subjects, named references, IDs, nontext fields,
canonical defaults, clearing/absence labels and their exact whole-set decision.
Bookkeeping reads its original summary from the retained review's subject, so a
whitespace-only original is not lost through the old optional previousText
presentation. Each suggestion retains its own Apply and Dismiss.

Write & revise reads the retained canonical tree and target. Anchored beats use
the ordered IDs in the captured fingerprint even when quote is empty; no current
prose is substituted. The word comparisons show the parsed wording for the
actual actions. Inline Keep uses parseTextToInlines, which joins parsed
paragraphs with spaces. Block/beat Keep uses parseTextToBlocks, and Insert uses
parseGeneratedText; those retain separate parsed paragraphs. Insert is shown as
added material, including after inline Keep. Formatting and links, including
visible link destinations, have a native disclosure. The complete unparsed draft
stays available and Copy still receives the same draft.text. Existing tryText already trims the completed model reply's
outer whitespace; this change leaves that behavior intact. The saved Request
viewer and its data are unchanged.

Mutation, ownership, expiry, retry, model calls, tool offers, action names and
approval guards are unchanged. PRODUCT.md and DESIGN.md record the presentation
and action-specific parsing differences.

Validation:

- `bun run check` in app passed on the final implementation with the requested
  TMPDIR and NODE_OPTIONS settings: TypeScript, Biome and 3,810 tests in 152
  files; zero failures.
- The five focused comparison, story-review, Bookkeeping and writing test files
  passed all 241 tests. Coverage includes empty/unchanged values, punctuation,
  repeated whitespace and words, CR/LF/TAB/NEL, nonbreaking spaces, combining
  marks, Indic and Japanese text, emoji, all three work bounds, full long
  versions, missing sources, stale captured beats and named subjects.
- Inline, block, beat-without-excerpt and new-material regressions compare the
  preview with the actual stored alternative and insertion. They keep the
  complete retained output, assert Copy's exact argument and the unchanged
  saved Request, and insert two parsed paragraphs even after inline Keep.
- The Bookkeeping regression displays two spaces and confirms Apply stores
  both while preserving notes. Story tests retain named relationships and
  distinguish a newly created empty field from a cleared existing field.
- Checked the staged diff and file scope; `git diff --cached --check` passed.

Limits: the tests use simulated models, memory/fake IndexedDB and happy-dom.
The mission lead owns Chromium trials at 320, 860 and 1,400 pixels, including
physical keyboard use and visual judgment. These have not been claimed here.
No build, server, watch, live service, deployment, delegation, independent review,
merge or push was run. No other item was changed.
