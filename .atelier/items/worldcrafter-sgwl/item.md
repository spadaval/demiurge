---
schema: atelier.item
schema_version: 3
id: worldcrafter-sgwl
title: Find pages and remembered lines without mixing worlds or showing removed writing
status: open
mission: worldcrafter-ey1n
labels: []
priority: medium
blocked_by:
- worldcrafter-rub3
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T18:42:42.430Z
---

## Goal

Find a remembered line, a named page or an alias in the current world. A writer should be able to tell which of several identically named pages matched without seeing private or removed material.

## Ready for review

## Scope

Use the shared active selection for scene hits. Add local page and draft results under the scope in decisions.md. Provide stable identities, type, location and bounded contextual extracts, Unicode matching and deterministic ranking. Test membership changes, failed reads and recovery, stale results, held first saves, readers, world and version isolation and representative scale. No permanent index or external requests. Leave the dialog to worldcrafter-b8lv.
