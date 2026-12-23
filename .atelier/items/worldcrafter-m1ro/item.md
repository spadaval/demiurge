---
schema: atelier.item
schema_version: 3
id: worldcrafter-m1ro
title: See how a scene, an article or a paragraph got here, and take any of it back
status: building
mission: worldcrafter-cele
labels: []
priority: high
blocked_by:
- worldcrafter-cphx
implementers:
- thread:delegated-task:command%3Amcp%3A31e28896-dc37-4481-b49c-86397fd85774%3Adelegate-task%3A724b3b7f-b307-49f1-9541-594d05b0f1c2
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T03:00:49.809Z
---

## Goal

A writer can answer "what did this say before, and where did it come from?" for a scene, an article or one paragraph, and take back any earlier wording. Today Demiurge saves copies of every document and gives no way to open them.

## Done when

- [ ] Every scene, article and Scratchpad document has a **History** that lists its changes, newest first, with who made each and when. Typing appears as sessions of work, not one line per save.
- [ ] Choosing a change shows the document as it was then, with what changed marked. Nothing is altered by looking.
- [ ] The writer can restore the whole document to that moment or put back one paragraph. Both are ordinary changes that can be undone, and both work with the document open.
- [ ] From a paragraph, the writer can see its earlier wordings, including ones from before it was split, joined, moved or accepted from an AI segment where its ID survived, and the request behind any wording a model wrote.
- [ ] A document that has been deleted or put in Trash still shows its history from Trash.
- [ ] A document with 5,000 changes opens its history in under a second on this machine, measured in the Chromium trial.
- [ ] Local Chromium trials pass at 320, 860 and 1,400 pixels with keyboard and simulated touch. PRODUCT.md and DESIGN.md describe it.
- [ ] `cd app && bun run check` passes.

## Scope

In: the history of one document or paragraph. Out: the history of the whole world, which is worldcrafter-0e3x. History here reaches back to when recording began. Nothing older is kept (decision 7).
