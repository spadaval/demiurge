---
schema: atelier.review
schema_version: 3
round: 1
commit: 74f56a55235a87caf90946be33b209a5e7d1c86d
reviewers:
- thread:delegated-task:command%3Amcp%3Ac2542955-2a0f-47da-a2d0-232baaefbb47%3Adelegate-task%3A8f92c87c-2d87-44d6-82b0-9891c851f8ee
model: claude-opus-5-6
verdict: changes
created_at: 2026-12-25T00:49:17.998Z
---

## Summary

The one-button rule works, and Regenerate does write for a changed beat. Three problems hold the merge. Regenerate throws away the instruction behind text written from Write although the beat is the same, it can claim "The text was changed to match" when nothing was matched, and beats in the margin can now print over each other.

**Size**

- **Complexity:** medium. Regenerate now chooses between two requests, and records what the new text was written for.
- **Value:** high. It is what Sumeet agreed to in `worldcrafter-7o4n`, on controls used in every drafted scene.
- **Risk of merging it:** medium. The failures show and the replaced text is kept, but they reach normal writing.

**What I checked, at 74f56a55**

- I read the source, test and document changes, with the drafting, matching, generator and beat layout code they rest on.
- `bun run check:fast` and `bun run build` pass, and so do `check:regenerate` and `check:undo` on that build.
- The shots `scene`, `scene-ai-caret`, `beat`, `beat-again`, `beat-matched` and `beat-told` pass at 3840x2160 and at 768x852 with `--touch`. I looked at `beat-again` at both sizes.
- Findings 1 and 2 were reproduced with temporary tests on the app's own test page, and finding 3 in headless Chrome on the built demo. The tests are not committed.

**Done when**

The second line does not hold (finding 1). The rest hold, by the tests in `beats.app.test.tsx`, the checks above or the code.

I used the demo's and the tests' stub models, so I did not judge what a real model writes for the new request.

## Finding 1: Critical: Regenerate drops the instruction behind Write's text, though the beat has not changed

Recommendation: fix now

This breaks the Done when line "If it didn't, the same request is sent again, so a note given with it is kept."

`asksFor` (`app/src/app/generation.ts:268`) treats a request as out of date unless it holds the exact words `The beat:\n<brief>`. Only `draftBrief` writes those. A request from Write puts the instruction under `Direction:`, and a continuation or a matching request words it differently too. All of them read as "the beat changed".

Reproduced: "It ends" has one paragraph. In Write, rewrite that whole paragraph with the direction "Make it rhyme", and replace it. The beat is untouched and has no warning. Press Regenerate under the new text. The first request holds "Make it rhyme". The second does not, and asks "Write a new draft of this beat of the scene" instead. Before this change the same request went out again.

Not finding the words is not evidence that the beat changed. Make a new request when the stored one asks for a beat in other words than it has now, or when the text is known not to fit the beat (`planOf` differs from `beatBrief`, or the beat is marked `outdated`). Otherwise send the stored one. Add a test for Write's text on an unchanged beat, one for the same text after the beat changed, and decide in a test what Regenerate does with text that was changed to match.

## Finding 2: Important: Regenerate says "The text was changed to match" after any earlier match in the scene

Recommendation: fix now

`regenerateText` calls `noteText`, which records the new version in `matched` whenever `work.was !== null` (`app/src/app/beat-drafting.ts:477`). `was` belongs to the last run of the drafting slot. `draftBeat` sets it, and nothing clears it when a match ends. Regenerate does not go through `draftBeat`, so it reads what the last match left.

Reproduced both ways:

- Draft "She waits", change it to "She sleeps", let the text be matched and press Keep. The line goes. Press Regenerate: "The text was changed to match. Put it back Keep" is back, over a whole new draft.
- Draft "She waits", then change a different beat, "It ends", and let its text be matched. Regenerate the text of "She waits": that beat now says its text was changed to match, though it was never changed.

Changing a beat and then regenerating is the case this item is for, so it will be common. Have the caller say whether the text was matched, instead of `noteText` reading it from the slot: `notePlaced` passes `work.was !== null`, and `regenerateText` passes false. Test both cases.

## Finding 3: Important: Beats with only their menu are measured 28px too short, so the next beat can print over them

Recommendation: fix now

For a written beat at rest, `measure` subtracts the height of `.beat-controls` from the card (`waiting`, `app/src/app/beats.tsx:234`), because the controls had a line of their own under the sentence. With `data-bare` they stand beside the sentence and add no line, so the subtraction takes 28px off the sentence itself. The next beat is then placed too high.

Measured in Chrome at 1440x900 in the demo's "The Sealed Door", with a six-line sentence on the third beat and "It's fine" pressed. Its sentence ends at 587px and the next beat starts at 572px, so the last line of one is printed over the first line of the other. With the controls put back on their own line by a style, the next beat starts at 602px. The unedited demo shows it too: the beat after "Kesh lifts the lamp to see her hand." stands 5px under it instead of the 12px of `BEAT_GAP`.

It happens where a beat's sentence is about as tall as its text or taller, as with a line of dialogue. Subtract nothing for a bare card, and check it in a browser, since the test page has no layout. `shots.ts` did not catch this: a shot with a long sentence that fails when two cards overlap would.
