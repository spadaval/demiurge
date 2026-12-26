---
schema: atelier.item
schema_version: 3
id: worldcrafter-r122
title: Fix check:co-author already-focused check and eval suggestion-limit wording
status: in_review
mission: worldcrafter-4jvf
labels: []
priority: medium
blocked_by: []
implementers:
- mcp:launch:f1e573ab7c00bb0f19e03b026201b27c2d3f51c1fc4b00e9bf67c03cd74a5bd8
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T09:13:52.343Z
---

## Goal

Fix two verification gaps caught during the end-to-end assembled verification of mission `worldcrafter-4jvf`:

1. `app/scripts/co-author-trial.ts` (`bun run check:co-author`) tabbed past the `"A long winter"` conversation row after pressing `"Back to all conversations"`, because with the foot-anchored composer (`worldcrafter-kv1y`) focus now returns directly to the conversation row and `tabTo()` always pressed `Tab` before checking the currently focused control.
2. `docs/rebuild/coauthor-eval.md` described `maxSuggestions: 12` as matching production, whereas production `BOOKKEEPING_LIMITS.maxSuggestions` is `8` (`maxTurns: 8` and `maxToolCalls: 24` match production).

## Ready for review

- [x] `tabTo(name)` in `app/scripts/co-author-trial.ts` checks the currently focused control before pressing `Tab` when `name !== ""` (preserving `tabTo("", SHIFT)` stepping) while keeping visibility and in-view assertions.
- [x] `docs/rebuild/coauthor-eval.md` accurately distinguishes `maxTurns: 8, maxToolCalls: 24` (matching production defaults) from `maxSuggestions: 12` (fixture headroom above production's `8`).
- [x] `cd app && bun run build && bun run check:co-author /tmp/verify-4jvf-coauthor-fixed` passes, and `bun run lint && bun run types` pass.

## Scope

In: `app/scripts/co-author-trial.ts` and `docs/rebuild/coauthor-eval.md`.
Out: Application runtime behavior or production `BOOKKEEPING_LIMITS`.

## Report

Fixed both gaps exposed by the read-only end-to-end verification pass on `worldcrafter-4jvf`:

- `app/scripts/co-author-trial.ts`: `tabTo(name, modifiers)` now checks whether focus is already visibly on a matching control before pressing `Tab` when `name !== ""`. When `"Back to all conversations"` returns focus straight to `"A long winter"`, the trial asserts visibility and in-view bounds and proceeds to press Enter instead of tabbing past it.
- `docs/rebuild/coauthor-eval.md`: clarified that `maxTurns: 8` and `maxToolCalls: 24` match `BOOKKEEPING_LIMITS`, while `maxSuggestions: 12` provides headroom above production's `8` for the 9-seed fixture.

Checks:
- `cd app && bun run format && bun run lint && bun run types && bun run build && bun run check:co-author /tmp/verify-4jvf-coauthor-fixed`: passed.
- `bun scripts/check-private-terms.ts --range master..HEAD`: exited 0 (skipped because local denylist is absent).
