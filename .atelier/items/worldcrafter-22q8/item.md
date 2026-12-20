---
schema: atelier.item
schema_version: 3
id: worldcrafter-22q8
title: Read and edit a book or chapter before it has prose
status: changes_requested
mission: worldcrafter-ncx2
labels: []
priority: medium
blocked_by:
- worldcrafter-5cci
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A13923b02-efd4-43da-a10c-76f6901d448f
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T11:49:32.319Z
---

## Goal

Open an empty or populated book or chapter as a planning page without losing the place in the outline.

## Done when

- [x] Give books and chapters separate durable sheet routes and titles. Separate opening from folding, editing, moving and drag. Verify title repeats, saved splits, Back, removed or missing parents, and independent folds and keyboard moves.
- [x] Display child chapters, planned and written scenes in the same active order and numbering as Manuscript. Check direct book scenes, root chapters, unassigned scenes and a chapter with only removed scenes. Keep conflict fallbacks visible and safe.
- [x] Edit and clear supported titles, synopsis, notes, status, word target and book craft fields. Test invalid targets, failed and pending edits, two panes, reload and read-only mode. Leave telling order and reader knowledge intact.
- [x] Use existing planning and first-prose actions from the page. Plan three empty chapters, move one, start writing on an existing plan in the middle one and verify its original ID and one document after reopening.
- [x] Verify keyboard and phone use through 860px. Update PRODUCT.md and DESIGN.md and run `bun run check` in app.

## Scope

Keep the outline planner and existing scene inspection. Direct creation of a fresh written scene follows in worldcrafter-x5h8.

## Report

Books and chapters now open as planning sheets before they have prose. Titles navigate while separate disclosure buttons preserve independent folds; the existing Edit, drag and keyboard move controls remain available. Routes and saved tabs use the complete durable ID, including legacy escapes and repeated titles. Tab breadcrumbs identify Manuscript.

The sheets use the active Manuscript projection for child chapters, empty chapters, direct book scenes and planned/written scenes. The regression fixture confirms the direct scene is 2.1 and the next populated chapter starts at 4.1. Removed-only chapters remain empty without exposing removed titles or summaries. Missing parents keep their original identity, and conflicting assignments show matching scenes in manuscript reading order with a notice instead of reconstructing headings.

Titles, synopsis, notes, status and word targets save independently, including clearing. Books also expose every supported summary/craft field. Session drafts are shared across panes and survive tab closure, failed saves, pending writes and unreadable refreshes; World home supplies recovery links, including for unavailable containers. A later read clears only a matching committed draft, and newer typing survives an older save. Departure, reload and version guards include these fields. Only stored values survive a reload.

Plan chapter and Plan scene reuse the existing sidebar form with the destination selected. A second action cannot replace an unfinished form. Escape retains the drawer and returns focus to the container row. Start writing uses the existing atomic first-prose command and reserved identity. The app walkthrough plans three empty chapters, moves the third into the middle, plans a scene there and starts its one document, preserving both IDs after reopening. Fresh written scene creation is intentionally left to worldcrafter-x5h8.

Validation: the ten new page tests pass, alongside the existing outline tests for independent repeated-title folds, keyboard moves, first-prose recovery, reader mode and chronology alignment at 320px, 860px, desktop and coarse pointers. Route tests cover complete legacy and JSON-looking IDs. Full `bun run check` passed: TypeScript, Biome (374 files) and 2,518 tests across 130 files, with 0 failures. The suite emitted its existing React act warnings. `git diff --check` passed. PRODUCT.md and DESIGN.md describe the delivered interactions.

Limits: Chromium trials belong to the mission lead, as requested. Happy DOM checks establish state, keyboard events, drawer focus and the 32px/44px chronology contract; they do not establish rendered browser density, physical phone behavior, live sync or deployed service-worker behavior. No server, build, deployment, merge or push was run. Unsaved field recovery is session-only, matching the established World/folder contract.

Next reviewer task: run `atelier review worldcrafter-22q8` in an independent Gemini 4 Neon review thread, inspect this branch against its base and every Done when line, and run `bun run check` in app. Exercise complete IDs and same-title sheets across Back, preview/kept tabs and restored splits; validate the 2.1/4.1 fixture, closed-tab failed-field recovery, missing-parent/conflict fallbacks, reader/removed-content safety, three planned chapters with a move and one first-prose identity, and separate keyboard/touch controls with the chronology gutter. Record findings and `atelier verdict`; the mission lead owns Chromium trials and subsequent landing.

### Revision after review

Changing placement now preserves a newer page title. The earlier form sent its old title on every move, even when untouched. A competing typed rename stays available alongside a warning with the saved name. The shared departure check covers an open plan even when hidden. Previously a version restore discarded the plan and browser close requested no warning.

All five requested fixes and the missing-tab label are addressed. An unavailable parent is explicit in the planner, so the writer can choose No book directly. Try again reloads both the timeline and the story, including an unavailable sheet after the first read fails. Planning actions focus the form after opening the drawer or expanding the rail. A second request reveals the same unfinished form. Escape returns to the container row in the drawer or the desktop opener. Long titles truncate and the tab icons and missing-record labels reflect the sheet.

Chromium trials used disposable local JSON worlds at 320, 860 and 1,400 pixels. All eight routes survived reload, including duplicate names and IDs with slashes, Unicode and JSON-like text. Direct scenes and empty chapters kept the same 2.1 and 4.1 numbering as Manuscript. Three new chapters began empty. After moving the third between the others, its planned scene 6.1 kept its ID and a single document with the typed sentence through reload. A refused synopsis survived closing the tab and retrying from World home. A second browser tab could read but could not edit. Two aborted timeline reads recovered on Try again. A plan blocked version restore and requested a browser warning at all three widths. Saving placement kept the page rename at every width.

At 320 pixels the long book label occupied 120 pixels vertically in a 44-pixel row before the fix and 20 pixels after it. All seven chronology points stayed aligned, and all 90 visible sidebar targets met 44 pixels with touch enabled at each width. A split book and chapter reopened on desktop and both copies of a book shared a rename. At 320 pixels a missing parent could be cleared directly. Simulated split runs, missing books and mismatched parent records retained the matching active scenes in order. Physical phones, live sync and deployed service workers remain unverified.

The focused page and sidebar suites passed 54 tests. The full app check passed TypeScript, Biome and 2,525 tests across 130 files.

### Responses

- 1-fylj.1: fixed in 11ab3393ea0d97c843639790890c72a1ece30d02
- 1-fylj.2: fixed in 11ab3393ea0d97c843639790890c72a1ece30d02
- 1-fylj.3: fixed in 11ab3393ea0d97c843639790890c72a1ece30d02
- 1-fylj.4: fixed in 11ab3393ea0d97c843639790890c72a1ece30d02
- 1-fylj.5: fixed in 11ab3393ea0d97c843639790890c72a1ece30d02
