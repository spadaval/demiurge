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

Use the same workspace view for scene and other page hits, including live first article text, open loose drafts and legacy aliases. Avoid independent reads. Test removal of closed inline notes across scene, article and draft bodies. Find `stopped. Rain` across the omitted note in the word-count fixture and verify `check the date` is absent from matches and excerpts there. Search book and chapter `title` and `synopsis` only. Give each field a distinct test phrase and verify that container `notes` and book craft fields such as `summary` and `eraNotes` produce neither hits nor excerpts. Add local page and draft results under the scope in decisions.md. Provide stable identities, type, location and bounded contextual extracts, Unicode matching and deterministic ranking. Test membership changes, failed reads and recovery, stale results, held first saves, readers, world and version isolation and representative scale. No permanent index or external requests. Leave the dialog to worldcrafter-b8lv.
