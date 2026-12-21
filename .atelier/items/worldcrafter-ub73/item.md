---
schema: atelier.item
schema_version: 3
id: worldcrafter-ub73
title: See how many words are in this scene, chapter and book
status: changes_requested
mission: worldcrafter-ey1n
labels: []
priority: medium
blocked_by:
- worldcrafter-rub3
implementers:
- thread:delegated-task:command%3Amcp%3A628e6bde-8259-4035-b478-fb46cba7805c%3Adelegate-task%3Af4107da4-db9f-4cee-a079-eb769c0294e0
- thread:delegated-task:command%3Amcp%3A628e6bde-8259-4035-b478-fb46cba7805c%3Adelegate-task%3Aa9dd73c7-5c0b-45d3-b48a-5eada9219c70
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T18:42:41.272Z
---

## Goal

See the manuscript word count beside the scene, chapter or book being worked on. Explain each scope through actual membership, including zero-word plans and unfiled writing.

## Ready for review

- [x] Show a word count for a planned or written scene on its scene record, for written scene prose on the writing page, and on book and chapter pages. Use the shared workspace writing view. Opening a count must never create prose, write a record, start a request or initiate another scan per page.
- [x] Compare the four scopes with hand counts. Include repeated book, chapter and scene names, an empty chapter, a planned scene, direct book prose, an independent chapter and an unassigned scene. Match the actual active scene IDs on each page once, even for split groups and missing or conflicting parents. Keep the placement warning and telling order intact. Exclude all other writing.
- [x] Show the writer's live count across panes and the reader's saved count with access to refresh. Exercise typing, Undo, a change of alternative, a pending first link, a move, removal, restoration and reload. Preserve first-character entry, caret and selection, scene numbering and all four document tools. Keep counts off the rail.
- [x] Exercise singular, zero, approximate and incomplete counts. A missing or disputed scene body or interrupted generation affects its own scopes. An unrelated missing page must leave a complete scope usable. Distinguish unconfirmed recovery, unsaved writing and failed saves. While a closed document awaits save validation, show that the count is being checked on World home and affected pages. Reserve read failure advice for actual failures. Check read failure and retry without showing a previous total as current or naming hidden material.
- [x] Cover the scope calculation and mounted pages with tests. Check narrow layouts, long titles, keyboard and reader access. Update `PRODUCT.md` and `DESIGN.md`. Run `bun run check` in `app`.

## Scope

Use the shared service on the scene record, scene prose and container pages. Exercise repeated names, direct book scenes, empty chapters, missing parents and moves without double counting. Check incomplete totals, live and saved views, narrow widths, keyboard, readers and split panes. Preserve first typing, scene numbering, selection and toolbar geometry. Update product and design notes.

## Report

Scene records, scene prose and mirrors, and book and chapter pages now show their manuscript word count from the existing workspace writing view. A native disclosure explains the scope and provides Refresh and writer Retry saves. Its summary labels current or saved writing and shows unsaved or failed saves in reserved space. Count subscriptions stay outside the prose editor. Rendering or opening a count creates no prose, sessions, writes, requests or extra writing reads. The rail, scene numbering and four document tools keep their existing behavior.

`writingCount` selects active scenes by durable scene, document, book or chapter ID. It retains telling order and uses each scene's own assignments, including direct book scenes, independent chapters, plans and unassigned writing. It never sums chapter counts into a book. Completeness, approximation and save status belong to the selected scenes; unrelated missing articles, drafts or scenes leave complete scopes usable. World home retains its existing workspace-wide save status. Private notes, inactive alternatives and other non-manuscript writing do not contribute.

The hand fixture has two books called The Salt Light, four chapters called The Lamp, and scenes called Arrival. Its books contain 17 and 6 words, its first chapter 14, its empty chapter zero, its independent chapter two and its unassigned scene three, for 28 world words. Moving the four-word scene's book assignment while retaining its chapter gives book totals 13 and 10 and still 14 for that chapter. A direct scene with a missing chapter and split book runs retain their actual IDs once. Memory and fake IndexedDB tests cover those identities, moves, Trash, restoration and a saved reader reload.

A closed saved editor's pending version validation now has an explicit `WritingPage.checking` flag. World home and affected local counts withhold the old number and say Checking saved writing. They reserve read-failure advice for actual missing, invalid, disputed or unreadable content. Unrelated scopes stay complete. Existing recovery barriers, stale-read rejection, per-document save tickets and active-only privacy remain in force. Interrupted saved generation remains incomplete through reopen until a successful save and fresh ready read confirm it.

Validation:

- Targeted count, workspace writing, World home, container, scene-check and stylesheet suites: 139 tests passed across six files, zero failures, 1,284 assertions. The full check additionally includes the final scoped-status regression test. New coverage checks actual listed IDs, no extra scans or writes while navigating and opening counts, reader Refresh, first-character entry during a held first link, selection and title/tool DOM identity, Undo, alternatives, both panes, singular/zero/approximate counts, long titles, missing and disputed bodies, generation recovery, pending validation on all four scopes, actual read failure/retry and failed-save recovery with local focus.
- The existing million-word fixture passed with zero full reads during twenty edits or six scheduled autosaves in single and split panes, including equal timestamps. The targeted run measured 221.7 ms initial projection, 18.2 ms for edits and 11.5 ms for saves, retaining 5,994 unchanged projections across saves. These local Bun timings are not browser latency guarantees.
- The required full app check with the specified temporary directory and 4 GiB heap passed TypeScript, Biome and all 4,042 tests across 161 files, with 254,901 assertions and zero failures. The broader suite emits React act warnings in existing app checks; it exits successfully.
- `git diff --check`, staged scope/diff inspection, `atelier check` and `atelier check --staged` pass. The staged scope is this item, the implementation and tests, PRODUCT.md, DESIGN.md and the shared writing contract. No private paths or external probes are included.

Limits: narrow-layout checks here verify wrapping, reserved status space and 44px summary/action rules, with mounted keyboard and reader tests. The mission lead owns independent Chromium trials and actual geometry at 320, 860 and 1,400 pixels. Physical phone, Safari, live sync and deployed workers remain untested. Full authoritative refreshes still read the library; merely opening a count does not. Find and manuscript download are not implemented. No independent review, merge, push, delegation, build, watch, live service, server or deployment was performed.
