---
schema: atelier.item
schema_version: 3
id: worldcrafter-5cci
title: Make World home useful before the first scene and after the hundredth
status: in_review
mission: worldcrafter-ncx2
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A695d7d9c-5c15-4e82-a33f-e9c3318f2099
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T11:49:14.098Z
---

## Goal

The first page a writer sees should explain this world, offer a way back to the last scene and keep useful notes close. Reuse the existing Home sheet and Overview address.

## Done when

- [x] Open an empty world, the demo and a populated world from the root and /overview. Cover restored panes, preview promotion on edit, Back and the old /world inspector routes. Use World home or the local name for the visible link and tab, including the empty pane. Keep /overview and its saved key. Check the current link against the focused page.
- [x] Rename through the world registry. The sheet, switcher, tab title and downloaded JSON filename reflect the new name after either rename path, including before any manual reload. Refusal leaves the old name intact. An older checkout leaves the local name alone. Preserve demo and reader restrictions.
- [x] Edit, clear and reload summary, premise, genre, style, tense, POV and era notes independently through existing commands. Verify two panes, a held write, a rejected edit, tab replacement and guarded departure to another world or version. Keep failed input visible and recoverable without overwriting newer fields.
- [x] Retain Continue and existing creation, Talk and settings paths. Link the World Scratchpad, active Wiki entries and recent writing. Handle empty, planned-only and failing reads. Exclude hidden material, loose ownership collisions and Scratchpad text. Check titles and recency after edits.
- [x] Exercise keyboard and narrow layouts through 860px. Update PRODUCT.md and DESIGN.md and run `bun run check` in app.

## Scope

Establish page edit and focus behavior through this one working path. Keep the existing creation actions until their direct replacements land. Folder rows can link to their own sheets once worldcrafter-3oqu lands.

## Report

World home now introduces the world, resumes active writing and keeps notes and useful links on one Night Edition sheet. It retains `/overview`, its saved tab key and all existing scene/article creation, Talk and settings actions. A quiet landscape and left-aligned title lead to summary and premise; optional craft defaults fold below them. A separate column holds the Scratchpad, recent writing and active Wiki links as text rows between hairlines. The columns stack through 860px and craft fields stack below 440px. There are no prose excerpts or new storage formats.

The local name is a reactive registry value shared by the sheet, switcher, home tab and JSON filename. Both rename paths publish it without reloading. Refused renames preserve the saved name and the input for correction. Replacing the story with earlier data leaves the registry name intact. The demo has no name editor and a reader cannot edit it.

Each authored field has a shared session draft with explicit Save and Discard. Draft ownership is per world and field rather than per mounted pane. Two panes share input, errors and held-save state. An older successful write cannot clear newer typing, and field-level commands preserve concurrent changes to other fields. Tab replacement keeps unfinished input; returning reopens a craft disclosure that contains it. Failures retain an explanation and retry actions. World departure and version checkout guard these drafts, including work introduced during saving. Save and Discard return keyboard focus to the field as their buttons disappear.

Recent links derive from active records and complete ownership/Trash reservations, including marker identities delivered before their owners. Conflicting owners cannot turn a document into a loose Draft. The m0mw temporary first-link store supplies an article's identity and title before the bible reads its new link. Failed ownership reads suppress recent and Wiki links until a successful retry. Lists use current owner titles and the later authored or prose edit time; the reserved Scratchpad document never enters them.

### Checks

