---
schema: atelier.item
schema_version: 3
id: worldcrafter-z36c
title: Recheck a writing request when the browser restores the page
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T18:38:20.161Z
---

## Goal

A late Write & revise response should not become usable under a different version of the same world. At f5242ef8, hold a simulated Describe response, dispatch persisted pagehide and pageshow events, then release it. At 320, 860 and 1,400 pixels the preview arrived and Insert worked. The source and version were unchanged. This simulated lifecycle did not demonstrate a real browser cache restoration, a version change or lost writing. Normal checkout and departure have guards.

## Ready for review

- [ ] Exercise a delayed response across a page lifecycle change with the same document ID and a changed active version. Cover Insert and Keep as alternative. Refuse stale actions without writing prose or provenance into the wrong version.
- [ ] Compare the writing slot in app/src/app/writing-work.ts with the lifetime and active version checks in bookkeeping-work.ts. Keep current work usable after an ordinary tab switch, allow a fresh request after restoration and preserve Stop and failed attempt inspection.
- [ ] Run `bun run check` in app. Distinguish synthetic page events from real browser cache restoration in the report.

## Scope

Write & revise, its document work lifetime and targeted tests. Keep drafts in memory. No change to automatic generation or Bookkeeping policy.
