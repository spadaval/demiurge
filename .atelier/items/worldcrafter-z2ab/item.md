---
schema: atelier.item
schema_version: 3
id: worldcrafter-z2ab
title: Compare changed words before accepting text or keeping a rewrite
status: open
mission: worldcrafter-b62u
labels: []
priority: medium
blocked_by:
- worldcrafter-kd6e
- worldcrafter-6i2j
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T10:58:18.956Z
---

## Goal

Help a writer see the exact words added or removed without losing the original text, the proposed text or their relationships.

## Ready for review

- [ ] Use one accessible comparison for changed text in story proposals, Bookkeeping summaries and Write & revise rewrites, including anchored beats with an empty excerpt. Show new material as additions and identify stale sources. Preserve whole-set Process review, per-suggestion Bookkeeping and explicit writing actions.
- [ ] Test empty changes, punctuation, whitespace, combining characters, non-Latin text, repeated words and long input. Bound work on large comparisons and keep full versions readable. At phone widths and by keyboard verify additions and removals are distinguishable without color and the reviewed bytes match what the action uses.
- [ ] Run `bun run check` in app.

## Scope

Presentation only. No fuzzy application, new mutation paths or editing of proposal commands. Update PRODUCT.md and DESIGN.md.
