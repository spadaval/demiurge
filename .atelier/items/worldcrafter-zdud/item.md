---
schema: atelier.item
schema_version: 3
id: worldcrafter-zdud
title: Wire typed beats and reliesOn into worldStateAt, sceneCheck, contradictions, trace, and Co-author tools
status: building
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by:
- worldcrafter-10u4
implementers:
- thread:delegated-task:command%3Amcp%3A7045c948-1d89-4160-9acd-d9e933cce0af%3Adelegate-task%3A199a058c-5ca9-4639-8ba2-1ddf5580c8bb
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T06:56:45.825Z
---

## Goal

Connect first-class typed `Beat` records and `Scene.reliesOn` into the temporal, epistemic, contradiction, tracing, drafting, and Co-author layers, respecting intra-scene beat order so earlier beats never leak later beats' reveals.

See [architecture.md](../../missions/worldcrafter-whvh/architecture.md) §§1 and 4.

Owes mission criterion 4:
- Implement both `effectiveSceneLinks(story, scene)` (for what later scenes inherit) and ordered per-beat `beatWorldContext` / `toldBeforeBeat` (so Beat `k` sees Scenes `0..S-1` plus Beats `0..k-1`, never leaking Beat `k+2`'s reveal into Beat `k`'s draft brief).
- Wire beat links across ALL consumers: `learning.ts`, `scene-check.ts`, `world-state.ts`, `scene-evidence.ts`, `story.ts:questionState`, `threads.ts:unusedSetUps`, `queries.ts`, `layers/bible.ts`, and `beat-drafting.ts` / `beat-telling.tsx` / `writing-work.ts`.
- Extend `app/src/story/contradictions.ts` to catch:
  - Intra-scene beat chronology inversions (unless the later beat has `flashback: true`).
  - Intra-scene plant/reveal inversions (`paysOff` or `reliesOn` before the beat that first `plants` or `reveals` the ref).
  - Unmet `Scene.reliesOn` / `Beat.reliesOn` (`Ref`-based prerequisites).
- Upgrade `app/src/story/trace.ts` so changes to a record linked to a beat pinpoint that beat (and its anchored blocks when supplied) ahead of keyword suspects.
- Expose `beats`, `Event.tags`/`location`/`canon`, `Scene.reliesOn`, and `Etude.trajectory` in Co-author `write`, `read`, `search`, and `check` (using `ensureSceneBeatsMigrated` on closed scenes and compact schema signatures keeping total serialized prompt + tool overhead well within the `<= 16,500` char mission ceiling).

- Lead's note after `worldcrafter-8xec` landed (architecture.md section 10): add `setEventDetails` to `changedRef` in `story/edit-report.ts`, so that changing an event's location, tags or canon traces its stale dependents (review finding `worldcrafter-8xec/1-mi2x.1`), and wire the five fields into `scene-evidence.ts`, `learning.ts` and `context/gather.ts` where they have a use.

- Lead's note after `worldcrafter-10u4` landed (architecture.md section 10): beats are written only with the story commands `addBeat`, `setBeat`, `setBeatLinks`, `setBeatEvents`, `setBeatPressures`, `moveBeat` and `removeBeat` through `executeStoryPlan`, which moves a scene's older beats itself. Two of that item's known limits fall to this one where they are cheap: `setBeatLinks` doesn't report links it dropped, and an edit report doesn't name beats.

## Ready for review

- [ ] `effectiveSceneLinks` and ordered `beatWorldContext` / `toldBeforeBeat` feed `learning.ts`, `scene-check.ts`, `world-state.ts`, `scene-evidence.ts`, `story.ts:questionState`, `threads.ts:unusedSetUps`, `queries.ts`, `layers/bible.ts`, and `beat-drafting.ts`. Tests verify: (a) Beat 1's draft brief keeps a fact withheld even when Beat 3 reveals it, (b) `questionState` and `unusedSetUps` honor beat-only reveals/plants/payoffs, and (c) reordering beats updates disclosures accurately.
- [ ] `storyContradictions` detects intra-scene beat chronology inversions (skipping `flashback: true`), intra-scene plant/reveal inversions, and unmet `Ref`-based `reliesOn` on scenes and beats, without flagging untyped plain-text beats.
- [ ] `trace` ranks affected beats (and anchored paragraphs when provided) above fuzzy keyword suspects.
- [ ] `beat-drafting.ts` and `beat-telling.tsx` read/write `storyRecords` beats without breaking bidirectional sync.
- [ ] Co-author `write`, `read`, `search`, and `check` handle `beats` (including writing to a closed legacy scene via `ensureSceneBeatsMigrated`), `Event.tags`/`location`/`canon`, `Scene.reliesOn`, and `Etude.trajectory`; `asWritten` round-trip tests pass; and `bun scripts/eval-coauthor.ts --measure-only` stays `<= 16,500` chars.
- [ ] `cd app && bun run check` and `cd app && bun run build` pass.

## Scope

In: Ordered beat visibility & roll-up across story queries/context/bible layers, `contradictions`, `trace`, `beat-drafting`/`beat-telling`, and Co-author tools.
Out: Inline Notion-style Plate editor UI (`worldcrafter-vrfy`), `StoryRule` (`worldcrafter-dgiq`), pacing/counterfactuals (`worldcrafter-meyc`), and D&D simulation (`worldcrafter-cwqk`).
