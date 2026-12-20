---
schema: atelier.item
schema_version: 3
id: worldcrafter-5cci
title: Make World home useful before the first scene and after the hundredth
status: changes_requested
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

Evidence:

- `world-home.app.test.tsx` exercises empty and demo worlds from `/` and `/overview`, populated and planned-only states, the unchanged tab key, restored panes, focused-page marking, preview promotion while typing, Back and old `/world` inspector routes. Existing pane/sidebar tests still cover creation, Continue, Talk, settings and preview replacement.
- Both registry rename surfaces are exercised in the rendered app. The sheet, switcher and tab update, and `worldFile.export()` immediately returns the renamed JSON filename. Refusal retains the original registry name, tab and filename. Replacing the story with older data keeps the local name. Reader and demo restrictions are asserted.
- Every metadata field is saved, cleared and reopened using storage reloads. A deterministic batch barrier holds an actual write while the other pane types newer text and another field. Both home sheets are replaced, the draft is recovered, saved and reloaded. A failed write retains input and its error across navigation; retry preserves another field's intervening edit. Departure and version guards refuse unresolved drafts, and departure rechecks drafts introduced during its flush.
- Eight pure recents tests cover hidden ownership collisions, marker-before-owner and changed-link cases, ambiguous active ownership, reserved Scratchpad identity without an owner, planned-only scenes, pending first links and updated titles/recency. Two app regressions in `article.app.test.tsx` hold or fail the real first-link refresh and visit home before releasing it. The held case links the article by its owner, never as a loose Draft; the failed case exposes no recent links. A successful refresh restores the article link. Neither case excerpts its prose.
- The rendered app exercises labelled forms, focus, save/discard and home links at 320px and 860px. Responsive CSS was checked against the pane container rules, wrapping text, one-column breakpoints and 44px minimum fields/actions through 860px. PRODUCT.md and DESIGN.md describe the delivered interactions.
- `cd app && bun run check` passed: TypeScript, Biome (362 files), and 2,439 tests across 128 files. A final run covers the last keyboard-focus assertions. `git diff --check` and `atelier check` pass. The staged scope is this item, the home implementation and integration/tests, and PRODUCT.md/DESIGN.md; no plugin state, generated files or unrelated changes are intended.

Limitations: app regressions use happy-dom, memory storage, fake IndexedDB for the registry and deterministic storage barriers. Viewport tests establish available controls, focus and form behavior, not browser layout geometry or native key dispatch. Earlier-story replacement establishes name isolation without driving a browser checkout. Physical-phone layout, browser painting and downloads, live sync, IndexedDB scheduling and deployed service-worker behavior remain unverified. Unsubmitted field drafts survive within the open session, not a browser reload; explicit saved values survive reload. No dev server, watch command, build, live operation, merge, push or delegation was run. Independent review is required before landing. The owner should still judge the final density of the notes and return column in a browser.
