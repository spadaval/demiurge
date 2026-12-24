---
schema: atelier.item
schema_version: 3
id: worldcrafter-oe4n
title: Say where a waiting Process review is, and list memberships with the people they join
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T05:51:36.478Z
---

## Goal

Two leftovers in the Process review after worldcrafter-ipub. When a second run is refused because a review waits, the message says to open "the saved story review", a list that worldcrafter-ipub removed (finding worldcrafter-ipub/1-onkn.1). And the review column has a heading "Memberships", which is the story model's term and not a writer's.

## Ready for review

- [ ] The refusal says where the waiting review is: Process's menu on the Scratchpad, or Home.
- [ ] The column has no "Memberships" heading. A membership stands with the people and groups it joins, in a writer's words, and can still be left out on its own.
- [ ] `bun run check` passes, and the review shots at 1440x900 and 390x844 are looked at.

## Scope

- `app/src/agent/proposals.ts` for the sentence, `app/src/app/story-review.tsx` and its CSS and tests for the heading.
