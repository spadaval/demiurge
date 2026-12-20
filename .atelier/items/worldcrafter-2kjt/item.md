---
schema: atelier.item
schema_version: 3
id: worldcrafter-2kjt
title: Keep Manuscript and World primary and give Versions a permanent workspace control
status: building
mission: worldcrafter-ncx2
labels: []
priority: medium
blocked_by:
- worldcrafter-5cci
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3A126d9a7c-4449-4c65-bf63-f25fe197570c
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T11:49:31.196Z
---

## Goal

Keep only Manuscript and World as primary places. Make planning and continuity easy to reach while keeping Versions available throughout a writing session.

## Done when

- [ ] On desktop and in the drawer, assert exactly two primary place headings, Manuscript and World. The World heading opens World home, with an independent fold button. Preserve its focused-pane current marker. Put the Wiki and Scratchpad inside World. Remove both standalone Overview and Scratchpad rows.
- [ ] Nest Scene order, Timeline and Cast & motivations under Manuscript as Story planning. Nest Open questions and Contradictions under World as Continuity. Preserve per-world folds, chronology alignment, active markers, deep links, Talk, Inbox and contradiction counts.
- [ ] Group Versions and Settings outside the content tree. Allow a Trash link in that group when worldcrafter-u9cg lands. Ship no dead links. Cover a collapsed sidebar, drawer, split panes and reader warnings. Check Escape immediately after the dialog finishes loading, including when focus falls to the body. One Escape closes only the idle dialog and restores focus to the trigger in the open drawer. Navigation to the same page also dismisses the drawer.
- [ ] Call history branches versions consistently in visible controls, errors, confirmations, imports and help. Preserve existing Git references, bundle compatibility, named branches, existing loose Drafts and unsent discussion drafts.
- [ ] Use a controlled clock to prove one automatic checkpoint runner per eligible writer workspace across repeated dialog, drawer, collapse and split changes, zero for readers and clean unmount. Test manual checkpoints, guarded checkout, failed flush, recovery and return to World home in the right world.
- [ ] Verify keyboard and phone use through 860px. Update PRODUCT.md and DESIGN.md and run `bun run check` in app.

## Scope

Own rail structure, workspace controls and history language. Keep shortcuts and access to all existing actions. Leave discussion workflow changes for later.
