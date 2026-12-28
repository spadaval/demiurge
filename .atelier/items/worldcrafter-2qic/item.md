---
schema: atelier.item
schema_version: 3
id: worldcrafter-2qic
title: Run assembled end-to-end verification and fresh usability walkthrough for worldcrafter-whvh
status: building
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by:
- worldcrafter-0tvf
- worldcrafter-oblq
- worldcrafter-x45c
implementers:
- thread:delegated-task:command%3Amcp%3A9f18731b-e768-4fb7-8ee0-8c292d6974da%3Adelegate-task%3A2d996502-3cf5-48d6-875a-c95e6adcbcae
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T07:12:07.961Z
---

## Goal

Verify the complete assembled `worldcrafter-whvh` build on `master` across every test suite, headless Chrome trial, sync/combine sweep, prompt-size budget, screenshot set, and a fresh read-only usability walkthrough before closing the mission.

Owes mission criterion 11:
- Run the complete assembled verification suite on `master`:
  - `cd app && bun run check` and `cd app && bun run build` (recording exact lazy `sucrase` chunk size or fallback)
  - `bun scripts/eval-coauthor.ts --measure-only` (confirming total serialized overhead `<= 16,500` chars)
  - Headless Chrome checks: `bun run check:script`, `bun run check:arrows`, `bun run check:undo`, `bun run check:regenerate`, `bun run check:first-prose`, `bun run check:co-author <dir>`, `bun run check:sync <dir>`, and the new beat-editor browser trial (on both `3840x2160` and `875x915` with touch)
  - Sync & combine trials: `bun scripts/combine-trial.ts` (ordinary and deletion sweeps with zero new failures beyond pre-existing `worldcrafter-dgc0` seed 986) and `bun scripts/sync-builds-trial.ts` (both `405ec020` and `d2b622d0` suites)
  - Visual verification: `bun run shots <dir>` across `3840x2160` and `875x915`, inspecting screenshots of the Notion-style Beat Editor (`Both` and `Beats` modes), World Rules page, Continuity + Pacing view, and Simulation UI
- Have a fresh read-only agent try the new Beat Editor, World Rules UI, and Simulation flow with only a writer's goal (no brief or code) and confirm no blocking usability issues remain.
- Fix any integration defect or polish issue uncovered during verification (or file a clean follow-up item if strictly out of scope), and record exact measured figures in the mission `## Result`.

## Ready for review

- [ ] `cd app && bun run check` and `cd app && bun run build` pass cleanly on assembled `master`, with exact measured lazy-chunk size and `eval-coauthor.ts --measure-only` (`<= 16,500` chars) recorded in the Report.
- [ ] All headless Chrome checks pass: `check:script` (including `StoryRule` isolation), `check:arrows`, `check:undo`, `check:regenerate`, `check:first-prose`, `check:co-author <dir>`, `check:sync <dir>`, and the beat-editor browser trial at `3840x2160` and `875x915`.
- [ ] `combine-trial.ts` (with migrated beats, `Scene.beats`, anchors, and rules; zero new failures beyond documented `worldcrafter-dgc0` seed 986) and `sync-builds-trial.ts` (both `405ec020` and `d2b622d0` suites) pass.
- [ ] `bun run shots <dir>` passes with zero overflow or covered controls on 4K and Z Fold across all new fixtures, visually inspected.
- [ ] Fresh read-only agent usability walkthrough of Beat Editor, World Rules, and Simulation reports no blocking issues.

## Scope

In: End-to-end assembled verification, minor integration fixes if found, fresh read-only usability walkthrough, and final mission metrics.
Out: New features beyond `worldcrafter-whvh` scope, live paid-model creative benchmarks, or D1 production changes.
