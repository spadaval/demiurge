---
schema: atelier.item
schema_version: 3
id: worldcrafter-rnxa
title: Keep saved Scratchpad proposal replay compatible when render tool description changes
status: open
mission: null
labels: []
priority: low
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-26T03:37:51.856Z
---

## Goal

Discovered during `worldcrafter-jpmc`: `worldcrafter-1tm3` added `"eras"` to the `render` tool description relative to `405ec020`. Because `readProposal` compares exact serialized tool definitions, older saved Scratchpad proposals that recorded the pre-`1tm3` `render` tool definition may fail replay. (May be superseded once `worldcrafter-qltf` retires staged Scratchpad proposals.)

## Ready for review

- [ ] Either keep `readProposal` tolerant of additive `render` tool description updates from `405ec020` (preserving compatibility for older saved proposals) or close as superseded once `worldcrafter-qltf` lands.
- [ ] Covered by a unit test replaying a saved `405ec020` Scratchpad proposal alongside `cd app && bun run check`.

## Scope

In: `readProposal` / `PROPOSAL_MUTATIONS` compatibility for older saved Scratchpad proposals.
Out: New proposal mutations or Schema v2 records (`worldcrafter-jpmc`).
