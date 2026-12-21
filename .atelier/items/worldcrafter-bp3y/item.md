---
schema: atelier.item
schema_version: 3
id: worldcrafter-bp3y
title: Check what the viewpoint character and the reader know at a scene
status: building
mission: worldcrafter-b62u
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aae95b015-c348-4d08-90ef-bad3f3303457%3Adelegate-task%3A715a0494-b183-40c4-8f4b-0826b6a47406
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T10:59:47.526Z
---

## Goal

From a scene, open At this point to see what happened, what the viewpoint character believes, what the reader knows and what changes here. Keep free-text beat intentions visibly separate from recorded tellings.

## Ready for review

- [ ] Open the check from the scene record in the inspector, including a planned scene with no DocumentSession. Verify it creates no document and remains reachable from a written scene and in a read-only workspace.

- [ ] Test an out-of-order revelation, a competing account, a belief beginning or ending at an event, withholding versus telling and a differently worded beat note. Check the same fact untracked, explicitly known and believed, even when viewpointGap returns undefined for all three. Cover no viewpoint, unplaced events and missing prose.
- [ ] Check a planned and written scene, including a move, Trash and restoration. Watch ordering and disclosures update without changing the story, annotations or model input. Verify readers, split panes, keyboard and phone widths. Update PRODUCT.md and DESIGN.md.
- [ ] On written scenes, make that same check reachable from the writing in readers and split panes. Read saved beat annotations without mounting an editable controller. Verify no new toolbar button, annotation writes or model calls, including on missing data or read failure.
- [ ] Run `bun run check` in app.

## Scope

A compact on-demand scene check using active records and existing beat notes. Keep beat notes separate from typed disclosures. No prose inference, automatic tellings, second timeline or changes to existing knowledge semantics.
