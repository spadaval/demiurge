---
schema: atelier.item
schema_version: 3
id: worldcrafter-opgy
title: Decide whether timeline values the story agent writes are marked inferred
status: in_review
mission: null
labels:
- decision
- needs-human
priority: medium
blocked_by: []
implementers:
- ad7a343d-6c9f-4a20-8c21-1a3ad43d27ec
ready: null
trivial: null
caused_by: null
created_at: 2026-11-23T04:13:38.456282038Z
---

## Goal

The story tools (`app/src/story/tools.ts`, worldcrafter-7r87) and the agent runner (worldcrafter-667u) write timeline positions and constraints with no `authority`, so a value the model made up counts as asserted, the same as one the writer typed in the CLI. Both implementers left this open as a product decision: should model-written timeline values be marked `inferred` so the writer can tell them apart and contradictions weigh them less?

## Done when

- [x] Sumeet has decided whether positions and constraints written through the story tools by the agent carry `authority: inferred` (or another mark) instead of counting as asserted, and the decision is recorded here.
- [x] If the answer changes behaviour, an item to build it is filed.

## Scope

In: the decision.
Out: building it.

## Report

Sumeet decided on 2026-12-23: no. Values the story agent writes count the same as the writer's and carry no inferred mark. The reason, in Sumeet's words: "what we're actually asking the user to do is read through and review _thousands_ of random disconnected details, completely destroying the benefits of our system."

What the agent writes today doesn't change, because it already counts as asserted. The design docs said otherwise, so the rule is gone from `docs/rebuild/story-time.md`, `story-agent.md`, `entity-pipeline.md`, `story-model.md` and `PRODUCT.md`, and worldcrafter-8agg no longer plans to build it. `DESIGN.md` still describes the "inferred" label because the app can still show it; worldcrafter-zay9 removes both, with the unused code.

No tests were run by hand: only docs and records change.
