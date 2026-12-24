---
schema: atelier.item
schema_version: 3
id: worldcrafter-zvc9
title: Change a scene's text to match when one of its beats is changed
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
created_at: 2026-12-24T02:10:57.284Z
---

## Goal

A writer should be able to change a scene by changing its plan. Today, editing a beat only says that its text may no longer match. Sumeet: "edit a scene by editing beats, or the raw text, or the subtext, and have everything else edit to match". This is the first half, from a beat and what it keeps hidden to its text. The other half, from the text to its beat, is the next item.

Three rules were agreed with Sumeet: what the writer just touched stays put and the rest moves to match; change as little as possible, straight away and marked, with the old wording one press away; and stop at the edge of the scene.

## Ready for review

- [x] Leaving a changed beat that has text changes that text to match, with no press. The model gets what the beat said, what it says now and the text, and is asked to keep every sentence that still fits. No other text changes.
- [x] The beat says the text was changed. Put it back restores the old text without asking the model, and Keep settles it.
- [x] Text the model gives back unchanged stays as it was, with no AI mark and no new draft.
- [x] Several beats changed in a row are matched one after another. A beat changed again while its text is being changed starts over, and the model is told what the beat said when the text was written.
- [x] A change nobody pressed for leaves no error when it fails: the beat says its text may not match, with Change it to match. Pressed for, it says why it failed and can be tried again.
- [x] Italics, bold and links in the text reach the model and survive. Text holding anything it can't give back (headings, lists, struck text) is only changed on request.
- [x] Moving a beat, and Ctrl+Enter or Redraft on a changed one, ask for no second change.
- [x] Cutting a planned next scene's beats keeps who was taken out and added (worldcrafter-szwu, 2-loud.4).
- [x] `bun run check`, the seven Chrome checks, and `bun run shots` at 1440x900 and 390x844 pass.

## Scope

- `app/src/app/`: `beat-drafting.ts`, `beats.tsx`, `beats.css`, `writing-work.ts`, `what-next.ts`; `app/src/content/generated-text.ts`; the demo model; `scripts/shots.ts`; DESIGN.md and PRODUCT.md.
- Not the text changing its beat, and not other scenes.

## Report

- This reverses DESIGN.md's "Nothing is rewritten unasked", which is what Sumeet asked for. It means that leaving a changed beat sends a request to the Writing model.
- The change goes in as a new draft of the beat, by the code that already does Redraft, so its checks, saving, Undo and drafts are the same. The whole beat is therefore marked as AI text, also the sentences that stayed.
- Each version of a beat's text now remembers what the beat said when it was written. Put it back, Undo, the drafts' arrows, the warning and what the model is told all go by that. It is kept until the document closes. After that the beat's own mark is all there is, and the model isn't told an earlier plan it can't be sure of.
- Text goes to the model with spaces moved out of its marks, and is refused only for what would really be lost.
- Checked: `bun run check` (5,305 tests), the seven Chrome checks, and 131 shots at each size, one of them new for a beat whose text was changed.
- Not tried with a real model. How little one really changes is the open question.
- Review is by Opus 5.6, as Sumeet asked for this work.

### Responses

- 1-z28q.1: fixed in 19dd44cbcca59aabd63d55ab365586fc93b12747
- 1-z28q.2: fixed in 19dd44cbcca59aabd63d55ab365586fc93b12747
- 1-z28q.3: fixed in 19dd44cbcca59aabd63d55ab365586fc93b12747
- 1-z28q.4: fixed in 19dd44cbcca59aabd63d55ab365586fc93b12747
