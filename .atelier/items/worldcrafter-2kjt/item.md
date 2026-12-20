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

### Review fixes and browser trials

I took over after the first review to fix the missing manuscript titles. With a chronology beside a book, Chromium measured zero width for Book One, Chapter I and The Drowned Archive at 320px. The chart and Edit had been counted twice in each row. The list now reserves one chart gutter and each editable row gives Edit a separate column. A 44px row beside a chart puts the scene number and any flashback year above the title.

In offline Chromium at 320, 375, 568, 860, 1180 and 1400 pixels, with fine and coarse pointers, the labels had space and the Edit controls did not overlap the links or chart. At 320px the three widths were 58, 55 and 104px respectively. Long titles still truncate. The Edit form and Versions opened and closed even at 568 by 320. All seven dated points in an eight-scene manuscript lined up with their rows before and after folding, reloading and reopening a chapter. The world switcher was still 32px tall on large touch screens. After the correction, all 51 visible rail targets on the test world reached 44px in both dimensions with a coarse pointer at 320, 860, 1180 and 1400 pixels.

Chromium previously announced “Fold World World” as a heading. The disclosure now sits beside the World heading. Plan and New scene precede Story planning, and the demo omits the empty Versions list item. Changed the remaining instructions to open or refresh Versions. From body focus, Escape closed Versions and returned focus to the button inside the drawer. A second Escape returned focus to the visible sidebar toggle. That toggle also received focus when resizing from desktop to phone hid the original trigger.

At 320, 860 and 1400 pixels, I followed the planning, continuity, Scratchpad, Talk, topics, Settings and home links, went Back and reloaded. Enter on the current home link closed the drawer and focused the pane. With two panes and a collapsed sidebar, one writer timer fired twice against unchanged saved work and wrote one checkpoint. A second reader had no timer. Unfinished home fields blocked checkout, and after explicit discard an older checkout kept the local world name. The previous build's Git bundle imported with the name Salt & Fog intact. I created a version, exported a bundle, imported the pinned Lighthouse bundle and reopened the world. Git verified all six refs and the complete history of the exported bundle.

The original demo test inferred outline depth from fixed pixels. It now reads the level used by both layouts and checks the same sequence. A stylesheet test checks the single chart gutter, Edit column and full-width title on phones and coarse pointers. The separate Chromium measurements check actual dimensions.

The revised branch passed `bun run check` with TypeScript, Biome and 2,460 tests in 128 files. These trials used disposable local worlds. They do not establish physical phone behavior, deployed service-worker behavior or live sync. The owner can judge title density and Versions discoverability. Trash belongs to worldcrafter-u9cg.

### Responses

- 1-d4dk.1: fixed in 3090dfefa37a96359defedc50cdbc9f8b2240c2b
