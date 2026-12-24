---
schema: atelier.item
schema_version: 3
id: worldcrafter-zg88
title: Change a beat to match when its text is changed by hand
status: changes_requested
mission: null
labels: []
priority: medium
blocked_by: []
implementers:
- 665bfe62-a191-48a8-8882-ac5db44dfd96
ready: null
trivial: null
caused_by: null
created_at: 2026-12-24T02:56:26.121Z
---

## Goal

A writer should be able to change a scene by changing its text, and have its plan follow. This is the other half of worldcrafter-zvc9, which changes a beat's text when the beat is changed. Sumeet: "edit a scene by editing beats, or the raw text, or the subtext, and have everything else edit to match". The same three rules hold: what the writer just touched stays put and the rest moves to match; change as little as possible, straight away and marked, with the old wording one press away; and stop at the edge of the scene.

## Ready for review

- [x] When the caret leaves a beat's text that the writer changed by hand, the Writing model is asked whether the beat still tells it. If not, the beat's words change to match, including what it keeps hidden. The text never changes.
- [x] This happens with the beats hidden too, and when the writer goes to another control or page.
- [x] The beat says "Updated" with Put it back and Keep, without moving the text. Put back, it says its text may not match.
- [x] A beat that still tells its text shows nothing. New punctuation, capitals or spaces send no request.
- [x] Nothing the writer did since is overwritten: a beat or text changed while the model reads is left alone.
- [x] A draft, or another version of the text, is not taken for the writer's own change.
- [x] A failure leaves nothing to dismiss, and is asked again the next time the caret leaves.
- [x] A changed text saved on a second try can be put back, and says it was changed (worldcrafter-zvc9, 2-kmbb.5). After a reopen, the model isn't told what an older draft was written for (2-kmbb.6).
- [x] `bun run check`, the seven Chrome checks, and `bun run shots` at 1440x900 and 390x844 pass.

## Scope

- `app/src/app/`: `beat-telling.tsx` (new), `beat-drafting.ts`, `beats.tsx`, `beats.css`, `gloss.tsx`, `writing-work.ts`; the demo model; `scripts/shots.ts`; DESIGN.md and PRODUCT.md.
- Not text that belongs to no beat, and not other scenes.

## Report

- Leaving text whose words changed sends one request, with the same context as Suggest beats. A writer who moves between beats while revising sends several.
- Each beat remembers the text it was last known to tell, and all of them are compared when the caret moves on. A question that got no answer is remembered after the page closes, until the app is reloaded. Undoing a change the beat already followed sends another request.
- After a reopen, stepping to an older draft still shows no warning: what a version was written for isn't stored, so the app doesn't know, and it no longer guesses to the model.
- Checked: `bun run check` (5,317 tests), the seven Chrome checks, and 132 shots at each size, one of them new for a beat changed to match.
- Not tried with a real model.
- Review is by Opus 5.6, as Sumeet asked for this work.

### Responses

- 1-1jv4.1: fixed in b44c9b5d1c95d182710837d5874125a5bdb7bb86
- 1-1jv4.2: fixed in b44c9b5d1c95d182710837d5874125a5bdb7bb86
- 1-1jv4.3: fixed in b44c9b5d1c95d182710837d5874125a5bdb7bb86
