---
schema: atelier.item
schema_version: 3
id: worldcrafter-owhi
title: Open one Discussions page and keep unanswered contradictions in Continuity
status: building
mission: worldcrafter-ygt7
labels: []
priority: medium
blocked_by:
- worldcrafter-598n
implementers:
- thread:delegated-task:command%3Amcp%3Aa7e27132-540d-4add-8839-eaa47dc9dad7%3Adelegate-task%3A6ed40516-85be-4cd6-9c5a-6ca1a7a680cc
ready: null
trivial: null
caused_by: null
created_at: 2026-12-21T03:23:43.332Z
---

## Goal

Make Discussions the single entry for conversations. Keep retained contradictions and their count visible in Continuity.

## Done when

- [ ] Replace the separate World Talk, Open topics and mixed Inbox controls. Keep model-raised, open, archived and resolved discussions reachable. Remove village pump copy and distinguish Open questions from discussions.
- [ ] Open old /talk, /topics, /topics/closed, /inbox and individual topic links and saved tabs after reload. Check Back, keyboard, phone widths, split panes, focus and mixed counts before and after resolution. Update PRODUCT.md, DESIGN.md and the Talk documentation.
- [ ] Run `bun run check` in app.

## Scope

Navigation and labels over existing identities. No new model-raised topic tool or unrelated continuity changes.
