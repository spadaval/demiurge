---
schema: atelier.item
schema_version: 3
id: worldcrafter-5y4f
title: Let Process recover from a model's mistake and read the world before proposing
status: building
mission: null
labels: []
priority: high
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Abdade9d8-51f7-480c-b541-a7186ea5fead%3Adelegate-task%3Aa8a3a769-bcd1-4914-bcce-04f63f390d31
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T04:19:50.261Z
---

## Goal

Scratchpad Process should end in story changes to look over nearly every time. Today one mistake in one tool call ends the run. Sumeet, 2026-12-23: "the scratchpad processing just doesn't work", after a run died on `addFact` with `about: ["actor-helios", ...]`, where a ref is written `actor:helios`. The staging loop (`app/src/agent/proposals.ts`, `stage`) stops at the first call whose arguments don't parse and never tells the model, so the model can't correct what the error message already explains. Process also can't see the world: it is offered only creation tools (`PROCESS_TOOLS` in `app/src/app/scratchpad-process.ts`), so on a world that has records it makes a second Helios, or fails on an ID that is taken, and it can't link an idea to a record that exists.

## Ready for review

- [ ] A tool call the story tools refuse comes back to the model as that call's result, with the reason, and the run goes on. This covers arguments that don't parse, a ref to a record that neither exists nor is created earlier in the run, and an ID that is taken. The model hears it at that call, not at the end of the run.
- [ ] A refused call is no part of the proposal. A run that ends with every remaining call valid is a pending review, as now.
- [ ] A saved run that held refused calls still loads and still equals its fresh simulation (`readProposal`). Proposals saved before this change still load.
- [ ] A run fails only when the provider fails, it is stopped, or the step limit is reached. A model that keeps repeating a mistake reaches the limit and fails with a reason a writer can read.
- [ ] Process can read the world: the model can find the people, places, things, facts and events that exist, and its changes can refer to them. The system prompt says to look before creating, to write refs as `kind:id` with an example, and to reuse what exists.
- [ ] Process can also propose changes to existing records with the update tools the proposal contract already allows (`PROPOSAL_MUTATIONS`).
- [ ] The Scratchpad itself still reaches a model only as the text the writer chose. What the confirmation shows as sent stays exact, including that world records can now be read.
- [ ] Tests cover: the run from the report (a dash-written ref, then the corrected call) ending pending; a ref to a missing record; a taken ID; a run that never corrects itself; reload of a saved run with refused calls.
- [ ] `bun run check` passes.

## Scope

- `app/src/agent/proposals.ts`, `app/src/agent/proposal-plan.ts`, `app/src/app/scratchpad-process.ts`, their tests, and `docs/rebuild/` where it describes staging.
- Not the review's layout or wording, and not where Process shows on the Scratchpad: a second item redesigns those. Leave `story-review.tsx` and `scratchpad-process-ui.tsx` alone except where a type forces a change.
- Not accepting part of a set.
