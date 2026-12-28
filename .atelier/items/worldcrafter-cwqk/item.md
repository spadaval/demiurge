---
schema: atelier.item
schema_version: 3
id: worldcrafter-cwqk
title: Build epistemically blindfolded actor simulator and Narrative Director multi-pass engine
status: open
mission: worldcrafter-whvh
labels: []
priority: high
blocked_by:
- worldcrafter-zdud
- worldcrafter-meyc
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T06:57:07.281Z
---

## Goal

Build the forward D&D-style simulation engine: epistemically blindfolded character passes ("Play actor X" seeing strictly what that actor knows, believes, holds, and wants) followed by a Narrative Director (GM) synthesis pass that combines honest character moves with unresolved promises, clocks, Fronts, canon anchors, and pacing diagnostics.

See [decisions.md](../../missions/worldcrafter-whvh/decisions.md) Fork 5 and [architecture.md](../../missions/worldcrafter-whvh/architecture.md) §8.

Owes mission criterion 7:
- Build pure `app/src/story/actor-sim.ts`:
  - `buildActorContext(story, chronology, { actorId, atEventId, sceneId?, situation })` derives a deterministic, actor-only context packet from `worldStateAt` + `sceneWorldContext` (actor profile, live `Drive`s, active `Membership`s/`Relationship`s, `EntityState`/`inventory`, prior participated events, and `Knowledge` holding at `atEventId`, including false `Version`s they believe).
  - Strictly excludes every secret `Fact`, future `Event`, hidden `Version`, `OpenQuestion` answer, and other actor's private `Drive`/`Knowledge` not held by `actorId` (proven by adversarial spoiler-leak unit tests).
- Build `app/src/agent/simulate.ts`:
  - **Player passes:** Runs one model call per selected actor over existing provider/role bindings using `buildActorContext` (parallelizable, `AbortSignal` cancellable, every request stored/inspectable via existing request provenance), parsing structured output (`intent`, `action`, `spokenOrInternal`, `reasoning`, `wouldChangeMindIf`).
  - **Director (GM) pass:** Feeds all Player moves + full author board (story-so-far, unresolved `ReaderQuestion`s, unused `plants`, `Count`s near thresholds, active `Etude`s with `trajectory` Fronts, upcoming `canon` events, `analyzePacing` diagnostics, and enabled `StoryRule` summaries) to produce a reviewable `SimulationProposal` (`summary`, proposed typed `Beat` drafts, and optional `retconSuggestions` when honest actor choices diverge from a `canon` anchor).
  - Never mutates canon automatically.
- Expose a clean `simulate` tool to the Co-author (taking `{ actors, atEvent?, scene?, situation? }`) so the Co-author can run actor/Director simulations during planning conversations.

## Ready for review

- [ ] `app/src/story/actor-sim.ts` builds deterministic actor-scoped epistemic packets; adversarial unit tests verify zero leakage of concealed facts, other actors' private drives/knowledge, true events behind false believed `Version`s, or future events.
- [ ] `app/src/agent/simulate.ts` executes parallel blindfolded Player passes followed by a Narrative Director pass over existing provider/role bindings, supports clean `AbortSignal` cancellation, stores inspectable requests, parses structured `SimulationProposal` outputs (including typed beat drafts and `retconSuggestions`), and never mutates canon on its own.
- [ ] Co-author exposes the `simulate` tool within the compact schema budget, verified by stub-LLM runner tests (`app/src/agent/stub-llm.ts`).
- [ ] `cd app && bun run check` and `cd app && bun run build` pass.

## Scope

In: `actor-sim.ts`, `simulate.ts`, Co-author `simulate` tool wiring, request storage/inspection integration, and deterministic unit/stub-LLM tests.
Out: Scene / "What happens next" UI wiring and final assembled browser/visual verification (`worldcrafter-0tvf`), or live paid-model creative benchmarks.
