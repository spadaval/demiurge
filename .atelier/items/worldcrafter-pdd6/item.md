---
schema: atelier.item
schema_version: 3
id: worldcrafter-pdd6
title: Count written words without counting Markdown syntax
status: building
mission: worldcrafter-ey1n
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A20bc2067-062f-41d5-b5e3-b387e27358dd%3Adelegate-task%3A1ce9bb23-ba62-430e-b4ea-9cccf29dd2d2
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T18:42:29.209Z
---

## Goal

Turn a validated active document into the words a reader sees and a formatted body for a manuscript. Do not count syntax as writing. Search, counts and Markdown need consistent treatment of hidden text and incomplete generation.

## Ready for review

- [ ] Prove ten words for the fixture in decisions.md. Test headings, quotes, rules, lists, links, placeholders, cross-mark inline notes and unclosed brackets. Verify visible linked words count once and URL text and formatting do not add words. Compare complete plain and formatted outputs.
- [ ] For `He stopped. [[check the date]] Rain fell.` expect `He stopped. Rain fell.` and four words. Split the note across a bold word and a link. No private text or orphaned link destination may survive in the search text or formatted body. For `He stopped. [[check the date` keep the literal visible text and count five words. A paragraph containing only `[[check the date]]` contributes no body text and zero words. Test a note crossing each edge of a link. Preserve marks, destination and visible remnants of a partially cut label. Drop a link consumed by a note, including a whitespace-only remnant. Apply the same rule to Find text for article and draft bodies. Test both counting paths and confirm the existing document exporter still preserves the note.
- [ ] Test ready, stopped and generating segments and the currently active alternative. No hidden versions, segment metadata, placeholder instructions or unfinished generated words may appear. Preserve a divider even at zero words. Report invalid content and unresolved generation explicitly.
- [ ] Test the manuscript body beneath scene heading depths 1, 2 and 3. Shift h1 through h3 by that depth up to level 6 without changing escaped heading-like text or rules. Keep the existing standalone serializer unchanged.
- [ ] Check accented and decomposed writing, contractions, hyphens, decimals, punctuation, emoji and a language without spaces. Test missing and throwing Intl.Segmenter at startup and use. Label fallback totals approximate. Preserve offsets or match excerpts against the exact text shown.
- [ ] Document the counting rule and exclusions with examples. Verify existing readable single-document Markdown, plain and model projections are unchanged.
- [ ] Run `bun run check` in app.

## Scope

A pure content projection and word counter, plus fixtures. Keep the existing general-purpose exports, model requests, story query counts, Plate data and JSON backup semantics intact. The download item owns container headings and file delivery.
