---
schema: atelier.item
schema_version: 3
id: worldcrafter-57wx
title: Drop pi-durable's working data for idle discussions, about 260 MB a heavy year on each device
status: open
mission: null
labels: []
priority: low
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T05:06:23.360Z
---

## Goal

A writer who talks to the co-author a lot doesn't have their device fill up with data nobody reads. `pi-durable`'s own state (`<session>/state/*` in `agentRecords`, `app/src/agent/durable.ts`) takes about 260 MB on a device in a heavy year (measured in worldcrafter-2tw1), and nothing deletes it. It never goes to the server, and it can be made again from the discussion's pieces: `app/src/talk/long.test.ts` deletes it and goes on.

## Ready for review

- [ ] A discussion that has been idle keeps no such state on the device, and going on with it works as before.
- [ ] Nothing is deleted while a turn is running, unfinished or offering "Try again", in this tab or another.
- [ ] What a heavy year then takes is measured and written in `docs/rebuild/story-agent.md`.
- [ ] `cd app && bun run check` passes.

## Scope

In: the library's state. Out: the discussion's own pieces, which are its history and are never deleted here.