- `world-home.app.test.tsx` exercises empty and demo worlds from `/` and `/overview`, populated and planned-only states, the unchanged tab key, restored panes, focused-page marking, preview promotion while typing, Back and old `/world` inspector routes. Existing pane/sidebar tests still cover creation, Continue, Talk, settings and preview replacement.
- Both registry rename surfaces are exercised in the rendered app. The sheet, switcher and tab update, and `worldFile.export()` immediately returns the renamed JSON filename. Refusal retains the original registry name, tab and filename. Replacing the story with older data keeps the local name. Reader and demo restrictions are asserted.
- Every metadata field is saved, cleared and reopened using storage reloads. A deterministic batch barrier holds an actual write while the other pane types newer text and another field. Both home sheets are replaced, the draft is recovered, saved and reloaded. A failed write retains input and its error across navigation; retry preserves another field's intervening edit. Departure and version guards refuse unresolved drafts, and departure rechecks drafts introduced during its flush.
- Ten pure recents tests cover hidden ownership collisions, marker-before-owner and changed-link cases, ambiguous active ownership, reserved Scratchpad identity without an owner, planned-only scenes, pending first links and updated titles/recency. Two app regressions in `article.app.test.tsx` hold or fail the real first-link refresh and visit home before releasing it. The held case links the article by its owner, never as a loose Draft; the failed case exposes no recent links. A successful refresh restores the article link. Neither case excerpts its prose.
- The rendered app exercises labelled forms, focus, save/discard and home links at 320px and 860px. Responsive CSS was checked against the pane container rules, wrapping text, one-column breakpoints and 44px minimum fields/actions through 860px. PRODUCT.md and DESIGN.md describe the delivered interactions.
- On the first submission, `cd app && bun run check` passed with TypeScript, Biome (362 files), and 2,439 tests across 128 files. A final run covers the last keyboard-focus assertions. `git diff --check` and `atelier check` pass. The staged scope is this item, the home implementation and integration/tests, and PRODUCT.md/DESIGN.md; no plugin state, generated files or unrelated changes are intended.

### Revision after review

I took over the item to address the review and reproduce the first edit in Chromium. When I held the story read after starting Quiet, the original home page called it a Draft and had no Continue link. The revised page uses the manuscript’s committed document ID for that active scene while the read is pending. It showed Continue Quiet and linked to the same document before and after release. The link uses button styling. The line above gives the scene’s manuscript position.

I replaced repeated owner and edit-time searches with maps. A local Bun trial with 4,000 synthetic articles and documents took 2,413 to 2,573 ms for the original recents calculation and 2 to 5 ms after the change, three runs each. This measures the helper alone. Results matched on 5,000 generated combinations of mixed owners, pending article links and Trash markers without pending scene links.

On a fresh preview, keeping the tab during input capture let React restore the previous value before the field could read the first key or paste. Moving promotion to the bubbling phase preserved typing and pasting in the title and summary on both the root and the preview. An unfinished field now requests a native browser warning even after the sheet closes. In a split, I held a write, typed more in the other pane, cancelled the browser reload prompt, saved again and verified both sentences after reload. Aborting an edit and its storage retry kept the text and blocked import until a successful save.

A forced initial story read failure originally produced five alerts. In a single-pane Chromium trial, one actionable alert remained. The two sidebar sections kept their visible explanations. Retry restored the fields and cleared the error.

I tested isolated local worlds in Chromium at 320, 860 and 1,400 pixels. Renaming from the title and the switcher kept the page open. An older checkout kept the new name and the matching JSON download name. I checked populated and planned-only home pages with hidden writing, saved era notes from the keyboard and tried a 200-character unbroken name. Long labels stayed within the pane and empty tab strip.

Browser trials used synthetic data and local IndexedDB. Physical phones, live sync and deployed service workers remain untested. Drafts survive within the session. The browser decides whether to show a warning and only saved values survive an actual reload. The owner should judge the density of the notes and return column.

The revised `bun run check` passed TypeScript, Biome on 362 files and 2,443 tests across 128 files. The staged diff and Atelier checks passed.

### Timeline recovery

I reproduced 2-h2ni.2 by aborting only timeline reads in Chromium. The story still loaded, but Continue and all six recent writing and Wiki links disappeared. The first-save fix had tied ownership to the assembled manuscript view. World home now checks the manuscript’s committed first links directly for active scenes that lack a document in the last story read. It still withholds links when the story itself cannot be read.

At 320, 860 and 1,400 pixels the same document and all six links stayed available through the failure. Retry restored the book, chapter and scene number. The app test also holds the first story refresh during a timeline failure and confirms that Quiet remains a scene, Old Port remains in the Wiki and retry restores the position.

I repeated the browser checks on the revised branch. At each width a checkout refused an unfinished summary and left its text intact. After I discarded the field, checkout restored the earlier work and kept the registry name. The full `bun run check` passed TypeScript, Biome and 2,444 tests across 128 files.

### Responses

- 1-vym8.1: fixed in 382b7ae2411a9aef471303be7641118d01a70d57
