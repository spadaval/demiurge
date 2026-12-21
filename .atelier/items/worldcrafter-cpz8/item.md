---
schema: atelier.item
schema_version: 3
id: worldcrafter-cpz8
title: Process a Scratchpad selection or the whole page without changing the original
status: building
mission: worldcrafter-ygt7
labels: []
priority: medium
blocked_by:
- worldcrafter-t0jq
implementers:
- thread:delegated-task:command%3Amcp%3Ab9b2666f-9f91-429a-8f99-ef883d0ec4a2%3Adelegate-task%3A60031e6a-a130-458c-b218-e7686938cb15
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T03:23:59.773Z
---

## Goal

Offer Process on the live Scratchpad for a selection or the whole page. Let the writer see what will be sent and review the resulting set before changing the story.

## Done when

- [ ] Preserve the chosen text across toolbar focus. A lost selection cannot send the whole page. Exercise selection after an earlier whole-page run. Verify outgoing calls, saved packets, history, tool results and retries exclude unselected pad text.
- [ ] With a simulated model create linked entries, facts and drives through the shared review. Test failure, cancel, retry, reload, switching and edits during generation. Never replace or clear the source. Retain first-save and ordinary context isolation.
- [ ] Check keyboard, touch, split ownership and reader restrictions. Update PRODUCT.md, DESIGN.md and the relevant request documentation.
- [ ] Start a stage-mode proposal through the shared service. Include model work and stage writes in the departure and checkout guards. No interrupted Process run can reach live execution on resume.
- [ ] Use the configured agent profile and one outstanding set per world. Show the pending review before another run. Test mixed steps with forward references, caller-supplied IDs, a failed final response and isolated retry using the staged contract.
- [ ] Run `bun run check` in app.

## Scope

Scratchpad input, explicit payload preview, isolated run and return to review. No automatic submission or new chat destination.
