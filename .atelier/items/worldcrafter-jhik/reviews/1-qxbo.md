---
schema: atelier.review
schema_version: 3
round: 1
commit: d49f4c2a47151dbc5a8697f6475578ae504b56bf
reviewers:
- thread:delegated-task:command%3Amcp%3Aa26c4b29-0aa3-4a00-9015-1b1454d1aabc%3Adelegate-task%3A01b30a0d-3efc-405a-9639-bca064f93c9d
- thread:delegated-task:command%3Amcp%3A860c137e-7696-4055-963f-398fc4170a57%3Adelegate-task%3A3e22d24b-d019-41cd-bb0e-bb1110092087
model: gpt-6.1-sol
verdict: conditional
created_at: 2026-12-16T06:14:21.436Z
---

## Summary

Reviewed `master...d49f4c2a47151dbc5a8697f6475578ae504b56bf`, including the changes since `807288561a3b`. Checked navigation and route synchronization, Settings section retention, tab reordering and transfer, session and unsent-topic preservation, scene and Wiki mutations, read-only guards, responsive CSS, documentation and the new tests.

- **Complexity: high.** The 37-file change connects navigation, persistent pane state, native drag events, editor ownership and several creation workflows.
- **Value: high.** Clear sections, useful empty states and direct manipulation address the writing workspace's stated goal.
- **Risk of merging it: high.** Scene and Wiki gestures persist changes to the writer's organization, so a mistaken target can silently change the manuscript.

The value warrants the change's size; no smaller change would deliver the requested navigation and direct-manipulation outcome together. The Settings and keyboard-focus follow-ups are supported by the new tests.

Independently ran `bun run check`: type checking, Biome and all 2,113 tests passed. Added temporary rendered-app reproductions using the existing happy-dom fixture and native drag/click events; they exposed both findings below. Removed the temporary test file afterward. Did not rerun the production build, Cloudflare dry run or Chromium layout checks; those remain the implementer's reported evidence. This review does not independently establish touch drag support or visual layout in a real browser.

Conditional approval: fix Finding 1 and add its regression coverage before merging. Finding 2 may be deferred.

## Finding 1: Important: dragging between chapters with the same title merges their manuscript sections

Recommendation: fix now

`app/src/app/rail.tsx:369` decides whether a scene stays in its current chapter by comparing only the `chapter` and `book` strings. The manuscript instead treats each contiguous run as a separate chapter (`app/src/app/manuscript.ts:265`). Repeated chapter titles such as “Interlude” therefore identify distinct numbered sections in the sidebar but pass this guard.

Reproduced in the rendered app with four scenes A, B, C and D in chapters `Interlude`, `Interlude`, `Voyage`, `Interlude`, all in the same book. The sidebar initially shows positions `1.1`, `1.2`, `2.1`, `3.1`. Drag D onto B's upper half. The app accepts the move and stores `[A, D, B, C]`: D joins the first chapter and the third chapter disappears. No refusal or warning appears. This contradicts the reported behavior that dragging a scene changes its position within its current chapter.

Check that both endpoints belong to the same contiguous chapter run as displayed in the manuscript, rather than equating their titles. Keep normal within-chapter moves working, and cover a repeated chapter title separated by another chapter with a regression test that verifies the stored scene order remains unchanged after the rejected drop.

## Finding 2: Useful: modifier-clicking the backup action opens the wrong Settings section

Recommendation: defer
Dropped by fa9d64b4-d98b-4ef1-b6ed-7f343b1b5f44: Fixed in 74b524c before merge. Ctrl-click and Cmd-click now open World File, with regression tests for both shortcuts

The new storage warning links to `/settings?section=file`, but the pane's modifier-click interception at `app/src/app/shell.tsx:398` converts the URL to a tab ID. `tabOfHref` at line 469 drops the Settings section, and the later URL synchronization opens the last Settings section or the default Models section.

Reproduced in a fresh rendered workspace with refused persistence: Ctrl-click “Back up world”. The destination is `/settings?section=models`, with World File hidden, rather than the export controls. Cmd-click follows the same branch. An ordinary click works.

Preserve the Settings destination section through side-opening, or let section-specific Settings links take their ordinary navigation path. This is a secondary shortcut failure and can be deferred.
