---
schema: atelier.review
schema_version: 3
round: 2
commit: 864bf3fb2979b17f884b88fb7c3b2bd9c4c20d8c
reviewers:
- thread:delegated-task:command%3Amcp%3Aa117689f-4f1a-49d9-9843-38ff4d3ac9de%3Adelegate-task%3Ada2b667c-a744-4e03-9f30-77f2a0d843af
model: claude-opus-5-6
verdict: approve
created_at: 2026-12-24T02:43:36.584Z
---

## Summary

The four fix-now findings of round 1 are fixed, and so is its deferred fifth one. Two smaller gaps are left, both deferred. The change is right to merge.

What I checked:

- I read the fix commit 19dd44cb in full, with the code around it in `beat-drafting.ts`, `beats.tsx`, `writing-work.ts`, `generated-text.ts` and `updateBeat`.
- `bun run check:fast`, `bun run build` and all seven Chrome checks pass. `bun run shots` passes at 1440x900 and 390x844, 131 shots each. I looked at `beat-matched` at both sizes, and not at the other pictures.
- I ran temporary tests in `beats.app.test.tsx`'s setup, since removed. Beyond the cases each finding names, they covered moving a matched beat, editing matched text and then putting it back, changing a beat back while its text is being changed, and Undo in the Text view.

What I did not check: a real model, so how little one changes is still open.

## Finding 1: Critical: Put it back restores the rejected change when the beat is changed a second time
Recommendation: fix now
Was: 1-z28q.1
Response: fixed in 19dd44cbcca59aabd63d55ab365586fc93b12747
Now: fixed

Checked by stepping back two drafts with ‹ and then changing the beat: Put it back gave the text that was replaced. The round 1 steps are now a test, and it passes.

## Finding 2: Critical: ordinary paragraphs are taken for text a model can't give back, so they are never matched
Recommendation: fix now
Was: 1-z28q.2
Response: fixed in 19dd44cbcca59aabd63d55ab365586fc93b12747
Now: fixed

Checked with a trailing space, spaces inside italics, bold inside italics, and links: all are written out. Text with a trailing space that comes back without it counts as unchanged. A bold run directly against an italic one inside a word is still refused, which is rare and only leaves the warning.

## Finding 3: Important: the model is told the wrong earlier plan when the text already didn't match
Recommendation: fix now
Was: 1-z28q.3
Response: fixed in 19dd44cbcca59aabd63d55ab365586fc93b12747
Now: fixed

Checked after Undo and after Put it back: the next request gives what the beat said when the text on the page was written. After a failed change, the new test covers it.

## Finding 4: Important: Undo takes the change out, and the beat doesn't say the text no longer matches
Recommendation: fix now
Was: 1-z28q.4
Response: fixed in 19dd44cbcca59aabd63d55ab365586fc93b12747
Now: fixed

Checked through Undo, Redo and the arrows. After Undo in the Text view, the warning appears when the beats are shown again.

## Finding 5: Useful: a change that goes in on a second save has no notice and no Put it back

Recommendation: defer

Reproduced by refusing the save as the model's answer went in, then pressing Try again. The text is "Dawn came.", but the beat never says that it was changed to match. Pressing ‹ then shows "Night fell." with no warning, though the beat says "It ends at dawn".

On the retry, `placeDraft` reads `before` when the new version is already the active one, so `old` equals `now`. Neither the replaced version nor what it was written for is recorded. Recording both when the draft first goes into the page would fix it. It takes a failed save, and ‹ still brings the old text back.

## Finding 6: Useful: after a reopen, stepping to an older draft shows no warning, and the model is told a wrong earlier plan

Recommendation: defer

Reproduced: "It ends" was changed to "It ends at dawn" and its text matched, then the document was closed and opened again. Pressing ‹ shows "Night fell." with no warning. Changing the beat to "It ends at noon" then tells the model "What the plan said: It ends at dawn", with the passage "Night fell."

The report says that plans are kept only until the document closes, but also that the model isn't told an earlier plan it can't be sure of. The second part doesn't hold here: `planOf` takes the beat's own mark to be about whichever version is on the page. The mark is only about the version that was active when the document opened, so any other version should count as not known. Storing the plan with the version is the full fix.
