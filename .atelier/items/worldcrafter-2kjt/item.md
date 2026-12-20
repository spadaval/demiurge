---
schema: atelier.item
schema_version: 3
id: worldcrafter-2kjt
title: Keep Manuscript and World primary and give Versions a permanent workspace control
status: changes_requested
mission: worldcrafter-ncx2
labels: []
priority: medium
blocked_by:
- worldcrafter-5cci
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A126d9a7c-4449-4c65-bf63-f25fe197570c
- mcp:8a68f758-f2c4-4115-a4b8-de1ef162f891
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T11:49:31.196Z
---

## Goal

Keep only Manuscript and World as primary places. Make planning and continuity easy to reach while keeping Versions available throughout a writing session.

## Done when

- [x] On desktop and in the drawer, assert exactly two primary place headings, Manuscript and World. The World heading opens World home, with an independent fold button. Preserve its focused-pane current marker. Put the Wiki and Scratchpad inside World. Remove both standalone Overview and Scratchpad rows.
- [x] Nest Scene order, Timeline and Cast & motivations under Manuscript as Story planning. Nest Open questions and Contradictions under World as Continuity. Preserve per-world folds, chronology alignment, active markers, deep links, Talk, Inbox and contradiction counts.
- [x] Group Versions and Settings outside the content tree. Allow a Trash link in that group when worldcrafter-u9cg lands. Ship no dead links. Cover a collapsed sidebar, drawer, split panes and reader warnings. Check Escape immediately after the dialog finishes loading, including when focus falls to the body. One Escape closes only the idle dialog and restores focus to the trigger in the open drawer. Navigation to the same page also dismisses the drawer.
- [x] Call history branches versions consistently in visible controls, errors, confirmations, imports and help. Preserve existing Git references, bundle compatibility, named branches, existing loose Drafts and unsent discussion drafts.
- [x] Use a controlled clock to prove one automatic checkpoint runner per eligible writer workspace across repeated dialog, drawer, collapse and split changes, zero for readers and clean unmount. Test manual checkpoints, guarded checkout, failed flush, recovery and return to World home in the right world.
- [x] Verify keyboard and phone use through 860px. Update PRODUCT.md and DESIGN.md and run `bun run check` in app.

## Scope

Own rail structure, workspace controls and history language. Keep shortcuts and access to all existing actions. Leave discussion workflow changes for later.

## Report

Manuscript and World are the only primary rail headings. Story planning is inside Manuscript; Wiki, World Scratchpad and Continuity are inside World. The World title opens the existing home route, independently of its fold. The original section keys, container folds, focused-pane marker, deep links, loose Drafts, Talk, Inbox and counts remain in use. The Wiki controller stays mounted through a World fold so the first New article request still opens its form.

Versions and Settings share a labelled workspace group outside the content tree. No Trash link is shipped before its page exists. The Versions controller now belongs to Shell; its single interval keeps the same identity across dialog, drawer, collapse and split changes. The dialog pins its checkpoint. Readers get a warning without a runner. Visible history branches, imports and generated messages use versions; stored branch names, catalog fields, Git refs, bundle format and per-version tabs are unchanged.

Drawer dismissal now handles a followed link directly, including the current URL, and focuses the pane. Drawer Escape and workspace shortcuts defer to an open modal independently of focus. Versions consumes Escape at document level, guards busy work with its synchronous task flag, and restores focus after unmounting the dialog. One Escape immediately after loading with BODY focus closes only the idle dialog and leaves the drawer open.

Phone and coarse-pointer controls have 44px targets. Manuscript rows and chronology coordinates change together from 32px to 44px; points remain circular and centred after book and chapter headings and folds. PRODUCT.md, DESIGN.md and the history help describe the delivered interactions.

Validation: `bun run check` passed: TypeScript, Biome and all 2,458 tests across 128 files (228,524 assertions). A separate final TypeScript check also passed. The targeted navigation/home/Wiki/pane suite passed 72 tests before the additional regressions. The final focused sidebar/history-session suite passed 41 tests. Those tests cover two primary headings at 320, 860, 1180 and 1400px; link activation including the same address; retained World folds; immediate BODY Escape and focus return; busy modal shortcuts; one controlled checkpoint interval across repeated UI changes and split writers, zero for readers and clean unmount; skipped unsaved work and generation; dialog checkpoint pinning; automatic failure and recovery; manual named checkpoints; preserved named versions and unsent discussion drafts; checkout guards before and after flush; failed flush; Activity recovery handoff; world-bound return to `/overview`; and 32/44px chronology geometry including a simulated coarse pointer. Existing first-save, deep-link, home current-marker, ownership-read announcement and Git bundle/checkout tests remain in the full check.

Limits: no browser, dev server, build, deployment, merge or push was run. DOM tests do not establish Chromium layout, physical phone targets, live sync or deployed service-worker behavior. The mission lead owns the browser trials and fresh independent review before merge. Existing Slate/InlineGenerate act warnings are emitted by the prose shortcut test; that test passes. No trial files or private paths are included in the change.

Next: independently review the branch, trial keyboard and pointer use at 320px and 860px and coarse-pointer desktop, and judge density and Versions discoverability. In particular, repeat the first idle BODY Escape and current `/overview` Enter reproductions. Then the mission lead can land this item and continue the folder/chapter page items. Trash remains with worldcrafter-u9cg.
