---
schema: atelier.item
schema_version: 3
id: worldcrafter-8agg
title: 'Discovery and bookkeeping: suggestions, scene breakdowns, time placement'
status: draft
mission: null
labels:
- ai
- entities
- feature
priority: medium
blocked_by:
- worldcrafter-eh1z
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-10-17T07:07:33.751710277Z
---

## Goal

New entities and fact changes are suggested without the writer asking: first a heuristic tier for capitalised
candidates, then a background LLM pass that returns structured `DiscoveryResult`s. Suggestions show as inline
underlines with create, alias and dismiss actions, and dismissals persist. The same pass does the bookkeeping:
it breaks scenes down (POV, characters, setting, props, events) and places them in time from prose cues. That
data is applied directly and counts the same as what the writer enters, with no inferred mark (Sumeet,
2026-12-23, worldcrafter-opgy), and the writer's corrections are never overwritten.

## Done when

- [ ] Provisional: fixture-text scenarios show that: - canon suggestions appear and nothing canonical is written until accepted - dismissals persist - breakdowns and time placement are applied directly, with nothing for the writer to confirm - a writer's correction survives a rerun - editing the source block has its breakdown and placement worked out again Delivers S5.

## Unknowns

Whether structured output is reliable on local models (try grammar constraints). How often to run on slow
backends (probably once per scene when the writer leaves it, cached by content hash).

## Design

`docs/rebuild/entity-pipeline.md` (Stages 2–3, Surfacing), `docs/rebuild/story-time.md` (Bookkeeping by AI).

## Notes

- 2026-10-17 [note] From the 2ony story-time review (2026-10-17): (R8) the timeline commands removeConstraint, removeReveal, followFrame and addFrame take no authority, so an inferred (AI bookkeeping) caller could delete or replace asserted data. Add authority to them before the bookkeeping pass writes timelines. (R7) the AI's time placement must use placeScene; constrain cannot override a default placement.
- 2026-10-18 [note] From itgc (2026-10-18): building a timeline one command at a time costs ~12 ms per command at 2,000 events (each command parses, compiles twice and rewrites the whole record; 2,000 events ≈ 25 s). Add a batch timeline command before the bookkeeping pass writes timelines.
- 2026-10-29 [note] Moved out of the rebuild mission (worldcrafter-3otd) on 2026-10-29: it was planned for a manuscript-first app. Re-plan it under the story model (decision worldcrafter-ok5a, docs/rebuild/story-model.md) before scheduling it.
- 2026-11-05 [note] 2026-11-05: correction to the 2026-10-29 note: decision worldcrafter-03rp ended the typed story model (decision worldcrafter-ok5a is superseded) and the Structure first mission (worldcrafter-z9qs). Don't re-plan this under docs/rebuild/story-model.md. It stays in the loose backlog, unlinked from that mission, and is re-planned only if the notes-first mission (worldcrafter-p3k7) shows the product needs an app.
- 2026-12-23 [note] worldcrafter-opgy ended the inferred/asserted split, so the 2026-10-17 note's plan to give more timeline commands an authority no longer applies. The need under it stands: the pass must not delete or replace what the writer entered. The change log records the origin of every write, which may be enough to tell. Sumeet's objection was to asking the writer to review thousands of disconnected details, so weigh the suggestions half of this item (underlines and an inbox to accept or dismiss) against it before planning.
