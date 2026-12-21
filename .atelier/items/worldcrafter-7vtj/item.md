---
schema: atelier.item
schema_version: 3
id: worldcrafter-7vtj
title: Download the current manuscript as readable Markdown from World home
status: building
mission: worldcrafter-ey1n
labels: []
priority: medium
blocked_by:
- worldcrafter-rub3
implementers:
- thread:delegated-task:command%3Amcp%3A2b97087b-a979-40a8-a1f1-a6269fc10d5d%3Adelegate-task%3Abcdaa520-b6be-4081-bbd1-f641f425d039
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T18:42:41.899Z
---

## Goal

Download a readable .md manuscript from World home while offline. Distinguish it from a complete JSON backup. A refused save, incomplete read or unresolved generation must never produce an apparently complete file.

## Ready for review

- [ ] Offer Download manuscript on World home for writers and readers without a model or network. Say what the Markdown file includes and what only a JSON backup preserves. Use the current world name for a safe .md filename. Check keyboard access, narrow layouts, repeated activation, preparation and error feedback, fresh attempts and download cleanup.
- [ ] Compare the entire file with an independently written expected manuscript. Check telling order, repeated book and chapter names, direct book scenes after a chapter, independent chapters, unassigned writing, split groups, special characters and missing or conflicting parents. Each written scene appears once. Explain unresolved placement. Preserve active rich text, links, quotes, rules and heading levels as specified in decisions.md.
- [ ] Use the shared selection and projection. Verify closed notes crossing marks and links stay private, unmatched brackets survive and no inactive, removed, disputed, Scratchpad, Wiki, draft or discussion text reaches the file. Skip plans and empty sections, report omissions outside the file and explain when nothing is written.
- [ ] Settle writer manuscript saves, reread and check version, membership, order, labels and active content before handing off the file. Change prose, switch an alternative, move or remove a scene, change version or leave during preparation. A stale attempt cannot deliver a file, replace newer writing or start a download later. Show how to try again. A reader downloads one coherent saved view without writes.
- [ ] Exercise memory and IndexedDB, missing and disputed scene bodies, interrupted generation, failed read and save, unconfirmed recovery, ordinary writer reopen and successful save, and reader refresh. Never export an apparently complete partial manuscript or open editors to repair it. A missing unrelated article must leave a complete manuscript usable. Check JSON and Git round trips, update PRODUCT.md and DESIGN.md and run bun run check in app.

## Scope

Use one current selection for the entire file. Verify complete Markdown and filename, membership changes in telling order, unassigned scenes, repeated names, empty sections, special characters, links and rich text. Recheck across editing, save failures, replacement, removal and late reads. Check book, chapter and scene depths from decisions.md including a direct scene after a chapter and unassigned writing after a book. Test interrupted generation before and after a normal writer reopen and successful save, a failed save and a reader refresh. Wait for confirmed recovery and do not repair data from export. Keep reader download read-only. Test cleanup, cancellation or retry, narrow layouts and the existing JSON and Git paths. Document inclusions and limitations.
