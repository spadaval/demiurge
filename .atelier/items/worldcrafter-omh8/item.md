---
schema: atelier.item
schema_version: 3
id: worldcrafter-omh8
title: List a text as out of date for stating a year only when the edit changed that year
status: open
mission: null
labels: []
priority: low
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T02:29:30.429Z
---

## Goal

After an edit, the agent and the writer are told which texts may still say the old version. When the record is an event, every text with the event's year in it is listed, even when the edit left the date alone. So real suspects are hard to find among them. Renaming one event of year 1 listed three records for "states its year 1", in the trial of worldcrafter-saek.

`app/src/story/mentions.ts` adds the pattern for a year ("states its") with no field, so nothing can tell that the date is not what changed. A count's value there has the same shape.

## Ready for review

- [ ] An edit that changes an event's label or summary, and not its date, lists no text for stating the year. One that changes the date still does. Tests cover both, and the same for a count's value.
- [ ] `cd app && bun run check` passes.

## Scope

In: `mentions.ts`, `edit-report.ts` and their tests. Out: how suspects are ranked.
