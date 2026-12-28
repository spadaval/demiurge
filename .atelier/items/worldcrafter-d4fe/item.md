---
schema: atelier.item
schema_version: 3
id: worldcrafter-d4fe
title: Tell each simulated character who else is in the room
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-28T17:49:06.817Z
---

## Goal

In a simulation (`worldcrafter-cwqk`, `worldcrafter-0tvf`) each chosen character is played knowing only what the story records that they know. A fresh agent trying Simulate on 2026-12-28 read what each character was sent and found less than it expected: neither was told the other was there, and neither was told what had just happened in the scene (`/home/supadava/demiurge-usability-2026-12-28/desktop/048`, `052`, `fold/038`). The engine's design says who else is present has to be typed into "What they all see and hear".

The writer chose the characters for the room, so each of them can be told who the others are without giving anything away that the writer did not put there. Tell each Player the names of the other chosen characters, as they would know them.

Two related things are not for this item. A character is not told facts about themselves that have no knowledge record (Kesh was not told that he sold the secret of the seal): that is the closed-world default of `decisions.md` Fork 5 in mission `worldcrafter-whvh`, and whether a fact about someone is known to them is part of `worldcrafter-lfyv`, which is Sumeet's to decide. And what just happened in the scene reaches a character only through events they took part in.

## Ready for review

- [ ] Each Player's request names the other chosen characters as present, and nothing else about them that the character is not recorded as knowing. The marker test in `story/actor-sim.test.ts` covers it: another character's summary, wants and knowledge still never appear.
- [ ] A character who is not recorded as knowing another's name is told of them in a way that gives no name away, or the item says why a name in the room is fair.
- [ ] `docs/rebuild/simulation.md` says what a character is told about who is present.
- [ ] `cd app && bun run check` passes, and `bun run build && bun run check:simulation <dir>` passes.

## Scope

In: who else is present, in a Player's request.
Out: what a character knows about themselves (`worldcrafter-lfyv`), and telling characters what happened in the scene so far.
