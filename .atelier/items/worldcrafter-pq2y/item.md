---
schema: atelier.item
schema_version: 3
id: worldcrafter-pq2y
title: Run final assembled Co-author eval and end-to-end continuity eval, and close worldcrafter-khao
status: open
mission: worldcrafter-4jvf
labels: []
priority: high
blocked_by:
- worldcrafter-nxmx
- worldcrafter-gdym
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T22:54:40.997Z
---

## Goal

Verify the assembled mission honestly on real models—proving both that the final expanded `write` schema remains lean and accurate after Schema v2 lands, and that the Co-author + Schema v2 catches more genuine structural contradictions end-to-end from raw braindumps than the pre-mission baseline—and close `worldcrafter-khao`.

Owes mission criteria 7 and 8:
- **Final assembled Co-author `N = 5` eval:** Re-run `worldcrafter-4c92`'s exact harness on the assembled build across the same named profiles (under the mission `$5` spend cap), reporting:
  - Final total prompt + tool schema character count (target `<= 14k` chars, well below the `22.6k` baseline);
  - Mean pass rate & spread on every comparable baseline case (including 40-event braindump dating and tiered kinds) scored separately from new-kind tasks;
  - Classification accuracy across the new Schema v2 homes (`Fact` vs `Relationship` vs `EntityState` vs `Etude` vs `Drive` vs `Count`).
- **End-to-end before/after continuity eval (proving the schema, not a hand-entered fixture):**
  - Both "before" (base `405ec020`) and "after" (assembled mission branch) start from the **same from-scratch braindump** and the **same drafted scenes containing 6–8 seeded structural contradictions** (e.g., character joining a defunct faction, actor using an item held elsewhere, actor in wrong location, impossible numeric rank/supply) plus **1–2 premature-secret `Knowledge` control cases** (which both builds should catch equally).
  - On BOTH builds, the **Co-author ingests the braindump itself** (zero hand-entered `EntityState` records!), then `Check scene` runs on each scene.
  - Report caught/seeded AND false alarms for both builds in the report / `docs/rebuild/`.
- **Close `worldcrafter-khao`:** Record Sumeet's 2026-12-25 decision and the empirical resolution from `worldcrafter-4jvf` (noting why no private fact table is published in this public repo) and close `worldcrafter-khao`.

## Ready for review

The lead refines the checkable list once `worldcrafter-nxmx` and `worldcrafter-gdym` land. It must verify the `N = 5` final assembled eval report, the end-to-end before/after braindump→`Check scene` continuity report with control cases and false-alarm counts, privacy denylist check (`check-private-terms.ts`), `worldcrafter-khao` closure, `cd app && bun run check`, and `bun run build`.

## Scope

In: Final `N = 5` Co-author eval run, end-to-end braindump→`Check scene` before/after continuity eval script and report, and closing `worldcrafter-khao`.
Out: New product features or schema changes (except minimal fixes required if the final eval exposes a genuine regression).
