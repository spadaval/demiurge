---
schema: atelier.item
schema_version: 3
id: worldcrafter-ey04
title: Show how much storage a world uses in Settings, and measure what old merge bases cost
status: open
mission: worldcrafter-3z9j
labels:
- sync
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-11-23T02:34:36.364198251Z
---

## Goal

A writer can see how much of the browser's storage each world takes. Settings doesn't say today, and history only grows: about 118 MB for a year of heavy writing (`docs/rebuild/history.md`), and one merge of two worldlines kept 3.7 MB of base in the `measure:history` world at day 290 (notes of worldcrafter-mtnr).

This item was filed on 2026-11-23 to ask Sumeet for a rule that thins document snapshots. b0afc767 removed snapshots and the thinning code on 2026-12-23, when the change log replaced them, so that question is gone and an agent can do what is left. Nothing here deletes anything. If the measurements say old merge bases should go, propose the rule to Sumeet first, because it would delete stored data.

## Done when

- [ ] Settings, Worlds shows the storage the browser reports as used and available, and about how much each world takes, history included.
- [ ] `docs/rebuild/history.md` says what merge bases add over a heavy year with regular merges, and whether that needs a rule.
- [ ] `cd app && bun run check` passes.

## Scope

In: the Worlds section of Settings, `app/scripts/measure-history.ts` and the figures. Out: deleting history or bases, and the co-author library's working data (worldcrafter-57wx).
