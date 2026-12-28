---
schema: atelier.item
schema_version: 3
id: worldcrafter-cwqk
title: Build epistemically blindfolded actor simulator and Narrative Director multi-pass engine
status: building
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by:
- worldcrafter-zdud
- worldcrafter-meyc
implementers:
- thread:delegated-task:command%3Amcp%3A8bfddc54-6042-4b31-a14d-e7f77c6aee0b%3Adelegate-task%3A1bac50d7-1d19-4c87-adc7-a36e0491db9f
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T06:57:07.281Z
---

## Goal

Build the forward D&D-style simulation engine: mechanically blindfolded character passes ("Play actor X") followed by a Narrative Director (GM) synthesis pass that combines honest actor moves with unresolved promises, clocks, active Fronts, canon anchors, and pacing diagnostics.

See [decisions.md](../../missions/worldcrafter-whvh/decisions.md) Fork 5 and [architecture.md](../../missions/worldcrafter-whvh/architecture.md) §8.

Owes mission criterion 9:
- Build pure `app/src/story/actor-sim.ts` with a strict mechanical epistemic blindfold:
  - `buildActorContext(story, chronology, { actorId, atEventId, sceneId?, situation })` requires an explicit `atEventId` or a scene with a resolved opening event (`sceneWorldContext.opens`); returns a typed `err` if neither is placed (never guesses chronology).
  - Applies `learning.ts:278-295` Version precedence: if `actorId` holds a `Knowledge` record of a `Version` of event `E`, passes ONLY that `Version`'s text and suppresses `event.summary`.
  - Strips future `DriveTurn`s (keeps only turns strictly before `atEventId`), includes only `status === "holds"` `EntityState` and `inventory` (excludes `uncertain` candidates), applies a closed-world default for `Fact`s lacking a holding `Knowledge` record (explicitly tested; leaves `worldcrafter-lfyv` open for Sumeet), and excludes `Actor.notes` by default (uses `Actor.summary`).
  - Separates actor-visible `situation` from author-only `directorNotes` (passed exclusively to the Director, never to Player actors).
- Build `app/src/agent/simulate.ts`:
  - **Player passes:** Runs parallelizable model calls (one per selected actor) with `tools: []` and empty chat history regardless of active role defaults (`agent/profiles.ts:15-38`), `AbortSignal` cancellation, and stored inspectable requests, parsing `{ intent, action, spokenOrInternal, reasoning, wouldChangeMindIf }`.
  - **Director (GM) pass:** Feeds Player outputs + full author board (`sceneWorldContext`, `directorNotes`, unresolved `ReaderQuestion`s, unused `plants`, `Count`s near thresholds, active `Etude`s with `trajectory` Fronts, upcoming `canon` events, `analyzePacing` signals, and enabled `StoryRule` summaries) to produce a reviewable `SimulationProposal` (`summary`, proposed typed `Beat` drafts, optional `retconSuggestions`). Never writes to canon automatically.
- Expose a clean `simulate` tool to Co-author (requiring `atEvent` or a placed `scene`, plus `actors`, `situation?`, `directorNotes?`) within the `<= 16,500` char mission ceiling.

## Ready for review

- [ ] `app/src/story/actor-sim.ts` requires an explicit `atEvent` or placed scene (returning a typed error when unplaced) and enforces all epistemic blindfold rules. Named unit tests verify: (a) participant holding a false `Version` never receives the true `event.summary`, (b) future `DriveTurn`s are stripped, (c) uncertain `inventory`/`EntityState` candidates are excluded, (d) unrecorded `Fact`s are excluded under the closed-world default, (e) `Actor.notes` and `directorNotes` never appear in Player context.
- [ ] `app/src/agent/simulate.ts` runs Player calls with `tools: []` and empty conversation history (tested directly on the final outgoing `LlmRequest` even when the configured profile is `plan`), supports `AbortSignal` cancellation, logs inspectable requests, runs the Director pass returning structured `SimulationProposal` (`summary`, typed `Beat` drafts, `retconSuggestions`), and never mutates canon on its own.
- [ ] Co-author exposes the `simulate` tool, verified by stub-LLM runner tests (`app/src/agent/stub-llm.ts`), with `eval-coauthor.ts --measure-only <= 16,500` chars.
- [ ] `cd app && bun run check` and `cd app && bun run build` pass.

## Scope

In: `actor-sim.ts`, `simulate.ts`, Co-author `simulate` tool wiring, request logging/inspection, and adversarial outgoing-request/stub-LLM tests.
Out: Scene / "What happens next" UI (`worldcrafter-0tvf`) and full assembled mission verification (`worldcrafter-2qic`).
