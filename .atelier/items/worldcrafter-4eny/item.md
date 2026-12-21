---
schema: atelier.item
schema_version: 3
id: worldcrafter-4eny
title: Track the focused Scratchpad tab consistently in the sidebar
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T03:21:21.935Z
---

## Goal

At 9564156 WorldSection in app/src/app/rail.tsx compares a document route parameter to SCRATCHPAD_TAB. The Scratchpad has no document parameter. Router aria-current already styles the link. Avoid two competing ways to say which page is current.

## Ready for review

- [ ] Use one reliable current-page indicator for Scratchpad. Test switching between it, World home and a document across split focus, Back and reload.
- [ ] Run `bun run check` in app.

## Scope

Sidebar markers and app tests only. Keep old links and tab keys.
