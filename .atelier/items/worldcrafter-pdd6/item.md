---
schema: atelier.item
schema_version: 3
id: worldcrafter-pdd6
title: Count written words without counting Markdown syntax
status: in_review
mission: worldcrafter-ey1n
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A20bc2067-062f-41d5-b5e3-b387e27358dd%3Adelegate-task%3A1ce9bb23-ba62-430e-b4ea-9cccf29dd2d2
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T18:42:29.209Z
---

## Goal

Turn a validated active document into the words a reader sees and a formatted body for a manuscript. Do not count syntax as writing. Search, counts and Markdown need consistent treatment of hidden text and incomplete generation.

## Ready for review

- [x] Prove ten words for the fixture in decisions.md. Test headings, quotes, rules, lists, links, placeholders, cross-mark inline notes and unclosed brackets. Verify visible linked words count once and URL text and formatting do not add words. Compare complete plain and formatted outputs.
- [x] For `He stopped. [[check the date]] Rain fell.` expect `He stopped. Rain fell.` and four words. Split the note across a bold word and a link. No private text or orphaned link destination may survive in the search text or formatted body. For `He stopped. [[check the date` keep the literal visible text and count five words. A paragraph containing only `[[check the date]]` contributes no body text and zero words. Test a note crossing each edge of a link. Preserve marks, destination and visible remnants of a partially cut label. Drop a link consumed by a note, including a whitespace-only remnant. Apply the same rule to Find text for article and draft bodies. Test both counting paths and confirm the existing document exporter still preserves the note.
- [x] Test ready, stopped and generating segments and the currently active alternative. No hidden versions, segment metadata, placeholder instructions or unfinished generated words may appear. Preserve a divider even at zero words. Report invalid content and unresolved generation explicitly.
- [x] Test the manuscript body beneath scene heading depths 1, 2 and 3. Shift h1 through h3 by that depth up to level 6 without changing escaped heading-like text or rules. Keep the existing standalone serializer unchanged.
- [x] Check accented and decomposed writing, contractions, hyphens, decimals, punctuation, emoji and a language without spaces. Test missing and throwing Intl.Segmenter at startup and use. Label fallback totals approximate. Preserve offsets or match excerpts against the exact text shown.
- [x] Document the counting rule and exclusions with examples. Verify existing readable single-document Markdown, plain and model projections are unchanged.
- [x] Run `bun run check` in app.

## Scope

A pure content projection and word counter, plus fixtures. Keep the existing general-purpose exports, model requests, story query counts, Plate data and JSON backup semantics intact. The download item owns container headings and file delivery.

## Report

### First submission

Find, manuscript counts and manuscript Markdown can now use the same visible
body without counting Markdown syntax or exposing closed writer notes.
`projectManuscript` validates the active canonical tree and returns plain
text with its original UTF-16 source map, a formatted body, a word count and
explicit generation completeness. Scene, article and loose draft bodies use
the same pure projection. Ownership and whether a page contributes to the
manuscript remain the caller's responsibility.

Closed notes are cut once across marked leaves and link boundaries using
`writerNoteCuts`. Surviving labels keep their marks and destinations.
Consumed links lose their destinations; any whitespace-only remnant becomes
ordinary text so neighboring words do not join. Unclosed brackets remain
literal. Generating segments are omitted, including empty segments, and
reported by ID as incomplete. Ready and writer-stopped text remains.
Placeholders and sidecar alternatives never contribute. No source is changed.

The readable serializer now has a separate body entry point that shifts real
h1 through h3 below scene heading depths 1, 2 and 3, capped at level 6.
Escaped heading-like prose and dividers keep their meaning. Standalone
readable Markdown, plain/model/addressable projections, query/model counts
and exact backup behavior retain their existing contracts.

`countWords` uses word-like Unicode segments on the exact plain text. Missing
or throwing `Intl.Segmenter`, including a failure during iteration, restarts
with the documented Unicode fallback and returns `approximate: true`.
Construction is lazy so lack of segmentation cannot prevent startup.
`docs/rebuild/manuscript-projection.md` documents the APIs, exclusions,
examples, dictionary variation, source-map semantics and consumer duties.

Validation:

- Targeted content, manuscript and passage-session suite: 174 tests passed
  across six files. The plan fixture is exactly ten words. The closed-note
  example is four words and the unclosed-note example five on both paths.
- The reproducible 2,460-placement link regression passed, including exactly
  945 dropped links and 57 whitespace-only remnants. It exercises both link
  edges, marked labels and phrases spanning removed notes. The new suite
  also projects 300 seeded valid trees without mutation.
- Tests verify full plain and formatted outputs, heading depths, zero-word
  dividers, list boundaries, invalid content, placeholders, empty and partial
  generation, real writer-stopped generation and switching active passage
  alternatives. Unicode, punctuation, emoji and decomposed accents are
  covered. Fresh-process imports with absent and throwing Segmenter pass;
  construction, segmentation and mid-iteration failures during use pass.
- Scene, article and draft bodies have the same omitted-note Find text on
  memory and fake IndexedDB. Exact world-file export before and after the
  projection is identical on both adapters. Standalone notes remain literal.
- Full `bun run check` passed with the requested TMPDIR and 4096 MiB heap
  limit: TypeScript passed, Biome checked 439 files without changes, and all
  3,971 tests passed across 159 files (zero failures). The suite emitted React
  act(...) warnings; this is not evidence of a warning-free UI suite.

Limits: this item supplies pure bodies and counts. Workspace freshness,
live overlays, ownership revalidation at activation, saved recovery before
download, UI labels and the download wrapper remain later items. Tests use
Bun and fake IndexedDB, so they do not establish browser dictionary
equivalence, browser UI behavior or live services. No independent review,
merge, push, deployment, dev server, build or live model/service call was
performed for this item.

### Revision after the first review

I took over the approved item to fix 1-2nhw.1 before the download work
uses this projection. Cutting a private note could leave a link containing
only a space. The link disappeared, but a code mark on the space produced
backticks in the manuscript. The projection now keeps only the text of a
whitespace-only label. Surviving words still keep their marks and links.
The standalone serializer is unchanged.

The new regression failed on the original code. All 57 whitespace cases
reproduced the failure with code marks. Bold, italic and strikethrough
already passed. All 228 cases passed after the change. A separate Bun
check covered 2,640 link placements under native, absent, throwing and
interrupted word segmentation, including 180 multilingual placements.

Local Chromium counted ten words in the formatted passage under all four
conditions and marked the three fallback results approximate. Six saved
world fixtures gave the same projections before and after JSON restore in
IndexedDB. The complete manuscript contained 28 words. A missing scene
left 24 and a disputed scene left 23, both incomplete. A missing article
kept all 28 manuscript words while making search incomplete. These checks
exercise the data and formatting functions. Live totals and download
delivery still need their own checks.

I also ran all 2,640 placements and the 228 mark checks in offline
Chromium. Each of the four segmentation configurations passed all 2,868
cases and mapped all 32,748 visible UTF-16 positions back to the source.

The full `bun run check` passed TypeScript, Biome on 439 files and all
3,972 tests across 159 files. The existing React act warnings remain.
