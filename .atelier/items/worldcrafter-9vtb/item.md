---
schema: atelier.item
schema_version: 3
id: worldcrafter-9vtb
title: Change one thing in the story and review what has to follow from it
status: open
mission: null
labels:
- needs-human
- feature
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-22T20:42:26.719Z
---

## Goal

A writer says "she dies in chapter 4 instead" and Demiurge finds what later depends on the old version and proposes changes to review together. Today `trace` can list what a change touches, but nothing works out what should follow from it.

Sumeet asked on 2026-12-22 for this to be kept as an idea. It is useful for any linear story. It is also the test for branching manuscripts (worldcrafter-okm8): if the agent can't follow consequences along one route, it won't manage several.

This needs a plan of its own before anyone starts it.

## Done when

- [ ] A plan agreed with Sumeet replaces this list.

## Unknowns

- How reliably a model finds real consequences. Measure this first, on a fixture story with known ones, counting both misses and false alarms.
- How much the story bible's records can find without a model.
- Whether changes to existing prose can join a saved proposal. Proposals currently hold story records only. worldcrafter-yx9v covers edits to prose.
- How to review a change that touches many scenes without approving it blindly.

## Scope

In: linear manuscripts. Out: branches and rejoining.
