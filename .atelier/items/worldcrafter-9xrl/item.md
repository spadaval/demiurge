---
schema: atelier.item
schema_version: 3
id: worldcrafter-9xrl
title: Sync every version of a world
status: open
mission: worldcrafter-ezlm
labels: []
priority: high
blocked_by:
- worldcrafter-avfl
- worldcrafter-0e3x
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T05:20:06.268Z
---

## Goal

Every version of a world is on every device. A writer can try another ending on the laptop and read it on the phone.

## Done when

- [ ] Versions, with their names, starting moments and archive state, reach every device, and each version's changes and records stay its own.
- [ ] Which version a device is on is that device's choice.
- [ ] Switching versions between two syncs, online and offline, never puts one version's records into another. Tests include unsent changes in both.
- [ ] **Use this version as Main** reaches the other devices, including one with unsent changes to Main.
- [ ] `cd app && bun run check` passes.

## Scope

The lead completes this list once worldcrafter-0e3x has landed and says where versions are recorded.
