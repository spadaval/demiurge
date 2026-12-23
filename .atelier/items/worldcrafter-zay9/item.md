---
schema: atelier.item
schema_version: 3
id: worldcrafter-zay9
title: Remove the inferred/asserted authority from facts and the timeline
status: open
mission: null
labels: []
priority: low
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2026-12-23T18:00:26.807Z
---

## Goal

Sumeet decided on 2026-12-23 (worldcrafter-opgy) that what the AI writes counts the same as what the writer writes, with no inferred mark. The code still carries the split: every fact value and timeline record has an `authority` of `asserted` or `inferred` (`app/src/world/facts.ts`), commands refuse to let an inferred value replace an asserted one (`app/src/time/commands.ts`, `app/src/world/store.ts`), and the scene stamp, inspector and gloss notes can show "inferred". No real code path writes an inferred value; only tests and the demo's sample notes do. Left in place, it invites the next feature to start using it.

## Done when

- [ ] No command takes an authority, no write is refused because of one, and the story-time stamp, inspector and bible notes no longer show "inferred".
- [ ] Worlds, history and JSON backups that hold an `authority` still open, and a test proves it for a value marked `inferred`.
- [ ] The demo's sample time note no longer says "inferred" or asks for confirmation, and `DESIGN.md` no longer describes an inferred time.

## Scope

In: the authority on facts and timeline records, its refusals and its marks.
Out: rewriting stored records only to drop the field. The "suggested" and "raised by model" labels. The subtext layer's own marks, which worldcrafter-vw7x plans.
