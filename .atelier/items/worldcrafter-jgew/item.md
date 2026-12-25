---
schema: atelier.item
schema_version: 3
id: worldcrafter-jgew
title: Offer Draft only on a beat with no text, and Regenerate after that
status: changes_requested
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- 905adc02-8d96-421b-845f-771f42259f38
ready: null
trivial: null
caused_by: null
created_at: 2026-12-25T00:29:00.269Z
---

## Goal

A beat that had text offered Redraft beside it, and the AI text itself offered Regenerate under it. Both wrote another draft. Sumeet agreed on 2026-12-24 (`worldcrafter-7o4n`) to one button at a time: Draft while a beat has no text, and Regenerate after that.

## Ready for review

- [x] A beat with text has no Draft or Redraft button, and one without text has Draft.
- [x] Regenerate on a beat's AI text sends the same request again while the beat is as it was, so a note given with a draft, a direction given in Write and a change to match are all kept. Once the beat has changed, a new draft is asked for from the current plan.
- [x] Regenerate never says "The text was changed to match", because it wrote the text anew.
- [x] Beats in the margin don't overlap, however long their sentences are. `shots.ts` checks this in every picture, and the shot `beat-long` has a long one.
- [x] After such a Regenerate, "The text may not match this now" goes away, and stepping back to the older draft brings it back.
- [x] AI text that is only part of a beat's text is regenerated alone, and the writer's words around it stay.
- [x] For text that has no Regenerate (accepted, or the writer's own), "Ask for another draft…" takes a line saying what to do differently. Enter or "Draft again" sends it.
- [x] Ctrl or ⌘+Enter drafts a beat only while it has no text. On a beat with text it saves the sentence, and the text is changed to match, as when leaving the beat.
- [x] A beat with nothing but its "⋯" menu shows it at the end of its sentence.
- [x] `bun run check`, `check:regenerate` and `check:undo` pass, and the scene and beat shots pass at 3840x2160 and at 768x852 with a finger.

## Scope

The controls of a beat, their place in the margin, and what Regenerate asks for when AI text is all the text a beat has. Drafting, matching and the switch between drafts haven't changed.

## Report

A beat now has one way to get a draft at any moment. Draft goes away once there is text, and Regenerate takes over.

Removing the button alone would have lost something. Regenerate sends the request that made the text, so after a beat was changed it would have written for the old plan, and only Redraft wrote for the new one. Regenerate now reads the stored request, and makes a new one when it asks for this beat in other words, or when the text on the page is known to be written for another plan (`regenerateText` in `beat-drafting.ts`, `regenerate` in `generation.ts` and `generator.ts`).

A known limit: when a beat's text is part AI text and part the writer's, Regenerate still sends the request that part was made with, even if the beat changed since. "Change it to match" and "Ask for another draft…" cover the whole text.

### Responses

- 1-mj5g.1: fixed in 770d0867617df8c37c7a07282c4eccf2514354be
- 1-mj5g.2: fixed in 54eddcbb3973425d1e12c857816985a722013d11
- 1-mj5g.3: fixed in aafd6bb5708125cd823fd0ef8481af294053f7ec
