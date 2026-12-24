---
schema: atelier.review
schema_version: 3
round: 2
commit: 52fa882b1cdd7d19b1d80e59396392ad3e276fa4
reviewers:
- thread:delegated-task:command%3Amcp%3Aa117689f-4f1a-49d9-9843-38ff4d3ac9de%3Adelegate-task%3A17bb6ec3-0319-435b-959e-be65621398d3
model: null
verdict: approve
created_at: 2026-12-24T03:35:34.440Z
---

## Summary

All three findings from round 1 are fixed, and nothing found this round blocks the merge. Finding 4 of round 1, which was deferred, is fixed too: the old wording is now recorded before the save, and a test refuses the save to show it.

What I checked:

- I read the fix (b44c9b5d) and the whole change again.
- I ran temporary tests in `beats.app.test.tsx`'s setup, since removed. They covered the cases in findings 1 to 3 and what comparing every beat could newly get wrong. Undoing and redoing a redraft, regenerating a draft and stepping between its versions send no request about the beat. Leaving the page with a question open and coming back sends it twice, and one answer is used.
- `bun run check:fast` and the build pass.
- `bun run shots` passes at 1440x900 and 390x844, 132 shots each. I looked at `beat-told` at both sizes, and not at the others.
- Six of the seven Chrome checks pass. `check:settings` hung once, for ten minutes, while the shots and another check ran beside it, and passed in 5 seconds when run again. I did not find out why it hung.
- `check:story-trees` failed four times out of five on its 100 ms limit for an unfold, with the machine's load average near 25 from other work. Run by turns with `master`, `master` failed both times (114 and 106 ms) and this change failed once (118 ms) and passed once, so the failures are not from this change.

Two behaviours to know about, neither a problem: moving a paragraph from one beat to another asks about both, and so does text added to a beat with the scene's own generation.

What I did not check: a real model.

## Finding 1: Important: Undo after leaving a beat's text puts the text back and leaves the beat changed
Recommendation: fix now
Was: 1-1jv4.1
Response: fixed in b44c9b5d1c95d182710837d5874125a5bdb7bb86
Now: fixed
Undo then leaving the text asks again, and the beat goes back. It also works when the writer goes to another page straight after the Undo. I cut from the middle of one beat's text into the next, with text left in both: both were asked about, and both changed.

## Finding 2: Important: after a failure on leaving the page, the beat is never asked about again
Recommendation: fix now
Was: 1-1jv4.2
Response: fixed in b44c9b5d1c95d182710837d5874125a5bdb7bb86
Now: fixed
The record is now in the document's work slot. After a failure on leaving the page, the question is asked again on return, with the original text as "The passage before". The same holds after an answer was dropped because the writer came back and typed.

## Finding 3: Important: a secret the text now gives away stays under Keep hidden
Recommendation: fix now
Was: 1-1jv4.3
Response: fixed in b44c9b5d1c95d182710837d5874125a5bdb7bb86
Now: fixed
The prompt now asks for the label and NONE, and `Keep hidden: NONE` empties the line. "Put it back" restores the secret and shows the warning. A blank or "nothing" is read the same way, and What happens is never emptied.

## Finding 4: Useful: text changed while no model is set is forgotten when the page is left
Recommendation: defer

Case: with no Writing model, change "Night fell." to "Dawn came.", leave the text, and go to another page. Set a model and come back. Entering and leaving the text sends nothing, and the beat still says "It ends" with no warning. I reproduced this with `/world`.

Cause: `settle` in `beat-telling.tsx` skips a beat when there is no profile, before it marks the text as owed. On return, a beat that isn't owed has its current text recorded as the text it tells. Marking it owed before the check for a model would fix it.
