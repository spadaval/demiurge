---
schema: atelier.item
schema_version: 3
id: worldcrafter-61he
title: Explain why Bookkeeping needs a fresh review after the page returns
status: done
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T12:46:09.011Z
---

## Goal

A writer returning to a restored page should know why Apply is unavailable. At 2b5d729 a synthetic persisted pagehide and pageshow with no edits correctly disabled Apply, but the message said “Prose changed since this review.” The warning appeared at 320, 860 and 1,400 px. A fresh review applied successfully. See the stale check and banner in app/src/app/bookkeeping.tsx. Check this when working on worldcrafter-gs2x.

## Ready for review

- [ ] In a mounted test, expire an unchanged review across page restoration. Explain that a fresh review is needed without claiming the writer edited the text. Check actual prose edits and equal-text alternative switches too.
- [ ] Keep Apply disabled for stale work, allow a fresh review and preserve unfinished writing. Run `bun run check` in app.

## Scope

Review feedback and regression coverage. Keep the existing checks on approvals.

## Report

Fixed with worldcrafter-gs2x at 8d85edd5. Returning from the browser cache explains the expired review. Six simulated restoration trials at 320, 860 and 1,400 px kept stale Apply from writing and let a fresh review apply once. The mounted regression also checks recovery with the toolbar closed. The full app check passed 3,783 tests.
