---
schema: atelier.item
schema_version: 3
id: worldcrafter-uqj7
title: Edit optional craft, folder and article metadata through typed commands
status: building
mission: worldcrafter-o2wm
labels: []
priority: medium
blocked_by:
- worldcrafter-rlne
implementers:
- thread:delegated-task:command%3Amcp%3A38ab21ea-325e-404d-93cf-3df792442ee4%3Adelegate-task%3Afc470bda-8c2b-45dc-8cc9-b03b4cf57e1a
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T05:03:38.661Z
---

## Goal

Expose optional metadata to writers and agents through the same typed commands without requiring forms.

## Done when

- [ ] Round-trip world and book summary, genre, style, tense and POV defaults, era notes, folder description and default kind, article summary and aliases, article and scene tags and status, and bible creation and update times.
- [ ] Keep premise separate, preserve legacy matches and merge redirects, and test that bookkeeping targets summary while retaining notes.
- [ ] Use explicit mutation times for authored records as specified in decisions.md. Test unchanged saves, legacy reads and pristine starter data for zero timestamp churn.

## Scope

No identity semantics for worldcrafter-54d6 or automatic annotation work from worldcrafter-eh1z.
