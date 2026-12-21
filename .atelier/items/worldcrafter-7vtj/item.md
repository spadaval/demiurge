---
schema: atelier.item
schema_version: 3
id: worldcrafter-7vtj
title: Download the current manuscript as readable Markdown from World home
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
created_at: 2026-12-21T18:42:41.899Z
---

## Goal

Download a readable .md manuscript from World home while offline. Distinguish it from a complete JSON backup. A refused save, incomplete read or unresolved generation must never produce an apparently complete file.

## Ready for review

## Scope

Use one current selection for the entire file. Verify complete Markdown and filename, membership changes in telling order, unassigned scenes, repeated names, empty sections, special characters, links and rich text. Recheck across editing, save failures, replacement, removal and late reads. Keep reader download read-only. Test cleanup, cancellation or retry, narrow layouts and the existing JSON and Git paths. Document inclusions and limitations.
